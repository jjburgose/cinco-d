import { HttpStatus, Injectable } from '@nestjs/common';
import type {
  DocumentType,
  EnrollmentOriginType,
  Prisma as TenantPrisma,
  PublicRegistrationRequest,
} from '@prisma/client-tenant';
import {
  DEFAULT_ENROLLMENT_REQUIREMENTS,
  ENROLLMENT_REQUIREMENT_LEVELS,
  ENROLLMENT_STATUS_CATALOG,
  ErrorCode,
  formatPromotionRuleSummary,
  getEnrollmentRequirementLevelLabel,
  getPromotionRuleMeta,
  getStudentConditionFromOrigin,
  type DropoutRiskLevelCode,
  type EnrollmentOriginTypeCode,
  type EnrollmentStatusCode,
  type PromotionRuleTypeCode,
} from '@cincod/shared-types';
import {
  compareSimatGrades,
  compareSimatGroups,
  compareSimatShifts,
  evaluatePublicAdmissionsWindow,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  resolveInstitutionalSettings,
  resolvePublicAdmissionsConfig,
  type ApproveRegistrationOptionsInput,
  type BasicStudentInlineInput,
  type EnrollmentBulkFormalizeInput,
  type EnrollmentContinuityBatchInput,
  type EnrollmentCreateInput,
  type EnrollmentFormalizeInput,
  type EnrollmentQuickGuardianInput,
  type EnrollmentRequirementCreateInput,
  type EnrollmentRequirementsCheckUpsertInput,
  type EnrollmentRequirementUpdateInput,
  type EnrollmentStatusCatalogUpdateInput,
  type EnrollmentTransferInput,
  type EnrollmentUpdateInput,
  type EnrollmentWithdrawInput,
  type GuardianCreateInput,
  type GuardianUpdateInput,
  type InscriptionCreateInput,
  type InscriptionUpdateGroupInput,
  type PromotionExecuteBatchInput,
  type PublicAdmissionsConfigUpdateInput,
  type SimpadeProfileUpsertInput,
  type StudentCreateInput,
  type StudentGuardianInlineUpsertInput,
  type StudentGuardianLinkInput,
  type StudentUpdateInput,
  type WithdrawalCauseCreateInput,
  type WithdrawalCauseUpdateInput,
  type YearEndPromotionBatchInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { EnvelopeCryptoService } from '../../core/crypto/envelope-crypto.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { roundScore, toNum, type RoundingModeValue } from '../grading-5d/grading-5d.math';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  getEnrollmentsTransferMetaMap,
  syncInitialTransferEnrollmentConfig,
} from './enrollment-period-scope.helper';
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
   * Valida que tanto el grupo académico como su jerarquía completa
   * (Sede, Jornada, Grado/CLEI y Catálogo de Grupos) estén activos.
   */
  private async assertGroupHierarchyActiveInTx(
    tx: TenantPrisma.TransactionClient,
    academicGroupId: string,
  ): Promise<void> {
    const grp = await tx.academicGroup.findFirst({
      where: { id: academicGroupId, deletedAt: null, isActive: true },
      select: {
        id: true,
        code: true,
        campus: { select: { name: true, isActive: true, deletedAt: true } },
        shift: { select: { name: true, isActive: true } },
        gradeLevel: { select: { name: true, isActive: true, deletedAt: true } },
      },
    });
    if (!grp) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'El grupo académico seleccionado no existe o se encuentra inactivo.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (!grp.campus.isActive || grp.campus.deletedAt) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La sede "${grp.campus.name}" se encuentra inactiva y no admite nuevas inscripciones ni matrículas.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!grp.shift.isActive) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La jornada "${grp.shift.name}" se encuentra inactiva.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!grp.gradeLevel.isActive || grp.gradeLevel.deletedAt) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El grado "${grp.gradeLevel.name}" se encuentra inactivo.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    const cat = await tx.groupCatalog.findUnique({
      where: { code: grp.code.trim().toUpperCase() },
      select: { isActive: true },
    });
    if (cat && !cat.isActive) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El grupo "${grp.code}" se encuentra inactivo en el Catálogo de Grupos.`,
        HttpStatus.BAD_REQUEST,
      );
    }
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
            academicYear: {
              select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
            },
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

    let suggestedOffer: {
      sourceEnrollmentId: string;
      sourceYearCode: number;
      sourceStatus: string;
      campusId: string;
      shiftId: string;
      gradeLevelId: string | null;
      gradeName: string | null;
      isRepeating: boolean;
      isTerminalGrade: boolean;
    } | null = null;

    const latestHistorical = student.enrollments.find((e) =>
      ['PROMOVIDO', 'REPROBADO', 'MATRICULADO', 'GRADUADO'].includes(e.status),
    );
    if (latestHistorical) {
      const activeGrades = await prisma.gradeLevel.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          simatGradeCode: true,
          sortOrder: true,
          educationMode: true,
          educationLevel: true,
        },
      });
      const nextGradeById = this.buildNextGradeByEducationMode(activeGrades);
      const gradeById = new Map(activeGrades.map((g) => [g.id, g]));
      const isRepeat = latestHistorical.status === 'REPROBADO';
      const isGraduated = latestHistorical.status === 'GRADUADO';
      const targetGrade = isGraduated
        ? null
        : isRepeat
          ? gradeById.get(latestHistorical.academicGroup.gradeLevelId) ?? null
          : nextGradeById.get(latestHistorical.academicGroup.gradeLevelId) ?? null;

      suggestedOffer = {
        sourceEnrollmentId: latestHistorical.id,
        sourceYearCode: latestHistorical.academicYear.yearCode,
        sourceStatus: latestHistorical.status,
        campusId: latestHistorical.academicGroup.campusId,
        shiftId: latestHistorical.academicGroup.shiftId,
        gradeLevelId: targetGrade?.id ?? null,
        gradeName: targetGrade?.name ?? null,
        isRepeating: isRepeat,
        isTerminalGrade: !isRepeat && !targetGrade,
      };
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
        suggestedOffer,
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
  // 2.5 CATÁLOGO DE ESTADOS DE MATRÍCULA (est_estados_matricula)
  // ===========================================================================

  async listEnrollmentStatuses() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    let rows = await prisma.enrollmentStatusCatalog.findMany({
      orderBy: { id: 'asc' },
    });

    if (rows.length === 0) {
      for (const item of ENROLLMENT_STATUS_CATALOG) {
        await prisma.enrollmentStatusCatalog.upsert({
          where: { id: item.id },
          update: {},
          create: {
            id: item.id,
            code: item.code,
            description: item.description,
            certificateLabel: item.certificateLabel,
            isActive: item.isActive,
            occupiesSeat: item.occupiesSeat,
          },
        });
      }
      rows = await prisma.enrollmentStatusCatalog.findMany({
        orderBy: { id: 'asc' },
      });
    }

    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      description: r.description,
      certificateLabel: r.certificateLabel,
      isActive: r.isActive,
      estado: r.isActive ? ('Y' as const) : ('N' as const),
      occupiesSeat: r.occupiesSeat,
    }));
  }

  async updateEnrollmentStatusCatalog(
    id: number,
    dto: EnrollmentStatusCatalogUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    if (!Number.isInteger(id) || id < 1) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Identificador de estado de matrícula inválido.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.enrollmentStatusCatalog.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Estado de matrícula no encontrado en el catálogo.',
        HttpStatus.NOT_FOUND,
      );
    }

    const updated = await prisma.enrollmentStatusCatalog.update({
      where: { id },
      data: {
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.certificateLabel !== undefined ? { certificateLabel: dto.certificateLabel } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_STATUS_CATALOG_UPDATED',
      entityType: 'EnrollmentStatusCatalog',
      entityId: String(updated.id),
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: existing,
      after: updated,
    });

    return {
      id: updated.id,
      code: updated.code,
      description: updated.description,
      certificateLabel: updated.certificateLabel,
      isActive: updated.isActive,
      estado: updated.isActive ? ('Y' as const) : ('N' as const),
      occupiesSeat: updated.occupiesSeat,
    };
  }

  // ===========================================================================
  // 2.5 CATÁLOGO Y LISTA DE CHEQUEO DE REQUISITOS DE MATRÍCULA
  // ===========================================================================

  async listEnrollmentRequirements(filters?: { educationLevel?: string; onlyActive?: boolean }) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const orderMap = new Map<string, number>(
      ENROLLMENT_REQUIREMENT_LEVELS.map((l) => [l.code, l.sortOrder]),
    );

    const rows = await prisma.enrollmentRequirement.findMany({
      where: {
        deletedAt: null,
        ...(filters?.educationLevel ? { educationLevel: filters.educationLevel.trim().toUpperCase() } : {}),
        ...(filters?.onlyActive ? { isActive: true } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { description: 'asc' }],
    });

    return rows
      .sort(
        (a, b) =>
          (orderMap.get(a.educationLevel) ?? 99) - (orderMap.get(b.educationLevel) ?? 99) ||
          a.sortOrder - b.sortOrder ||
          a.description.localeCompare(b.description),
      )
      .map((r) => ({
        ...r,
        educationLevelLabel: getEnrollmentRequirementLevelLabel(r.educationLevel),
      }));
  }

  async createEnrollmentRequirement(
    dto: EnrollmentRequirementCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    let nextOrder = dto.sortOrder;
    if (nextOrder === 0) {
      const last = await prisma.enrollmentRequirement.findFirst({
        where: { educationLevel: dto.educationLevel, deletedAt: null },
        orderBy: { sortOrder: 'desc' },
        select: { sortOrder: true },
      });
      nextOrder = (last?.sortOrder ?? 0) + 1;
    }

    const effectiveShowOnPublicPortal = dto.isActive ? dto.showOnPublicPortal : false;

    const created = await prisma.enrollmentRequirement.create({
      data: {
        educationLevel: dto.educationLevel,
        description: dto.description.trim(),
        sortOrder: nextOrder,
        isActive: dto.isActive,
        showOnPublicPortal: effectiveShowOnPublicPortal,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_REQUIREMENT_CREATED',
      entityType: 'ENROLLMENT_REQUIREMENT',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return {
      ...created,
      educationLevelLabel: getEnrollmentRequirementLevelLabel(created.educationLevel),
    };
  }

  async updateEnrollmentRequirement(
    id: string,
    dto: EnrollmentRequirementUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.enrollmentRequirement.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Requisito de matrícula no encontrado.', HttpStatus.NOT_FOUND);
    }

    const nextIsActive = dto.isActive !== undefined ? dto.isActive : existing.isActive;
    if (!nextIsActive && dto.showOnPublicPortal === true) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Para mostrar un requisito en la página principal, primero debe estar activo.',
        HttpStatus.BAD_REQUEST,
      );
    }
    const nextShowOnPublicPortal = !nextIsActive
      ? false
      : dto.showOnPublicPortal !== undefined
        ? dto.showOnPublicPortal
        : existing.showOnPublicPortal;

    const updated = await prisma.enrollmentRequirement.update({
      where: { id },
      data: {
        ...(dto.educationLevel !== undefined ? { educationLevel: dto.educationLevel } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: nextIsActive } : {}),
        ...(dto.showOnPublicPortal !== undefined || !nextIsActive
          ? { showOnPublicPortal: nextShowOnPublicPortal }
          : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_REQUIREMENT_UPDATED',
      entityType: 'ENROLLMENT_REQUIREMENT',
      entityId: updated.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: existing,
      after: updated,
    });

    return {
      ...updated,
      educationLevelLabel: getEnrollmentRequirementLevelLabel(updated.educationLevel),
    };
  }

  async deleteEnrollmentRequirement(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.enrollmentRequirement.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Requisito de matrícula no encontrado.', HttpStatus.NOT_FOUND);
    }

    await prisma.enrollmentRequirement.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_REQUIREMENT_DELETED',
      entityType: 'ENROLLMENT_REQUIREMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: existing,
    });

    return { id, deleted: true };
  }

  async seedDefaultEnrollmentRequirements(actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.enrollmentRequirement.findMany({
      where: { deletedAt: null },
      select: { educationLevel: true, description: true },
    });
    const existingKeys = new Set(
      existing.map((e) => `${e.educationLevel.trim().toUpperCase()}::${e.description.trim().toLowerCase()}`),
    );

    const toCreate = DEFAULT_ENROLLMENT_REQUIREMENTS.filter(
      (item) => !existingKeys.has(`${item.educationLevel}::${item.description.trim().toLowerCase()}`),
    );

    if (toCreate.length > 0) {
      await prisma.enrollmentRequirement.createMany({
        data: toCreate.map((item) => ({
          educationLevel: item.educationLevel,
          description: item.description,
          sortOrder: item.sortOrder,
          isActive: true,
          showOnPublicPortal: true,
        })),
      });
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_REQUIREMENTS_SEEDED',
      entityType: 'ENROLLMENT_REQUIREMENT',
      entityId: 'BULK_SEED',
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { createdCount: toCreate.length, existingCount: existing.length },
    });

    return {
      createdCount: toCreate.length,
      skippedCount: DEFAULT_ENROLLMENT_REQUIREMENTS.length - toCreate.length,
    };
  }

  async getEnrollmentRequirementsChecklist(
    enrollmentId: string,
    categoryOverride: string | undefined,
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const enrollment = await prisma.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            middleName: true,
            lastName: true,
            secondLastName: true,
            documentType: true,
            documentNumber: true,
          },
        },
        academicYear: { select: { id: true, yearCode: true, name: true, status: true, isClosed: true } },
        academicGroup: {
          include: {
            campus: { select: { id: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true, educationLevel: true } },
          },
        },
        requirementChecks: true,
      },
    });
    if (!enrollment) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Inscripción o matrícula no encontrada.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, enrollment.academicGroup.campusId);

    const allActiveReqs = await prisma.enrollmentRequirement.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { description: 'asc' }],
    });

    const countsByLevel = new Map<string, number>();
    for (const r of allActiveReqs) {
      countsByLevel.set(r.educationLevel, (countsByLevel.get(r.educationLevel) ?? 0) + 1);
    }

    const gradeEducationLevel = (enrollment.academicGroup.gradeLevel.educationLevel || '')
      .trim()
      .toUpperCase();
    const resolvedCategory = gradeEducationLevel;
    const usedFallbackFromLevel: string | null = null;

    const applicableReqs = allActiveReqs.filter(
      (r) =>
        r.educationLevel === resolvedCategory ||
        (resolvedCategory !== 'TODOS' && r.educationLevel === 'TODOS'),
    );

    const checkMap = new Map(enrollment.requirementChecks.map((c) => [c.requirementId, c]));

    const items = applicableReqs.map((req) => {
      const chk = checkMap.get(req.id);
      const isSubmitted = chk ? chk.isSubmitted : true;
      return {
        requirementId: req.id,
        educationLevel: req.educationLevel,
        educationLevelLabel: getEnrollmentRequirementLevelLabel(req.educationLevel),
        description: req.description,
        sortOrder: req.sortOrder,
        isSubmitted,
        checkedAt: chk?.checkedAt ? chk.checkedAt.toISOString() : null,
      };
    });

    const pendingCount = items.filter((i) => !i.isSubmitted).length;
    const submittedCount = items.length - pendingCount;

    return {
      enrollment: {
        id: enrollment.id,
        enrollmentCode: enrollment.enrollmentCode,
        status: enrollment.status,
        observations: enrollment.observations ?? '',
        requirementsCategory: enrollment.requirementsCategory ?? null,
        isReadOnly: enrollment.academicYear.status === 'FINALIZADO' || enrollment.academicYear.isClosed,
        academicYear: enrollment.academicYear,
        studentName: [
          enrollment.student.firstName,
          enrollment.student.middleName,
          enrollment.student.lastName,
          enrollment.student.secondLastName,
        ]
          .filter(Boolean)
          .join(' '),
        studentDocument: `${enrollment.student.documentType} ${enrollment.student.documentNumber}`,
        gradeName: enrollment.academicGroup.gradeLevel.name,
        gradeEducationLevel,
        gradeEducationLevelLabel: getEnrollmentRequirementLevelLabel(gradeEducationLevel),
      },
      resolvedCategory,
      resolvedCategoryLabel: getEnrollmentRequirementLevelLabel(resolvedCategory),
      usedFallbackFromLevel,
      usedFallbackFromLevelLabel: usedFallbackFromLevel
        ? getEnrollmentRequirementLevelLabel(usedFallbackFromLevel)
        : null,
      availableCategories: ENROLLMENT_REQUIREMENT_LEVELS.map((lvl) => ({
        code: lvl.code,
        label: lvl.label,
        shortLabel: lvl.shortLabel,
        count: countsByLevel.get(lvl.code) ?? 0,
      })),
      summary: {
        total: items.length,
        submittedCount,
        pendingCount,
      },
      items,
    };
  }

  async saveEnrollmentRequirementsChecklist(
    enrollmentId: string,
    dto: EnrollmentRequirementsCheckUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true, status: true, isClosed: true } },
        academicGroup: {
          select: {
            id: true,
            campusId: true,
            gradeLevel: { select: { educationLevel: true } },
          },
        },
      },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Inscripción o matrícula no encontrada.', HttpStatus.NOT_FOUND);
    }
    if (existing.academicYear.status === 'FINALIZADO' || existing.academicYear.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año lectivo ${existing.academicYear.name} se encuentra finalizado y es de solo lectura.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    await this.abacService.assertCampusAccess(actor.sub, existing.academicGroup.campusId);

    const gradeEducationLevel = (existing.academicGroup.gradeLevel.educationLevel || '')
      .trim()
      .toUpperCase();
    const allowedLevels = Array.from(new Set([gradeEducationLevel, 'TODOS'].filter(Boolean)));

    const reqIds = Array.from(new Set(dto.checks.map((c) => c.requirementId)));
    const validReqs = reqIds.length
      ? await prisma.enrollmentRequirement.findMany({
          where: {
            id: { in: reqIds },
            deletedAt: null,
            isActive: true,
            educationLevel: { in: allowedLevels },
          },
          select: { id: true },
        })
      : [];
    const validReqIdSet = new Set(validReqs.map((r) => r.id));

    await prisma.$transaction(async (tx) => {
      await tx.enrollment.update({
        where: { id: enrollmentId },
        data: {
          ...(dto.observations !== undefined ? { observations: dto.observations?.trim() || null } : {}),
          requirementsCategory: null,
        },
      });

      const validChecks = dto.checks.filter((c) => validReqIdSet.has(c.requirementId));
      const keptIds = validChecks.map((c) => c.requirementId);

      await tx.enrollmentRequirementCheck.deleteMany({
        where: {
          enrollmentId,
          ...(keptIds.length > 0 ? { requirementId: { notIn: keptIds } } : {}),
        },
      });

      const now = new Date();
      for (const chk of validChecks) {
        await tx.enrollmentRequirementCheck.upsert({
          where: {
            enrollmentId_requirementId: {
              enrollmentId,
              requirementId: chk.requirementId,
            },
          },
          create: {
            enrollmentId,
            requirementId: chk.requirementId,
            isSubmitted: chk.isSubmitted,
            checkedAt: now,
            checkedById: actor.sub,
          },
          update: {
            isSubmitted: chk.isSubmitted,
            checkedAt: now,
            checkedById: actor.sub,
          },
        });
      }
    });

    const refreshed = await this.getEnrollmentRequirementsChecklist(
      enrollmentId,
      undefined,
      actor,
    );

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_REQUIREMENTS_UPDATED',
      entityType: 'ENROLLMENT',
      entityId: enrollmentId,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        requirementsCategory: refreshed.resolvedCategory,
        pendingCount: refreshed.summary.pendingCount,
        submittedCount: refreshed.summary.submittedCount,
        hasObservations: Boolean(refreshed.enrollment.observations),
      },
    });

    return refreshed;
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

  private async detectStudentOriginInTx(
    tx: TenantPrisma.TransactionClient,
    studentId: string,
    targetAcademicYearId: string,
    targetYearCode: number,
    defaultWhenNew: EnrollmentOriginType,
  ): Promise<{
    originType: EnrollmentOriginType;
    previousEnrollmentId: string | null;
    inferredRepeating: boolean;
  }> {
    const prior = await tx.enrollment.findFirst({
      where: {
        studentId,
        deletedAt: null,
        status: { notIn: ['INSCRITO', 'CANCELADO'] },
        academicYearId: { not: targetAcademicYearId },
        academicYear: { yearCode: { lt: targetYearCode } },
      },
      orderBy: [{ academicYear: { yearCode: 'desc' } }, { enrolledAt: 'desc' }],
      select: { id: true, status: true },
    });

    if (!prior) {
      const anyOther = await tx.enrollment.findFirst({
        where: {
          studentId,
          deletedAt: null,
          status: { notIn: ['INSCRITO', 'CANCELADO'] },
          academicYearId: { not: targetAcademicYearId },
        },
        orderBy: [{ academicYear: { yearCode: 'desc' } }],
        select: { id: true },
      });
      if (anyOther) {
        return { originType: 'REENTRY', previousEnrollmentId: anyOther.id, inferredRepeating: false };
      }
      return { originType: defaultWhenNew, previousEnrollmentId: null, inferredRepeating: false };
    }

    if (prior.status === 'PROMOVIDO') {
      return { originType: 'PROMOTION', previousEnrollmentId: prior.id, inferredRepeating: false };
    }
    if (prior.status === 'REPROBADO') {
      return { originType: 'REPEAT', previousEnrollmentId: prior.id, inferredRepeating: true };
    }
    return { originType: 'REENTRY', previousEnrollmentId: prior.id, inferredRepeating: false };
  }

  private buildNextGradeByEducationMode(
    activeGrades: Array<{
      id: string;
      code: string;
      name: string;
      simatGradeCode: string | null;
      sortOrder: number;
      educationMode: string;
      educationLevel: string;
    }>,
  ) {
    const sorted = [...activeGrades].sort(compareSimatGrades);
    const byMode = new Map<string, typeof sorted>();
    for (const grade of sorted) {
      const key = grade.educationMode || 'TRADITIONAL';
      const list = byMode.get(key) ?? [];
      list.push(grade);
      byMode.set(key, list);
    }

    const nextGradeById = new Map<string, (typeof sorted)[number] | null>();
    for (const list of byMode.values()) {
      for (let i = 0; i < list.length; i += 1) {
        nextGradeById.set(list[i].id, list[i + 1] ?? null);
      }
    }
    return nextGradeById;
  }

  async listEnrollments(
    filters: {
      academicYearId?: string;
      academicGroupId?: string;
      campusId?: string;
      shiftId?: string;
      gradeLevelId?: string;
      status?: string;
      studentCondition?: string;
      originType?: string;
      riskLevel?: string;
      missingGuardian?: boolean;
      search?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, filters.academicYearId, 'ANY'),
    ]);

    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar matrículas de esta sede.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (
      filters.academicGroupId &&
      coordinatorGroupIds !== null &&
      !coordinatorGroupIds.includes(filters.academicGroupId)
    ) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
        'No tienes asignado este grupo dentro de tu coordinación anual activa (ABAC-09).',
        HttpStatus.FORBIDDEN,
      );
    }

    if (coordinatorGroupIds !== null && coordinatorGroupIds.length === 0) {
      return [];
    }

    const q = filters.search?.trim();
    const cond = filters.studentCondition?.trim().toUpperCase();
    const origin = filters.originType?.trim().toUpperCase();

    const [rows, inactiveCatalogRows] = await Promise.all([
      prisma.enrollment.findMany({
        where: {
          deletedAt: null,
          ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
          ...(filters.academicGroupId
            ? { academicGroupId: filters.academicGroupId }
            : coordinatorGroupIds !== null
              ? { academicGroupId: { in: coordinatorGroupIds } }
              : {}),
          ...(filters.status ? { status: filters.status as EnrollmentStatusCode } : {}),
          ...(origin ? { originType: origin as EnrollmentOriginTypeCode } : {}),
          ...(cond === 'ANTIGUO'
            ? {
                OR: [
                  { originType: { in: ['PROMOTION', 'REPEAT', 'REENTRY'] } },
                  { previousEnrollmentId: { not: null } },
                ],
              }
            : cond === 'NUEVO'
              ? {
                  originType: { in: ['NEW_ADMISSION', 'DIRECT_ENROLLMENT'] },
                  previousEnrollmentId: null,
                }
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
          academicYear: {
            select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
          },
          academicGroup: {
            include: {
              campus: { select: { id: true, code: true, name: true, isActive: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true, isActive: true } },
              gradeLevel: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  educationLevel: true,
                  simatGradeCode: true,
                  sortOrder: true,
                  isActive: true,
                },
              },
            },
          },
          requirementChecks: {
            where: {
              isSubmitted: false,
              requirement: { isActive: true, deletedAt: null },
            },
            select: {
              requirementId: true,
              requirement: { select: { id: true, description: true, educationLevel: true } },
            },
          },
          previousEnrollment: {
            select: {
              id: true,
              enrollmentCode: true,
              status: true,
              academicYear: { select: { id: true, yearCode: true, name: true } },
              academicGroup: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  gradeLevel: { select: { id: true, code: true, name: true } },
                },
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
      }),
      prisma.groupCatalog.findMany({
        where: { isActive: false },
        select: { code: true },
      }),
    ]);

    const inactiveCatalogSet = new Set(inactiveCatalogRows.map((c) => c.code.trim().toUpperCase()));
    const transferMetaMap = await getEnrollmentsTransferMetaMap(
      prisma,
      rows.map((r) => r.id),
    );

    return rows.map((row) => {
      const transferMeta = transferMetaMap.get(row.id);
      const guardianSummary = summarizeGuardians(row.student.guardians);
      const grp = row.academicGroup;
      const groupIsEffectivelyActive = Boolean(
        grp &&
          !grp.deletedAt &&
          grp.isActive &&
          grp.campus.isActive &&
          grp.shift.isActive &&
          grp.gradeLevel.isActive &&
          !inactiveCatalogSet.has(grp.code.trim().toUpperCase()),
      );

      let formalizeBlockReason: string | null = null;
      if (row.status === 'INSCRITO') {
        if (row.academicYear.isClosed) {
          formalizeBlockReason = `El año lectivo ${row.academicYear.yearCode} está cerrado.`;
        } else if (!groupIsEffectivelyActive) {
          formalizeBlockReason = 'El grupo asignado está inactivo. Asigna un grupo activo antes de formalizar.';
        } else if (norm.requirePrimaryGuardianOnEnrollment && !guardianSummary.hasPrimaryGuardian) {
          formalizeBlockReason = 'Falta asignar un acudiente principal obligatorio.';
        }
      }

      const rowEducationLevel = (row.academicGroup.gradeLevel.educationLevel || '')
        .trim()
        .toUpperCase();
      const pendingRequirements = row.requirementChecks
        .filter(
          (chk) =>
            chk.requirement.educationLevel === rowEducationLevel ||
            chk.requirement.educationLevel === 'TODOS',
        )
        .map((chk) => ({
          id: chk.requirement.id,
          description: chk.requirement.description,
          educationLevel: chk.requirement.educationLevel,
        }));
      const pendingRequirementsCount = pendingRequirements.length;

      return {
        ...row,
        ...guardianSummary,
        observations: row.observations ?? null,
        requirementsCategory: row.requirementsCategory ?? null,
        isTransferStudent: transferMeta?.isTransferStudent ?? false,
        entryPeriodNumber: transferMeta?.entryPeriodNumber ?? null,
        transferGradesStatus: transferMeta?.transferGradesStatus ?? 'NOT_APPLICABLE',
        pendingRequirementsCount,
        hasPendingRequirements: pendingRequirementsCount > 0,
        pendingRequirements,
        originType: row.originType,
        studentCondition: getStudentConditionFromOrigin(
          row.originType,
          Boolean(row.previousEnrollmentId),
        ),
        groupIsEffectivelyActive,
        canFormalize: row.status === 'INSCRITO' && formalizeBlockReason === null,
        formalizeBlockReason,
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

      // 2. Validar jerarquía activa (Sede, Jornada, Grado y Catálogo) y alcance por sede ABAC-04
      await this.assertGroupHierarchyActiveInTx(tx, group.id);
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

      // 4. Evitar doble matrícula en el mismo año lectivo (si existía CANCELADO o borrado lógico, se reactiva)
      const existingEnrollment = await tx.enrollment.findUnique({
        where: {
          studentId_academicYearId: {
            studentId: student.id,
            academicYearId: dto.academicYearId,
          },
        },
      });
      if (existingEnrollment && !existingEnrollment.deletedAt && existingEnrollment.status !== 'CANCELADO') {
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
      const detectedOrigin = await this.detectStudentOriginInTx(
        tx,
        student.id,
        dto.academicYearId,
        year.yearCode,
        dto.status === 'INSCRITO' ? 'NEW_ADMISSION' : 'DIRECT_ENROLLMENT',
      );
      const codePrefix =
        dto.status === 'INSCRITO' ? norm.inscriptionCodePrefix : norm.enrollmentCodePrefix;
      const enrollmentCode =
        dto.enrollmentCode?.trim() ||
        `${codePrefix}-${year.yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;

      const createdEnrollment = existingEnrollment
        ? await tx.enrollment.update({
            where: { id: existingEnrollment.id },
            data: {
              enrollmentCode,
              academicGroupId: dto.academicGroupId,
              status: dto.status,
              originType: detectedOrigin.originType,
              previousEnrollmentId: detectedOrigin.previousEnrollmentId,
              simatExternalId: dto.simatExternalId || null,
              isRepeating: dto.isRepeating ?? detectedOrigin.inferredRepeating,
              isOverAge: dto.isOverAge ?? false,
              receivesPae: dto.receivesPae ?? false,
              usesSchoolTransport: dto.usesSchoolTransport ?? false,
              previousInstitution: dto.previousInstitution || null,
              withdrawnAt: null,
              withdrawalCauseId: null,
              withdrawalNotes: null,
              enrolledAt: new Date(),
              deletedAt: null,
            },
          })
        : await tx.enrollment.create({
            data: {
              enrollmentCode,
              studentId: student.id,
              academicYearId: dto.academicYearId,
              academicGroupId: dto.academicGroupId,
              status: dto.status,
              originType: detectedOrigin.originType,
              previousEnrollmentId: detectedOrigin.previousEnrollmentId,
              simatExternalId: dto.simatExternalId || null,
              isRepeating: dto.isRepeating ?? detectedOrigin.inferredRepeating,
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

      const simpadeProfileData = {
        housingType: sp?.housingType || null,
        hasInternet: sp?.hasInternet ?? null,
        hasComputerOrTablet: sp?.hasComputerOrTablet ?? null,
        commuteMinutes: sp?.commuteMinutes ?? null,
        householdSize: sp?.householdSize ?? null,
        priorAbsencesCount: sp?.priorAbsencesCount ?? 0,
        riskLevel: risk.riskLevel,
        riskScore: risk.riskScore,
        ...(encryptedBundle ?? {}),
      };

      const simpadeProfile = await tx.simpadeProfile.upsert({
        where: { enrollmentId: createdEnrollment.id },
        create: {
          enrollmentId: createdEnrollment.id,
          ...simpadeProfileData,
        },
        update: simpadeProfileData,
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
      if (dto.isTransferStudent) {
        await syncInitialTransferEnrollmentConfig(tx, {
          enrollmentId: createdEnrollment.id,
          academicYearId: dto.academicYearId,
          isTransferStudent: true,
          entryPeriodNumber: dto.entryPeriodNumber ?? 2,
          previousInstitution: dto.previousInstitution ?? null,
          updatedById: actor.sub,
        });
      }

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
   * Módulo `admissions`: Registra una inscripción interna por pasos:
   * Oferta (Año → Sede → Jornada → Grado → Grupo) → Datos básicos estudiante → Acudiente opcional.
   * Soporta estado inicial `INSCRITO` (por defecto, sin descontar cupo) o `MATRICULADO`
   * (formalización inmediata con bloqueo pesimista `SELECT ... FOR UPDATE` y control de cupo/acudiente).
   */
  async createInscription(
    dto: InscriptionCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();
    await this.abacService.assertCampusAccess(actor.sub, dto.campusId);

    const targetStatus: 'INSCRITO' | 'MATRICULADO' =
      dto.status === 'MATRICULADO' ? 'MATRICULADO' : 'INSCRITO';
    const isDirectEnrollment = targetStatus === 'MATRICULADO';

    if ((norm.requireGroupOnInscription || isDirectEnrollment) && !dto.academicGroupId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        isDirectEnrollment
          ? 'Para registrar directamente en estado MATRICULADO debes seleccionar un grupo académico.'
          : 'La configuración institucional exige seleccionar un grupo al registrar la inscripción.',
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
      if (year.status === 'FINALIZADO' || year.isClosed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El año lectivo ${year.name} está finalizado y no admite nuevas inscripciones.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      const activeInscriptionYear = await tx.academicYear.findFirst({
        where: { deletedAt: null, status: 'INSCRIPCION' },
        select: { id: true, yearCode: true, name: true },
      });
      if (activeInscriptionYear && activeInscriptionYear.id !== year.id) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `Las inscripciones están habilitadas únicamente para el año ${activeInscriptionYear.yearCode} (${activeInscriptionYear.name} — En Inscripción).`,
          HttpStatus.BAD_REQUEST,
          [
            {
              field: 'academicYearId',
              message: `Selecciona el año en inscripción (${activeInscriptionYear.yearCode}).`,
            },
          ],
        );
      }

      const inactiveCatalogRows = await tx.groupCatalog.findMany({
        where: { isActive: false },
        select: { code: true },
      });
      const inactiveCatalogCodes = inactiveCatalogRows.map((c) => c.code);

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
              campus: { isActive: true, deletedAt: null },
              shift: { isActive: true },
              gradeLevel: { isActive: true, deletedAt: null },
              ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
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
              campus: { isActive: true, deletedAt: null },
              shift: { isActive: true },
              gradeLevel: { isActive: true, deletedAt: null },
              ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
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
      if (existing && !existing.deletedAt && existing.status !== 'CANCELADO') {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El estudiante ${student.firstName} ${student.lastName} ya se encuentra en estado ${existing.status} (${existing.enrollmentCode}) para el año ${year.yearCode}.`,
          HttpStatus.CONFLICT,
        );
      }

      if (dto.guardian) {
        await this.applyInlineGuardianInTx(tx, student.id, dto.guardian);
      }

      let currentEnrolled = group.enrolledCount;
      let maxCapacity = group.maxCapacity;

      if (isDirectEnrollment) {
        const lockedGroups = await tx.$queryRaw<LockedGroupRow[]>`
          SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
          FROM aca_grupos
          WHERE id = ${group.id}
          FOR UPDATE
        `;
        const locked = lockedGroups[0];
        if (!locked || locked.deleted_at || !locked.is_active) {
          throw new DomainException(
            ErrorCode.NOT_FOUND,
            'El grupo académico seleccionado no existe o está inactivo.',
            HttpStatus.NOT_FOUND,
          );
        }
        currentEnrolled = Number(locked.enrolled_count);
        maxCapacity = Number(locked.max_capacity);

        if (currentEnrolled >= maxCapacity && norm.enforceGroupCapacity) {
          throw new DomainException(
            ErrorCode.GROUP_CAPACITY_EXCEEDED,
            `El grupo ${formatAcademicGroupShortLabel(locked, { prefixIfEmpty: false })} alcanzó su cupo máximo (${currentEnrolled}/${maxCapacity}).`,
            HttpStatus.CONFLICT,
            [
              {
                field: 'academicGroupId',
                message: `Sin cupos disponibles (${currentEnrolled}/${maxCapacity}).`,
              },
            ],
          );
        }

        if (norm.requirePrimaryGuardianOnEnrollment) {
          const hasPrimary = await tx.studentGuardian.findFirst({
            where: { studentId: student.id, isPrimaryGuardian: true },
            select: { id: true },
          });
          if (!hasPrimary) {
            throw new DomainException(
              ErrorCode.VALIDATION_ERROR,
              'La configuración institucional exige asignar un acudiente principal para registrar directamente en estado MATRICULADO.',
              HttpStatus.BAD_REQUEST,
              [{ field: 'guardian', message: 'Asigna un acudiente principal.' }],
            );
          }
        }
      }

      const detectedOrigin = await this.detectStudentOriginInTx(
        tx,
        student.id,
        dto.academicYearId,
        year.yearCode,
        'NEW_ADMISSION',
      );
      const codePrefix = isDirectEnrollment ? norm.enrollmentCodePrefix : norm.inscriptionCodePrefix;
      const enrollmentCode = `${codePrefix}-${year.yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;
      const inscription = existing
        ? await tx.enrollment.update({
            where: { id: existing.id },
            data: {
              enrollmentCode,
              academicGroupId: group.id,
              status: targetStatus,
              originType: detectedOrigin.originType,
              previousEnrollmentId: detectedOrigin.previousEnrollmentId,
              isRepeating: detectedOrigin.inferredRepeating,
              previousInstitution: dto.previousInstitution || null,
              withdrawnAt: null,
              withdrawalCauseId: null,
              withdrawalNotes: null,
              enrolledAt: new Date(),
              deletedAt: null,
            },
          })
        : await tx.enrollment.create({
            data: {
              enrollmentCode,
              studentId: student.id,
              academicYearId: dto.academicYearId,
              academicGroupId: group.id,
              status: targetStatus,
              originType: detectedOrigin.originType,
              previousEnrollmentId: detectedOrigin.previousEnrollmentId,
              isRepeating: detectedOrigin.inferredRepeating,
              previousInstitution: dto.previousInstitution || null,
            },
          });

      if (dto.isTransferStudent || existing) {
        await syncInitialTransferEnrollmentConfig(tx, {
          enrollmentId: inscription.id,
          academicYearId: dto.academicYearId,
          isTransferStudent: Boolean(dto.isTransferStudent),
          entryPeriodNumber: dto.isTransferStudent ? (dto.entryPeriodNumber ?? 2) : null,
          previousInstitution: dto.previousInstitution ?? null,
          updatedById: actor.sub,
        });
      }

      if (isDirectEnrollment) {
        await tx.$executeRaw`UPDATE aca_grupos SET enrolled_count = enrolled_count + 1, updated_at = NOW(3) WHERE id = ${group.id}`;
        const risk = computeSimpadeRisk({
          isRepeating: detectedOrigin.inferredRepeating,
          isOverAge: false,
          priorAbsencesCount: 0,
          hasInternet: null,
          hasComputerOrTablet: null,
          commuteMinutes: null,
          conflictVictim: student.conflictVictim,
          stratum: student.stratum,
          hasPiar: student.hasPiar,
        });
        await tx.simpadeProfile.upsert({
          where: { enrollmentId: inscription.id },
          create: {
            enrollmentId: inscription.id,
            priorAbsencesCount: 0,
            riskLevel: risk.riskLevel,
            riskScore: risk.riskScore,
          },
          update: {
            riskLevel: risk.riskLevel,
            riskScore: risk.riskScore,
          },
        });
      }

      const guardians = await tx.studentGuardian.findMany({
        where: { studentId: student.id },
        include: { guardian: true },
        orderBy: { isPrimaryGuardian: 'desc' },
      });

      return {
        inscription,
        student,
        group: isDirectEnrollment ? { ...group, enrolledCount: currentEnrolled + 1 } : group,
        year,
        overcapacityWarning: currentEnrolled >= maxCapacity,
        guardianSummary: summarizeGuardians(guardians),
      };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: isDirectEnrollment ? 'ENROLLMENT_CREATED_FROM_INSCRIPTION' : 'INSCRIPTION_CREATED',
      entityType: 'ENROLLMENT',
      entityId: result.inscription.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        enrollmentCode: result.inscription.enrollmentCode,
        status: result.inscription.status,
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
        title: isDirectEnrollment
          ? `Nueva matrícula registrada (${result.inscription.enrollmentCode})`
          : `Nueva inscripción registrada (${result.inscription.enrollmentCode})`,
        message: `${result.student.firstName} ${result.student.lastName} ${isDirectEnrollment ? 'matriculado' : 'inscrito'} en ${result.group.gradeLevel.name} · ${result.group.campus.name} (${result.group.shift.name}).`,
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

      await this.assertGroupHierarchyActiveInTx(tx, group.id);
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
      const nextEnrollmentCode = await this.resolveStatusAlignedCodeInTx(
        tx,
        current.id,
        current.enrollmentCode,
        current.academicYear.yearCode,
        norm.inscriptionCodePrefix,
        norm.enrollmentCodePrefix,
        'MATRICULADO',
      );

      const updated = await tx.enrollment.update({
        where: { id },
        data: {
          enrollmentCode: nextEnrollmentCode,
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

      if (dto.isTransferStudent !== undefined) {
        await syncInitialTransferEnrollmentConfig(tx, {
          enrollmentId: updated.id,
          academicYearId: current.academicYearId,
          isTransferStudent: Boolean(dto.isTransferStudent),
          entryPeriodNumber: dto.isTransferStudent ? (dto.entryPeriodNumber ?? 2) : null,
          previousInstitution:
            dto.previousInstitution !== undefined
              ? dto.previousInstitution || null
              : current.previousInstitution,
          updatedById: actor.sub,
        });
      }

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
      studentCondition: getStudentConditionFromOrigin(
        result.enrollment.originType,
        Boolean(result.enrollment.previousEnrollmentId),
      ),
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
   * Asigna o corrige el grupo académico activo de una inscripción pendiente (INSCRITO)
   * antes de formalizar la matrícula. No modifica cupos definitivos.
   */
  async updateInscriptionGroup(
    id: string,
    dto: InscriptionUpdateGroupInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.enrollment.findFirst({
        where: { id, deletedAt: null },
        include: {
          academicYear: true,
          academicGroup: { include: { campus: true, shift: true, gradeLevel: true } },
          student: true,
        },
      });
      if (!current) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Inscripción no encontrada.', HttpStatus.NOT_FOUND);
      }
      if (current.status !== 'INSCRITO') {
        throw new DomainException(
          ErrorCode.CONFLICT,
          'Solo se puede corregir el grupo de inscripciones en estado INSCRITO. Para matriculados usa Traslado de Grupo.',
          HttpStatus.CONFLICT,
        );
      }
      if (current.academicYear.isClosed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El año lectivo ${current.academicYear.name} se encuentra cerrado.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      await this.abacService.assertCampusAccess(actor.sub, current.academicGroup.campusId);

      const targetGroup = await tx.academicGroup.findFirst({
        where: { id: dto.academicGroupId, deletedAt: null, isActive: true },
        include: { campus: true, shift: true, gradeLevel: true },
      });
      if (!targetGroup) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El grupo académico seleccionado no existe o está inactivo.',
          HttpStatus.NOT_FOUND,
        );
      }
      if (targetGroup.academicYearId !== current.academicYearId) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El grupo seleccionado debe pertenecer al mismo año lectivo de la inscripción.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'academicGroupId', message: 'El grupo no pertenece al mismo año lectivo.' }],
        );
      }

      await this.assertGroupHierarchyActiveInTx(tx, targetGroup.id);
      await this.abacService.assertCampusAccess(actor.sub, targetGroup.campusId);

      const isReturningStudent =
        getStudentConditionFromOrigin(current.originType, Boolean(current.previousEnrollmentId)) ===
        'ANTIGUO';
      if (
        isReturningStudent &&
        targetGroup.gradeLevelId !== current.academicGroup.gradeLevelId &&
        !dto.allowGradeChange
      ) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El estudiante antiguo está inscrito en ${current.academicGroup.gradeLevel.name}. Habilita explícitamente la corrección administrativa de grado si deseas moverlo a ${targetGroup.gradeLevel.name}.`,
          HttpStatus.BAD_REQUEST,
          [
            {
              field: 'academicGroupId',
              message: `Para cambiar de grado en un inscrito antiguo debes habilitar la corrección de grado.`,
            },
          ],
        );
      }

      const updated = await tx.enrollment.update({
        where: { id },
        data: { academicGroupId: targetGroup.id },
        include: {
          academicYear: {
            select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
          },
          academicGroup: {
            include: {
              campus: { select: { id: true, code: true, name: true, isActive: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true, isActive: true } },
              gradeLevel: {
                select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true, isActive: true },
              },
            },
          },
        },
      });

      return { current, updated, targetGroup };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'INSCRIPTION_GROUP_UPDATED',
      entityType: 'ENROLLMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { academicGroupId: result.current.academicGroupId },
      after: { academicGroupId: result.targetGroup.id },
    });

    return result.updated;
  }

  /**
   * Formalización / Matrícula Masiva (INSCRITO → MATRICULADO) bajo `SELECT ... FOR UPDATE`
   * ordenado determinísticamente por `academic_group_id` para evitar deadlocks.
   * Cuando se indica `targetAcademicGroupId`, permite reubicar Sede/Jornada/Grupo pero
   * BLOQUEA ESTRICTAMENTE cualquier cambio de grado (`400 VALIDATION_ERROR`).
   */
  async bulkFormalizeEnrollments(
    dto: EnrollmentBulkFormalizeInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();
    const uniqueIds = Array.from(new Set(dto.enrollmentIds));

    const result = await prisma.$transaction(async (tx) => {
      let targetGroup: {
        id: string;
        academicYearId: string;
        campusId: string;
        shiftId: string;
        gradeLevelId: string;
        code: string;
        name: string | null;
        isActive: boolean;
        deletedAt: Date | null;
        gradeLevel: { id: string; name: string; code: string };
      } | null = null;

      if (dto.targetAcademicGroupId) {
        const foundTarget = await tx.academicGroup.findFirst({
          where: { id: dto.targetAcademicGroupId, deletedAt: null, isActive: true },
          include: { gradeLevel: { select: { id: true, name: true, code: true } } },
        });
        if (!foundTarget) {
          throw new DomainException(
            ErrorCode.NOT_FOUND,
            'El grupo destino seleccionado no existe o está inactivo.',
            HttpStatus.NOT_FOUND,
          );
        }
        await this.assertGroupHierarchyActiveInTx(tx, foundTarget.id);
        await this.abacService.assertCampusAccess(actor.sub, foundTarget.campusId);
        targetGroup = foundTarget;
      }

      const records = await tx.enrollment.findMany({
        where: { id: { in: uniqueIds }, deletedAt: null },
        include: {
          student: {
            include: {
              guardians: {
                where: { isPrimaryGuardian: true },
                select: { id: true },
              },
            },
          },
          academicYear: true,
          academicGroup: {
            include: {
              gradeLevel: { select: { id: true, name: true, code: true } },
            },
          },
          simpadeProfile: true,
        },
      });
      const recordMap = new Map(records.map((r) => [r.id, r]));

      // Regla estricta anti-error: si se especificó grupo destino común, NINGÚN inscrito puede cambiar de grado ni de año lectivo
      if (targetGroup) {
        for (const rec of records) {
          if (rec.status !== 'INSCRITO') continue;
          if (rec.academicYearId !== targetGroup.academicYearId) {
            throw new DomainException(
              ErrorCode.VALIDATION_ERROR,
              `El grupo destino no pertenece al año lectivo ${rec.academicYear.yearCode} de la inscripción ${rec.enrollmentCode}.`,
              HttpStatus.BAD_REQUEST,
              [{ field: 'targetAcademicGroupId', message: 'El grupo destino debe pertenecer al mismo año lectivo.' }],
            );
          }
          if (rec.academicGroup.gradeLevelId !== targetGroup.gradeLevelId) {
            throw new DomainException(
              ErrorCode.VALIDATION_ERROR,
              `La matrícula masiva no permite cambiar de grado al estudiante (${rec.student.firstName} ${rec.student.lastName} está inscrito en ${rec.academicGroup.gradeLevel.name} y el destino es ${targetGroup.gradeLevel.name}).`,
              HttpStatus.BAD_REQUEST,
              [
                {
                  field: 'targetAcademicGroupId',
                  message: `El grado destino debe coincidir exactamente con ${rec.academicGroup.gradeLevel.name}.`,
                },
              ],
            );
          }
        }
      }

      // Bloquear todos los grupos involucrados en orden determinístico de ID para prevenir deadlocks
      const groupIdsToLock = Array.from(
        new Set([
          ...(targetGroup ? [targetGroup.id] : []),
          ...records.map((r) => r.academicGroupId),
        ]),
      ).sort();

      const lockedGroupState = new Map<
        string,
        {
          id: string;
          academicYearId: string;
          campusId: string;
          code: string;
          name: string | null;
          maxCapacity: number;
          enrolledCount: number;
          isActive: boolean;
          deletedAt: Date | null;
        }
      >();

      for (const gid of groupIdsToLock) {
        const lockedRows = await tx.$queryRaw<LockedGroupRow[]>`
          SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
          FROM aca_grupos
          WHERE id = ${gid}
          FOR UPDATE
        `;
        const row = lockedRows[0];
        if (row) {
          lockedGroupState.set(row.id, {
            id: row.id,
            academicYearId: row.academic_year_id,
            campusId: row.campus_id,
            code: row.code,
            name: row.name,
            maxCapacity: Number(row.max_capacity),
            enrolledCount: Number(row.enrolled_count),
            isActive: Boolean(row.is_active),
            deletedAt: row.deleted_at,
          });
        }
      }

      const activeHierarchyCache = new Map<string, string | null>();
      const groupIncrements = new Map<string, number>();
      const formalizedIds: string[] = [];
      const skipped: Array<{
        id: string;
        enrollmentCode: string | null;
        studentName: string;
        reason: string;
      }> = [];

      const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

      for (const enrollmentId of uniqueIds) {
        const current = recordMap.get(enrollmentId);
        if (!current) {
          skipped.push({
            id: enrollmentId,
            enrollmentCode: null,
            studentName: 'Registro no encontrado',
            reason: 'Inscripción no encontrada o eliminada.',
          });
          continue;
        }

        const studentName = [
          current.student.firstName,
          current.student.middleName,
          current.student.lastName,
          current.student.secondLastName,
        ]
          .filter(Boolean)
          .join(' ');

        if (current.status !== 'INSCRITO') {
          skipped.push({
            id: current.id,
            enrollmentCode: current.enrollmentCode,
            studentName,
            reason: `Solo se formalizan registros en estado INSCRITO (actual: ${current.status}).`,
          });
          continue;
        }

        if (current.academicYear.isClosed) {
          skipped.push({
            id: current.id,
            enrollmentCode: current.enrollmentCode,
            studentName,
            reason: `El año lectivo ${current.academicYear.yearCode} está cerrado.`,
          });
          continue;
        }

        if (allowedCampuses !== null && !allowedCampuses.includes(current.academicGroup.campusId)) {
          skipped.push({
            id: current.id,
            enrollmentCode: current.enrollmentCode,
            studentName,
            reason: 'Sin permisos sobre la sede origen de la inscripción.',
          });
          continue;
        }

        const effectiveGroupId = targetGroup ? targetGroup.id : current.academicGroupId;
        const lockedGrp = lockedGroupState.get(effectiveGroupId);

        if (!lockedGrp || lockedGrp.deletedAt || !lockedGrp.isActive) {
          skipped.push({
            id: current.id,
            enrollmentCode: current.enrollmentCode,
            studentName,
            reason: 'El grupo asignado no existe o está inactivo. Corrígelo antes de formalizar.',
          });
          continue;
        }

        if (allowedCampuses !== null && !allowedCampuses.includes(lockedGrp.campusId)) {
          skipped.push({
            id: current.id,
            enrollmentCode: current.enrollmentCode,
            studentName,
            reason: 'Sin permisos sobre la sede destino.',
          });
          continue;
        }

        if (!activeHierarchyCache.has(effectiveGroupId)) {
          try {
            await this.assertGroupHierarchyActiveInTx(tx, effectiveGroupId);
            activeHierarchyCache.set(effectiveGroupId, null);
          } catch (err) {
            activeHierarchyCache.set(
              effectiveGroupId,
              err instanceof Error ? err.message : 'La jerarquía del grupo está inactiva.',
            );
          }
        }
        const hierarchyErr = activeHierarchyCache.get(effectiveGroupId);
        if (hierarchyErr) {
          skipped.push({
            id: current.id,
            enrollmentCode: current.enrollmentCode,
            studentName,
            reason: hierarchyErr,
          });
          continue;
        }

        if (lockedGrp.enrolledCount >= lockedGrp.maxCapacity && norm.enforceGroupCapacity) {
          skipped.push({
            id: current.id,
            enrollmentCode: current.enrollmentCode,
            studentName,
            reason: `Cupo lleno en ${formatAcademicGroupShortLabel(lockedGrp, { prefixIfEmpty: false })} (${lockedGrp.enrolledCount}/${lockedGrp.maxCapacity}).`,
          });
          continue;
        }

        if (norm.requirePrimaryGuardianOnEnrollment && current.student.guardians.length === 0) {
          skipped.push({
            id: current.id,
            enrollmentCode: current.enrollmentCode,
            studentName,
            reason: 'Falta asignar un acudiente principal obligatorio antes de formalizar.',
          });
          continue;
        }

        const nextEnrollmentCode = await this.resolveStatusAlignedCodeInTx(
          tx,
          current.id,
          current.enrollmentCode,
          current.academicYear.yearCode,
          norm.inscriptionCodePrefix,
          norm.enrollmentCodePrefix,
          'MATRICULADO',
        );

        await tx.enrollment.update({
          where: { id: current.id },
          data: {
            enrollmentCode: nextEnrollmentCode,
            status: 'MATRICULADO',
            academicGroupId: effectiveGroupId,
            enrolledAt: new Date(),
          },
        });

        if (!current.simpadeProfile) {
          const risk = computeSimpadeRisk({
            isRepeating: current.isRepeating,
            isOverAge: current.isOverAge,
            priorAbsencesCount: 0,
            hasInternet: null,
            hasComputerOrTablet: null,
            commuteMinutes: null,
            conflictVictim: current.student.conflictVictim,
            stratum: current.student.stratum,
            hasPiar: current.student.hasPiar,
          });
          await tx.simpadeProfile.create({
            data: {
              enrollmentId: current.id,
              priorAbsencesCount: 0,
              riskLevel: risk.riskLevel,
              riskScore: risk.riskScore,
            },
          });
        }

        lockedGrp.enrolledCount += 1;
        groupIncrements.set(effectiveGroupId, (groupIncrements.get(effectiveGroupId) ?? 0) + 1);
        formalizedIds.push(current.id);
      }

      for (const [gid, delta] of groupIncrements.entries()) {
        await tx.$executeRaw`
          UPDATE aca_grupos
          SET enrolled_count = enrolled_count + ${delta}, updated_at = NOW(3)
          WHERE id = ${gid}
        `;
      }

      return {
        formalizedCount: formalizedIds.length,
        skippedCount: skipped.length,
        formalizedIds,
        skipped,
      };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENTS_BULK_FORMALIZED',
      entityType: 'ENROLLMENT',
      entityId: dto.targetAcademicGroupId ?? result.formalizedIds[0] ?? 'bulk-formalize',
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        targetAcademicGroupId: dto.targetAcademicGroupId ?? null,
        formalizedCount: result.formalizedCount,
        skippedCount: result.skippedCount,
        formalizedIds: result.formalizedIds,
      },
    });

    return result;
  }



  private async resolveStatusAlignedCodeInTx(
    tx: TenantPrisma.TransactionClient,
    enrollmentId: string,
    currentCode: string,
    yearCode: number,
    inscriptionPrefix: string,
    enrollmentPrefix: string,
    targetStatus: 'INSCRITO' | 'MATRICULADO',
  ): Promise<string> {
    const ins = inscriptionPrefix.trim().toUpperCase();
    const mat = enrollmentPrefix.trim().toUpperCase();
    if (!ins || !mat || ins === mat) return currentCode;

    const fromPrefix = targetStatus === 'MATRICULADO' ? ins : mat;
    const toPrefix = targetStatus === 'MATRICULADO' ? mat : ins;
    if (!currentCode.toUpperCase().startsWith(`${fromPrefix}-`)) {
      return currentCode;
    }

    const candidate = `${toPrefix}-${currentCode.slice(fromPrefix.length + 1)}`;
    const dup = await tx.enrollment.findFirst({
      where: { enrollmentCode: candidate, id: { not: enrollmentId } },
      select: { id: true },
    });
    if (!dup) return candidate;

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const fallback = `${toPrefix}-${yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;
      const exists = await tx.enrollment.findFirst({
        where: { enrollmentCode: fallback },
        select: { id: true },
      });
      if (!exists) return fallback;
    }
    return currentCode;
  }

  /**
   * Asigna o vincula un acudiente directamente a la inscripción/matrícula sin salir de la bandeja.
   */
  async assignQuickGuardianToEnrollment(
    id: string,
    dto: EnrollmentQuickGuardianInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const result = await prisma.$transaction(async (tx) => {
      const enrollment = await tx.enrollment.findFirst({
        where: { id, deletedAt: null },
        include: {
          academicYear: { select: { id: true, yearCode: true, status: true, isClosed: true } },
          academicGroup: { select: { id: true, campusId: true } },
          student: { select: { id: true, firstName: true, lastName: true } },
        },
      });
      if (!enrollment) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Registro de matrícula no encontrado.', HttpStatus.NOT_FOUND);
      }
      if (enrollment.academicYear.status === 'FINALIZADO' || enrollment.academicYear.isClosed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El año lectivo ${enrollment.academicYear.yearCode} está finalizado.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      await this.abacService.assertCampusAccess(actor.sub, enrollment.academicGroup.campusId);
      await this.applyInlineGuardianInTx(tx, enrollment.studentId, dto.guardian);

      const links = await tx.studentGuardian.findMany({
        where: { studentId: enrollment.studentId },
        include: { guardian: true },
        orderBy: { isPrimaryGuardian: 'desc' },
      });
      return { enrollment, summary: summarizeGuardians(links) };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENT_QUICK_GUARDIAN_ASSIGNED',
      entityType: 'ENROLLMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        studentId: result.enrollment.studentId,
        primaryGuardian: result.summary.primaryGuardian,
      },
    });

    return {
      enrollmentId: id,
      studentId: result.enrollment.studentId,
      ...result.summary,
    };
  }

  /**
   * Lista estudiantes de un año lectivo para cierre/promoción académica masiva
   * con sugerencia automática basada en definitivas 5D y último grado del ciclo.
   */
  async getYearEndPromotionCandidates(
    filters: {
      academicYearId: string;
      campusId?: string;
      shiftId?: string;
      gradeLevelId?: string;
      academicGroupId?: string;
      statusFilter?: string;
      search?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    if (!filters.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe seleccionar un año lectivo para consultar candidatos de cierre/promoción.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);
    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar esta sede educativa.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [academicYear, activeGrades, statusCatalogRows, activeScale] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: filters.academicYearId, deletedAt: null } }),
      prisma.gradeLevel.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          simatGradeCode: true,
          sortOrder: true,
          educationMode: true,
          educationLevel: true,
        },
      }),
      prisma.enrollmentStatusCatalog.findMany({
        where: { code: { in: ['PROMOVIDO', 'REPROBADO', 'GRADUADO'] } },
      }),
      prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
        select: { passingScore: true, maxFailedAreasToPromote: true, name: true },
      }),
    ]);

    if (!academicYear) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const statusActiveMap = new Map<string, boolean>();
    for (const def of ENROLLMENT_STATUS_CATALOG) {
      if (['PROMOVIDO', 'REPROBADO', 'GRADUADO'].includes(def.code)) {
        statusActiveMap.set(def.code, def.isActive);
      }
    }
    for (const row of statusCatalogRows) {
      statusActiveMap.set(row.code, row.isActive);
    }

    const graduadoActive = statusActiveMap.get('GRADUADO') ?? false;
    const maxFailedAreasToPromote = activeScale?.maxFailedAreasToPromote ?? 2;
    const passingScore = activeScale ? Number(activeScale.passingScore) : 3.0;

    const allowedStatuses: EnrollmentStatusCode[] =
      filters.statusFilter?.toUpperCase() === 'ALL'
        ? ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO']
        : filters.statusFilter?.toUpperCase() === 'PROMOVIDO'
          ? ['PROMOVIDO']
          : filters.statusFilter?.toUpperCase() === 'REPROBADO'
            ? ['REPROBADO']
            : filters.statusFilter?.toUpperCase() === 'GRADUADO'
              ? ['GRADUADO']
              : ['MATRICULADO'];

    const q = filters.search?.trim();

    const enrollments = await prisma.enrollment.findMany({
      where: {
        academicYearId: academicYear.id,
        deletedAt: null,
        status: { in: allowedStatuses },
        ...(filters.academicGroupId ? { academicGroupId: filters.academicGroupId } : {}),
        academicGroup: {
          ...(filters.campusId
            ? { campusId: filters.campusId }
            : allowedCampuses !== null
              ? { campusId: { in: allowedCampuses } }
              : {}),
          ...(filters.shiftId ? { shiftId: filters.shiftId } : {}),
          ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
        },
        ...(q
          ? {
              OR: [
                { enrollmentCode: { contains: q } },
                { student: { firstName: { contains: q } } },
                { student: { lastName: { contains: q } } },
                { student: { documentNumber: { contains: q } } },
              ],
            }
          : {}),
      },
      include: {
        student: true,
        academicGroup: {
          include: {
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true, simatCode: true } },
            gradeLevel: {
              select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
            },
          },
        },
      },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
    });

    const enrollmentIds = enrollments.map((e) => e.id);
    const [finalGrades, periodGradeCounts] = enrollmentIds.length
      ? await Promise.all([
          prisma.finalSubjectGrade.findMany({
            where: { academicYearId: academicYear.id, enrollmentId: { in: enrollmentIds } },
            include: { subject: { select: { id: true, areaId: true } } },
          }),
          prisma.periodSubjectGrade.groupBy({
            by: ['enrollmentId'],
            where: { enrollmentId: { in: enrollmentIds } },
            _count: { _all: true },
            _avg: { finalPeriodScore: true },
          }),
        ])
      : [[], []];

    const finalsByEnrollment = new Map<string, typeof finalGrades>();
    for (const fg of finalGrades) {
      const list = finalsByEnrollment.get(fg.enrollmentId) ?? [];
      list.push(fg);
      finalsByEnrollment.set(fg.enrollmentId, list);
    }
    const periodSummaryByEnrollment = new Map(
      periodGradeCounts.map((row) => [
        row.enrollmentId,
        {
          count: row._count._all,
          avg: row._avg.finalPeriodScore !== null ? Number(row._avg.finalPeriodScore) : null,
        },
      ]),
    );

    const nextGradeById = this.buildNextGradeByEducationMode(activeGrades);
    const canApplyYear = academicYear.status === 'VIGENTE' && !academicYear.isClosed;

    const candidates = enrollments.map((enr) => {
      const nextGrade = nextGradeById.get(enr.academicGroup.gradeLevelId) ?? null;
      const isTerminalGrade = !nextGrade;
      const finals = finalsByEnrollment.get(enr.id) ?? [];
      const periodInfo = periodSummaryByEnrollment.get(enr.id) ?? { count: 0, avg: null };

      let averageScore: number | null = null;
      let failedSubjectsCount = 0;
      let failedAreasCount = 0;
      let gradeDataSource: 'FINAL' | 'PERIOD_PARTIAL' | 'NONE' = 'NONE';

      if (finals.length > 0) {
        gradeDataSource = 'FINAL';
        const sum = finals.reduce((acc, f) => acc + Number(f.finalScore), 0);
        averageScore = Number((sum / finals.length).toFixed(2));
        const failedAreaIds = new Set<string>();
        for (const f of finals) {
          if (!f.isPassed) {
            failedSubjectsCount += 1;
            failedAreaIds.add(f.subject.areaId);
          }
        }
        failedAreasCount = failedAreaIds.size;
      } else if (periodInfo.count > 0) {
        gradeDataSource = 'PERIOD_PARTIAL';
        averageScore = periodInfo.avg !== null ? Number(periodInfo.avg.toFixed(2)) : null;
      }

      const failsByGrades =
        gradeDataSource === 'FINAL' && failedAreasCount > maxFailedAreasToPromote;

      const suggestedStatus: 'PROMOVIDO' | 'REPROBADO' | 'GRADUADO' = failsByGrades
        ? 'REPROBADO'
        : isTerminalGrade && graduadoActive
          ? 'GRADUADO'
          : 'PROMOVIDO';

      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        currentStatus: enr.status,
        student: {
          id: enr.student.id,
          documentType: enr.student.documentType,
          documentNumber: enr.student.documentNumber,
          fullName: [
            enr.student.firstName,
            enr.student.middleName,
            enr.student.lastName,
            enr.student.secondLastName,
          ]
            .filter(Boolean)
            .join(' '),
        },
        academicGroup: {
          id: enr.academicGroup.id,
          code: enr.academicGroup.code,
          name: enr.academicGroup.name,
          label: formatAcademicGroupLabel(enr.academicGroup),
          campusId: enr.academicGroup.campusId,
          campusName: enr.academicGroup.campus.name,
          shiftId: enr.academicGroup.shiftId,
          shiftName: enr.academicGroup.shift.name,
          gradeLevelId: enr.academicGroup.gradeLevelId,
          gradeName: enr.academicGroup.gradeLevel.name,
        },
        isTerminalGrade,
        nextGrade: nextGrade ? { id: nextGrade.id, name: nextGrade.name } : null,
        gradeDataSource,
        finalSubjectsCount: finals.length,
        periodGradesCount: periodInfo.count,
        failedSubjectsCount,
        failedAreasCount,
        averageScore,
        suggestedStatus,
      };
    });

    return {
      academicYear: {
        id: academicYear.id,
        yearCode: academicYear.yearCode,
        name: academicYear.name,
        status: academicYear.status,
        isClosed: academicYear.isClosed,
        canApply: canApplyYear,
      },
      scaleSummary: {
        name: activeScale?.name ?? 'Escala estándar',
        passingScore,
        maxFailedAreasToPromote,
      },
      activePromotionStatuses: {
        PROMOVIDO: statusActiveMap.get('PROMOVIDO') ?? true,
        REPROBADO: statusActiveMap.get('REPROBADO') ?? true,
        GRADUADO: graduadoActive,
      },
      candidates,
      summary: {
        total: candidates.length,
        enrolledCount: candidates.filter((c) => c.currentStatus === 'MATRICULADO').length,
        suggestedPromoted: candidates.filter((c) => c.suggestedStatus === 'PROMOVIDO').length,
        suggestedRepeated: candidates.filter((c) => c.suggestedStatus === 'REPROBADO').length,
        suggestedGraduated: candidates.filter((c) => c.suggestedStatus === 'GRADUADO').length,
        withFinalGrades: candidates.filter((c) => c.gradeDataSource === 'FINAL').length,
      },
    };
  }

  /**
   * Cierre / Promoción Académica Masiva del año lectivo vigente (`MATRICULADO` → `PROMOVIDO` / `REPROBADO` / `GRADUADO`)
   * con actualización atómica de cupos bajo `SELECT ... FOR UPDATE`.
   */
  async applyYearEndPromotionBatch(
    dto: YearEndPromotionBatchInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const year = await prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, deletedAt: null },
    });
    if (!year) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (year.status === 'FINALIZADO' || year.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año lectivo ${year.name} ya se encuentra finalizado y no permite cambios de cierre.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (year.status === 'INSCRIPCION') {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `No puedes ejecutar cierre/promoción sobre el año ${year.name} porque está en estado EN INSCRIPCIÓN.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const requestedStatuses = Array.from(new Set(dto.items.map((i) => i.targetStatus)));
    const catalogRows = await prisma.enrollmentStatusCatalog.findMany({
      where: { code: { in: requestedStatuses } },
    });
    const catalogMap = new Map(catalogRows.map((r) => [r.code, r.isActive]));
    for (const st of requestedStatuses) {
      const fallback = ENROLLMENT_STATUS_CATALOG.find((s) => s.code === st);
      const isActive = catalogMap.has(st) ? catalogMap.get(st)! : (fallback?.isActive ?? true);
      if (!isActive) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El estado "${st}" está inactivo (estado = N) en el catálogo de estados de matrícula. Habilítalo en Configuración o elige otro estado.`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const ids = Array.from(new Set(dto.items.map((i) => i.enrollmentId)));
      const records = await tx.enrollment.findMany({
        where: { id: { in: ids }, academicYearId: dto.academicYearId, deletedAt: null },
        include: {
          student: { select: { firstName: true, middleName: true, lastName: true, secondLastName: true } },
          academicGroup: { select: { id: true, campusId: true } },
        },
      });
      const recMap = new Map(records.map((r) => [r.id, r]));

      const groupIds = Array.from(new Set(records.map((r) => r.academicGroupId))).sort();
      for (const gid of groupIds) {
        await tx.$queryRaw<LockedGroupRow[]>`
          SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
          FROM aca_grupos WHERE id = ${gid} FOR UPDATE
        `;
      }

      const seatDeltas = new Map<string, number>();
      const updatedIds: string[] = [];
      const countsByStatus: Record<'PROMOVIDO' | 'REPROBADO' | 'GRADUADO', number> = {
        PROMOVIDO: 0,
        REPROBADO: 0,
        GRADUADO: 0,
      };
      const skipped: Array<{ enrollmentId: string; studentName: string; reason: string }> = [];

      for (const item of dto.items) {
        const rec = recMap.get(item.enrollmentId);
        if (!rec) {
          skipped.push({
            enrollmentId: item.enrollmentId,
            studentName: 'Registro no encontrado',
            reason: 'Matrícula no encontrada en el año lectivo seleccionado.',
          });
          continue;
        }
        const studentName = [
          rec.student.firstName,
          rec.student.middleName,
          rec.student.lastName,
          rec.student.secondLastName,
        ]
          .filter(Boolean)
          .join(' ');

        if (allowedCampuses !== null && !allowedCampuses.includes(rec.academicGroup.campusId)) {
          skipped.push({
            enrollmentId: rec.id,
            studentName,
            reason: 'Sin permisos ABAC sobre la sede del estudiante.',
          });
          continue;
        }

        if (!['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'].includes(rec.status)) {
          skipped.push({
            enrollmentId: rec.id,
            studentName,
            reason: `No se puede cerrar una matrícula en estado ${rec.status}.`,
          });
          continue;
        }

        if (rec.status === item.targetStatus) {
          skipped.push({
            enrollmentId: rec.id,
            studentName,
            reason: `El estudiante ya se encuentra en estado ${item.targetStatus}.`,
          });
          continue;
        }

        await tx.enrollment.update({
          where: { id: rec.id },
          data: { status: item.targetStatus },
        });

        if (SEAT_OCCUPYING_STATUSES.has(rec.status)) {
          seatDeltas.set(rec.academicGroupId, (seatDeltas.get(rec.academicGroupId) ?? 0) + 1);
        }

        updatedIds.push(rec.id);
        countsByStatus[item.targetStatus] += 1;
      }

      for (const [gid, dec] of seatDeltas.entries()) {
        await tx.$executeRaw`
          UPDATE aca_grupos
          SET enrolled_count = GREATEST(0, enrolled_count - ${dec}), updated_at = NOW(3)
          WHERE id = ${gid}
        `;
      }

      return {
        updatedCount: updatedIds.length,
        skippedCount: skipped.length,
        countsByStatus,
        updatedIds,
        skipped,
      };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ENROLLMENTS_YEAR_END_PROMOTED',
      entityType: 'ACADEMIC_YEAR',
      entityId: dto.academicYearId,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        yearCode: year.yearCode,
        updatedCount: result.updatedCount,
        skippedCount: result.skippedCount,
        countsByStatus: result.countsByStatus,
      },
    });

    return result;
  }

  /**
   * Evalúa los indicadores académicos 5D y la decisión sugerida de promoción/reprobación
   * para un conjunto de matrículas del año vigente según la regla institucional configurada.
   * Garantiza el bloqueo estricto cuando el estudiante no tiene notas requeridas.
   */
  private async evaluatePromotionMetricsForEnrollments(
    sourceYearId: string,
    enrollments: Array<{
      id: string;
      academicGroup: { gradeLevelId: string };
    }>,
    ruleParams: {
      ruleType: PromotionRuleTypeCode;
      failSubjectsThreshold: number;
      failAreasThreshold: number;
      requireGeneralAverage: boolean;
      passingScore: number;
      decimalPlaces: number;
      roundingMode: RoundingModeValue;
    },
    graduadoActive: boolean,
    nextGradeById: Map<string, { id: string; code: string; name: string } | null>,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const ruleMeta = getPromotionRuleMeta(ruleParams.ruleType);
    const enrollmentIds = enrollments.map((e) => e.id);

    const [periods, curriculumPlans, periodGrades, finalGrades] = enrollmentIds.length
      ? await Promise.all([
          prisma.academicPeriod.findMany({
            where: { academicYearId: sourceYearId },
            select: { id: true, weightPct: true },
          }),
          prisma.curriculumPlan.findMany({
            where: { academicYearId: sourceYearId },
            select: { gradeLevelId: true, subjectId: true, areaWeightPct: true },
          }),
          prisma.periodSubjectGrade.findMany({
            where: { enrollmentId: { in: enrollmentIds } },
            select: {
              enrollmentId: true,
              subjectId: true,
              academicPeriodId: true,
              finalPeriodScore: true,
              subject: {
                select: {
                  id: true,
                  name: true,
                  areaId: true,
                  area: { select: { id: true, name: true } },
                },
              },
            },
          }),
          prisma.finalSubjectGrade.findMany({
            where: { academicYearId: sourceYearId, enrollmentId: { in: enrollmentIds } },
            select: {
              enrollmentId: true,
              subjectId: true,
              accumulatedScore: true,
              finalScore: true,
              isPassed: true,
              subject: {
                select: {
                  id: true,
                  name: true,
                  areaId: true,
                  area: { select: { id: true, name: true } },
                },
              },
            },
          }),
        ])
      : [[], [], [], []];

    const periodWeightById = new Map<string, number>();
    for (const p of periods) {
      periodWeightById.set(p.id, toNum(p.weightPct));
    }

    const areaWeightByGradeSubject = new Map<string, number>();
    for (const cp of curriculumPlans) {
      areaWeightByGradeSubject.set(`${cp.gradeLevelId}:${cp.subjectId}`, toNum(cp.areaWeightPct));
    }

    const periodGradesByEnrollment = new Map<string, typeof periodGrades>();
    for (const pg of periodGrades) {
      const list = periodGradesByEnrollment.get(pg.enrollmentId) ?? [];
      list.push(pg);
      periodGradesByEnrollment.set(pg.enrollmentId, list);
    }

    const finalGradesByEnrollment = new Map<string, typeof finalGrades>();
    for (const fg of finalGrades) {
      const list = finalGradesByEnrollment.get(fg.enrollmentId) ?? [];
      list.push(fg);
      finalGradesByEnrollment.set(fg.enrollmentId, list);
    }

    const metricsByEnrollmentId = new Map<
      string,
      {
        hasRequiredGrades: boolean;
        gradeBlockReason: string | null;
        gradeDataSource: 'INFORME_FINAL' | 'PROMEDIO_PERIODOS' | 'NONE';
        evaluatedSubjectsCount: number;
        evaluatedAreasCount: number;
        periodGradesCount: number;
        finalGradesCount: number;
        averageScore: number | null;
        failedSubjectsCount: number;
        failedSubjectNames: string[];
        failedAreasCount: number;
        failedAreaNames: string[];
        calculationReason: string;
        suggestedDecision: 'PROMOVIDO' | 'REPROBADO' | 'GRADUADO' | null;
      }
    >();

    for (const enr of enrollments) {
      const enrPeriodGrades = periodGradesByEnrollment.get(enr.id) ?? [];
      const enrFinalGrades = finalGradesByEnrollment.get(enr.id) ?? [];
      const isTerminalGrade = !nextGradeById.get(enr.academicGroup.gradeLevelId);

      interface EvaluatedSubjectRow {
        subjectId: string;
        subjectName: string;
        areaId: string;
        areaName: string;
        score: number;
        isPassed: boolean;
      }

      const evaluatedSubjects: EvaluatedSubjectRow[] = [];
      let gradeDataSource: 'INFORME_FINAL' | 'PROMEDIO_PERIODOS' | 'NONE' = 'NONE';
      let gradeBlockReason: string | null = null;

      if (ruleMeta.source === 'INFORME_FINAL') {
        if (enrFinalGrades.length === 0) {
          gradeBlockReason =
            enrPeriodGrades.length > 0
              ? 'Sin Informe Final consolidado (tiene notas de periodo; consolida definitivas 5D primero).'
              : 'Sin notas registradas en el año vigente.';
        } else {
          gradeDataSource = 'INFORME_FINAL';
          for (const fg of enrFinalGrades) {
            const score = toNum(fg.finalScore);
            evaluatedSubjects.push({
              subjectId: fg.subjectId,
              subjectName: fg.subject.name,
              areaId: fg.subject.areaId,
              areaName: fg.subject.area.name,
              score,
              isPassed: fg.isPassed && score >= ruleParams.passingScore - 1e-6,
            });
          }
        }
      } else {
        // PROMEDIO de periodos (con fallback a accumulatedScore de finales si solo existen definitivas)
        if (enrPeriodGrades.length > 0) {
          gradeDataSource = 'PROMEDIO_PERIODOS';
          const bySubject = new Map<
            string,
            {
              subjectId: string;
              subjectName: string;
              areaId: string;
              areaName: string;
              entries: Array<{ score: number; weight: number }>;
            }
          >();
          for (const pg of enrPeriodGrades) {
            const bucket = bySubject.get(pg.subjectId) ?? {
              subjectId: pg.subjectId,
              subjectName: pg.subject.name,
              areaId: pg.subject.areaId,
              areaName: pg.subject.area.name,
              entries: [],
            };
            bucket.entries.push({
              score: toNum(pg.finalPeriodScore),
              weight: periodWeightById.get(pg.academicPeriodId) ?? 0,
            });
            bySubject.set(pg.subjectId, bucket);
          }
          for (const bucket of bySubject.values()) {
            const totalWeight = bucket.entries.reduce((acc, item) => acc + (item.weight > 0 ? item.weight : 0), 0);
            const rawAvg =
              totalWeight > 0
                ? bucket.entries.reduce(
                    (acc, item) => acc + item.score * (item.weight > 0 ? item.weight : 0),
                    0,
                  ) / totalWeight
                : bucket.entries.reduce((acc, item) => acc + item.score, 0) / bucket.entries.length;
            const score = roundScore(rawAvg, ruleParams.decimalPlaces, ruleParams.roundingMode);
            evaluatedSubjects.push({
              subjectId: bucket.subjectId,
              subjectName: bucket.subjectName,
              areaId: bucket.areaId,
              areaName: bucket.areaName,
              score,
              isPassed: score >= ruleParams.passingScore - 1e-6,
            });
          }
        } else if (enrFinalGrades.length > 0) {
          gradeDataSource = 'PROMEDIO_PERIODOS';
          for (const fg of enrFinalGrades) {
            const score = toNum(fg.accumulatedScore);
            evaluatedSubjects.push({
              subjectId: fg.subjectId,
              subjectName: fg.subject.name,
              areaId: fg.subject.areaId,
              areaName: fg.subject.area.name,
              score,
              isPassed: score >= ruleParams.passingScore - 1e-6,
            });
          }
        } else {
          gradeBlockReason = 'Sin notas registradas en el año vigente.';
        }
      }

      if (evaluatedSubjects.length === 0) {
        metricsByEnrollmentId.set(enr.id, {
          hasRequiredGrades: false,
          gradeBlockReason: gradeBlockReason ?? 'Sin notas registradas en el año vigente.',
          gradeDataSource: 'NONE',
          evaluatedSubjectsCount: 0,
          evaluatedAreasCount: 0,
          periodGradesCount: enrPeriodGrades.length,
          finalGradesCount: enrFinalGrades.length,
          averageScore: null,
          failedSubjectsCount: 0,
          failedSubjectNames: [],
          failedAreasCount: 0,
          failedAreaNames: [],
          calculationReason: gradeBlockReason ?? 'Sin notas registradas en el año vigente.',
          suggestedDecision: null,
        });
        continue;
      }

      const rawGeneralAvg =
        evaluatedSubjects.reduce((acc, s) => acc + s.score, 0) / evaluatedSubjects.length;
      const averageScore = roundScore(rawGeneralAvg, ruleParams.decimalPlaces, ruleParams.roundingMode);

      const failedSubjects = evaluatedSubjects.filter((s) => !s.isPassed);
      const failedSubjectsCount = failedSubjects.length;
      const failedSubjectNames = failedSubjects.map((s) => `${s.subjectName} (${s.score.toFixed(ruleParams.decimalPlaces)})`);

      // Agrupación ponderada por Área (Decreto 1290)
      const areaBuckets = new Map<
        string,
        { areaId: string; areaName: string; weightedSum: number; weightSum: number }
      >();
      for (const subj of evaluatedSubjects) {
        const wRaw = areaWeightByGradeSubject.get(`${enr.academicGroup.gradeLevelId}:${subj.subjectId}`);
        const w = wRaw && wRaw > 0 ? wRaw : 100;
        const b = areaBuckets.get(subj.areaId) ?? {
          areaId: subj.areaId,
          areaName: subj.areaName,
          weightedSum: 0,
          weightSum: 0,
        };
        b.weightedSum += subj.score * w;
        b.weightSum += w;
        areaBuckets.set(subj.areaId, b);
      }

      const areaResults = Array.from(areaBuckets.values()).map((b) => {
        const areaScore = roundScore(
          b.weightedSum / b.weightSum,
          ruleParams.decimalPlaces,
          ruleParams.roundingMode,
        );
        return {
          areaId: b.areaId,
          areaName: b.areaName,
          areaScore,
          isPassed: areaScore >= ruleParams.passingScore - 1e-6,
        };
      });
      const failedAreas = areaResults.filter((a) => !a.isPassed);
      const failedAreasCount = failedAreas.length;
      const failedAreaNames = failedAreas.map((a) => `${a.areaName} (${a.areaScore.toFixed(ruleParams.decimalPlaces)})`);

      const avgFormatted = averageScore.toFixed(ruleParams.decimalPlaces);
      const passingFormatted = ruleParams.passingScore.toFixed(ruleParams.decimalPlaces);
      const failsByAvg =
        ruleMeta.usesThreshold &&
        ruleParams.requireGeneralAverage &&
        averageScore < ruleParams.passingScore - 1e-6;

      let isFailed = false;
      let calculationReason = '';

      if (ruleParams.ruleType === 'PROMEDIO_SOLO' || ruleParams.ruleType === 'INFORME_FINAL_SOLO') {
        isFailed = failedSubjectsCount >= 1;
        calculationReason = isFailed
          ? `Reprueba: ${failedSubjectsCount} asignatura(s) perdida(s) (criterio estricto: pierde desde 1).`
          : `Aprueba: todas las ${evaluatedSubjects.length} asignaturas aprobadas (prom. ${avgFormatted}).`;
      } else if (
        ruleParams.ruleType === 'PROMEDIO_Y_ASIGNATURAS' ||
        ruleParams.ruleType === 'INFORME_FINAL_Y_ASIGNATURAS'
      ) {
        const failsByCount = failedSubjectsCount >= ruleParams.failSubjectsThreshold;
        isFailed = failsByCount || failsByAvg;
        if (failsByCount && failsByAvg) {
          calculationReason = `Reprueba: ${failedSubjectsCount} asignaturas perdidas (≥ ${ruleParams.failSubjectsThreshold}) y promedio ${avgFormatted} (< ${passingFormatted}).`;
        } else if (failsByCount) {
          calculationReason = `Reprueba: ${failedSubjectsCount} asignatura(s) perdida(s) (umbral ≥ ${ruleParams.failSubjectsThreshold}).`;
        } else if (failsByAvg) {
          calculationReason = `Reprueba: promedio general ${avgFormatted} inferior a ${passingFormatted}.`;
        } else {
          calculationReason = `Aprueba: ${failedSubjectsCount} de ${ruleParams.failSubjectsThreshold} asignaturas límite (prom. ${avgFormatted}).`;
        }
      } else {
        // PROMEDIO_Y_AREAS | INFORME_FINAL_Y_AREAS
        const failsByCount = failedAreasCount >= ruleParams.failAreasThreshold;
        isFailed = failsByCount || failsByAvg;
        if (failsByCount && failsByAvg) {
          calculationReason = `Reprueba: ${failedAreasCount} áreas perdidas (≥ ${ruleParams.failAreasThreshold}) y promedio ${avgFormatted} (< ${passingFormatted}).`;
        } else if (failsByCount) {
          calculationReason = `Reprueba: ${failedAreasCount} área(s) perdida(s) (umbral ≥ ${ruleParams.failAreasThreshold}).`;
        } else if (failsByAvg) {
          calculationReason = `Reprueba: promedio general ${avgFormatted} inferior a ${passingFormatted}.`;
        } else {
          calculationReason = `Aprueba: ${failedAreasCount} de ${ruleParams.failAreasThreshold} áreas límite (prom. ${avgFormatted}).`;
        }
      }

      const suggestedDecision: 'PROMOVIDO' | 'REPROBADO' | 'GRADUADO' = isFailed
        ? 'REPROBADO'
        : isTerminalGrade && graduadoActive
          ? 'GRADUADO'
          : 'PROMOVIDO';

      metricsByEnrollmentId.set(enr.id, {
        hasRequiredGrades: true,
        gradeBlockReason: null,
        gradeDataSource,
        evaluatedSubjectsCount: evaluatedSubjects.length,
        evaluatedAreasCount: areaResults.length,
        periodGradesCount: enrPeriodGrades.length,
        finalGradesCount: enrFinalGrades.length,
        averageScore,
        failedSubjectsCount,
        failedSubjectNames,
        failedAreasCount,
        failedAreaNames,
        calculationReason,
        suggestedDecision,
      });
    }

    return metricsByEnrollmentId;
  }

  /**
   * Espacio unificado de Promoción y Reprobación:
   * - Exige Año VIGENTE (origen) y Año INSCRIPCION (destino) con grupos activos.
   * - Aplica la regla institucional configurada en cfg_colegio.normative_rules_json.
   * - Bloquea estrictamente estudiantes sin notas requeridas.
   * - Pre-calcula grados y grupos destino en el año INSCRIPCION para promoción y repitencia.
   */
  async getPromotionWorkspace(
    filters: {
      campusId?: string;
      shiftId?: string;
      gradeLevelId?: string;
      academicGroupId?: string;
      filterMode?: string;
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
        'No tienes permisos para consultar esta sede educativa.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [sourceYear, targetYear, activeGrades, statusCatalogRows, activeScale, inactiveCatalogRows] =
      await Promise.all([
        prisma.academicYear.findFirst({
          where: { deletedAt: null, status: 'VIGENTE' },
          orderBy: { yearCode: 'desc' },
        }),
        prisma.academicYear.findFirst({
          where: { deletedAt: null, status: 'INSCRIPCION' },
          orderBy: { yearCode: 'desc' },
        }),
        prisma.gradeLevel.findMany({
          where: { deletedAt: null, isActive: true },
          select: {
            id: true,
            code: true,
            name: true,
            simatGradeCode: true,
            sortOrder: true,
            educationMode: true,
            educationLevel: true,
          },
        }),
        prisma.enrollmentStatusCatalog.findMany({
          where: { code: { in: ['PROMOVIDO', 'REPROBADO', 'GRADUADO'] } },
        }),
        prisma.gradingScaleConfig.findFirst({
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          select: {
            name: true,
            passingScore: true,
            decimalPlaces: true,
            roundingMode: true,
            maxFailedAreasToPromote: true,
          },
        }),
        prisma.groupCatalog.findMany({ where: { isActive: false }, select: { code: true } }),
      ]);

    const statusActiveMap = new Map<string, boolean>();
    for (const def of ENROLLMENT_STATUS_CATALOG) {
      if (['PROMOVIDO', 'REPROBADO', 'GRADUADO'].includes(def.code)) {
        statusActiveMap.set(def.code, def.isActive);
      }
    }
    for (const row of statusCatalogRows) {
      statusActiveMap.set(row.code, row.isActive);
    }
    const graduadoActive = statusActiveMap.get('GRADUADO') ?? false;

    const passingScore = activeScale ? toNum(activeScale.passingScore) : 3.0;
    const decimalPlaces = activeScale?.decimalPlaces ?? 2;
    const roundingMode = (activeScale?.roundingMode ?? 'HALF_UP') as RoundingModeValue;
    const ruleMeta = getPromotionRuleMeta(norm.promotionRuleType);
    const ruleSummaryText = formatPromotionRuleSummary({
      ruleType: norm.promotionRuleType,
      failSubjectsThreshold: norm.promotionFailSubjectsThreshold,
      failAreasThreshold: norm.promotionFailAreasThreshold,
      passingScore,
      requireGeneralAverage: norm.promotionRequireGeneralAverage,
    });

    const inactiveCatalogCodes = inactiveCatalogRows.map((c) => c.code);
    const targetGroupsRaw = targetYear
      ? await prisma.academicGroup.findMany({
          where: {
            academicYearId: targetYear.id,
            deletedAt: null,
            isActive: true,
            campus: {
              isActive: true,
              deletedAt: null,
              ...(allowedCampuses !== null ? { id: { in: allowedCampuses } } : {}),
            },
            shift: { isActive: true },
            gradeLevel: { isActive: true, deletedAt: null },
            ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
          },
          include: {
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true, simatCode: true } },
            gradeLevel: {
              select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
            },
          },
        })
      : [];

    const sortedTargetGroups = [...targetGroupsRaw].sort(compareSimatGroups);
    const targetGroupsByGrade: Record<
      string,
      Array<{
        id: string;
        code: string;
        name: string | null;
        label: string;
        campusId: string;
        campusName: string;
        shiftId: string;
        shiftName: string;
        gradeLevelId: string;
        gradeName: string;
        enrolledCount: number;
        maxCapacity: number;
      }>
    > = {};

    for (const tg of sortedTargetGroups) {
      const list = targetGroupsByGrade[tg.gradeLevelId] ?? [];
      list.push({
        id: tg.id,
        code: tg.code,
        name: tg.name,
        label: formatAcademicGroupLabel(tg),
        campusId: tg.campusId,
        campusName: tg.campus.name,
        shiftId: tg.shiftId,
        shiftName: tg.shift.name,
        gradeLevelId: tg.gradeLevelId,
        gradeName: tg.gradeLevel.name,
        enrolledCount: tg.enrolledCount,
        maxCapacity: tg.maxCapacity,
      });
      targetGroupsByGrade[tg.gradeLevelId] = list;
    }

    const missingReasons: string[] = [];
    if (!sourceYear) {
      missingReasons.push('No existe un año lectivo en estado VIGENTE para evaluar.');
    } else if (sourceYear.isClosed) {
      missingReasons.push(`El año vigente ${sourceYear.yearCode} figura cerrado y no admite cambios.`);
    }
    if (!targetYear) {
      missingReasons.push(
        'Debes aperturar o marcar un año lectivo en estado INSCRIPCIÓN (condición inicial obligatoria para recibir a los estudiantes promocionados/reprobados).',
      );
    } else if (targetYear.isClosed) {
      missingReasons.push(`El año en inscripción ${targetYear.yearCode} se encuentra cerrado.`);
    } else if (sourceYear && targetYear.id === sourceYear.id) {
      missingReasons.push('El año vigente y el año en inscripción deben ser diferentes.');
    } else if (sortedTargetGroups.length === 0) {
      missingReasons.push(
        `El año en inscripción ${targetYear.yearCode} aún no tiene grupos académicos activos configurados (clona o genera la oferta en Grupos y Cupos).`,
      );
    }

    const preconditions = {
      hasCurrentYear: Boolean(sourceYear && !sourceYear.isClosed),
      hasInscriptionYear: Boolean(targetYear && !targetYear.isClosed),
      hasTargetGroups: sortedTargetGroups.length > 0,
      readyToExecute: missingReasons.length === 0,
      missingReasons,
    };

    const ruleConfig = {
      promotionRuleType: norm.promotionRuleType,
      ruleLabel: ruleMeta.label,
      ruleShortLabel: ruleMeta.shortLabel,
      ruleDescription: ruleMeta.description,
      ruleSource: ruleMeta.source,
      ruleUnit: ruleMeta.unit,
      usesThreshold: ruleMeta.usesThreshold,
      ruleSummaryText,
      failSubjectsThreshold: norm.promotionFailSubjectsThreshold,
      failAreasThreshold: norm.promotionFailAreasThreshold,
      requireGeneralAverage: norm.promotionRequireGeneralAverage,
      passingScore,
      decimalPlaces,
      roundingMode,
      scaleName: activeScale?.name ?? 'Escala 5D',
    };

    if (!sourceYear) {
      return {
        preconditions,
        sourceYear: null,
        targetYear: targetYear
          ? { id: targetYear.id, yearCode: targetYear.yearCode, name: targetYear.name, status: targetYear.status }
          : null,
        ruleConfig,
        graduadoActive,
        sourceGroups: [],
        targetGroupsByGrade,
        summary: {
          totalStudents: 0,
          pendingCount: 0,
          readyToProcessCount: 0,
          suggestedPromotedCount: 0,
          suggestedFailedCount: 0,
          suggestedGraduatedCount: 0,
          blockedNoGradesCount: 0,
          alreadyProcessedCount: 0,
        },
        candidates: [],
      };
    }

    const q = filters.search?.trim();

    const [sourceGroupsRaw, enrollments, targetEnrollments] = await Promise.all([
      prisma.academicGroup.findMany({
        where: {
          academicYearId: sourceYear.id,
          deletedAt: null,
          ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
        },
        include: {
          campus: { select: { id: true, code: true, name: true } },
          shift: { select: { id: true, code: true, name: true, simatCode: true } },
          gradeLevel: {
            select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
          },
        },
      }),
      prisma.enrollment.findMany({
        where: {
          academicYearId: sourceYear.id,
          deletedAt: null,
          status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
          ...(filters.academicGroupId ? { academicGroupId: filters.academicGroupId } : {}),
          academicGroup: {
            ...(filters.campusId
              ? { campusId: filters.campusId }
              : allowedCampuses !== null
                ? { campusId: { in: allowedCampuses } }
                : {}),
            ...(filters.shiftId ? { shiftId: filters.shiftId } : {}),
            ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
          },
          ...(q
            ? {
                OR: [
                  { enrollmentCode: { contains: q } },
                  { student: { firstName: { contains: q } } },
                  { student: { lastName: { contains: q } } },
                  { student: { documentNumber: { contains: q } } },
                ],
              }
            : {}),
        },
        include: {
          student: true,
          academicGroup: {
            include: {
              campus: { select: { id: true, code: true, name: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
              gradeLevel: {
                select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
              },
            },
          },
        },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      }),
      targetYear
        ? prisma.enrollment.findMany({
            where: {
              academicYearId: targetYear.id,
              deletedAt: null,
              status: { not: 'CANCELADO' },
            },
            include: {
              academicGroup: {
                include: {
                  gradeLevel: { select: { id: true, code: true, name: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const nextGradeById = this.buildNextGradeByEducationMode(activeGrades);
    const gradeById = new Map(activeGrades.map((g) => [g.id, g]));
    const targetEnrollmentByStudentId = new Map(targetEnrollments.map((te) => [te.studentId, te]));

    const metricsMap = await this.evaluatePromotionMetricsForEnrollments(
      sourceYear.id,
      enrollments,
      {
        ruleType: norm.promotionRuleType,
        failSubjectsThreshold: norm.promotionFailSubjectsThreshold,
        failAreasThreshold: norm.promotionFailAreasThreshold,
        requireGeneralAverage: norm.promotionRequireGeneralAverage,
        passingScore,
        decimalPlaces,
        roundingMode,
      },
      graduadoActive,
      nextGradeById,
    );

    const pickSuggestedGroupId = (
      gradeId: string | null,
      srcGroup: { campusId: string; shiftId: string; code: string },
    ): string | null => {
      if (!gradeId) return null;
      const options = targetGroupsByGrade[gradeId] ?? [];
      if (options.length === 0) return null;
      const match =
        options.find(
          (g) =>
            g.campusId === srcGroup.campusId &&
            g.shiftId === srcGroup.shiftId &&
            g.code.trim().toUpperCase() === srcGroup.code.trim().toUpperCase(),
        ) ??
        options.find((g) => g.campusId === srcGroup.campusId && g.shiftId === srcGroup.shiftId) ??
        options.find((g) => g.campusId === srcGroup.campusId) ??
        options[0];
      return match?.id ?? null;
    };

    const allCandidates = enrollments.map((enr) => {
      const m = metricsMap.get(enr.id)!;
      const promotionTargetGrade = nextGradeById.get(enr.academicGroup.gradeLevelId) ?? null;
      const repeatTargetGrade = gradeById.get(enr.academicGroup.gradeLevelId) ?? null;
      const isTerminalGrade = !promotionTargetGrade;
      const existingTarget = targetEnrollmentByStudentId.get(enr.studentId) ?? null;
      const isAlreadyProcessed = ['PROMOVIDO', 'REPROBADO', 'GRADUADO'].includes(enr.status);

      const suggestedPromotionGroupId = pickSuggestedGroupId(
        promotionTargetGrade?.id ?? null,
        enr.academicGroup,
      );
      const suggestedRepeatGroupId = pickSuggestedGroupId(
        repeatTargetGrade?.id ?? null,
        enr.academicGroup,
      );

      let processBlockReason: string | null = null;
      if (!preconditions.readyToExecute) {
        processBlockReason = preconditions.missingReasons[0] ?? 'Faltan precondiciones del año lectivo.';
      } else if (!m.hasRequiredGrades) {
        processBlockReason = m.gradeBlockReason ?? 'Sin notas registradas.';
      }

      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        currentStatus: enr.status,
        isAlreadyProcessed,
        student: {
          id: enr.student.id,
          studentCode: enr.student.studentCode,
          documentType: enr.student.documentType,
          documentNumber: enr.student.documentNumber,
          fullName: [
            enr.student.firstName,
            enr.student.middleName,
            enr.student.lastName,
            enr.student.secondLastName,
          ]
            .filter(Boolean)
            .join(' '),
        },
        sourceGroup: {
          id: enr.academicGroup.id,
          code: enr.academicGroup.code,
          name: enr.academicGroup.name,
          label: formatAcademicGroupLabel(enr.academicGroup),
          campusId: enr.academicGroup.campusId,
          campusName: enr.academicGroup.campus.name,
          shiftId: enr.academicGroup.shiftId,
          shiftName: enr.academicGroup.shift.name,
          gradeLevelId: enr.academicGroup.gradeLevelId,
          gradeName: enr.academicGroup.gradeLevel.name,
        },
        isTerminalGrade,
        promotionTargetGrade: promotionTargetGrade
          ? { id: promotionTargetGrade.id, code: promotionTargetGrade.code, name: promotionTargetGrade.name }
          : null,
        repeatTargetGrade: repeatTargetGrade
          ? { id: repeatTargetGrade.id, code: repeatTargetGrade.code, name: repeatTargetGrade.name }
          : null,
        suggestedPromotionGroupId,
        suggestedRepeatGroupId,
        targetEnrollment: existingTarget
          ? {
              id: existingTarget.id,
              enrollmentCode: existingTarget.enrollmentCode,
              status: existingTarget.status,
              academicGroupId: existingTarget.academicGroupId,
              academicGroupLabel: formatAcademicGroupLabel(existingTarget.academicGroup),
              gradeLevelId: existingTarget.academicGroup.gradeLevelId,
              gradeName: existingTarget.academicGroup.gradeLevel.name,
            }
          : null,
        ...m,
        canProcess: processBlockReason === null,
        processBlockReason,
      };
    });

    const summary = {
      totalStudents: allCandidates.length,
      pendingCount: allCandidates.filter((c) => !c.isAlreadyProcessed).length,
      readyToProcessCount: allCandidates.filter((c) => !c.isAlreadyProcessed && c.canProcess).length,
      suggestedPromotedCount: allCandidates.filter(
        (c) => !c.isAlreadyProcessed && c.hasRequiredGrades && c.suggestedDecision === 'PROMOVIDO',
      ).length,
      suggestedFailedCount: allCandidates.filter(
        (c) => !c.isAlreadyProcessed && c.hasRequiredGrades && c.suggestedDecision === 'REPROBADO',
      ).length,
      suggestedGraduatedCount: allCandidates.filter(
        (c) => !c.isAlreadyProcessed && c.hasRequiredGrades && c.suggestedDecision === 'GRADUADO',
      ).length,
      blockedNoGradesCount: allCandidates.filter((c) => !c.hasRequiredGrades).length,
      alreadyProcessedCount: allCandidates.filter((c) => c.isAlreadyProcessed).length,
    };

    const mode = (filters.filterMode ?? 'PENDING').trim().toUpperCase();
    const candidates = allCandidates.filter((c) => {
      if (mode === 'ALL') return true;
      if (mode === 'PENDING') return !c.isAlreadyProcessed;
      if (mode === 'READY') return !c.isAlreadyProcessed && c.canProcess;
      if (mode === 'PROMOVIDO') return !c.isAlreadyProcessed && c.suggestedDecision === 'PROMOVIDO';
      if (mode === 'REPROBADO') return !c.isAlreadyProcessed && c.suggestedDecision === 'REPROBADO';
      if (mode === 'NO_GRADES') return !c.hasRequiredGrades;
      if (mode === 'PROCESSED') return c.isAlreadyProcessed;
      return true;
    });

    const sortedSourceGroups = [...sourceGroupsRaw].sort(compareSimatGroups).map((g) => ({
      id: g.id,
      code: g.code,
      name: g.name,
      label: formatAcademicGroupLabel(g),
      campusId: g.campusId,
      campusName: g.campus.name,
      campusCode: g.campus.code,
      shiftId: g.shiftId,
      shiftName: g.shift.name,
      shiftSimatCode: g.shift.simatCode,
      gradeLevelId: g.gradeLevelId,
      gradeName: g.gradeLevel.name,
      gradeSimatCode: g.gradeLevel.simatGradeCode,
      gradeSortOrder: g.gradeLevel.sortOrder,
    }));

    return {
      preconditions,
      sourceYear: {
        id: sourceYear.id,
        yearCode: sourceYear.yearCode,
        name: sourceYear.name,
        status: sourceYear.status,
      },
      targetYear: targetYear
        ? {
            id: targetYear.id,
            yearCode: targetYear.yearCode,
            name: targetYear.name,
            status: targetYear.status,
          }
        : null,
      ruleConfig,
      graduadoActive,
      sourceGroups: sortedSourceGroups,
      targetGroupsByGrade,
      summary,
      candidates,
    };
  }

  /**
   * Ejecuta en lote la Promoción y Reprobación unificada:
   * 1) Valida precondición Año VIGENTE -> Año INSCRIPCION y bloqueo estricto sin notas.
   * 2) Actualiza el estado en el año VIGENTE (PROMOVIDO / REPROBADO / GRADUADO) liberando cupo con FOR UPDATE.
   * 3) Crea, reactiva o actualiza el registro en el año INSCRIPCION siempre como INSCRITO (Antiguo).
   */
  async executePromotionBatch(
    dto: PromotionExecuteBatchInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    if (dto.sourceAcademicYearId === dto.targetAcademicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El año lectivo vigente y el año en inscripción deben ser diferentes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const [sourceYear, targetYear, activeGrades, statusCatalogRows, activeScale, inactiveCatalogRows] =
      await Promise.all([
        prisma.academicYear.findFirst({ where: { id: dto.sourceAcademicYearId, deletedAt: null } }),
        prisma.academicYear.findFirst({ where: { id: dto.targetAcademicYearId, deletedAt: null } }),
        prisma.gradeLevel.findMany({
          where: { deletedAt: null, isActive: true },
          select: {
            id: true,
            code: true,
            name: true,
            simatGradeCode: true,
            sortOrder: true,
            educationMode: true,
            educationLevel: true,
          },
        }),
        prisma.enrollmentStatusCatalog.findMany({
          where: { code: { in: ['PROMOVIDO', 'REPROBADO', 'GRADUADO'] } },
        }),
        prisma.gradingScaleConfig.findFirst({
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          select: { passingScore: true, decimalPlaces: true, roundingMode: true },
        }),
        prisma.groupCatalog.findMany({ where: { isActive: false }, select: { code: true } }),
      ]);

    if (!sourceYear || sourceYear.status !== 'VIGENTE' || sourceYear.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La promoción solo puede ejecutarse sobre un año lectivo activo en estado VIGENTE.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!targetYear || targetYear.status !== 'INSCRIPCION' || targetYear.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Condición inicial incumplida: debes tener un año lectivo destino en estado INSCRIPCIÓN.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const catalogMap = new Map(statusCatalogRows.map((r) => [r.code, r.isActive]));
    const graduadoActive = catalogMap.has('GRADUADO')
      ? catalogMap.get('GRADUADO')!
      : (ENROLLMENT_STATUS_CATALOG.find((s) => s.code === 'GRADUADO')?.isActive ?? false);

    const requestedDecisions = Array.from(new Set(dto.items.map((i) => i.decision)));
    for (const dec of requestedDecisions) {
      const fallback = ENROLLMENT_STATUS_CATALOG.find((s) => s.code === dec);
      const isActive = catalogMap.has(dec) ? catalogMap.get(dec)! : (fallback?.isActive ?? true);
      if (!isActive) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El estado "${dec}" se encuentra inactivo en el catálogo de estados de matrícula.`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const ids = Array.from(new Set(dto.items.map((i) => i.enrollmentId)));
    const sourceRecords = await prisma.enrollment.findMany({
      where: { id: { in: ids }, academicYearId: sourceYear.id, deletedAt: null },
      include: {
        student: { select: { id: true, firstName: true, middleName: true, lastName: true, secondLastName: true } },
        academicGroup: { select: { id: true, campusId: true, gradeLevelId: true } },
      },
    });

    const nextGradeById = this.buildNextGradeByEducationMode(activeGrades);
    const gradeById = new Map(activeGrades.map((g) => [g.id, g]));
    const inactiveCatalogSet = new Set(inactiveCatalogRows.map((c) => c.code));

    // Re-evaluación autoritativa en servidor: bloqueo estricto de estudiantes sin notas
    const metricsMap = await this.evaluatePromotionMetricsForEnrollments(
      sourceYear.id,
      sourceRecords,
      {
        ruleType: norm.promotionRuleType,
        failSubjectsThreshold: norm.promotionFailSubjectsThreshold,
        failAreasThreshold: norm.promotionFailAreasThreshold,
        requireGeneralAverage: norm.promotionRequireGeneralAverage,
        passingScore: activeScale ? toNum(activeScale.passingScore) : 3.0,
        decimalPlaces: activeScale?.decimalPlaces ?? 2,
        roundingMode: (activeScale?.roundingMode ?? 'HALF_UP') as RoundingModeValue,
      },
      graduadoActive,
      nextGradeById,
    );

    const result = await prisma.$transaction(async (tx) => {
      const recMap = new Map(sourceRecords.map((r) => [r.id, r]));

      const targetGroupIds = Array.from(
        new Set(
          dto.items
            .map((i) => i.targetAcademicGroupId)
            .filter((gid): gid is string => Boolean(gid)),
        ),
      );
      const targetGroups = targetGroupIds.length
        ? await tx.academicGroup.findMany({
            where: {
              id: { in: targetGroupIds },
              academicYearId: targetYear.id,
              deletedAt: null,
              isActive: true,
              campus: { isActive: true, deletedAt: null },
              shift: { isActive: true },
              gradeLevel: { isActive: true, deletedAt: null },
            },
            include: { gradeLevel: { select: { id: true, name: true } } },
          })
        : [];
      const targetGroupMap = new Map(
        targetGroups
          .filter((g) => !inactiveCatalogSet.has(g.code))
          .map((g) => [g.id, g]),
      );

      // Bloquear grupos origen en orden determinístico para actualizar cupos de MATRICULADO
      const sourceGroupIds = Array.from(new Set(sourceRecords.map((r) => r.academicGroupId))).sort();
      for (const gid of sourceGroupIds) {
        await tx.$queryRaw<LockedGroupRow[]>`
          SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
          FROM aca_grupos WHERE id = ${gid} FOR UPDATE
        `;
      }

      const seatDeltas = new Map<string, number>();
      const countsByDecision: Record<'PROMOVIDO' | 'REPROBADO' | 'GRADUADO', number> = {
        PROMOVIDO: 0,
        REPROBADO: 0,
        GRADUADO: 0,
      };
      let processedCount = 0;
      let targetInscriptionsCreated = 0;
      let targetInscriptionsUpdated = 0;
      let graduatedOrSkippedTargetCount = 0;
      const skipped: Array<{ enrollmentId: string; studentName: string; reason: string }> = [];
      const notes: Array<{ enrollmentId: string; studentName: string; note: string }> = [];

      for (const item of dto.items) {
        const rec = recMap.get(item.enrollmentId);
        if (!rec) {
          skipped.push({
            enrollmentId: item.enrollmentId,
            studentName: 'Registro no encontrado',
            reason: 'Matrícula no encontrada en el año vigente.',
          });
          continue;
        }

        const studentName = [
          rec.student.firstName,
          rec.student.middleName,
          rec.student.lastName,
          rec.student.secondLastName,
        ]
          .filter(Boolean)
          .join(' ');

        if (allowedCampuses !== null && !allowedCampuses.includes(rec.academicGroup.campusId)) {
          skipped.push({
            enrollmentId: rec.id,
            studentName,
            reason: 'Sin permisos ABAC sobre la sede de origen.',
          });
          continue;
        }

        if (!['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'].includes(rec.status)) {
          skipped.push({
            enrollmentId: rec.id,
            studentName,
            reason: `Estado actual ${rec.status} no es procesable en Promoción y Reprobación.`,
          });
          continue;
        }

        const metrics = metricsMap.get(rec.id);
        if (!metrics || !metrics.hasRequiredGrades) {
          skipped.push({
            enrollmentId: rec.id,
            studentName,
            reason:
              metrics?.gradeBlockReason ??
              'Bloqueado: el estudiante no tiene notas registradas para el criterio institucional.',
          });
          continue;
        }

        const promotionGrade = nextGradeById.get(rec.academicGroup.gradeLevelId) ?? null;
        const repeatGrade = gradeById.get(rec.academicGroup.gradeLevelId) ?? null;
        const isTerminalGrade = !promotionGrade;
        const isRepeat = item.decision === 'REPROBADO';
        const shouldCreateTargetInscription =
          !item.skipNextYearInscription && !(isTerminalGrade && !isRepeat);

        let validatedTargetGroup: (typeof targetGroups)[number] | null = null;
        if (shouldCreateTargetInscription) {
          const expectedGrade = isRepeat ? repeatGrade : promotionGrade;
          if (!expectedGrade) {
            skipped.push({
              enrollmentId: rec.id,
              studentName,
              reason: isRepeat
                ? 'El grado actual se encuentra inactivo en el catálogo de grados.'
                : 'No existe grado siguiente configurado en el ciclo educativo.',
            });
            continue;
          }
          if (!item.targetAcademicGroupId) {
            skipped.push({
              enrollmentId: rec.id,
              studentName,
              reason: `Debes seleccionar un grupo destino en ${targetYear.yearCode} para ${expectedGrade.name}.`,
            });
            continue;
          }
          const tg = targetGroupMap.get(item.targetAcademicGroupId);
          if (!tg) {
            skipped.push({
              enrollmentId: rec.id,
              studentName,
              reason: `El grupo destino seleccionado no existe o está inactivo en ${targetYear.yearCode}.`,
            });
            continue;
          }
          if (allowedCampuses !== null && !allowedCampuses.includes(tg.campusId)) {
            skipped.push({
              enrollmentId: rec.id,
              studentName,
              reason: 'Sin permisos ABAC sobre la sede del grupo destino.',
            });
            continue;
          }
          if (tg.gradeLevelId !== expectedGrade.id) {
            skipped.push({
              enrollmentId: rec.id,
              studentName,
              reason: `El grupo destino pertenece a ${tg.gradeLevel.name}, pero según la decisión (${item.decision}) corresponde a ${expectedGrade.name}.`,
            });
            continue;
          }
          validatedTargetGroup = tg;
        }

        // Paso A: Actualizar estado en el año VIGENTE
        if (rec.status !== item.decision) {
          const wasOccupying = SEAT_OCCUPYING_STATUSES.has(rec.status);
          const willOccupy = SEAT_OCCUPYING_STATUSES.has(item.decision);
          await tx.enrollment.update({
            where: { id: rec.id },
            data: { status: item.decision },
          });
          if (wasOccupying && !willOccupy) {
            seatDeltas.set(rec.academicGroupId, (seatDeltas.get(rec.academicGroupId) ?? 0) - 1);
          }
        }
        processedCount += 1;
        countsByDecision[item.decision] += 1;

        // Paso B: Crear / reactivar / actualizar INSCRITO (Antiguo) en el año INSCRIPCION
        if (!shouldCreateTargetInscription || !validatedTargetGroup) {
          graduatedOrSkippedTargetCount += 1;
          continue;
        }

        const existingTarget = await tx.enrollment.findUnique({
          where: {
            studentId_academicYearId: {
              studentId: rec.studentId,
              academicYearId: targetYear.id,
            },
          },
          select: { id: true, status: true, deletedAt: true },
        });

        const nextOrigin: EnrollmentOriginType = isRepeat ? 'REPEAT' : 'PROMOTION';

        if (existingTarget && !existingTarget.deletedAt && existingTarget.status !== 'CANCELADO') {
          if (existingTarget.status === 'INSCRITO') {
            await tx.enrollment.update({
              where: { id: existingTarget.id },
              data: {
                academicGroupId: validatedTargetGroup.id,
                originType: nextOrigin,
                previousEnrollmentId: rec.id,
                isRepeating: isRepeat,
              },
            });
            targetInscriptionsUpdated += 1;
          } else {
            notes.push({
              enrollmentId: rec.id,
              studentName,
              note: `Ya se encontraba en estado ${existingTarget.status} en ${targetYear.yearCode}; se conservó su matrícula destino.`,
            });
          }
        } else {
          const enrollmentCode = `${norm.inscriptionCodePrefix}-${targetYear.yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;
          if (existingTarget) {
            await tx.enrollment.update({
              where: { id: existingTarget.id },
              data: {
                enrollmentCode,
                academicGroupId: validatedTargetGroup.id,
                status: 'INSCRITO',
                originType: nextOrigin,
                previousEnrollmentId: rec.id,
                isRepeating: isRepeat,
                receivesPae: rec.receivesPae,
                usesSchoolTransport: rec.usesSchoolTransport,
                withdrawnAt: null,
                withdrawalCauseId: null,
                withdrawalNotes: null,
                enrolledAt: new Date(),
                deletedAt: null,
              },
            });
          } else {
            await tx.enrollment.create({
              data: {
                enrollmentCode,
                studentId: rec.studentId,
                academicYearId: targetYear.id,
                academicGroupId: validatedTargetGroup.id,
                status: 'INSCRITO',
                originType: nextOrigin,
                previousEnrollmentId: rec.id,
                isRepeating: isRepeat,
                receivesPae: rec.receivesPae,
                usesSchoolTransport: rec.usesSchoolTransport,
              },
            });
          }
          targetInscriptionsCreated += 1;
        }
      }

      for (const [gid, delta] of seatDeltas.entries()) {
        if (delta === 0) continue;
        await tx.$executeRaw`
          UPDATE aca_grupos
          SET enrolled_count = GREATEST(0, enrolled_count + ${delta}), updated_at = NOW(3)
          WHERE id = ${gid}
        `;
      }

      return {
        processedCount,
        countsByDecision,
        targetInscriptionsCreated,
        targetInscriptionsUpdated,
        graduatedOrSkippedTargetCount,
        skippedCount: skipped.length,
        skipped,
        notes,
      };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PROMOTION_BATCH_EXECUTED',
      entityType: 'ACADEMIC_YEAR',
      entityId: sourceYear.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        sourceYearCode: sourceYear.yearCode,
        targetYearCode: targetYear.yearCode,
        promotionRuleType: norm.promotionRuleType,
        processedCount: result.processedCount,
        countsByDecision: result.countsByDecision,
        targetInscriptionsCreated: result.targetInscriptionsCreated,
        targetInscriptionsUpdated: result.targetInscriptionsUpdated,
        skippedCount: result.skippedCount,
      },
    });

    if (result.processedCount > 0) {
      await this.notificationsService
        .notifyRoles(['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'SECRETARY'], {
          category: 'ACADEMIC',
          severity: 'INFO',
          title: `Promoción ${sourceYear.yearCode} → ${targetYear.yearCode} aplicada (${result.processedCount})`,
          message: `${result.countsByDecision.PROMOVIDO} promovido(s), ${result.countsByDecision.REPROBADO} reprobado(s), ${result.countsByDecision.GRADUADO} graduado(s). ${result.targetInscriptionsCreated + result.targetInscriptionsUpdated} inscrito(s) (Antiguos) listos en ${targetYear.yearCode}.`,
          targetUrl: '/admin?section=ENROLLMENT_PROMOTION',
          entityType: 'ACADEMIC_YEAR',
          entityId: sourceYear.id,
        })
        .catch(() => {});
    }

    return result;
  }

  /**
   * Lista candidatos de continuidad del año lectivo origen (PROMOVIDO → grado siguiente SIMAT,
   * REPROBADO → mismo grado, y opcionalmente MATRICULADO en modo pre-promoción/reserva de cupo)
   * excluyendo GRADUADO y estudiantes ya registrados en el año destino.
   */
  async getContinuityCandidates(
    filters: {
      sourceAcademicYearId: string;
      targetAcademicYearId: string;
      campusId?: string;
      shiftId?: string;
      gradeLevelId?: string;
      academicGroupId?: string;
      sourceStatus?: string;
      includeEnrolled?: boolean;
      search?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    if (!filters.sourceAcademicYearId || !filters.targetAcademicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe seleccionar el año lectivo origen y el año lectivo destino.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (filters.sourceAcademicYearId === filters.targetAcademicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El año lectivo destino debe ser diferente al año lectivo origen.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);
    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar esta sede educativa.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [sourceYear, targetYear, activeGrades, inactiveCatalogRows, existingTargetEnrollments] =
      await Promise.all([
        prisma.academicYear.findFirst({ where: { id: filters.sourceAcademicYearId, deletedAt: null } }),
        prisma.academicYear.findFirst({ where: { id: filters.targetAcademicYearId, deletedAt: null } }),
        prisma.gradeLevel.findMany({
          where: { deletedAt: null, isActive: true },
          select: {
            id: true,
            code: true,
            name: true,
            simatGradeCode: true,
            sortOrder: true,
            educationMode: true,
            educationLevel: true,
          },
        }),
        prisma.groupCatalog.findMany({ where: { isActive: false }, select: { code: true } }),
        prisma.enrollment.findMany({
          where: {
            academicYearId: filters.targetAcademicYearId,
            deletedAt: null,
            status: { not: 'CANCELADO' },
          },
          select: { studentId: true },
        }),
      ]);

    if (!sourceYear) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo origen no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (!targetYear) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo destino no encontrado.', HttpStatus.NOT_FOUND);
    }

    const inactiveCatalogCodes = inactiveCatalogRows.map((c) => c.code);
    const alreadyInTargetSet = new Set(existingTargetEnrollments.map((e) => e.studentId));
    const nextGradeById = this.buildNextGradeByEducationMode(activeGrades);
    const gradeById = new Map(activeGrades.map((g) => [g.id, g]));

    const includeEnrolled = Boolean(filters.includeEnrolled && !sourceYear.isClosed);
    const statusFilter: EnrollmentStatusCode[] =
      filters.sourceStatus === 'PROMOVIDO'
        ? ['PROMOVIDO']
        : filters.sourceStatus === 'REPROBADO'
          ? ['REPROBADO']
          : filters.sourceStatus === 'MATRICULADO' && includeEnrolled
            ? ['MATRICULADO']
            : includeEnrolled
              ? ['PROMOVIDO', 'REPROBADO', 'MATRICULADO']
              : ['PROMOVIDO', 'REPROBADO'];

    const q = filters.search?.trim();

    const [sourceEnrollments, targetGroupsRaw] = await Promise.all([
      prisma.enrollment.findMany({
        where: {
          academicYearId: filters.sourceAcademicYearId,
          deletedAt: null,
          status: { in: statusFilter },
          ...(filters.academicGroupId ? { academicGroupId: filters.academicGroupId } : {}),
          academicGroup: {
            ...(filters.campusId
              ? { campusId: filters.campusId }
              : allowedCampuses !== null
                ? { campusId: { in: allowedCampuses } }
                : {}),
            ...(filters.shiftId ? { shiftId: filters.shiftId } : {}),
            ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
          },
          ...(q
            ? {
                OR: [
                  { enrollmentCode: { contains: q } },
                  { student: { firstName: { contains: q } } },
                  { student: { lastName: { contains: q } } },
                  { student: { documentNumber: { contains: q } } },
                ],
              }
            : {}),
        },
        include: {
          student: {
            include: {
              guardians: {
                include: {
                  guardian: { select: { id: true, firstName: true, lastName: true, phone: true } },
                },
                orderBy: { isPrimaryGuardian: 'desc' },
              },
            },
          },
          academicGroup: {
            include: {
              campus: { select: { id: true, code: true, name: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
              gradeLevel: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  simatGradeCode: true,
                  sortOrder: true,
                  educationMode: true,
                },
              },
            },
          },
        },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      }),
      prisma.academicGroup.findMany({
        where: {
          academicYearId: filters.targetAcademicYearId,
          deletedAt: null,
          isActive: true,
          campus: {
            isActive: true,
            deletedAt: null,
            ...(allowedCampuses !== null ? { id: { in: allowedCampuses } } : {}),
          },
          shift: { isActive: true },
          gradeLevel: { isActive: true, deletedAt: null },
          ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
        },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true } },
          campus: { select: { id: true, code: true, name: true } },
          shift: { select: { id: true, code: true, name: true, simatCode: true } },
          gradeLevel: {
            select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
          },
        },
      }),
    ]);

    const sortedTargetGroups = [...targetGroupsRaw].sort(compareSimatGroups);
    const targetGroupsByGrade: Record<
      string,
      Array<{
        id: string;
        code: string;
        name: string | null;
        label: string;
        campusId: string;
        campusName: string;
        shiftId: string;
        shiftName: string;
        gradeLevelId: string;
        gradeName: string;
        enrolledCount: number;
        maxCapacity: number;
      }>
    > = {};

    for (const tg of sortedTargetGroups) {
      const list = targetGroupsByGrade[tg.gradeLevelId] ?? [];
      list.push({
        id: tg.id,
        code: tg.code,
        name: tg.name,
        label: formatAcademicGroupLabel(tg),
        campusId: tg.campusId,
        campusName: tg.campus.name,
        shiftId: tg.shiftId,
        shiftName: tg.shift.name,
        gradeLevelId: tg.gradeLevelId,
        gradeName: tg.gradeLevel.name,
        enrolledCount: tg.enrolledCount,
        maxCapacity: tg.maxCapacity,
      });
      targetGroupsByGrade[tg.gradeLevelId] = list;
    }

    const candidates = sourceEnrollments
      .filter((enr) => !alreadyInTargetSet.has(enr.studentId))
      .map((enr) => {
        const isPrePromotion = enr.status === 'MATRICULADO';
        const isPromotion = enr.status === 'PROMOVIDO' || isPrePromotion;
        const originType: EnrollmentOriginType = isPromotion ? 'PROMOTION' : 'REPEAT';
        const sourceGradeId = enr.academicGroup.gradeLevelId;
        const expectedTargetGrade = isPromotion
          ? nextGradeById.get(sourceGradeId) ?? null
          : gradeById.get(sourceGradeId) ?? null;

        const gradeOptions = expectedTargetGrade
          ? targetGroupsByGrade[expectedTargetGrade.id] ?? []
          : [];

        const suggestedGroup =
          gradeOptions.find(
            (g) =>
              g.campusId === enr.academicGroup.campusId &&
              g.shiftId === enr.academicGroup.shiftId &&
              g.code.trim().toUpperCase() === enr.academicGroup.code.trim().toUpperCase(),
          ) ??
          gradeOptions.find(
            (g) =>
              g.campusId === enr.academicGroup.campusId &&
              g.shiftId === enr.academicGroup.shiftId,
          ) ??
          gradeOptions.find((g) => g.campusId === enr.academicGroup.campusId) ??
          gradeOptions[0] ??
          null;

        const isTerminalGrade = isPromotion && !expectedTargetGrade;
        let blockReason: string | null = null;
        if (targetYear.isClosed) {
          blockReason = `El año lectivo destino ${targetYear.yearCode} está cerrado.`;
        } else if (isTerminalGrade) {
          blockReason = 'Último grado del ciclo (egreso / graduación).';
        } else if (!expectedTargetGrade) {
          blockReason = 'El grado origen está inactivo en el catálogo de grados.';
        } else if (!suggestedGroup) {
          blockReason = `Sin grupos activos ofertados para ${expectedTargetGrade.name} en ${targetYear.yearCode}.`;
        }

        const primaryLink = enr.student.guardians.find((g) => g.isPrimaryGuardian);

        return {
          sourceEnrollmentId: enr.id,
          sourceEnrollmentCode: enr.enrollmentCode,
          sourceStatus: enr.status,
          isPrePromotion,
          originType,
          studentCondition: 'ANTIGUO' as const,
          isRepeating: !isPromotion,
          student: {
            id: enr.student.id,
            studentCode: enr.student.studentCode,
            documentType: enr.student.documentType,
            documentNumber: enr.student.documentNumber,
            fullName: [
              enr.student.firstName,
              enr.student.middleName,
              enr.student.lastName,
              enr.student.secondLastName,
            ]
              .filter(Boolean)
              .join(' '),
            hasPrimaryGuardian: Boolean(primaryLink),
            primaryGuardianName: primaryLink
              ? `${primaryLink.guardian.firstName} ${primaryLink.guardian.lastName}`.trim()
              : null,
          },
          sourceGroup: {
            id: enr.academicGroup.id,
            code: enr.academicGroup.code,
            name: enr.academicGroup.name,
            label: formatAcademicGroupLabel(enr.academicGroup),
            campusId: enr.academicGroup.campusId,
            campusName: enr.academicGroup.campus.name,
            shiftId: enr.academicGroup.shiftId,
            shiftName: enr.academicGroup.shift.name,
            gradeLevelId: enr.academicGroup.gradeLevelId,
            gradeName: enr.academicGroup.gradeLevel.name,
          },
          targetGrade: expectedTargetGrade
            ? {
                id: expectedTargetGrade.id,
                code: expectedTargetGrade.code,
                name: expectedTargetGrade.name,
              }
            : null,
          suggestedTargetGroupId: suggestedGroup?.id ?? null,
          isTerminalGrade,
          canRegister: blockReason === null,
          blockReason,
        };
      });

    return {
      sourceYear: {
        id: sourceYear.id,
        yearCode: sourceYear.yearCode,
        name: sourceYear.name,
      },
      targetYear: {
        id: targetYear.id,
        yearCode: targetYear.yearCode,
        name: targetYear.name,
        isClosed: targetYear.isClosed,
      },
      candidates,
      targetGroupsByGrade,
      summary: {
        totalCandidates: candidates.length,
        promotedCount: candidates.filter((c) => c.sourceStatus === 'PROMOVIDO').length,
        repeatedCount: candidates.filter((c) => c.sourceStatus === 'REPROBADO').length,
        enrolledPrePromoCount: candidates.filter((c) => c.sourceStatus === 'MATRICULADO').length,
        readyCount: candidates.filter((c) => c.canRegister).length,
        terminalCount: candidates.filter((c) => c.isTerminalGrade).length,
        missingOfferCount: candidates.filter((c) => !c.isTerminalGrade && !c.canRegister).length,
      },
    };
  }

  /**
   * Registra en lote estudiantes promovidos o repitentes del año anterior en estado `INSCRITO`
   * (Antiguos) para el año lectivo destino, sin descontar cupo definitivo hasta su formalización.
   */
  async createContinuityInscriptionsBatch(
    dto: EnrollmentContinuityBatchInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const norm = await this.getNormativeFlags();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const [sourceYear, targetYear, activeGrades] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.sourceAcademicYearId, deletedAt: null } }),
      prisma.academicYear.findFirst({ where: { id: dto.targetAcademicYearId, deletedAt: null } }),
      prisma.gradeLevel.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          simatGradeCode: true,
          sortOrder: true,
          educationMode: true,
          educationLevel: true,
        },
      }),
    ]);

    if (!sourceYear) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo origen no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (!targetYear) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo destino no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (targetYear.status === 'FINALIZADO' || targetYear.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año lectivo destino ${targetYear.name} está finalizado y no admite inscripciones.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const activeInscriptionYear = await prisma.academicYear.findFirst({
      where: { deletedAt: null, status: 'INSCRIPCION', isClosed: false },
      select: { id: true, yearCode: true, name: true },
    });
    if (activeInscriptionYear && activeInscriptionYear.id !== targetYear.id) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `Las inscripciones por continuidad deben registrarse en el año habilitado EN INSCRIPCIÓN (${activeInscriptionYear.yearCode} — ${activeInscriptionYear.name}).`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const nextGradeById = this.buildNextGradeByEducationMode(activeGrades);
    const gradeById = new Map(activeGrades.map((g) => [g.id, g]));

    const result = await prisma.$transaction(async (tx) => {
      const sourceIds = Array.from(new Set(dto.items.map((i) => i.sourceEnrollmentId)));
      const targetGroupIds = Array.from(new Set(dto.items.map((i) => i.targetAcademicGroupId)));

      const [sourceEnrollments, targetGroups] = await Promise.all([
        tx.enrollment.findMany({
          where: {
            id: { in: sourceIds },
            academicYearId: dto.sourceAcademicYearId,
            deletedAt: null,
          },
          include: {
            student: true,
            academicGroup: { include: { gradeLevel: true } },
          },
        }),
        tx.academicGroup.findMany({
          where: {
            id: { in: targetGroupIds },
            academicYearId: dto.targetAcademicYearId,
            deletedAt: null,
            isActive: true,
          },
          include: { gradeLevel: true },
        }),
      ]);

      const sourceMap = new Map(sourceEnrollments.map((s) => [s.id, s]));
      const targetGroupMap = new Map(targetGroups.map((g) => [g.id, g]));
      const hierarchyErrorCache = new Map<string, string | null>();

      const createdIds: string[] = [];
      const skipped: Array<{
        sourceEnrollmentId: string;
        studentName: string;
        reason: string;
      }> = [];
      const processedStudentIds = new Set<string>();

      for (const item of dto.items) {
        const src = sourceMap.get(item.sourceEnrollmentId);
        if (!src) {
          skipped.push({
            sourceEnrollmentId: item.sourceEnrollmentId,
            studentName: 'Registro no encontrado',
            reason: 'Matrícula origen no encontrada en el año lectivo origen.',
          });
          continue;
        }

        const studentName = [
          src.student.firstName,
          src.student.middleName,
          src.student.lastName,
          src.student.secondLastName,
        ]
          .filter(Boolean)
          .join(' ');

        if (processedStudentIds.has(src.studentId)) {
          skipped.push({
            sourceEnrollmentId: src.id,
            studentName,
            reason: 'Estudiante duplicado en el mismo lote.',
          });
          continue;
        }
        processedStudentIds.add(src.studentId);

        const allowPrePromo = Boolean(dto.allowEnrolledPrePromotion && !sourceYear.isClosed);
        const validSourceStatus =
          src.status === 'PROMOVIDO' ||
          src.status === 'REPROBADO' ||
          (allowPrePromo && src.status === 'MATRICULADO');
        if (!validSourceStatus) {
          skipped.push({
            sourceEnrollmentId: src.id,
            studentName,
            reason: allowPrePromo
              ? `Solo se procesan estudiantes PROMOVIDO, REPROBADO o MATRICULADO en pre-promoción (estado actual: ${src.status}).`
              : `Solo se procesan estudiantes PROMOVIDO o REPROBADO (estado actual: ${src.status}).`,
          });
          continue;
        }

        const targetGrp = targetGroupMap.get(item.targetAcademicGroupId);
        if (!targetGrp) {
          skipped.push({
            sourceEnrollmentId: src.id,
            studentName,
            reason: 'El grupo destino no existe, está inactivo o no pertenece al año destino.',
          });
          continue;
        }

        if (
          allowedCampuses !== null &&
          (!allowedCampuses.includes(src.academicGroup.campusId) ||
            !allowedCampuses.includes(targetGrp.campusId))
        ) {
          skipped.push({
            sourceEnrollmentId: src.id,
            studentName,
            reason: 'Sin permisos ABAC sobre la sede origen o destino.',
          });
          continue;
        }

        if (!hierarchyErrorCache.has(targetGrp.id)) {
          try {
            await this.assertGroupHierarchyActiveInTx(tx, targetGrp.id);
            hierarchyErrorCache.set(targetGrp.id, null);
          } catch (err) {
            hierarchyErrorCache.set(
              targetGrp.id,
              err instanceof Error ? err.message : 'Jerarquía del grupo destino inactiva.',
            );
          }
        }
        const hErr = hierarchyErrorCache.get(targetGrp.id);
        if (hErr) {
          skipped.push({
            sourceEnrollmentId: src.id,
            studentName,
            reason: hErr,
          });
          continue;
        }

        const isPromotion = src.status === 'PROMOVIDO' || src.status === 'MATRICULADO';
        const expectedGrade = isPromotion
          ? nextGradeById.get(src.academicGroup.gradeLevelId) ?? null
          : gradeById.get(src.academicGroup.gradeLevelId) ?? null;

        if (!expectedGrade) {
          skipped.push({
            sourceEnrollmentId: src.id,
            studentName,
            reason: isPromotion
              ? 'El estudiante culminó el último grado del ciclo (egreso/graduación).'
              : 'El grado origen está inactivo.',
          });
          continue;
        }

        if (targetGrp.gradeLevelId !== expectedGrade.id) {
          skipped.push({
            sourceEnrollmentId: src.id,
            studentName,
            reason: `El grupo destino corresponde a ${targetGrp.gradeLevel.name}, pero según su resultado (${src.status}) debe inscribirse en ${expectedGrade.name}.`,
          });
          continue;
        }

        const dupInTarget = await tx.enrollment.findUnique({
          where: {
            studentId_academicYearId: {
              studentId: src.studentId,
              academicYearId: dto.targetAcademicYearId,
            },
          },
          select: { id: true, status: true, deletedAt: true },
        });
        if (dupInTarget && !dupInTarget.deletedAt && dupInTarget.status !== 'CANCELADO') {
          skipped.push({
            sourceEnrollmentId: src.id,
            studentName,
            reason: `Ya cuenta con registro en ${targetYear.yearCode} (estado: ${dupInTarget.status}).`,
          });
          continue;
        }

        const enrollmentCode = `${norm.inscriptionCodePrefix}-${targetYear.yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;
        const created = dupInTarget
          ? await tx.enrollment.update({
              where: { id: dupInTarget.id },
              data: {
                enrollmentCode,
                academicGroupId: targetGrp.id,
                status: 'INSCRITO',
                originType: isPromotion ? 'PROMOTION' : 'REPEAT',
                previousEnrollmentId: src.id,
                isRepeating: !isPromotion,
                receivesPae: src.receivesPae,
                usesSchoolTransport: src.usesSchoolTransport,
                withdrawnAt: null,
                withdrawalCauseId: null,
                withdrawalNotes: null,
                enrolledAt: new Date(),
                deletedAt: null,
              },
            })
          : await tx.enrollment.create({
              data: {
                enrollmentCode,
                studentId: src.studentId,
                academicYearId: dto.targetAcademicYearId,
                academicGroupId: targetGrp.id,
                status: 'INSCRITO',
                originType: isPromotion ? 'PROMOTION' : 'REPEAT',
                previousEnrollmentId: src.id,
                isRepeating: !isPromotion,
                receivesPae: src.receivesPae,
                usesSchoolTransport: src.usesSchoolTransport,
              },
            });

        createdIds.push(created.id);
      }

      return {
        createdCount: createdIds.length,
        skippedCount: skipped.length,
        createdIds,
        skipped,
      };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CONTINUITY_INSCRIPTIONS_BATCH_CREATED',
      entityType: 'ENROLLMENT',
      entityId: dto.targetAcademicYearId,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        sourceAcademicYearId: dto.sourceAcademicYearId,
        targetAcademicYearId: dto.targetAcademicYearId,
        createdCount: result.createdCount,
        skippedCount: result.skippedCount,
      },
    });

    return result;
  }



  /**
   * Cancela una inscripción (`INSCRITO`) o matrícula (`MATRICULADO` sin notas ni asistencias),
   * cambiando su estado a `CANCELADO` sin eliminar el registro. Si estaba `MATRICULADO`,
   * bloquea `aca_grupos` con `SELECT ... FOR UPDATE` y libera el cupo atómicamente.
   */
  async cancelInscription(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const { existing, updated, seatReleased } = await prisma.$transaction(async (tx) => {
      const current = await tx.enrollment.findFirst({
        where: { id, deletedAt: null },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true, status: true, isClosed: true } },
          academicGroup: true,
          student: true,
        },
      });
      if (!current) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Inscripción no encontrada.', HttpStatus.NOT_FOUND);
      }
      if (current.academicYear.status === 'FINALIZADO' || current.academicYear.isClosed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El año lectivo ${current.academicYear.name} se encuentra finalizado y sus registros son de solo lectura.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (current.status !== 'INSCRITO' && current.status !== 'MATRICULADO') {
        throw new DomainException(
          ErrorCode.CONFLICT,
          current.status === 'CANCELADO'
            ? 'El registro ya se encuentra en estado CANCELADO.'
            : `No se puede cancelar una matrícula en estado ${current.status}.`,
          HttpStatus.CONFLICT,
        );
      }

      await this.abacService.assertCampusAccess(actor.sub, current.academicGroup.campusId);

      const wasOccupying = SEAT_OCCUPYING_STATUSES.has(current.status);
      if (current.status === 'MATRICULADO') {
        const [periodGradesCount, finalGradesCount, activityScoresCount, attendanceCount] =
          await Promise.all([
            tx.periodSubjectGrade.count({ where: { enrollmentId: current.id } }),
            tx.finalSubjectGrade.count({ where: { enrollmentId: current.id } }),
            tx.activityScore.count({ where: { enrollmentId: current.id } }),
            tx.attendanceRecord.count({ where: { enrollmentId: current.id } }),
          ]);
        const gradesCount = periodGradesCount + finalGradesCount + activityScoresCount;
        if (gradesCount + attendanceCount > 0) {
          throw new DomainException(
            ErrorCode.CONFLICT,
            `No puedes cancelar la matrícula de ${current.student.firstName} ${current.student.lastName} porque ya registra ${gradesCount} calificación(es) y ${attendanceCount} registro(s) de asistencia en ${current.academicYear.yearCode}. Utiliza Retiro SIMPADE.`,
            HttpStatus.CONFLICT,
          );
        }
      }

      if (wasOccupying) {
        await tx.$queryRaw<LockedGroupRow[]>`
          SELECT id, academic_year_id, campus_id, code, name, max_capacity, enrolled_count, is_active, deleted_at
          FROM aca_grupos
          WHERE id = ${current.academicGroupId}
          FOR UPDATE
        `;
        await tx.$executeRaw`UPDATE aca_grupos SET enrolled_count = GREATEST(0, enrolled_count - 1), updated_at = NOW(3) WHERE id = ${current.academicGroupId}`;
      }

      const next = await tx.enrollment.update({
        where: { id },
        data: { status: 'CANCELADO' },
      });

      return { existing: current, updated: next, seatReleased: wasOccupying };
    });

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
        status: existing.status,
        studentId: existing.studentId,
        academicYearId: existing.academicYearId,
        academicGroupId: existing.academicGroupId,
      },
      after: {
        enrollmentCode: updated.enrollmentCode,
        status: updated.status,
        seatReleased,
      },
    });

    return { id: updated.id, status: updated.status, cancelled: true, seatReleased };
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
        include: {
          student: true,
          academicYear: { select: { id: true, yearCode: true, name: true, status: true, isClosed: true } },
          academicGroup: true,
          simpadeProfile: true,
        },
      });
      if (!current) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
      }
      if (current.academicYear.status === 'FINALIZADO' || current.academicYear.isClosed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El año lectivo ${current.academicYear.name} se encuentra finalizado y sus matrículas son de solo lectura.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      await this.abacService.assertCampusAccess(actor.sub, current.academicGroup.campusId);

      // Validar que si se cambia a un nuevo estado, este se encuentre activo (estado = Y) en est_estados_matricula
      if (dto.status && dto.status !== current.status) {
        if (current.status === 'MATRICULADO' && (dto.status === 'INSCRITO' || dto.status === 'CANCELADO')) {
          const [periodGradesCount, finalGradesCount, activityScoresCount, attendanceCount] =
            await Promise.all([
              tx.periodSubjectGrade.count({ where: { enrollmentId: current.id } }),
              tx.finalSubjectGrade.count({ where: { enrollmentId: current.id } }),
              tx.activityScore.count({ where: { enrollmentId: current.id } }),
              tx.attendanceRecord.count({ where: { enrollmentId: current.id } }),
            ]);
          const totalAcademicRecords =
            periodGradesCount + finalGradesCount + activityScoresCount + attendanceCount;
          if (totalAcademicRecords > 0) {
            throw new DomainException(
              ErrorCode.CONFLICT,
              `No puedes cambiar a ${dto.status} a ${current.student.firstName} ${current.student.lastName} porque ya registra ${periodGradesCount + finalGradesCount + activityScoresCount} calificación(es) y ${attendanceCount} registro(s) de asistencia en ${current.academicYear.yearCode}. Utiliza Retiro SIMPADE o Traslado.`,
              HttpStatus.CONFLICT,
            );
          }
        }

        const statusMeta = await tx.enrollmentStatusCatalog.findUnique({
          where: { code: dto.status },
        });
        const fallbackMeta = ENROLLMENT_STATUS_CATALOG.find((s) => s.code === dto.status);
        const isActiveStatus = statusMeta ? statusMeta.isActive : (fallbackMeta?.isActive ?? true);
        if (!isActiveStatus) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `El estado de matrícula "${dto.status}" se encuentra inactivo (estado = N) y no puede asignarse.`,
            HttpStatus.BAD_REQUEST,
            [
              {
                field: 'status',
                message: `El estado ${dto.status} está deshabilitado en el catálogo de estados de matrícula.`,
              },
            ],
          );
        }
      }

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

      let alignedCode: string | undefined;
      if (dto.status === 'MATRICULADO' && (current.status === 'INSCRITO' || current.status === 'CANCELADO')) {
        alignedCode = await this.resolveStatusAlignedCodeInTx(
          tx,
          current.id,
          current.enrollmentCode,
          current.academicYear.yearCode,
          norm.inscriptionCodePrefix,
          norm.enrollmentCodePrefix,
          'MATRICULADO',
        );
      } else if (dto.status === 'INSCRITO' && (current.status === 'MATRICULADO' || current.status === 'CANCELADO')) {
        alignedCode = await this.resolveStatusAlignedCodeInTx(
          tx,
          current.id,
          current.enrollmentCode,
          current.academicYear.yearCode,
          norm.inscriptionCodePrefix,
          norm.enrollmentCodePrefix,
          'INSCRITO',
        );
      }

      const enr = await tx.enrollment.update({
        where: { id },
        data: {
          ...(alignedCode !== undefined ? { enrollmentCode: alignedCode } : {}),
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
        include: {
          student: true,
          academicYear: { select: { id: true, yearCode: true, name: true, status: true, isClosed: true } },
          academicGroup: {
            include: { gradeLevel: { select: { id: true, name: true } } },
          },
        },
      });
      if (!enrollment) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
      }
      if (enrollment.academicYear.status === 'FINALIZADO' || enrollment.academicYear.isClosed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El año lectivo ${enrollment.academicYear.name} está finalizado y no permite traslados de grupo.`,
          HttpStatus.BAD_REQUEST,
        );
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

      const targetMeta = await tx.academicGroup.findFirst({
        where: { id: dto.targetAcademicGroupId, deletedAt: null, isActive: true },
        include: { gradeLevel: { select: { id: true, name: true } } },
      });
      if (!targetMeta) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El grupo destino no existe o se encuentra inactivo.',
          HttpStatus.NOT_FOUND,
        );
      }
      const gradeChanged = targetMeta.gradeLevelId !== enrollment.academicGroup.gradeLevelId;
      if (gradeChanged && !dto.allowGradeChange) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El traslado conserva por defecto el mismo grado (${enrollment.academicGroup.gradeLevel.name}). Si necesitas corregir el grado a ${targetMeta.gradeLevel.name}, habilita "Permitir cambio de grado (corrección administrativa)" e indica el motivo.`,
          HttpStatus.BAD_REQUEST,
          [
            {
              field: 'targetAcademicGroupId',
              message: `El grupo destino pertenece a ${targetMeta.gradeLevel.name} (actual: ${enrollment.academicGroup.gradeLevel.name}).`,
            },
          ],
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

      await this.assertGroupHierarchyActiveInTx(tx, targetGroup.id);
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
        gradeChanged,
        sourceGroup: {
          id: sourceGroup.id,
          code: sourceGroup.code,
          name: sourceGroup.name,
          gradeName: enrollment.academicGroup.gradeLevel.name,
        },
        targetGroup: {
          id: targetGroup.id,
          code: targetGroup.code,
          name: targetGroup.name,
          gradeName: targetMeta.gradeLevel.name,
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
      after: {
        academicGroup: result.targetGroup,
        gradeChanged: result.gradeChanged,
        reason: dto.reason ?? null,
      },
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
    const inactiveCatalogCodes = (
      await prisma.groupCatalog.findMany({ where: { isActive: false }, select: { code: true } })
    ).map((c) => c.code);
    const [years, campuses, shifts, grades, groups, admissionsMod] = await Promise.all([
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
      }),
      prisma.campus.findMany({ where: { deletedAt: null }, select: { id: true, code: true, name: true } }),
      prisma.shift.findMany({ select: { id: true, code: true, name: true, simatCode: true } }),
      prisma.gradeLevel.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
      }),
      prisma.academicGroup.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          academicYear: { deletedAt: null, status: { not: 'FINALIZADO' }, isClosed: false },
          campus: { deletedAt: null, isActive: true },
          shift: { isActive: true },
          gradeLevel: { deletedAt: null, isActive: true },
          ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
        },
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
    const defaultYear =
      years.find((y) => y.status === 'INSCRIPCION' && !y.isClosed) ??
      years.find((y) => (y.status === 'VIGENTE' || y.isCurrent) && !y.isClosed) ??
      null;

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

      const payloadObj =
        reqItem.payloadJson && typeof reqItem.payloadJson === 'object' && !Array.isArray(reqItem.payloadJson)
          ? (reqItem.payloadJson as Record<string, unknown>)
          : {};

      enriched.push({
        ...reqItem,
        reconciliation: {
          admissionsEnabled: Boolean(admissionsMod?.isEnabled),
          studentCandidate,
          guardianCandidate,
          existingStudent,
          existingGuardian,
          extraInfo: {
            radicadoCode:
              reqItem.radicadoCode ||
              (typeof payloadObj.radicadoCode === 'string' ? payloadObj.radicadoCode : null),
            waitlisted: Boolean(payloadObj.waitlisted),
            emailVerified: Boolean(payloadObj.emailVerified),
            otpBypassed: Boolean(payloadObj.otpBypassedBySchoolConfig),
            previousSchoolName:
              typeof payloadObj.previousSchoolName === 'string'
                ? payloadObj.previousSchoolName
                : null,
            previousGradeLabel:
              typeof payloadObj.previousGradeLabel === 'string'
                ? payloadObj.previousGradeLabel
                : null,
            epsName: typeof payloadObj.epsName === 'string' ? payloadObj.epsName : null,
            bloodType: typeof payloadObj.bloodType === 'string' ? payloadObj.bloodType : null,
            needsEducationalSupport:
              typeof payloadObj.needsEducationalSupport === 'boolean'
                ? payloadObj.needsEducationalSupport
                : null,
            educationalSupportNote:
              typeof payloadObj.educationalSupportNote === 'string'
                ? payloadObj.educationalSupportNote
                : null,
          },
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

      // Transferir EPS / RH si fueron capturados en la inscripción web y aún faltan en la ficha
      const reqPayload =
        request.payloadJson && typeof request.payloadJson === 'object' && !Array.isArray(request.payloadJson)
          ? (request.payloadJson as Record<string, unknown>)
          : {};
      const epsName = typeof reqPayload.epsName === 'string' ? reqPayload.epsName.trim() : '';
      const bloodType = typeof reqPayload.bloodType === 'string' ? reqPayload.bloodType.trim() : '';
      if (epsName || bloodType) {
        const curSt = await tx.student.findUnique({
          where: { id: studentId },
          select: { epsName: true, bloodType: true },
        });
        const healthPatch: TenantPrisma.StudentUpdateInput = {};
        if (epsName && !curSt?.epsName) healthPatch.epsName = epsName.slice(0, 120);
        if (bloodType && !curSt?.bloodType) healthPatch.bloodType = bloodType.slice(0, 16);
        if (Object.keys(healthPatch).length > 0) {
          await tx.student.update({ where: { id: studentId }, data: healthPatch });
        }
      }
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
      const inactiveCatCodes = (
        await tx.groupCatalog.findMany({ where: { isActive: false }, select: { code: true } })
      ).map((c) => c.code);
      const activeGroupHierarchyWhere = {
        deletedAt: null,
        isActive: true,
        campus: { deletedAt: null, isActive: true },
        shift: { isActive: true },
        gradeLevel: { deletedAt: null, isActive: true },
        ...(inactiveCatCodes.length > 0 ? { code: { notIn: inactiveCatCodes } } : {}),
      };

      let targetGroup = options.academicGroupId
        ? await tx.academicGroup.findFirst({
            where: { id: options.academicGroupId, ...activeGroupHierarchyWhere },
            include: { academicYear: true },
          })
        : null;

      if (!targetGroup && desiredOffer.campusId && desiredOffer.shiftId && desiredOffer.gradeLevelId) {
        let yearId = options.academicYearId ?? desiredOffer.academicYearId;
        if (!yearId) {
          const openYears = await tx.academicYear.findMany({
            where: { deletedAt: null, status: { in: ['INSCRIPCION', 'VIGENTE'] }, isClosed: false },
            orderBy: [{ yearCode: 'desc' }],
            select: { id: true, status: true, isCurrent: true },
          });
          const preferredYear =
            openYears.find((y) => y.status === 'INSCRIPCION') ??
            openYears.find((y) => y.status === 'VIGENTE' || y.isCurrent) ??
            null;
          yearId = preferredYear?.id ?? null;
        }
        if (yearId) {
          targetGroup = await tx.academicGroup.findFirst({
            where: {
              academicYearId: yearId,
              campusId: desiredOffer.campusId,
              shiftId: desiredOffer.shiftId,
              gradeLevelId: desiredOffer.gradeLevelId,
              ...activeGroupHierarchyWhere,
            },
            orderBy: { code: 'asc' },
            include: { academicYear: true },
          });
        }
      }

      if (targetGroup && targetGroup.academicYear.status !== 'FINALIZADO' && !targetGroup.academicYear.isClosed) {
        const dupEnr = await tx.enrollment.findUnique({
          where: {
            studentId_academicYearId: {
              studentId,
              academicYearId: targetGroup.academicYearId,
            },
          },
        });
        if (!dupEnr || dupEnr.deletedAt || dupEnr.status === 'CANCELADO') {
          const detectedOrigin = await this.detectStudentOriginInTx(
            tx,
            studentId,
            targetGroup.academicYearId,
            targetGroup.academicYear.yearCode,
            'NEW_ADMISSION',
          );
          const reqPayloadForObs =
            request.payloadJson && typeof request.payloadJson === 'object' && !Array.isArray(request.payloadJson)
              ? (request.payloadJson as Record<string, unknown>)
              : {};
          const obsParts: string[] = [];
          if (typeof reqPayloadForObs.radicadoCode === 'string' && reqPayloadForObs.radicadoCode) {
            obsParts.push(`Radicado web: ${reqPayloadForObs.radicadoCode}`);
          }
          if (typeof reqPayloadForObs.previousSchoolName === 'string' && reqPayloadForObs.previousSchoolName.trim()) {
            obsParts.push(
              `Procedencia: ${reqPayloadForObs.previousSchoolName.trim()}${
                typeof reqPayloadForObs.previousGradeLabel === 'string' &&
                reqPayloadForObs.previousGradeLabel.trim()
                  ? ` (${reqPayloadForObs.previousGradeLabel.trim()})`
                  : ''
              }`,
            );
          }
          if (reqPayloadForObs.waitlisted === true) {
            obsParts.push('Registrada desde Lista de Espera');
          }
          if (reqPayloadForObs.needsEducationalSupport === true) {
            obsParts.push(
              `Apoyo educativo/PIAR reportado${
                typeof reqPayloadForObs.educationalSupportNote === 'string' &&
                reqPayloadForObs.educationalSupportNote.trim()
                  ? `: ${reqPayloadForObs.educationalSupportNote.trim()}`
                  : ''
              }`,
            );
          }
          const webObservations = obsParts.length > 0 ? obsParts.join(' · ').slice(0, 1000) : null;

          enrollmentCode = `INS-${targetGroup.academicYear.yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;
          const ins = dupEnr
            ? await tx.enrollment.update({
                where: { id: dupEnr.id },
                data: {
                  enrollmentCode,
                  academicGroupId: targetGroup.id,
                  status: 'INSCRITO',
                  originType: detectedOrigin.originType,
                  previousEnrollmentId: detectedOrigin.previousEnrollmentId,
                  isRepeating: detectedOrigin.inferredRepeating,
                  withdrawnAt: null,
                  withdrawalCauseId: null,
                  withdrawalNotes: null,
                  ...(webObservations ? { observations: webObservations } : {}),
                  enrolledAt: new Date(),
                  deletedAt: null,
                },
              })
            : await tx.enrollment.create({
                data: {
                  enrollmentCode,
                  studentId,
                  academicYearId: targetGroup.academicYearId,
                  academicGroupId: targetGroup.id,
                  status: 'INSCRITO',
                  originType: detectedOrigin.originType,
                  previousEnrollmentId: detectedOrigin.previousEnrollmentId,
                  isRepeating: detectedOrigin.inferredRepeating,
                  ...(webObservations ? { observations: webObservations } : {}),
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

  // ===========================================================================
  // CONFIGURACIÓN INSTITUCIONAL DE INSCRIPCIONES EN LÍNEA
  // ===========================================================================

  async getPublicAdmissionsConfigWorkspace() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [admissionsMod, publicRegMod, accessConfig, years, campuses, shifts, grades] =
      await Promise.all([
        prisma.tenantModule.findUnique({
          where: { moduleCode: 'admissions' },
          select: { id: true, isEnabled: true, settingsJson: true },
        }),
        prisma.tenantModule.findUnique({
          where: { moduleCode: 'public_registration' },
          select: { isEnabled: true },
        }),
        prisma.accessConfig.findFirst({
          select: {
            id: true,
            allowPublicRegistration: true,
            approvalMode: true,
            allowedSelfRegisterRoles: true,
            requireHabeasDataConsent: true,
            habeasDataPolicyText: true,
          },
        }),
        prisma.academicYear.findMany({
          where: { deletedAt: null, status: { in: ['INSCRIPCION', 'VIGENTE'] }, isClosed: false },
          orderBy: [{ yearCode: 'desc' }],
          select: { id: true, yearCode: true, name: true, status: true, isCurrent: true },
        }),
        prisma.campus.findMany({
          where: { deletedAt: null, isActive: true },
          orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
          select: { id: true, code: true, name: true, isMain: true },
        }),
        prisma.shift.findMany({
          where: { isActive: true },
          select: { id: true, code: true, name: true, simatCode: true },
        }),
        prisma.gradeLevel.findMany({
          where: { deletedAt: null, isActive: true },
          select: {
            id: true,
            code: true,
            name: true,
            simatGradeCode: true,
            educationLevel: true,
            sortOrder: true,
          },
        }),
      ]);

    const config = resolvePublicAdmissionsConfig(admissionsMod?.settingsJson);
    const window = evaluatePublicAdmissionsWindow(config);

    return {
      config,
      window,
      allowPublicRegistration: Boolean(accessConfig?.allowPublicRegistration),
      publicRegistrationModuleEnabled: Boolean(publicRegMod?.isEnabled),
      approvalMode: accessConfig?.approvalMode ?? 'MANUAL_REVIEW',
      requireHabeasDataConsent: accessConfig?.requireHabeasDataConsent ?? true,
      habeasDataPolicyText: accessConfig?.habeasDataPolicyText ?? null,
      allowedSelfRegisterRoles: Array.isArray(accessConfig?.allowedSelfRegisterRoles)
        ? (accessConfig!.allowedSelfRegisterRoles as string[])
        : [],
      catalogs: {
        years,
        campuses,
        shifts: [...shifts].sort(compareSimatShifts),
        grades: [...grades].sort(compareSimatGrades),
      },
    };
  }

  async updatePublicAdmissionsConfig(
    dto: PublicAdmissionsConfigUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: { ipAddress?: string; requestId?: string },
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const { allowPublicRegistration, habeasDataPolicyText, ...configPatch } = dto;

    const existingMod = await prisma.tenantModule.findUnique({
      where: { moduleCode: 'admissions' },
      select: { id: true, settingsJson: true },
    });
    if (!existingMod) {
      throw new DomainException(
        ErrorCode.MODULE_DISABLED,
        'El módulo de Inscripciones y Admisiones no está inicializado en esta institución.',
        HttpStatus.FORBIDDEN,
      );
    }

    const current = resolvePublicAdmissionsConfig(existingMod.settingsJson);
    const merged = resolvePublicAdmissionsConfig({
      ...current,
      ...configPatch,
    });

    if (merged.opensAt && merged.closesAt && Date.parse(merged.closesAt) <= Date.parse(merged.opensAt)) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La fecha de cierre debe ser posterior a la fecha de apertura.',
        HttpStatus.BAD_REQUEST,
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.tenantModule.update({
        where: { id: existingMod.id },
        data: { settingsJson: merged as unknown as TenantPrisma.InputJsonValue },
      });

      if (allowPublicRegistration !== undefined || habeasDataPolicyText !== undefined) {
        const acc = await tx.accessConfig.findFirst({ select: { id: true } });
        if (acc) {
          await tx.accessConfig.update({
            where: { id: acc.id },
            data: {
              ...(allowPublicRegistration !== undefined ? { allowPublicRegistration } : {}),
              ...(habeasDataPolicyText !== undefined ? { habeasDataPolicyText } : {}),
            },
          });
        }
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PUBLIC_ADMISSIONS_CONFIG_UPDATED',
      entityType: 'TENANT_MODULE',
      entityId: existingMod.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: { ...merged, ...(allowPublicRegistration !== undefined ? { allowPublicRegistration } : {}) },
    });

    return this.getPublicAdmissionsConfigWorkspace();
  }
}
