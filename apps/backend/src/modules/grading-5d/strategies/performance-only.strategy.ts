import { Injectable } from '@nestjs/common';
import {
  DEFAULT_QUALITATIVE_SCALE_PREESCOLAR,
  type GradingProfileCode,
  type QualitativeScaleItem,
} from '@cincod/shared-types';
import {
  clampScore,
  computeAnnualSubjectScore,
  resolveAnnualPromotionStatus,
  resolvePerformanceLevel,
  roundScore,
  type PerformanceLevelMath,
} from '../grading-5d.math';
import { PeriodRecoveryService } from '../period-recovery.service';
import type {
  AnnualCalculationInput,
  AnnualCalculationOutput,
  IGradingStrategy,
  PeriodCalculationInput,
  PeriodCalculationOutput,
} from './grading-strategy.interface';

function resolveQualitativeItemByCode(
  code: string | null | undefined,
  scale: readonly QualitativeScaleItem[],
): QualitativeScaleItem | null {
  if (!code || scale.length === 0) return null;
  const norm = code.trim().toUpperCase();
  return (
    scale.find((item) => item.code.toUpperCase() === norm) ??
    scale.find((item) => item.shortCode.toUpperCase() === norm) ??
    scale.find((item) => item.nationalLevel.toUpperCase() === norm) ??
    null
  );
}

function resolveQualitativeItemByScore(
  score: number,
  qualScale: readonly QualitativeScaleItem[],
  performanceLevels: PerformanceLevelMath[],
): QualitativeScaleItem | null {
  if (qualScale.length === 0) return null;
  const matchedNational = resolvePerformanceLevel(score, performanceLevels);
  if (matchedNational?.nationalLevel) {
    const exactNational = qualScale.find(
      (q) => q.nationalLevel === matchedNational.nationalLevel,
    );
    if (exactNational) return exactNational;
  }

  let best = qualScale[0];
  let bestDist = Infinity;
  for (const item of qualScale) {
    const dist = Math.abs(score - item.numericEquivalent);
    if (dist < bestDist - 1e-6 || (Math.abs(dist - bestDist) <= 1e-6 && item.sortOrder < best.sortOrder)) {
      bestDist = dist;
      best = item;
    }
  }
  return best;
}

function resolvePerformanceLevelWithCustomPassing(
  score: number,
  effectivePassingScore: number,
  performanceLevels: PerformanceLevelMath[],
): PerformanceLevelMath | null {
  const matched = resolvePerformanceLevel(score, performanceLevels);
  if (!matched) return null;
  // Si el estudiante tiene nota mínima aprobatoria diferencial (PIAR o nivel) y la supera,
  // promover el desempeño desde BAJO hacia el nivel aprobatorio mínimo (BASICO).
  if (score >= effectivePassingScore - 1e-6 && !matched.isPassing) {
    const lowestPassing = performanceLevels
      .filter((lvl) => lvl.isPassing)
      .sort((a, b) => a.minScore - b.minScore)[0];
    if (lowestPassing) return lowestPassing;
  }
  return matched;
}

/**
 * Estrategia Módulo 2 — PERFORMANCE_ONLY (Evaluación por Desempeños — Fase 5B).
 * - Soporta valoración por banco de desempeños (`eva_desempenos_aprendizaje`) con promedio simple
 *   o ponderado cuando `levelConfig.allowPerformanceWeights === true` y los pesos suman 100%.
 * - Soporta 3 modos por nivel educativo (`eva_siee_niveles`):
 *   - `NUMERIC`: calificación numérica + Escala Nacional.
 *   - `QUALITATIVE`: valoración cualitativa por descriptor (ej. Preescolar — Decreto 2247).
 *   - `MIXED`: nota numérica + proyección cualitativa simultánea.
 * - Soporta ajustes razonables PIAR (nota mínima aprobatoria diferencial y trazabilidad `isPiarEvaluated`).
 * - Reutiliza `PeriodRecoveryService` (capa transversal 5A/5B/5C) y el cálculo de alertas de inasistencia.
 */
@Injectable()
export class PerformanceOnlyStrategy implements IGradingStrategy {
  readonly profile: GradingProfileCode = 'PERFORMANCE_ONLY';

  constructor(private readonly periodRecoveryService: PeriodRecoveryService) {}

