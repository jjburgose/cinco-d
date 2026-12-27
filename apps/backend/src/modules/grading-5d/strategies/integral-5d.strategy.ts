import { Injectable } from '@nestjs/common';
import {
  DEFAULT_QUALITATIVE_SCALE_PREESCOLAR,
  type AnnualExamModeCode,
  type GradingProfileCode,
  type QualitativeScaleItem,
} from '@cincod/shared-types';
import {
  clampScore,
  computeActivitiesPeriodScore,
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
  DerivedPerformanceBreakdownItem,
  IGradingStrategy,
  PeriodCalculationInput,
  PeriodCalculationOutput,
} from './grading-strategy.interface';
import { PerformanceOnlyStrategy } from './performance-only.strategy';

function resolvePerformanceLevelWithCustomPassing(
  score: number,
  effectivePassingScore: number,
  performanceLevels: PerformanceLevelMath[],
): PerformanceLevelMath | null {
  const matched = resolvePerformanceLevel(score, performanceLevels);
  if (!matched) return null;
  if (score >= effectivePassingScore - 1e-6 && !matched.isPassing) {
    const lowestPassing = performanceLevels
      .filter((lvl) => lvl.isPassing)
      .sort((a, b) => a.minScore - b.minScore)[0];
    if (lowestPassing) return lowestPassing;
  }
  return matched;
}

function resolveQualitativeItemByScore(
  score: number,
  qualScale: readonly QualitativeScaleItem[],
  performanceLevels: PerformanceLevelMath[],
): QualitativeScaleItem | null {
  if (qualScale.length === 0) return null;
  const matchedNational = resolvePerformanceLevel(score, performanceLevels);
  if (matchedNational?.nationalLevel) {
    const exactNational = qualScale.find((q) => q.nationalLevel === matchedNational.nationalLevel);
    if (exactNational) return exactNational;
  }
  let best = qualScale[0];
  let bestDist = Infinity;
  for (const item of qualScale) {
    const dist = Math.abs(score - item.numericEquivalent);
    if (dist < bestDist - 1e-6) {
      bestDist = dist;
      best = item;
    }
  }
  return best;
}

/**
 * Estrategia Módulo 3 — INTEGRAL_5D (Fase 5C):
 * - Periodo:
 *   1. Si el nivel educativo está configurado como QUALITATIVE (ej. Preescolar Decreto 2247),
 *      delega cleanly a la lógica cualitativa por desempeños de `PerformanceOnlyStrategy`.
 *   2. En modo NUMERIC / MIXED: pondera actividades por componentes heredados en cascada
 *      (`GLOBAL → LEVEL → AREA → SUBJECT → TEACHING_LOAD`, incluyendo componente `isPeriodExam`
 *      cuando hace parte del 100%).
 *   3. Calcula la proyección dual por cada `LearningPerformance` ligado a actividades (`eva_actividad_desempenos`).
 *   4. Aplica nota aprobatoria diferencial PIAR (Decreto 1421), `PeriodRecoveryService` transversal y `absenceAlert`.
 * - Anual:
 *   Soporta los 3 modos configurables de Evaluación Final de Año:
 *   - `DISABLED`: promedio ponderado de periodos + nivelación anual opcional.
 *   - `WEIGHTED_ANNUAL`: periodos aportan `(100 - annualExamWeightPct)%` + examen anual `annualExamWeightPct%`.
 *   - `RECOVERY_ONLY`: el examen anual solo aplica cuando el estudiante reprueba el acumulado,
 *     usando la regla de nivelación SIEE (`CAP_AT_MIN_PASSING` / `REPLACE_IF_HIGHER` / `AVERAGE`).
 */
@Injectable()
export class Integral5dStrategy implements IGradingStrategy {
  readonly profile: GradingProfileCode = 'INTEGRAL_5D';

  constructor(
    private readonly periodRecoveryService: PeriodRecoveryService,
    private readonly performanceOnlyStrategy: PerformanceOnlyStrategy,
  ) {}

