import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma as TenantPrisma, PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import { ErrorCode, type GradingProfileCode } from '@cincod/shared-types';
import {
  compareSimatGroups,
  formatAcademicGroupLabel,
  resolveInstitutionalSettings,
  type AcademicPeriodCreateInput,
  type AcademicPeriodGenerateInput,
  type AcademicPeriodStatusChangeInput,
  type AcademicPeriodUpdateInput,
  type AchievementIndicatorCreateInput,
  type AchievementIndicatorUpdateInput,
  type ActivityScoresBatchInput,
  type BehaviorGradesBulkInput,
  type EvaluationComponentCreateInput,
  type EvaluationComponentUpdateInput,
  type GradeActivityCreateInput,
  type GradeActivityUpdateInput,
  type GradingScaleCreateInput,
  type GradingScaleUpdateInput,
  type PartialAssessmentCreateInput,
  type PartialAssessmentUpdateInput,
  type PartialGradesBulkInput,
  type PerformanceLevelCreateInput,
  type PerformanceLevelUpdateInput,
  type PeriodGradesBatchInput,
  type PeriodRecoveryUpsertInput,
  type SieeConfigPutInput,
  type SieeScalesPutInput,
  type YearEndRecoveryUpsertInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  getExcludedEnrollmentIdsForPeriod,
  getTransferProtectedGradeKeys,
} from '../enrollments/enrollment-period-scope.helper';
import {
  computeActivitiesPeriodScore,
  computeAnnualSubjectScore,
  computeFinalPeriodScore,
  computePeriodWindowStatus,
  computeRecoveryWindowStatus,
  resolveAnnualPromotionStatus,
  resolvePerformanceLevel,
  roundScore,
  toNum,
  validatePerformanceScaleRanges,
  type EvaluationComponentMath,
  type PerformanceLevelMath,
  type RoundingModeValue,
  type ScaleMathConfig,
} from './grading-5d.math';
import { PerformanceOnlyService } from './performance-only.service';
import { ComponentCascadeService } from './component-cascade.service';
import { PeriodRecoveryService } from './period-recovery.service';
import { SieePresetService } from './siee-preset.service';
import { GradingStrategyFactory } from './strategies/grading-strategy.factory';

export interface RequestAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

type PrismaLike = TenantPrismaClient | TenantPrisma.TransactionClient;

