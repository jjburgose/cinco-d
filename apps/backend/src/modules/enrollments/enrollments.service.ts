import { HttpStatus, Injectable } from '@nestjs/common';
import type {
  DocumentType,
  Prisma as TenantPrisma,
  PublicRegistrationRequest,
} from '@prisma/client-tenant';
import { ErrorCode, type DropoutRiskLevelCode } from '@cincod/shared-types';
import {
  compareSimatGroups,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  resolveInstitutionalSettings,
  type ApproveRegistrationOptionsInput,
  type BasicStudentInlineInput,
  type EnrollmentCreateInput,
  type EnrollmentFormalizeInput,
  type EnrollmentTransferInput,
  type EnrollmentUpdateInput,
  type EnrollmentWithdrawInput,
  type GuardianCreateInput,
  type GuardianUpdateInput,
  type InscriptionCreateInput,
  type SimpadeProfileUpsertInput,
  type StudentCreateInput,
  type StudentGuardianInlineUpsertInput,
  type StudentGuardianLinkInput,
  type StudentUpdateInput,
  type WithdrawalCauseCreateInput,
  type WithdrawalCauseUpdateInput,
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
  name: string | null;
  max_capacity: number;
  enrolled_count: number;
  is_active: number | boolean;
  deleted_at: Date | null;
}

// Solo MATRICULADO consume cupo definitivo en aca_grupos.enrolled_count; INSCRITO se contabiliza aparte.
const SEAT_OCCUPYING_STATUSES = new Set(['MATRICULADO']);

interface RegistrationPayloadData {
  middleName?: string | null;
  secondLastName?: string | null;
  birthDate?: string | null;
  biologicalSex?: 'M' | 'F' | 'INTERSEX' | 'UNSPECIFIED';
  address?: string | null;
  residenceZone?: 'URBANA' | 'RURAL' | null;
  desiredAcademicYearId?: string | null;
  desiredCampusId?: string | null;
  desiredShiftId?: string | null;
  desiredGradeLevelId?: string | null;
  guardianData?: {
    documentType: DocumentType;
    documentNumber: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    relationship?: string;
    isPrimaryGuardian?: boolean;
  } | null;
  studentData?: {
    documentType: DocumentType;
    documentNumber: string;
    firstName: string;
    middleName?: string | null;
    lastName: string;
    secondLastName?: string | null;
    birthDate: string;
    biologicalSex?: 'M' | 'F' | 'INTERSEX' | 'UNSPECIFIED';
    relationship?: string;
    isPrimaryGuardian?: boolean;
  } | null;
}

