import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import { ErrorCode, type AnnualExamModeCode } from '@cincod/shared-types';
import {
  resolveInstitutionalSettings,
  type FinalExamScoreUpsertInput,
  type FinalExamScoresBulkInput,
  type IntegralScoresBulkInput,
  type TeacherGradeSubmissionInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  getExcludedEnrollmentIdsForPeriod,
  getTransferProtectedGradeKeys,
} from '../enrollments/enrollment-period-scope.helper';
import { ComponentCascadeService } from './component-cascade.service';
import {
  clampScore,
  resolvePerformanceLevel,
  roundScore,
  toNum,
  type PerformanceLevelMath,
  type ScaleMathConfig,
} from './grading-5d.math';
import { PerformanceOnlyService } from './performance-only.service';
import { GradingStrategyFactory } from './strategies/grading-strategy.factory';

type PrismaLike = TenantPrismaClient | Prisma.TransactionClient;

export interface IntegralAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class Integral5dService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly abacService: AbacService,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
    private readonly notificationsService: NotificationsService,
    private readonly componentCascadeService: ComponentCascadeService,
    private readonly performanceOnlyService: PerformanceOnlyService,
    private readonly strategyFactory: GradingStrategyFactory,
  ) {}

  private async getClosedPeriodPolicy(prisma: PrismaLike): Promise<{
    minReasonLength: number;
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
      minReasonLength: settings.closedPeriodJustificationMinLength,
      allowEditClosedPeriodGrades: settings.allowEditClosedPeriodGrades,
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
        'No existe una escala de evaluación 5D configurada.',
        HttpStatus.NOT_FOUND,
      );
    }
    return scale;
  }

  private toScaleMath(scale: Awaited<ReturnType<Integral5dService['getActiveScaleFull']>>): ScaleMathConfig {
    return {
      minScore: toNum(scale.minScore),
      maxScore: toNum(scale.maxScore),
      passingScore: toNum(scale.passingScore),
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode,
      evaluationModel: scale.evaluationModel,
      enablePeriodRecovery: scale.enablePeriodRecovery,
      periodRecoveryRule: scale.periodRecoveryRule,
      allowPartialWeights: scale.allowPartialWeights,
      allowTeacherComponentOverride: scale.allowTeacherComponentOverride,
      annualExamMode: scale.annualExamMode,
      annualExamWeightPct: toNum(scale.annualExamWeightPct),
      maxAbsencePercent: toNum(scale.maxAbsencePercent),
      enableBehaviorGrading: scale.enableBehaviorGrading,
      showRecoveryBadgeOnReport: scale.showRecoveryBadgeOnReport,
      enableYearEndRecovery: scale.enableYearEndRecovery,
      maxFailedAreasToPromote: scale.maxFailedAreasToPromote,
    };
  }

  private toPerfLevelsMath(
    scale: Awaited<ReturnType<Integral5dService['getActiveScaleFull']>>,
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

  /**
   * Recalcula calificaciones de periodo y definitiva anual para uno o varios estudiantes
   * después de modificar notas de actividades (planilla, entrega digital o evaluación en línea).
   * Compatible con `INTEGRAL_5D`, `PARTIAL_SIMPLE` y `PERFORMANCE_ONLY` (si una actividad en línea
   * sincroniza nota).
   */
  async recalculateForActivityStudents(
    tx: PrismaLike,
    params: {
      teacherAssignmentId: string;
      academicGroupId: string;
      academicYearId: string;
      subjectId: string;
      academicPeriodId: string;
      periodIsClosed: boolean;
      educationLevel: string;
      areaId: string;
      enrollmentIds: string[];
      closedOverride?: { reason: string; modifiedById: string } | null;
      syncDerivedPerformances?: boolean;
      gradedById?: string | null;
    },
  ) {
    if (params.enrollmentIds.length === 0) return;

    const scale = await this.getActiveScaleFull(tx);
    const scaleMath = this.toScaleMath(scale);
    const perfLevelsMath = this.toPerfLevelsMath(scale);
    const strategy = this.strategyFactory.resolveForCurrentTenant();

    const [effectiveCascade, levelConfig, activities, existingPeriodGrades, piarAdjustments, absenceGroups, sessionGroups] =
      await Promise.all([
        this.componentCascadeService.resolveEffectiveComponents(tx, {
          scaleConfigId: scale.id,
          educationLevel: params.educationLevel,
          areaId: params.areaId,
          subjectId: params.subjectId,
          teacherAssignmentId: params.teacherAssignmentId,
          allowTeacherComponentOverride: scale.allowTeacherComponentOverride,
        }),
        this.performanceOnlyService.resolveEffectiveLevelConfig(
          tx,
          scale.id,
          params.educationLevel,
        ),
        tx.gradeActivity.findMany({
          where: {
            teacherAssignmentId: params.teacherAssignmentId,
            academicPeriodId: params.academicPeriodId,
            deletedAt: null,
          },
          include: {
            scores: {
              where: { enrollmentId: { in: params.enrollmentIds } },
            },
            performanceLinks: {
              select: { learningPerformanceId: true },
            },
          },
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
        }),
        tx.periodSubjectGrade.findMany({
          where: {
            enrollmentId: { in: params.enrollmentIds },
            subjectId: params.subjectId,
            academicPeriodId: params.academicPeriodId,
          },
        }),
        tx.studentPiarSubjectAdjustment.findMany({
          where: {
            enrollmentId: { in: params.enrollmentIds },
            subjectId: params.subjectId,
            academicPeriodId: params.academicPeriodId,
            hasReasonableAdjustment: true,
          },
        }),
        tx.attendanceRecord.groupBy({
          by: ['enrollmentId'],
          where: {
            enrollmentId: { in: params.enrollmentIds },
            academicGroupId: params.academicGroupId,
            academicPeriodId: params.academicPeriodId,
            status: 'ABSENT',
            OR: [{ subjectId: params.subjectId }, { subjectId: null }],
          },
          _count: { id: true },
        }),
        tx.attendanceRecord.groupBy({
          by: ['enrollmentId'],
          where: {
            enrollmentId: { in: params.enrollmentIds },
            academicGroupId: params.academicGroupId,
            academicPeriodId: params.academicPeriodId,
            OR: [{ subjectId: params.subjectId }, { subjectId: null }],
          },
          _count: { id: true },
        }),
      ]);

    const existingByEnr = new Map(existingPeriodGrades.map((g) => [g.enrollmentId, g]));
    const piarByEnr = new Map(piarAdjustments.map((p) => [p.enrollmentId, p]));
    const absByEnr = new Map(absenceGroups.map((a) => [a.enrollmentId, a._count.id]));
    const sessByEnr = new Map(sessionGroups.map((s) => [s.enrollmentId, s._count.id]));

    const activitiesMath = activities.map((a) => ({
      id: a.id,
      evaluationComponentId: a.evaluationComponentId,
      weightPct: a.weightPct !== null && a.weightPct !== undefined ? toNum(a.weightPct) : 0,
    }));
    const partialAssessmentsMath = activities.map((a) => ({
      id: a.id,
      weightPct: a.weightPct !== null && a.weightPct !== undefined ? toNum(a.weightPct) : null,
    }));
    const activityPerformanceLinks = activities.flatMap((a) =>
      a.performanceLinks.map((pl) => ({
        activityId: a.id,
        learningPerformanceId: pl.learningPerformanceId,
      })),
    );

    const scoresByEnr = new Map<string, Map<string, number>>();
    for (const act of activities) {
      for (const s of act.scores) {
        let m = scoresByEnr.get(s.enrollmentId);
        if (!m) {
          m = new Map();
          scoresByEnr.set(s.enrollmentId, m);
        }
        m.set(act.id, toNum(s.score));
      }
    }

    const transferProtectedKeys = await getTransferProtectedGradeKeys(
      tx,
      params.academicPeriodId,
      params.subjectId,
    );

    for (const enrollmentId of params.enrollmentIds) {
      if (transferProtectedKeys.has(`${enrollmentId}::${params.subjectId}`)) {
        continue;
      }
      const existing = existingByEnr.get(enrollmentId) ?? null;
      const piar = piarByEnr.get(enrollmentId) ?? null;
      const studentScores = scoresByEnr.get(enrollmentId) ?? new Map<string, number>();
      const absCount = absByEnr.get(enrollmentId) ?? existing?.absencesCount ?? 0;
      const totalSessions = sessByEnr.get(enrollmentId) ?? 0;

      // Si estamos en PERFORMANCE_ONLY pero se calificó una actividad con vínculo dual a desempeño,
      // sincronizamos primero el puntaje derivado a eva_notas_desempenos antes de calcular la definitiva.
      if (params.syncDerivedPerformances !== false && activityPerformanceLinks.length > 0) {
        const groupedPerfScores = new Map<string, number[]>();
        for (const link of activityPerformanceLinks) {
          const val = studentScores.get(link.activityId);
          if (val !== undefined) {
            const arr = groupedPerfScores.get(link.learningPerformanceId) ?? [];
            arr.push(val);
            groupedPerfScores.set(link.learningPerformanceId, arr);
          }
        }
        for (const [perfId, vals] of groupedPerfScores.entries()) {
          if (vals.length === 0) continue;
          const avg = roundScore(
            clampScore(
              vals.reduce((a, b) => a + b, 0) / vals.length,
              scaleMath.minScore,
              scaleMath.maxScore,
            ),
            scaleMath.decimalPlaces,
            scaleMath.roundingMode,
          );
          const lvl = resolvePerformanceLevel(avg, perfLevelsMath);
          await tx.learningPerformanceScore.upsert({
            where: {
              learningPerformanceId_enrollmentId: {
                learningPerformanceId: perfId,
                enrollmentId,
              },
            },
            update: {
              numericScore: avg,
              performanceLevelId: lvl?.id ?? null,
              gradedById: params.gradedById ?? null,
            },
            create: {
              learningPerformanceId: perfId,
              enrollmentId,
              numericScore: avg,
              performanceLevelId: lvl?.id ?? null,
              gradedById: params.gradedById ?? null,
            },
          });
        }
      }

      // En PERFORMANCE_ONLY recalcular con los desempeños del periodo; en INTEGRAL_5D / PARTIAL_SIMPLE usar las actividades
      if (strategy.profile === 'PERFORMANCE_ONLY') {
        const perfScores = await tx.learningPerformanceScore.findMany({
          where: {
            enrollmentId,
            learningPerformance: {
              academicPeriodId: params.academicPeriodId,
              subjectId: params.subjectId,
              deletedAt: null,
              isActive: true,
            },
          },
          include: { learningPerformance: true },
        });
        const perfMap = new Map<string, number>();
        const perfMath = perfScores.map((ps) => {
          if (ps.numericScore !== null) perfMap.set(ps.learningPerformanceId, toNum(ps.numericScore));
          return {
            id: ps.learningPerformanceId,
            weightPct:
              ps.learningPerformance.weightPct !== null
                ? toNum(ps.learningPerformance.weightPct)
                : null,
            isPiarAdapted: ps.learningPerformance.isPiarAdapted,
          };
        });
        const directFallback =
          perfMap.size === 0 && studentScores.size > 0
            ? Array.from(studentScores.values()).reduce((a, b) => a + b, 0) / studentScores.size
            : null;
        const calc = strategy.calculatePeriodGrade({
          scale: scaleMath,
          performanceLevels: perfLevelsMath,
          learningPerformances: perfMath,
          levelConfig,
          scoresByAssessmentId: perfMap,
          directNumericScore: directFallback,
          recoveryScore:
            existing?.recoveryScore !== null && existing?.recoveryScore !== undefined
              ? toNum(existing.recoveryScore)
              : null,
          piarCustomPassingScore:
            piar?.customPassingScore !== null && piar?.customPassingScore !== undefined
              ? toNum(piar.customPassingScore)
              : null,
          isPiarEvaluated: Boolean(piar),
          absencesCount: absCount,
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
            isQualitative: Boolean(calc.isQualitative),
            qualitativeCode: calc.qualitativeCode ?? null,
            qualitativeLabel: calc.qualitativeLabel ?? null,
            isPiarEvaluated: Boolean(calc.isPiarEvaluated),
            absencesCount: absCount,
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
            isQualitative: Boolean(calc.isQualitative),
            qualitativeCode: calc.qualitativeCode ?? null,
            qualitativeLabel: calc.qualitativeLabel ?? null,
            isPiarEvaluated: Boolean(calc.isPiarEvaluated),
            absencesCount: absCount,
            absenceAlert: calc.absenceAlert,
            isLocked: params.periodIsClosed,
            closedModifyReason: params.closedOverride?.reason ?? null,
            closedModifiedById: params.closedOverride?.modifiedById ?? null,
          },
        });
      } else {
        const calc = strategy.calculatePeriodGrade({
          scale: scaleMath,
          performanceLevels: perfLevelsMath,
          partialAssessments: partialAssessmentsMath,
          levelConfig,
          components: effectiveCascade.components,
          activities: activitiesMath,
          activityPerformanceLinks,
          scoresByAssessmentId: studentScores,
          recoveryScore:
            existing?.recoveryScore !== null && existing?.recoveryScore !== undefined
              ? toNum(existing.recoveryScore)
              : null,
          piarCustomPassingScore:
            piar?.customPassingScore !== null && piar?.customPassingScore !== undefined
              ? toNum(piar.customPassingScore)
              : null,
          isPiarEvaluated: Boolean(piar),
          absencesCount: absCount,
          totalAttendanceSessions: totalSessions,
        });

        if (calc.computedScore === null || calc.finalScore === null) {
          continue;
        }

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
            isQualitative: Boolean(calc.isQualitative),
            qualitativeCode: calc.qualitativeCode ?? null,
            qualitativeLabel: calc.qualitativeLabel ?? null,
            isPiarEvaluated: Boolean(calc.isPiarEvaluated),
            absencesCount: absCount,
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
            isQualitative: Boolean(calc.isQualitative),
            qualitativeCode: calc.qualitativeCode ?? null,
            qualitativeLabel: calc.qualitativeLabel ?? null,
            isPiarEvaluated: Boolean(calc.isPiarEvaluated),
            absencesCount: absCount,
            absenceAlert: calc.absenceAlert,
            isLocked: params.periodIsClosed,
            closedModifyReason: params.closedOverride?.reason ?? null,
            closedModifiedById: params.closedOverride?.modifiedById ?? null,
          },
        });
      }

      await this.recalculateSingleFinalSubjectGrade(
        tx,
        enrollmentId,
        params.subjectId,
        params.academicYearId,
        scaleMath,
        perfLevelsMath,
      );
    }
  }

  async recalculateSingleFinalSubjectGrade(
    tx: PrismaLike,
    enrollmentId: string,
    subjectId: string,
    academicYearId: string,
    scaleMath: ScaleMathConfig,
    perfLevelsMath: PerformanceLevelMath[],
  ) {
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

    const calc = strategy.calculateAnnualGrade({
      scale: scaleMath,
      performanceLevels: perfLevelsMath,
      periodEntries: periodGrades.map((pg) => ({
        periodWeightPct: toNum(pg.academicPeriod.weightPct),
        finalPeriodScore: toNum(pg.finalPeriodScore),
        absencesCount: pg.absencesCount,
      })),
      finalExamScore:
        existingFinal?.finalExamScore !== null && existingFinal?.finalExamScore !== undefined
          ? toNum(existingFinal.finalExamScore)
          : null,
      yearEndRecovery:
        existingFinal?.yearEndRecovery !== null && existingFinal?.yearEndRecovery !== undefined
          ? toNum(existingFinal.yearEndRecovery)
          : null,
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

  /**
   * Guarda notas en lote para actividades de INTEGRAL_5D (con sincronización dual a desempeños
   * y recálculo inmediato de definitiva de periodo y anual).
   */
  async saveIntegralScoresBulk(
    dto: IntegralScoresBulkInput,
    actor: TenantAccessJwtPayload,
    meta: IntegralAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assignment = await this.abacService.assertTeacherAssignmentAccess(
      actor,
      dto.teacherAssignmentId,
      'write',
    );
    const period = await prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } });
    if (!period || period.academicYearId !== assignment.academicGroup.academicYearId) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no válido para esta carga docente.',
        HttpStatus.NOT_FOUND,
      );
    }

    const closedPolicy = await this.getClosedPeriodPolicy(prisma);
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      closedModifyReason: dto.closedModifyReason,
      minReasonLength: closedPolicy.minReasonLength,
      allowClosedPeriodEdit: closedPolicy.allowEditClosedPeriodGrades,
    });

    const scale = await this.getActiveScaleFull(prisma);
    const scaleMath = this.toScaleMath(scale);

    const validActivities = await prisma.gradeActivity.findMany({
      where: {
        teacherAssignmentId: assignment.id,
        academicPeriodId: period.id,
        deletedAt: null,
      },
      select: { id: true },
    });
    const validActIds = new Set(validActivities.map((a) => a.id));

    for (const item of dto.scores) {
      if (!validActIds.has(item.activityId)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Una de las actividades enviadas no pertenece a esta carga docente y periodo.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (
        item.score !== null &&
        (item.score < scaleMath.minScore - 1e-6 || item.score > scaleMath.maxScore + 1e-6)
      ) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `Todas las notas deben estar entre ${scaleMath.minScore} y ${scaleMath.maxScore}.`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const enrollmentIds = Array.from(new Set(dto.scores.map((s) => s.enrollmentId)));

    await prisma.$transaction(async (tx) => {
      for (const item of dto.scores) {
        if (item.score === null) {
          await tx.activityScore.deleteMany({
            where: { activityId: item.activityId, enrollmentId: item.enrollmentId },
          });
        } else {
          const rounded = roundScore(item.score, scaleMath.decimalPlaces, scaleMath.roundingMode);
          await tx.activityScore.upsert({
            where: {
              activityId_enrollmentId: {
                activityId: item.activityId,
                enrollmentId: item.enrollmentId,
              },
            },
            update: {
              score: rounded,
              observations: item.observations?.trim() || null,
              gradedById: actor.sub,
            },
            create: {
              activityId: item.activityId,
              enrollmentId: item.enrollmentId,
              score: rounded,
              observations: item.observations?.trim() || null,
              gradedById: actor.sub,
            },
          });
        }
      }

      await this.recalculateForActivityStudents(tx, {
        teacherAssignmentId: assignment.id,
        academicGroupId: assignment.academicGroupId,
        academicYearId: assignment.academicGroup.academicYearId,
        subjectId: assignment.subjectId,
        academicPeriodId: period.id,
        periodIsClosed: period.status === 'CLOSED',
        educationLevel: assignment.academicGroup.gradeLevel.educationLevel,
        areaId: assignment.subject.areaId,
        enrollmentIds,
        closedOverride: windowCheck.isClosedOverride
          ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
          : null,
        syncDerivedPerformances: true,
        gradedById: actor.sub,
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_MODIFIED_IN_CLOSED_PERIOD'
        : 'INTEGRAL_5D_SCORES_BULK_SAVED',
      entityType: 'PeriodSubjectGrade',
      entityId: assignment.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        teacherAssignmentId: assignment.id,
        academicPeriodId: period.id,
        cellsCount: dto.scores.length,
        affectedStudentsCount: enrollmentIds.length,
        closedModifyReason: windowCheck.closedModifyReason,
      },
    });

    return {
      savedCells: dto.scores.length,
      affectedStudents: enrollmentIds.length,
    };
  }

  /**
   * Registra o actualiza la Evaluación Final de Año (`eva_calificaciones_finales.final_exam_score`)
   * bajo el modo SIEE configurado (`WEIGHTED_ANNUAL` o `RECOVERY_ONLY`).
   */
  async saveFinalExamScore(
    dto: FinalExamScoreUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: IntegralAuditMeta,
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
        'El año lectivo está finalizado. Se requiere el permiso grades:modify_closed para modificar la evaluación final (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    const scale = await this.getActiveScaleFull(prisma);
    const scaleMath = this.toScaleMath(scale);
    const perfLevelsMath = this.toPerfLevelsMath(scale);
    const examMode: AnnualExamModeCode = scale.annualExamMode;

    if (examMode === 'DISABLED' && dto.finalExamScore !== null) {
      throw new DomainException(
        ErrorCode.ANNUAL_EXAM_DISABLED,
        'La Evaluación Final de Año se encuentra deshabilitada en la configuración SIEE del colegio.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (
      dto.finalExamScore !== null &&
      (dto.finalExamScore < scaleMath.minScore - 1e-6 ||
        dto.finalExamScore > scaleMath.maxScore + 1e-6)
    ) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La nota de evaluación final debe estar entre ${scaleMath.minScore} y ${scaleMath.maxScore}.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const periodGrades = await prisma.periodSubjectGrade.findMany({
      where: {
        enrollmentId: dto.enrollmentId,
        subjectId: dto.subjectId,
        academicPeriod: { academicYearId: dto.academicYearId },
      },
      include: { academicPeriod: { select: { weightPct: true } } },
    });

    if (periodGrades.length === 0) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'El estudiante aún no cuenta con calificaciones de periodo para calcular la definitiva anual.',
        HttpStatus.NOT_FOUND,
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

    const strategy = this.strategyFactory.resolveForCurrentTenant();
    const calc = strategy.calculateAnnualGrade({
      scale: scaleMath,
      performanceLevels: perfLevelsMath,
      periodEntries: periodGrades.map((pg) => ({
        periodWeightPct: toNum(pg.academicPeriod.weightPct),
        finalPeriodScore: toNum(pg.finalPeriodScore),
        absencesCount: pg.absencesCount,
      })),
      finalExamScore: dto.finalExamScore,
      yearEndRecovery:
        existing?.yearEndRecovery !== null && existing?.yearEndRecovery !== undefined
          ? toNum(existing.yearEndRecovery)
          : null,
    });

    if (
      examMode === 'RECOVERY_ONLY' &&
      dto.finalExamScore !== null &&
      calc.periodsWeightedScore >= scaleMath.passingScore - 1e-6
    ) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `En modo "Solo Recuperación", la evaluación final solo aplica para estudiantes con acumulado inferior a ${scaleMath.passingScore.toFixed(scaleMath.decimalPlaces)} (acumulado actual: ${calc.periodsWeightedScore.toFixed(scaleMath.decimalPlaces)}).`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await prisma.finalSubjectGrade.upsert({
      where: {
        enrollmentId_subjectId_academicYearId: {
          enrollmentId: dto.enrollmentId,
          subjectId: dto.subjectId,
          academicYearId: dto.academicYearId,
        },
      },
      update: {
        accumulatedScore: calc.periodsWeightedScore,
        finalExamScore: calc.finalExamScore,
        finalExamDate: calc.finalExamScore !== null ? new Date() : null,
        finalExamObservation: dto.finalExamObservation?.trim() || null,
        finalScore: calc.finalScore,
        performanceLevelId: calc.performanceLevel?.id ?? null,
        totalAbsences: calc.totalAbsences,
        isPassed: calc.isPassed,
        promotionStatus: calc.promotionStatus,
      },
      create: {
        enrollmentId: dto.enrollmentId,
        subjectId: dto.subjectId,
        academicYearId: dto.academicYearId,
        accumulatedScore: calc.periodsWeightedScore,
        finalExamScore: calc.finalExamScore,
        finalExamDate: calc.finalExamScore !== null ? new Date() : null,
        finalExamObservation: dto.finalExamObservation?.trim() || null,
        yearEndRecovery: calc.yearEndRecovery,
        finalScore: calc.finalScore,
        performanceLevelId: calc.performanceLevel?.id ?? null,
        totalAbsences: calc.totalAbsences,
        isPassed: calc.isPassed,
        promotionStatus: calc.promotionStatus,
      },
      include: { performanceLevel: true },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'FINAL_EXAM_SCORE_SAVED',
      entityType: 'FinalSubjectGrade',
      entityId: updated.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: existing,
      after: {
        ...updated,
        annualExamMode: examMode,
        reason: dto.reason ?? null,
      },
    });

    return {
      ...updated,
      accumulatedScore: toNum(updated.accumulatedScore),
      finalExamScore: updated.finalExamScore !== null ? toNum(updated.finalExamScore) : null,
      yearEndRecovery: updated.yearEndRecovery !== null ? toNum(updated.yearEndRecovery) : null,
      finalScore: toNum(updated.finalScore),
    };
  }

  async saveFinalExamScoresBulk(
    dto: FinalExamScoresBulkInput,
    actor: TenantAccessJwtPayload,
    meta: IntegralAuditMeta,
  ) {
    const results = [];
    for (const entry of dto.entries) {
      const saved = await this.saveFinalExamScore(
        {
          enrollmentId: entry.enrollmentId,
          subjectId: dto.subjectId,
          academicYearId: dto.academicYearId,
          finalExamScore: entry.finalExamScore,
          finalExamObservation: entry.finalExamObservation ?? null,
          reason: dto.reason,
        },
        actor,
        meta,
      );
      results.push(saved);
    }
    return { updatedCount: results.length, items: results };
  }

  // ===========================================================================
  // ENTREGAS DIGITALES Y ARCHIVOS ADJUNTOS DE ACTIVIDADES
  // ===========================================================================

  async uploadActivityAttachment(
    activityId: string,
    file: { buffer: Buffer; originalname: string; mimetype: string },
    actor: TenantAccessJwtPayload,
    meta: IntegralAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const activity = await prisma.gradeActivity.findFirst({
      where: { id: activityId, deletedAt: null },
      select: { id: true, teacherAssignmentId: true },
    });
    if (!activity) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Actividad no encontrada.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertTeacherAssignmentAccess(actor, activity.teacherAssignmentId, 'write');

    const stored = await this.storageService.saveTenantFile({
      buffer: file.buffer,
      originalFilename: file.originalname,
      declaredMime: file.mimetype,
      category: 'activities',
      visibility: 'SCHOOL_INTERNAL',
      uploadedById: actor.sub,
      maxBytes: 12 * 1024 * 1024,
    });

    await prisma.gradeActivity.update({
      where: { id: activity.id },
      data: { attachmentFileId: stored.id },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACTIVITY_ATTACHMENT_UPLOADED',
      entityType: 'GradeActivity',
      entityId: activity.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { fileId: stored.id, filename: stored.originalFilename, mime: stored.detectedMime },
    });

    return {
      fileId: stored.id,
      originalFilename: stored.originalFilename,
      detectedMime: stored.detectedMime,
      sizeBytes: stored.sizeBytes,
    };
  }

  async readActivityRelatedFile(fileId: string, actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const file = await prisma.storedFile.findFirst({
      where: { id: fileId, deletedAt: null },
    });
    if (!file) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Archivo no encontrado.', HttpStatus.NOT_FOUND);
    }

    // Permitir lectura a personal autorizado, docente o estudiante/acudiente matriculado en el colegio
    const hasStaff =
      this.abacService.hasGlobalGradesReadRole(actor) || actor.roles.includes('TEACHER');
    if (!hasStaff) {
      await this.abacService.resolveActiveStudentEnrollment(actor);
    }

    const buffer = await this.storageService.readTenantFile(file.storageKey);
    return {
      buffer,
      mime: file.detectedMime,
      originalFilename: file.originalFilename,
    };
  }

  async listActivitySubmissions(activityId: string, actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const activity = await prisma.gradeActivity.findFirst({
      where: { id: activityId, deletedAt: null },
      include: {
        teacherAssignment: {
          include: {
            academicGroup: { include: { gradeLevel: true } },
            subject: true,
          },
        },
        academicPeriod: true,
        attachmentFile: { select: { id: true, originalFilename: true, detectedMime: true, sizeBytes: true } },
        scores: true,
        submissions: {
          include: {
            attachmentFile: {
              select: { id: true, originalFilename: true, detectedMime: true, sizeBytes: true },
            },
          },
        },
      },
    });

    if (!activity) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Actividad no encontrada.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertTeacherAssignmentAccess(actor, activity.teacherAssignmentId, 'read');

    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(
      prisma,
      activity.academicPeriodId,
    );

    const enrollments = await prisma.enrollment.findMany({
      where: {
        academicGroupId: activity.teacherAssignment.academicGroupId,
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
            documentNumber: true,
            firstName: true,
            lastName: true,
            hasPiar: true,
          },
        },
      },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
    });

    const subByEnr = new Map(activity.submissions.map((s) => [s.enrollmentId, s]));
    const scoreByEnr = new Map(activity.scores.map((s) => [s.enrollmentId, s]));

    return {
      activity: {
        id: activity.id,
        title: activity.title,
        description: activity.description,
        activityCategory: activity.activityCategory,
        deliveryMode: activity.deliveryMode,
        dueDate: activity.dueDate,
        attachmentFile: activity.attachmentFile,
      },
      rows: enrollments.map((enr) => {
        const sub = subByEnr.get(enr.id) ?? null;
        const score = scoreByEnr.get(enr.id) ?? null;
        return {
          enrollmentId: enr.id,
          student: {
            id: enr.student.id,
            studentCode: enr.student.studentCode,
            documentNumber: enr.student.documentNumber,
            fullName: `${enr.student.lastName} ${enr.student.firstName}`.trim(),
            hasPiar: enr.student.hasPiar,
          },
          submission: sub
            ? {
                id: sub.id,
                status: sub.status,
                textResponse: sub.textResponse,
                attachmentFile: sub.attachmentFile,
                submittedAt: sub.submittedAt,
                teacherFeedback: sub.teacherFeedback,
                gradedAt: sub.gradedAt,
              }
            : null,
          score: score ? toNum(score.score) : null,
          observations: score?.observations ?? null,
        };
      }),
    };
  }

  async gradeStudentSubmission(
    submissionId: string,
    dto: TeacherGradeSubmissionInput,
    actor: TenantAccessJwtPayload,
    meta: IntegralAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const submission = await prisma.studentActivitySubmission.findUnique({
      where: { id: submissionId },
      include: {
        enrollment: { include: { student: { select: { userId: true } } } },
        activity: {
          include: {
            academicPeriod: true,
            teacherAssignment: {
              include: {
                academicGroup: { include: { gradeLevel: true } },
                subject: true,
              },
            },
          },
        },
      },
    });
    if (!submission || submission.activity.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Entrega estudiantil no encontrada.', HttpStatus.NOT_FOUND);
    }

    const assignment = await this.abacService.assertTeacherAssignmentAccess(
      actor,
      submission.activity.teacherAssignmentId,
      'write',
    );
    const closedPolicy = await this.getClosedPeriodPolicy(prisma);
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      submission.activity.academicPeriod,
      {
        closedModifyReason: dto.closedModifyReason,
        minReasonLength: closedPolicy.minReasonLength,
        allowClosedPeriodEdit: closedPolicy.allowEditClosedPeriodGrades,
      },
    );

    const scale = await this.getActiveScaleFull(prisma);
    const scaleMath = this.toScaleMath(scale);
    if (
      dto.score !== undefined &&
      dto.score !== null &&
      (dto.score < scaleMath.minScore - 1e-6 || dto.score > scaleMath.maxScore + 1e-6)
    ) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La calificación debe estar entre ${scaleMath.minScore} y ${scaleMath.maxScore}.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const subUpdated = await tx.studentActivitySubmission.update({
        where: { id: submission.id },
        data: {
          status: dto.status ?? 'GRADED',
          teacherFeedback: dto.teacherFeedback?.trim() || null,
          gradedAt: new Date(),
          gradedById: actor.sub,
        },
      });

      if (dto.score !== undefined && dto.score !== null) {
        const rounded = roundScore(dto.score, scaleMath.decimalPlaces, scaleMath.roundingMode);
        await tx.activityScore.upsert({
          where: {
            activityId_enrollmentId: {
              activityId: submission.activityId,
              enrollmentId: submission.enrollmentId,
            },
          },
          update: {
            score: rounded,
            observations: dto.teacherFeedback?.trim()?.slice(0, 255) || null,
            gradedById: actor.sub,
          },
          create: {
            activityId: submission.activityId,
            enrollmentId: submission.enrollmentId,
            score: rounded,
            observations: dto.teacherFeedback?.trim()?.slice(0, 255) || null,
            gradedById: actor.sub,
          },
        });

        await this.recalculateForActivityStudents(tx, {
          teacherAssignmentId: assignment.id,
          academicGroupId: assignment.academicGroupId,
          academicYearId: assignment.academicGroup.academicYearId,
          subjectId: assignment.subjectId,
          academicPeriodId: submission.activity.academicPeriodId,
          periodIsClosed: submission.activity.academicPeriod.status === 'CLOSED',
          educationLevel: assignment.academicGroup.gradeLevel.educationLevel,
          areaId: assignment.subject.areaId,
          enrollmentIds: [submission.enrollmentId],
          closedOverride: windowCheck.isClosedOverride
            ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
            : null,
          syncDerivedPerformances: true,
          gradedById: actor.sub,
        });
      }

      return subUpdated;
    });

    if (submission.enrollment.student.userId) {
      await this.notificationsService
        .notifyUsers({
          userIds: [submission.enrollment.student.userId],
          category: 'ACADEMIC_ACTIVITY',
          severity: 'SUCCESS',
          title: `Actividad calificada: ${submission.activity.title}`,
          message:
            dto.score !== undefined && dto.score !== null
              ? `Tu entrega en ${submission.activity.teacherAssignment.subject.name} recibió una calificación de ${dto.score.toFixed(scaleMath.decimalPlaces)}.`
              : `Tu docente revisó tu entrega en ${submission.activity.teacherAssignment.subject.name}.`,
          targetUrl: '/familia?section=activities',
          entityType: 'StudentActivitySubmission',
          entityId: submission.id,
        })
        .catch(() => {});
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACTIVITY_SUBMISSION_GRADED',
      entityType: 'StudentActivitySubmission',
      entityId: submission.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { status: updated.status, score: dto.score ?? null },
    });

    return updated;
  }
}
