import { HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Prisma as TenantPrisma, PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import {
  DEFAULT_QUALITATIVE_SCALE_PREESCOLAR,
  ErrorCode,
  type LevelEvaluationModeCode,
  type PeriodGradeSourceCode,
  type QualitativeScaleItem,
  type TransferGradesStatusCode,
} from '@cincod/shared-types';
import {
  compareSimatGrades,
  compareSimatGroups,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  resolveInstitutionalSettings,
  resolveQualitativeScale,
  type TransferGradesSaveInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import {
  computeAnnualSubjectScore,
  resolveAnnualPromotionStatus,
  resolvePerformanceLevel,
  roundScore,
  toNum,
  type PerformanceLevelMath,
  type RoundingModeValue,
  type ScaleMathConfig,
} from '../grading-5d/grading-5d.math';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  getEnrollmentPeriodParticipations,
  getEnrollmentsTransferMetaMap,
  getPeriodGradeSourcesForEnrollment,
} from './enrollment-period-scope.helper';

type PrismaLike = TenantPrismaClient | TenantPrisma.TransactionClient;

export interface TransferAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

function buildStudentFullName(s: {
  lastName: string;
  secondLastName?: string | null;
  firstName: string;
  middleName?: string | null;
}): string {
  return [s.lastName, s.secondLastName, s.firstName, s.middleName].filter(Boolean).join(' ').trim();
}

@Injectable()
export class TransferGradesService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly abacService: AbacService,
    private readonly auditService: AuditService,
  ) {}

  private async getTransferEditSettings(prisma: PrismaLike): Promise<{
    allowDirectGradeEditInTransferMatrix: boolean;
    allowEditClosedPeriodGrades: boolean;
  }> {
    const cfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const settings = resolveInstitutionalSettings(
      cfg?.normativeRulesJson,
      cfg?.normativePresetCode,
    );
    return {
      allowDirectGradeEditInTransferMatrix: settings.allowDirectGradeEditInTransferMatrix,
      allowEditClosedPeriodGrades: settings.allowEditClosedPeriodGrades,
    };
  }

  private async getActiveScaleFull(prisma: PrismaLike) {
    const scale = await prisma.gradingScaleConfig.findFirst({
      where: { isActive: true },
      include: {
        performanceLevels: { orderBy: { sortOrder: 'asc' } },
        levelConfigs: { where: { isActive: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No existe una escala de calificación 5D activa configurada en el colegio.',
        HttpStatus.NOT_FOUND,
      );
    }
    return scale;
  }

  private toScaleMath(scale: Awaited<ReturnType<TransferGradesService['getActiveScaleFull']>>): ScaleMathConfig {
    return {
      minScore: toNum(scale.minScore),
      maxScore: toNum(scale.maxScore),
      passingScore: toNum(scale.passingScore),
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode as RoundingModeValue,
      evaluationModel: scale.evaluationModel,
      enablePeriodRecovery: scale.enablePeriodRecovery,
      periodRecoveryRule: scale.periodRecoveryRule,
      maxAbsencePercent: toNum(scale.maxAbsencePercent),
      allowPartialWeights: scale.allowPartialWeights,
      enableBehaviorGrading: scale.enableBehaviorGrading,
      annualExamMode: scale.annualExamMode,
      annualExamWeightPct: toNum(scale.annualExamWeightPct),
      enableYearEndRecovery: scale.enableYearEndRecovery,
      maxFailedAreasToPromote: scale.maxFailedAreasToPromote,
    };
  }

  private toPerformanceLevelsMath(
    scale: Awaited<ReturnType<TransferGradesService['getActiveScaleFull']>>,
  ): PerformanceLevelMath[] {
    return scale.performanceLevels.map((l) => ({
      id: l.id,
      nationalLevel: l.nationalLevel,
      code: l.code,
      label: l.label,
      minScore: toNum(l.minScore),
      maxScore: toNum(l.maxScore),
      isPassing: l.isPassing,
      badgeColorHex: l.badgeColorHex,
      sortOrder: l.sortOrder,
    }));
  }

  private resolveLevelEvaluationConfig(
    scale: Awaited<ReturnType<TransferGradesService['getActiveScaleFull']>>,
    educationLevel: string,
  ): {
    evaluationMode: LevelEvaluationModeCode;
    qualitativeScale: QualitativeScaleItem[];
    passingScoreOverride: number | null;
  } {
    const cfg = scale.levelConfigs.find((lc) => lc.educationLevel === educationLevel);
    if (!cfg) {
      return {
        evaluationMode: 'NUMERIC',
        qualitativeScale: [],
        passingScoreOverride: null,
      };
    }
    const mode = cfg.evaluationMode as LevelEvaluationModeCode;
    const qualitativeScale =
      mode === 'QUALITATIVE' || mode === 'MIXED'
        ? resolveQualitativeScale(cfg.qualitativeScaleJson)
        : [];
    return {
      evaluationMode: mode,
      qualitativeScale:
        qualitativeScale.length > 0
          ? qualitativeScale
          : mode === 'QUALITATIVE'
            ? [...DEFAULT_QUALITATIVE_SCALE_PREESCOLAR]
            : [],
      passingScoreOverride:
        cfg.passingScoreOverride !== null && cfg.passingScoreOverride !== undefined
          ? toNum(cfg.passingScoreOverride)
          : null,
    };
  }

  async getWorkspace(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, undefined, 'ANY'),
    ]);

    const [academicYears, campuses, gradeLevels, academicGroups, activeScale] = await Promise.all([
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        include: {
          periods: {
            orderBy: { periodNumber: 'asc' },
            select: {
              id: true,
              periodNumber: true,
              code: true,
              name: true,
              weightPct: true,
              status: true,
              startsAt: true,
              endsAt: true,
            },
          },
        },
        orderBy: [{ yearCode: 'desc' }],
      }),
      prisma.campus.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          ...(allowedCampuses !== null ? { id: { in: allowedCampuses } } : {}),
        },
        orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
        select: { id: true, code: true, name: true, isMain: true },
      }),
      prisma.gradeLevel.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          educationLevel: true,
          simatGradeCode: true,
          sortOrder: true,
        },
      }),
      prisma.academicGroup.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
          ...(coordinatorGroupIds !== null ? { id: { in: coordinatorGroupIds } } : {}),
        },
        include: {
          campus: { select: { id: true, name: true } },
          shift: { select: { id: true, name: true, simatCode: true } },
          gradeLevel: {
            select: {
              id: true,
              code: true,
              name: true,
              educationLevel: true,
              simatGradeCode: true,
              sortOrder: true,
            },
          },
        },
      }),
      prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: { performanceLevels: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const sortedGrades = [...gradeLevels].sort(compareSimatGrades);
    const sortedGroups = [...academicGroups].sort(compareSimatGroups).map((g) => ({
      id: g.id,
      academicYearId: g.academicYearId,
      campusId: g.campusId,
      campusName: g.campus.name,
      shiftId: g.shiftId,
      shiftName: g.shift.name,
      gradeLevelId: g.gradeLevelId,
      gradeName: g.gradeLevel.name,
      code: g.code,
      name: g.name,
      label: formatAcademicGroupLabel(g),
      shortLabel: formatAcademicGroupShortLabel(g),
    }));

    return {
      academicYears: academicYears.map((y) => ({
        id: y.id,
        yearCode: y.yearCode,
        name: y.name,
        status: y.status,
        isCurrent: y.isCurrent,
        isClosed: y.isClosed,
        periods: y.periods.map((p) => ({
          id: p.id,
          periodNumber: p.periodNumber,
          code: p.code,
          name: p.name,
          weightPct: toNum(p.weightPct),
          status: p.status,
        })),
      })),
      campuses,
      gradeLevels: sortedGrades,
      academicGroups: sortedGroups,
      activeScale: activeScale
        ? {
            id: activeScale.id,
            name: activeScale.name,
            minScore: toNum(activeScale.minScore),
            maxScore: toNum(activeScale.maxScore),
            passingScore: toNum(activeScale.passingScore),
            decimalPlaces: activeScale.decimalPlaces,
            roundingMode: activeScale.roundingMode,
            periodsCount: activeScale.periodsCount,
            performanceLevels: activeScale.performanceLevels.map((l) => ({
              id: l.id,
              nationalLevel: l.nationalLevel,
              code: l.code,
              label: l.label,
              minScore: toNum(l.minScore),
              maxScore: toNum(l.maxScore),
              isPassing: l.isPassing,
              badgeColorHex: l.badgeColorHex,
            })),
          }
        : null,
    };
  }

  /**
   * Bandeja de estudiantes marcados como traslado (o con al menos un periodo desmarcado)
   * en el año lectivo seleccionado.
   */
  async listTransferInbox(
    filters: {
      academicYearId?: string;
      campusId?: string;
      gradeLevelId?: string;
      academicGroupId?: string;
      transferGradesStatus?: string;
      search?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, filters.academicYearId, 'ANY'),
    ]);

    if (coordinatorGroupIds !== null && coordinatorGroupIds.length === 0) {
      return { items: [], summary: { total: 0, pending: 0, partial: 0, completed: 0 } };
    }

    // Resolver año lectivo objetivo si no se envía
    let targetYearId = filters.academicYearId;
    if (!targetYearId) {
      const currentYear =
        (await prisma.academicYear.findFirst({
          where: { deletedAt: null, status: 'VIGENTE' },
          orderBy: { yearCode: 'desc' },
          select: { id: true },
        })) ??
        (await prisma.academicYear.findFirst({
          where: { deletedAt: null },
          orderBy: { yearCode: 'desc' },
          select: { id: true },
        }));
      targetYearId = currentYear?.id;
    }
    if (!targetYearId) {
      return { items: [], summary: { total: 0, pending: 0, partial: 0, completed: 0 } };
    }

    // Encontrar IDs de matrículas que sean traslado O tengan al menos un periodo inactivo en el colegio
    const candidateRows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT e.id
      FROM est_matriculas e
      LEFT JOIN est_matricula_periodos mp
        ON mp.enrollment_id = e.id AND mp.is_active_in_school = 0
      WHERE e.academic_year_id = ${targetYearId}
        AND e.deleted_at IS NULL
        AND (e.is_transfer_student = 1 OR mp.id IS NOT NULL)
    `;

    const candidateIds = candidateRows.map((r) => r.id);
    if (candidateIds.length === 0) {
      return { items: [], summary: { total: 0, pending: 0, partial: 0, completed: 0 } };
    }

    const q = filters.search?.trim();
    const [enrollments, periods] = await Promise.all([
      prisma.enrollment.findMany({
        where: {
          id: { in: candidateIds },
          deletedAt: null,
          ...(filters.academicGroupId
            ? { academicGroupId: filters.academicGroupId }
            : coordinatorGroupIds !== null
              ? { academicGroupId: { in: coordinatorGroupIds } }
              : {}),
          academicGroup: {
            ...(filters.campusId
              ? { campusId: filters.campusId }
              : allowedCampuses !== null
                ? { campusId: { in: allowedCampuses } }
                : {}),
            ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
          },
          ...(q
            ? {
                OR: [
                  { enrollmentCode: { contains: q } },
                  { previousInstitution: { contains: q } },
                  { student: { documentNumber: { contains: q } } },
                  { student: { firstName: { contains: q } } },
                  { student: { lastName: { contains: q } } },
                ],
              }
            : {}),
        },
        include: {
          student: {
            select: {
              id: true,
              studentCode: true,
              documentType: true,
              documentNumber: true,
              firstName: true,
              middleName: true,
              lastName: true,
              secondLastName: true,
            },
          },
          academicYear: { select: { id: true, yearCode: true, name: true, status: true } },
          academicGroup: {
            include: {
              campus: { select: { id: true, name: true } },
              shift: { select: { id: true, name: true, simatCode: true } },
              gradeLevel: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  educationLevel: true,
                  simatGradeCode: true,
                  sortOrder: true,
                },
              },
            },
          },
        },
        orderBy: [{ enrolledAt: 'desc' }],
      }),
      prisma.academicPeriod.findMany({
        where: { academicYearId: targetYearId },
        orderBy: { periodNumber: 'asc' },
        select: { id: true, periodNumber: true, code: true, name: true, status: true },
      }),
    ]);

    if (enrollments.length === 0) {
      return { items: [], summary: { total: 0, pending: 0, partial: 0, completed: 0 } };
    }

    const enrIds = enrollments.map((e) => e.id);
    const gradeLevelIds = Array.from(new Set(enrollments.map((e) => e.academicGroup.gradeLevelId)));

    const [metaMap, curriculumCounts, allPeriodGrades, participationRows] = await Promise.all([
      getEnrollmentsTransferMetaMap(prisma, enrIds),
      prisma.curriculumPlan.groupBy({
        by: ['gradeLevelId'],
        where: { academicYearId: targetYearId, gradeLevelId: { in: gradeLevelIds } },
        _count: { subjectId: true },
      }),
      prisma.periodSubjectGrade.findMany({
        where: { enrollmentId: { in: enrIds } },
        select: { enrollmentId: true, academicPeriodId: true, subjectId: true },
      }),
      (prisma as unknown as {
        $queryRawUnsafe: <T>(sql: string, ...args: unknown[]) => Promise<T>;
      }).$queryRawUnsafe<
        Array<{
          enrollment_id: string;
          academic_period_id: string;
          is_active_in_school: number | boolean;
          is_external_transfer: number | boolean;
        }>
      >(
        `SELECT enrollment_id, academic_period_id, is_active_in_school, is_external_transfer
         FROM est_matricula_periodos
         WHERE enrollment_id IN (${enrIds.map(() => '?').join(', ')})`,
        ...enrIds,
      ),
    ]);

    const subjectsCountByGrade = new Map(
      curriculumCounts.map((c) => [c.gradeLevelId, c._count.subjectId]),
    );
    const partByEnr = new Map<string, Map<string, { isActiveInSchool: boolean; isExternalTransfer: boolean }>>();
    for (const row of participationRows) {
      let inner = partByEnr.get(row.enrollment_id);
      if (!inner) {
        inner = new Map();
        partByEnr.set(row.enrollment_id, inner);
      }
      inner.set(row.academic_period_id, {
        isActiveInSchool: Boolean(Number(row.is_active_in_school)),
        isExternalTransfer: Boolean(Number(row.is_external_transfer)),
      });
    }

    const gradesCountByEnrPeriod = new Map<string, number>();
    for (const g of allPeriodGrades) {
      const k = `${g.enrollmentId}::${g.academicPeriodId}`;
      gradesCountByEnrPeriod.set(k, (gradesCountByEnrPeriod.get(k) ?? 0) + 1);
    }

    const items = enrollments
      .map((enr) => {
        const meta = metaMap.get(enr.id);
        const entryPeriodNumber = meta?.entryPeriodNumber ?? null;
        const isTransferStudent = meta?.isTransferStudent ?? false;
        const totalSubjects = subjectsCountByGrade.get(enr.academicGroup.gradeLevelId) ?? 0;
        const enrPart = partByEnr.get(enr.id);

        const periodsSummary = periods.map((p) => {
          const explicit = enrPart?.get(p.id);
          const isActiveInSchool = explicit
            ? explicit.isActiveInSchool
            : !(isTransferStudent && entryPeriodNumber !== null && entryPeriodNumber > p.periodNumber);
          const gradesCount = gradesCountByEnrPeriod.get(`${enr.id}::${p.id}`) ?? 0;
          return {
            academicPeriodId: p.id,
            periodNumber: p.periodNumber,
            code: p.code ?? `P${p.periodNumber}`,
            name: p.name,
            isActiveInSchool,
            gradesCount,
            totalSubjects,
          };
        });

        const uncheckedPeriods = periodsSummary.filter((p) => !p.isActiveInSchool);
        const expectedExternalCells = uncheckedPeriods.length * totalSubjects;
        const filledExternalCells = uncheckedPeriods.reduce((acc, p) => acc + p.gradesCount, 0);

        let computedStatus: TransferGradesStatusCode = meta?.transferGradesStatus ?? 'NOT_APPLICABLE';
        if (uncheckedPeriods.length === 0) {
          computedStatus = isTransferStudent ? 'COMPLETED' : 'NOT_APPLICABLE';
        } else if (filledExternalCells === 0) {
          computedStatus = 'PENDING';
        } else if (expectedExternalCells > 0 && filledExternalCells < expectedExternalCells) {
          computedStatus = 'PARTIAL';
        } else {
          computedStatus = 'COMPLETED';
        }

        return {
          enrollmentId: enr.id,
          enrollmentCode: enr.enrollmentCode,
          enrollmentStatus: enr.status,
          academicYear: enr.academicYear,
          campusName: enr.academicGroup.campus.name,
          shiftName: enr.academicGroup.shift.name,
          gradeName: enr.academicGroup.gradeLevel.name,
          groupLabel: formatAcademicGroupShortLabel(enr.academicGroup),
          groupFullLabel: formatAcademicGroupLabel(enr.academicGroup),
          student: {
            id: enr.student.id,
            studentCode: enr.student.studentCode,
            documentType: enr.student.documentType,
            documentNumber: enr.student.documentNumber,
            fullName: buildStudentFullName(enr.student),
          },
          isTransferStudent,
          entryPeriodNumber,
          previousInstitution: enr.previousInstitution ?? meta?.previousInstitution ?? null,
          observations: enr.observations ?? meta?.observations ?? null,
          transferGradesStatus: computedStatus,
          uncheckedPeriodsCount: uncheckedPeriods.length,
          expectedExternalCells,
          filledExternalCells,
          periodsSummary,
        };
      })
      .filter((item) => {
        if (!filters.transferGradesStatus || filters.transferGradesStatus === 'ALL') return true;
        return item.transferGradesStatus === filters.transferGradesStatus;
      });

    const summary = {
      total: items.length,
      pending: items.filter((i) => i.transferGradesStatus === 'PENDING').length,
      partial: items.filter((i) => i.transferGradesStatus === 'PARTIAL').length,
      completed: items.filter((i) => i.transferGradesStatus === 'COMPLETED').length,
    };

    return { items, summary };
  }

  /**
   * Busca cualquier matrícula del colegio (aunque se haya olvidado marcarla como traslado)
   * por documento, nombre, código de estudiante o código de matrícula.
   */
  async searchEnrollments(
    filters: { search?: string; academicYearId?: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, filters.academicYearId, 'ANY'),
    ]);

    if (coordinatorGroupIds !== null && coordinatorGroupIds.length === 0) {
      return [];
    }

    const q = filters.search?.trim();
    const enrollments = await prisma.enrollment.findMany({
      where: {
        deletedAt: null,
        ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        ...(coordinatorGroupIds !== null ? { academicGroupId: { in: coordinatorGroupIds } } : {}),
        ...(allowedCampuses !== null
          ? { academicGroup: { campusId: { in: allowedCampuses } } }
          : {}),
        ...(q
          ? {
              OR: [
                { enrollmentCode: { contains: q } },
                { student: { documentNumber: { contains: q } } },
                { student: { firstName: { contains: q } } },
                { student: { lastName: { contains: q } } },
                { student: { secondLastName: { contains: q } } },
                { student: { studentCode: { contains: q } } },
              ],
            }
          : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            studentCode: true,
            documentType: true,
            documentNumber: true,
            firstName: true,
            middleName: true,
            lastName: true,
            secondLastName: true,
          },
        },
        academicYear: { select: { id: true, yearCode: true, name: true, status: true } },
        academicGroup: {
          include: {
            campus: { select: { id: true, name: true } },
            shift: { select: { id: true, name: true, simatCode: true } },
            gradeLevel: {
              select: {
                id: true,
                code: true,
                name: true,
                educationLevel: true,
                simatGradeCode: true,
                sortOrder: true,
              },
            },
          },
        },
      },
      orderBy: [{ academicYear: { yearCode: 'desc' } }, { student: { lastName: 'asc' } }],
      take: 40,
    });

    const metaMap = await getEnrollmentsTransferMetaMap(
      prisma,
      enrollments.map((e) => e.id),
    );

    return enrollments.map((e) => {
      const meta = metaMap.get(e.id);
      return {
        enrollmentId: e.id,
        enrollmentCode: e.enrollmentCode,
        status: e.status,
        academicYearId: e.academicYear.id,
        yearCode: e.academicYear.yearCode,
        yearName: e.academicYear.name,
        campusName: e.academicGroup.campus.name,
        shiftName: e.academicGroup.shift.name,
        gradeName: e.academicGroup.gradeLevel.name,
        groupLabel: formatAcademicGroupShortLabel(e.academicGroup),
        pickerLabel: `${e.academicYear.yearCode} · ${e.academicGroup.campus.name} · ${e.academicGroup.gradeLevel.name} (${formatAcademicGroupShortLabel(e.academicGroup)}) · ${e.status}`,
        student: {
          id: e.student.id,
          studentCode: e.student.studentCode,
          documentType: e.student.documentType,
          documentNumber: e.student.documentNumber,
          fullName: buildStudentFullName(e.student),
        },
        isTransferStudent: meta?.isTransferStudent ?? false,
        entryPeriodNumber: meta?.entryPeriodNumber ?? null,
        transferGradesStatus: meta?.transferGradesStatus ?? 'NOT_APPLICABLE',
        previousInstitution: e.previousInstitution ?? meta?.previousInstitution ?? null,
      };
    });
  }

  /**
   * Devuelve la matriz completa de periodos (checkeados vs desmarcados) y asignaturas
   * con notas actuales, definitivas acumuladas, escala y conteo de datos docentes por periodo.
   */
  async getEnrollmentTransferMatrix(enrollmentId: string, actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const enrollment = await prisma.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      include: {
        student: {
          select: {
            id: true,
            studentCode: true,
            documentType: true,
            documentNumber: true,
            firstName: true,
            middleName: true,
            lastName: true,
            secondLastName: true,
          },
        },
        academicYear: {
          select: { id: true, yearCode: true, name: true, status: true, isClosed: true },
        },
        academicGroup: {
          include: {
            campus: { select: { id: true, name: true } },
            shift: { select: { id: true, name: true, simatCode: true } },
            gradeLevel: {
              select: {
                id: true,
                code: true,
                name: true,
                educationLevel: true,
                simatGradeCode: true,
                sortOrder: true,
              },
            },
          },
        },
      },
    });

    if (!enrollment) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, enrollment.academicGroup.campusId);
    await this.abacService.assertCoordinatorGroupAccess(
      actor,
      enrollment.academicGroupId,
      enrollment.academicYearId,
      'ANY',
    );

    const [
      activeScale,
      transferEditSettings,
      periods,
      curriculum,
      periodGrades,
      finalGrades,
      gradeSources,
      participations,
      metaMap,
      studentEnrollments,
      attendanceCounts,
      activityCounts,
      perfCounts,
    ] = await Promise.all([
      this.getActiveScaleFull(prisma),
      this.getTransferEditSettings(prisma),
      prisma.academicPeriod.findMany({
        where: { academicYearId: enrollment.academicYearId },
        orderBy: { periodNumber: 'asc' },
      }),
      prisma.curriculumPlan.findMany({
        where: {
          academicYearId: enrollment.academicYearId,
          gradeLevelId: enrollment.academicGroup.gradeLevelId,
        },
        include: {
          subject: {
            include: { area: { select: { id: true, code: true, name: true, sortOrder: true } } },
          },
        },
      }),
      prisma.periodSubjectGrade.findMany({
        where: { enrollmentId: enrollment.id },
        include: {
          subject: {
            include: { area: { select: { id: true, code: true, name: true, sortOrder: true } } },
          },
          performanceLevel: true,
        },
      }),
      prisma.finalSubjectGrade.findMany({
        where: { enrollmentId: enrollment.id, academicYearId: enrollment.academicYearId },
        include: { performanceLevel: true },
      }),
      getPeriodGradeSourcesForEnrollment(prisma, enrollment.id),
      getEnrollmentPeriodParticipations(prisma, enrollment.id),
      getEnrollmentsTransferMetaMap(prisma, [enrollment.id]),
      prisma.enrollment.findMany({
        where: { studentId: enrollment.studentId, deletedAt: null },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true } },
          academicGroup: {
            include: {
              campus: { select: { name: true } },
              shift: { select: { name: true } },
              gradeLevel: { select: { name: true } },
            },
          },
        },
        orderBy: [{ academicYear: { yearCode: 'desc' } }],
      }),
      prisma.attendanceRecord.groupBy({
        by: ['academicPeriodId'],
        where: { enrollmentId: enrollment.id },
        _count: { id: true },
      }),
      prisma.activityScore.findMany({
        where: { enrollmentId: enrollment.id },
        select: { activity: { select: { academicPeriodId: true } } },
      }),
      prisma.learningPerformanceScore.findMany({
        where: { enrollmentId: enrollment.id },
        select: { learningPerformance: { select: { academicPeriodId: true } } },
      }),
    ]);

    const scaleMath = this.toScaleMath(activeScale);
    const perfLevelsMath = this.toPerformanceLevelsMath(activeScale);
    const levelConfig = this.resolveLevelEvaluationConfig(
      activeScale,
      enrollment.academicGroup.gradeLevel.educationLevel,
    );
    const meta = metaMap.get(enrollment.id);
    const isTransferStudent = meta?.isTransferStudent ?? false;
    const entryPeriodNumber = meta?.entryPeriodNumber ?? null;

    const attendanceByPeriod = new Map(attendanceCounts.map((a) => [a.academicPeriodId, a._count.id]));
    const activityScoresByPeriod = new Map<string, number>();
    for (const a of activityCounts) {
      const pid = a.activity.academicPeriodId;
      activityScoresByPeriod.set(pid, (activityScoresByPeriod.get(pid) ?? 0) + 1);
    }
    const perfScoresByPeriod = new Map<string, number>();
    for (const p of perfCounts) {
      const pid = p.learningPerformance.academicPeriodId;
      perfScoresByPeriod.set(pid, (perfScoresByPeriod.get(pid) ?? 0) + 1);
    }

    const teacherGradesByPeriod = new Map<string, number>();
    const transferGradesByPeriod = new Map<string, number>();
    for (const pg of periodGrades) {
      const src =
        gradeSources.get(`${pg.subjectId}::${pg.academicPeriodId}`)?.gradeSource ?? 'TEACHER';
      if (src === 'TRANSFER') {
        transferGradesByPeriod.set(
          pg.academicPeriodId,
          (transferGradesByPeriod.get(pg.academicPeriodId) ?? 0) + 1,
        );
      } else {
        teacherGradesByPeriod.set(
          pg.academicPeriodId,
          (teacherGradesByPeriod.get(pg.academicPeriodId) ?? 0) + 1,
        );
      }
    }

    const periodsPayload = periods.map((p) => {
      const explicit = participations.get(p.id);
      const isActiveInSchool = explicit
        ? explicit.isActiveInSchool
        : !(isTransferStudent && entryPeriodNumber !== null && entryPeriodNumber > p.periodNumber);
      const teacherGradesCount = teacherGradesByPeriod.get(p.id) ?? 0;
      const transferGradesCount = transferGradesByPeriod.get(p.id) ?? 0;
      const attendanceCount = attendanceByPeriod.get(p.id) ?? 0;
      const activityScoresCount = activityScoresByPeriod.get(p.id) ?? 0;
      const performanceScoresCount = perfScoresByPeriod.get(p.id) ?? 0;
      return {
        id: p.id,
        periodNumber: p.periodNumber,
        code: p.code ?? `P${p.periodNumber}`,
        name: p.name,
        weightPct: toNum(p.weightPct),
        status: p.status,
        isActiveInSchool,
        isExternalTransfer: explicit ? explicit.isExternalTransfer : !isActiveInSchool,
        teacherGradesCount,
        transferGradesCount,
        attendanceCount,
        activityScoresCount,
        performanceScoresCount,
        hasSchoolActivity:
          teacherGradesCount > 0 ||
          attendanceCount > 0 ||
          activityScoresCount > 0 ||
          performanceScoresCount > 0,
      };
    });

    // Construir lista ordenada de asignaturas (malla curricular + eventuales notas históricas fuera de malla)
    const subjectMap = new Map<
      string,
      {
        subjectId: string;
        subjectCode: string;
        subjectName: string;
        areaId: string;
        areaName: string;
        areaSortOrder: number;
        inCurriculum: boolean;
      }
    >();
    for (const cp of curriculum) {
      subjectMap.set(cp.subjectId, {
        subjectId: cp.subjectId,
        subjectCode: cp.subject.code,
        subjectName: cp.subject.name,
        areaId: cp.subject.area.id,
        areaName: cp.subject.area.name,
        areaSortOrder: cp.subject.area.sortOrder,
        inCurriculum: true,
      });
    }
    for (const pg of periodGrades) {
      if (!subjectMap.has(pg.subjectId)) {
        subjectMap.set(pg.subjectId, {
          subjectId: pg.subjectId,
          subjectCode: pg.subject.code,
          subjectName: pg.subject.name,
          areaId: pg.subject.area.id,
          areaName: pg.subject.area.name,
          areaSortOrder: pg.subject.area.sortOrder,
          inCurriculum: false,
        });
      }
    }

    const sortedSubjects = Array.from(subjectMap.values()).sort(
      (a, b) =>
        a.areaSortOrder - b.areaSortOrder ||
        a.areaName.localeCompare(b.areaName) ||
        a.subjectName.localeCompare(b.subjectName),
    );

    const periodGradeByKey = new Map(
      periodGrades.map((g) => [`${g.subjectId}::${g.academicPeriodId}`, g]),
    );
    const finalGradeBySubject = new Map(finalGrades.map((f) => [f.subjectId, f]));

    const rows = sortedSubjects.map((subj, idx) => {
      const cells: Record<
        string,
        {
          academicPeriodId: string;
          numericScore: number | null;
          finalPeriodScore: number | null;
          isQualitative: boolean;
          qualitativeCode: string | null;
          qualitativeLabel: string | null;
          gradeSource: PeriodGradeSourceCode | null;
          transferOriginNote: string | null;
          isRecovered: boolean;
          performanceLevelLabel: string | null;
        }
      > = {};

      const periodInputs: Array<{ score: number; weightPct: number }> = [];
      for (const p of periodsPayload) {
        const g = periodGradeByKey.get(`${subj.subjectId}::${p.id}`);
        const srcRow = gradeSources.get(`${subj.subjectId}::${p.id}`);
        const finalPeriodScore = g ? toNum(g.finalPeriodScore) : null;
        if (finalPeriodScore !== null) {
          periodInputs.push({ score: finalPeriodScore, weightPct: p.weightPct });
        }
        cells[p.id] = {
          academicPeriodId: p.id,
          numericScore: g ? toNum(g.numericScore) : null,
          finalPeriodScore,
          isQualitative: Boolean(g?.isQualitative),
          qualitativeCode: g?.qualitativeCode ?? null,
          qualitativeLabel: g?.qualitativeLabel ?? null,
          gradeSource: g ? (srcRow?.gradeSource ?? 'TEACHER') : null,
          transferOriginNote: srcRow?.transferOriginNote ?? null,
          isRecovered: Boolean(g?.isRecovered),
          performanceLevelLabel: g?.performanceLevel?.label ?? null,
        };
      }

      const persistedFinal = finalGradeBySubject.get(subj.subjectId);
      const computedAnnual =
        persistedFinal !== undefined
          ? toNum(persistedFinal.finalScore)
          : periodInputs.length > 0
            ? computeAnnualSubjectScore(
                periodInputs.map((pi) => ({
                  periodWeightPct: pi.weightPct,
                  finalPeriodScore: pi.score,
                })),
                null,
                scaleMath,
              ).finalScore
            : null;
      const annualLevel =
        persistedFinal?.performanceLevel ??
        (computedAnnual !== null ? resolvePerformanceLevel(computedAnnual, perfLevelsMath) : null);

      return {
        index: idx + 1,
        subjectId: subj.subjectId,
        subjectCode: subj.subjectCode,
        subjectName: subj.subjectName,
        areaId: subj.areaId,
        areaName: subj.areaName,
        inCurriculum: subj.inCurriculum,
        cells,
        finalScore: computedAnnual,
        performanceLevel: annualLevel
          ? {
              id: annualLevel.id,
              code: annualLevel.code,
              label: annualLevel.label,
              nationalLevel: annualLevel.nationalLevel ?? null,
              isPassing: annualLevel.isPassing,
              badgeColorHex: annualLevel.badgeColorHex,
            }
          : null,
        promotionStatus: persistedFinal?.promotionStatus ?? null,
      };
    });

    return {
      enrollment: {
        id: enrollment.id,
        enrollmentCode: enrollment.enrollmentCode,
        status: enrollment.status,
        academicYearId: enrollment.academicYear.id,
        yearCode: enrollment.academicYear.yearCode,
        yearName: enrollment.academicYear.name,
        campusId: enrollment.academicGroup.campus.id,
        campusName: enrollment.academicGroup.campus.name,
        shiftName: enrollment.academicGroup.shift.name,
        gradeLevelId: enrollment.academicGroup.gradeLevel.id,
        gradeName: enrollment.academicGroup.gradeLevel.name,
        educationLevel: enrollment.academicGroup.gradeLevel.educationLevel,
        groupCode: enrollment.academicGroup.code,
        groupName: enrollment.academicGroup.name,
        groupShortLabel: formatAcademicGroupShortLabel(enrollment.academicGroup),
        groupFullLabel: formatAcademicGroupLabel(enrollment.academicGroup),
        isTransferStudent,
        entryPeriodNumber,
        transferGradesStatus: meta?.transferGradesStatus ?? 'NOT_APPLICABLE',
        previousInstitution: enrollment.previousInstitution ?? meta?.previousInstitution ?? null,
        observations: enrollment.observations ?? meta?.observations ?? null,
      },
      student: {
        id: enrollment.student.id,
        studentCode: enrollment.student.studentCode,
        documentType: enrollment.student.documentType,
        documentNumber: enrollment.student.documentNumber,
        fullName: buildStudentFullName(enrollment.student),
      },
      studentEnrollments: studentEnrollments.map((se) => ({
        enrollmentId: se.id,
        enrollmentCode: se.enrollmentCode,
        status: se.status,
        yearCode: se.academicYear.yearCode,
        label: `${se.academicYear.yearCode} · ${se.academicGroup.campus.name} · ${se.academicGroup.gradeLevel.name} · ${formatAcademicGroupShortLabel(se.academicGroup)} (${se.status})`,
      })),
      scale: {
        id: activeScale.id,
        name: activeScale.name,
        minScore: scaleMath.minScore,
        maxScore: scaleMath.maxScore,
        passingScore: levelConfig.passingScoreOverride ?? scaleMath.passingScore,
        decimalPlaces: scaleMath.decimalPlaces,
        roundingMode: scaleMath.roundingMode,
        performanceLevels: perfLevelsMath,
      },
      levelEvaluation: levelConfig,
      settings: {
        allowDirectGradeEditInTransferMatrix:
          transferEditSettings.allowDirectGradeEditInTransferMatrix &&
          this.abacService.isSchoolAdmin(actor),
        allowEditClosedPeriodGrades:
          transferEditSettings.allowEditClosedPeriodGrades &&
          this.abacService.isSchoolAdmin(actor),
      },
      periods: periodsPayload,
      rows,
    };
  }

  /**
   * Guarda en transacción:
   *  1) Vigencia por periodo (checkboxes P1..Pn -> est_matricula_periodos),
   *  2) Metadatos de traslado y observaciones de matrícula,
   *  3) Notas homologadas (eva_calificaciones_periodo con grade_source = 'TRANSFER') para periodos desmarcados,
   *  4) Recálculo automático de definitivas anuales (eva_calificaciones_finales) y transfer_grades_status.
   */
  async saveEnrollmentTransferMatrix(
    enrollmentId: string,
    dto: TransferGradesSaveInput,
    actor: TenantAccessJwtPayload,
    meta: TransferAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const enrollment = await prisma.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, documentNumber: true } },
        academicYear: { select: { id: true, yearCode: true, name: true } },
        academicGroup: {
          include: {
            campus: { select: { id: true, name: true } },
            gradeLevel: { select: { id: true, name: true, educationLevel: true } },
          },
        },
      },
    });
    if (!enrollment) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, enrollment.academicGroup.campusId);
    await this.abacService.assertCoordinatorGroupAccess(
      actor,
      enrollment.academicGroupId,
      enrollment.academicYearId,
      'ANY',
    );

    const [
      activeScale,
      transferEditSettings,
      periods,
      existingParticipations,
      currentMetaMap,
      gradeSources,
    ] = await Promise.all([
      this.getActiveScaleFull(prisma),
      this.getTransferEditSettings(prisma),
      prisma.academicPeriod.findMany({
          where: { academicYearId: enrollment.academicYearId },
          orderBy: { periodNumber: 'asc' },
        }),
        getEnrollmentPeriodParticipations(prisma, enrollment.id),
        getEnrollmentsTransferMetaMap(prisma, [enrollment.id]),
        getPeriodGradeSourcesForEnrollment(prisma, enrollment.id),
      ]);

    const scaleMath = this.toScaleMath(activeScale);
    const perfLevelsMath = this.toPerformanceLevelsMath(activeScale);
    const levelConfig = this.resolveLevelEvaluationConfig(
      activeScale,
      enrollment.academicGroup.gradeLevel.educationLevel,
    );
    const effectivePassingScore = levelConfig.passingScoreOverride ?? scaleMath.passingScore;
    const isQualitativeLevel = levelConfig.evaluationMode === 'QUALITATIVE';

    const periodById = new Map(periods.map((p) => [p.id, p]));
    const currentMeta = currentMetaMap.get(enrollment.id);

    // Calcular estado efectivo de cada periodo tras aplicar dto.periodParticipations
    const nextActiveByPeriodId = new Map<string, boolean>();
    for (const p of periods) {
      const explicit = existingParticipations.get(p.id);
      const prevActive = explicit
        ? explicit.isActiveInSchool
        : !(
            (currentMeta?.isTransferStudent ?? false) &&
            currentMeta?.entryPeriodNumber !== null &&
            currentMeta?.entryPeriodNumber !== undefined &&
            currentMeta.entryPeriodNumber > p.periodNumber
          );
      nextActiveByPeriodId.set(p.id, prevActive);
    }

    const newlyDeactivatedPeriodIds: string[] = [];
    if (dto.periodParticipations && dto.periodParticipations.length > 0) {
      for (const item of dto.periodParticipations) {
        if (!periodById.has(item.academicPeriodId)) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'Uno de los periodos enviados no pertenece al año lectivo de la matrícula.',
            HttpStatus.BAD_REQUEST,
          );
        }
        const prevActive = nextActiveByPeriodId.get(item.academicPeriodId) ?? true;
        if (prevActive && !item.isActiveInSchool) {
          newlyDeactivatedPeriodIds.push(item.academicPeriodId);
        }
        nextActiveByPeriodId.set(item.academicPeriodId, item.isActiveInSchool);
      }
    }

    // Protección: advertir si se desmarca un periodo donde ya existen notas docentes o asistencias
    if (newlyDeactivatedPeriodIds.length > 0 && !dto.forceDeactivateWithTeacherData) {
      const [attCount, actCount, perfCount, existingPeriodGrades] = await Promise.all([
        prisma.attendanceRecord.groupBy({
          by: ['academicPeriodId'],
          where: {
            enrollmentId: enrollment.id,
            academicPeriodId: { in: newlyDeactivatedPeriodIds },
          },
          _count: { id: true },
        }),
        prisma.activityScore.findMany({
          where: {
            enrollmentId: enrollment.id,
            activity: { academicPeriodId: { in: newlyDeactivatedPeriodIds } },
          },
          select: { activity: { select: { academicPeriodId: true } } },
        }),
        prisma.learningPerformanceScore.findMany({
          where: {
            enrollmentId: enrollment.id,
            learningPerformance: { academicPeriodId: { in: newlyDeactivatedPeriodIds } },
          },
          select: { learningPerformance: { select: { academicPeriodId: true } } },
        }),
        prisma.periodSubjectGrade.findMany({
          where: {
            enrollmentId: enrollment.id,
            academicPeriodId: { in: newlyDeactivatedPeriodIds },
          },
          select: { subjectId: true, academicPeriodId: true },
        }),
      ]);

      const warnings: string[] = [];
      for (const pid of newlyDeactivatedPeriodIds) {
        const p = periodById.get(pid);
        const teacherGrades = existingPeriodGrades.filter(
          (g) =>
            g.academicPeriodId === pid &&
            (gradeSources.get(`${g.subjectId}::${pid}`)?.gradeSource ?? 'TEACHER') !== 'TRANSFER',
        ).length;
        const att = attCount.find((a) => a.academicPeriodId === pid)?._count.id ?? 0;
        const acts = actCount.filter((a) => a.activity.academicPeriodId === pid).length;
        const perfs = perfCount.filter((a) => a.learningPerformance.academicPeriodId === pid).length;
        if (teacherGrades > 0 || att > 0 || acts > 0 || perfs > 0) {
          warnings.push(
            `${p?.name ?? pid}: ${teacherGrades} nota(s) docente(s), ${att} asistencia(s), ${acts + perfs} valoración(es) parciales`,
          );
        }
      }

      if (warnings.length > 0) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Existen registros docentes previos en los periodos que intentas desmarcar (${warnings.join('; ')}). Confirma explícitamente si deseas desactivar esos periodos para ocultarlos de los listados.`,
          HttpStatus.CONFLICT,
          warnings.map((w) => ({ field: 'periodParticipations', message: w })),
        );
      }
    }

    // Validar notas de transferencia antes de la transacción
    const gradesInput = dto.grades ?? [];
    for (let i = 0; i < gradesInput.length; i += 1) {
      const entry = gradesInput[i];
      const period = periodById.get(entry.academicPeriodId);
      if (!period) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Uno de los periodos de calificación no pertenece al año lectivo.',
          HttpStatus.BAD_REQUEST,
        );
      }
      const isPeriodActiveInSchool = nextActiveByPeriodId.get(entry.academicPeriodId) ?? true;
      const canDirectEditActivePeriod =
        transferEditSettings.allowDirectGradeEditInTransferMatrix &&
        this.abacService.isSchoolAdmin(actor);
      if (isPeriodActiveInSchool && !canDirectEditActivePeriod) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El periodo "${period.name}" está chequeado como cursado en el colegio. Solo el Administrador del Colegio puede editarlo directamente si está activa la opción en Configuración Global del Colegio.`,
          HttpStatus.BAD_REQUEST,
          [{ field: `grades.${i}.academicPeriodId`, message: 'Periodo cursado en el colegio.' }],
        );
      }
      if (!entry.clearGrade) {
        if (isQualitativeLevel) {
          if (entry.qualitativeCode) {
            const found = levelConfig.qualitativeScale.find(
              (q) => q.code.toUpperCase() === entry.qualitativeCode!.trim().toUpperCase(),
            );
            if (!found) {
              throw new DomainException(
                ErrorCode.VALIDATION_ERROR,
                `Código cualitativo "${entry.qualitativeCode}" inválido para el nivel ${enrollment.academicGroup.gradeLevel.educationLevel}.`,
                HttpStatus.BAD_REQUEST,
              );
            }
          }
        } else if (entry.numericScore !== null && entry.numericScore !== undefined) {
          if (entry.numericScore < scaleMath.minScore || entry.numericScore > scaleMath.maxScore) {
            throw new DomainException(
              ErrorCode.VALIDATION_ERROR,
              `La nota ${entry.numericScore} está fuera del rango institucional (${scaleMath.minScore} – ${scaleMath.maxScore}).`,
              HttpStatus.BAD_REQUEST,
              [
                {
                  field: `grades.${i}.numericScore`,
                  message: `Debe estar entre ${scaleMath.minScore} y ${scaleMath.maxScore}.`,
                },
              ],
            );
          }
        }
      }
    }

    const effectivePrevInst =
      dto.previousInstitution !== undefined
        ? dto.previousInstitution?.trim() || null
        : enrollment.previousInstitution ?? null;
    const effectiveObservations =
      dto.observations !== undefined ? dto.observations?.trim() || null : enrollment.observations ?? null;

    const uncheckedPeriodsList = periods.filter((p) => !(nextActiveByPeriodId.get(p.id) ?? true));
    const firstActiveAfterUnchecked = periods.find(
      (p) =>
        (nextActiveByPeriodId.get(p.id) ?? true) &&
        uncheckedPeriodsList.some((u) => u.periodNumber < p.periodNumber),
    );
    const inferredIsTransfer =
      dto.isTransferStudent !== undefined
        ? dto.isTransferStudent
        : Boolean(currentMeta?.isTransferStudent) ||
          uncheckedPeriodsList.length > 0 ||
          gradesInput.some((g) => !(nextActiveByPeriodId.get(g.academicPeriodId) ?? true));
    const inferredEntryPeriod =
      dto.entryPeriodNumber !== undefined
        ? dto.entryPeriodNumber
        : firstActiveAfterUnchecked
          ? firstActiveAfterUnchecked.periodNumber
          : uncheckedPeriodsList.length === 0
            ? null
            : (currentMeta?.entryPeriodNumber ?? null);

    let savedGradesCount = 0;
    let clearedGradesCount = 0;
    const touchedSubjectIds = new Set<string>();

    await prisma.$transaction(async (tx) => {
      // 1. Persistir vigencia de periodos en est_matricula_periodos
      for (const p of periods) {
        const isActiveInSchool = nextActiveByPeriodId.get(p.id) ?? true;
        const isExternalTransfer = !isActiveInSchool;
        const rowId = randomUUID();
        await tx.$executeRaw`
          INSERT INTO est_matricula_periodos (
            id, enrollment_id, academic_period_id,
            is_active_in_school, is_external_transfer, origin_institution,
            updated_by_id, created_at, updated_at
          ) VALUES (
            ${rowId}, ${enrollment.id}, ${p.id},
            ${isActiveInSchool ? 1 : 0}, ${isExternalTransfer ? 1 : 0},
            ${isExternalTransfer ? effectivePrevInst : null},
            ${actor.sub}, NOW(3), NOW(3)
          )
          ON DUPLICATE KEY UPDATE
            is_active_in_school = VALUES(is_active_in_school),
            is_external_transfer = VALUES(is_external_transfer),
            origin_institution = VALUES(origin_institution),
            updated_by_id = VALUES(updated_by_id),
            updated_at = NOW(3)
        `;
      }

      // 2. Actualizar previousInstitution y observations en est_matriculas
      await tx.enrollment.update({
        where: { id: enrollment.id },
        data: {
          previousInstitution: effectivePrevInst,
          observations: effectiveObservations,
        },
      });

      // 3. Guardar o limpiar notas homologadas en eva_calificaciones_periodo
      const originNote = effectivePrevInst
        ? `Homologado por traslado desde ${effectivePrevInst}`.slice(0, 255)
        : 'Homologado por traslado de otra institución';

      let directSchoolGradesCount = 0;
      for (const entry of gradesInput) {
        const period = periodById.get(entry.academicPeriodId)!;
        const isPeriodActiveInSchool = nextActiveByPeriodId.get(entry.academicPeriodId) ?? true;
        const shouldClear =
          Boolean(entry.clearGrade) ||
          (isQualitativeLevel
            ? !entry.qualitativeCode || entry.qualitativeCode.trim().length === 0
            : entry.numericScore === null || entry.numericScore === undefined);

        if (shouldClear) {
          const existing = await tx.periodSubjectGrade.findUnique({
            where: {
              enrollmentId_subjectId_academicPeriodId: {
                enrollmentId: enrollment.id,
                subjectId: entry.subjectId,
                academicPeriodId: entry.academicPeriodId,
              },
            },
            select: { id: true },
          });
          if (existing) {
            await tx.periodSubjectGrade.delete({ where: { id: existing.id } });
            clearedGradesCount += 1;
            touchedSubjectIds.add(entry.subjectId);
          }
          continue;
        }

        let numericScore = 0;
        let isQualitative = false;
        let qualitativeCode: string | null = null;
        let qualitativeLabel: string | null = null;
        let levelId: string | null = null;

        if (isQualitativeLevel && entry.qualitativeCode) {
          const qualItem = levelConfig.qualitativeScale.find(
            (q) => q.code.toUpperCase() === entry.qualitativeCode!.trim().toUpperCase(),
          )!;
          numericScore = roundScore(
            qualItem.numericEquivalent,
            scaleMath.decimalPlaces,
            scaleMath.roundingMode,
          );
          isQualitative = true;
          qualitativeCode = qualItem.code;
          qualitativeLabel = qualItem.label;
          const level =
            perfLevelsMath.find((l) => l.nationalLevel === qualItem.nationalLevel) ??
            resolvePerformanceLevel(numericScore, perfLevelsMath);
          levelId = level?.id ?? null;
        } else {
          numericScore = roundScore(
            entry.numericScore!,
            scaleMath.decimalPlaces,
            scaleMath.roundingMode,
          );
          const level = resolvePerformanceLevel(numericScore, perfLevelsMath);
          levelId = level?.id ?? null;
          if (levelConfig.evaluationMode === 'MIXED' && levelConfig.qualitativeScale.length > 0) {
            const qMatch =
              (level?.nationalLevel
                ? levelConfig.qualitativeScale.find((q) => q.nationalLevel === level.nationalLevel)
                : null) ?? levelConfig.qualitativeScale[0];
            if (qMatch) {
              qualitativeCode = qMatch.code;
              qualitativeLabel = qMatch.label;
            }
          }
        }

        const upserted = await tx.periodSubjectGrade.upsert({
          where: {
            enrollmentId_subjectId_academicPeriodId: {
              enrollmentId: enrollment.id,
              subjectId: entry.subjectId,
              academicPeriodId: entry.academicPeriodId,
            },
          },
          update: {
            numericScore,
            recoveryScore: null,
            recoveryDate: null,
            recoveryObservation: null,
            isRecovered: false,
            finalPeriodScore: numericScore,
            performanceLevelId: levelId,
            isQualitative,
            qualitativeCode,
            qualitativeLabel,
            isLocked: period.status === 'CLOSED',
            closedModifyReason:
              period.status === 'CLOSED'
                ? isPeriodActiveInSchool
                  ? 'Edición directa administrativa desde Traslados y Notas por Periodo'
                  : `Homologación de traslado (${effectivePrevInst || 'otra institución'})`
                : null,
            closedModifiedById: period.status === 'CLOSED' ? actor.sub : null,
          },
          create: {
            enrollmentId: enrollment.id,
            subjectId: entry.subjectId,
            academicPeriodId: entry.academicPeriodId,
            teacherAssignmentId: null,
            numericScore,
            recoveryScore: null,
            isRecovered: false,
            finalPeriodScore: numericScore,
            performanceLevelId: levelId,
            isQualitative,
            qualitativeCode,
            qualitativeLabel,
            absencesCount: 0,
            absenceAlert: false,
            isLocked: period.status === 'CLOSED',
            closedModifyReason:
              period.status === 'CLOSED'
                ? isPeriodActiveInSchool
                  ? 'Edición directa administrativa desde Traslados y Notas por Periodo'
                  : `Homologación de traslado (${effectivePrevInst || 'otra institución'})`
                : null,
            closedModifiedById: period.status === 'CLOSED' ? actor.sub : null,
          },
        });

        if (isPeriodActiveInSchool) {
          directSchoolGradesCount += 1;
          await tx.$executeRaw`
            UPDATE eva_calificaciones_periodo
            SET grade_source = 'TEACHER', transfer_origin_note = NULL, updated_at = NOW(3)
            WHERE id = ${upserted.id}
          `;
        } else {
          await tx.$executeRaw`
            UPDATE eva_calificaciones_periodo
            SET grade_source = 'TRANSFER', transfer_origin_note = ${originNote}, updated_at = NOW(3)
            WHERE id = ${upserted.id}
          `;
        }

        savedGradesCount += 1;
        touchedSubjectIds.add(entry.subjectId);
      }
      void directSchoolGradesCount;

      // 4. Recalcular eva_calificaciones_finales para las asignaturas modificadas
      for (const subjectId of touchedSubjectIds) {
        const subjectPeriodGrades = await tx.periodSubjectGrade.findMany({
          where: {
            enrollmentId: enrollment.id,
            subjectId,
            academicPeriod: { academicYearId: enrollment.academicYearId },
          },
          include: { academicPeriod: { select: { weightPct: true } } },
        });

        if (subjectPeriodGrades.length === 0) {
          await tx.finalSubjectGrade.deleteMany({
            where: {
              enrollmentId: enrollment.id,
              subjectId,
              academicYearId: enrollment.academicYearId,
            },
          });
          continue;
        }

        const existingFinal = await tx.finalSubjectGrade.findUnique({
          where: {
            enrollmentId_subjectId_academicYearId: {
              enrollmentId: enrollment.id,
              subjectId,
              academicYearId: enrollment.academicYearId,
            },
          },
        });

        const yearEndRecovery =
          existingFinal?.yearEndRecovery !== null && existingFinal?.yearEndRecovery !== undefined
            ? toNum(existingFinal.yearEndRecovery)
            : null;

        const annualCalc = computeAnnualSubjectScore(
          subjectPeriodGrades.map((g) => ({
            finalPeriodScore: toNum(g.finalPeriodScore),
            periodWeightPct: toNum(g.academicPeriod.weightPct),
          })),
          yearEndRecovery,
          { ...scaleMath, passingScore: effectivePassingScore },
        );

        const accumulated = annualCalc.accumulatedScore;
        const finalScore = annualCalc.finalScore;
        const level = resolvePerformanceLevel(finalScore, perfLevelsMath);
        const totalAbsences = subjectPeriodGrades.reduce((acc, g) => acc + (g.absencesCount ?? 0), 0);
        const isPassed = annualCalc.isPassed;
        const promotionStatus = resolveAnnualPromotionStatus(
          isPassed,
          activeScale.enableYearEndRecovery,
          yearEndRecovery,
        );

        await tx.finalSubjectGrade.upsert({
          where: {
            enrollmentId_subjectId_academicYearId: {
              enrollmentId: enrollment.id,
              subjectId,
              academicYearId: enrollment.academicYearId,
            },
          },
          update: {
            accumulatedScore: accumulated,
            finalScore,
            performanceLevelId: level?.id ?? null,
            totalAbsences,
            isPassed,
            promotionStatus,
          },
          create: {
            enrollmentId: enrollment.id,
            subjectId,
            academicYearId: enrollment.academicYearId,
            accumulatedScore: accumulated,
            finalScore,
            performanceLevelId: level?.id ?? null,
            totalAbsences,
            isPassed,
            promotionStatus,
          },
        });
      }

      // 5. Recalcular transfer_grades_status en est_matriculas
      const curriculumCount = await tx.curriculumPlan.count({
        where: {
          academicYearId: enrollment.academicYearId,
          gradeLevelId: enrollment.academicGroup.gradeLevelId,
        },
      });
      const uncheckedPeriodIds = uncheckedPeriodsList.map((p) => p.id);
      let nextStatus: TransferGradesStatusCode = 'NOT_APPLICABLE';
      if (uncheckedPeriodIds.length === 0) {
        nextStatus = inferredIsTransfer ? 'COMPLETED' : 'NOT_APPLICABLE';
      } else {
        const filledCount = await tx.periodSubjectGrade.count({
          where: {
            enrollmentId: enrollment.id,
            academicPeriodId: { in: uncheckedPeriodIds },
          },
        });
        const expectedCount = uncheckedPeriodIds.length * curriculumCount;
        if (filledCount === 0) {
          nextStatus = 'PENDING';
        } else if (expectedCount > 0 && filledCount < expectedCount) {
          nextStatus = 'PARTIAL';
        } else {
          nextStatus = 'COMPLETED';
        }
      }

      await tx.$executeRaw`
        UPDATE est_matriculas
        SET
          is_transfer_student = ${inferredIsTransfer ? 1 : 0},
          entry_period_number = ${inferredEntryPeriod},
          transfer_grades_status = ${nextStatus},
          updated_at = NOW(3)
        WHERE id = ${enrollment.id}
      `;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TRANSFER_GRADES_UPDATED',
      entityType: 'ENROLLMENT',
      entityId: enrollment.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        isTransferStudent: inferredIsTransfer,
        entryPeriodNumber: inferredEntryPeriod,
        previousInstitution: effectivePrevInst,
        uncheckedPeriods: uncheckedPeriodsList.map((p) => p.periodNumber),
        savedGradesCount,
        clearedGradesCount,
      },
    });

    return this.getEnrollmentTransferMatrix(enrollment.id, actor);
  }
}
