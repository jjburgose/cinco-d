import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type DropoutRiskLevelCode } from '@cincod/shared-types';
import type {
  EnrollmentCreateInput,
  EnrollmentTransferInput,
  EnrollmentUpdateInput,
  EnrollmentWithdrawInput,
  GuardianCreateInput,
  GuardianUpdateInput,
  SimpadeProfileUpsertInput,
  StudentCreateInput,
  StudentGuardianLinkInput,
  StudentUpdateInput,
  WithdrawalCauseCreateInput,
  WithdrawalCauseUpdateInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { EnvelopeCryptoService } from '../../core/crypto/envelope-crypto.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import type { RequestAuditMeta } from '../academic/academic.service';

interface LockedGroupRow {
  id: string;
  academic_year_id: string;
  campus_id: string;
  code: string;
  name: string;
  max_capacity: number;
  enrolled_count: number;
  is_active: number | boolean;
  deleted_at: Date | null;
}

const SEAT_OCCUPYING_STATUSES = new Set(['INSCRITO', 'MATRICULADO']);

function computeAgeYears(birthDate: Date): number {
  const now = new Date();
  let age = now.getFullYear() - birthDate.getFullYear();
  const monthDiff = now.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birthDate.getDate())) {
    age -= 1;
  }
  return Math.max(0, age);
}

export function computeSimatCompleteness(
  student: {
    documentType: string;
    documentNumber: string;
    firstName: string;
    lastName: string;
    birthDate: Date;
    biologicalSex: string;
    residenceAddress: string | null;
    residenceZone: string | null;
    stratum: number | null;
    epsName: string | null;
    bloodType: string | null;
  },
  guardiansCount: number,
  simatInteroperability: boolean,
) {
  const checks: Array<{ key: string; label: string; ok: boolean }> = [
    { key: 'document', label: 'Documento de identidad', ok: Boolean(student.documentType && student.documentNumber) },
    { key: 'names', label: 'Nombres y apellidos', ok: Boolean(student.firstName && student.lastName) },
    { key: 'birthDate', label: 'Fecha de nacimiento', ok: Boolean(student.birthDate) },
    { key: 'biologicalSex', label: 'Sexo biológico', ok: student.biologicalSex !== 'UNSPECIFIED' },
    { key: 'residenceAddress', label: 'Dirección de residencia', ok: Boolean(student.residenceAddress) },
    { key: 'residenceZone', label: 'Zona (Urbana/Rural)', ok: Boolean(student.residenceZone) },
    { key: 'stratum', label: 'Estrato socioeconómico', ok: student.stratum !== null && student.stratum !== undefined },
    { key: 'epsName', label: 'EPS / Asegurador salud', ok: Boolean(student.epsName) },
    { key: 'bloodType', label: 'Grupo sanguíneo / RH', ok: Boolean(student.bloodType) },
    { key: 'guardian', label: 'Acudiente vinculado', ok: guardiansCount > 0 },
  ];

  const completed = checks.filter((c) => c.ok).length;
  const percent = Math.round((completed / checks.length) * 100);
  const missingFields = checks.filter((c) => !c.ok).map((c) => c.label);

  return {
    simatInteroperability,
    percent,
    completedCount: completed,
    totalCount: checks.length,
    missingFields,
  };
}

export function computeSimpadeRisk(input: {
  isRepeating: boolean;
  isOverAge: boolean;
  priorAbsencesCount: number;
  hasInternet: boolean | null;
  hasComputerOrTablet: boolean | null;
  commuteMinutes: number | null;
  conflictVictim: boolean;
  stratum: number | null;
  hasPiar: boolean;
}): { riskScore: number; riskLevel: DropoutRiskLevelCode; riskFactors: string[] } {
  let score = 0;
  const factors: string[] = [];

  if (input.isRepeating) {
    score += 20;
    factors.push('Repitencia académica');
  }
  if (input.isOverAge) {
    score += 20;
    factors.push('Extraedad escolar');
  }
  if (input.priorAbsencesCount >= 10) {
    score += 20;
    factors.push(`Inasistencia previa alta (${input.priorAbsencesCount} días)`);
  } else if (input.priorAbsencesCount >= 5) {
    score += 10;
    factors.push(`Inasistencia previa moderada (${input.priorAbsencesCount} días)`);
  }
  if (input.hasInternet === false) {
    score += 10;
    factors.push('Sin conectividad a internet en casa');
  }
  if (input.hasComputerOrTablet === false) {
    score += 10;
    factors.push('Sin computador o tableta');
  }
  if (input.commuteMinutes !== null && input.commuteMinutes >= 60) {
    score += 15;
    factors.push(`Desplazamiento extenso (${input.commuteMinutes} min)`);
  } else if (input.commuteMinutes !== null && input.commuteMinutes >= 30) {
    score += 7;
    factors.push(`Desplazamiento medio (${input.commuteMinutes} min)`);
  }
  if (input.conflictVictim) {
    score += 15;
    factors.push('Víctima del conflicto armado');
  }
  if (input.stratum !== null && input.stratum <= 1) {
    score += 10;
    factors.push(`Vulnerabilidad socioeconómica (Estrato ${input.stratum})`);
  }
  if (input.hasPiar) {
    score += 5;
    factors.push('Requiere seguimiento PIAR (Decreto 1421)');
  }

  const capped = Math.min(100, Math.round(score * 100) / 100);
  let riskLevel: DropoutRiskLevelCode = 'LOW';
  if (capped >= 75) riskLevel = 'CRITICAL';
  else if (capped >= 50) riskLevel = 'HIGH';
  else if (capped >= 25) riskLevel = 'MEDIUM';

  return { riskScore: capped, riskLevel, riskFactors: factors };
}