@Injectable()
export class Grading5dService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly abacService: AbacService,
    private readonly periodRecoveryService: PeriodRecoveryService,
    private readonly strategyFactory: GradingStrategyFactory,
    private readonly sieePresetService: SieePresetService,
    private readonly performanceOnlyService: PerformanceOnlyService,
    private readonly componentCascadeService: ComponentCascadeService,
  ) {}

  private getCurrentTenantGradingCapabilities() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    return {
      gradingProfile: (tenant.gradingProfile ?? 'PERFORMANCE_ONLY') as GradingProfileCode,
      allowAttendance: tenant.allowAttendance ?? true,
      allowBehaviorModule: tenant.allowBehaviorModule ?? true,
      allowPiarAdjustments: tenant.allowPiarAdjustments ?? true,
      allowQualitativeLevels: tenant.allowQualitativeLevels ?? true,
      allowLessonPlans: tenant.allowLessonPlans ?? false,
      allowOnlineAssessments: tenant.allowOnlineAssessments ?? true,
    };
  }

  private async getInstitutionalGradingSettings() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const cfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    return resolveInstitutionalSettings(cfg?.normativeRulesJson, cfg?.normativePresetCode);
  }

  private async getClosedPeriodPolicy(): Promise<{
    minReasonLength: number;
    allowClosedPeriodEdit: boolean;
  }> {
    const settings = await this.getInstitutionalGradingSettings();
    return {
      minReasonLength: settings.closedPeriodJustificationMinLength,
      allowClosedPeriodEdit: settings.allowEditClosedPeriodGrades,
    };
  }

  // ===========================================================================
  // HELPERS DE SERIALIZACIÓN Y ESCALA ACTIVA
  // ===========================================================================

  private serializeScale(scale: {
    id: string;
    academicYearId?: string | null;
    name: string;
    minScore: unknown;
    maxScore: unknown;
    passingScore: unknown;
    decimalPlaces: number;
    roundingMode: RoundingModeValue;
    evaluationModel: 'DIRECT_PERIOD_GRADE' | 'WEIGHTED_COMPONENTS' | 'ACHIEVEMENT_INDICATORS';
    periodsCount: number;
    maxAbsencePercent?: unknown;
    allowPartialWeights?: boolean;
    allowTeacherComponentOverride?: boolean;
    annualExamMode?: 'DISABLED' | 'WEIGHTED_ANNUAL' | 'RECOVERY_ONLY';
    annualExamWeightPct?: unknown;
    enableBehaviorGrading?: boolean;
    enablePeriodRecovery: boolean;
    periodRecoveryRule?: 'CAP_AT_MIN_PASSING' | 'REPLACE_IF_HIGHER' | 'AVERAGE';
    showRecoveryBadgeOnReport?: boolean;
    enableYearEndRecovery: boolean;
    maxFailedAreasToPromote: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    performanceLevels?: Array<{
      id: string;
      scaleConfigId: string;
      nationalLevel?: 'SUPERIOR' | 'ALTO' | 'BASICO' | 'BAJO' | null;
      code: string;
      label: string;
      minScore: unknown;
      maxScore: unknown;
      isPassing: boolean;
      badgeColorHex: string;
      sortOrder: number;
    }>;
    evaluationComponents?: Array<{
      id: string;
      scaleConfigId: string;
      schemeId?: string | null;
      code: string;
      name: string;
      weightPct: unknown;
      isPeriodExam?: boolean;
      colorHex?: string | null;
      sortOrder: number;
    }>;
  }) {
    const performanceLevels = (scale.performanceLevels ?? [])
      .map((l) => ({
        id: l.id,
        scaleConfigId: l.scaleConfigId,
        nationalLevel: l.nationalLevel ?? null,
        code: l.code,
        label: l.label,
        minScore: toNum(l.minScore),
        maxScore: toNum(l.maxScore),
        isPassing: l.isPassing,
        badgeColorHex: l.badgeColorHex,
        sortOrder: l.sortOrder,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const evaluationComponents = (scale.evaluationComponents ?? [])
      .map((c) => ({
        id: c.id,
        scaleConfigId: c.scaleConfigId,
        schemeId: c.schemeId ?? null,
        code: c.code,
        name: c.name,
        weightPct: toNum(c.weightPct),
        isPeriodExam: Boolean(c.isPeriodExam),
        colorHex: c.colorHex ?? null,
        sortOrder: c.sortOrder,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const componentsTotalWeightPct = Number(
      evaluationComponents.reduce((acc, c) => acc + c.weightPct, 0).toFixed(2),
    );

    return {
      id: scale.id,
      academicYearId: scale.academicYearId ?? null,
      name: scale.name,
      minScore: toNum(scale.minScore),
      maxScore: toNum(scale.maxScore),
      passingScore: toNum(scale.passingScore),
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode,
      evaluationModel: scale.evaluationModel,
      periodsCount: scale.periodsCount,
      maxAbsencePercent:
        scale.maxAbsencePercent !== undefined ? toNum(scale.maxAbsencePercent) : 25,
      allowPartialWeights: Boolean(scale.allowPartialWeights),
      allowTeacherComponentOverride: Boolean(scale.allowTeacherComponentOverride),
      annualExamMode: scale.annualExamMode ?? 'DISABLED',
      annualExamWeightPct:
        scale.annualExamWeightPct !== undefined ? toNum(scale.annualExamWeightPct) : 0,
      enableBehaviorGrading: scale.enableBehaviorGrading ?? true,
      enablePeriodRecovery: scale.enablePeriodRecovery,
      periodRecoveryRule: scale.periodRecoveryRule ?? 'CAP_AT_MIN_PASSING',
      showRecoveryBadgeOnReport: scale.showRecoveryBadgeOnReport ?? true,
      enableYearEndRecovery: scale.enableYearEndRecovery,
      maxFailedAreasToPromote: scale.maxFailedAreasToPromote,
      isActive: scale.isActive,
      createdAt: scale.createdAt.toISOString(),
      updatedAt: scale.updatedAt.toISOString(),
      performanceLevels,
      evaluationComponents,
      componentsTotalWeightPct,
    };
  }

  private async getActiveScaleFull(prisma: PrismaLike) {
    const scale =
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await prisma.gradingScaleConfig.findFirst({
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { createdAt: 'asc' },
      }));

    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No existe una escala de evaluación 5D configurada en la institución.',
        HttpStatus.NOT_FOUND,
      );
    }

    return this.serializeScale(scale);
  }

  private toScaleMath(scale: ReturnType<Grading5dService['serializeScale']>): ScaleMathConfig {
    return {
      minScore: scale.minScore,
      maxScore: scale.maxScore,
      passingScore: scale.passingScore,
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode,
      evaluationModel: scale.evaluationModel,
      enablePeriodRecovery: scale.enablePeriodRecovery,
      periodRecoveryRule: scale.periodRecoveryRule,
      allowPartialWeights: scale.allowPartialWeights,
      allowTeacherComponentOverride: scale.allowTeacherComponentOverride,
      annualExamMode: scale.annualExamMode,
      annualExamWeightPct: scale.annualExamWeightPct,
      maxAbsencePercent: scale.maxAbsencePercent,
      enableBehaviorGrading: scale.enableBehaviorGrading,
      showRecoveryBadgeOnReport: scale.showRecoveryBadgeOnReport,
      enableYearEndRecovery: scale.enableYearEndRecovery,
      maxFailedAreasToPromote: scale.maxFailedAreasToPromote,
    };
  }

  private assertScoreInScaleRange(
    score: number,
    scale: ScaleMathConfig,
    fieldPath: string,
    label = 'La calificación',
  ) {
    if (score < scale.minScore - 1e-6 || score > scale.maxScore + 1e-6) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `${label} (${score}) debe estar dentro de la escala institucional [${scale.minScore} – ${scale.maxScore}].`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: fieldPath,
            message: `Debe estar entre ${scale.minScore} y ${scale.maxScore}.`,
          },
        ],
      );
    }
  }

  private serializePeriod(
    period: {
      id: string;
      academicYearId: string;
      periodNumber: number;
      code?: string | null;
      name: string;
      weightPct: unknown;
      startsAt: Date;
      endsAt: Date;
      gradeEntryOpensAt: Date;
      gradeEntryClosesAt: Date;
      recoveryOpensAt?: Date | null;
      recoveryClosesAt?: Date | null;
      status: 'UPCOMING' | 'OPEN' | 'CLOSED';
      closedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
      academicYear?: { id: string; yearCode: number; name: string; isCurrent: boolean; isClosed: boolean };
      _count?: {
        indicators: number;
        activities: number;
        periodGrades: number;
        attendance: number;
      };
    },
    now = new Date(),
  ) {
    const windowStatus = computePeriodWindowStatus(period, now);
    const recoveryWindowStatus = computeRecoveryWindowStatus(period, now);
    return {
      id: period.id,
      academicYearId: period.academicYearId,
      periodNumber: period.periodNumber,
      code: period.code ?? `P${period.periodNumber}`,
      name: period.name,
      weightPct: toNum(period.weightPct),
      startsAt: period.startsAt.toISOString(),
      endsAt: period.endsAt.toISOString(),
      gradeEntryOpensAt: period.gradeEntryOpensAt.toISOString(),
      gradeEntryClosesAt: period.gradeEntryClosesAt.toISOString(),
      recoveryOpensAt: period.recoveryOpensAt ? period.recoveryOpensAt.toISOString() : null,
      recoveryClosesAt: period.recoveryClosesAt ? period.recoveryClosesAt.toISOString() : null,
      status: period.status,
      closedAt: period.closedAt ? period.closedAt.toISOString() : null,
      windowStatus,
      isTeacherWindowOpen: windowStatus === 'WINDOW_OPEN',
      recoveryWindowStatus,
      isRecoveryWindowOpen: recoveryWindowStatus === 'WINDOW_OPEN',
      academicYear: period.academicYear ?? undefined,
      counts: period._count ?? undefined,
      createdAt: period.createdAt.toISOString(),
      updatedAt: period.updatedAt.toISOString(),
    };
  }

  // ===========================================================================
  // 1. CONTEXTO DE TRABAJO PARA /admin Y /docente (RESPETA ABAC-01 Y ABAC-04)
  // ===========================================================================

  async getWorkspaceContext(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, undefined, 'ACADEMIC'),
    ]);
    const isGlobalReader = this.abacService.hasGlobalGradesReadRole(actor);
    const isManager = this.abacService.isAcademicManager(actor);

    // Regla de visibilidad de años lectivos en planillas:
    // - Docentes: únicamente el año VIGENTE (sin FINALIZADO ni INSCRIPCION).
    // - Admin / Coordinadores / Lectores: VIGENTE (predeterminado) + FINALIZADO para correcciones históricas (sin INSCRIPCION).
    const allowedYearWhere = isGlobalReader
      ? { deletedAt: null, status: { in: ['VIGENTE' as const, 'FINALIZADO' as const] } }
      : { deletedAt: null, status: 'VIGENTE' as const, isClosed: false };

    const [activeScale, yearsRaw, periodsRaw] = await Promise.all([
      this.getActiveScaleFull(prisma),
      prisma.academicYear.findMany({
        where: allowedYearWhere,
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
        select: {
          id: true,
          yearCode: true,
          name: true,
          status: true,
          startsAt: true,
          endsAt: true,
          isCurrent: true,
          isClosed: true,
        },
      }),
      prisma.academicPeriod.findMany({
        where: { academicYear: allowedYearWhere },
        include: {
          academicYear: {
            select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
          },
          _count: {
            select: { indicators: true, activities: true, periodGrades: true, attendance: true },
          },
        },
        orderBy: [{ academicYear: { yearCode: 'desc' } }, { periodNumber: 'asc' }],
      }),
    ]);

    // Garantizar que el año VIGENTE aparezca siempre primero en el listado
    const years = [...yearsRaw].sort((a, b) => {
      const aVig = a.status === 'VIGENTE' || a.isCurrent ? 1 : 0;
      const bVig = b.status === 'VIGENTE' || b.isCurrent ? 1 : 0;
      if (aVig !== bVig) return bVig - aVig;
      return b.yearCode - a.yearCode;
    });

    const now = new Date();
    const instSettings = await this.getInstitutionalGradingSettings();
    const periods = periodsRaw.map((p) => this.serializePeriod(p, now));
    const inactiveCatalogCodes = (
      await prisma.groupCatalog.findMany({
        where: { isActive: false },
        select: { code: true },
      })
    ).map((c) => c.code);
    const inactiveCatalogSet = new Set(inactiveCatalogCodes);
    const activeGroupScopeWhere = {
      deletedAt: null,
      academicYear: allowedYearWhere,
      ...(isGlobalReader
        ? {}
        : {
            isActive: true,
            campus: { deletedAt: null, isActive: true },
            shift: { isActive: true },
            gradeLevel: { deletedAt: null, isActive: true },
            ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
          }),
      ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
      ...(coordinatorGroupIds !== null ? { id: { in: coordinatorGroupIds } } : {}),
    };

    if (isGlobalReader) {
      const [groupsRaw, subjects, assignments] = await Promise.all([
        prisma.academicGroup.findMany({
          where: activeGroupScopeWhere,
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
            campus: { select: { id: true, code: true, name: true, isMain: true, isActive: true } },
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
            homeroomTeacher: {
              include: {
                user: { select: { id: true, firstName: true, lastName: true, email: true } },
              },
            },
          },
          orderBy: [
            { academicYear: { yearCode: 'desc' } },
            { gradeLevel: { sortOrder: 'asc' } },
            { code: 'asc' },
          ],
        }),
        prisma.subject.findMany({
          where: { deletedAt: null, isActive: true },
          include: { area: { select: { id: true, code: true, name: true, sortOrder: true } } },
          orderBy: [{ area: { sortOrder: 'asc' } }, { name: 'asc' }],
        }),
        prisma.teacherAssignment.findMany({
          where: {
            isActive: true,
            academicGroup: activeGroupScopeWhere,
          },
          include: {
            teacher: {
              include: {
                user: { select: { id: true, firstName: true, lastName: true, email: true } },
              },
            },
            academicGroup: {
              include: {
                academicYear: { select: { id: true, yearCode: true, name: true } },
                campus: {
                  select: { id: true, code: true, name: true, isMain: true, isActive: true },
                },
                shift: {
                  select: { id: true, code: true, name: true, simatCode: true, isActive: true },
                },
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
            subject: {
              include: { area: { select: { id: true, code: true, name: true } } },
            },
          },
          orderBy: [
            { academicGroup: { gradeLevel: { sortOrder: 'asc' } } },
            { academicGroup: { code: 'asc' } },
            { subject: { name: 'asc' } },
          ],
        }),
      ]);

      const groups = groupsRaw
        .map((g) => ({ ...g, catalogActive: !inactiveCatalogSet.has(g.code) }))
        .sort(compareSimatGroups);
      assignments.sort((a, b) => {
        const groupCmp = compareSimatGroups(a.academicGroup, b.academicGroup);
        if (groupCmp !== 0) return groupCmp;
        return a.subject.name.localeCompare(b.subject.name, 'es', {
          numeric: true,
          sensitivity: 'base',
        });
      });

      const capabilities = this.getCurrentTenantGradingCapabilities();
      return {
        mode: isManager ? 'MANAGER' : 'READER',
        gradingProfile: capabilities.gradingProfile,
        capabilities,
        periodClosingAlertDays: instSettings.periodClosingAlertDays,
        defaultRecoveryWindowDays: instSettings.defaultRecoveryWindowDays,
        canManageConfig: actor.permissions.includes('grading_config:manage'),
        canManagePeriods: actor.permissions.includes('periods:manage'),
        canModifyClosed: actor.permissions.includes('grades:modify_closed'),
        activeScale,
        years,
        periods,
        groups,
        homeroomGroups: [],
        subjects,
        assignments,
      };
    }

    // Modo DOCENTE (ABAC-01 estricto)
    const capabilities = this.getCurrentTenantGradingCapabilities();
    const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
    if (!teacherProfile || !teacherProfile.isActive) {
      return {
        mode: 'TEACHER',
        gradingProfile: capabilities.gradingProfile,
        capabilities,
        periodClosingAlertDays: instSettings.periodClosingAlertDays,
        defaultRecoveryWindowDays: instSettings.defaultRecoveryWindowDays,
        hasTeacherProfile: false,
        canManageConfig: false,
        canManagePeriods: false,
        canModifyClosed: actor.permissions.includes('grades:modify_closed'),
        activeScale,
        years,
        periods,
        groups: [],
        homeroomGroups: [],
        subjects: [],
        assignments: [],
      };
    }

    const [assignments, homeroomGroups] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacherProfile.id,
          isActive: true,
          academicGroup: activeGroupScopeWhere,
        },
        include: {
          teacher: {
            include: {
              user: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
          },
          academicGroup: {
            include: {
              academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
              campus: {
                select: { id: true, code: true, name: true, isMain: true, isActive: true },
              },
              shift: {
                select: { id: true, code: true, name: true, simatCode: true, isActive: true },
              },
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
          subject: {
            include: { area: { select: { id: true, code: true, name: true, sortOrder: true } } },
          },
        },
        orderBy: [
          { academicGroup: { gradeLevel: { sortOrder: 'asc' } } },
          { academicGroup: { code: 'asc' } },
          { subject: { name: 'asc' } },
        ],
      }),
      prisma.academicGroup.findMany({
        where: {
          homeroomTeacherId: teacherProfile.id,
          ...activeGroupScopeWhere,
        },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
          campus: {
            select: { id: true, code: true, name: true, isMain: true, isActive: true },
          },
          shift: {
            select: { id: true, code: true, name: true, simatCode: true, isActive: true },
          },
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
        orderBy: [{ gradeLevel: { sortOrder: 'asc' } }, { code: 'asc' }],
      }),
    ]);

    assignments.sort((a, b) => {
      const groupCmp = compareSimatGroups(a.academicGroup, b.academicGroup);
      if (groupCmp !== 0) return groupCmp;
      return a.subject.name.localeCompare(b.subject.name, 'es', {
        numeric: true,
        sensitivity: 'base',
      });
    });
    homeroomGroups.sort(compareSimatGroups);

    const groupMap = new Map<string, (typeof assignments)[number]['academicGroup']>();
    const subjectMap = new Map<string, (typeof assignments)[number]['subject']>();
    for (const a of assignments) {
      groupMap.set(a.academicGroup.id, a.academicGroup);
      subjectMap.set(a.subject.id, a.subject);
    }
    for (const hg of homeroomGroups) {
      if (!groupMap.has(hg.id)) {
        groupMap.set(hg.id, hg);
      }
    }

    return {
      mode: 'TEACHER',
      gradingProfile: capabilities.gradingProfile,
      capabilities,
      periodClosingAlertDays: instSettings.periodClosingAlertDays,
      defaultRecoveryWindowDays: instSettings.defaultRecoveryWindowDays,
      hasTeacherProfile: true,
      teacherProfile,
      canManageConfig: false,
      canManagePeriods: false,
      canModifyClosed: actor.permissions.includes('grades:modify_closed'),
      activeScale,
      years,
      periods,
      groups: Array.from(groupMap.values()).sort(compareSimatGroups),
      homeroomGroups,
      subjects: Array.from(subjectMap.values()),
      assignments,
    };
  }

  // ===========================================================================
  // 2. ESCALA 5D (eva_escalas_5d), DESEMPEÑOS Y COMPONENTES
  // ===========================================================================

  async listScales() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scales = await prisma.gradingScaleConfig.findMany({
      include: {
        performanceLevels: { orderBy: { sortOrder: 'asc' } },
        evaluationComponents: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });
    return scales.map((s) => this.serializeScale(s));
  }

  async getActiveScale() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return this.getActiveScaleFull(prisma);
  }

  async createScale(
    dto: GradingScaleCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const created = await prisma.$transaction(async (tx) => {
      if (dto.isActive) {
        await tx.gradingScaleConfig.updateMany({
          where: { isActive: true },
          data: { isActive: false },
        });
      }
      return tx.gradingScaleConfig.create({
        data: {
          academicYearId: dto.academicYearId ?? null,
          name: dto.name,
          minScore: dto.minScore,
          maxScore: dto.maxScore,
          passingScore: dto.passingScore,
          decimalPlaces: dto.decimalPlaces,
          roundingMode: dto.roundingMode,
          evaluationModel: dto.evaluationModel,
          periodsCount: dto.periodsCount,
          maxAbsencePercent: dto.maxAbsencePercent ?? 25,
          allowPartialWeights: dto.allowPartialWeights ?? false,
          enableBehaviorGrading: dto.enableBehaviorGrading ?? true,
          enablePeriodRecovery: dto.enablePeriodRecovery,
          periodRecoveryRule: dto.periodRecoveryRule ?? 'CAP_AT_MIN_PASSING',
          showRecoveryBadgeOnReport: dto.showRecoveryBadgeOnReport ?? true,
          enableYearEndRecovery: dto.enableYearEndRecovery,
          maxFailedAreasToPromote: dto.maxFailedAreasToPromote,
          isActive: dto.isActive,
        },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADING_SCALE_CREATED',
      entityType: 'GradingScaleConfig',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return this.serializeScale(created);
  }

  async updateScale(
    id: string,
    dto: GradingScaleUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradingScaleConfig.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Escala de evaluación 5D no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const nextMin = dto.minScore ?? toNum(existing.minScore);
    const nextMax = dto.maxScore ?? toNum(existing.maxScore);
    const nextPass = dto.passingScore ?? toNum(existing.passingScore);

    if (nextMax <= nextMin) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La nota máxima debe ser mayor que la nota mínima.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'maxScore', message: 'Debe ser mayor que la nota mínima.' }],
      );
    }
    if (nextPass < nextMin || nextPass > nextMax) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La nota aprobatoria debe estar dentro del rango [mínima, máxima].',
        HttpStatus.BAD_REQUEST,
        [{ field: 'passingScore', message: 'Debe estar dentro del rango configurado.' }],
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (dto.isActive === true) {
        await tx.gradingScaleConfig.updateMany({
          where: { isActive: true, id: { not: id } },
          data: { isActive: false },
        });
      }
      return tx.gradingScaleConfig.update({
        where: { id },
        data: {
          ...(dto.academicYearId !== undefined ? { academicYearId: dto.academicYearId } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.minScore !== undefined ? { minScore: dto.minScore } : {}),
          ...(dto.maxScore !== undefined ? { maxScore: dto.maxScore } : {}),
          ...(dto.passingScore !== undefined ? { passingScore: dto.passingScore } : {}),
          ...(dto.decimalPlaces !== undefined ? { decimalPlaces: dto.decimalPlaces } : {}),
          ...(dto.roundingMode !== undefined ? { roundingMode: dto.roundingMode } : {}),
          ...(dto.evaluationModel !== undefined ? { evaluationModel: dto.evaluationModel } : {}),
          ...(dto.periodsCount !== undefined ? { periodsCount: dto.periodsCount } : {}),
          ...(dto.maxAbsencePercent !== undefined
            ? { maxAbsencePercent: dto.maxAbsencePercent }
            : {}),
          ...(dto.allowPartialWeights !== undefined
            ? { allowPartialWeights: dto.allowPartialWeights }
            : {}),
          ...(dto.enableBehaviorGrading !== undefined
            ? { enableBehaviorGrading: dto.enableBehaviorGrading }
            : {}),
          ...(dto.enablePeriodRecovery !== undefined
            ? { enablePeriodRecovery: dto.enablePeriodRecovery }
            : {}),
          ...(dto.periodRecoveryRule !== undefined
            ? { periodRecoveryRule: dto.periodRecoveryRule }
            : {}),
          ...(dto.showRecoveryBadgeOnReport !== undefined
            ? { showRecoveryBadgeOnReport: dto.showRecoveryBadgeOnReport }
            : {}),
          ...(dto.enableYearEndRecovery !== undefined
            ? { enableYearEndRecovery: dto.enableYearEndRecovery }
            : {}),
          ...(dto.maxFailedAreasToPromote !== undefined
            ? { maxFailedAreasToPromote: dto.maxFailedAreasToPromote }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADING_SCALE_UPDATED',
      entityType: 'GradingScaleConfig',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return this.serializeScale(updated);
  }

  async activateScale(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    return this.updateScale(id, { isActive: true }, actor, meta);
  }

  // --- Niveles de desempeño (eva_desempenos_5d) ---

  private async validatePerformanceLevelRange(
    prisma: PrismaLike,
    scaleConfigId: string,
    minScore: number,
    maxScore: number,
    excludeId?: string,
  ) {
    const scale = await prisma.gradingScaleConfig.findUnique({
      where: { id: scaleConfigId },
      include: { performanceLevels: true },
    });
    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Escala de evaluación 5D no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const scaleMin = toNum(scale.minScore);
    const scaleMax = toNum(scale.maxScore);
    if (minScore < scaleMin - 1e-6 || maxScore > scaleMax + 1e-6) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El rango [${minScore} – ${maxScore}] debe estar contenido dentro de la escala [${scaleMin} – ${scaleMax}].`,
        HttpStatus.BAD_REQUEST,
        [{ field: 'minScore', message: `Debe estar entre ${scaleMin} y ${scaleMax}.` }],
      );
    }

    for (const lvl of scale.performanceLevels) {
      if (excludeId && lvl.id === excludeId) continue;
      const lMin = toNum(lvl.minScore);
      const lMax = toNum(lvl.maxScore);
      const overlaps = minScore <= lMax - 1e-6 && maxScore >= lMin + 1e-6;
      const exactTouchSame = Math.abs(minScore - lMax) < 1e-6 || Math.abs(maxScore - lMin) < 1e-6;
      if (overlaps || exactTouchSame) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El rango [${minScore} – ${maxScore}] se solapa con el nivel "${lvl.label}" [${lMin} – ${lMax}]. Ajusta los límites (ej. 3.99 y 4.00).`,
          HttpStatus.CONFLICT,
          [{ field: 'minScore', message: `Se solapa con ${lvl.code} (${lMin}–${lMax}).` }],
        );
      }
    }
  }

  async createPerformanceLevel(
    dto: PerformanceLevelCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.validatePerformanceLevelRange(prisma, dto.scaleConfigId, dto.minScore, dto.maxScore);

    const dup = await prisma.performanceLevel.findUnique({
      where: { scaleConfigId_code: { scaleConfigId: dto.scaleConfigId, code: dto.code } },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un nivel de desempeño con código "${dto.code}" en esta escala.`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: 'Código duplicado en esta escala.' }],
      );
    }

    const created = await prisma.performanceLevel.create({
      data: {
        scaleConfigId: dto.scaleConfigId,
        nationalLevel: dto.nationalLevel ?? null,
        code: dto.code,
        label: dto.label,
        minScore: dto.minScore,
        maxScore: dto.maxScore,
        isPassing: dto.isPassing,
        badgeColorHex: dto.badgeColorHex,
        sortOrder: dto.sortOrder,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PERFORMANCE_LEVEL_CREATED',
      entityType: 'PerformanceLevel',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return {
      ...created,
      minScore: toNum(created.minScore),
      maxScore: toNum(created.maxScore),
    };
  }

  async updatePerformanceLevel(
    id: string,
    dto: PerformanceLevelUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.performanceLevel.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Nivel de desempeño no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const nextMin = dto.minScore ?? toNum(existing.minScore);
    const nextMax = dto.maxScore ?? toNum(existing.maxScore);
    if (nextMax < nextMin) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La nota máxima del nivel debe ser mayor o igual a la nota mínima.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'maxScore', message: 'Debe ser mayor o igual a la mínima.' }],
      );
    }

    await this.validatePerformanceLevelRange(prisma, existing.scaleConfigId, nextMin, nextMax, id);

    if (dto.code && dto.code !== existing.code) {
      const dup = await prisma.performanceLevel.findUnique({
        where: { scaleConfigId_code: { scaleConfigId: existing.scaleConfigId, code: dto.code } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe un nivel con código "${dto.code}" en esta escala.`,
          HttpStatus.CONFLICT,
          [{ field: 'code', message: 'Código duplicado en esta escala.' }],
        );
      }
    }

    const updated = await prisma.performanceLevel.update({
      where: { id },
      data: {
        ...(dto.nationalLevel !== undefined ? { nationalLevel: dto.nationalLevel } : {}),
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.label !== undefined ? { label: dto.label } : {}),
        ...(dto.minScore !== undefined ? { minScore: dto.minScore } : {}),
        ...(dto.maxScore !== undefined ? { maxScore: dto.maxScore } : {}),
        ...(dto.isPassing !== undefined ? { isPassing: dto.isPassing } : {}),
        ...(dto.badgeColorHex !== undefined ? { badgeColorHex: dto.badgeColorHex } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PERFORMANCE_LEVEL_UPDATED',
      entityType: 'PerformanceLevel',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return {
      ...updated,
      minScore: toNum(updated.minScore),
      maxScore: toNum(updated.maxScore),
    };
  }

  async deletePerformanceLevel(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.performanceLevel.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Nivel de desempeño no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await prisma.performanceLevel.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PERFORMANCE_LEVEL_DELETED',
      entityType: 'PerformanceLevel',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { deleted: true, id };
  }

  // --- Componentes de evaluación 5D (eva_componentes_5d) ---

  private async validateComponentsTotalWeight(
    prisma: PrismaLike,
    scaleConfigId: string,
    nextWeightPct: number,
    excludeId?: string,
  ) {
    const comps = await prisma.evaluationComponent.findMany({
      where: { scaleConfigId },
      select: { id: true, weightPct: true },
    });
    const currentOtherSum = comps
      .filter((c) => c.id !== excludeId)
      .reduce((acc, c) => acc + toNum(c.weightPct), 0);

    if (currentOtherSum + nextWeightPct > 100.001) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La suma de porcentajes de componentes (${(currentOtherSum + nextWeightPct).toFixed(2)}%) supera el 100%. Disponible: ${Math.max(0, 100 - currentOtherSum).toFixed(2)}%.`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'weightPct',
            message: `Máximo disponible: ${Math.max(0, 100 - currentOtherSum).toFixed(2)}%.`,
          },
        ],
      );
    }
  }

  async createEvaluationComponent(
    dto: EvaluationComponentCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scale = await prisma.gradingScaleConfig.findUnique({ where: { id: dto.scaleConfigId } });
    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Escala de evaluación 5D no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const globalScheme = await this.componentCascadeService.ensureGlobalScheme(
      prisma,
      dto.scaleConfigId,
    );
    const dup = await prisma.evaluationComponent.findFirst({
      where: { schemeId: globalScheme.id, code: dto.code },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un componente con código "${dto.code}" en esta escala.`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: 'Código duplicado en esta escala.' }],
      );
    }

    await this.validateComponentsTotalWeight(prisma, dto.scaleConfigId, dto.weightPct);

    const created = await prisma.evaluationComponent.create({
      data: {
        scaleConfigId: dto.scaleConfigId,
        schemeId: globalScheme.id,
        code: dto.code,
        name: dto.name,
        weightPct: dto.weightPct,
        sortOrder: dto.sortOrder,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'EVALUATION_COMPONENT_CREATED',
      entityType: 'EvaluationComponent',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return { ...created, weightPct: toNum(created.weightPct) };
  }

  async updateEvaluationComponent(
    id: string,
    dto: EvaluationComponentUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.evaluationComponent.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Componente de evaluación no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (dto.code && dto.code !== existing.code) {
      const dup = await prisma.evaluationComponent.findFirst({
        where: {
          scaleConfigId: existing.scaleConfigId,
          schemeId: existing.schemeId,
          code: dto.code,
          id: { not: id },
        },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe un componente con código "${dto.code}" en esta escala.`,
          HttpStatus.CONFLICT,
          [{ field: 'code', message: 'Código duplicado en esta escala.' }],
        );
      }
    }

    if (dto.weightPct !== undefined) {
      await this.validateComponentsTotalWeight(prisma, existing.scaleConfigId, dto.weightPct, id);
    }

    const updated = await prisma.evaluationComponent.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.weightPct !== undefined ? { weightPct: dto.weightPct } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'EVALUATION_COMPONENT_UPDATED',
      entityType: 'EvaluationComponent',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return { ...updated, weightPct: toNum(updated.weightPct) };
  }

  async deleteEvaluationComponent(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.evaluationComponent.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Componente de evaluación no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await prisma.evaluationComponent.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'EVALUATION_COMPONENT_DELETED',
      entityType: 'EvaluationComponent',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { deleted: true, id };
  }

  // ===========================================================================
  // 3. PERIODOS ACADÉMICOS Y VENTANAS ABAC-02 / ABAC-03 (eva_periodos)
  // ===========================================================================

  async listPeriods(academicYearId?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const periods = await prisma.academicPeriod.findMany({
      where: academicYearId ? { academicYearId } : undefined,
      include: {
        academicYear: {
          select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
        },
        _count: {
          select: { indicators: true, activities: true, periodGrades: true, attendance: true },
        },
      },
      orderBy: [{ academicYear: { yearCode: 'desc' } }, { periodNumber: 'asc' }],
    });
    const now = new Date();
    return periods.map((p) => this.serializePeriod(p, now));
  }

  private async validatePeriodsTotalWeight(
    prisma: PrismaLike,
    academicYearId: string,
    nextWeightPct: number,
    excludeId?: string,
  ) {
    const periods = await prisma.academicPeriod.findMany({
      where: { academicYearId },
      select: { id: true, weightPct: true },
    });
    const otherSum = periods
      .filter((p) => p.id !== excludeId)
      .reduce((acc, p) => acc + toNum(p.weightPct), 0);

    if (otherSum + nextWeightPct > 100.001) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La suma de pesos de periodos del año lectivo (${(otherSum + nextWeightPct).toFixed(2)}%) supera el 100%. Disponible: ${Math.max(0, 100 - otherSum).toFixed(2)}%.`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'weightPct',
            message: `Máximo disponible: ${Math.max(0, 100 - otherSum).toFixed(2)}%.`,
          },
        ],
      );
    }
  }

  async createPeriod(
    dto: AcademicPeriodCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const year = await prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, deletedAt: null },
    });
    if (!year) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Año lectivo no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const [activeScale, existingYearPeriodsCount] = await Promise.all([
      this.getActiveScaleFull(prisma),
      prisma.academicPeriod.count({ where: { academicYearId: dto.academicYearId } }),
    ]);
    const maxPeriods = Math.max(1, activeScale.periodsCount || 4);
    if (existingYearPeriodsCount >= maxPeriods) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año lectivo ${year.name} ya completó el máximo de ${maxPeriods} periodo(s) configurados. Para agregar otro periodo, amplía primero la cantidad en Configuración Global o elimina uno existente.`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'periodNumber',
            message: `Límite alcanzado: ${existingYearPeriodsCount}/${maxPeriods} periodos configurados.`,
          },
        ],
      );
    }
    if (dto.periodNumber > maxPeriods) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El número de periodo (#${dto.periodNumber}) excede la cantidad máxima de ${maxPeriods} periodo(s) configurados para la institución.`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'periodNumber',
            message: `Debe estar entre 1 y ${maxPeriods}.`,
          },
        ],
      );
    }

    const dup = await prisma.academicPeriod.findUnique({
      where: {
        academicYearId_periodNumber: {
          academicYearId: dto.academicYearId,
          periodNumber: dto.periodNumber,
        },
      },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe el periodo #${dto.periodNumber} para el año lectivo ${year.name}.`,
        HttpStatus.CONFLICT,
        [{ field: 'periodNumber', message: 'Número de periodo duplicado en este año.' }],
      );
    }

    await this.validatePeriodsTotalWeight(prisma, dto.academicYearId, dto.weightPct);

    const instSettings = await this.getInstitutionalGradingSettings();
    const defaultRecDays = instSettings.defaultRecoveryWindowDays ?? 7;

    const created = await prisma.academicPeriod.create({
      data: {
        academicYearId: dto.academicYearId,
        periodNumber: dto.periodNumber,
        code: dto.code?.trim() || `P${dto.periodNumber}`,
        name: dto.name,
        weightPct: dto.weightPct,
        startsAt: new Date(dto.startsAt),
        endsAt: new Date(dto.endsAt),
        gradeEntryOpensAt: new Date(dto.gradeEntryOpensAt),
        gradeEntryClosesAt: new Date(dto.gradeEntryClosesAt),
        recoveryOpensAt: dto.recoveryOpensAt ? new Date(dto.recoveryOpensAt) : new Date(dto.gradeEntryOpensAt),
        recoveryClosesAt: dto.recoveryClosesAt
          ? new Date(dto.recoveryClosesAt)
          : new Date(new Date(dto.gradeEntryClosesAt).getTime() + defaultRecDays * 24 * 60 * 60 * 1000),
        status: dto.status ?? 'UPCOMING',
        closedAt: dto.status === 'CLOSED' ? new Date() : null,
      },
      include: {
        academicYear: {
          select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
        },
        _count: {
          select: { indicators: true, activities: true, periodGrades: true, attendance: true },
        },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_PERIOD_CREATED',
      entityType: 'AcademicPeriod',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return this.serializePeriod(created);
  }

  async generatePeriodsForYear(
    dto: AcademicPeriodGenerateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const year = await prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, deletedAt: null },
    });
    if (!year) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Año lectivo no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const existingCount = await prisma.academicPeriod.count({
      where: { academicYearId: year.id },
    });
    if (existingCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El año lectivo ${year.name} ya tiene ${existingCount} periodo(s) creado(s). Edítalos individualmente o elimínalos antes de regenerar.`,
        HttpStatus.CONFLICT,
      );
    }

    const [activeScale, instSettings] = await Promise.all([
      this.getActiveScaleFull(prisma),
      this.getInstitutionalGradingSettings(),
    ]);
    const defaultRecDays = instSettings.defaultRecoveryWindowDays ?? 7;
    const count = dto.periodsCount ?? activeScale.periodsCount;
    const totalMs = Math.max(1000 * 60 * 60 * 24 * count, year.endsAt.getTime() - year.startsAt.getTime());
    const sliceMs = Math.floor(totalMs / count);
    const baseWeight = Math.floor((100 / count) * 100) / 100;
    const now = new Date();

    const createdPeriods = await prisma.$transaction(async (tx) => {
      const rows = [];
      for (let i = 0; i < count; i += 1) {
        const startsAt = new Date(year.startsAt.getTime() + sliceMs * i);
        const endsAt =
          i === count - 1
            ? new Date(year.endsAt.getTime())
            : new Date(year.startsAt.getTime() + sliceMs * (i + 1) - 1000);
        const weightPct =
          i === count - 1
            ? Number((100 - baseWeight * (count - 1)).toFixed(2))
            : baseWeight;

        const isFirstOpen = i === 0 && dto.openFirstPeriod !== false;
        let gradeEntryOpensAt = new Date(startsAt.getTime());
        let gradeEntryClosesAt = new Date(endsAt.getTime());

        if (isFirstOpen) {
          if (now < gradeEntryOpensAt) {
            gradeEntryOpensAt = new Date(now.getTime() - 60 * 60 * 1000);
          }
          if (now > gradeEntryClosesAt) {
            gradeEntryClosesAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
          }
        }

        const p = await tx.academicPeriod.create({
          data: {
            academicYearId: year.id,
            periodNumber: i + 1,
            code: `P${i + 1}`,
            name: `Periodo ${i + 1}`,
            weightPct,
            startsAt,
            endsAt,
            gradeEntryOpensAt,
            gradeEntryClosesAt,
            recoveryOpensAt: gradeEntryOpensAt,
            recoveryClosesAt: new Date(gradeEntryClosesAt.getTime() + defaultRecDays * 24 * 60 * 60 * 1000),
            status: isFirstOpen ? 'OPEN' : 'UPCOMING',
          },
          include: {
            academicYear: {
              select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
            },
            _count: {
              select: { indicators: true, activities: true, periodGrades: true, attendance: true },
            },
          },
        });
        rows.push(p);
      }
      return rows;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_PERIODS_GENERATED',
      entityType: 'AcademicYear',
      entityId: year.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        academicYearId: year.id,
        count,
        periodIds: createdPeriods.map((p) => p.id),
      },
    });

    if (dto.openFirstPeriod !== false && createdPeriods[0]) {
      await this.notificationsService.notifyRoles(['TEACHER'], {
        category: 'GRADING_PERIOD',
        severity: 'INFO',
        title: `Periodo habilitado: ${createdPeriods[0].name} (${year.yearCode})`,
        message: `La ventana de digitación de calificaciones 5D para ${createdPeriods[0].name} ya se encuentra abierta.`,
        targetUrl: '/docente?section=grades',
        entityType: 'AcademicPeriod',
        entityId: createdPeriods[0].id,
      });
    }

    return createdPeriods.map((p) => this.serializePeriod(p, now));
  }

  async updatePeriod(
    id: string,
    dto: AcademicPeriodUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicPeriod.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (dto.periodNumber !== undefined && dto.periodNumber !== existing.periodNumber) {
      const dup = await prisma.academicPeriod.findUnique({
        where: {
          academicYearId_periodNumber: {
            academicYearId: existing.academicYearId,
            periodNumber: dto.periodNumber,
          },
        },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe el periodo #${dto.periodNumber} en este año lectivo.`,
          HttpStatus.CONFLICT,
          [{ field: 'periodNumber', message: 'Número de periodo duplicado.' }],
        );
      }
    }

    if (dto.weightPct !== undefined) {
      await this.validatePeriodsTotalWeight(prisma, existing.academicYearId, dto.weightPct, id);
    }

    const nextStartsAt = dto.startsAt ? new Date(dto.startsAt) : existing.startsAt;
    const nextEndsAt = dto.endsAt ? new Date(dto.endsAt) : existing.endsAt;
    const nextOpensAt = dto.gradeEntryOpensAt
      ? new Date(dto.gradeEntryOpensAt)
      : existing.gradeEntryOpensAt;
    const nextClosesAt = dto.gradeEntryClosesAt
      ? new Date(dto.gradeEntryClosesAt)
      : existing.gradeEntryClosesAt;

    if (nextEndsAt <= nextStartsAt) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La fecha de cierre del periodo debe ser posterior al inicio.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'endsAt', message: 'Debe ser posterior a la fecha de inicio.' }],
      );
    }
    if (nextClosesAt <= nextOpensAt) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El cierre de ventana de digitación debe ser posterior a la apertura.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'gradeEntryClosesAt', message: 'Debe ser posterior a la apertura.' }],
      );
    }

    const nextRecoveryOpensAt =
      dto.recoveryOpensAt !== undefined
        ? dto.recoveryOpensAt
          ? new Date(dto.recoveryOpensAt)
          : null
        : existing.recoveryOpensAt;
    const nextRecoveryClosesAt =
      dto.recoveryClosesAt !== undefined
        ? dto.recoveryClosesAt
          ? new Date(dto.recoveryClosesAt)
          : null
        : existing.recoveryClosesAt;

    if (nextRecoveryOpensAt && nextRecoveryClosesAt && nextRecoveryClosesAt <= nextRecoveryOpensAt) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El cierre de ventana de nivelaciones debe ser posterior a su apertura.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'recoveryClosesAt', message: 'Debe ser posterior a la apertura de nivelaciones.' }],
      );
    }

    const updated = await prisma.academicPeriod.update({
      where: { id },
      data: {
        ...(dto.periodNumber !== undefined ? { periodNumber: dto.periodNumber } : {}),
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.weightPct !== undefined ? { weightPct: dto.weightPct } : {}),
        startsAt: nextStartsAt,
        endsAt: nextEndsAt,
        gradeEntryOpensAt: nextOpensAt,
        gradeEntryClosesAt: nextClosesAt,
        recoveryOpensAt: nextRecoveryOpensAt,
        recoveryClosesAt: nextRecoveryClosesAt,
        ...(dto.status !== undefined
          ? {
              status: dto.status,
              closedAt: dto.status === 'CLOSED' ? existing.closedAt ?? new Date() : null,
            }
          : {}),
      },
      include: {
        academicYear: {
          select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
        },
        _count: {
          select: { indicators: true, activities: true, periodGrades: true, attendance: true },
        },
      },
    });

    if (dto.status === 'CLOSED' && existing.status !== 'CLOSED') {
      await prisma.periodSubjectGrade.updateMany({
        where: { academicPeriodId: id },
        data: { isLocked: true },
      });
      await this.recalculateFinalsForPeriod(prisma, id, existing.academicYearId);
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_PERIOD_UPDATED',
      entityType: 'AcademicPeriod',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return this.serializePeriod(updated);
  }

  async changePeriodStatus(
    id: string,
    dto: AcademicPeriodStatusChangeInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicPeriod.findUnique({
      where: { id },
      include: { academicYear: true },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const nextOpensAt = dto.gradeEntryOpensAt
      ? new Date(dto.gradeEntryOpensAt)
      : existing.gradeEntryOpensAt;
    const nextClosesAt = dto.gradeEntryClosesAt
      ? new Date(dto.gradeEntryClosesAt)
      : existing.gradeEntryClosesAt;

    if (nextClosesAt <= nextOpensAt) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La fecha de cierre de ventana debe ser posterior a la apertura.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const { updated, lockedCount, recalculatedCount } = await prisma.$transaction(async (tx) => {
      const updatedPeriod = await tx.academicPeriod.update({
        where: { id },
        data: {
          status: dto.status,
          gradeEntryOpensAt: nextOpensAt,
          gradeEntryClosesAt: nextClosesAt,
          ...(dto.recoveryOpensAt !== undefined
            ? { recoveryOpensAt: dto.recoveryOpensAt ? new Date(dto.recoveryOpensAt) : null }
            : {}),
          ...(dto.recoveryClosesAt !== undefined
            ? { recoveryClosesAt: dto.recoveryClosesAt ? new Date(dto.recoveryClosesAt) : null }
            : {}),
          closedAt: dto.status === 'CLOSED' ? new Date() : null,
        },
        include: {
          academicYear: {
            select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
          },
          _count: {
            select: { indicators: true, activities: true, periodGrades: true, attendance: true },
          },
        },
      });

      let locked = 0;
      let recalc = 0;

      if (dto.status === 'CLOSED') {
        const res = await tx.periodSubjectGrade.updateMany({
          where: { academicPeriodId: id },
          data: { isLocked: true },
        });
        locked = res.count;
        recalc = await this.recalculateFinalsForPeriod(tx, id, existing.academicYearId);
      } else if (dto.status === 'OPEN' && existing.status === 'CLOSED') {
        const res = await tx.periodSubjectGrade.updateMany({
          where: { academicPeriodId: id },
          data: { isLocked: false },
        });
        locked = res.count;
      }

      return { updated: updatedPeriod, lockedCount: locked, recalculatedCount: recalc };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action:
        dto.status === 'CLOSED'
          ? 'ACADEMIC_PERIOD_CLOSED'
          : dto.status === 'OPEN'
            ? 'ACADEMIC_PERIOD_OPENED'
            : 'ACADEMIC_PERIOD_STATUS_CHANGED',
      entityType: 'AcademicPeriod',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: { status: existing.status, closedAt: existing.closedAt },
      after: {
        status: updated.status,
        closedAt: updated.closedAt,
        reason: dto.reason ?? null,
        lockedCount,
        recalculatedCount,
      },
    });

    if (dto.status === 'OPEN') {
      await this.notificationsService.notifyRoles(['TEACHER'], {
        category: 'GRADING_PERIOD',
        severity: 'INFO',
        title: `Ventana 5D abierta: ${updated.name}`,
        message: `Ya puedes registrar actividades y calificaciones para ${updated.name} (${existing.academicYear.name}) hasta ${nextClosesAt.toLocaleString('es-CO')}.`,
        targetUrl: '/docente?section=grades',
        entityType: 'AcademicPeriod',
        entityId: updated.id,
      });
    } else if (dto.status === 'CLOSED') {
      await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'TEACHER'], {
        category: 'GRADING_PERIOD',
        severity: 'WARNING',
        title: `Periodo cerrado e inmutable: ${updated.name}`,
        message: `Se cerraron y bloquearon ${lockedCount} calificaciones (ABAC-03) y se recalcularon ${recalculatedCount} definitivas acumuladas.`,
        targetUrl: '/admin?section=GRADING_PERIODS',
        entityType: 'AcademicPeriod',
        entityId: updated.id,
      });
    }

    return {
      period: this.serializePeriod(updated),
      lockedCount,
      recalculatedCount,
    };
  }

  async deletePeriod(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicPeriod.findUnique({
      where: { id },
      include: {
        _count: {
          select: { activities: true, periodGrades: true, attendance: true },
        },
      },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (
      existing._count.periodGrades > 0 ||
      existing._count.activities > 0 ||
      existing._count.attendance > 0
    ) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'No se puede eliminar un periodo que ya contiene calificaciones, actividades o registros de asistencia.',
        HttpStatus.CONFLICT,
      );
    }

    await prisma.academicPeriod.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_PERIOD_DELETED',
      entityType: 'AcademicPeriod',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { deleted: true, id };
  }

  // ===========================================================================
  // 4. LOGROS E INDICADORES (eva_logros)
  // ===========================================================================

  async listIndicators(
    filters: { academicPeriodId?: string; subjectId?: string; academicYearId?: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const isGlobalReader = this.abacService.hasGlobalGradesReadRole(actor);

    let allowedSubjectIds: string[] | undefined;
    if (!isGlobalReader) {
      const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (!teacherProfile || !teacherProfile.isActive) {
        return [];
      }
      const loads = await prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacherProfile.id,
          isActive: true,
          academicGroup: {
            deletedAt: null,
            ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
          },
        },
        select: { subjectId: true },
        distinct: ['subjectId'],
      });
      allowedSubjectIds = loads.map((l) => l.subjectId);
      if (filters.subjectId && !allowedSubjectIds.includes(filters.subjectId)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'No tienes carga docente en esta asignatura para consultar sus logros (ABAC-01).',
          HttpStatus.FORBIDDEN,
        );
      }
      if (allowedSubjectIds.length === 0) return [];
    }

    return prisma.achievementIndicator.findMany({
      where: {
        ...(filters.academicPeriodId ? { academicPeriodId: filters.academicPeriodId } : {}),
        ...(filters.subjectId
          ? { subjectId: filters.subjectId }
          : allowedSubjectIds
            ? { subjectId: { in: allowedSubjectIds } }
            : {}),
        ...(filters.academicYearId
          ? { academicPeriod: { academicYearId: filters.academicYearId } }
          : {}),
      },
      include: {
        academicPeriod: {
          select: { id: true, periodNumber: true, name: true, status: true, academicYearId: true },
        },
        subject: {
          select: {
            id: true,
            code: true,
            name: true,
            area: { select: { id: true, code: true, name: true } },
          },
        },
      },
      orderBy: [
        { academicPeriod: { periodNumber: 'asc' } },
        { subject: { name: 'asc' } },
        { code: 'asc' },
      ],
    });
  }

  async createIndicator(
    dto: AchievementIndicatorCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const period = await prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } });
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherSubjectAccess(
      actor,
      dto.subjectId,
      period.academicYearId,
      'write',
    );

    if (period.status === 'CLOSED' && !actor.permissions.includes('grades:modify_closed')) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'No se pueden agregar logros a un periodo académico cerrado (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    const dup = await prisma.achievementIndicator.findUnique({
      where: {
        academicPeriodId_subjectId_code: {
          academicPeriodId: dto.academicPeriodId,
          subjectId: dto.subjectId,
          code: dto.code,
        },
      },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe el logro con código "${dto.code}" para esta asignatura y periodo.`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: 'Código de logro duplicado en este periodo.' }],
      );
    }

    const created = await prisma.achievementIndicator.create({
      data: {
        academicPeriodId: dto.academicPeriodId,
        subjectId: dto.subjectId,
        code: dto.code,
        description: dto.description,
      },
      include: {
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        subject: { select: { id: true, code: true, name: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACHIEVEMENT_INDICATOR_CREATED',
      entityType: 'AchievementIndicator',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return created;
  }

  async updateIndicator(
    id: string,
    dto: AchievementIndicatorUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.achievementIndicator.findUnique({
      where: { id },
      include: { academicPeriod: true },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Logro no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertTeacherSubjectAccess(
      actor,
      existing.subjectId,
      existing.academicPeriod.academicYearId,
      'write',
    );

    if (
      existing.academicPeriod.status === 'CLOSED' &&
      !actor.permissions.includes('grades:modify_closed')
    ) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'No se pueden modificar logros en un periodo cerrado (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    if (dto.code && dto.code !== existing.code) {
      const dup = await prisma.achievementIndicator.findUnique({
        where: {
          academicPeriodId_subjectId_code: {
            academicPeriodId: existing.academicPeriodId,
            subjectId: existing.subjectId,
            code: dto.code,
          },
        },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe el logro "${dto.code}" para esta asignatura y periodo.`,
          HttpStatus.CONFLICT,
          [{ field: 'code', message: 'Código de logro duplicado.' }],
        );
      }
    }

    const updated = await prisma.achievementIndicator.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
      },
      include: {
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        subject: { select: { id: true, code: true, name: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACHIEVEMENT_INDICATOR_UPDATED',
      entityType: 'AchievementIndicator',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return updated;
  }

  async deleteIndicator(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.achievementIndicator.findUnique({
      where: { id },
      include: { academicPeriod: true },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Logro no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertTeacherSubjectAccess(
      actor,
      existing.subjectId,
      existing.academicPeriod.academicYearId,
      'write',
    );

    if (
      existing.academicPeriod.status === 'CLOSED' &&
      !actor.permissions.includes('grades:modify_closed')
    ) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'No se pueden eliminar logros en un periodo cerrado (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    await prisma.achievementIndicator.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACHIEVEMENT_INDICATOR_DELETED',
      entityType: 'AchievementIndicator',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { deleted: true, id };
  }

  // ===========================================================================
  // 5. ACTIVIDADES EVALUATIVAS (eva_actividades) — ABAC-01, ABAC-02, ABAC-03
  // ===========================================================================

  async listActivities(
    filters: {
      teacherAssignmentId?: string;
      academicGroupId?: string;
      subjectId?: string;
      academicPeriodId?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    if (filters.teacherAssignmentId) {
      await this.abacService.assertTeacherAssignmentAccess(
        actor,
        filters.teacherAssignmentId,
        'read',
      );
    } else if (filters.academicGroupId && filters.subjectId) {
      await this.abacService.assertTeacherLoadAccess(
        actor,
        filters.academicGroupId,
        filters.subjectId,
        'read',
      );
    } else if (!this.abacService.hasGlobalGradesReadRole(actor)) {
      const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (!teacherProfile) return [];
      const rows = await prisma.gradeActivity.findMany({
        where: {
          deletedAt: null,
          teacherAssignment: { teacherId: teacherProfile.id, isActive: true },
          ...(filters.academicPeriodId ? { academicPeriodId: filters.academicPeriodId } : {}),
        },
        include: {
          evaluationComponent: true,
          academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
          teacherAssignment: {
            include: {
              academicGroup: { select: { id: true, code: true, name: true } },
              subject: { select: { id: true, code: true, name: true } },
            },
          },
          _count: { select: { scores: true } },
        },
        orderBy: [{ createdAt: 'asc' }],
      });
      return rows.map((r) => ({ ...r, weightPct: toNum(r.weightPct) }));
    }

    const rows = await prisma.gradeActivity.findMany({
      where: {
        deletedAt: null,
        ...(filters.teacherAssignmentId
          ? { teacherAssignmentId: filters.teacherAssignmentId }
          : {}),
        ...(filters.academicPeriodId ? { academicPeriodId: filters.academicPeriodId } : {}),
        ...(filters.academicGroupId || filters.subjectId
          ? {
              teacherAssignment: {
                ...(filters.academicGroupId ? { academicGroupId: filters.academicGroupId } : {}),
                ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
              },
            }
          : {}),
      },
      include: {
        evaluationComponent: true,
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        teacherAssignment: {
          include: {
            academicGroup: { select: { id: true, code: true, name: true } },
            subject: { select: { id: true, code: true, name: true } },
          },
        },
        _count: { select: { scores: true } },
      },
      orderBy: [{ evaluationComponent: { sortOrder: 'asc' } }, { createdAt: 'asc' }],
    });

    return rows.map((r) => ({
      ...r,
      weightPct: toNum(r.weightPct),
      evaluationComponent: r.evaluationComponent
        ? { ...r.evaluationComponent, weightPct: toNum(r.evaluationComponent.weightPct) }
        : null,
    }));
  }

  async createActivity(
    dto: GradeActivityCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assignment = await this.abacService.assertTeacherAssignmentAccess(
      actor,
      dto.teacherAssignmentId,
      'write',
    );

    const period = await prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } });
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (period.academicYearId !== assignment.academicGroup.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo seleccionado no corresponde al año lectivo del grupo asignado.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const closedPolicy = await this.getClosedPeriodPolicy();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      closedModifyReason: dto.closedModifyReason,
      ...closedPolicy,
    });

    let resolvedIsPeriodExam = Boolean(dto.isPeriodExam);
    if (dto.evaluationComponentId) {
      const comp = await prisma.evaluationComponent.findUnique({
        where: { id: dto.evaluationComponentId },
      });
      if (!comp) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'Componente de evaluación 5D no encontrado.',
          HttpStatus.NOT_FOUND,
        );
      }
      if (comp.isPeriodExam) {
        resolvedIsPeriodExam = true;
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const act = await tx.gradeActivity.create({
        data: {
          teacherAssignmentId: dto.teacherAssignmentId,
          academicPeriodId: dto.academicPeriodId,
          evaluationComponentId: dto.evaluationComponentId ?? null,
          activityKind: dto.activityKind ?? 'COMPONENT_ACTIVITY',
          activityCategory: dto.activityCategory ?? (resolvedIsPeriodExam ? 'EVALUACION_PERIODO' : 'TAREA'),
          deliveryMode: dto.deliveryMode ?? 'PRESENCIAL_FISICA',
          title: dto.title,
          description: dto.description ?? null,
          evaluationCriteria: dto.evaluationCriteria ?? null,
          piarAdaptationNote: dto.piarAdaptationNote ?? null,
          externalResourceUrl: dto.externalResourceUrl?.trim() || null,
          attachmentFileId: dto.attachmentFileId ?? null,
          weightPct: dto.weightPct ?? 100,
          availableFrom: dto.availableFrom ? new Date(dto.availableFrom) : null,
          dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
          allowLateSubmission: Boolean(dto.allowLateSubmission),
          isVisibleToStudents: dto.isVisibleToStudents !== false,
          isPeriodExam: resolvedIsPeriodExam,
          orderIndex: dto.orderIndex ?? 0,
        },
      });

      if (dto.linkedPerformanceIds && dto.linkedPerformanceIds.length > 0) {
        const uniquePerfIds = Array.from(new Set(dto.linkedPerformanceIds));
        await tx.gradeActivityPerformanceLink.createMany({
          data: uniquePerfIds.map((learningPerformanceId) => ({
            activityId: act.id,
            learningPerformanceId,
          })),
          skipDuplicates: true,
        });
      }

      return tx.gradeActivity.findUniqueOrThrow({
        where: { id: act.id },
        include: {
          evaluationComponent: true,
          academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
          performanceLinks: { select: { learningPerformanceId: true } },
          attachmentFile: { select: { id: true, originalFilename: true, detectedMime: true, sizeBytes: true } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_ACTIVITY_CREATED_IN_CLOSED_PERIOD'
        : 'GRADE_ACTIVITY_CREATED',
      entityType: 'GradeActivity',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        ...created,
        closedModifyReason: windowCheck.closedModifyReason,
      },
    });

    return {
      ...created,
      weightPct: created.weightPct !== null && created.weightPct !== undefined ? toNum(created.weightPct) : null,
      linkedPerformanceIds: created.performanceLinks.map((pl) => pl.learningPerformanceId),
      evaluationComponent: created.evaluationComponent
        ? { ...created.evaluationComponent, weightPct: toNum(created.evaluationComponent.weightPct) }
        : null,
    };
  }

  async updateActivity(
    id: string,
    dto: GradeActivityUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradeActivity.findFirst({
      where: { id, deletedAt: null },
      include: { academicPeriod: true },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Actividad evaluativa no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherAssignmentAccess(actor, existing.teacherAssignmentId, 'write');
    const closedPolicy = await this.getClosedPeriodPolicy();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      existing.academicPeriod,
      { closedModifyReason: dto.closedModifyReason, ...closedPolicy },
    );

    const updated = await prisma.$transaction(async (tx) => {
      await tx.gradeActivity.update({
        where: { id },
        data: {
          ...(dto.evaluationComponentId !== undefined
            ? { evaluationComponentId: dto.evaluationComponentId }
            : {}),
          ...(dto.activityKind !== undefined ? { activityKind: dto.activityKind } : {}),
          ...(dto.activityCategory !== undefined ? { activityCategory: dto.activityCategory } : {}),
          ...(dto.deliveryMode !== undefined ? { deliveryMode: dto.deliveryMode } : {}),
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.evaluationCriteria !== undefined ? { evaluationCriteria: dto.evaluationCriteria } : {}),
          ...(dto.piarAdaptationNote !== undefined ? { piarAdaptationNote: dto.piarAdaptationNote } : {}),
          ...(dto.externalResourceUrl !== undefined
            ? { externalResourceUrl: dto.externalResourceUrl?.trim() || null }
            : {}),
          ...(dto.attachmentFileId !== undefined ? { attachmentFileId: dto.attachmentFileId } : {}),
          ...(dto.weightPct !== undefined ? { weightPct: dto.weightPct } : {}),
          ...(dto.availableFrom !== undefined
            ? { availableFrom: dto.availableFrom ? new Date(dto.availableFrom) : null }
            : {}),
          ...(dto.dueDate !== undefined ? { dueDate: dto.dueDate ? new Date(dto.dueDate) : null } : {}),
          ...(dto.allowLateSubmission !== undefined
            ? { allowLateSubmission: dto.allowLateSubmission }
            : {}),
          ...(dto.isVisibleToStudents !== undefined
            ? { isVisibleToStudents: dto.isVisibleToStudents }
            : {}),
          ...(dto.isPeriodExam !== undefined ? { isPeriodExam: dto.isPeriodExam } : {}),
          ...(dto.orderIndex !== undefined ? { orderIndex: dto.orderIndex } : {}),
        },
      });

      if (dto.linkedPerformanceIds !== undefined) {
        await tx.gradeActivityPerformanceLink.deleteMany({ where: { activityId: id } });
        const uniquePerfIds = Array.from(new Set(dto.linkedPerformanceIds));
        if (uniquePerfIds.length > 0) {
          await tx.gradeActivityPerformanceLink.createMany({
            data: uniquePerfIds.map((learningPerformanceId) => ({
              activityId: id,
              learningPerformanceId,
            })),
            skipDuplicates: true,
          });
        }
      }

      return tx.gradeActivity.findUniqueOrThrow({
        where: { id },
        include: {
          evaluationComponent: true,
          academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
          performanceLinks: { select: { learningPerformanceId: true } },
          attachmentFile: { select: { id: true, originalFilename: true, detectedMime: true, sizeBytes: true } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_ACTIVITY_UPDATED_IN_CLOSED_PERIOD'
        : 'GRADE_ACTIVITY_UPDATED',
      entityType: 'GradeActivity',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: { ...updated, closedModifyReason: windowCheck.closedModifyReason },
    });

    return {
      ...updated,
      weightPct: updated.weightPct !== null && updated.weightPct !== undefined ? toNum(updated.weightPct) : null,
      linkedPerformanceIds: updated.performanceLinks.map((pl) => pl.learningPerformanceId),
      evaluationComponent: updated.evaluationComponent
        ? { ...updated.evaluationComponent, weightPct: toNum(updated.evaluationComponent.weightPct) }
        : null,
    };
  }

  async deleteActivity(
    id: string,
    closedModifyReason: string | undefined,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradeActivity.findFirst({
      where: { id, deletedAt: null },
      include: { academicPeriod: true },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Actividad evaluativa no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherAssignmentAccess(actor, existing.teacherAssignmentId, 'write');
    const closedPolicy = await this.getClosedPeriodPolicy();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      existing.academicPeriod,
      { closedModifyReason, ...closedPolicy },
    );

    await prisma.gradeActivity.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADE_ACTIVITY_DELETED',
      entityType: 'GradeActivity',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: { deletedAt: new Date().toISOString(), closedModifyReason: windowCheck.closedModifyReason },
    });

    return { deleted: true, id };
  }

  // ===========================================================================
  // 6. PLANILLA 5D POR PERIODO (LECTURA + GUARDADO BATCH + CÁLCULO AUTOMÁTICO)
  // ===========================================================================

  async getGradebookSheet(
    query: {
      academicGroupId: string;
      subjectId: string;
      academicPeriodId: string;
      ensureDefaultPartial?: boolean;
    },
    actor: TenantAccessJwtPayload,
    meta?: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const access = await this.abacService.assertTeacherLoadAccess(
      actor,
      query.academicGroupId,
      query.subjectId,
      'read',
    );

    const [activeScale, period, subject] = await Promise.all([
      this.getActiveScaleFull(prisma),
      prisma.academicPeriod.findUnique({
        where: { id: query.academicPeriodId },
        include: {
          academicYear: {
            select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
          },
        },
      }),
      prisma.subject.findFirst({
        where: { id: query.subjectId, deletedAt: null },
        include: { area: { select: { id: true, code: true, name: true } } },
      }),
    ]);

    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (!subject) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Asignatura no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (period.academicYearId !== access.group.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo académico no pertenece al año lectivo del grupo seleccionado.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const groupYear = access.group.academicYear;
    if (groupYear.status === 'INSCRIPCION') {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año lectivo ${groupYear.name} se encuentra en estado de inscripción y aún no admite planillas de calificación.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if ((groupYear.status === 'FINALIZADO' || groupYear.isClosed) && !this.abacService.hasGlobalGradesReadRole(actor)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        `El año lectivo ${groupYear.name} está finalizado. Los docentes solo pueden operar planillas del año lectivo vigente.`,
        HttpStatus.FORBIDDEN,
      );
    }

    // Matrículas activas del grupo (excluyendo estudiantes no chequeados en el periodo)
    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(
      prisma,
      query.academicPeriodId,
      { academicYearId: access.group.academicYearId, periodNumber: period.periodNumber },
    );

    const enrollments = await prisma.enrollment.findMany({
      where: {
        academicGroupId: query.academicGroupId,
        academicYearId: access.group.academicYearId,
        status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
        deletedAt: null,
        ...(excludedEnrollmentIds.size > 0
          ? { id: { notIn: Array.from(excludedEnrollmentIds) } }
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
            hasPiar: true,
          },
        },
      },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
    });

    // Actividades / Parciales del grupo+asignatura en el periodo
    const capabilities = this.getCurrentTenantGradingCapabilities();
    const strategy = this.strategyFactory.getStrategy(capabilities.gradingProfile);

    const fetchActivities = () =>
      prisma.gradeActivity.findMany({
        where: {
          academicPeriodId: query.academicPeriodId,
          deletedAt: null,
          teacherAssignment: {
            academicGroupId: query.academicGroupId,
            subjectId: query.subjectId,
            ...(access.isTeacherScoped && access.teacherAssignment
              ? { id: access.teacherAssignment.id }
              : {}),
          },
        },
        include: {
          evaluationComponent: true,
          scores: true,
          performanceLinks: { select: { learningPerformanceId: true } },
          attachmentFile: { select: { id: true, originalFilename: true, detectedMime: true, sizeBytes: true } },
          onlineAssessment: {
            select: {
              id: true,
              status: true,
              timeLimitMinutes: true,
              maxAttempts: true,
              totalPoints: true,
              _count: { select: { questions: true, attempts: true } },
            },
          },
          _count: { select: { submissions: true, scores: true } },
        },
        orderBy: [
          { orderIndex: 'asc' },
          { evaluationComponent: { sortOrder: 'asc' } },
          { createdAt: 'asc' },
        ],
      });

    let activitiesRaw = await fetchActivities();

    const enrollmentIds = enrollments.map((e) => e.id);

    const [periodGrades, indicators, absenceGroups, attendanceSessionGroups, behaviorGrades] =
      await Promise.all([
        prisma.periodSubjectGrade.findMany({
          where: {
            enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
            subjectId: query.subjectId,
            academicPeriodId: query.academicPeriodId,
          },
          include: { performanceLevel: true },
        }),
        prisma.achievementIndicator.findMany({
          where: {
            academicPeriodId: query.academicPeriodId,
            subjectId: query.subjectId,
          },
          orderBy: { code: 'asc' },
        }),
        prisma.attendanceRecord.groupBy({
          by: ['enrollmentId'],
          where: {
            academicGroupId: query.academicGroupId,
            academicPeriodId: query.academicPeriodId,
            status: 'ABSENT',
            OR: [{ subjectId: query.subjectId }, { subjectId: null }],
          },
          _count: { id: true },
        }),
        prisma.attendanceRecord.groupBy({
          by: ['enrollmentId'],
          where: {
            academicGroupId: query.academicGroupId,
            academicPeriodId: query.academicPeriodId,
            OR: [{ subjectId: query.subjectId }, { subjectId: null }],
          },
          _count: { id: true },
        }),
        capabilities.allowBehaviorModule && activeScale.enableBehaviorGrading
          ? prisma.behaviorPeriodGrade.findMany({
              where: {
                enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
                academicPeriodId: query.academicPeriodId,
              },
              include: { performanceLevel: true },
            })
          : Promise.resolve([]),
      ]);

    const serializedPeriod = this.serializePeriod(period);
    const closedPolicy = await this.getClosedPeriodPolicy();
    const isSchoolAdmin = this.abacService.isSchoolAdmin(actor);
    const allowEditClosedPeriodGrades = closedPolicy.allowClosedPeriodEdit && isSchoolAdmin;
    const anyLocked = periodGrades.some((g) => g.isLocked);
    const isYearClosed = groupYear.status === 'FINALIZADO' || groupYear.isClosed;
    const isClosedOrLocked = period.status === 'CLOSED' || anyLocked || isYearClosed;
    const isManager = this.abacService.isAcademicManager(actor);
    const canModifyClosed = actor.permissions.includes('grades:modify_closed');
    const canWrite = actor.permissions.includes('grades:write');

    const canEditNow =
      canWrite &&
      (isClosedOrLocked
        ? allowEditClosedPeriodGrades || canModifyClosed
        : isManager || serializedPeriod.isTeacherWindowOpen);

    const canEditRecoveryNow =
      canWrite &&
      activeScale.enablePeriodRecovery &&
      (isClosedOrLocked
        ? allowEditClosedPeriodGrades || canModifyClosed
        : isManager || serializedPeriod.isRecoveryWindowOpen);

    // En modo PARTIAL_SIMPLE, si no existe ningún parcial cargado y la planilla es editable
    // (sin periodo cerrado ni año finalizado), aprovisionar automáticamente "Parcial 1"
    // de forma idempotente bajo bloqueo de fila (evita duplicados ante peticiones concurrentes).
    const shouldEnsureDefaultPartial =
      query.ensureDefaultPartial !== false &&
      capabilities.gradingProfile === 'PARTIAL_SIMPLE' &&
      activitiesRaw.length === 0 &&
      Boolean(access.teacherAssignment) &&
      !isClosedOrLocked &&
      canEditNow;

    if (shouldEnsureDefaultPartial && access.teacherAssignment) {
      const assignmentId = access.teacherAssignment.id;
      const autoCreated = await prisma.$transaction(async (tx) => {
        await tx.$queryRawUnsafe(
          'SELECT id FROM aca_carga_docente WHERE id = ? FOR UPDATE',
          assignmentId,
        );
        const existingLocked = await tx.$queryRawUnsafe<Array<{ id: string }>>(
          'SELECT id FROM eva_actividades WHERE teacher_assignment_id = ? AND academic_period_id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
          assignmentId,
          query.academicPeriodId,
        );
        if (existingLocked.length > 0) {
          return null;
        }
        return tx.gradeActivity.create({
          data: {
            teacherAssignmentId: assignmentId,
            academicPeriodId: query.academicPeriodId,
            activityKind: 'PARTIAL',
            title: 'Parcial 1',
            description: null,
            weightPct: null,
            dueDate: null,
            orderIndex: 1,
          },
        });
      });

      if (autoCreated) {
        await this.auditService.logTenant({
          actorId: actor.sub,
          actorEmail: actor.email,
          action: 'PARTIAL_ASSESSMENT_AUTO_CREATED',
          entityType: 'GradeActivity',
          entityId: autoCreated.id,
          requestId: meta?.requestId,
          ipAddress: meta?.ipAddress,
          after: autoCreated,
        });
      }

      activitiesRaw = await fetchActivities();
    }

    const gradeByEnrollment = new Map(periodGrades.map((g) => [g.enrollmentId, g]));
    const absencesByEnrollment = new Map(
      absenceGroups.map((row) => [row.enrollmentId, row._count.id]),
    );
    const sessionsByEnrollment = new Map(
      attendanceSessionGroups.map((row) => [row.enrollmentId, row._count.id]),
    );
    const behaviorByEnrollment = new Map(behaviorGrades.map((b) => [b.enrollmentId, b]));

    const scaleMath = this.toScaleMath(activeScale);
    const activitiesMath = activitiesRaw.map((a) => ({
      id: a.id,
      evaluationComponentId: a.evaluationComponentId,
      weightPct: a.weightPct !== null && a.weightPct !== undefined ? toNum(a.weightPct) : 0,
    }));
    const partialAssessmentsMath = activitiesRaw.map((a) => ({
      id: a.id,
      weightPct: a.weightPct !== null && a.weightPct !== undefined ? toNum(a.weightPct) : null,
    }));

    const declaredWeights = partialAssessmentsMath
      .map((p) => p.weightPct)
      .filter((w): w is number => w !== null && w > 0);
    const totalPartialWeightPct = Number(
      declaredWeights.reduce((acc, w) => acc + w, 0).toFixed(2),
    );
    const isPartialWeightedActive =
      activeScale.allowPartialWeights &&
      partialAssessmentsMath.length > 0 &&
      declaredWeights.length === partialAssessmentsMath.length &&
      Math.abs(totalPartialWeightPct - 100) <= 0.01;

    // Mapa actividad -> enrollmentId -> score
    const scoreMatrix = new Map<string, Map<string, { score: number; observations: string | null }>>();
    for (const act of activitiesRaw) {
      for (const s of act.scores) {
        let studentMap = scoreMatrix.get(s.enrollmentId);
        if (!studentMap) {
          studentMap = new Map();
          scoreMatrix.set(s.enrollmentId, studentMap);
        }
        studentMap.set(act.id, { score: toNum(s.score), observations: s.observations });
      }
    }

    const [perfContext, componentCascade] = await Promise.all([
      capabilities.gradingProfile === 'PERFORMANCE_ONLY' ||
      capabilities.gradingProfile === 'INTEGRAL_5D'
        ? this.performanceOnlyService.getGradebookPerformanceContext(prisma, {
            scaleConfigId: activeScale.id,
            educationLevel: access.group.gradeLevel.educationLevel,
            academicPeriodId: query.academicPeriodId,
            subjectId: query.subjectId,
            gradeLevelId: access.group.gradeLevelId,
            teacherAssignmentId: access.teacherAssignment?.id ?? null,
            enrollmentIds,
          })
        : Promise.resolve(null),
      capabilities.gradingProfile === 'INTEGRAL_5D'
        ? this.componentCascadeService.resolveEffectiveComponents(prisma, {
            scaleConfigId: activeScale.id,
            educationLevel: access.group.gradeLevel.educationLevel,
            areaId: subject.area.id,
            subjectId: query.subjectId,
            teacherAssignmentId: access.teacherAssignment?.id ?? null,
            allowTeacherComponentOverride: activeScale.allowTeacherComponentOverride,
          })
        : Promise.resolve(null),
    ]);

    const effectiveComponentsList =
      componentCascade?.components ?? (activeScale.evaluationComponents as EvaluationComponentMath[]);
    const activityPerformanceLinks = activitiesRaw.flatMap((a) =>
      a.performanceLinks.map((pl) => ({
        activityId: a.id,
        learningPerformanceId: pl.learningPerformanceId,
      })),
    );

    const perfMathList = perfContext
      ? perfContext.learningPerformances.map((p) => ({
          id: p.id,
          weightPct: p.weightPct,
          isPiarAdapted: p.isPiarAdapted,
        }))
      : [];

    const rows = enrollments.map((enr) => {
      const saved = gradeByEnrollment.get(enr.id) ?? null;
      const savedBehavior = behaviorByEnrollment.get(enr.id) ?? null;
      const studentActScores = scoreMatrix.get(enr.id) ?? new Map();
      const numericMap = new Map<string, number>();
      const activityScoresRecord: Record<string, { score: number; observations: string | null }> = {};
      for (const [actId, entry] of studentActScores.entries()) {
        numericMap.set(actId, entry.score);
        activityScoresRecord[actId] = entry;
      }

      const studentPerfScores = perfContext?.scoresByEnrollment.get(enr.id) ?? {};
      const studentPiarAdj = perfContext?.piarByEnrollment.get(enr.id) ?? null;
      const perfNumericMap = new Map<string, number>();
      const perfQualMap = new Map<string, string>();
      let hasAnyPiarCell = false;
      for (const [perfId, ps] of Object.entries(studentPerfScores)) {
        if (ps.numericScore !== null) perfNumericMap.set(perfId, ps.numericScore);
        if (ps.qualitativeCode) perfQualMap.set(perfId, ps.qualitativeCode);
        if (ps.isPiarAdjusted) hasAnyPiarCell = true;
      }

      const trackedAbsences = absencesByEnrollment.get(enr.id) ?? 0;
      const trackedSessions = sessionsByEnrollment.get(enr.id) ?? 0;

      const isQualitativeMode = perfContext?.levelConfig?.evaluationMode === 'QUALITATIVE';
      const usePerfInputs =
        capabilities.gradingProfile === 'PERFORMANCE_ONLY' ||
        (capabilities.gradingProfile === 'INTEGRAL_5D' && isQualitativeMode);

      const calc = strategy.calculatePeriodGrade({
        scale: scaleMath,
        performanceLevels: activeScale.performanceLevels as PerformanceLevelMath[],
        partialAssessments: partialAssessmentsMath,
        learningPerformances: perfMathList,
        levelConfig: perfContext?.levelConfig ?? null,
        components: effectiveComponentsList,
        activities: activitiesMath,
        activityPerformanceLinks,
        scoresByAssessmentId: usePerfInputs ? perfNumericMap : numericMap,
        qualitativeCodesByAssessmentId: usePerfInputs ? perfQualMap : undefined,
        directNumericScore: saved ? toNum(saved.numericScore) : null,
        recoveryScore:
          saved?.recoveryScore !== null && saved?.recoveryScore !== undefined
            ? toNum(saved.recoveryScore)
            : null,
        piarCustomPassingScore:
          studentPiarAdj?.hasReasonableAdjustment ? studentPiarAdj.customPassingScore : null,
        isPiarEvaluated: Boolean(
          enr.student.hasPiar &&
            capabilities.allowPiarAdjustments &&
            (hasAnyPiarCell || studentPiarAdj?.hasReasonableAdjustment),
        ),
        absencesCount: saved?.absencesCount ?? trackedAbsences,
        totalAttendanceSessions: trackedSessions,
      });

      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        student: {
          ...enr.student,
          fullName: [
            enr.student.lastName,
            enr.student.secondLastName,
            enr.student.firstName,
            enr.student.middleName,
          ]
            .filter(Boolean)
            .join(' '),
        },
        activityScores: activityScoresRecord,
        performanceScores: studentPerfScores,
        piarAdjustment: studentPiarAdj,
        componentBreakdown: calc.componentBreakdown,
        performanceBreakdown: calc.performanceBreakdown ?? [],
        computedNumericScore: calc.computedScore,
        grade: saved
          ? {
              id: saved.id,
              numericScore: toNum(saved.numericScore),
              recoveryScore: saved.recoveryScore !== null ? toNum(saved.recoveryScore) : null,
              recoveryDate: saved.recoveryDate ? saved.recoveryDate.toISOString() : null,
              recoveryObservation: saved.recoveryObservation ?? null,
              isRecovered: saved.isRecovered,
              finalPeriodScore: toNum(saved.finalPeriodScore),
              performanceLevelId: saved.performanceLevelId,
              isQualitative: saved.isQualitative,
              qualitativeCode: saved.qualitativeCode ?? null,
              qualitativeLabel: saved.qualitativeLabel ?? null,
              isPiarEvaluated: saved.isPiarEvaluated,
              performanceLevel: saved.performanceLevel
                ? {
                    id: saved.performanceLevel.id,
                    nationalLevel: saved.performanceLevel.nationalLevel ?? null,
                    code: saved.performanceLevel.code,
                    label: saved.performanceLevel.label,
                    isPassing: saved.performanceLevel.isPassing,
                    badgeColorHex: saved.performanceLevel.badgeColorHex,
                  }
                : null,
              absencesCount: saved.absencesCount,
              absenceAlert: saved.absenceAlert || calc.absenceAlert,
              teacherComments: saved.teacherComments,
              isLocked: saved.isLocked,
              closedModifyReason: saved.closedModifyReason,
              closedModifiedById: saved.closedModifiedById,
              updatedAt: saved.updatedAt.toISOString(),
            }
          : null,
        behaviorGrade: savedBehavior
          ? {
              id: savedBehavior.id,
              numericScore:
                savedBehavior.numericScore !== null ? toNum(savedBehavior.numericScore) : null,
              performanceLevelId: savedBehavior.performanceLevelId,
              performanceLevel: savedBehavior.performanceLevel
                ? {
                    id: savedBehavior.performanceLevel.id,
                    nationalLevel: savedBehavior.performanceLevel.nationalLevel ?? null,
                    code: savedBehavior.performanceLevel.code,
                    label: savedBehavior.performanceLevel.label,
                    isPassing: savedBehavior.performanceLevel.isPassing,
                    badgeColorHex: savedBehavior.performanceLevel.badgeColorHex,
                  }
                : null,
              observation: savedBehavior.observation,
              updatedAt: savedBehavior.updatedAt.toISOString(),
            }
          : null,
        trackedAttendanceAbsences: trackedAbsences,
        trackedAttendanceSessions: trackedSessions,
        absenceAlert: (saved?.absenceAlert ?? false) || calc.absenceAlert,
      };
    });

    const gradedRows = rows.filter((r) => r.grade !== null);
    const avgScore =
      gradedRows.length > 0
        ? roundScore(
            gradedRows.reduce((acc, r) => acc + (r.grade?.finalPeriodScore ?? 0), 0) /
              gradedRows.length,
            activeScale.decimalPlaces,
            activeScale.roundingMode,
          )
        : null;
    const passingCount = gradedRows.filter((r) => {
      const effectivePass =
        r.piarAdjustment?.hasReasonableAdjustment && r.piarAdjustment.customPassingScore !== null
          ? r.piarAdjustment.customPassingScore
          : perfContext?.levelConfig.passingScoreOverride ?? activeScale.passingScore;
      return (r.grade?.finalPeriodScore ?? 0) >= effectivePass - 1e-6;
    }).length;

    return {
      gradingProfile: capabilities.gradingProfile,
      capabilities,
      scale: activeScale,
      componentCascade,
      levelConfig: perfContext?.levelConfig ?? null,
      performanceWeightsSummary: perfContext?.performanceWeightsSummary ?? null,
      learningPerformances: perfContext?.learningPerformances ?? [],
      period: serializedPeriod,
      group: access.group,
      subject,
      teacherAssignment: access.teacherAssignment,
      indicators,
      partialWeightsSummary: {
        allowPartialWeights: activeScale.allowPartialWeights,
        totalWeightPct: totalPartialWeightPct,
        isWeightedActive: isPartialWeightedActive,
      },
      activities: activitiesRaw.map((a) => ({
        id: a.id,
        teacherAssignmentId: a.teacherAssignmentId,
        academicPeriodId: a.academicPeriodId,
        evaluationComponentId: a.evaluationComponentId,
        activityKind: a.activityKind,
        activityCategory: a.activityCategory,
        deliveryMode: a.deliveryMode,
        orderIndex: a.orderIndex,
        evaluationComponent: a.evaluationComponent
          ? {
              id: a.evaluationComponent.id,
              code: a.evaluationComponent.code,
              name: a.evaluationComponent.name,
              weightPct: toNum(a.evaluationComponent.weightPct),
              isPeriodExam: Boolean(a.evaluationComponent.isPeriodExam),
              colorHex: a.evaluationComponent.colorHex ?? null,
            }
          : null,
        title: a.title,
        description: a.description,
        evaluationCriteria: a.evaluationCriteria ?? null,
        piarAdaptationNote: a.piarAdaptationNote ?? null,
        externalResourceUrl: a.externalResourceUrl ?? null,
        attachmentFile: a.attachmentFile ?? null,
        weightPct: a.weightPct !== null && a.weightPct !== undefined ? toNum(a.weightPct) : null,
        availableFrom: a.availableFrom ? a.availableFrom.toISOString() : null,
        dueDate: a.dueDate ? a.dueDate.toISOString() : null,
        allowLateSubmission: a.allowLateSubmission,
        isVisibleToStudents: a.isVisibleToStudents,
        isPeriodExam: a.isPeriodExam,
        lessonPlanActivityId: a.lessonPlanActivityId ?? null,
        linkedPerformanceIds: a.performanceLinks.map((pl) => pl.learningPerformanceId),
        submissionsCount: a._count.submissions,
        scoresCount: a._count.scores,
        onlineAssessment: a.onlineAssessment
          ? {
              id: a.onlineAssessment.id,
              status: a.onlineAssessment.status,
              timeLimitMinutes: a.onlineAssessment.timeLimitMinutes,
              maxAttempts: a.onlineAssessment.maxAttempts,
              totalPoints: toNum(a.onlineAssessment.totalPoints),
              questionsCount: a.onlineAssessment._count.questions,
              attemptsCount: a.onlineAssessment._count.attempts,
            }
          : null,
      })),
      permissions: {
        canEditNow,
        canEditRecoveryNow,
        requiresClosedOverride:
          isClosedOrLocked && !allowEditClosedPeriodGrades && canModifyClosed,
        allowEditClosedPeriodGrades,
        isClosedOrLocked,
        abacReason: !canEditNow
          ? isClosedOrLocked
            ? 'Periodo cerrado o notas bloqueadas (ABAC-03).'
            : 'Ventana temporal de digitación cerrada para docentes (ABAC-02).'
          : null,
        recoveryAbacReason: !canEditRecoveryNow
          ? !activeScale.enablePeriodRecovery
            ? 'Las nivelaciones de periodo están deshabilitadas en el SIEE.'
            : isClosedOrLocked
              ? 'Periodo cerrado o notas bloqueadas (ABAC-03).'
              : 'Ventana de nivelaciones cerrada para docentes.'
          : null,
      },
      summary: {
        totalStudents: rows.length,
        gradedCount: gradedRows.length,
        passingCount,
        failingCount: gradedRows.length - passingCount,
        recoveredCount: gradedRows.filter((r) => r.grade?.isRecovered).length,
        absenceAlertCount: rows.filter((r) => r.absenceAlert).length,
        averageScore: avgScore,
      },
      rows,
    };
  }

  async saveActivityScoresBatch(
    dto: ActivityScoresBatchInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const activity = await prisma.gradeActivity.findFirst({
      where: { id: dto.activityId, deletedAt: null },
      include: {
        academicPeriod: true,
        teacherAssignment: {
          include: { academicGroup: true, subject: true },
        },
      },
    });
    if (!activity) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Actividad evaluativa no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherAssignmentAccess(
      actor,
      activity.teacherAssignmentId,
      'write',
    );

    const activeScale = await this.getActiveScaleFull(prisma);
    const scaleMath = this.toScaleMath(activeScale);

    const enrollmentIds = dto.scores.map((s) => s.enrollmentId);
    const existingGrades = await prisma.periodSubjectGrade.findMany({
      where: {
        enrollmentId: { in: enrollmentIds },
        subjectId: activity.teacherAssignment.subjectId,
        academicPeriodId: activity.academicPeriodId,
      },
    });
    const hasLockedGrade = existingGrades.some((g) => g.isLocked);

    const closedPolicy = await this.getClosedPeriodPolicy();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      activity.academicPeriod,
      {
        hasLockedGrade,
        closedModifyReason: dto.closedModifyReason,
        ...closedPolicy,
      },
    );

    // Validar rango de todas las notas contra la escala 5D
    for (let i = 0; i < dto.scores.length; i += 1) {
      this.assertScoreInScaleRange(
        dto.scores[i].score,
        scaleMath,
        `scores.${i}.score`,
        'La nota de la actividad',
      );
    }

    // Verificar que las matrículas pertenecen al grupo y están chequeadas en el periodo
    const [validEnrollments, excludedEnrollmentIds] = await Promise.all([
      prisma.enrollment.findMany({
        where: {
          id: { in: enrollmentIds },
          academicGroupId: activity.teacherAssignment.academicGroupId,
          deletedAt: null,
        },
        select: { id: true },
      }),
      getExcludedEnrollmentIdsForPeriod(prisma, activity.academicPeriodId, {
        academicYearId: activity.academicPeriod.academicYearId,
        periodNumber: activity.academicPeriod.periodNumber,
      }),
    ]);
    const validSet = new Set(validEnrollments.map((e) => e.id));
    for (const s of dto.scores) {
      if (!validSet.has(s.enrollmentId)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La matrícula ${s.enrollmentId} no pertenece al grupo de esta actividad.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (excludedEnrollmentIds.has(s.enrollmentId)) {
        throw new DomainException(
          ErrorCode.ENROLLMENT_NOT_ACTIVE_IN_PERIOD,
          'Uno o más estudiantes no están habilitados (chequeados) en este periodo académico.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const item of dto.scores) {
        const rounded = roundScore(item.score, scaleMath.decimalPlaces, scaleMath.roundingMode);
        await tx.activityScore.upsert({
          where: {
            activityId_enrollmentId: {
              activityId: activity.id,
              enrollmentId: item.enrollmentId,
            },
          },
          update: {
            score: rounded,
            observations: item.observations ?? null,
          },
          create: {
            activityId: activity.id,
            enrollmentId: item.enrollmentId,
            score: rounded,
            observations: item.observations ?? null,
          },
        });
      }

      // Recalcular PeriodSubjectGrade y FinalSubjectGrade para cada estudiante afectado
      await this.recalculatePeriodAndFinalForEnrollments(
        tx,
        {
          academicGroupId: activity.teacherAssignment.academicGroupId,
          subjectId: activity.teacherAssignment.subjectId,
          academicPeriodId: activity.academicPeriodId,
          academicYearId: activity.academicPeriod.academicYearId,
          teacherAssignmentId: activity.teacherAssignmentId,
          enrollmentIds,
          periodIsClosed: activity.academicPeriod.status === 'CLOSED',
          closedOverride: windowCheck.isClosedOverride
            ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
            : null,
        },
        activeScale,
      );
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_MODIFIED_IN_CLOSED_PERIOD'
        : 'ACTIVITY_SCORES_SAVED',
      entityType: 'GradeActivity',
      entityId: activity.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        activityId: activity.id,
        count: dto.scores.length,
        closedModifyReason: windowCheck.closedModifyReason,
      },
    });

    if (windowCheck.isClosedOverride) {
      await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'RECTOR'], {
        category: 'GRADING_AUDIT',
        severity: 'WARNING',
        title: `Modificación auditada en periodo cerrado (${activity.academicPeriod.name})`,
        message: `${actor.email} modificó ${dto.scores.length} nota(s) de actividad en ${activity.teacherAssignment.subject.name}. Motivo: "${windowCheck.closedModifyReason}".`,
        targetUrl: '/admin?section=GRADING_GRADEBOOK',
        entityType: 'AcademicPeriod',
        entityId: activity.academicPeriodId,
      });
    }

    return { savedCount: dto.scores.length, activityId: activity.id };
  }

  async savePeriodGradesBatch(
    dto: PeriodGradesBatchInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const access = await this.abacService.assertTeacherLoadAccess(
      actor,
      dto.academicGroupId,
      dto.subjectId,
      'write',
    );

    const period = await prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } });
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (period.academicYearId !== access.group.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo seleccionado no corresponde al año lectivo del grupo.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const activeScale = await this.getActiveScaleFull(prisma);
    const scaleMath = this.toScaleMath(activeScale);

    const enrollmentIds = dto.entries.map((e) => e.enrollmentId);
    const existingGrades = await prisma.periodSubjectGrade.findMany({
      where: {
        enrollmentId: { in: enrollmentIds },
        subjectId: dto.subjectId,
        academicPeriodId: dto.academicPeriodId,
      },
    });
    const existingMap = new Map(existingGrades.map((g) => [g.enrollmentId, g]));
    const hasLockedGrade = existingGrades.some((g) => g.isLocked);

    // Evaluar ABAC-03 y ABAC-02
    const closedPolicy = await this.getClosedPeriodPolicy();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      hasLockedGrade,
      closedModifyReason: dto.closedModifyReason,
      ...closedPolicy,
    });

    // Validar matrículas del grupo y vigencia en el periodo
    const [validEnrollments, excludedEnrollmentIds] = await Promise.all([
      prisma.enrollment.findMany({
        where: {
          id: { in: enrollmentIds },
          academicGroupId: dto.academicGroupId,
          deletedAt: null,
        },
        select: { id: true },
      }),
      getExcludedEnrollmentIdsForPeriod(prisma, dto.academicPeriodId, {
        academicYearId: access.group.academicYearId,
        periodNumber: period.periodNumber,
      }),
    ]);
    const validSet = new Set(validEnrollments.map((e) => e.id));

    for (let i = 0; i < dto.entries.length; i += 1) {
      const entry = dto.entries[i];
      if (!validSet.has(entry.enrollmentId)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La matrícula ${entry.enrollmentId} no corresponde al grupo seleccionado.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (excludedEnrollmentIds.has(entry.enrollmentId)) {
        throw new DomainException(
          ErrorCode.ENROLLMENT_NOT_ACTIVE_IN_PERIOD,
          'Uno o más estudiantes no están habilitados (chequeados) en este periodo académico.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (entry.numericScore !== undefined) {
        this.assertScoreInScaleRange(
          entry.numericScore,
          scaleMath,
          `entries.${i}.numericScore`,
          'La nota del periodo',
        );
      }
      if (entry.recoveryScore !== undefined && entry.recoveryScore !== null) {
        if (!scaleMath.enablePeriodRecovery) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'La escala 5D activa tiene deshabilitadas las nivelaciones de periodo.',
            HttpStatus.BAD_REQUEST,
            [{ field: `entries.${i}.recoveryScore`, message: 'Nivelaciones de periodo deshabilitadas.' }],
          );
        }
        this.assertScoreInScaleRange(
          entry.recoveryScore,
          scaleMath,
          `entries.${i}.recoveryScore`,
          'La nota de nivelación',
        );
      }
      if (entry.activityScores) {
        for (const aScore of entry.activityScores) {
          if (aScore.score !== null) {
            this.assertScoreInScaleRange(
              aScore.score,
              scaleMath,
              `entries.${i}.activityScores`,
              'La nota de actividad',
            );
          }
        }
      }
    }

    // Actividades activas del grupo+asignatura+periodo
    const activities = await prisma.gradeActivity.findMany({
      where: {
        academicPeriodId: dto.academicPeriodId,
        deletedAt: null,
        teacherAssignment: {
          academicGroupId: dto.academicGroupId,
          subjectId: dto.subjectId,
        },
      },
      select: { id: true, evaluationComponentId: true, weightPct: true },
    });
    const allowedActivityIds = new Set(activities.map((a) => a.id));
    const activitiesMath = activities.map((a) => ({
      id: a.id,
      evaluationComponentId: a.evaluationComponentId,
      weightPct: toNum(a.weightPct),
    }));

    const resolvedAssignmentId = dto.teacherAssignmentId ?? access.teacherAssignment?.id ?? null;

    const beforeSnapshot = existingGrades.map((g) => ({
      enrollmentId: g.enrollmentId,
      numericScore: toNum(g.numericScore),
      recoveryScore: g.recoveryScore !== null ? toNum(g.recoveryScore) : null,
      finalPeriodScore: toNum(g.finalPeriodScore),
      isLocked: g.isLocked,
    }));

    const savedGrades = await prisma.$transaction(async (tx) => {
      const results = [];

      // Contar ausencias actuales desde asi_asistencias
      const absenceRows = await tx.attendanceRecord.groupBy({
        by: ['enrollmentId'],
        where: {
          academicGroupId: dto.academicGroupId,
          academicPeriodId: dto.academicPeriodId,
          enrollmentId: { in: enrollmentIds },
          status: 'ABSENT',
          OR: [{ subjectId: dto.subjectId }, { subjectId: null }],
        },
        _count: { id: true },
      });
      const absenceMap = new Map(absenceRows.map((r) => [r.enrollmentId, r._count.id]));

      for (const entry of dto.entries) {
        // 1. Guardar notas de actividades si se enviaron en la planilla
        if (entry.activityScores && entry.activityScores.length > 0) {
          for (const aScore of entry.activityScores) {
            if (!allowedActivityIds.has(aScore.activityId)) continue;
            if (aScore.score === null) {
              await tx.activityScore.deleteMany({
                where: { activityId: aScore.activityId, enrollmentId: entry.enrollmentId },
              });
            } else {
              const roundedAct = roundScore(
                aScore.score,
                scaleMath.decimalPlaces,
                scaleMath.roundingMode,
              );
              await tx.activityScore.upsert({
                where: {
                  activityId_enrollmentId: {
                    activityId: aScore.activityId,
                    enrollmentId: entry.enrollmentId,
                  },
                },
                update: {
                  score: roundedAct,
                  observations: aScore.observations ?? null,
                },
                create: {
                  activityId: aScore.activityId,
                  enrollmentId: entry.enrollmentId,
                  score: roundedAct,
                  observations: aScore.observations ?? null,
                },
              });
            }
          }
        }

        // 2. Determinar numericScore (auto-calculado desde actividades o digitado directo)
        let numericScoreToUse: number | null =
          entry.numericScore !== undefined ? entry.numericScore : null;

        if (
          scaleMath.evaluationModel !== 'DIRECT_PERIOD_GRADE' &&
          activitiesMath.length > 0 &&
          entry.activityScores !== undefined
        ) {
          const allActScores = await tx.activityScore.findMany({
            where: {
              enrollmentId: entry.enrollmentId,
              activityId: { in: Array.from(allowedActivityIds) },
            },
            select: { activityId: true, score: true },
          });
          const scoreMap = new Map(allActScores.map((s) => [s.activityId, toNum(s.score)]));
          const computed = computeActivitiesPeriodScore(
            scaleMath,
            activeScale.evaluationComponents,
            activitiesMath,
            scoreMap,
          );
          if (computed.numericScore !== null) {
            numericScoreToUse = computed.numericScore;
          }
        }

        const existing = existingMap.get(entry.enrollmentId) ?? null;
        if (numericScoreToUse === null) {
          if (existing) {
            numericScoreToUse = toNum(existing.numericScore);
          } else {
            // Si no se envió nota ni actividades calificadas para este estudiante, omitir
            continue;
          }
        }

        const nextRecovery =
          entry.recoveryScore !== undefined
            ? entry.recoveryScore
            : existing?.recoveryScore !== null && existing?.recoveryScore !== undefined
              ? toNum(existing.recoveryScore)
              : null;

        const baseRoundedScore = roundScore(
          numericScoreToUse,
          scaleMath.decimalPlaces,
          scaleMath.roundingMode,
        );
        let finalPeriodScore = baseRoundedScore;
        let normalizedRecoveryScore: number | null = null;
        let isRecovered = false;
        let level = resolvePerformanceLevel(
          baseRoundedScore,
          activeScale.performanceLevels as PerformanceLevelMath[],
        );

        if (nextRecovery !== null && baseRoundedScore < scaleMath.passingScore) {
          const recoveryOut = this.periodRecoveryService.apply({
            computedScore: baseRoundedScore,
            recoveryScore: nextRecovery,
            scale: scaleMath,
            performanceLevels: activeScale.performanceLevels as PerformanceLevelMath[],
          });
          finalPeriodScore = recoveryOut.finalScore;
          normalizedRecoveryScore = recoveryOut.recoveryScore;
          isRecovered = recoveryOut.isRecovered;
          level = recoveryOut.performanceLevel;
        } else if (nextRecovery !== null) {
          const fallbackScores = computeFinalPeriodScore(numericScoreToUse, nextRecovery, scaleMath);
          finalPeriodScore = fallbackScores.finalPeriodScore;
          normalizedRecoveryScore = fallbackScores.recoveryScore;
          isRecovered = finalPeriodScore > baseRoundedScore;
          level = resolvePerformanceLevel(
            finalPeriodScore,
            activeScale.performanceLevels as PerformanceLevelMath[],
          );
        }

        const absencesCount =
          entry.absencesCount !== undefined
            ? entry.absencesCount
            : existing?.absencesCount ?? absenceMap.get(entry.enrollmentId) ?? 0;

        const saved = await tx.periodSubjectGrade.upsert({
          where: {
            enrollmentId_subjectId_academicPeriodId: {
              enrollmentId: entry.enrollmentId,
              subjectId: dto.subjectId,
              academicPeriodId: dto.academicPeriodId,
            },
          },
          update: {
            teacherAssignmentId: resolvedAssignmentId,
            numericScore: baseRoundedScore,
            recoveryScore: normalizedRecoveryScore,
            isRecovered,
            recoveryDate:
              entry.recoveryScore !== undefined
                ? entry.recoveryScore !== null
                  ? new Date()
                  : null
                : existing?.recoveryDate ?? null,
            finalPeriodScore,
            performanceLevelId: level?.id ?? null,
            absencesCount,
            ...(entry.teacherComments !== undefined
              ? { teacherComments: entry.teacherComments }
              : {}),
            isLocked: period.status === 'CLOSED' ? true : existing?.isLocked ?? false,
            ...(windowCheck.isClosedOverride
              ? {
                  closedModifyReason: windowCheck.closedModifyReason,
                  closedModifiedById: actor.sub,
                }
              : {}),
          },
          create: {
            enrollmentId: entry.enrollmentId,
            subjectId: dto.subjectId,
            academicPeriodId: dto.academicPeriodId,
            teacherAssignmentId: resolvedAssignmentId,
            numericScore: baseRoundedScore,
            recoveryScore: normalizedRecoveryScore,
            isRecovered,
            recoveryDate: normalizedRecoveryScore !== null ? new Date() : null,
            finalPeriodScore,
            performanceLevelId: level?.id ?? null,
            absencesCount,
            teacherComments: entry.teacherComments ?? null,
            isLocked: period.status === 'CLOSED',
            closedModifyReason: windowCheck.isClosedOverride
              ? windowCheck.closedModifyReason
              : null,
            closedModifiedById: windowCheck.isClosedOverride ? actor.sub : null,
          },
        });

        results.push(saved);

        // 3. Recalcular definitiva anual acumulada (eva_calificaciones_finales)
        await this.recalculateSingleFinalGrade(
          tx,
          entry.enrollmentId,
          dto.subjectId,
          period.academicYearId,
          activeScale,
        );
      }

      return results;
    });

    const afterSnapshot = savedGrades.map((g) => ({
      enrollmentId: g.enrollmentId,
      numericScore: toNum(g.numericScore),
      recoveryScore: g.recoveryScore !== null ? toNum(g.recoveryScore) : null,
      finalPeriodScore: toNum(g.finalPeriodScore),
      isLocked: g.isLocked,
    }));

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_MODIFIED_IN_CLOSED_PERIOD'
        : 'PERIOD_GRADES_SAVED',
      entityType: 'PeriodSubjectGrade',
      entityId: dto.academicPeriodId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: beforeSnapshot,
      after: {
        academicGroupId: dto.academicGroupId,
        subjectId: dto.subjectId,
        academicPeriodId: dto.academicPeriodId,
        closedModifyReason: windowCheck.closedModifyReason,
        savedCount: savedGrades.length,
        grades: afterSnapshot,
      },
    });

    if (windowCheck.isClosedOverride) {
      await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'RECTOR'], {
        category: 'GRADING_AUDIT',
        severity: 'WARNING',
        title: `Override ABAC-03 en periodo cerrado (${period.name})`,
        message: `${actor.email} modificó ${savedGrades.length} calificación(es) bloqueadas en ${formatAcademicGroupLabel(access.group)}. Justificación: "${windowCheck.closedModifyReason}".`,
        targetUrl: '/admin?section=GRADING_GRADEBOOK',
        entityType: 'AcademicPeriod',
        entityId: period.id,
      });
    }

    return {
      savedCount: savedGrades.length,
      isClosedOverride: windowCheck.isClosedOverride,
      grades: afterSnapshot,
    };
  }

  private async recalculatePeriodAndFinalForEnrollments(
    tx: PrismaLike,
    params: {
      academicGroupId: string;
      subjectId: string;
      academicPeriodId: string;
      academicYearId: string;
      teacherAssignmentId: string;
      enrollmentIds: string[];
      periodIsClosed: boolean;
      closedOverride: { reason: string; modifiedById: string } | null;
    },
    activeScale: ReturnType<Grading5dService['serializeScale']>,
  ) {
    const scaleMath = this.toScaleMath(activeScale);
    const strategy = this.strategyFactory.resolveForCurrentTenant();
    const activities = await tx.gradeActivity.findMany({
      where: {
        academicPeriodId: params.academicPeriodId,
        deletedAt: null,
        teacherAssignment: {
          academicGroupId: params.academicGroupId,
          subjectId: params.subjectId,
        },
      },
      select: { id: true, evaluationComponentId: true, weightPct: true },
    });
    const activitiesMath = activities.map((a) => ({
      id: a.id,
      evaluationComponentId: a.evaluationComponentId,
      weightPct: a.weightPct !== null && a.weightPct !== undefined ? toNum(a.weightPct) : 0,
    }));
    const partialAssessmentsMath = activities.map((a) => ({
      id: a.id,
      weightPct: a.weightPct !== null && a.weightPct !== undefined ? toNum(a.weightPct) : null,
    }));
    const activityIds = activities.map((a) => a.id);
    const transferProtectedKeys = await getTransferProtectedGradeKeys(
      tx,
      params.academicPeriodId,
      params.subjectId,
    );

    for (const enrollmentId of params.enrollmentIds) {
      if (transferProtectedKeys.has(`${enrollmentId}::${params.subjectId}`)) {
        continue;
      }
      const [scores, existing, absCount, totalSessions] = await Promise.all([
        tx.activityScore.findMany({
          where: { enrollmentId, activityId: { in: activityIds } },
          select: { activityId: true, score: true },
        }),
        tx.periodSubjectGrade.findUnique({
          where: {
            enrollmentId_subjectId_academicPeriodId: {
              enrollmentId,
              subjectId: params.subjectId,
              academicPeriodId: params.academicPeriodId,
            },
          },
        }),
        tx.attendanceRecord.count({
          where: {
            enrollmentId,
            academicGroupId: params.academicGroupId,
            academicPeriodId: params.academicPeriodId,
            status: 'ABSENT',
            OR: [{ subjectId: params.subjectId }, { subjectId: null }],
          },
        }),
        tx.attendanceRecord.count({
          where: {
            enrollmentId,
            academicGroupId: params.academicGroupId,
            academicPeriodId: params.academicPeriodId,
            OR: [{ subjectId: params.subjectId }, { subjectId: null }],
          },
        }),
      ]);

      const scoreMap = new Map(scores.map((s) => [s.activityId, toNum(s.score)]));
      const recovery =
        existing?.recoveryScore !== null && existing?.recoveryScore !== undefined
          ? toNum(existing.recoveryScore)
          : null;

      const calc = strategy.calculatePeriodGrade({
        scale: scaleMath,
        performanceLevels: activeScale.performanceLevels as PerformanceLevelMath[],
        partialAssessments: partialAssessmentsMath,
        components: activeScale.evaluationComponents as EvaluationComponentMath[],
        activities: activitiesMath,
        scoresByAssessmentId: scoreMap,
        recoveryScore: recovery,
        absencesCount: existing?.absencesCount ?? absCount,
        totalAttendanceSessions: totalSessions,
      });

      if (calc.computedScore === null || calc.finalScore === null) continue;

      await tx.periodSubjectGrade.upsert({
        where: {
          enrollmentId_subjectId_academicPeriodId: {
            enrollmentId,
            subjectId: params.subjectId,
            academicPeriodId: params.academicPeriodId,
          },
        },
        update: {
          teacherAssignmentId: params.teacherAssignmentId,
          numericScore: calc.computedScore,
          recoveryScore: calc.recoveryScore,
          isRecovered: calc.isRecovered,
          finalPeriodScore: calc.finalScore,
          performanceLevelId: calc.performanceLevel?.id ?? null,
          absenceAlert: calc.absenceAlert,
          ...(params.closedOverride
            ? {
                closedModifyReason: params.closedOverride.reason,
                closedModifiedById: params.closedOverride.modifiedById,
              }
            : {}),
        },
        create: {
          enrollmentId,
          subjectId: params.subjectId,
          academicPeriodId: params.academicPeriodId,
          teacherAssignmentId: params.teacherAssignmentId,
          numericScore: calc.computedScore,
          recoveryScore: calc.recoveryScore,
          isRecovered: calc.isRecovered,
          finalPeriodScore: calc.finalScore,
          performanceLevelId: calc.performanceLevel?.id ?? null,
          absencesCount: absCount,
          absenceAlert: calc.absenceAlert,
          isLocked: params.periodIsClosed,
          closedModifyReason: params.closedOverride?.reason ?? null,
          closedModifiedById: params.closedOverride?.modifiedById ?? null,
        },
      });

      await this.recalculateSingleFinalGrade(
        tx,
        enrollmentId,
        params.subjectId,
        params.academicYearId,
        activeScale,
      );
    }
  }

  private async recalculateSingleFinalGrade(
    tx: PrismaLike,
    enrollmentId: string,
    subjectId: string,
    academicYearId: string,
    activeScale: ReturnType<Grading5dService['serializeScale']>,
  ) {
    const scaleMath = this.toScaleMath(activeScale);
    const strategy = this.strategyFactory.resolveForCurrentTenant();
    const periodGrades = await tx.periodSubjectGrade.findMany({
      where: {
        enrollmentId,
        subjectId,
        academicPeriod: { academicYearId },
      },
      include: {
        academicPeriod: { select: { weightPct: true } },
      },
    });

    if (periodGrades.length === 0) return null;

    const existingFinal = await tx.finalSubjectGrade.findUnique({
      where: {
        enrollmentId_subjectId_academicYearId: { enrollmentId, subjectId, academicYearId },
      },
    });

    const yearEndRecovery =
      existingFinal?.yearEndRecovery !== null && existingFinal?.yearEndRecovery !== undefined
        ? toNum(existingFinal.yearEndRecovery)
        : null;

    const finalExamScore =
      existingFinal?.finalExamScore !== null && existingFinal?.finalExamScore !== undefined
        ? toNum(existingFinal.finalExamScore)
        : null;

    const calc = strategy.calculateAnnualGrade({
      scale: scaleMath,
      performanceLevels: activeScale.performanceLevels as PerformanceLevelMath[],
      periodEntries: periodGrades.map((pg) => ({
        periodWeightPct: toNum(pg.academicPeriod.weightPct),
        finalPeriodScore: toNum(pg.finalPeriodScore),
        absencesCount: pg.absencesCount,
      })),
      finalExamScore,
      yearEndRecovery,
    });

    return tx.finalSubjectGrade.upsert({
      where: {
        enrollmentId_subjectId_academicYearId: { enrollmentId, subjectId, academicYearId },
      },
      update: {
        accumulatedScore: calc.periodsWeightedScore,
        finalScore: calc.finalScore,
        performanceLevelId: calc.performanceLevel?.id ?? null,
        totalAbsences: calc.totalAbsences,
        isPassed: calc.isPassed,
        promotionStatus: calc.promotionStatus,
      },
      create: {
        enrollmentId,
        subjectId,
        academicYearId,
        accumulatedScore: calc.periodsWeightedScore,
        finalExamScore: calc.finalExamScore,
        yearEndRecovery: calc.yearEndRecovery,
        finalScore: calc.finalScore,
        performanceLevelId: calc.performanceLevel?.id ?? null,
        totalAbsences: calc.totalAbsences,
        isPassed: calc.isPassed,
        promotionStatus: calc.promotionStatus,
      },
    });
  }

  private async recalculateFinalsForPeriod(
    tx: PrismaLike,
    academicPeriodId: string,
    academicYearId: string,
  ): Promise<number> {
    const activeScale = await this.getActiveScaleFull(tx);
    const pairs = await tx.periodSubjectGrade.findMany({
      where: { academicPeriodId },
      select: { enrollmentId: true, subjectId: true },
      distinct: ['enrollmentId', 'subjectId'],
    });

    let count = 0;
    for (const pair of pairs) {
      await this.recalculateSingleFinalGrade(
        tx,
        pair.enrollmentId,
        pair.subjectId,
        academicYearId,
        activeScale,
      );
      count += 1;
    }
    return count;
  }

  // ===========================================================================
  // 7. CONSOLIDADO ANUAL, NIVELACIÓN FIN DE AÑO Y PROMOCIÓN POR ÁREAS
  // ===========================================================================

  async getConsolidatedGrades(
    query: { academicGroupId: string; subjectId?: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const group = await prisma.academicGroup.findFirst({
      where: { id: query.academicGroupId, deletedAt: null },
      include: {
        academicYear: true,
        campus: { select: { id: true, code: true, name: true } },
        shift: { select: { id: true, code: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
      },
    });
    if (!group) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Grupo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertCampusAccess(actor.sub, group.campusId);
    await this.abacService.assertCoordinatorGroupAccess(actor, group.id, group.academicYearId, 'ACADEMIC');

    // ABAC-01 para docentes
    let allowedSubjectIds: string[] | null = null;
    if (!this.abacService.hasGlobalGradesReadRole(actor)) {
      const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (!teacherProfile || !teacherProfile.isActive) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'No tienes un perfil docente activo para consultar consolidados (ABAC-01).',
          HttpStatus.FORBIDDEN,
        );
      }
      const isHomeroom = group.homeroomTeacherId === teacherProfile.id;
      if (!isHomeroom) {
        const loads = await prisma.teacherAssignment.findMany({
          where: {
            teacherId: teacherProfile.id,
            academicGroupId: group.id,
            isActive: true,
          },
          select: { subjectId: true },
        });
        allowedSubjectIds = loads.map((l) => l.subjectId);
        if (allowedSubjectIds.length === 0) {
          throw new DomainException(
            ErrorCode.FORBIDDEN_TEACHER_LOAD,
            'No tienes carga académica ni dirección de grupo en el grupo seleccionado (ABAC-01).',
            HttpStatus.FORBIDDEN,
          );
        }
        if (query.subjectId && !allowedSubjectIds.includes(query.subjectId)) {
          throw new DomainException(
            ErrorCode.FORBIDDEN_TEACHER_LOAD,
            'No tienes asignada esta asignatura en el grupo seleccionado (ABAC-01).',
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    const [activeScale, periodsRaw, enrollments, curriculumPlans] = await Promise.all([
      this.getActiveScaleFull(prisma),
      prisma.academicPeriod.findMany({
        where: { academicYearId: group.academicYearId },
        orderBy: { periodNumber: 'asc' },
      }),
      prisma.enrollment.findMany({
        where: {
          academicGroupId: group.id,
          academicYearId: group.academicYearId,
          status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
          deletedAt: null,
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
        },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      }),
      prisma.curriculumPlan.findMany({
        where: {
          academicYearId: group.academicYearId,
          gradeLevelId: group.gradeLevelId,
        },
        include: {
          subject: { include: { area: true } },
        },
      }),
    ]);

    const enrollmentIds = enrollments.map((e) => e.id);
    const subjectFilter = query.subjectId
      ? query.subjectId
      : allowedSubjectIds
        ? { in: allowedSubjectIds }
        : undefined;

    const [periodGrades, finalGrades] = await Promise.all([
      prisma.periodSubjectGrade.findMany({
        where: {
          enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
          academicPeriod: { academicYearId: group.academicYearId },
          ...(subjectFilter ? { subjectId: subjectFilter } : {}),
        },
        include: {
          subject: { include: { area: true } },
          performanceLevel: true,
        },
      }),
      prisma.finalSubjectGrade.findMany({
        where: {
          enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
          academicYearId: group.academicYearId,
          ...(subjectFilter ? { subjectId: subjectFilter } : {}),
        },
        include: {
          subject: { include: { area: true } },
          performanceLevel: true,
        },
      }),
    ]);

    // Catálogo de asignaturas relevantes
    const subjectInfoMap = new Map<
      string,
      {
        id: string;
        code: string;
        name: string;
        areaId: string;
        areaCode: string;
        areaName: string;
        areaWeightPct: number;
      }
    >();

    for (const cp of curriculumPlans) {
      if (query.subjectId && cp.subjectId !== query.subjectId) continue;
      if (allowedSubjectIds && !allowedSubjectIds.includes(cp.subjectId)) continue;
      subjectInfoMap.set(cp.subjectId, {
        id: cp.subject.id,
        code: cp.subject.code,
        name: cp.subject.name,
        areaId: cp.subject.area.id,
        areaCode: cp.subject.area.code,
        areaName: cp.subject.area.name,
        areaWeightPct: toNum(cp.areaWeightPct),
      });
    }
    for (const pg of periodGrades) {
      if (!subjectInfoMap.has(pg.subjectId)) {
        subjectInfoMap.set(pg.subjectId, {
          id: pg.subject.id,
          code: pg.subject.code,
          name: pg.subject.name,
          areaId: pg.subject.area.id,
          areaCode: pg.subject.area.code,
          areaName: pg.subject.area.name,
          areaWeightPct: 100,
        });
      }
    }

    const scaleMath = this.toScaleMath(activeScale);
    const periods = periodsRaw.map((p) => this.serializePeriod(p));
    const subjectsList = Array.from(subjectInfoMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    const rows = enrollments.map((enr) => {
      const enrPeriodGrades = periodGrades.filter((g) => g.enrollmentId === enr.id);
      const enrFinalGrades = finalGrades.filter((g) => g.enrollmentId === enr.id);

      const subjectSummaries = subjectsList.map((subj) => {
        const pMap: Record<string, number | null> = {};
        for (const p of periods) {
          const found = enrPeriodGrades.find(
            (g) => g.subjectId === subj.id && g.academicPeriodId === p.id,
          );
          pMap[p.id] = found ? toNum(found.finalPeriodScore) : null;
        }
        const fg = enrFinalGrades.find((f) => f.subjectId === subj.id) ?? null;

        return {
          subjectId: subj.id,
          subjectCode: subj.code,
          subjectName: subj.name,
          areaId: subj.areaId,
          areaName: subj.areaName,
          areaWeightPct: subj.areaWeightPct,
          periodScores: pMap,
          accumulatedScore: fg ? toNum(fg.accumulatedScore) : null,
          finalExamScore: fg && fg.finalExamScore !== null ? toNum(fg.finalExamScore) : null,
          finalExamObservation: fg?.finalExamObservation ?? null,
          yearEndRecovery: fg && fg.yearEndRecovery !== null ? toNum(fg.yearEndRecovery) : null,
          finalScore: fg ? toNum(fg.finalScore) : null,
          isPassed: fg ? fg.isPassed : null,
          performanceLevel: fg?.performanceLevel
            ? {
                code: fg.performanceLevel.code,
                label: fg.performanceLevel.label,
                badgeColorHex: fg.performanceLevel.badgeColorHex,
              }
            : null,
        };
      });

      // Evaluación de áreas para criterio de promoción (maxFailedAreasToPromote)
      const areaBuckets = new Map<
        string,
        { areaId: string; areaName: string; weightedSum: number; weightSum: number }
      >();
      for (const ss of subjectSummaries) {
        if (ss.finalScore === null) continue;
        const b = areaBuckets.get(ss.areaId) ?? {
          areaId: ss.areaId,
          areaName: ss.areaName,
          weightedSum: 0,
          weightSum: 0,
        };
        const w = ss.areaWeightPct > 0 ? ss.areaWeightPct : 100;
        b.weightedSum += ss.finalScore * w;
        b.weightSum += w;
        areaBuckets.set(ss.areaId, b);
      }

      const areaResults = Array.from(areaBuckets.values()).map((b) => {
        const areaScore = roundScore(
          b.weightedSum / b.weightSum,
          scaleMath.decimalPlaces,
          scaleMath.roundingMode,
        );
        return {
          areaId: b.areaId,
          areaName: b.areaName,
          areaScore,
          isPassed: areaScore >= scaleMath.passingScore - 1e-6,
        };
      });

      const failedAreasCount = areaResults.filter((a) => !a.isPassed).length;
      const evaluatedSubjects = subjectSummaries.filter((s) => s.finalScore !== null);
      const generalAverage =
        evaluatedSubjects.length > 0
          ? roundScore(
              evaluatedSubjects.reduce((acc, s) => acc + (s.finalScore ?? 0), 0) /
                evaluatedSubjects.length,
              scaleMath.decimalPlaces,
              scaleMath.roundingMode,
            )
          : null;

      let promotionStatus: 'SIN_NOTAS' | 'PROMOVIBLE' | 'EN_RIESGO_NIVELACION' | 'NO_PROMOVIBLE' =
        'SIN_NOTAS';
      if (areaResults.length > 0) {
        if (failedAreasCount === 0) {
          promotionStatus = 'PROMOVIBLE';
        } else if (failedAreasCount <= scaleMath.maxFailedAreasToPromote) {
          promotionStatus = 'EN_RIESGO_NIVELACION';
        } else {
          promotionStatus = 'NO_PROMOVIBLE';
        }
      }

      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        student: {
          ...enr.student,
          fullName: [
            enr.student.lastName,
            enr.student.secondLastName,
            enr.student.firstName,
            enr.student.middleName,
          ]
            .filter(Boolean)
            .join(' '),
        },
        subjects: subjectSummaries,
        areas: areaResults,
        generalAverage,
        failedAreasCount,
        promotionStatus,
      };
    });

    return {
      scale: activeScale,
      group,
      periods,
      subjects: subjectsList,
      rows,
    };
  }

  async recalculateGroupFinals(
    academicGroupId: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const group = await prisma.academicGroup.findFirst({
      where: { id: academicGroupId, deletedAt: null },
    });
    if (!group) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Grupo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.abacService.assertCampusAccess(actor.sub, group.campusId);
    await this.abacService.assertCoordinatorGroupAccess(actor, group.id, group.academicYearId, 'ACADEMIC');

    const activeScale = await this.getActiveScaleFull(prisma);
    const pairs = await prisma.periodSubjectGrade.findMany({
      where: {
        enrollment: { academicGroupId },
        academicPeriod: { academicYearId: group.academicYearId },
      },
      select: { enrollmentId: true, subjectId: true },
      distinct: ['enrollmentId', 'subjectId'],
    });

    await prisma.$transaction(async (tx) => {
      for (const pair of pairs) {
        await this.recalculateSingleFinalGrade(
          tx,
          pair.enrollmentId,
          pair.subjectId,
          group.academicYearId,
          activeScale,
        );
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'FINAL_GRADES_RECALCULATED',
      entityType: 'AcademicGroup',
      entityId: academicGroupId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: { recalculatedCount: pairs.length },
    });

    return { recalculatedCount: pairs.length };
  }

  async saveYearEndRecovery(
    dto: YearEndRecoveryUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const enrollment = await prisma.enrollment.findFirst({
      where: { id: dto.enrollmentId, academicYearId: dto.academicYearId, deletedAt: null },
      include: { academicYear: true, academicGroup: true },
    });
    if (!enrollment) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Matrícula no encontrada para el año lectivo indicado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherLoadAccess(
      actor,
      enrollment.academicGroupId,
      dto.subjectId,
      'write',
    );

    if (enrollment.academicYear.isClosed && !actor.permissions.includes('grades:modify_closed')) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'El año lectivo está cerrado. Se requiere permiso grades:modify_closed para modificar la nivelación final (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    const activeScale = await this.getActiveScaleFull(prisma);
    const scaleMath = this.toScaleMath(activeScale);

    if (!scaleMath.enableYearEndRecovery && dto.yearEndRecovery !== null) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La escala 5D activa tiene deshabilitada la nivelación de fin de año.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (dto.yearEndRecovery !== null) {
      this.assertScoreInScaleRange(
        dto.yearEndRecovery,
        scaleMath,
        'yearEndRecovery',
        'La nivelación de fin de año',
      );
    }

    const existing = await prisma.finalSubjectGrade.findUnique({
      where: {
        enrollmentId_subjectId_academicYearId: {
          enrollmentId: dto.enrollmentId,
          subjectId: dto.subjectId,
          academicYearId: dto.academicYearId,
        },
      },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Aún no existe calificación acumulada anual para registrar nivelación final.',
        HttpStatus.NOT_FOUND,
      );
    }

    const accumulated = toNum(existing.accumulatedScore);
    const roundedRecovery =
      dto.yearEndRecovery !== null
        ? roundScore(dto.yearEndRecovery, scaleMath.decimalPlaces, scaleMath.roundingMode)
        : null;
    const finalScore =
      roundedRecovery !== null ? Math.max(accumulated, roundedRecovery) : accumulated;
    const level = resolvePerformanceLevel(
      finalScore,
      activeScale.performanceLevels as PerformanceLevelMath[],
    );

    const isPassed = finalScore >= scaleMath.passingScore - 1e-6;
    const updated = await prisma.finalSubjectGrade.update({
      where: { id: existing.id },
      data: {
        yearEndRecovery: roundedRecovery,
        finalScore,
        performanceLevelId: level?.id ?? null,
        isPassed,
        promotionStatus: resolveAnnualPromotionStatus(
          isPassed,
          scaleMath.enableYearEndRecovery,
          roundedRecovery,
        ),
      },
      include: { performanceLevel: true },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'YEAR_END_RECOVERY_SAVED',
      entityType: 'FinalSubjectGrade',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: { ...updated, reason: dto.reason ?? null },
    });

    return {
      ...updated,
      accumulatedScore: toNum(updated.accumulatedScore),
      yearEndRecovery: updated.yearEndRecovery !== null ? toNum(updated.yearEndRecovery) : null,
      finalScore: toNum(updated.finalScore),
    };
  }

  // ===========================================================================
  // FASE 5A — SIEE ADAPTATIVO, PARCIALES ÁGILES, NIVELACIONES Y CONVIVENCIA
  // ===========================================================================

  async getSieeConfig(academicYearId?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCurrentTenantGradingCapabilities();

    const targetYear =
      (academicYearId
        ? await prisma.academicYear.findFirst({
            where: { id: academicYearId, deletedAt: null },
            select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
          })
        : null) ??
      (await prisma.academicYear.findFirst({
        where: { deletedAt: null, status: { in: ['VIGENTE', 'INSCRIPCION'] }, isClosed: false },
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
        select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
      }));

    let scaleRaw =
      (targetYear
        ? await prisma.gradingScaleConfig.findFirst({
            where: { academicYearId: targetYear.id },
            include: {
              performanceLevels: { orderBy: { sortOrder: 'asc' } },
              evaluationComponents: { orderBy: { sortOrder: 'asc' } },
            },
          })
        : null) ??
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { createdAt: 'asc' },
      }));

    if (!scaleRaw) {
      await this.sieePresetService.seedColombiaMen(prisma, {
        academicYearId: targetYear?.id ?? null,
        gradingProfile: capabilities.gradingProfile,
      });
      scaleRaw = await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { createdAt: 'asc' },
      });
    }

    const periodsRaw = targetYear
      ? await prisma.academicPeriod.findMany({
          where: { academicYearId: targetYear.id },
          include: {
            academicYear: {
              select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
            },
            _count: {
              select: { indicators: true, activities: true, periodGrades: true, attendance: true },
            },
          },
          orderBy: { periodNumber: 'asc' },
        })
      : [];

    const periods = periodsRaw.map((p) => this.serializePeriod(p));
    const totalPeriodsWeightPct = Number(
      periods.reduce((acc, p) => acc + p.weightPct, 0).toFixed(2),
    );
    const serializedScale = scaleRaw ? this.serializeScale(scaleRaw) : null;
    const rangeValidation = serializedScale
      ? validatePerformanceScaleRanges(
          serializedScale.performanceLevels,
          serializedScale.minScore,
          serializedScale.maxScore,
          serializedScale.decimalPlaces,
        )
      : { valid: false, errors: ['Sin escala SIEE configurada.'] };

    const levelConfigsResp = serializedScale
      ? await this.performanceOnlyService.listSieeLevelConfigs(serializedScale.id)
      : { levelConfigs: [] };

    return {
      gradingProfile: capabilities.gradingProfile,
      capabilities,
      academicYear: targetYear,
      scale: serializedScale,
      levelConfigs: levelConfigsResp.levelConfigs,
      rangeValidation,
      periods,
      totalPeriodsWeightPct,
    };
  }

  async upsertSieeConfig(
    dto: SieeConfigPutInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCurrentTenantGradingCapabilities();

    const effectiveBehaviorGrading = capabilities.allowBehaviorModule
      ? dto.enableBehaviorGrading
      : false;

    if (dto.periodsCount !== undefined) {
      const activeYears = await prisma.academicYear.findMany({
        where: { deletedAt: null, status: { in: ['VIGENTE', 'INSCRIPCION'] }, isClosed: false },
        select: {
          yearCode: true,
          name: true,
          _count: { select: { periods: true } },
        },
      });
      const exceeding = activeYears.find((y) => y._count.periods > dto.periodsCount);
      if (exceeding) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `No puedes reducir la cantidad de periodos a ${dto.periodsCount} porque "${exceeding.name}" ya tiene ${exceeding._count.periods} periodo(s) creados.`,
          HttpStatus.BAD_REQUEST,
          [
            {
              field: 'periodsCount',
              message: `El año ${exceeding.yearCode} ya tiene ${exceeding._count.periods} periodos creados.`,
            },
          ],
        );
      }
    }

    const existing =
      (dto.academicYearId
        ? await prisma.gradingScaleConfig.findFirst({
            where: { academicYearId: dto.academicYearId },
            include: {
              performanceLevels: { orderBy: { sortOrder: 'asc' } },
              evaluationComponents: { orderBy: { sortOrder: 'asc' } },
            },
          })
        : null) ??
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { createdAt: 'asc' },
      }));

    const evaluationModel =
      capabilities.gradingProfile === 'PARTIAL_SIMPLE'
        ? 'DIRECT_PERIOD_GRADE'
        : capabilities.gradingProfile === 'PERFORMANCE_ONLY'
          ? 'ACHIEVEMENT_INDICATORS'
          : 'WEIGHTED_COMPONENTS';

    const saved = existing
      ? await prisma.gradingScaleConfig.update({
          where: { id: existing.id },
          data: {
            ...(dto.name ? { name: dto.name } : {}),
            minScore: dto.minScore,
            maxScore: dto.maxScore,
            passingScore: dto.passingScore,
            decimalPlaces: dto.decimalPlaces,
            roundingMode: dto.roundingMode,
            evaluationModel,
            periodsCount: dto.periodsCount,
            maxAbsencePercent: dto.maxAbsencePercent,
            allowPartialWeights: dto.allowPartialWeights,
            ...(dto.allowTeacherComponentOverride !== undefined
              ? { allowTeacherComponentOverride: dto.allowTeacherComponentOverride }
              : {}),
            ...(dto.annualExamMode !== undefined ? { annualExamMode: dto.annualExamMode } : {}),
            ...(dto.annualExamWeightPct !== undefined
              ? {
                  annualExamWeightPct:
                    dto.annualExamMode === 'WEIGHTED_ANNUAL' ? dto.annualExamWeightPct : 0,
                }
              : {}),
            enableBehaviorGrading: effectiveBehaviorGrading,
            enablePeriodRecovery: dto.enablePeriodRecovery,
            periodRecoveryRule: dto.periodRecoveryRule,
            showRecoveryBadgeOnReport: dto.showRecoveryBadgeOnReport,
            ...(dto.enableYearEndRecovery !== undefined
              ? { enableYearEndRecovery: dto.enableYearEndRecovery }
              : {}),
            ...(dto.maxFailedAreasToPromote !== undefined
              ? { maxFailedAreasToPromote: dto.maxFailedAreasToPromote }
              : {}),
          },
          include: {
            performanceLevels: { orderBy: { sortOrder: 'asc' } },
            evaluationComponents: { orderBy: { sortOrder: 'asc' } },
          },
        })
      : await prisma.gradingScaleConfig.create({
          data: {
            academicYearId: dto.academicYearId ?? null,
            name: dto.name || 'Configuración SIEE Institucional',
            minScore: dto.minScore,
            maxScore: dto.maxScore,
            passingScore: dto.passingScore,
            decimalPlaces: dto.decimalPlaces,
            roundingMode: dto.roundingMode,
            evaluationModel,
            periodsCount: dto.periodsCount,
            maxAbsencePercent: dto.maxAbsencePercent,
            allowPartialWeights: dto.allowPartialWeights,
            ...(dto.allowTeacherComponentOverride !== undefined
              ? { allowTeacherComponentOverride: dto.allowTeacherComponentOverride }
              : {}),
            ...(dto.annualExamMode !== undefined ? { annualExamMode: dto.annualExamMode } : {}),
            ...(dto.annualExamWeightPct !== undefined
              ? {
                  annualExamWeightPct:
                    dto.annualExamMode === 'WEIGHTED_ANNUAL' ? dto.annualExamWeightPct : 0,
                }
              : {}),
            enableBehaviorGrading: effectiveBehaviorGrading,
            enablePeriodRecovery: dto.enablePeriodRecovery,
            periodRecoveryRule: dto.periodRecoveryRule,
            showRecoveryBadgeOnReport: dto.showRecoveryBadgeOnReport,
            enableYearEndRecovery: dto.enableYearEndRecovery ?? true,
            maxFailedAreasToPromote: dto.maxFailedAreasToPromote ?? 2,
            isActive: true,
          },
          include: {
            performanceLevels: { orderBy: { sortOrder: 'asc' } },
            evaluationComponents: { orderBy: { sortOrder: 'asc' } },
          },
        });

    // Mantener sincronizado con cfg_institucion.normative_rules_json (Configuración Global)
    const schoolCfg = await prisma.schoolConfig.findFirst({
      select: { id: true, normativeRulesJson: true },
    });
    if (schoolCfg) {
      const prevJson =
        schoolCfg.normativeRulesJson &&
        typeof schoolCfg.normativeRulesJson === 'object' &&
        !Array.isArray(schoolCfg.normativeRulesJson)
          ? (schoolCfg.normativeRulesJson as Record<string, unknown>)
          : {};
      await prisma.schoolConfig.update({
        where: { id: schoolCfg.id },
        data: {
          normativeRulesJson: {
            ...prevJson,
            academicPeriodsPerYear: saved.periodsCount,
            maxAbsencePercent: toNum(saved.maxAbsencePercent),
            enablePeriodRecovery: saved.enablePeriodRecovery,
            periodRecoveryRule: saved.periodRecoveryRule,
            showRecoveryBadgeOnReport: saved.showRecoveryBadgeOnReport,
            enableYearEndRecovery: saved.enableYearEndRecovery,
            enableBehaviorGrading: saved.enableBehaviorGrading,
          } as TenantPrisma.InputJsonValue,
        },
      });
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIEE_CONFIG_UPDATED',
      entityType: 'GradingScaleConfig',
      entityId: saved.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: saved,
    });

    return this.serializeScale(saved);
  }

  async replaceSieePerformanceScales(
    dto: SieeScalesPutInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scale =
      (dto.scaleConfigId
        ? await prisma.gradingScaleConfig.findUnique({
            where: { id: dto.scaleConfigId },
            include: { performanceLevels: { orderBy: { sortOrder: 'asc' } } },
          })
        : null) ??
      (dto.academicYearId
        ? await prisma.gradingScaleConfig.findFirst({
            where: { academicYearId: dto.academicYearId },
            include: { performanceLevels: { orderBy: { sortOrder: 'asc' } } },
          })
        : null) ??
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: { performanceLevels: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      }));

    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No existe una configuración SIEE activa para guardar la escala de desempeños.',
        HttpStatus.NOT_FOUND,
      );
    }

    const validation = validatePerformanceScaleRanges(
      dto.levels,
      toNum(scale.minScore),
      toNum(scale.maxScore),
      scale.decimalPlaces,
    );
    if (!validation.valid) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        validation.errors[0] || 'Los rangos de la Escala Nacional tienen solapamientos o huecos.',
        HttpStatus.BAD_REQUEST,
        validation.errors.map((message, idx) => ({ field: `levels.${idx}`, message })),
      );
    }

    // Verificar códigos únicos en el lote
    const seenCodes = new Set<string>();
    const normalizedLevels = dto.levels.map((lvl, idx) => {
      const code = (lvl.code?.trim() || lvl.nationalLevel).toUpperCase();
      if (seenCodes.has(code)) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El código "${code}" está repetido en los niveles de desempeño.`,
          HttpStatus.CONFLICT,
          [{ field: `levels.${idx}.code`, message: 'Código duplicado.' }],
        );
      }
      seenCodes.add(code);
      return {
        ...lvl,
        code,
        sortOrder: lvl.sortOrder ?? idx + 1,
      };
    });

    const updatedLevels = await prisma.$transaction(async (tx) => {
      const existingById = new Map(scale.performanceLevels.map((l) => [l.id, l]));
      const existingByCode = new Map(scale.performanceLevels.map((l) => [l.code, l]));
      const keptIds = new Set<string>();

      for (const lvl of normalizedLevels) {
        const match =
          (lvl.id ? existingById.get(lvl.id) : undefined) ?? existingByCode.get(lvl.code);
        if (match) {
          keptIds.add(match.id);
          await tx.performanceLevel.update({
            where: { id: match.id },
            data: {
              nationalLevel: lvl.nationalLevel,
              code: lvl.code,
              label: lvl.label,
              minScore: lvl.minScore,
              maxScore: lvl.maxScore,
              isPassing: lvl.isPassing,
              badgeColorHex: lvl.badgeColorHex,
              sortOrder: lvl.sortOrder,
            },
          });
        } else {
          const created = await tx.performanceLevel.create({
            data: {
              scaleConfigId: scale.id,
              nationalLevel: lvl.nationalLevel,
              code: lvl.code,
              label: lvl.label,
              minScore: lvl.minScore,
              maxScore: lvl.maxScore,
              isPassing: lvl.isPassing,
              badgeColorHex: lvl.badgeColorHex,
              sortOrder: lvl.sortOrder,
            },
          });
          keptIds.add(created.id);
        }
      }

      const toRemove = scale.performanceLevels
        .filter((l) => !keptIds.has(l.id))
        .map((l) => l.id);
      if (toRemove.length > 0) {
        await tx.performanceLevel.deleteMany({
          where: { id: { in: toRemove } },
        });
      }

      return tx.performanceLevel.findMany({
        where: { scaleConfigId: scale.id },
        orderBy: { sortOrder: 'asc' },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIEE_SCALES_REPLACED',
      entityType: 'GradingScaleConfig',
      entityId: scale.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: scale.performanceLevels,
      after: updatedLevels,
    });

    return updatedLevels.map((l) => ({
      id: l.id,
      scaleConfigId: l.scaleConfigId,
      nationalLevel: l.nationalLevel ?? null,
      code: l.code,
      label: l.label,
      minScore: toNum(l.minScore),
      maxScore: toNum(l.maxScore),
      isPassing: l.isPassing,
      badgeColorHex: l.badgeColorHex,
      sortOrder: l.sortOrder,
    }));
  }

  async initializeColombiaMenPreset(
    academicYearId: string | undefined,
    resetExistingScale: boolean,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCurrentTenantGradingCapabilities();
    const result = await this.sieePresetService.seedColombiaMen(prisma, {
      academicYearId: academicYearId ?? null,
      gradingProfile: capabilities.gradingProfile,
      resetExistingScale,
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIEE_PRESET_INITIALIZED',
      entityType: 'GradingScaleConfig',
      entityId: result.scaleId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: result,
    });

    return {
      ...result,
      siee: await this.getSieeConfig(result.academicYearId ?? academicYearId),
    };
  }

  // --- CRUD Parciales Ágiles (PARTIAL_SIMPLE) ---

  async listPartialAssessments(
    query: { teacherAssignmentId?: string; academicPeriodId?: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    if (!query.teacherAssignmentId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El parámetro teacherAssignmentId es obligatorio.',
        HttpStatus.BAD_REQUEST,
      );
    }

    await this.abacService.assertTeacherAssignmentAccess(actor, query.teacherAssignmentId, 'read');

    const rows = await prisma.gradeActivity.findMany({
      where: {
        teacherAssignmentId: query.teacherAssignmentId,
        deletedAt: null,
        ...(query.academicPeriodId ? { academicPeriodId: query.academicPeriodId } : {}),
      },
      include: { _count: { select: { scores: true } } },
      orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
    });

    return rows.map((r) => ({
      id: r.id,
      teacherAssignmentId: r.teacherAssignmentId,
      academicPeriodId: r.academicPeriodId,
      activityKind: r.activityKind,
      title: r.title,
      description: r.description,
      weightPct: r.weightPct !== null && r.weightPct !== undefined ? toNum(r.weightPct) : null,
      assessmentDate: r.dueDate ? r.dueDate.toISOString() : null,
      dueDate: r.dueDate ? r.dueDate.toISOString() : null,
      orderIndex: r.orderIndex,
      scoresCount: r._count.scores,
    }));
  }

  async createPartialAssessment(
    dto: PartialAssessmentCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assignment = await this.abacService.assertTeacherAssignmentAccess(
      actor,
      dto.teacherAssignmentId,
      'write',
    );
    const [period, activeScale, closedPolicy] = await Promise.all([
      prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } }),
      this.getActiveScaleFull(prisma),
      this.getClosedPeriodPolicy(),
    ]);
    if (!period) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Periodo académico no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (period.academicYearId !== assignment.academicGroup.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo académico no pertenece al año lectivo de la carga docente.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      closedModifyReason: dto.closedModifyReason,
      ...closedPolicy,
    });

    const existingCount = await prisma.gradeActivity.count({
      where: {
        teacherAssignmentId: dto.teacherAssignmentId,
        academicPeriodId: dto.academicPeriodId,
        deletedAt: null,
      },
    });

    const effectiveWeight = activeScale.allowPartialWeights ? (dto.weightPct ?? null) : null;
    if (activeScale.allowPartialWeights && effectiveWeight !== null) {
      const existingWeights = await prisma.gradeActivity.findMany({
        where: {
          teacherAssignmentId: dto.teacherAssignmentId,
          academicPeriodId: dto.academicPeriodId,
          deletedAt: null,
        },
        select: { weightPct: true },
      });
      const currentSum = existingWeights.reduce(
        (acc, w) => acc + (w.weightPct !== null ? toNum(w.weightPct) : 0),
        0,
      );
      if (currentSum + effectiveWeight > 100.01) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La suma de pesos de parciales (${(currentSum + effectiveWeight).toFixed(2)}%) supera el 100%.`,
          HttpStatus.BAD_REQUEST,
          [{ field: 'weightPct', message: `Peso disponible: ${(100 - currentSum).toFixed(2)}%.` }],
        );
      }
    }

    const created = await prisma.gradeActivity.create({
      data: {
        teacherAssignmentId: dto.teacherAssignmentId,
        academicPeriodId: dto.academicPeriodId,
        activityKind: 'PARTIAL',
        title: dto.title,
        description: dto.description ?? null,
        weightPct: effectiveWeight,
        dueDate: dto.assessmentDate ? new Date(dto.assessmentDate) : null,
        orderIndex: dto.orderIndex ?? existingCount + 1,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'PARTIAL_ASSESSMENT_CREATED_CLOSED_PERIOD'
        : 'PARTIAL_ASSESSMENT_CREATED',
      entityType: 'GradeActivity',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: { ...created, closedModifyReason: windowCheck.closedModifyReason },
    });

    return {
      id: created.id,
      teacherAssignmentId: created.teacherAssignmentId,
      academicPeriodId: created.academicPeriodId,
      activityKind: created.activityKind,
      title: created.title,
      description: created.description,
      weightPct: created.weightPct !== null ? toNum(created.weightPct) : null,
      assessmentDate: created.dueDate ? created.dueDate.toISOString() : null,
      dueDate: created.dueDate ? created.dueDate.toISOString() : null,
      orderIndex: created.orderIndex,
    };
  }

  async updatePartialAssessment(
    id: string,
    dto: PartialAssessmentUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradeActivity.findFirst({
      where: { id, deletedAt: null },
      include: {
        academicPeriod: true,
        teacherAssignment: { include: { academicGroup: true } },
      },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Parcial no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertTeacherAssignmentAccess(actor, existing.teacherAssignmentId, 'write');
    const [activeScale, closedPolicy] = await Promise.all([
      this.getActiveScaleFull(prisma),
      this.getClosedPeriodPolicy(),
    ]);

    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      existing.academicPeriod,
      {
        closedModifyReason: dto.closedModifyReason,
        ...closedPolicy,
      },
    );

    if (activeScale.allowPartialWeights && dto.weightPct !== undefined && dto.weightPct !== null) {
      const siblings = await prisma.gradeActivity.findMany({
        where: {
          teacherAssignmentId: existing.teacherAssignmentId,
          academicPeriodId: existing.academicPeriodId,
          deletedAt: null,
          id: { not: id },
        },
        select: { weightPct: true },
      });
      const othersSum = siblings.reduce(
        (acc, w) => acc + (w.weightPct !== null ? toNum(w.weightPct) : 0),
        0,
      );
      if (othersSum + dto.weightPct > 100.01) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La suma de pesos de parciales (${(othersSum + dto.weightPct).toFixed(2)}%) supera el 100%.`,
          HttpStatus.BAD_REQUEST,
          [{ field: 'weightPct', message: `Peso disponible: ${(100 - othersSum).toFixed(2)}%.` }],
        );
      }
    }

    const updated = await prisma.gradeActivity.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.weightPct !== undefined
          ? { weightPct: activeScale.allowPartialWeights ? dto.weightPct : null }
          : {}),
        ...(dto.assessmentDate !== undefined
          ? { dueDate: dto.assessmentDate ? new Date(dto.assessmentDate) : null }
          : {}),
        ...(dto.orderIndex !== undefined ? { orderIndex: dto.orderIndex } : {}),
      },
    });

    // Si cambió el peso, recalcular definitivas del periodo para los estudiantes con notas
    if (dto.weightPct !== undefined) {
      const scored = await prisma.activityScore.findMany({
        where: {
          activity: {
            teacherAssignmentId: existing.teacherAssignmentId,
            academicPeriodId: existing.academicPeriodId,
            deletedAt: null,
          },
        },
        select: { enrollmentId: true },
        distinct: ['enrollmentId'],
      });
      if (scored.length > 0) {
        await this.recalculatePeriodAndFinalForEnrollments(
          prisma,
          {
            academicGroupId: existing.teacherAssignment.academicGroupId,
            subjectId: existing.teacherAssignment.subjectId,
            academicPeriodId: existing.academicPeriodId,
            academicYearId: existing.teacherAssignment.academicGroup.academicYearId,
            teacherAssignmentId: existing.teacherAssignmentId,
            enrollmentIds: scored.map((s) => s.enrollmentId),
            periodIsClosed: existing.academicPeriod.status === 'CLOSED',
            closedOverride: windowCheck.isClosedOverride
              ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
              : null,
          },
          activeScale,
        );
      }
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PARTIAL_ASSESSMENT_UPDATED',
      entityType: 'GradeActivity',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return {
      id: updated.id,
      teacherAssignmentId: updated.teacherAssignmentId,
      academicPeriodId: updated.academicPeriodId,
      activityKind: updated.activityKind,
      title: updated.title,
      description: updated.description,
      weightPct: updated.weightPct !== null ? toNum(updated.weightPct) : null,
      assessmentDate: updated.dueDate ? updated.dueDate.toISOString() : null,
      dueDate: updated.dueDate ? updated.dueDate.toISOString() : null,
      orderIndex: updated.orderIndex,
    };
  }

  async deletePartialAssessment(
    id: string,
    closedModifyReason: string | undefined,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradeActivity.findFirst({
      where: { id, deletedAt: null },
      include: {
        academicPeriod: true,
        teacherAssignment: { include: { academicGroup: true } },
      },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Parcial no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertTeacherAssignmentAccess(actor, existing.teacherAssignmentId, 'write');
    const [activeScale, closedPolicy] = await Promise.all([
      this.getActiveScaleFull(prisma),
      this.getClosedPeriodPolicy(),
    ]);

    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      existing.academicPeriod,
      {
        closedModifyReason,
        ...closedPolicy,
      },
    );

    const affectedEnrollments = await prisma.activityScore.findMany({
      where: { activityId: id },
      select: { enrollmentId: true },
      distinct: ['enrollmentId'],
    });

    await prisma.gradeActivity.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    if (affectedEnrollments.length > 0) {
      await this.recalculatePeriodAndFinalForEnrollments(
        prisma,
        {
          academicGroupId: existing.teacherAssignment.academicGroupId,
          subjectId: existing.teacherAssignment.subjectId,
          academicPeriodId: existing.academicPeriodId,
          academicYearId: existing.teacherAssignment.academicGroup.academicYearId,
          teacherAssignmentId: existing.teacherAssignmentId,
          enrollmentIds: affectedEnrollments.map((s) => s.enrollmentId),
          periodIsClosed: existing.academicPeriod.status === 'CLOSED',
          closedOverride: windowCheck.isClosedOverride
            ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
            : null,
        },
        activeScale,
      );
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PARTIAL_ASSESSMENT_DELETED',
      entityType: 'GradeActivity',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { id, deleted: true };
  }

  // --- Guardado en lote de notas parciales (PARTIAL_SIMPLE) ---

  async savePartialGradesBulk(
    dto: PartialGradesBulkInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assignment = await this.abacService.assertTeacherAssignmentAccess(
      actor,
      dto.teacherAssignmentId,
      'write',
    );
    const [period, activeScale, closedPolicy] = await Promise.all([
      prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } }),
      this.getActiveScaleFull(prisma),
      this.getClosedPeriodPolicy(),
    ]);
    if (!period) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Periodo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    const scaleMath = this.toScaleMath(activeScale);
    const assessmentIds = Array.from(new Set(dto.grades.map((g) => g.partialAssessmentId)));
    const enrollmentIds = Array.from(new Set(dto.grades.map((g) => g.enrollmentId)));

    const [validAssessments, validEnrollments, lockedGradesCount] = await Promise.all([
      prisma.gradeActivity.findMany({
        where: {
          id: { in: assessmentIds },
          teacherAssignmentId: dto.teacherAssignmentId,
          academicPeriodId: dto.academicPeriodId,
          deletedAt: null,
        },
        select: { id: true },
      }),
      prisma.enrollment.findMany({
        where: {
          id: { in: enrollmentIds },
          academicGroupId: assignment.academicGroupId,
          academicYearId: assignment.academicGroup.academicYearId,
          deletedAt: null,
        },
        select: { id: true },
      }),
      prisma.periodSubjectGrade.count({
        where: {
          enrollmentId: { in: enrollmentIds },
          subjectId: assignment.subjectId,
          academicPeriodId: dto.academicPeriodId,
          isLocked: true,
        },
      }),
    ]);

    if (validAssessments.length !== assessmentIds.length) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Uno o más parciales no pertenecen a la carga docente o periodo seleccionado.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (validEnrollments.length !== enrollmentIds.length) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Una o más matrículas no pertenecen al grupo académico de esta carga docente.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(
      prisma,
      dto.academicPeriodId,
      { academicYearId: assignment.academicGroup.academicYearId, periodNumber: period.periodNumber },
    );
    if (enrollmentIds.some((id) => excludedEnrollmentIds.has(id))) {
      throw new DomainException(
        ErrorCode.ENROLLMENT_NOT_ACTIVE_IN_PERIOD,
        'Uno o más estudiantes no están habilitados (chequeados) en este periodo académico.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      hasLockedGrade: lockedGradesCount > 0,
      closedModifyReason: dto.closedModifyReason,
      ...closedPolicy,
    });

    for (let i = 0; i < dto.grades.length; i += 1) {
      const g = dto.grades[i];
      if (g.score !== null) {
        this.assertScoreInScaleRange(g.score, scaleMath, `grades.${i}.score`, 'La nota parcial');
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const item of dto.grades) {
        if (item.score === null) {
          await tx.activityScore.deleteMany({
            where: {
              activityId: item.partialAssessmentId,
              enrollmentId: item.enrollmentId,
            },
          });
        } else {
          const rounded = roundScore(item.score, scaleMath.decimalPlaces, scaleMath.roundingMode);
          await tx.activityScore.upsert({
            where: {
              activityId_enrollmentId: {
                activityId: item.partialAssessmentId,
                enrollmentId: item.enrollmentId,
              },
            },
            update: {
              score: rounded,
              observations: item.observation ?? null,
              gradedById: actor.sub,
            },
            create: {
              activityId: item.partialAssessmentId,
              enrollmentId: item.enrollmentId,
              score: rounded,
              observations: item.observation ?? null,
              gradedById: actor.sub,
            },
          });
        }
      }

      await this.recalculatePeriodAndFinalForEnrollments(
        tx,
        {
          academicGroupId: assignment.academicGroupId,
          subjectId: assignment.subjectId,
          academicPeriodId: dto.academicPeriodId,
          academicYearId: assignment.academicGroup.academicYearId,
          teacherAssignmentId: dto.teacherAssignmentId,
          enrollmentIds,
          periodIsClosed: period.status === 'CLOSED',
          closedOverride: windowCheck.isClosedOverride
            ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
            : null,
        },
        activeScale,
      );
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_MODIFIED_IN_CLOSED_PERIOD'
        : 'PARTIAL_GRADES_BULK_SAVED',
      entityType: 'PeriodSubjectGrade',
      entityId: dto.academicPeriodId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        teacherAssignmentId: dto.teacherAssignmentId,
        academicPeriodId: dto.academicPeriodId,
        savedItems: dto.grades.length,
        affectedStudents: enrollmentIds.length,
        closedModifyReason: windowCheck.closedModifyReason,
      },
    });

    return {
      savedItems: dto.grades.length,
      affectedStudents: enrollmentIds.length,
      isClosedOverride: windowCheck.isClosedOverride,
    };
  }

  // --- Nivelación / Recuperación de Periodo (capa transversal 5A/5B/5C) ---

  async upsertPeriodRecovery(
    dto: PeriodRecoveryUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    let academicGroupId = dto.academicGroupId;
    let subjectId = dto.subjectId;
    let academicYearId: string;

    if (dto.teacherAssignmentId) {
      const assignment = await this.abacService.assertTeacherAssignmentAccess(
        actor,
        dto.teacherAssignmentId,
        'write',
      );
      academicGroupId = assignment.academicGroupId;
      subjectId = assignment.subjectId;
      academicYearId = assignment.academicGroup.academicYearId;
    } else if (academicGroupId && subjectId) {
      const access = await this.abacService.assertTeacherLoadAccess(
        actor,
        academicGroupId,
        subjectId,
        'write',
      );
      academicYearId = access.group.academicYearId;
    } else {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debes indicar teacherAssignmentId o el par (academicGroupId, subjectId).',
        HttpStatus.BAD_REQUEST,
      );
    }

    const [period, activeScale, closedPolicy, existingGrade] = await Promise.all([
      prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } }),
      this.getActiveScaleFull(prisma),
      this.getClosedPeriodPolicy(),
      prisma.periodSubjectGrade.findUnique({
        where: {
          enrollmentId_subjectId_academicPeriodId: {
            enrollmentId: dto.enrollmentId,
            subjectId,
            academicPeriodId: dto.academicPeriodId,
          },
        },
        include: { enrollment: { select: { academicGroupId: true } } },
      }),
    ]);

    if (!period) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Periodo académico no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (!existingGrade || existingGrade.enrollment.academicGroupId !== academicGroupId) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'El estudiante aún no tiene nota computada en este periodo para registrar nivelación.',
        HttpStatus.NOT_FOUND,
      );
    }

    const windowCheck = this.abacService.assertRecoveryWriteWindowAndLock(actor, period, {
      hasLockedGrade: existingGrade.isLocked,
      closedModifyReason: dto.closedModifyReason,
      ...closedPolicy,
    });

    const scaleMath = this.toScaleMath(activeScale);
    const piarAdj = await prisma.studentPiarSubjectAdjustment.findUnique({
      where: {
        enrollmentId_subjectId_academicPeriodId: {
          enrollmentId: dto.enrollmentId,
          subjectId: subjectId!,
          academicPeriodId: dto.academicPeriodId,
        },
      },
    });
    const groupForLevel = await prisma.academicGroup.findUnique({
      where: { id: academicGroupId },
      include: { gradeLevel: { select: { educationLevel: true } } },
    });
    const levelCfg = groupForLevel
      ? await this.performanceOnlyService.resolveEffectiveLevelConfig(
          prisma,
          activeScale.id,
          groupForLevel.gradeLevel.educationLevel,
        )
      : null;
    const effectivePassingScore =
      piarAdj?.hasReasonableAdjustment &&
      piarAdj.customPassingScore !== null &&
      piarAdj.customPassingScore !== undefined
        ? toNum(piarAdj.customPassingScore)
        : levelCfg?.passingScoreOverride ?? scaleMath.passingScore;

    const applied = this.periodRecoveryService.apply({
      computedScore: toNum(existingGrade.numericScore),
      recoveryScore: dto.recoveryScore,
      scale: { ...scaleMath, passingScore: effectivePassingScore },
      performanceLevels: activeScale.performanceLevels as PerformanceLevelMath[],
    });

    let updatedQualCode = existingGrade.qualitativeCode;
    let updatedQualLabel = existingGrade.qualitativeLabel;
    if (
      (existingGrade.isQualitative || levelCfg?.evaluationMode === 'MIXED') &&
      levelCfg &&
      levelCfg.qualitativeScale.length > 0
    ) {
      const targetNat = applied.performanceLevel?.nationalLevel;
      const qualMatch =
        (targetNat
          ? levelCfg.qualitativeScale.find((q) => q.nationalLevel === targetNat)
          : null) ?? levelCfg.qualitativeScale[0];
      if (qualMatch) {
        updatedQualCode = qualMatch.code;
        updatedQualLabel = qualMatch.label;
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.periodSubjectGrade.update({
        where: { id: existingGrade.id },
        data: {
          recoveryScore: applied.recoveryScore,
          recoveryDate:
            applied.recoveryScore !== null
              ? dto.recoveryDate
                ? new Date(dto.recoveryDate)
                : new Date()
              : null,
          recoveryObservation:
            applied.recoveryScore !== null ? (dto.recoveryObservation ?? null) : null,
          isRecovered: applied.isRecovered,
          finalPeriodScore: applied.finalScore,
          performanceLevelId: applied.performanceLevel?.id ?? null,
          qualitativeCode: updatedQualCode,
          qualitativeLabel: updatedQualLabel,
          ...(windowCheck.isClosedOverride
            ? {
                closedModifyReason: windowCheck.closedModifyReason,
                closedModifiedById: actor.sub,
              }
            : {}),
        },
        include: { performanceLevel: true },
      });

      await this.recalculateSingleFinalGrade(
        tx,
        dto.enrollmentId,
        subjectId!,
        academicYearId,
        activeScale,
      );

      return saved;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_MODIFIED_IN_CLOSED_PERIOD'
        : 'PERIOD_RECOVERY_SAVED',
      entityType: 'PeriodSubjectGrade',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: {
        numericScore: toNum(existingGrade.numericScore),
        recoveryScore:
          existingGrade.recoveryScore !== null ? toNum(existingGrade.recoveryScore) : null,
        finalPeriodScore: toNum(existingGrade.finalPeriodScore),
        isRecovered: existingGrade.isRecovered,
      },
      after: {
        numericScore: toNum(updated.numericScore),
        recoveryScore: updated.recoveryScore !== null ? toNum(updated.recoveryScore) : null,
        finalPeriodScore: toNum(updated.finalPeriodScore),
        isRecovered: updated.isRecovered,
        recoveryRule: activeScale.periodRecoveryRule,
        recoveryObservation: updated.recoveryObservation,
        closedModifyReason: windowCheck.closedModifyReason,
      },
    });

    return {
      id: updated.id,
      enrollmentId: updated.enrollmentId,
      computedScore: toNum(updated.numericScore),
      recoveryScore: updated.recoveryScore !== null ? toNum(updated.recoveryScore) : null,
      recoveryDate: updated.recoveryDate ? updated.recoveryDate.toISOString() : null,
      recoveryObservation: updated.recoveryObservation,
      isRecovered: updated.isRecovered,
      finalScore: toNum(updated.finalPeriodScore),
      performanceLevel: updated.performanceLevel
        ? {
            id: updated.performanceLevel.id,
            nationalLevel: updated.performanceLevel.nationalLevel ?? null,
            code: updated.performanceLevel.code,
            label: updated.performanceLevel.label,
            isPassing: updated.performanceLevel.isPassing,
            badgeColorHex: updated.performanceLevel.badgeColorHex,
          }
        : null,
    };
  }

  // --- Convivencia / Comportamiento por Periodo (Opcional) ---

  async getBehaviorGradesSheet(
    query: { academicGroupId: string; academicPeriodId: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCurrentTenantGradingCapabilities();
    const activeScale = await this.getActiveScaleFull(prisma);

    if (!capabilities.allowBehaviorModule || !activeScale.enableBehaviorGrading) {
      throw new DomainException(
        ErrorCode.BEHAVIOR_MODULE_DISABLED,
        'La valoración de convivencia/comportamiento está deshabilitada para esta institución.',
        HttpStatus.FORBIDDEN,
      );
    }

    const access = await this.abacService.assertBehaviorGroupAccess(
      actor,
      query.academicGroupId,
      'read',
    );
    const period = await prisma.academicPeriod.findUnique({ where: { id: query.academicPeriodId } });
    if (!period) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Periodo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(
      prisma,
      query.academicPeriodId,
      { academicYearId: access.group.academicYearId, periodNumber: period.periodNumber },
    );

    const enrollments = await prisma.enrollment.findMany({
      where: {
        academicGroupId: query.academicGroupId,
        academicYearId: access.group.academicYearId,
        status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
        deletedAt: null,
        ...(excludedEnrollmentIds.size > 0
          ? { id: { notIn: Array.from(excludedEnrollmentIds) } }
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
      },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
    });

    const records = await prisma.behaviorPeriodGrade.findMany({
      where: {
        academicGroupId: query.academicGroupId,
        academicPeriodId: query.academicPeriodId,
      },
      include: { performanceLevel: true },
    });
    const byEnrollment = new Map(records.map((r) => [r.enrollmentId, r]));

    return {
      group: access.group,
      period: this.serializePeriod(period),
      scale: activeScale,
      rows: enrollments.map((enr) => {
        const rec = byEnrollment.get(enr.id) ?? null;
        return {
          enrollmentId: enr.id,
          enrollmentCode: enr.enrollmentCode,
          student: {
            ...enr.student,
            fullName: [
              enr.student.lastName,
              enr.student.secondLastName,
              enr.student.firstName,
              enr.student.middleName,
            ]
              .filter(Boolean)
              .join(' '),
          },
          behaviorGrade: rec
            ? {
                id: rec.id,
                numericScore: rec.numericScore !== null ? toNum(rec.numericScore) : null,
                performanceLevelId: rec.performanceLevelId,
                performanceLevel: rec.performanceLevel
                  ? {
                      id: rec.performanceLevel.id,
                      nationalLevel: rec.performanceLevel.nationalLevel ?? null,
                      code: rec.performanceLevel.code,
                      label: rec.performanceLevel.label,
                      isPassing: rec.performanceLevel.isPassing,
                      badgeColorHex: rec.performanceLevel.badgeColorHex,
                    }
                  : null,
                observation: rec.observation,
                updatedAt: rec.updatedAt.toISOString(),
              }
            : null,
        };
      }),
    };
  }

  async saveBehaviorGradesBulk(
    dto: BehaviorGradesBulkInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCurrentTenantGradingCapabilities();
    const [activeScale, period, closedPolicy] = await Promise.all([
      this.getActiveScaleFull(prisma),
      prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } }),
      this.getClosedPeriodPolicy(),
    ]);

    if (!capabilities.allowBehaviorModule || !activeScale.enableBehaviorGrading) {
      throw new DomainException(
        ErrorCode.BEHAVIOR_MODULE_DISABLED,
        'La valoración de convivencia/comportamiento está deshabilitada para esta institución.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (!period) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Periodo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    const access = await this.abacService.assertBehaviorGroupAccess(
      actor,
      dto.academicGroupId,
      'write',
    );
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      closedModifyReason: dto.closedModifyReason,
      ...closedPolicy,
    });

    const scaleMath = this.toScaleMath(activeScale);
    const validLevelIds = new Set(activeScale.performanceLevels.map((l) => l.id));
    const enrollmentIds = Array.from(new Set(dto.entries.map((e) => e.enrollmentId)));
    const validEnrollments = await prisma.enrollment.findMany({
      where: {
        id: { in: enrollmentIds },
        academicGroupId: dto.academicGroupId,
        academicYearId: access.group.academicYearId,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (validEnrollments.length !== enrollmentIds.length) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Una o más matrículas no pertenecen al grupo seleccionado.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(
      prisma,
      dto.academicPeriodId,
      { academicYearId: access.group.academicYearId, periodNumber: period.periodNumber },
    );
    if (enrollmentIds.some((id) => excludedEnrollmentIds.has(id))) {
      throw new DomainException(
        ErrorCode.ENROLLMENT_NOT_ACTIVE_IN_PERIOD,
        'Uno o más estudiantes no están habilitados (chequeados) en este periodo académico.',
        HttpStatus.BAD_REQUEST,
      );
    }

    for (let i = 0; i < dto.entries.length; i += 1) {
      const entry = dto.entries[i];
      if (entry.numericScore !== null && entry.numericScore !== undefined) {
        this.assertScoreInScaleRange(
          entry.numericScore,
          scaleMath,
          `entries.${i}.numericScore`,
          'La nota de convivencia',
        );
      }
      if (entry.performanceLevelId && !validLevelIds.has(entry.performanceLevelId)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El nivel de desempeño seleccionado para convivencia no pertenece a la escala activa.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    let savedCount = 0;
    await prisma.$transaction(async (tx) => {
      for (const entry of dto.entries) {
        const hasScore = entry.numericScore !== null && entry.numericScore !== undefined;
        const roundedScore = hasScore
          ? roundScore(entry.numericScore!, scaleMath.decimalPlaces, scaleMath.roundingMode)
          : null;
        const resolvedLevelId = hasScore
          ? resolvePerformanceLevel(
              roundedScore!,
              activeScale.performanceLevels as PerformanceLevelMath[],
            )?.id ?? entry.performanceLevelId ?? null
          : entry.performanceLevelId ?? null;

        if (!hasScore && !resolvedLevelId && !entry.observation?.trim()) {
          await tx.behaviorPeriodGrade.deleteMany({
            where: {
              enrollmentId: entry.enrollmentId,
              academicPeriodId: dto.academicPeriodId,
            },
          });
          continue;
        }

        await tx.behaviorPeriodGrade.upsert({
          where: {
            enrollmentId_academicPeriodId: {
              enrollmentId: entry.enrollmentId,
              academicPeriodId: dto.academicPeriodId,
            },
          },
          update: {
            academicGroupId: dto.academicGroupId,
            numericScore: roundedScore,
            performanceLevelId: resolvedLevelId,
            observation: entry.observation ?? null,
            gradedById: actor.sub,
          },
          create: {
            enrollmentId: entry.enrollmentId,
            academicPeriodId: dto.academicPeriodId,
            academicGroupId: dto.academicGroupId,
            numericScore: roundedScore,
            performanceLevelId: resolvedLevelId,
            observation: entry.observation ?? null,
            gradedById: actor.sub,
          },
        });
        savedCount += 1;
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_MODIFIED_IN_CLOSED_PERIOD'
        : 'BEHAVIOR_GRADES_SAVED',
      entityType: 'BehaviorPeriodGrade',
      entityId: dto.academicPeriodId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        academicGroupId: dto.academicGroupId,
        academicPeriodId: dto.academicPeriodId,
        savedCount,
        closedModifyReason: windowCheck.closedModifyReason,
      },
    });

    return { savedCount, isClosedOverride: windowCheck.isClosedOverride };
  }

  // --- Endpoint unificado GET /api/grading/gradebook?teachingLoadId=&periodId= ---

  async getGradebookByTeachingLoad(
    query: {
      teachingLoadId?: string;
      periodId?: string;
      academicGroupId?: string;
      subjectId?: string;
      academicPeriodId?: string;
      ensureDefaultPartial?: boolean;
    },
    actor: TenantAccessJwtPayload,
    meta?: RequestAuditMeta,
  ) {
    const resolvedPeriodId = query.periodId || query.academicPeriodId;
    if (!resolvedPeriodId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El parámetro periodId (o academicPeriodId) es obligatorio.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (query.teachingLoadId) {
      const assignment = await this.abacService.assertTeacherAssignmentAccess(
        actor,
        query.teachingLoadId,
        'read',
      );
      return this.getGradebookSheet(
        {
          academicGroupId: assignment.academicGroupId,
          subjectId: assignment.subjectId,
          academicPeriodId: resolvedPeriodId,
          ensureDefaultPartial: query.ensureDefaultPartial,
        },
        actor,
        meta,
      );
    }

    if (!query.academicGroupId || !query.subjectId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debes indicar teachingLoadId o el par (academicGroupId, subjectId).',
        HttpStatus.BAD_REQUEST,
      );
    }

    return this.getGradebookSheet(
      {
        academicGroupId: query.academicGroupId,
        subjectId: query.subjectId,
        academicPeriodId: resolvedPeriodId,
        ensureDefaultPartial: query.ensureDefaultPartial,
      },
      actor,
      meta,
    );
  }
}
