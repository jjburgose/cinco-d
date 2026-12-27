import { Injectable } from '@nestjs/common';
import type { GradingProfileCode } from '@cincod/shared-types';
import { TenantContextStorage } from '../../../core/tenancy/tenant-context.storage';
import {
  clampScore,
  computeActivitiesPeriodScore,
  computeAnnualSubjectScore,
  resolveAnnualPromotionStatus,
  resolvePerformanceLevel,
  roundScore,
} from '../grading-5d.math';
import { PeriodRecoveryService } from '../period-recovery.service';
import type {
  AnnualCalculationInput,
  AnnualCalculationOutput,
  IGradingStrategy,
  PeriodCalculationInput,
  PeriodCalculationOutput,
} from './grading-strategy.interface';
import { PartialSimpleStrategy } from './partial-simple.strategy';
import { PerformanceOnlyStrategy } from './performance-only.strategy';

/**
 * Estrategia de transición compatible con escuelas configuradas en perfiles de Fases 5B/5C
 * mientras se completan `PerformanceOnlyStrategy` (5B) e `Integral5DStrategy` (5C).
 */
class LegacyWeightedFallbackStrategy implements IGradingStrategy {
  constructor(
    readonly profile: GradingProfileCode,
    private readonly periodRecoveryService: PeriodRecoveryService,
  ) {}

  calculatePeriodGrade(input: PeriodCalculationInput): PeriodCalculationOutput {
    const { scale, performanceLevels, scoresByAssessmentId } = input;
    const activities = input.activities ?? [];
    const components = input.components ?? [];

    let computedScore: number | null = null;
    let componentBreakdown: PeriodCalculationOutput['componentBreakdown'] = [];

    if (activities.length > 0) {
      const calc = computeActivitiesPeriodScore(scale, components, activities, scoresByAssessmentId);
      computedScore = calc.numericScore;
      componentBreakdown = calc.componentBreakdown;
    } else if (
      input.directNumericScore !== null &&
      input.directNumericScore !== undefined &&
      Number.isFinite(input.directNumericScore)
    ) {
      computedScore = roundScore(
        clampScore(input.directNumericScore, scale.minScore, scale.maxScore),
        scale.decimalPlaces,
        scale.roundingMode,
      );
    }

    const absencesCount = Math.max(0, input.absencesCount ?? 0);
    const totalSessions = Math.max(0, input.totalAttendanceSessions ?? 0);
    const maxAbsPct = scale.maxAbsencePercent ?? 25;
    const absenceAlert =
      maxAbsPct > 0 && totalSessions > 0 && (absencesCount / totalSessions) * 100 > maxAbsPct + 1e-6;

    if (computedScore === null) {
      return {
        computedScore: null,
        recoveryScore: null,
        finalScore: null,
        isRecovered: false,
        performanceLevel: null,
        absenceAlert,
        usedWeightedMode: components.length > 0,
        componentBreakdown,
      };
    }

    if (
      input.recoveryScore !== null &&
      input.recoveryScore !== undefined &&
      scale.enablePeriodRecovery &&
      computedScore < scale.passingScore - 1e-6
    ) {
      const recovered = this.periodRecoveryService.apply({
        computedScore,
        recoveryScore: input.recoveryScore,
        scale,
        performanceLevels,
      });
      return {
        computedScore: recovered.computedScore,
        recoveryScore: recovered.recoveryScore,
        finalScore: recovered.finalScore,
        isRecovered: recovered.isRecovered,
        performanceLevel: recovered.performanceLevel,
        absenceAlert,
        usedWeightedMode: components.length > 0,
        componentBreakdown,
      };
    }

    return {
      computedScore,
      recoveryScore: null,
      finalScore: computedScore,
      isRecovered: false,
      performanceLevel: resolvePerformanceLevel(computedScore, performanceLevels),
      absenceAlert,
      usedWeightedMode: components.length > 0,
      componentBreakdown,
    };
  }

  calculateAnnualGrade(input: AnnualCalculationInput): AnnualCalculationOutput {
    const { scale, performanceLevels, periodEntries } = input;
    const annual = computeAnnualSubjectScore(
      periodEntries.map((e) => ({
        periodWeightPct: e.periodWeightPct,
        finalPeriodScore: e.finalPeriodScore,
      })),
      input.yearEndRecovery ?? null,
      scale,
    );
    const totalAbsences = periodEntries.reduce((acc, e) => acc + Math.max(0, e.absencesCount ?? 0), 0);
    return {
      periodsWeightedScore: annual.accumulatedScore,
      finalExamScore: input.finalExamScore ?? null,
      yearEndRecovery: annual.yearEndRecovery,
      finalScore: annual.finalScore,
      performanceLevel: resolvePerformanceLevel(annual.finalScore, performanceLevels),
      totalAbsences,
      isPassed: annual.isPassed,
      promotionStatus: resolveAnnualPromotionStatus(
        annual.isPassed,
        scale.enableYearEndRecovery,
        annual.yearEndRecovery,
      ),
      evaluatedWeightPct: annual.evaluatedWeightPct,
    };
  }
}

/**
 * Fábrica Strategy desacoplada por `tenant.gradingProfile`.
 * Nunca evalúa slugs ni nombres de colegio: conecta cada perfil con su estrategia oficial.
 */
@Injectable()
export class GradingStrategyFactory {
  private readonly strategies = new Map<GradingProfileCode, IGradingStrategy>();

  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    partialSimpleStrategy: PartialSimpleStrategy,
    performanceOnlyStrategy: PerformanceOnlyStrategy,
    periodRecoveryService: PeriodRecoveryService,
  ) {
    this.strategies.set('PARTIAL_SIMPLE', partialSimpleStrategy);
    this.strategies.set('PERFORMANCE_ONLY', performanceOnlyStrategy);
    this.strategies.set(
      'INTEGRAL_5D',
      new LegacyWeightedFallbackStrategy('INTEGRAL_5D', periodRecoveryService),
    );
  }

  getStrategy(profile: GradingProfileCode): IGradingStrategy {
    return this.strategies.get(profile) ?? this.strategies.get('PERFORMANCE_ONLY')!;
  }

  resolveForCurrentTenant(): IGradingStrategy {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const profile: GradingProfileCode = tenant.gradingProfile ?? 'PERFORMANCE_ONLY';
    return this.getStrategy(profile);
  }
}