  calculatePeriodGrade(input: PeriodCalculationInput): PeriodCalculationOutput {
    const { scale, performanceLevels, scoresByAssessmentId } = input;
    const performances = input.learningPerformances ?? [];
    const levelConfig = input.levelConfig ?? null;
    const evaluationMode = levelConfig?.evaluationMode ?? 'NUMERIC';
    const isQualitative = evaluationMode === 'QUALITATIVE';
    const qualScale: readonly QualitativeScaleItem[] =
      levelConfig?.qualitativeScale && levelConfig.qualitativeScale.length > 0
        ? levelConfig.qualitativeScale
        : DEFAULT_QUALITATIVE_SCALE_PREESCOLAR;

    const effectivePassingScore = clampScore(
      input.piarCustomPassingScore ?? levelConfig?.passingScoreOverride ?? scale.passingScore,
      scale.minScore,
      scale.maxScore,
    );
    const allowWeights = Boolean(levelConfig?.allowPerformanceWeights ?? scale.allowPartialWeights);
    const qualMap = input.qualitativeCodesByAssessmentId ?? new Map<string, string>();
    const isPiarEvaluated = Boolean(input.isPiarEvaluated);

    // Determinar puntuaciones numéricas por desempeño (en QUALITATIVE se usa numericEquivalent)
    const effectiveScoreByPerf = new Map<string, number>();
    for (const perf of performances) {
      if (isQualitative) {
        const qCode = qualMap.get(perf.id);
        const qItem = resolveQualitativeItemByCode(qCode, qualScale);
        if (qItem) {
          effectiveScoreByPerf.set(
            perf.id,
            clampScore(qItem.numericEquivalent, scale.minScore, scale.maxScore),
          );
          continue;
        }
      }
      const numScore = scoresByAssessmentId.get(perf.id);
      if (numScore !== undefined && Number.isFinite(numScore)) {
        effectiveScoreByPerf.set(perf.id, clampScore(numScore, scale.minScore, scale.maxScore));
      }
    }

    let rawComputed: number | null = null;
    let usedWeightedMode = false;

    if (performances.length > 0 && effectiveScoreByPerf.size > 0) {
      const standardPerfs = performances.filter((p) => !p.isPiarAdapted);
      const standardWeights = standardPerfs.map((p) =>
        p.weightPct !== null && p.weightPct !== undefined && p.weightPct > 0 ? p.weightPct : null,
      );
      const allStandardHaveWeights =
        standardPerfs.length > 0 && standardWeights.every((w) => w !== null);
      const totalDeclaredWeight = allStandardHaveWeights
        ? Number((standardWeights as number[]).reduce((acc, w) => acc + w, 0).toFixed(2))
        : 0;
      const canUseWeights =
        allowWeights && allStandardHaveWeights && Math.abs(totalDeclaredWeight - 100) <= 0.01;

      if (canUseWeights) {
        let weightedSum = 0;
        let scoredWeightSum = 0;
        for (const perf of performances) {
          const score = effectiveScoreByPerf.get(perf.id);
          if (score !== undefined && perf.weightPct !== null && perf.weightPct !== undefined && perf.weightPct > 0) {
            const w = perf.weightPct;
            weightedSum += score * w;
            scoredWeightSum += w;
          }
        }
        if (scoredWeightSum > 0) {
          usedWeightedMode = true;
          rawComputed = weightedSum / scoredWeightSum;
        }
      }

      if (rawComputed === null) {
        let sum = 0;
        let count = 0;
        for (const perf of performances) {
          const score = effectiveScoreByPerf.get(perf.id);
          if (score !== undefined) {
            sum += score;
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
        isQualitative,
        qualitativeCode: null,
        qualitativeLabel: null,
        isPiarEvaluated,
        effectivePassingScore,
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

    const effectiveScale = {
      ...scale,
      passingScore: effectivePassingScore,
    };

    let finalScore = computedScore;
    let recoveryScore: number | null = null;
    let isRecovered = false;
    let resolvedLevel: PerformanceLevelMath | null = null;

    if (
      input.recoveryScore !== null &&
      input.recoveryScore !== undefined &&
      scale.enablePeriodRecovery &&
      computedScore < effectivePassingScore - 1e-6
    ) {
      const recovered = this.periodRecoveryService.apply({
        computedScore,
        recoveryScore: input.recoveryScore,
        scale: effectiveScale,
        performanceLevels,
      });
      finalScore = recovered.finalScore;
      recoveryScore = recovered.recoveryScore;
      isRecovered = recovered.isRecovered;
      resolvedLevel = resolvePerformanceLevelWithCustomPassing(
        finalScore,
        effectivePassingScore,
        performanceLevels,
      );
    } else {
      resolvedLevel = resolvePerformanceLevelWithCustomPassing(
        computedScore,
        effectivePassingScore,
        performanceLevels,
      );
    }

    let qualitativeCode: string | null = null;
    let qualitativeLabel: string | null = null;

    if (evaluationMode === 'QUALITATIVE' || evaluationMode === 'MIXED') {
      const matchedQual = resolveQualitativeItemByScore(finalScore, qualScale, performanceLevels);
      if (matchedQual) {
        qualitativeCode = matchedQual.code;
        qualitativeLabel = matchedQual.label;
        if (isQualitative && !resolvedLevel) {
          resolvedLevel =
            performanceLevels.find((l) => l.nationalLevel === matchedQual.nationalLevel) ??
            resolvePerformanceLevel(finalScore, performanceLevels);
        }
      }
    }

    return {
      computedScore,
      recoveryScore,
      finalScore,
      isRecovered,
      performanceLevel: resolvedLevel,
      isQualitative,
      qualitativeCode,
      qualitativeLabel,
      isPiarEvaluated,
      effectivePassingScore,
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

    const totalAbsences = periodEntries.reduce(
      (acc, e) => acc + Math.max(0, e.absencesCount ?? 0),
      0,
    );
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