  calculatePeriodGrade(input: PeriodCalculationInput): PeriodCalculationOutput {
    const levelConfig = input.levelConfig ?? null;
    const evaluationMode = levelConfig?.evaluationMode ?? 'NUMERIC';

    // Compatibilidad automática con Preescolar cualitativo (Decreto 2247) incluso en colegios INTEGRAL_5D
    if (evaluationMode === 'QUALITATIVE') {
      return this.performanceOnlyStrategy.calculatePeriodGrade(input);
    }

    const { scale, performanceLevels, scoresByAssessmentId } = input;
    const components = input.components ?? [];
    const activities = input.activities ?? [];
    const links = input.activityPerformanceLinks ?? [];

    const effectivePassingScore = clampScore(
      input.piarCustomPassingScore ?? levelConfig?.passingScoreOverride ?? scale.passingScore,
      scale.minScore,
      scale.maxScore,
    );
    const isPiarEvaluated = Boolean(input.isPiarEvaluated);

    // Forzar evaluación por componentes cuando existen componentes configurados
    const effectiveScaleForActivities = {
      ...scale,
      evaluationModel: components.length > 0 ? ('WEIGHTED_COMPONENTS' as const) : scale.evaluationModel,
      passingScore: effectivePassingScore,
    };

    let computedScore: number | null = null;
    let componentBreakdown: PeriodCalculationOutput['componentBreakdown'] = [];

    if (activities.length > 0) {
      const calc = computeActivitiesPeriodScore(
        effectiveScaleForActivities,
        components,
        activities,
        scoresByAssessmentId,
      );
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

    // Proyección dual de desempeños vinculados (N:M actividades ↔ desempeños)
    const performanceBreakdown: DerivedPerformanceBreakdownItem[] = [];
    if (links.length > 0) {
      const activitiesByPerf = new Map<string, string[]>();
      for (const link of links) {
        const arr = activitiesByPerf.get(link.learningPerformanceId) ?? [];
        arr.push(link.activityId);
        activitiesByPerf.set(link.learningPerformanceId, arr);
      }

      for (const [perfId, actIds] of activitiesByPerf.entries()) {
        let sum = 0;
        let count = 0;
        for (const actId of actIds) {
          const s = scoresByAssessmentId.get(actId);
          if (s !== undefined && Number.isFinite(s)) {
            sum += clampScore(s, scale.minScore, scale.maxScore);
            count += 1;
          }
        }
        const avg =
          count > 0
            ? roundScore(sum / count, scale.decimalPlaces, scale.roundingMode)
            : null;
        performanceBreakdown.push({
          learningPerformanceId: perfId,
          average: avg,
          scoredActivitiesCount: count,
          totalLinkedActivities: actIds.length,
          performanceLevel:
            avg !== null
              ? resolvePerformanceLevelWithCustomPassing(
                  avg,
                  effectivePassingScore,
                  performanceLevels,
                )
              : null,
        });
      }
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
        isQualitative: false,
        qualitativeCode: null,
        qualitativeLabel: null,
        isPiarEvaluated,
        effectivePassingScore,
        absenceAlert,
        usedWeightedMode: components.length > 0,
        componentBreakdown,
        performanceBreakdown,
      };
    }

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
        scale: effectiveScaleForActivities,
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
    if (evaluationMode === 'MIXED') {
      const qualScale: readonly QualitativeScaleItem[] =
        levelConfig?.qualitativeScale && levelConfig.qualitativeScale.length > 0
          ? levelConfig.qualitativeScale
          : DEFAULT_QUALITATIVE_SCALE_PREESCOLAR;
      const matchedQual = resolveQualitativeItemByScore(finalScore, qualScale, performanceLevels);
      if (matchedQual) {
        qualitativeCode = matchedQual.code;
        qualitativeLabel = matchedQual.label;
      }
    }

    return {
      computedScore,
      recoveryScore,
      finalScore,
      isRecovered,
      performanceLevel: resolvedLevel,
      isQualitative: false,
      qualitativeCode,
      qualitativeLabel,
      isPiarEvaluated,
      effectivePassingScore,
      absenceAlert,
      usedWeightedMode: components.length > 0,
      componentBreakdown,
      performanceBreakdown,
    };
  }

