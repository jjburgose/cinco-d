import { Injectable } from '@nestjs/common';
import type { GradingProfileCode } from '@cincod/shared-types';
import {
  clampScore,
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

/**
 * Estrategia Módulo 1 — PARTIAL_SIMPLE (Parciales Ágil).
 * - Calcula promedio simple de notas parciales o promedio ponderado cuando
 *   `scale.allowPartialWeights === true` y los pesos de los parciales definidos suman 100%.
 * - Aplica redondeo SIEE (`HALF_UP`, `TRUNCATE`, `CEIL`, `NONE`).
 * - Integra nivelaciones de periodo mediante `PeriodRecoveryService`.
 * - Asigna automáticamente la equivalencia a la Escala Nacional (`SUPERIOR`, `ALTO`, `BASICO`, `BAJO`).
 * - Calcula `absenceAlert` según `scale.maxAbsencePercent`.
 */
@Injectable()
export class PartialSimpleStrategy implements IGradingStrategy {
  readonly profile: GradingProfileCode = 'PARTIAL_SIMPLE';

  constructor(private readonly periodRecoveryService: PeriodRecoveryService) {}

  calculatePeriodGrade(input: PeriodCalculationInput): PeriodCalculationOutput {
    const { scale, performanceLevels, scoresByAssessmentId } = input;
    const assessments = input.partialAssessments ?? [];

    let rawComputed: number | null = null;
    let usedWeightedMode = false;

    if (assessments.length > 0) {
      const weights = assessments.map((a) =>
        a.weightPct !== null && a.weightPct !== undefined && a.weightPct > 0 ? a.weightPct : null,
      );
      const allHaveWeights = weights.every((w) => w !== null);
      const totalDeclaredWeight = allHaveWeights
        ? Number((weights as number[]).reduce((acc, w) => acc + w, 0).toFixed(2))
        : 0;
      const canUseWeights =
        Boolean(scale.allowPartialWeights) &&
        allHaveWeights &&
        Math.abs(totalDeclaredWeight - 100) <= 0.01;

      if (canUseWeights) {
        let weightedSum = 0;
        let scoredWeightSum = 0;
        for (const item of assessments) {
          const score = scoresByAssessmentId.get(item.id);
          if (score !== undefined && Number.isFinite(score)) {
            const w = item.weightPct ?? 0;
            weightedSum += clampScore(score, scale.minScore, scale.maxScore) * w;
            scoredWeightSum += w;
          }
        }
        if (scoredWeightSum > 0) {
          usedWeightedMode = true;
          rawComputed = weightedSum / scoredWeightSum;
        }
      } else {
        let sum = 0;
        let count = 0;
        for (const item of assessments) {
          const score = scoresByAssessmentId.get(item.id);
          if (score !== undefined && Number.isFinite(score)) {
            sum += clampScore(score, scale.minScore, scale.maxScore);
            count += 1;
          }
        }
        if (count > 0) {
          rawComputed = sum / count;
        }
      }
    } else if (
      input.directNumericScore !== null &&
      input.directNumericScore !== undefined &&
      Number.isFinite(input.directNumericScore)
    ) {
      rawComputed = clampScore(input.directNumericScore, scale.minScore, scale.maxScore);
    }

    const absencesCount = Math.max(0, input.absencesCount ?? 0);
    const totalSessions = Math.max(0, input.totalAttendanceSessions ?? 0);
    const maxAbsPct = scale.maxAbsencePercent ?? 25;
    const absenceAlert =
      maxAbsPct > 0 && totalSessions > 0 && (absencesCount / totalSessions) * 100 > maxAbsPct + 1e-6;

    if (rawComputed === null) {
      return {
        computedScore: null,
        recoveryScore: null,
        finalScore: null,
        isRecovered: false,
        performanceLevel: null,
        absenceAlert,
        usedWeightedMode,
        componentBreakdown: [],
      };
    }

    const computedScore = roundScore(
      clampScore(rawComputed, scale.minScore, scale.maxScore),
      scale.decimalPlaces,
      scale.roundingMode,
    );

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
        usedWeightedMode,
        componentBreakdown: [],
      };
    }

    return {
      computedScore,
      recoveryScore: null,
      finalScore: computedScore,
      isRecovered: false,
      performanceLevel: resolvePerformanceLevel(computedScore, performanceLevels),
      absenceAlert,
      usedWeightedMode,
      componentBreakdown: [],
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
    const performanceLevel = resolvePerformanceLevel(annual.finalScore, performanceLevels);
    const promotionStatus = resolveAnnualPromotionStatus(
      annual.isPassed,
      scale.enableYearEndRecovery,
      annual.yearEndRecovery,
    );

    return {
      periodsWeightedScore: annual.accumulatedScore,
      finalExamScore: input.finalExamScore ?? null,
      yearEndRecovery: annual.yearEndRecovery,
      finalScore: annual.finalScore,
      performanceLevel,
      totalAbsences,
      isPassed: annual.isPassed,
      promotionStatus,
      evaluatedWeightPct: annual.evaluatedWeightPct,
    };
  }
}