function summarizeGuardians(
  links: Array<{
    relationship: string;
    isPrimaryGuardian: boolean;
    isFinancialPayer: boolean;
    canPickUp: boolean;
    guardian: {
      id: string;
      documentType?: string;
      documentNumber?: string;
      firstName: string;
      lastName: string;
      phone: string | null;
      email: string | null;
      address?: string | null;
      occupation?: string | null;
      educationLevel?: string | null;
    };
  }>,
) {
  const primaryLink = links.find((g) => g.isPrimaryGuardian) ?? null;
  return {
    guardiansCount: links.length,
    hasPrimaryGuardian: Boolean(primaryLink),
    missingGuardianWarning: !primaryLink,
    primaryGuardian: primaryLink
      ? {
          id: primaryLink.guardian.id,
          documentType: primaryLink.guardian.documentType ?? null,
          documentNumber: primaryLink.guardian.documentNumber ?? null,
          firstName: primaryLink.guardian.firstName,
          lastName: primaryLink.guardian.lastName,
          fullName: `${primaryLink.guardian.firstName} ${primaryLink.guardian.lastName}`.trim(),
          phone: primaryLink.guardian.phone,
          email: primaryLink.guardian.email,
          address: primaryLink.guardian.address ?? null,
          relationship: primaryLink.relationship,
        }
      : null,
  };
}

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
    const settings = resolveInstitutionalSettings(
      cfg?.normativeRulesJson,
      cfg?.normativePresetCode,
    );
    return {
      presetCode: cfg?.normativePresetCode ?? 'COLOMBIA_MEN',
      ...settings,
    };
  }

  private generateCode(prefix: string): string {
    const year = new Date().getFullYear();
    const rand = Math.floor(100000 + Math.random() * 900000);
    return `${prefix}-${year}-${rand}`;
  }

  /**
   * Busca un estudiante por documento (reactivando si fue archivado) o crea una ficha básica.
   * Evita duplicados por (documentType, documentNumber) dentro de una transacción.
   */
  private async resolveOrCreateBasicStudentInTx(
    tx: TenantPrisma.TransactionClient,
    input: BasicStudentInlineInput,
    userId?: string | null,
  ) {
    const existing = await tx.student.findUnique({
      where: {
        documentType_documentNumber: {
          documentType: input.documentType,
          documentNumber: input.documentNumber.trim(),
        },
      },
    });

    if (existing) {
      const needsUpdate =
        Boolean(existing.deletedAt) ||
        Boolean(userId && !existing.userId) ||
        Boolean(input.residenceAddress && !existing.residenceAddress) ||
        Boolean(input.residenceZone && !existing.residenceZone);

      if (!needsUpdate) {
        return { student: existing, created: false };
      }

      const updated = await tx.student.update({
        where: { id: existing.id },
        data: {
          deletedAt: null,
          ...(userId && !existing.userId ? { userId } : {}),
          ...(existing.deletedAt
            ? {
                firstName: input.firstName,
                middleName: input.middleName || null,
                lastName: input.lastName,
                secondLastName: input.secondLastName || null,
                birthDate: new Date(input.birthDate),
                biologicalSex: input.biologicalSex,
              }
            : {}),
          ...(input.residenceAddress && !existing.residenceAddress
            ? { residenceAddress: input.residenceAddress }
            : {}),
          ...(input.residenceZone && !existing.residenceZone
            ? { residenceZone: input.residenceZone }
            : {}),
        },
      });
      return { student: updated, created: false };
    }

    let studentCode = this.generateCode('EST');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const existsCode = await tx.student.findUnique({ where: { studentCode }, select: { id: true } });
      if (!existsCode) break;
      studentCode = this.generateCode('EST');
    }

    const created = await tx.student.create({
      data: {
        userId: userId || null,
        studentCode,
        documentType: input.documentType,
        documentNumber: input.documentNumber.trim(),
        firstName: input.firstName,
        middleName: input.middleName || null,
        lastName: input.lastName,
        secondLastName: input.secondLastName || null,
        birthDate: new Date(input.birthDate),
        biologicalSex: input.biologicalSex ?? 'UNSPECIFIED',
        birthCountryCode: 'CO',
        residenceAddress: input.residenceAddress || null,
        residenceZone: input.residenceZone || null,
      },
    });

    return { student: created, created: true };
  }

  /**
   * Garantiza la regla estricta de "un único acudiente principal":
   * - Si el estudiante no tiene acudientes, el primero queda principal automáticamente.
   * - Si se marca `isPrimaryGuardian = true`, desmarca los demás atómicamente.
   * - Impide desmarcar al único acudiente principal sin designar otro.
   */
  private async upsertStudentGuardianLinkInTx(
    tx: TenantPrisma.TransactionClient,
    studentId: string,
    guardianId: string,
    options: {
      relationship: string;
      isPrimaryGuardian?: boolean;
      isFinancialPayer?: boolean;
      canPickUp?: boolean;
      strictRejectUnmarkPrimary?: boolean;
    },
  ) {
    const existingLinks = await tx.studentGuardian.findMany({ where: { studentId } });
    const currentLink = existingLinks.find((l) => l.guardianId === guardianId);
    const otherPrimary = existingLinks.find(
      (l) => l.guardianId !== guardianId && l.isPrimaryGuardian,
    );

    let shouldBePrimary: boolean;
    if (existingLinks.length === 0) {
      shouldBePrimary = true;
    } else if (options.isPrimaryGuardian === true) {
      shouldBePrimary = true;
    } else if (currentLink?.isPrimaryGuardian && options.isPrimaryGuardian === false) {
      if (options.strictRejectUnmarkPrimary) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Debe existir exactamente un acudiente principal. Para cambiarlo, marca otro acudiente como principal.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'isPrimaryGuardian', message: 'Designa otro acudiente principal antes de desmarcar este.' }],
        );
      }
      shouldBePrimary = true;
    } else if (!otherPrimary && (!currentLink || !currentLink.isPrimaryGuardian)) {
      // Garantía defensiva si por datos previos no hubiera principal
      shouldBePrimary = true;
    } else {
      shouldBePrimary = false;
    }

    if (shouldBePrimary) {
      await tx.studentGuardian.updateMany({
        where: { studentId, guardianId: { not: guardianId }, isPrimaryGuardian: true },
        data: { isPrimaryGuardian: false },
      });
    }

    return tx.studentGuardian.upsert({
      where: { studentId_guardianId: { studentId, guardianId } },
      update: {
        relationship: options.relationship,
        isPrimaryGuardian: shouldBePrimary,
        isFinancialPayer: options.isFinancialPayer ?? currentLink?.isFinancialPayer ?? false,
        canPickUp: options.canPickUp ?? currentLink?.canPickUp ?? true,
      },
      create: {
        studentId,
        guardianId,
        relationship: options.relationship,
        isPrimaryGuardian: shouldBePrimary,
        isFinancialPayer: options.isFinancialPayer ?? false,
        canPickUp: options.canPickUp ?? true,
      },
      include: { guardian: true },
    });
  }

  /**
   * Reutiliza un acudiente existente (actualizando residencia/contacto si se envía)
   * o crea uno nuevo (evitando duplicados por documento) y lo vincula al estudiante
   * aplicando la regla de único acudiente principal.
   */
  private async applyInlineGuardianInTx(
    tx: TenantPrisma.TransactionClient,
    studentId: string,
    dto: StudentGuardianInlineUpsertInput,
    userId?: string | null,
  ) {
    let guardianId: string;
    let guardianCreated = false;

    if (dto.mode === 'EXISTING') {
      const existing = await tx.guardian.findFirst({
        where: { id: dto.guardianId, deletedAt: null },
      });
      if (!existing) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El acudiente seleccionado no existe en el directorio.',
          HttpStatus.NOT_FOUND,
          [{ field: 'guardian.guardianId', message: 'Acudiente no encontrado.' }],
        );
      }

      const uc = dto.updateContact;
      const hasContactUpdate =
        Boolean(uc) &&
        (uc!.address !== undefined ||
          uc!.phone !== undefined ||
          uc!.email !== undefined ||
          uc!.occupation !== undefined ||
          uc!.educationLevel !== undefined);

      if (hasContactUpdate || (userId && !existing.userId)) {
        await tx.guardian.update({
          where: { id: existing.id },
          data: {
            ...(userId && !existing.userId ? { userId } : {}),
            ...(uc?.address !== undefined ? { address: uc.address || null } : {}),
            ...(uc?.phone !== undefined ? { phone: uc.phone || null } : {}),
            ...(uc?.email !== undefined ? { email: uc.email || null } : {}),
            ...(uc?.occupation !== undefined ? { occupation: uc.occupation || null } : {}),
            ...(uc?.educationLevel !== undefined
              ? { educationLevel: uc.educationLevel || null }
              : {}),
          },
        });
      }
      guardianId = existing.id;
    } else {
      const existing = await tx.guardian.findUnique({
        where: {
          documentType_documentNumber: {
            documentType: dto.documentType,
            documentNumber: dto.documentNumber.trim(),
          },
        },
      });

      if (existing) {
        await tx.guardian.update({
          where: { id: existing.id },
          data: {
            deletedAt: null,
            ...(userId && !existing.userId ? { userId } : {}),
            firstName: dto.firstName,
            lastName: dto.lastName,
            ...(dto.email !== undefined ? { email: dto.email || null } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone || null } : {}),
            ...(dto.address !== undefined ? { address: dto.address || null } : {}),
            ...(dto.educationLevel !== undefined
              ? { educationLevel: dto.educationLevel || null }
              : {}),
            ...(dto.occupation !== undefined ? { occupation: dto.occupation || null } : {}),
          },
        });
        guardianId = existing.id;
      } else {
        const created = await tx.guardian.create({
          data: {
            userId: userId || null,
            documentType: dto.documentType,
            documentNumber: dto.documentNumber.trim(),
            firstName: dto.firstName,
            lastName: dto.lastName,
            email: dto.email || null,
            phone: dto.phone || null,
            address: dto.address || null,
            educationLevel: dto.educationLevel || null,
            occupation: dto.occupation || null,
          },
        });
        guardianId = created.id;
        guardianCreated = true;
      }
    }

    const link = await this.upsertStudentGuardianLinkInTx(tx, studentId, guardianId, {
      relationship: dto.relationship,
      isPrimaryGuardian: dto.isPrimaryGuardian,
      isFinancialPayer: dto.isFinancialPayer,
      canPickUp: dto.canPickUp,
      strictRejectUnmarkPrimary: false,
    });

    return { link, guardianCreated };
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

  async lookupStudentByDocument(documentType: string, documentNumber: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const trimmedNumber = documentNumber.trim();
    if (!documentType || !trimmedNumber) {
      return { found: false, student: null };
    }

    const student = await prisma.student.findFirst({
      where: {
        documentType: documentType as DocumentType,
        documentNumber: trimmedNumber,
        deletedAt: null,
      },
      include: {
        guardians: {
          include: { guardian: true },
          orderBy: { isPrimaryGuardian: 'desc' },
        },
        enrollments: {
          where: { deletedAt: null },
          orderBy: { academicYear: { yearCode: 'desc' } },
          take: 5,
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
            academicGroup: {
              include: {
                campus: { select: { id: true, code: true, name: true } },
                shift: { select: { id: true, code: true, name: true } },
                gradeLevel: { select: { id: true, code: true, name: true } },
              },
            },
          },
        },
      },
    });

    if (!student) {
      return { found: false, student: null };
    }

    return {
      found: true,
      student: {
        ...student,
        fullName: [student.firstName, student.middleName, student.lastName, student.secondLastName]
          .filter(Boolean)
          .join(' '),
        age: computeAgeYears(student.birthDate),
        ...summarizeGuardians(student.guardians),
      },
    };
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
      const uc = dto.updateContact;
      if (
        uc &&
        (uc.address !== undefined ||
          uc.phone !== undefined ||
          uc.email !== undefined ||
          uc.occupation !== undefined ||
          uc.educationLevel !== undefined)
      ) {
        await tx.guardian.update({
          where: { id: dto.guardianId },
          data: {
            ...(uc.address !== undefined ? { address: uc.address || null } : {}),
            ...(uc.phone !== undefined ? { phone: uc.phone || null } : {}),
            ...(uc.email !== undefined ? { email: uc.email || null } : {}),
            ...(uc.occupation !== undefined ? { occupation: uc.occupation || null } : {}),
            ...(uc.educationLevel !== undefined
              ? { educationLevel: uc.educationLevel || null }
              : {}),
          },
        });
      }

      return this.upsertStudentGuardianLinkInTx(tx, studentId, dto.guardianId, {
        relationship: dto.relationship,
        isPrimaryGuardian: dto.isPrimaryGuardian,
        isFinancialPayer: dto.isFinancialPayer,
        canPickUp: dto.canPickUp,
        strictRejectUnmarkPrimary: true,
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

  async setPrimaryGuardian(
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
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Vínculo estudiante-acudiente no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.studentGuardian.updateMany({
        where: { studentId, guardianId: { not: guardianId }, isPrimaryGuardian: true },
        data: { isPrimaryGuardian: false },
      });
      return tx.studentGuardian.update({
        where: { studentId_guardianId: { studentId, guardianId } },
        data: { isPrimaryGuardian: true },
        include: { guardian: true },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'STUDENT_PRIMARY_GUARDIAN_CHANGED',
      entityType: 'STUDENT',
      entityId: studentId,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { guardianId, guardianName: `${updated.guardian.firstName} ${updated.guardian.lastName}` },
    });

    return updated;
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

    const promotedGuardianId = await prisma.$transaction(async (tx) => {
      await tx.studentGuardian.delete({
        where: { studentId_guardianId: { studentId, guardianId } },
      });

      if (existing.isPrimaryGuardian) {
        const nextCandidate = await tx.studentGuardian.findFirst({
          where: { studentId },
          orderBy: { id: 'asc' },
        });
        if (nextCandidate) {
          await tx.studentGuardian.update({
            where: { id: nextCandidate.id },
            data: { isPrimaryGuardian: true },
          });
          return nextCandidate.guardianId;
        }
      }
      return null;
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
      after: { promotedGuardianId },
    });

    return { studentId, guardianId, unlinked: true, promotedGuardianId };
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
      shiftId?: string;
      gradeLevelId?: string;
      status?: string;
      riskLevel?: string;
      missingGuardian?: boolean;
      search?: string;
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

    const q = filters.search?.trim();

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
          ...(filters.shiftId ? { shiftId: filters.shiftId } : {}),
          ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
        },
        ...(filters.missingGuardian
          ? {
              student: {
                guardians: {
                  none: { isPrimaryGuardian: true },
                },
              },
            }
          : {}),
        ...(q
          ? {
              OR: [
                { enrollmentCode: { contains: q } },
                { student: { firstName: { contains: q } } },
                { student: { lastName: { contains: q } } },
                { student: { documentNumber: { contains: q } } },
                { student: { studentCode: { contains: q } } },
              ],
            }
          : {}),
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
              include: {
                guardian: {
                  select: {
                    id: true,
                    documentType: true,
                    documentNumber: true,
                    firstName: true,
                    lastName: true,
                    phone: true,
                    email: true,
                    address: true,
                    occupation: true,
                    educationLevel: true,
                  },
                },
              },
              orderBy: { isPrimaryGuardian: 'desc' },
            },
          },
        },
        academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true } },
        academicGroup: {
          include: {
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true, simatCode: true } },
            gradeLevel: {
              select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
            },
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

    return rows.map((row) => {
      const guardianSummary = summarizeGuardians(row.student.guardians);
      return {
        ...row,
        ...guardianSummary,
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
      };
    });
  }

  /**
   * Crea matrícula escolar directa (o desde estudiante existente) garantizando control estricto de cupos
   * mediante bloqueo pesimista `SELECT ... FOR UPDATE` sobre `aca_grupos` en MariaDB 11.
   * No bloquea si falta acudiente principal, pero retorna `missingGuardianWarning: true`.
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

      // 3. Verificar año lectivo abierto y resolver estudiante (existente o inline para matrícula directa)
      const year = await tx.academicYear.findFirst({ where: { id: dto.academicYearId, deletedAt: null } });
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

      let student;
      if (dto.studentId) {
        student = await tx.student.findFirst({ where: { id: dto.studentId, deletedAt: null } });
        if (!student) {
          throw new DomainException(ErrorCode.NOT_FOUND, 'Estudiante no encontrado.', HttpStatus.NOT_FOUND);
        }
      } else if (dto.student) {
        const resolved = await this.resolveOrCreateBasicStudentInTx(tx, dto.student);
        student = resolved.student;
      } else {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Debe seleccionar un estudiante existente o ingresar sus datos básicos.',
          HttpStatus.BAD_REQUEST,
        );
      }

      // 4. Evitar doble matrícula en el mismo año lectivo
      const existingEnrollment = await tx.enrollment.findUnique({
        where: {
          studentId_academicYearId: {
            studentId: student.id,
            academicYearId: dto.academicYearId,
          },
        },
      });
      if (existingEnrollment && !existingEnrollment.deletedAt) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El estudiante ${student.firstName} ${student.lastName} ya tiene registro (${existingEnrollment.enrollmentCode} - ${existingEnrollment.status}) en el año ${year.yearCode}.`,
          HttpStatus.CONFLICT,
          [{ field: 'studentId', message: 'El estudiante ya tiene inscripción o matrícula en este año lectivo.' }],
        );
      }

      // 5. Validar cupo máximo (si enforceGroupCapacity = true bloquea; por defecto advierte sin bloquear)
      const occupiesSeat = SEAT_OCCUPYING_STATUSES.has(dto.status);
      const currentEnrolled = Number(group.enrolled_count);
      const maxCapacity = Number(group.max_capacity);
      const isOvercapacity = occupiesSeat && currentEnrolled >= maxCapacity;

      if (!norm.allowDirectEnrollmentWithoutInscription && dto.status === 'MATRICULADO') {
        const admMod = await tx.tenantModule.findUnique({
          where: { moduleCode: 'admissions' },
          select: { isEnabled: true },
        });
        if (admMod?.isEnabled) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'La institución requiere registrar primero la inscripción del estudiante antes de formalizar matrícula (Configuración Global).',
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      if (isOvercapacity && norm.enforceGroupCapacity) {
        throw new DomainException(
          ErrorCode.GROUP_CAPACITY_EXCEEDED,
          `El grupo ${formatAcademicGroupShortLabel(group, { prefixIfEmpty: false })} alcanzó su cupo máximo (${currentEnrolled}/${maxCapacity}).`,
          HttpStatus.CONFLICT,
          [
            {
              field: 'academicGroupId',
              message: `Sin cupos disponibles (${currentEnrolled}/${maxCapacity}).`,
            },
          ],
        );
      }

      // 5.5 Vincular o actualizar acudiente inline si se envió en el paso 3
      if (dto.guardian) {
        await this.applyInlineGuardianInTx(tx, student.id, dto.guardian);
      }

      if (norm.requirePrimaryGuardianOnEnrollment && dto.status === 'MATRICULADO') {
        const hasPrimary = await tx.studentGuardian.findFirst({
          where: { studentId: student.id, isPrimaryGuardian: true },
          select: { id: true },
        });
        if (!hasPrimary) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'La configuración institucional exige asignar un acudiente principal para formalizar la matrícula.',
            HttpStatus.BAD_REQUEST,
            [{ field: 'guardian', message: 'Asigna un acudiente principal.' }],
          );
        }
      }

      // 6. Crear matrícula y perfil SIMPADE inicial (con cifrado AES-256-GCM en factores sensibles)
      const codePrefix =
        dto.status === 'INSCRITO' ? norm.inscriptionCodePrefix : norm.enrollmentCodePrefix;
      const enrollmentCode =
        dto.enrollmentCode?.trim() ||
        `${codePrefix}-${year.yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;

      const createdEnrollment = await tx.enrollment.create({
        data: {
          enrollmentCode,
          studentId: student.id,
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

      // 7. Incrementar atómicamente enrolled_count en aca_grupos (solo si MATRICULADO)
      const nextEnrolledCount = occupiesSeat ? currentEnrolled + 1 : currentEnrolled;
      if (occupiesSeat) {
        await tx.$executeRaw`
          UPDATE aca_grupos
          SET enrolled_count = enrolled_count + 1, updated_at = NOW(3)
          WHERE id = ${group.id}
        `;
      }

      const studentGuardians = await tx.studentGuardian.findMany({
        where: { studentId: student.id },
        include: { guardian: true },
        orderBy: { isPrimaryGuardian: 'desc' },
      });

      return {
        enrollment: createdEnrollment,
        simpadeProfile,
        risk,
        student,
        overcapacityWarning: nextEnrolledCount > maxCapacity,
        guardianSummary: summarizeGuardians(studentGuardians),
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
        missingGuardianWarning: result.guardianSummary.missingGuardianWarning,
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
          message: `Matrícula ${result.enrollment.enrollmentCode} en ${formatAcademicGroupShortLabel(result.group)} con puntaje de riesgo ${result.risk.riskScore}/100. Factores: ${result.risk.riskFactors.join(', ')}.`,
          targetUrl: '/admin?section=ACADEMIC_ENROLLMENTS&tab=ENROLLMENTS',
          entityType: 'ENROLLMENT',
          entityId: result.enrollment.id,
        })
        .catch(() => {});
    }

    // Alerta SSE si el grupo llegó al 100% de su cupo
    if (SEAT_OCCUPYING_STATUSES.has(dto.status) && result.group.enrolledCount >= result.group.maxCapacity) {
      await this.notificationsService
        .notifyRoles(['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR'], {
          category: 'CAPACITY_ALERT',
          severity: 'WARNING',
          title: `Cupo completo en ${formatAcademicGroupShortLabel(result.group)}`,
          message: `El grupo ${formatAcademicGroupShortLabel(result.group, { prefixIfEmpty: false })} alcanzó ${result.group.enrolledCount}/${result.group.maxCapacity} cupos.`,
          targetUrl: '/admin?section=ACADEMIC_STRUCTURE&tab=GROUPS',
          entityType: 'ACADEMIC_GROUP',
          entityId: result.group.id,
        })
        .catch(() => {});
    }

    return {
      ...result.enrollment,
      ...result.guardianSummary,
      overcapacityWarning: result.overcapacityWarning,
      student: {
        ...result.student,
        fullName: [
          result.student.firstName,
          result.student.middleName,
          result.student.lastName,
          result.student.secondLastName,
        ]
          .filter(Boolean)
          .join(' '),
      },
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

  /**
   * Módulo `admissions`: Registra una inscripción interna (estado INSCRITO) por pasos:
   * Oferta (Año → Sede → Jornada → Grado → Grupo opcional) → Datos básicos estudiante → Acudiente opcional.
   * NO consume cupo definitivo (enrolled_count) hasta ser formalizada como MATRICULADO.
   */
  async createInscription(
    dto: InscriptionCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();
    await this.abacService.assertCampusAccess(actor.sub, dto.campusId);

    if (norm.requireGroupOnInscription && !dto.academicGroupId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La configuración institucional exige seleccionar un grupo al registrar la inscripción.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'academicGroupId', message: 'Selecciona un grupo académico.' }],
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const year = await tx.academicYear.findFirst({
        where: { id: dto.academicYearId, deletedAt: null },
      });
      if (!year) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
      }
      if (year.isClosed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El año lectivo ${year.name} está cerrado y no admite nuevas inscripciones.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      // Resolver grupo (explícito o primero activo que coincida con Año/Sede/Jornada/Grado)
      const group = dto.academicGroupId
        ? await tx.academicGroup.findFirst({
            where: {
              id: dto.academicGroupId,
              academicYearId: dto.academicYearId,
              campusId: dto.campusId,
              shiftId: dto.shiftId,
              gradeLevelId: dto.gradeLevelId,
              isActive: true,
              deletedAt: null,
            },
            include: { campus: true, shift: true, gradeLevel: true },
          })
        : await tx.academicGroup.findFirst({
            where: {
              academicYearId: dto.academicYearId,
              campusId: dto.campusId,
              shiftId: dto.shiftId,
              gradeLevelId: dto.gradeLevelId,
              isActive: true,
              deletedAt: null,
            },
            orderBy: { code: 'asc' },
            include: { campus: true, shift: true, gradeLevel: true },
          });

      if (!group) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'No existe un grupo activo configurado para el Año, Sede, Jornada y Grado seleccionados. Configúralo primero en Grupos y Cupos.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'academicGroupId', message: 'Sin grupos activos para la oferta seleccionada.' }],
        );
      }

      let student;
      if (dto.existingStudentId) {
        student = await tx.student.findFirst({
          where: { id: dto.existingStudentId, deletedAt: null },
        });
        if (!student) {
          throw new DomainException(ErrorCode.NOT_FOUND, 'Estudiante no encontrado.', HttpStatus.NOT_FOUND);
        }
      } else if (dto.student) {
        const resolved = await this.resolveOrCreateBasicStudentInTx(tx, dto.student);
        student = resolved.student;
      } else {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Debe seleccionar un estudiante existente o ingresar los datos básicos de identidad.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const existing = await tx.enrollment.findUnique({
        where: {
          studentId_academicYearId: {
            studentId: student.id,
            academicYearId: dto.academicYearId,
          },
        },
      });
      if (existing && !existing.deletedAt) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El estudiante ${student.firstName} ${student.lastName} ya se encuentra en estado ${existing.status} (${existing.enrollmentCode}) para el año ${year.yearCode}.`,
          HttpStatus.CONFLICT,
        );
      }

      if (dto.guardian) {
        await this.applyInlineGuardianInTx(tx, student.id, dto.guardian);
      }

      const enrollmentCode = `${norm.inscriptionCodePrefix}-${year.yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;
      const inscription = await tx.enrollment.create({
        data: {
          enrollmentCode,
          studentId: student.id,
          academicYearId: dto.academicYearId,
          academicGroupId: group.id,
          status: 'INSCRITO',
          previousInstitution: dto.previousInstitution || null,
        },
      });

      const guardians = await tx.studentGuardian.findMany({
        where: { studentId: student.id },
        include: { guardian: true },
        orderBy: { isPrimaryGuardian: 'desc' },
      });

      return {
        inscription,
        student,
        group,
        year,
        overcapacityWarning: group.enrolledCount >= group.maxCapacity,
        guardianSummary: summarizeGuardians(guardians),
      };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'INSCRIPTION_CREATED',
      entityType: 'ENROLLMENT',
      entityId: result.inscription.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        enrollmentCode: result.inscription.enrollmentCode,
        studentId: result.student.id,
        academicYearId: result.year.id,
        academicGroupId: result.group.id,
        hasPrimaryGuardian: result.guardianSummary.hasPrimaryGuardian,
      },
    });

    await this.notificationsService
      .notifyRoles(['SCHOOL_ADMIN', 'SECRETARY'], {
        category: 'ADMISSIONS',
        severity: 'INFO',
        title: `Nueva inscripción registrada (${result.inscription.enrollmentCode})`,
        message: `${result.student.firstName} ${result.student.lastName} inscrito en ${result.group.gradeLevel.name} · ${result.group.campus.name} (${result.group.shift.name}).`,
        targetUrl: '/admin?section=ENROLLMENT_INSCRIPTIONS',
        entityType: 'ENROLLMENT',
        entityId: result.inscription.id,
      })
      .catch(() => {});

    return {
      ...result.inscription,
      ...result.guardianSummary,
      overcapacityWarning: result.overcapacityWarning,
      student: {
        ...result.student,
        fullName: [
          result.student.firstName,
          result.student.middleName,
          result.student.lastName,
          result.student.secondLastName,
        ]
          .filter(Boolean)
          .join(' '),
      },
      academicGroup: result.group,
      academicYear: result.year,
    };
  }

  /**
   * Formaliza una inscripción (INSCRITO → MATRICULADO) bloqueando el grupo definitivo con
   * `SELECT ... FOR UPDATE`, validando cupo máximo y aplicando acudiente/SIMAT/SIMPADE.
   * No bloquea si falta acudiente principal, pero advierte mediante `missingGuardianWarning`.
   */
  async formalizeEnrollment(
    id: string,
    dto: EnrollmentFormalizeInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();

    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.enrollment.findFirst({
        where: { id, deletedAt: null },
        include: { student: true, academicYear: true, academicGroup: true, simpadeProfile: true },
      });
      if (!current) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Inscripción no encontrada.', HttpStatus.NOT_FOUND);
      }
      if (current.status !== 'INSCRITO') {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Solo se pueden formalizar registros en estado INSCRITO (estado actual: ${current.status}).`,
          HttpStatus.CONFLICT,
        );
      }
      if (current.academicYear.isClosed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El año lectivo ${current.academicYear.name} está cerrado y no permite formalizar matrículas.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      const targetGroupId = dto.academicGroupId ?? current.academicGroupId;

      const lockedGroups = await tx.$queryRaw<LockedGroupRow[]>`
        SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
        FROM aca_grupos
        WHERE id = ${targetGroupId}
        FOR UPDATE
      `;
      const group = lockedGroups[0];
      if (!group || group.deleted_at || !group.is_active) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El grupo académico destino no existe o está inactivo.',
          HttpStatus.NOT_FOUND,
        );
      }
      if (group.academic_year_id !== current.academicYearId) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El grupo seleccionado no pertenece al mismo año lectivo de la inscripción.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'academicGroupId', message: 'El grupo debe pertenecer al mismo año lectivo.' }],
        );
      }

      await this.abacService.assertCampusAccess(actor.sub, group.campus_id);

      const currentEnrolled = Number(group.enrolled_count);
      const maxCapacity = Number(group.max_capacity);
      if (currentEnrolled >= maxCapacity && norm.enforceGroupCapacity) {
        throw new DomainException(
          ErrorCode.GROUP_CAPACITY_EXCEEDED,
          `El grupo ${formatAcademicGroupShortLabel(group, { prefixIfEmpty: false })} alcanzó su cupo máximo (${currentEnrolled}/${maxCapacity}).`,
          HttpStatus.CONFLICT,
          [{ field: 'academicGroupId', message: `Sin cupos disponibles (${currentEnrolled}/${maxCapacity}).` }],
        );
      }

      if (dto.guardian) {
        await this.applyInlineGuardianInTx(tx, current.studentId, dto.guardian);
      }

      if (norm.requirePrimaryGuardianOnEnrollment) {
        const hasPrimary = await tx.studentGuardian.findFirst({
          where: { studentId: current.studentId, isPrimaryGuardian: true },
          select: { id: true },
        });
        if (!hasPrimary) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'La configuración institucional exige asignar un acudiente principal antes de formalizar la matrícula.',
            HttpStatus.BAD_REQUEST,
            [{ field: 'guardian', message: 'Asigna un acudiente principal.' }],
          );
        }
      }

      const nextIsRepeating = dto.isRepeating ?? current.isRepeating;
      const nextIsOverAge = dto.isOverAge ?? current.isOverAge;

      const updated = await tx.enrollment.update({
        where: { id },
        data: {
          status: 'MATRICULADO',
          academicGroupId: targetGroupId,
          enrolledAt: new Date(),
          ...(dto.simatExternalId !== undefined ? { simatExternalId: dto.simatExternalId || null } : {}),
          ...(dto.isRepeating !== undefined ? { isRepeating: dto.isRepeating } : {}),
          ...(dto.isOverAge !== undefined ? { isOverAge: dto.isOverAge } : {}),
          ...(dto.receivesPae !== undefined ? { receivesPae: dto.receivesPae } : {}),
          ...(dto.usesSchoolTransport !== undefined
            ? { usesSchoolTransport: dto.usesSchoolTransport }
            : {}),
          ...(dto.previousInstitution !== undefined
            ? { previousInstitution: dto.previousInstitution || null }
            : {}),
        },
      });

      const sp = dto.simpadeProfile;
      const risk = computeSimpadeRisk({
        isRepeating: nextIsRepeating,
        isOverAge: nextIsOverAge,
        priorAbsencesCount: sp?.priorAbsencesCount ?? current.simpadeProfile?.priorAbsencesCount ?? 0,
        hasInternet: sp?.hasInternet ?? current.simpadeProfile?.hasInternet ?? null,
        hasComputerOrTablet:
          sp?.hasComputerOrTablet ?? current.simpadeProfile?.hasComputerOrTablet ?? null,
        commuteMinutes: sp?.commuteMinutes ?? current.simpadeProfile?.commuteMinutes ?? null,
        conflictVictim: current.student.conflictVictim,
        stratum: current.student.stratum,
        hasPiar: current.student.hasPiar,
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

      const simpadeProfile = await tx.simpadeProfile.upsert({
        where: { enrollmentId: id },
        create: {
          enrollmentId: id,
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
        update: {
          ...(sp?.housingType !== undefined ? { housingType: sp.housingType || null } : {}),
          ...(sp?.hasInternet !== undefined ? { hasInternet: sp.hasInternet } : {}),
          ...(sp?.hasComputerOrTablet !== undefined
            ? { hasComputerOrTablet: sp.hasComputerOrTablet }
            : {}),
          ...(sp?.commuteMinutes !== undefined ? { commuteMinutes: sp.commuteMinutes } : {}),
          ...(sp?.householdSize !== undefined ? { householdSize: sp.householdSize } : {}),
          ...(sp?.priorAbsencesCount !== undefined
            ? { priorAbsencesCount: sp.priorAbsencesCount }
            : {}),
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
            accessAction: current.simpadeProfile ? 'UPDATE' : 'CREATE',
            justification: 'Registro de factores sociofamiliares sensibles al formalizar matrícula',
            ipAddress: meta.ipAddress?.slice(0, 45) ?? null,
            requestId: meta.requestId?.slice(0, 64) ?? null,
          },
        });
      }

      await tx.$executeRaw`
        UPDATE aca_grupos
        SET enrolled_count = enrolled_count + 1, updated_at = NOW(3)
        WHERE id = ${group.id}
      `;

      const guardians = await tx.studentGuardian.findMany({
        where: { studentId: current.studentId },
        include: { guardian: true },
        orderBy: { isPrimaryGuardian: 'desc' },
      });

      return {
        current,
        enrollment: updated,
        simpadeProfile,
        risk,
        student: current.student,
        overcapacityWarning: currentEnrolled + 1 > maxCapacity,
        guardianSummary: summarizeGuardians(guardians),
        group: {
          id: group.id,
          code: group.code,
          name: group.name,
          maxCapacity,
          enrolledCount: currentEnrolled + 1,
        },
      };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_FORMALIZED',
      entityType: 'ENROLLMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { status: 'INSCRITO', academicGroupId: result.current.academicGroupId },
      after: {
        status: 'MATRICULADO',
        academicGroupId: result.group.id,
        groupEnrolledAfter: result.group.enrolledCount,
        missingGuardianWarning: result.guardianSummary.missingGuardianWarning,
      },
    });

    if (
      norm.simpadeInteroperability &&
      (result.risk.riskLevel === 'HIGH' || result.risk.riskLevel === 'CRITICAL')
    ) {
      await this.notificationsService
        .notifyRoles(['SCHOOL_ADMIN', 'COUNSELOR', 'ACADEMIC_COORDINATOR'], {
          category: 'SIMPADE_ALERT',
          severity: result.risk.riskLevel === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
          title: `Alerta SIMPADE (${result.risk.riskLevel}) — ${result.student.firstName} ${result.student.lastName}`,
          message: `Matrícula formalizada ${result.enrollment.enrollmentCode} en ${formatAcademicGroupShortLabel(result.group)} con puntaje ${result.risk.riskScore}/100.`,
          targetUrl: '/admin?section=ACADEMIC_ENROLLMENTS&tab=ENROLLMENTS',
          entityType: 'ENROLLMENT',
          entityId: id,
        })
        .catch(() => {});
    }

    if (result.group.enrolledCount >= result.group.maxCapacity) {
      await this.notificationsService
        .notifyRoles(['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR'], {
          category: 'CAPACITY_ALERT',
          severity: 'WARNING',
          title: `Cupo completo en ${formatAcademicGroupShortLabel(result.group)}`,
          message: `El grupo ${formatAcademicGroupShortLabel(result.group, { prefixIfEmpty: false })} alcanzó ${result.group.enrolledCount}/${result.group.maxCapacity} cupos.`,
          targetUrl: '/admin?section=ACADEMIC_STRUCTURE&tab=GROUPS',
          entityType: 'ACADEMIC_GROUP',
          entityId: result.group.id,
        })
        .catch(() => {});
    }

    return {
      ...result.enrollment,
      ...result.guardianSummary,
      overcapacityWarning: result.overcapacityWarning,
      groupCapacity: result.group,
      simpadeProfile: {
        id: result.simpadeProfile.id,
        riskLevel: result.simpadeProfile.riskLevel,
        riskScore: Number(result.simpadeProfile.riskScore),
        riskFactors: result.risk.riskFactors,
        hasSensitiveNotes: Boolean(result.simpadeProfile.sensitiveCiphertext),
      },
    };
  }

  /**
   * Anula una inscripción pendiente (INSCRITO). Elimina el registro para liberar el par
   * (studentId, academicYearId) sin afectar cupos de matrícula.
   */
  async cancelInscription(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.enrollment.findFirst({
      where: { id, deletedAt: null },
      include: { academicGroup: true, student: true },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Inscripción no encontrada.', HttpStatus.NOT_FOUND);
    }
    if (existing.status !== 'INSCRITO') {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'Solo se pueden anular inscripciones pendientes. Para estudiantes matriculados utiliza el retiro oficial SIMPADE.',
        HttpStatus.CONFLICT,
      );
    }

    await this.abacService.assertCampusAccess(actor.sub, existing.academicGroup.campusId);

    await prisma.enrollment.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'INSCRIPTION_CANCELLED',
      entityType: 'ENROLLMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: {
        enrollmentCode: existing.enrollmentCode,
        studentId: existing.studentId,
        academicYearId: existing.academicYearId,
        academicGroupId: existing.academicGroupId,
      },
    });

    return { id, cancelled: true };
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
    const norm = await this.getNormativeFlags();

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

        if (
          willOccupy &&
          norm.enforceGroupCapacity &&
          Number(grp.enrolled_count) >= Number(grp.max_capacity)
        ) {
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
    const norm = await this.getNormativeFlags();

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

      if (
        norm.enforceGroupCapacity &&
        Number(targetGroup.enrolled_count) >= Number(targetGroup.max_capacity)
      ) {
        throw new DomainException(
          ErrorCode.GROUP_CAPACITY_EXCEEDED,
          `El grupo destino ${formatAcademicGroupShortLabel(targetGroup, { prefixIfEmpty: false })} no tiene cupos disponibles (${targetGroup.enrolled_count}/${targetGroup.max_capacity}).`,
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
    const norm = await this.getNormativeFlags();

    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.enrollment.findFirst({
        where: { id, deletedAt: null },
        include: {
          student: true,
          academicGroup: { include: { gradeLevel: { select: { name: true } } } },
        },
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
        message: `Causa ${result.cause.simpadeCode} (${result.cause.name}) en ${formatAcademicGroupLabel(result.current.academicGroup)}.`,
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
      include: {
        student: true,
        academicGroup: { include: { gradeLevel: { select: { name: true } } } },
        simpadeProfile: true,
      },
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
          message: `Puntaje actualizado a ${risk.riskScore}/100 en ${formatAcademicGroupLabel(enrollment.academicGroup)}. Factores: ${risk.riskFactors.join(', ')}.`,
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

  // ===========================================================================
  // 6. RECONCILIACIÓN DE REGISTRO PÚBLICO (LEY 1581 — SOLO EN /admin)
  // ===========================================================================

  private extractRegistrationCandidates(request: PublicRegistrationRequest) {
    const payload = ((request.payloadJson as RegistrationPayloadData | null) ?? {}) as RegistrationPayloadData;
    const isStudentApplicant =
      request.requestedRoleCode === 'ASPIRANT' || request.requestedRoleCode === 'STUDENT';
    const isGuardianApplicant = request.requestedRoleCode === 'GUARDIAN';

    const studentCandidate = isStudentApplicant
      ? request.documentType && request.documentNumber
        ? {
            documentType: request.documentType,
            documentNumber: request.documentNumber,
            firstName: request.firstName,
            middleName: payload.middleName ?? null,
            lastName: request.lastName,
            secondLastName: payload.secondLastName ?? null,
            birthDate: payload.birthDate ?? null,
            biologicalSex: payload.biologicalSex ?? 'UNSPECIFIED',
            residenceAddress: payload.address ?? null,
            residenceZone: payload.residenceZone ?? null,
          }
        : null
      : payload.studentData
        ? {
            documentType: payload.studentData.documentType,
            documentNumber: payload.studentData.documentNumber,
            firstName: payload.studentData.firstName,
            middleName: payload.studentData.middleName ?? null,
            lastName: payload.studentData.lastName,
            secondLastName: payload.studentData.secondLastName ?? null,
            birthDate: payload.studentData.birthDate ?? null,
            biologicalSex: payload.studentData.biologicalSex ?? 'UNSPECIFIED',
            residenceAddress: payload.address ?? null,
            residenceZone: payload.residenceZone ?? null,
          }
        : null;

    const guardianCandidate = isGuardianApplicant
      ? request.documentType && request.documentNumber
        ? {
            documentType: request.documentType,
            documentNumber: request.documentNumber,
            firstName: request.firstName,
            lastName: request.lastName,
            phone: request.phone ?? null,
            email: request.email ?? null,
            address: payload.address ?? null,
            relationship: payload.studentData?.relationship ?? 'ACUDIENTE_LEGAL',
            isPrimaryGuardian: payload.studentData?.isPrimaryGuardian ?? true,
          }
        : null
      : payload.guardianData
        ? {
            documentType: payload.guardianData.documentType,
            documentNumber: payload.guardianData.documentNumber,
            firstName: payload.guardianData.firstName,
            lastName: payload.guardianData.lastName,
            phone: payload.guardianData.phone ?? null,
            email: payload.guardianData.email ?? null,
            address: payload.guardianData.address ?? null,
            relationship: payload.guardianData.relationship ?? 'ACUDIENTE_LEGAL',
            isPrimaryGuardian: payload.guardianData.isPrimaryGuardian ?? true,
          }
        : null;

    return {
      payload,
      isStudentApplicant,
      isGuardianApplicant,
      studentCandidate,
      guardianCandidate,
      desiredOffer: {
        academicYearId: payload.desiredAcademicYearId ?? null,
        campusId: payload.desiredCampusId ?? null,
        shiftId: payload.desiredShiftId ?? null,
        gradeLevelId: payload.desiredGradeLevelId ?? null,
      },
    };
  }

  /**
   * Enriquece la bandeja de solicitudes públicas en `/admin` con vista previa de reconciliación:
   * detecta si el estudiante o acudiente ya existe por documento y calcula el diff de residencia/contacto.
   */
  async buildPublicRegistrationReconciliation(requests: PublicRegistrationRequest[]) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [years, campuses, shifts, grades, groups, admissionsMod] = await Promise.all([
      prisma.academicYear.findMany({ where: { deletedAt: null }, select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true } }),
      prisma.campus.findMany({ where: { deletedAt: null }, select: { id: true, code: true, name: true } }),
      prisma.shift.findMany({ select: { id: true, code: true, name: true, simatCode: true } }),
      prisma.gradeLevel.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
      }),
      prisma.academicGroup.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          academicYearId: true,
          campusId: true,
          shiftId: true,
          gradeLevelId: true,
          maxCapacity: true,
          enrolledCount: true,
        },
      }),
      prisma.tenantModule.findUnique({ where: { moduleCode: 'admissions' }, select: { isEnabled: true } }),
    ]);

    const yearMap = new Map(years.map((y) => [y.id, y]));
    const campusMap = new Map(campuses.map((c) => [c.id, c]));
    const shiftMap = new Map(shifts.map((s) => [s.id, s]));
    const gradeMap = new Map(grades.map((g) => [g.id, g]));
    groups.sort((a, b) =>
      compareSimatGroups(
        {
          code: a.code,
          name: a.name,
          academicYear: yearMap.get(a.academicYearId) ?? null,
          campus: campusMap.get(a.campusId) ?? null,
          shift: shiftMap.get(a.shiftId) ?? null,
          gradeLevel: gradeMap.get(a.gradeLevelId) ?? null,
        },
        {
          code: b.code,
          name: b.name,
          academicYear: yearMap.get(b.academicYearId) ?? null,
          campus: campusMap.get(b.campusId) ?? null,
          shift: shiftMap.get(b.shiftId) ?? null,
          gradeLevel: gradeMap.get(b.gradeLevelId) ?? null,
        },
      ),
    );
    const defaultYear = years.find((y) => y.isCurrent && !y.isClosed) ?? years.find((y) => !y.isClosed) ?? null;

    const enriched = [];
    for (const reqItem of requests) {
      const { studentCandidate, guardianCandidate, desiredOffer } =
        this.extractRegistrationCandidates(reqItem);

      let existingStudent: {
        id: string;
        studentCode: string;
        fullName: string;
        documentType: string;
        documentNumber: string;
        guardiansCount: number;
      } | null = null;

      if (studentCandidate) {
        const found = await prisma.student.findUnique({
          where: {
            documentType_documentNumber: {
              documentType: studentCandidate.documentType,
              documentNumber: studentCandidate.documentNumber.trim(),
            },
          },
          include: { _count: { select: { guardians: true } } },
        });
        if (found && !found.deletedAt) {
          existingStudent = {
            id: found.id,
            studentCode: found.studentCode,
            fullName: [found.firstName, found.middleName, found.lastName, found.secondLastName]
              .filter(Boolean)
              .join(' '),
            documentType: found.documentType,
            documentNumber: found.documentNumber,
            guardiansCount: found._count.guardians,
          };
        }
      }

      let existingGuardian: {
        id: string;
        fullName: string;
        documentType: string;
        documentNumber: string;
        currentContact: { address: string | null; phone: string | null; email: string | null };
        submittedContact: { address: string | null; phone: string | null; email: string | null };
        hasContactChanges: boolean;
      } | null = null;

      if (guardianCandidate) {
        const foundG = await prisma.guardian.findUnique({
          where: {
            documentType_documentNumber: {
              documentType: guardianCandidate.documentType,
              documentNumber: guardianCandidate.documentNumber.trim(),
            },
          },
        });
        if (foundG && !foundG.deletedAt) {
          const submittedAddress = guardianCandidate.address?.trim() || null;
          const submittedPhone = guardianCandidate.phone?.trim() || null;
          const submittedEmail = guardianCandidate.email?.trim().toLowerCase() || null;
          const hasContactChanges =
            Boolean(submittedAddress && submittedAddress !== (foundG.address ?? null)) ||
            Boolean(submittedPhone && submittedPhone !== (foundG.phone ?? null)) ||
            Boolean(submittedEmail && submittedEmail !== (foundG.email ?? null));

          existingGuardian = {
            id: foundG.id,
            fullName: `${foundG.firstName} ${foundG.lastName}`.trim(),
            documentType: foundG.documentType,
            documentNumber: foundG.documentNumber,
            currentContact: {
              address: foundG.address,
              phone: foundG.phone,
              email: foundG.email,
            },
            submittedContact: {
              address: submittedAddress,
              phone: submittedPhone,
              email: submittedEmail,
            },
            hasContactChanges,
          };
        }
      }

      const effectiveYearId = desiredOffer.academicYearId ?? defaultYear?.id ?? null;
      const matchingGroups =
        effectiveYearId && desiredOffer.campusId && desiredOffer.shiftId && desiredOffer.gradeLevelId
          ? groups.filter(
              (g) =>
                g.academicYearId === effectiveYearId &&
                g.campusId === desiredOffer.campusId &&
                g.shiftId === desiredOffer.shiftId &&
                g.gradeLevelId === desiredOffer.gradeLevelId,
            )
          : [];

      enriched.push({
        ...reqItem,
        reconciliation: {
          admissionsEnabled: Boolean(admissionsMod?.isEnabled),
          studentCandidate,
          guardianCandidate,
          existingStudent,
          existingGuardian,
          desiredOffer: {
            academicYearId: effectiveYearId,
            academicYearName: effectiveYearId ? yearMap.get(effectiveYearId)?.name ?? null : null,
            campusId: desiredOffer.campusId,
            campusName: desiredOffer.campusId ? campusMap.get(desiredOffer.campusId)?.name ?? null : null,
            shiftId: desiredOffer.shiftId,
            shiftName: desiredOffer.shiftId ? shiftMap.get(desiredOffer.shiftId)?.name ?? null : null,
            gradeLevelId: desiredOffer.gradeLevelId,
            gradeLevelName: desiredOffer.gradeLevelId
              ? gradeMap.get(desiredOffer.gradeLevelId)?.name ?? null
              : null,
          },
          matchingGroups,
        },
      });
    }

    return enriched;
  }

  /**
   * Reconcilia una solicitud de registro público aprobada (manual o por OTP automático) dentro de la
   * misma transacción: crea/reutiliza estudiante y acudiente sin duplicados, actualiza contacto/residencia
   * del acudiente existente si corresponde, garantiza único acudiente principal y opcionalmente crea
   * el registro de inscripción (`INSCRITO`) si el módulo `admissions` está activo.
   */
  async reconcileRegistrationInTx(
    tx: TenantPrisma.TransactionClient,
    request: PublicRegistrationRequest,
    options: ApproveRegistrationOptionsInput,
  ) {
    const {
      isStudentApplicant,
      isGuardianApplicant,
      studentCandidate,
      guardianCandidate,
      desiredOffer,
    } = this.extractRegistrationCandidates(request);

    let studentId: string | null = null;
    let studentCreated = false;
    let guardianId: string | null = null;
    let guardianCreated = false;
    let guardianContactUpdated = false;
    let inscriptionId: string | null = null;
    let enrollmentCode: string | null = null;

    if (studentCandidate) {
      const birthDateIso = studentCandidate.birthDate || '2012-01-01';
      const resolved = await this.resolveOrCreateBasicStudentInTx(
        tx,
        {
          documentType: studentCandidate.documentType,
          documentNumber: studentCandidate.documentNumber,
          firstName: studentCandidate.firstName,
          middleName: studentCandidate.middleName ?? null,
          lastName: studentCandidate.lastName,
          secondLastName: studentCandidate.secondLastName ?? null,
          birthDate: birthDateIso,
          biologicalSex: studentCandidate.biologicalSex ?? 'UNSPECIFIED',
          residenceAddress: studentCandidate.residenceAddress ?? null,
          residenceZone: studentCandidate.residenceZone ?? null,
        },
        isStudentApplicant ? request.createdUserId : null,
      );
      studentId = resolved.student.id;
      studentCreated = resolved.created;
    }

    if (guardianCandidate) {
      const existingG = await tx.guardian.findUnique({
        where: {
          documentType_documentNumber: {
            documentType: guardianCandidate.documentType,
            documentNumber: guardianCandidate.documentNumber.trim(),
          },
        },
      });

      const submittedAddress = guardianCandidate.address?.trim() || null;
      const submittedPhone = guardianCandidate.phone?.trim() || null;
      const submittedEmail = guardianCandidate.email?.trim().toLowerCase() || null;

      if (existingG) {
        const shouldUpdateContact = options.updateExistingGuardianContact !== false;
        const patch: TenantPrisma.GuardianUpdateInput = {
          deletedAt: null,
          ...(isGuardianApplicant && request.createdUserId && !existingG.userId
            ? { userId: request.createdUserId }
            : {}),
        };

        if (shouldUpdateContact) {
          if (submittedAddress && submittedAddress !== existingG.address) {
            patch.address = submittedAddress;
            guardianContactUpdated = true;
          }
          if (submittedPhone && submittedPhone !== existingG.phone) {
            patch.phone = submittedPhone;
            guardianContactUpdated = true;
          }
          if (submittedEmail && submittedEmail !== existingG.email) {
            patch.email = submittedEmail;
            guardianContactUpdated = true;
          }
        }

        await tx.guardian.update({ where: { id: existingG.id }, data: patch });
        guardianId = existingG.id;
      } else {
        const createdG = await tx.guardian.create({
          data: {
            userId: isGuardianApplicant ? request.createdUserId : null,
            documentType: guardianCandidate.documentType,
            documentNumber: guardianCandidate.documentNumber.trim(),
            firstName: guardianCandidate.firstName,
            lastName: guardianCandidate.lastName,
            email: submittedEmail,
            phone: submittedPhone,
            address: submittedAddress,
          },
        });
        guardianId = createdG.id;
        guardianCreated = true;
      }

      if (studentId && guardianId) {
        await this.upsertStudentGuardianLinkInTx(tx, studentId, guardianId, {
          relationship: guardianCandidate.relationship ?? 'ACUDIENTE_LEGAL',
          isPrimaryGuardian: guardianCandidate.isPrimaryGuardian ?? true,
          strictRejectUnmarkPrimary: false,
        });
      }
    }

    const admissionsMod = await tx.tenantModule.findUnique({
      where: { moduleCode: 'admissions' },
      select: { isEnabled: true },
    });

    if (studentId && options.createInscription !== false && admissionsMod?.isEnabled) {
      let targetGroup = options.academicGroupId
        ? await tx.academicGroup.findFirst({
            where: { id: options.academicGroupId, deletedAt: null, isActive: true },
            include: { academicYear: true },
          })
        : null;

      if (!targetGroup && desiredOffer.campusId && desiredOffer.shiftId && desiredOffer.gradeLevelId) {
        let yearId = options.academicYearId ?? desiredOffer.academicYearId;
        if (!yearId) {
          const currentYear = await tx.academicYear.findFirst({
            where: { deletedAt: null, isClosed: false },
            orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
            select: { id: true },
          });
          yearId = currentYear?.id ?? null;
        }
        if (yearId) {
          targetGroup = await tx.academicGroup.findFirst({
            where: {
              academicYearId: yearId,
              campusId: desiredOffer.campusId,
              shiftId: desiredOffer.shiftId,
              gradeLevelId: desiredOffer.gradeLevelId,
              deletedAt: null,
              isActive: true,
            },
            orderBy: { code: 'asc' },
            include: { academicYear: true },
          });
        }
      }

      if (targetGroup && !targetGroup.academicYear.isClosed) {
        const dupEnr = await tx.enrollment.findUnique({
          where: {
            studentId_academicYearId: {
              studentId,
              academicYearId: targetGroup.academicYearId,
            },
          },
        });
        if (!dupEnr) {
          enrollmentCode = `INS-${targetGroup.academicYear.yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;
          const ins = await tx.enrollment.create({
            data: {
              enrollmentCode,
              studentId,
              academicYearId: targetGroup.academicYearId,
              academicGroupId: targetGroup.id,
              status: 'INSCRITO',
            },
          });
          inscriptionId = ins.id;
        }
      }
    }

    return {
      studentId,
      studentCreated,
      guardianId,
      guardianCreated,
      guardianContactUpdated,
      inscriptionId,
      enrollmentCode,
    };
  }
}