@Injectable()
export class EnrollmentsService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly envelopeCrypto: EnvelopeCryptoService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly abacService: AbacService,
  ) {}

  private async getNormativeFlags() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const cfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const rules = (cfg?.normativeRulesJson ?? {}) as Record<string, unknown>;
    return {
      presetCode: cfg?.normativePresetCode ?? 'COLOMBIA_MEN',
      simatInteroperability:
        rules.simatInteroperability !== undefined
          ? Boolean(rules.simatInteroperability)
          : cfg?.normativePresetCode === 'COLOMBIA_MEN',
      simpadeInteroperability:
        rules.simpadeInteroperability !== undefined
          ? Boolean(rules.simpadeInteroperability)
          : cfg?.normativePresetCode === 'COLOMBIA_MEN',
    };
  }

  private generateCode(prefix: string): string {
    const year = new Date().getFullYear();
    const rand = Math.floor(100000 + Math.random() * 900000);
    return `${prefix}-${year}-${rand}`;
  }

  // ===========================================================================
  // 1. ESTUDIANTES (est_estudiantes — FICHA INTEGRAL SIMAT / DECRETO 1421)
  // ===========================================================================

  async listStudents(search?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();
    const q = search?.trim();

    const students = await prisma.student.findMany({
      where: {
        deletedAt: null,
        ...(q
          ? {
              OR: [
                { firstName: { contains: q } },
                { lastName: { contains: q } },
                { documentNumber: { contains: q } },
                { studentCode: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      include: {
        guardians: {
          include: {
            guardian: true,
          },
          orderBy: { isPrimaryGuardian: 'desc' },
        },
        enrollments: {
          where: { deletedAt: null },
          orderBy: { academicYear: { yearCode: 'desc' } },
          take: 3,
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
            academicGroup: {
              include: {
                campus: { select: { id: true, code: true, name: true } },
                gradeLevel: { select: { id: true, code: true, name: true } },
                shift: { select: { id: true, code: true, name: true } },
              },
            },
          },
        },
      },
    });

    return students.map((s) => ({
      ...s,
      fullName: [s.firstName, s.middleName, s.lastName, s.secondLastName].filter(Boolean).join(' '),
      age: computeAgeYears(s.birthDate),
      simatCompleteness: computeSimatCompleteness(s, s.guardians.length, norm.simatInteroperability),
    }));
  }

  async getStudentById(id: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();

    const student = await prisma.student.findFirst({
      where: { id, deletedAt: null },
      include: {
        guardians: {
          include: { guardian: true },
          orderBy: { isPrimaryGuardian: 'desc' },
        },
        enrollments: {
          where: { deletedAt: null },
          orderBy: { academicYear: { yearCode: 'desc' } },
          include: {
            academicYear: true,
            academicGroup: {
              include: { campus: true, shift: true, gradeLevel: true },
            },
            withdrawalCause: true,
            simpadeProfile: {
              select: {
                id: true,
                housingType: true,
                hasInternet: true,
                hasComputerOrTablet: true,
                commuteMinutes: true,
                householdSize: true,
                priorAbsencesCount: true,
                riskLevel: true,
                riskScore: true,
                sensitiveCiphertext: true,
                updatedAt: true,
              },
            },
          },
        },
      },
    });

    if (!student) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Estudiante no encontrado.', HttpStatus.NOT_FOUND);
    }

    return {
      ...student,
      fullName: [student.firstName, student.middleName, student.lastName, student.secondLastName]
        .filter(Boolean)
        .join(' '),
      age: computeAgeYears(student.birthDate),
      simatCompleteness: computeSimatCompleteness(
        student,
        student.guardians.length,
        norm.simatInteroperability,
      ),
      enrollments: student.enrollments.map((enr) => ({
        ...enr,
        simpadeProfile: enr.simpadeProfile
          ? {
              id: enr.simpadeProfile.id,
              housingType: enr.simpadeProfile.housingType,
              hasInternet: enr.simpadeProfile.hasInternet,
              hasComputerOrTablet: enr.simpadeProfile.hasComputerOrTablet,
              commuteMinutes: enr.simpadeProfile.commuteMinutes,
              householdSize: enr.simpadeProfile.householdSize,
              priorAbsencesCount: enr.simpadeProfile.priorAbsencesCount,
              riskLevel: enr.simpadeProfile.riskLevel,
              riskScore: Number(enr.simpadeProfile.riskScore),
              hasSensitiveNotes: Boolean(enr.simpadeProfile.sensitiveCiphertext),
              updatedAt: enr.simpadeProfile.updatedAt,
            }
          : null,
      })),
    };
  }

  async createStudent(
    dto: StudentCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();

    const dupDoc = await prisma.student.findUnique({
      where: {
        documentType_documentNumber: {
          documentType: dto.documentType,
          documentNumber: dto.documentNumber,
        },
      },
    });
    if (dupDoc && !dupDoc.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un estudiante con documento ${dto.documentType} ${dto.documentNumber}.`,
        HttpStatus.CONFLICT,
        [{ field: 'documentNumber', message: 'Este documento ya está registrado en el colegio.' }],
      );
    }

    const studentCode = dto.studentCode?.trim() || this.generateCode('EST');
    const dupCode = await prisma.student.findUnique({ where: { studentCode } });
    if (dupCode) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El código de estudiante "${studentCode}" ya existe.`,
        HttpStatus.CONFLICT,
        [{ field: 'studentCode', message: 'Código de estudiante duplicado.' }],
      );
    }

    const created = await prisma.student.create({
      data: {
        userId: dto.userId || null,
        studentCode,
        documentType: dto.documentType,
        documentNumber: dto.documentNumber,
        expDepartmentCode: dto.expDepartmentCode || null,
        expMunicipalityCode: dto.expMunicipalityCode || null,
        firstName: dto.firstName,
        middleName: dto.middleName || null,
        lastName: dto.lastName,
        secondLastName: dto.secondLastName || null,
        birthDate: new Date(dto.birthDate),
        biologicalSex: dto.biologicalSex,
        birthCountryCode: dto.birthCountryCode || 'CO',
        birthDivipolaCode: dto.birthDivipolaCode || null,
        residenceAddress: dto.residenceAddress || null,
        residenceDivipola: dto.residenceDivipola || null,
        residenceZone: dto.residenceZone || null,
        stratum: dto.stratum ?? null,
        sisbenGroup: dto.sisbenGroup || null,
        epsName: dto.epsName || null,
        bloodType: dto.bloodType || null,
        ethnicGroup: dto.ethnicGroup || null,
        indigenousReserve: dto.indigenousReserve || null,
        disabilityType: dto.disabilityType || null,
        exceptionalAbility: dto.exceptionalAbility || null,
        conflictVictim: dto.conflictVictim ?? false,
        hasPiar: dto.hasPiar ?? false,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'STUDENT_CREATED',
      entityType: 'STUDENT',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return {
      ...created,
      fullName: [created.firstName, created.middleName, created.lastName, created.secondLastName]
        .filter(Boolean)
        .join(' '),
      age: computeAgeYears(created.birthDate),
      simatCompleteness: computeSimatCompleteness(created, 0, norm.simatInteroperability),
    };
  }

  async updateStudent(
    id: string,
    dto: StudentUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();
    const current = await prisma.student.findFirst({
      where: { id, deletedAt: null },
      include: { _count: { select: { guardians: true } } },
    });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Estudiante no encontrado.', HttpStatus.NOT_FOUND);
    }

    const nextDocType = dto.documentType ?? current.documentType;
    const nextDocNum = dto.documentNumber ?? current.documentNumber;
    if (nextDocType !== current.documentType || nextDocNum !== current.documentNumber) {
      const dup = await prisma.student.findFirst({
        where: { documentType: nextDocType, documentNumber: nextDocNum, id: { not: id } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otro estudiante con documento ${nextDocType} ${nextDocNum}.`,
          HttpStatus.CONFLICT,
          [{ field: 'documentNumber', message: 'Documento ya asignado a otro estudiante.' }],
        );
      }
    }

    const updated = await prisma.student.update({
      where: { id },
      data: {
        ...(dto.userId !== undefined ? { userId: dto.userId || null } : {}),
        ...(dto.studentCode ? { studentCode: dto.studentCode } : {}),
        ...(dto.documentType !== undefined ? { documentType: dto.documentType } : {}),
        ...(dto.documentNumber !== undefined ? { documentNumber: dto.documentNumber } : {}),
        ...(dto.expDepartmentCode !== undefined ? { expDepartmentCode: dto.expDepartmentCode || null } : {}),
        ...(dto.expMunicipalityCode !== undefined ? { expMunicipalityCode: dto.expMunicipalityCode || null } : {}),
        ...(dto.firstName !== undefined ? { firstName: dto.firstName } : {}),
        ...(dto.middleName !== undefined ? { middleName: dto.middleName || null } : {}),
        ...(dto.lastName !== undefined ? { lastName: dto.lastName } : {}),
        ...(dto.secondLastName !== undefined ? { secondLastName: dto.secondLastName || null } : {}),
        ...(dto.birthDate !== undefined ? { birthDate: new Date(dto.birthDate) } : {}),
        ...(dto.biologicalSex !== undefined ? { biologicalSex: dto.biologicalSex } : {}),
        ...(dto.birthCountryCode !== undefined ? { birthCountryCode: dto.birthCountryCode } : {}),
        ...(dto.birthDivipolaCode !== undefined ? { birthDivipolaCode: dto.birthDivipolaCode || null } : {}),
        ...(dto.residenceAddress !== undefined ? { residenceAddress: dto.residenceAddress || null } : {}),
        ...(dto.residenceDivipola !== undefined ? { residenceDivipola: dto.residenceDivipola || null } : {}),
        ...(dto.residenceZone !== undefined ? { residenceZone: dto.residenceZone || null } : {}),
        ...(dto.stratum !== undefined ? { stratum: dto.stratum } : {}),
        ...(dto.sisbenGroup !== undefined ? { sisbenGroup: dto.sisbenGroup || null } : {}),
        ...(dto.epsName !== undefined ? { epsName: dto.epsName || null } : {}),
        ...(dto.bloodType !== undefined ? { bloodType: dto.bloodType || null } : {}),
        ...(dto.ethnicGroup !== undefined ? { ethnicGroup: dto.ethnicGroup || null } : {}),
        ...(dto.indigenousReserve !== undefined ? { indigenousReserve: dto.indigenousReserve || null } : {}),
        ...(dto.disabilityType !== undefined ? { disabilityType: dto.disabilityType || null } : {}),
        ...(dto.exceptionalAbility !== undefined ? { exceptionalAbility: dto.exceptionalAbility || null } : {}),
        ...(dto.conflictVictim !== undefined ? { conflictVictim: dto.conflictVictim } : {}),
        ...(dto.hasPiar !== undefined ? { hasPiar: dto.hasPiar } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'STUDENT_UPDATED',
      entityType: 'STUDENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return {
      ...updated,
      fullName: [updated.firstName, updated.middleName, updated.lastName, updated.secondLastName]
        .filter(Boolean)
        .join(' '),
      age: computeAgeYears(updated.birthDate),
      simatCompleteness: computeSimatCompleteness(
        updated,
        current._count.guardians,
        norm.simatInteroperability,
      ),
    };
  }

  async deleteStudent(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.student.findFirst({ where: { id, deletedAt: null } });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Estudiante no encontrado.', HttpStatus.NOT_FOUND);
    }

    const activeEnrollments = await prisma.enrollment.count({
      where: { studentId: id, deletedAt: null, status: { in: ['INSCRITO', 'MATRICULADO'] } },
    });
    if (activeEnrollments > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'El estudiante tiene una matrícula activa. Registra primero su retiro oficial en SIMPADE.',
        HttpStatus.CONFLICT,
      );
    }

    await prisma.student.update({ where: { id }, data: { deletedAt: new Date() } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'STUDENT_DELETED',
      entityType: 'STUDENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async linkGuardianToStudent(
    studentId: string,
    dto: StudentGuardianLinkInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [student, guardian] = await Promise.all([
      prisma.student.findFirst({ where: { id: studentId, deletedAt: null } }),
      prisma.guardian.findFirst({ where: { id: dto.guardianId, deletedAt: null } }),
    ]);

    if (!student) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Estudiante no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (!guardian) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Acudiente no encontrado.', HttpStatus.NOT_FOUND);
    }

    const link = await prisma.$transaction(async (tx) => {
      const existingCount = await tx.studentGuardian.count({ where: { studentId } });
      const shouldBePrimary = existingCount === 0 ? true : Boolean(dto.isPrimaryGuardian);

      if (shouldBePrimary) {
        await tx.studentGuardian.updateMany({
          where: { studentId, isPrimaryGuardian: true },
          data: { isPrimaryGuardian: false },
        });
      }

      return tx.studentGuardian.upsert({
        where: {
          studentId_guardianId: { studentId, guardianId: dto.guardianId },
        },
        update: {
          relationship: dto.relationship,
          isPrimaryGuardian: shouldBePrimary,
          isFinancialPayer: dto.isFinancialPayer ?? false,
          canPickUp: dto.canPickUp ?? true,
        },
        create: {
          studentId,
          guardianId: dto.guardianId,
          relationship: dto.relationship,
          isPrimaryGuardian: shouldBePrimary,
          isFinancialPayer: dto.isFinancialPayer ?? false,
          canPickUp: dto.canPickUp ?? true,
        },
        include: { guardian: true },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'STUDENT_GUARDIAN_LINKED',
      entityType: 'STUDENT',
      entityId: studentId,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: link,
    });

    return link;
  }

  async unlinkGuardianFromStudent(
    studentId: string,
    guardianId: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.studentGuardian.findUnique({
      where: { studentId_guardianId: { studentId, guardianId } },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Vínculo estudiante-acudiente no encontrado.', HttpStatus.NOT_FOUND);
    }

    await prisma.studentGuardian.delete({
      where: { studentId_guardianId: { studentId, guardianId } },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'STUDENT_GUARDIAN_UNLINKED',
      entityType: 'STUDENT',
      entityId: studentId,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: existing,
    });

    return { studentId, guardianId, unlinked: true };
  }

  // ===========================================================================
  // 2. ACUDIENTES (est_acudientes)
  // ===========================================================================

  async listGuardians(search?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const q = search?.trim();
    return prisma.guardian.findMany({
      where: {
        deletedAt: null,
        ...(q
          ? {
              OR: [
                { firstName: { contains: q } },
                { lastName: { contains: q } },
                { documentNumber: { contains: q } },
                { email: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      include: {
        students: {
          include: {
            student: {
              select: {
                id: true,
                studentCode: true,
                firstName: true,
                lastName: true,
                documentType: true,
                documentNumber: true,
              },
            },
          },
        },
      },
    });
  }

  async createGuardian(
    dto: GuardianCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const dup = await prisma.guardian.findUnique({
      where: {
        documentType_documentNumber: {
          documentType: dto.documentType,
          documentNumber: dto.documentNumber,
        },
      },
    });
    if (dup && !dup.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un acudiente con documento ${dto.documentType} ${dto.documentNumber}.`,
        HttpStatus.CONFLICT,
        [{ field: 'documentNumber', message: 'Este documento ya está registrado en el directorio de acudientes.' }],
      );
    }

    const created =
      dup && dup.deletedAt
        ? await prisma.guardian.update({
            where: { id: dup.id },
            data: {
              userId: dto.userId || null,
              firstName: dto.firstName,
              lastName: dto.lastName,
              email: dto.email || null,
              phone: dto.phone || null,
              address: dto.address || null,
              educationLevel: dto.educationLevel || null,
              occupation: dto.occupation || null,
              deletedAt: null,
            },
          })
        : await prisma.guardian.create({
            data: {
              userId: dto.userId || null,
              documentType: dto.documentType,
              documentNumber: dto.documentNumber,
              firstName: dto.firstName,
              lastName: dto.lastName,
              email: dto.email || null,
              phone: dto.phone || null,
              address: dto.address || null,
              educationLevel: dto.educationLevel || null,
              occupation: dto.occupation || null,
            },
          });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GUARDIAN_CREATED',
      entityType: 'GUARDIAN',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateGuardian(
    id: string,
    dto: GuardianUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.guardian.findFirst({ where: { id, deletedAt: null } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Acudiente no encontrado.', HttpStatus.NOT_FOUND);
    }

    const nextDocType = dto.documentType ?? current.documentType;
    const nextDocNum = dto.documentNumber ?? current.documentNumber;
    if (nextDocType !== current.documentType || nextDocNum !== current.documentNumber) {
      const dup = await prisma.guardian.findFirst({
        where: { documentType: nextDocType, documentNumber: nextDocNum, id: { not: id } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otro acudiente con documento ${nextDocType} ${nextDocNum}.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await prisma.guardian.update({
      where: { id },
      data: {
        ...(dto.userId !== undefined ? { userId: dto.userId || null } : {}),
        ...(dto.documentType !== undefined ? { documentType: dto.documentType } : {}),
        ...(dto.documentNumber !== undefined ? { documentNumber: dto.documentNumber } : {}),
        ...(dto.firstName !== undefined ? { firstName: dto.firstName } : {}),
        ...(dto.lastName !== undefined ? { lastName: dto.lastName } : {}),
        ...(dto.email !== undefined ? { email: dto.email || null } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone || null } : {}),
        ...(dto.address !== undefined ? { address: dto.address || null } : {}),
        ...(dto.educationLevel !== undefined ? { educationLevel: dto.educationLevel || null } : {}),
        ...(dto.occupation !== undefined ? { occupation: dto.occupation || null } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GUARDIAN_UPDATED',
      entityType: 'GUARDIAN',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteGuardian(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.guardian.findFirst({ where: { id, deletedAt: null } });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Acudiente no encontrado.', HttpStatus.NOT_FOUND);
    }

    const linkedStudents = await prisma.studentGuardian.count({ where: { guardianId: id } });
    if (linkedStudents > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El acudiente está vinculado a ${linkedStudents} estudiante(s). Desvincúlalo primero antes de archivarlo.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.guardian.update({ where: { id }, data: { deletedAt: new Date() } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GUARDIAN_DELETED',
      entityType: 'GUARDIAN',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 3. CATÁLOGO DE CAUSAS DE RETIRO SIMPADE (est_causas_retiro_simpade)
  // ===========================================================================

  async listWithdrawalCauses() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.withdrawalCauseCatalog.findMany({
      orderBy: [{ isActive: 'desc' }, { simpadeCode: 'asc' }],
      include: {
        _count: { select: { enrollments: true } },
      },
    });
  }

  async createWithdrawalCause(
    dto: WithdrawalCauseCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const dup = await prisma.withdrawalCauseCatalog.findUnique({
      where: { simpadeCode: dto.simpadeCode },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe una causa SIMPADE con el código "${dto.simpadeCode}".`,
        HttpStatus.CONFLICT,
      );
    }

    const created = await prisma.withdrawalCauseCatalog.create({
      data: {
        simpadeCode: dto.simpadeCode,
        category: dto.category.toUpperCase(),
        name: dto.name,
        description: dto.description || null,
        isActive: dto.isActive ?? true,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'WITHDRAWAL_CAUSE_CREATED',
      entityType: 'WITHDRAWAL_CAUSE',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateWithdrawalCause(
    id: string,
    dto: WithdrawalCauseUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.withdrawalCauseCatalog.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Causa de retiro SIMPADE no encontrada.', HttpStatus.NOT_FOUND);
    }

    const updated = await prisma.withdrawalCauseCatalog.update({
      where: { id },
      data: {
        ...(dto.simpadeCode !== undefined ? { simpadeCode: dto.simpadeCode } : {}),
        ...(dto.category !== undefined ? { category: dto.category.toUpperCase() } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'WITHDRAWAL_CAUSE_UPDATED',
      entityType: 'WITHDRAWAL_CAUSE',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  // ===========================================================================
  // 4. MATRÍCULAS (est_matriculas) CON CONTROL DE CUPOS SELECT ... FOR UPDATE
  // ===========================================================================

  async listEnrollments(
    filters: {
      academicYearId?: string;
      academicGroupId?: string;
      campusId?: string;
      status?: string;
      riskLevel?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar matrículas de esta sede.',
        HttpStatus.FORBIDDEN,
      );
    }

    const rows = await prisma.enrollment.findMany({
      where: {
        deletedAt: null,
        ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        ...(filters.academicGroupId ? { academicGroupId: filters.academicGroupId } : {}),
        ...(filters.status
          ? { status: filters.status as 'INSCRITO' | 'MATRICULADO' | 'RETIRADO' | 'GRADUADO' | 'PROMOVIDO' }
          : {}),
        academicGroup: {
          ...(filters.campusId
            ? { campusId: filters.campusId }
            : allowedCampuses !== null
              ? { campusId: { in: allowedCampuses } }
              : {}),
        },
        ...(filters.riskLevel
          ? {
              simpadeProfile: {
                riskLevel: filters.riskLevel as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
              },
            }
          : {}),
      },
      orderBy: [{ enrolledAt: 'desc' }],
      include: {
        student: {
          include: {
            guardians: {
              include: { guardian: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } } },
              orderBy: { isPrimaryGuardian: 'desc' },
            },
          },
        },
        academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true } },
        academicGroup: {
          include: {
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true } },
          },
        },
        withdrawalCause: true,
        simpadeProfile: {
          select: {
            id: true,
            housingType: true,
            hasInternet: true,
            hasComputerOrTablet: true,
            commuteMinutes: true,
            householdSize: true,
            priorAbsencesCount: true,
            riskLevel: true,
            riskScore: true,
            sensitiveCiphertext: true,
            updatedAt: true,
          },
        },
      },
    });

    return rows.map((row) => ({
      ...row,
      student: {
        ...row.student,
        fullName: [
          row.student.firstName,
          row.student.middleName,
          row.student.lastName,
          row.student.secondLastName,
        ]
          .filter(Boolean)
          .join(' '),
        age: computeAgeYears(row.student.birthDate),
        simatCompleteness: computeSimatCompleteness(
          row.student,
          row.student.guardians.length,
          norm.simatInteroperability,
        ),
      },
      simpadeProfile: row.simpadeProfile
        ? {
            id: row.simpadeProfile.id,
            housingType: row.simpadeProfile.housingType,
            hasInternet: row.simpadeProfile.hasInternet,
            hasComputerOrTablet: row.simpadeProfile.hasComputerOrTablet,
            commuteMinutes: row.simpadeProfile.commuteMinutes,
            householdSize: row.simpadeProfile.householdSize,
            priorAbsencesCount: row.simpadeProfile.priorAbsencesCount,
            riskLevel: row.simpadeProfile.riskLevel,
            riskScore: Number(row.simpadeProfile.riskScore),
            hasSensitiveNotes: Boolean(row.simpadeProfile.sensitiveCiphertext),
            updatedAt: row.simpadeProfile.updatedAt,
          }
        : null,
    }));
  }

  /**
   * Crea matrícula escolar garantizando el control estricto de cupos mediante
   * bloqueo pesimista `SELECT ... FOR UPDATE` sobre `aca_grupos` en MariaDB 11.
   */
  async createEnrollment(
    dto: EnrollmentCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();

    const result = await prisma.$transaction(async (tx) => {
      // 1. Bloquear fila del grupo académico con SELECT ... FOR UPDATE (control de concurrencia de cupos)
      const lockedGroups = await tx.$queryRaw<LockedGroupRow[]>`
        SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
        FROM aca_grupos
        WHERE id = ${dto.academicGroupId}
        FOR UPDATE
      `;

      const group = lockedGroups[0];
      if (!group || group.deleted_at || !group.is_active) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El grupo académico seleccionado no existe o se encuentra inactivo.',
          HttpStatus.NOT_FOUND,
        );
      }

      if (group.academic_year_id !== dto.academicYearId) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El grupo académico seleccionado no pertenece al año lectivo indicado.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'academicGroupId', message: 'El grupo no corresponde al año lectivo seleccionado.' }],
        );
      }

      // 2. Validar alcance por sede ABAC-04
      await this.abacService.assertCampusAccess(actor.sub, group.campus_id);

      // 3. Verificar año lectivo abierto y estudiante activo
      const [year, student] = await Promise.all([
        tx.academicYear.findFirst({ where: { id: dto.academicYearId, deletedAt: null } }),
        tx.student.findFirst({ where: { id: dto.studentId, deletedAt: null } }),
      ]);

      if (!year) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
      }
      if (year.isClosed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El año lectivo ${year.name} está cerrado y no admite nuevas matrículas.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (!student) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Estudiante no encontrado.', HttpStatus.NOT_FOUND);
      }

      // 4. Evitar doble matrícula en el mismo año lectivo
      const existingEnrollment = await tx.enrollment.findUnique({
        where: {
          studentId_academicYearId: {
            studentId: dto.studentId,
            academicYearId: dto.academicYearId,
          },
        },
      });
      if (existingEnrollment && !existingEnrollment.deletedAt) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El estudiante ${student.firstName} ${student.lastName} ya tiene matrícula (${existingEnrollment.enrollmentCode} - ${existingEnrollment.status}) en el año ${year.yearCode}.`,
          HttpStatus.CONFLICT,
          [{ field: 'studentId', message: 'El estudiante ya está matriculado en este año lectivo.' }],
        );
      }

      // 5. Validar cupo máximo estrictamente bajo el bloqueo FOR UPDATE
      const occupiesSeat = SEAT_OCCUPYING_STATUSES.has(dto.status);
      const currentEnrolled = Number(group.enrolled_count);
      const maxCapacity = Number(group.max_capacity);

      if (occupiesSeat && currentEnrolled >= maxCapacity) {
        throw new DomainException(
          ErrorCode.GROUP_CAPACITY_EXCEEDED,
          `El grupo ${group.name} (${group.code}) alcanzó su cupo máximo (${currentEnrolled}/${maxCapacity}).`,
          HttpStatus.CONFLICT,
          [
            {
              field: 'academicGroupId',
              message: `Sin cupos disponibles (${currentEnrolled}/${maxCapacity}).`,
            },
          ],
        );
      }

      // 6. Crear matrícula y perfil SIMPADE inicial (con cifrado AES-256-GCM en factores sensibles)
      const enrollmentCode =
        dto.enrollmentCode?.trim() || `MAT-${year.yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;

      const createdEnrollment = await tx.enrollment.create({
        data: {
          enrollmentCode,
          studentId: dto.studentId,
          academicYearId: dto.academicYearId,
          academicGroupId: dto.academicGroupId,
          status: dto.status,
          simatExternalId: dto.simatExternalId || null,
          isRepeating: dto.isRepeating ?? false,
          isOverAge: dto.isOverAge ?? false,
          receivesPae: dto.receivesPae ?? false,
          usesSchoolTransport: dto.usesSchoolTransport ?? false,
          previousInstitution: dto.previousInstitution || null,
        },
      });

      const sp = dto.simpadeProfile;
      const risk = computeSimpadeRisk({
        isRepeating: dto.isRepeating ?? false,
        isOverAge: dto.isOverAge ?? false,
        priorAbsencesCount: sp?.priorAbsencesCount ?? 0,
        hasInternet: sp?.hasInternet ?? null,
        hasComputerOrTablet: sp?.hasComputerOrTablet ?? null,
        commuteMinutes: sp?.commuteMinutes ?? null,
        conflictVictim: student.conflictVictim,
        stratum: student.stratum,
        hasPiar: student.hasPiar,
      });

      let encryptedBundle: {
        sensitiveCiphertext: string;
        sensitiveIv: string;
        sensitiveAuthTag: string;
        sensitiveEncryptedDek: string;
        keyVersion: number;
      } | null = null;

      if (sp?.sensitiveNotes && sp.sensitiveNotes.trim().length > 0) {
        const env = this.envelopeCrypto.encryptEnvelope(sp.sensitiveNotes.trim());
        encryptedBundle = {
          sensitiveCiphertext: env.ciphertext,
          sensitiveIv: env.iv,
          sensitiveAuthTag: env.authTag,
          sensitiveEncryptedDek: env.encryptedDek,
          keyVersion: env.keyVersion,
        };
      }

      const simpadeProfile = await tx.simpadeProfile.create({
        data: {
          enrollmentId: createdEnrollment.id,
          housingType: sp?.housingType || null,
          hasInternet: sp?.hasInternet ?? null,
          hasComputerOrTablet: sp?.hasComputerOrTablet ?? null,
          commuteMinutes: sp?.commuteMinutes ?? null,
          householdSize: sp?.householdSize ?? null,
          priorAbsencesCount: sp?.priorAbsencesCount ?? 0,
          riskLevel: risk.riskLevel,
          riskScore: risk.riskScore,
          ...(encryptedBundle ?? {}),
        },
      });

      if (encryptedBundle) {
        await tx.sensitiveDataAccessLog.create({
          data: {
            userId: actor.sub,
            resourceType: 'SIMPADE_SENSITIVE',
            resourceId: simpadeProfile.id,
            accessAction: 'CREATE',
            justification: 'Registro inicial de factores sociofamiliares sensibles en matrícula',
            ipAddress: meta.ipAddress?.slice(0, 45) ?? null,
            requestId: meta.requestId?.slice(0, 64) ?? null,
          },
        });
      }

      // 7. Incrementar atómicamente enrolled_count en aca_grupos
      const nextEnrolledCount = occupiesSeat ? currentEnrolled + 1 : currentEnrolled;
      if (occupiesSeat) {
        await tx.$executeRaw`
          UPDATE aca_grupos
          SET enrolled_count = enrolled_count + 1, updated_at = NOW(3)
          WHERE id = ${group.id}
        `;
      }

      return {
        enrollment: createdEnrollment,
        simpadeProfile,
        risk,
        student,
        group: {
          id: group.id,
          code: group.code,
          name: group.name,
          maxCapacity,
          enrolledCount: nextEnrolledCount,
        },
        year,
      };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_CREATED',
      entityType: 'ENROLLMENT',
      entityId: result.enrollment.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        enrollmentCode: result.enrollment.enrollmentCode,
        studentId: result.enrollment.studentId,
        academicYearId: result.enrollment.academicYearId,
        academicGroupId: result.enrollment.academicGroupId,
        status: result.enrollment.status,
        groupEnrolledAfter: result.group.enrolledCount,
        groupMaxCapacity: result.group.maxCapacity,
        simpadeRiskLevel: result.risk.riskLevel,
        simpadeRiskScore: result.risk.riskScore,
      },
    });

    // Alerta SSE si SIMPADE detecta riesgo ALTO o CRÍTICO
    if (
      norm.simpadeInteroperability &&
      (result.risk.riskLevel === 'HIGH' || result.risk.riskLevel === 'CRITICAL')
    ) {
      await this.notificationsService
        .notifyRoles(['SCHOOL_ADMIN', 'COUNSELOR', 'ACADEMIC_COORDINATOR'], {
          category: 'SIMPADE_ALERT',
          severity: result.risk.riskLevel === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
          title: `Alerta SIMPADE (${result.risk.riskLevel}) — ${result.student.firstName} ${result.student.lastName}`,
          message: `Matrícula ${result.enrollment.enrollmentCode} en ${result.group.name} con puntaje de riesgo ${result.risk.riskScore}/100. Factores: ${result.risk.riskFactors.join(', ')}.`,
          targetUrl: '/admin?section=ACADEMIC_ENROLLMENTS&tab=ENROLLMENTS',
          entityType: 'ENROLLMENT',
          entityId: result.enrollment.id,
        })
        .catch(() => {});
    }

    // Alerta SSE si el grupo llegó al 100% de su cupo
    if (result.group.enrolledCount >= result.group.maxCapacity) {
      await this.notificationsService
        .notifyRoles(['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR'], {
          category: 'CAPACITY_ALERT',
          severity: 'WARNING',
          title: `Cupo completo en grupo ${result.group.name}`,
          message: `El grupo ${result.group.name} (${result.group.code}) alcanzó ${result.group.enrolledCount}/${result.group.maxCapacity} cupos.`,
          targetUrl: '/admin?section=ACADEMIC_STRUCTURE&tab=GROUPS',
          entityType: 'ACADEMIC_GROUP',
          entityId: result.group.id,
        })
        .catch(() => {});
    }

    return {
      ...result.enrollment,
      groupCapacity: result.group,
      simpadeProfile: {
        id: result.simpadeProfile.id,
        housingType: result.simpadeProfile.housingType,
        hasInternet: result.simpadeProfile.hasInternet,
        hasComputerOrTablet: result.simpadeProfile.hasComputerOrTablet,
        commuteMinutes: result.simpadeProfile.commuteMinutes,
        householdSize: result.simpadeProfile.householdSize,
        priorAbsencesCount: result.simpadeProfile.priorAbsencesCount,
        riskLevel: result.simpadeProfile.riskLevel,
        riskScore: Number(result.simpadeProfile.riskScore),
        riskFactors: result.risk.riskFactors,
        hasSensitiveNotes: Boolean(result.simpadeProfile.sensitiveCiphertext),
      },
    };
  }

  async updateEnrollment(
    id: string,
    dto: EnrollmentUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    if (dto.status === 'RETIRADO') {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Para retirar un estudiante utiliza el flujo oficial de retiro con causa SIMPADE (PATCH /api/enrollments/:id/withdraw).',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.enrollment.findFirst({
        where: { id, deletedAt: null },
        include: { student: true, academicGroup: true, simpadeProfile: true },
      });
      if (!current) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
      }

      await this.abacService.assertCampusAccess(actor.sub, current.academicGroup.campusId);

      // Si cambia el estado entre ocupante de cupo y no ocupante, bloquear grupo con FOR UPDATE
      const wasOccupying = SEAT_OCCUPYING_STATUSES.has(current.status);
      const nextStatus = dto.status ?? current.status;
      const willOccupy = SEAT_OCCUPYING_STATUSES.has(nextStatus);

      if (wasOccupying !== willOccupy) {
        const lockedRows = await tx.$queryRaw<LockedGroupRow[]>`
          SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
          FROM aca_grupos
          WHERE id = ${current.academicGroupId}
          FOR UPDATE
        `;
        const grp = lockedRows[0];
        if (!grp) {
          throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo no encontrado.', HttpStatus.NOT_FOUND);
        }

        if (willOccupy && Number(grp.enrolled_count) >= Number(grp.max_capacity)) {
          throw new DomainException(
            ErrorCode.GROUP_CAPACITY_EXCEEDED,
            `No se puede reactivar la matrícula porque el grupo ${grp.name} no tiene cupos (${grp.enrolled_count}/${grp.max_capacity}).`,
            HttpStatus.CONFLICT,
          );
        }

        if (willOccupy) {
          await tx.$executeRaw`UPDATE aca_grupos SET enrolled_count = enrolled_count + 1, updated_at = NOW(3) WHERE id = ${grp.id}`;
        } else {
          await tx.$executeRaw`UPDATE aca_grupos SET enrolled_count = GREATEST(0, enrolled_count - 1), updated_at = NOW(3) WHERE id = ${grp.id}`;
        }
      }

      const nextIsRepeating = dto.isRepeating ?? current.isRepeating;
      const nextIsOverAge = dto.isOverAge ?? current.isOverAge;

      const enr = await tx.enrollment.update({
        where: { id },
        data: {
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.simatExternalId !== undefined ? { simatExternalId: dto.simatExternalId || null } : {}),
          ...(dto.isRepeating !== undefined ? { isRepeating: dto.isRepeating } : {}),
          ...(dto.isOverAge !== undefined ? { isOverAge: dto.isOverAge } : {}),
          ...(dto.receivesPae !== undefined ? { receivesPae: dto.receivesPae } : {}),
          ...(dto.usesSchoolTransport !== undefined ? { usesSchoolTransport: dto.usesSchoolTransport } : {}),
          ...(dto.previousInstitution !== undefined
            ? { previousInstitution: dto.previousInstitution || null }
            : {}),
        },
      });

      if (current.simpadeProfile && (dto.isRepeating !== undefined || dto.isOverAge !== undefined)) {
        const risk = computeSimpadeRisk({
          isRepeating: nextIsRepeating,
          isOverAge: nextIsOverAge,
          priorAbsencesCount: current.simpadeProfile.priorAbsencesCount,
          hasInternet: current.simpadeProfile.hasInternet,
          hasComputerOrTablet: current.simpadeProfile.hasComputerOrTablet,
          commuteMinutes: current.simpadeProfile.commuteMinutes,
          conflictVictim: current.student.conflictVictim,
          stratum: current.student.stratum,
          hasPiar: current.student.hasPiar,
        });
        await tx.simpadeProfile.update({
          where: { id: current.simpadeProfile.id },
          data: { riskLevel: risk.riskLevel, riskScore: risk.riskScore },
        });
      }

      return { current, enr };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_UPDATED',
      entityType: 'ENROLLMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: {
        status: updated.current.status,
        isRepeating: updated.current.isRepeating,
        isOverAge: updated.current.isOverAge,
      },
      after: updated.enr,
    });

    return updated.enr;
  }

  /**
   * Traslada atómicamente a un estudiante a otro grupo del mismo año lectivo,
   * bloqueando ambos grupos en orden determinístico con `SELECT ... FOR UPDATE` (sin deadlocks).
   */
  async transferEnrollmentGroup(
    id: string,
    dto: EnrollmentTransferInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const result = await prisma.$transaction(async (tx) => {
      const enrollment = await tx.enrollment.findFirst({
        where: { id, deletedAt: null },
        include: { student: true },
      });
      if (!enrollment) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
      }
      if (!SEAT_OCCUPYING_STATUSES.has(enrollment.status)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `No puedes trasladar una matrícula en estado ${enrollment.status}.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (enrollment.academicGroupId === dto.targetAcademicGroupId) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El grupo destino debe ser diferente al grupo actual.',
          HttpStatus.BAD_REQUEST,
        );
      }

      // Bloqueo ordenado de ambas filas para evitar interbloqueos (deadlocks)
      const [firstId, secondId] = [enrollment.academicGroupId, dto.targetAcademicGroupId].sort();
      const [rowA] = await tx.$queryRaw<LockedGroupRow[]>`
        SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
        FROM aca_grupos WHERE id = ${firstId} FOR UPDATE
      `;
      const [rowB] = await tx.$queryRaw<LockedGroupRow[]>`
        SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
        FROM aca_grupos WHERE id = ${secondId} FOR UPDATE
      `;

      const sourceGroup = rowA?.id === enrollment.academicGroupId ? rowA : rowB;
      const targetGroup = rowA?.id === dto.targetAcademicGroupId ? rowA : rowB;

      if (!sourceGroup || !targetGroup || targetGroup.deleted_at || !targetGroup.is_active) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El grupo destino no existe o se encuentra inactivo.',
          HttpStatus.NOT_FOUND,
        );
      }

      if (targetGroup.academic_year_id !== enrollment.academicYearId) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Solo puedes trasladar al estudiante a un grupo del mismo año lectivo.',
          HttpStatus.BAD_REQUEST,
        );
      }

      await this.abacService.assertCampusAccess(actor.sub, sourceGroup.campus_id);
      await this.abacService.assertCampusAccess(actor.sub, targetGroup.campus_id);

      if (Number(targetGroup.enrolled_count) >= Number(targetGroup.max_capacity)) {
        throw new DomainException(
          ErrorCode.GROUP_CAPACITY_EXCEEDED,
          `El grupo destino ${targetGroup.name} no tiene cupos disponibles (${targetGroup.enrolled_count}/${targetGroup.max_capacity}).`,
          HttpStatus.CONFLICT,
          [{ field: 'targetAcademicGroupId', message: 'El grupo destino alcanzó su cupo máximo.' }],
        );
      }

      const updated = await tx.enrollment.update({
        where: { id },
        data: { academicGroupId: targetGroup.id },
      });

      await tx.$executeRaw`
        UPDATE aca_grupos SET enrolled_count = GREATEST(0, enrolled_count - 1), updated_at = NOW(3)
        WHERE id = ${sourceGroup.id}
      `;
      await tx.$executeRaw`
        UPDATE aca_grupos SET enrolled_count = enrolled_count + 1, updated_at = NOW(3)
        WHERE id = ${targetGroup.id}
      `;

      return {
        updated,
        sourceGroup: { id: sourceGroup.id, code: sourceGroup.code, name: sourceGroup.name },
        targetGroup: {
          id: targetGroup.id,
          code: targetGroup.code,
          name: targetGroup.name,
          enrolledCount: Number(targetGroup.enrolled_count) + 1,
          maxCapacity: Number(targetGroup.max_capacity),
        },
      };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_TRANSFERRED',
      entityType: 'ENROLLMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { academicGroup: result.sourceGroup },
      after: { academicGroup: result.targetGroup, reason: dto.reason ?? null },
    });

    return result;
  }

  /**
   * Registra retiro oficial (RETIRADO) con causa tipificada SIMPADE y libera cupo bajo FOR UPDATE.
   */
  async withdrawEnrollment(
    id: string,
    dto: EnrollmentWithdrawInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.enrollment.findFirst({
        where: { id, deletedAt: null },
        include: { student: true, academicGroup: true },
      });
      if (!current) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
      }
      if (current.status === 'RETIRADO') {
        throw new DomainException(
          ErrorCode.CONFLICT,
          'Esta matrícula ya se encuentra en estado RETIRADO.',
          HttpStatus.CONFLICT,
        );
      }

      await this.abacService.assertCampusAccess(actor.sub, current.academicGroup.campusId);

      const cause = await tx.withdrawalCauseCatalog.findFirst({
        where: { id: dto.withdrawalCauseId, isActive: true },
      });
      if (!cause) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La causa de retiro SIMPADE seleccionada no existe o está inactiva.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'withdrawalCauseId', message: 'Selecciona una causa SIMPADE válida.' }],
        );
      }

      // Bloquear fila del grupo con FOR UPDATE para liberar el cupo de forma segura
      await tx.$queryRaw`SELECT id FROM aca_grupos WHERE id = ${current.academicGroupId} FOR UPDATE`;

      const updated = await tx.enrollment.update({
        where: { id },
        data: {
          status: 'RETIRADO',
          withdrawnAt: dto.withdrawnAt ? new Date(dto.withdrawnAt) : new Date(),
          withdrawalCauseId: cause.id,
          withdrawalNotes: dto.withdrawalNotes || null,
        },
        include: { withdrawalCause: true },
      });

      if (SEAT_OCCUPYING_STATUSES.has(current.status)) {
        await tx.$executeRaw`
          UPDATE aca_grupos
          SET enrolled_count = GREATEST(0, enrolled_count - 1), updated_at = NOW(3)
          WHERE id = ${current.academicGroupId}
        `;
      }

      return { current, updated, cause };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_WITHDRAWN',
      entityType: 'ENROLLMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { status: result.current.status },
      after: {
        status: 'RETIRADO',
        withdrawalCause: result.cause.simpadeCode,
        withdrawalNotes: dto.withdrawalNotes || null,
      },
    });

    await this.notificationsService
      .notifyRoles(['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'COUNSELOR'], {
        category: 'SIMPADE_WITHDRAWAL',
        severity: 'WARNING',
        title: `Retiro SIMPADE registrado — ${result.current.student.firstName} ${result.current.student.lastName}`,
        message: `Causa ${result.cause.simpadeCode} (${result.cause.name}) en grupo ${result.current.academicGroup.name}.`,
        targetUrl: '/admin?section=ACADEMIC_ENROLLMENTS&tab=ENROLLMENTS',
        entityType: 'ENROLLMENT',
        entityId: id,
      })
      .catch(() => {});

    return result.updated;
  }

  // ===========================================================================
  // 5. PERFIL SIMPADE Y CIFRADO AES-256-GCM (est_perfiles_simpade + ABAC-06)
  // ===========================================================================

  async upsertSimpadeProfile(
    enrollmentId: string,
    dto: SimpadeProfileUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const enrollment = await prisma.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      include: { student: true, academicGroup: true, simpadeProfile: true },
    });

    if (!enrollment) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, enrollment.academicGroup.campusId);

    const risk = computeSimpadeRisk({
      isRepeating: enrollment.isRepeating,
      isOverAge: enrollment.isOverAge,
      priorAbsencesCount: dto.priorAbsencesCount ?? 0,
      hasInternet: dto.hasInternet ?? null,
      hasComputerOrTablet: dto.hasComputerOrTablet ?? null,
      commuteMinutes: dto.commuteMinutes ?? null,
      conflictVictim: enrollment.student.conflictVictim,
      stratum: enrollment.student.stratum,
      hasPiar: enrollment.student.hasPiar,
    });

    let sensitivePatch:
      | {
          sensitiveCiphertext: string | null;
          sensitiveIv: string | null;
          sensitiveAuthTag: string | null;
          sensitiveEncryptedDek: string | null;
          keyVersion?: number;
        }
      | undefined;

    if (dto.sensitiveNotes !== undefined) {
      if (dto.sensitiveNotes && dto.sensitiveNotes.trim().length > 0) {
        const env = this.envelopeCrypto.encryptEnvelope(dto.sensitiveNotes.trim());
        sensitivePatch = {
          sensitiveCiphertext: env.ciphertext,
          sensitiveIv: env.iv,
          sensitiveAuthTag: env.authTag,
          sensitiveEncryptedDek: env.encryptedDek,
          keyVersion: env.keyVersion,
        };
      } else {
        sensitivePatch = {
          sensitiveCiphertext: null,
          sensitiveIv: null,
          sensitiveAuthTag: null,
          sensitiveEncryptedDek: null,
        };
      }
    }

    const saved = await prisma.$transaction(async (tx) => {
      const profile = await tx.simpadeProfile.upsert({
        where: { enrollmentId },
        create: {
          enrollmentId,
          housingType: dto.housingType || null,
          hasInternet: dto.hasInternet ?? null,
          hasComputerOrTablet: dto.hasComputerOrTablet ?? null,
          commuteMinutes: dto.commuteMinutes ?? null,
          householdSize: dto.householdSize ?? null,
          priorAbsencesCount: dto.priorAbsencesCount ?? 0,
          riskLevel: risk.riskLevel,
          riskScore: risk.riskScore,
          ...(sensitivePatch ?? {}),
        },
        update: {
          housingType: dto.housingType ?? null,
          hasInternet: dto.hasInternet ?? null,
          hasComputerOrTablet: dto.hasComputerOrTablet ?? null,
          commuteMinutes: dto.commuteMinutes ?? null,
          householdSize: dto.householdSize ?? null,
          priorAbsencesCount: dto.priorAbsencesCount ?? 0,
          riskLevel: risk.riskLevel,
          riskScore: risk.riskScore,
          ...(sensitivePatch ?? {}),
        },
      });

      if (dto.sensitiveNotes !== undefined) {
        await tx.sensitiveDataAccessLog.create({
          data: {
            userId: actor.sub,
            resourceType: 'SIMPADE_SENSITIVE',
            resourceId: profile.id,
            accessAction: enrollment.simpadeProfile ? 'UPDATE' : 'CREATE',
            justification: 'Actualización de factores sociofamiliares sensibles SIMPADE',
            ipAddress: meta.ipAddress?.slice(0, 45) ?? null,
            requestId: meta.requestId?.slice(0, 64) ?? null,
          },
        });
      }

      return profile;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIMPADE_PROFILE_UPSERTED',
      entityType: 'SIMPADE_PROFILE',
      entityId: saved.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        enrollmentId,
        riskLevel: saved.riskLevel,
        riskScore: Number(saved.riskScore),
        hasSensitiveNotes: Boolean(saved.sensitiveCiphertext),
      },
    });

    const prevLevel = enrollment.simpadeProfile?.riskLevel;
    if (
      (risk.riskLevel === 'HIGH' || risk.riskLevel === 'CRITICAL') &&
      prevLevel !== risk.riskLevel
    ) {
      await this.notificationsService
        .notifyRoles(['SCHOOL_ADMIN', 'COUNSELOR', 'ACADEMIC_COORDINATOR'], {
          category: 'SIMPADE_ALERT',
          severity: risk.riskLevel === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
          title: `Riesgo SIMPADE ${risk.riskLevel} — ${enrollment.student.firstName} ${enrollment.student.lastName}`,
          message: `Puntaje actualizado a ${risk.riskScore}/100 en ${enrollment.academicGroup.name}. Factores: ${risk.riskFactors.join(', ')}.`,
          targetUrl: '/admin?section=ACADEMIC_ENROLLMENTS&tab=ENROLLMENTS',
          entityType: 'ENROLLMENT',
          entityId: enrollmentId,
        })
        .catch(() => {});
    }

    return {
      id: saved.id,
      enrollmentId: saved.enrollmentId,
      housingType: saved.housingType,
      hasInternet: saved.hasInternet,
      hasComputerOrTablet: saved.hasComputerOrTablet,
      commuteMinutes: saved.commuteMinutes,
      householdSize: saved.householdSize,
      priorAbsencesCount: saved.priorAbsencesCount,
      riskLevel: saved.riskLevel,
      riskScore: Number(saved.riskScore),
      riskFactors: risk.riskFactors,
      hasSensitiveNotes: Boolean(saved.sensitiveCiphertext),
      updatedAt: saved.updatedAt,
    };
  }

  /**
   * ABAC-06: Descifra notas sociofamiliares sensibles del perfil SIMPADE y registra auditoría en aud_datos_sensibles.
   */
  async readSensitiveSimpadeNotes(
    enrollmentId: string,
    justification: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const enrollment = await prisma.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      include: { academicGroup: true, simpadeProfile: true },
    });

    if (!enrollment || !enrollment.simpadeProfile) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Perfil SIMPADE no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, enrollment.academicGroup.campusId);

    const sp = enrollment.simpadeProfile;
    let decryptedNotes: string | null = null;
    if (
      sp.sensitiveCiphertext &&
      sp.sensitiveIv &&
      sp.sensitiveAuthTag &&
      sp.sensitiveEncryptedDek
    ) {
      decryptedNotes = this.envelopeCrypto.decryptEnvelope({
        ciphertext: sp.sensitiveCiphertext,
        iv: sp.sensitiveIv,
        authTag: sp.sensitiveAuthTag,
        encryptedDek: sp.sensitiveEncryptedDek,
        keyVersion: sp.keyVersion,
      });
    }

    await prisma.sensitiveDataAccessLog.create({
      data: {
        userId: actor.sub,
        resourceType: 'SIMPADE_SENSITIVE',
        resourceId: sp.id,
        accessAction: 'READ',
        justification: justification.trim().slice(0, 255) || 'Consulta autorizada de ficha SIMPADE',
        ipAddress: meta.ipAddress?.slice(0, 45) ?? null,
        requestId: meta.requestId?.slice(0, 64) ?? null,
      },
    });

    return {
      enrollmentId,
      simpadeProfileId: sp.id,
      sensitiveNotes: decryptedNotes,
    };
  }
}