  calculateAnnualGrade(input: AnnualCalculationInput): AnnualCalculationOutput {
    const { scale, performanceLevels, periodEntries } = input;
    const annualExamMode: AnnualExamModeCode = scale.annualExamMode ?? 'DISABLED';
    const annualExamWeightPct = Math.max(0, Math.min(50, scale.annualExamWeightPct ?? 0));

    // Paso 1: Acumulado ponderado de los periodos
    const baseAnnual = computeAnnualSubjectScore(
      periodEntries.map((e) => ({
        periodWeightPct: e.periodWeightPct,
        finalPeriodScore: e.finalPeriodScore,
      })),
      null,
      scale,
    );

    const periodsWeightedScore = baseAnnual.accumulatedScore;
    const finalExamScore =
      input.finalExamScore !== null &&
      input.finalExamScore !== undefined &&
      Number.isFinite(input.finalExamScore)
        ? roundScore(
            clampScore(input.finalExamScore, scale.minScore, scale.maxScore),
            scale.decimalPlaces,
            scale.roundingMode,
          )
        : null;

    const yearEndRecovery =
      input.yearEndRecovery !== null &&
      input.yearEndRecovery !== undefined &&
      Number.isFinite(input.yearEndRecovery)
        ? roundScore(
            clampScore(input.yearEndRecovery, scale.minScore, scale.maxScore),
            scale.decimalPlaces,
            scale.roundingMode,
          )
        : null;

    let scoreAfterAnnualExam = periodsWeightedScore;
    let annualExamPending = false;

    if (annualExamMode === 'WEIGHTED_ANNUAL' && annualExamWeightPct > 0) {
      if (finalExamScore !== null) {
        const periodsFactor = (100 - annualExamWeightPct) / 100;
        const examFactor = annualExamWeightPct / 100;
        const blended = periodsWeightedScore * periodsFactor + finalExamScore * examFactor;
        scoreAfterAnnualExam = roundScore(
          clampScore(blended, scale.minScore, scale.maxScore),
          scale.decimalPlaces,
          scale.roundingMode,
        );
      } else {
        annualExamPending = true;
      }
    } else if (annualExamMode === 'RECOVERY_ONLY') {
      if (periodsWeightedScore < scale.passingScore - 1e-6) {
        if (finalExamScore !== null) {
          const recovered = this.periodRecoveryService.apply({
            computedScore: periodsWeightedScore,
            recoveryScore: finalExamScore,
            scale,
            performanceLevels,
          });
          scoreAfterAnnualExam = recovered.finalScore;
        } else {
          annualExamPending = true;
        }
      }
    }

    // Paso 2: Nivelación final anual opcional si sigue por debajo de aprobatoria
    const finalScore =
      yearEndRecovery !== null && scale.enableYearEndRecovery
        ? Math.max(scoreAfterAnnualExam, yearEndRecovery)
        : scoreAfterAnnualExam;

    const isPassed = finalScore >= scale.passingScore - 1e-6;
    const totalAbsences = periodEntries.reduce(
      (acc, e) => acc + Math.max(0, e.absencesCount ?? 0),
      0,
    );
    const performanceLevel = resolvePerformanceLevel(finalScore, performanceLevels);
    const promotionStatus = resolveAnnualPromotionStatus(
      isPassed,
      scale.enableYearEndRecovery || annualExamMode === 'RECOVERY_ONLY',
      yearEndRecovery ?? (annualExamMode === 'RECOVERY_ONLY' ? finalExamScore : null),
    );

    return {
      periodsWeightedScore,
      finalExamScore,
      annualExamMode,
      annualExamWeightPct,
      annualExamPending,
      yearEndRecovery,
      finalScore,
      performanceLevel,
      totalAbsences,
      isPassed,
      promotionStatus,
      evaluatedWeightPct: baseAnnual.evaluatedWeightPct,
    };
  }
}
