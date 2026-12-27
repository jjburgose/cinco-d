import type {
  AnnualExamModeCode,
  AnnualPromotionStatusCode,
  NationalPerformanceLevelCode,
  PeriodRecoveryRuleCode,
} from '@cincod/shared-types';

export type RoundingModeValue = 'HALF_UP' | 'TRUNCATE' | 'CEIL' | 'NONE';
export type GradingModelValue =
  | 'DIRECT_PERIOD_GRADE'
  | 'WEIGHTED_COMPONENTS'
  | 'ACHIEVEMENT_INDICATORS';

export interface ScaleMathConfig {
  minScore: number;
  maxScore: number;
  passingScore: number;
  decimalPlaces: number;
  roundingMode: RoundingModeValue;
  evaluationModel: GradingModelValue;
  enablePeriodRecovery: boolean;
  periodRecoveryRule?: PeriodRecoveryRuleCode;
  allowPartialWeights?: boolean;
  allowTeacherComponentOverride?: boolean;
  annualExamMode?: AnnualExamModeCode;
  annualExamWeightPct?: number;
  maxAbsencePercent?: number;
  enableBehaviorGrading?: boolean;
  showRecoveryBadgeOnReport?: boolean;
  enableYearEndRecovery: boolean;
  maxFailedAreasToPromote: number;
}

export interface PerformanceLevelMath {
  id: string;
  nationalLevel?: NationalPerformanceLevelCode | null;
  code: string;
  label: string;
  minScore: number;
  maxScore: number;
  isPassing: boolean;
  badgeColorHex: string;
  sortOrder: number;
}

export interface EvaluationComponentMath {
  id: string;
  code: string;
  name: string;
  weightPct: number;
  isPeriodExam?: boolean;
  colorHex?: string | null;
  sortOrder: number;
}

export interface ActivityMath {
  id: string;
  evaluationComponentId: string | null;
  weightPct: number;
}

export interface ComponentBreakdownItem {
  componentId: string | null;
  code: string;
  name: string;
  weightPct: number;
  average: number | null;
  scoredCount: number;
  totalActivities: number;
}

export function toNum(val: unknown): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function roundScore(
  value: number,
  decimalPlaces: number,
  roundingMode: RoundingModeValue,
): number {
  if (roundingMode === 'NONE') {
    return Number(value.toFixed(2));
  }
  const safeDecimals = Math.max(0, Math.min(2, Math.trunc(decimalPlaces)));
  const factor = Math.pow(10, safeDecimals);
  const scaled = value * factor;

  let roundedInt: number;
  if (roundingMode === 'TRUNCATE') {
    roundedInt = Math.trunc(scaled + (scaled >= 0 ? 1e-9 : -1e-9));
  } else if (roundingMode === 'CEIL') {
    roundedInt = Math.ceil(scaled - 1e-9);
  } else {
    // HALF_UP
    roundedInt = Math.floor(scaled + 0.5 + 1e-9);
  }

  const result = roundedInt / factor;
  return Number(result.toFixed(safeDecimals));
}

export function clampScore(value: number, minScore: number, maxScore: number): number {
  return Math.min(maxScore, Math.max(minScore, value));
}

export function resolvePerformanceLevel(
  score: number,
  levels: PerformanceLevelMath[],
): PerformanceLevelMath | null {
  if (levels.length === 0) return null;
  const ordered = [...levels].sort((a, b) => a.sortOrder - b.sortOrder);

  // Coincidencia exacta con tolerancia numérica mínima
  const exact = ordered.find(
    (lvl) => score >= lvl.minScore - 1e-6 && score <= lvl.maxScore + 1e-6,
  );
  if (exact) return exact;

  // Si cae en una micro-brecha entre rangos (ej. 3.995 entre 3.99 y 4.00), elegir el rango más cercano
  let closest = ordered[0];
  let bestDist = Infinity;
  for (const lvl of ordered) {
    const dist =
      score < lvl.minScore
        ? lvl.minScore - score
        : score > lvl.maxScore
          ? score - lvl.maxScore
          : 0;
    if (dist < bestDist) {
      bestDist = dist;
      closest = lvl;
    }
  }
  return closest;
}

export function computeActivitiesPeriodScore(
  scale: ScaleMathConfig,
  components: EvaluationComponentMath[],
  activities: ActivityMath[],
  scoresByActivityId: Map<string, number>,
): {
  numericScore: number | null;
  componentBreakdown: ComponentBreakdownItem[];
} {
  if (activities.length === 0) {
    return { numericScore: null, componentBreakdown: [] };
  }

  const useComponents =
    scale.evaluationModel === 'WEIGHTED_COMPONENTS' &&
    components.length > 0 &&
    activities.some((a) => Boolean(a.evaluationComponentId));

  if (!useComponents) {
    let weightedSum = 0;
    let totalWeight = 0;
    for (const act of activities) {
      const score = scoresByActivityId.get(act.id);
      if (score !== undefined) {
        const w = act.weightPct > 0 ? act.weightPct : 1;
        weightedSum += score * w;
        totalWeight += w;
      }
    }
    if (totalWeight <= 0) {
      return { numericScore: null, componentBreakdown: [] };
    }
    const raw = clampScore(weightedSum / totalWeight, scale.minScore, scale.maxScore);
    return {
      numericScore: roundScore(raw, scale.decimalPlaces, scale.roundingMode),
      componentBreakdown: [],
    };
  }

  const breakdown: ComponentBreakdownItem[] = [];
  let totalCompWeighted = 0;
  let totalCompWeight = 0;

  const sortedComps = [...components].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const comp of sortedComps) {
    const compActivities = activities.filter((a) => a.evaluationComponentId === comp.id);
    let actWeighted = 0;
    let actWeightSum = 0;
    let scoredCount = 0;

    for (const act of compActivities) {
      const score = scoresByActivityId.get(act.id);
      if (score !== undefined) {
        const w = act.weightPct > 0 ? act.weightPct : 1;
        actWeighted += score * w;
        actWeightSum += w;
        scoredCount += 1;
      }
    }

    const avg =
      actWeightSum > 0
        ? roundScore(
            clampScore(actWeighted / actWeightSum, scale.minScore, scale.maxScore),
            scale.decimalPlaces,
            scale.roundingMode,
          )
        : null;

    breakdown.push({
      componentId: comp.id,
      code: comp.code,
      name: comp.name,
      weightPct: comp.weightPct,
      average: avg,
      scoredCount,
      totalActivities: compActivities.length,
    });

    if (avg !== null && comp.weightPct > 0) {
      totalCompWeighted += (actWeighted / actWeightSum) * comp.weightPct;
      totalCompWeight += comp.weightPct;
    }
  }

  // Actividades sin componente asignado (si existen)
  const unassigned = activities.filter((a) => !a.evaluationComponentId);
  if (unassigned.length > 0) {
    let actWeighted = 0;
    let actWeightSum = 0;
    let scoredCount = 0;
    for (const act of unassigned) {
      const score = scoresByActivityId.get(act.id);
      if (score !== undefined) {
        const w = act.weightPct > 0 ? act.weightPct : 1;
        actWeighted += score * w;
        actWeightSum += w;
        scoredCount += 1;
      }
    }
    const remainingWeight = Math.max(
      0,
      100 - sortedComps.reduce((acc, c) => acc + c.weightPct, 0),
    );
    const effectiveWeight = remainingWeight > 0 ? remainingWeight : totalCompWeight === 0 ? 100 : 0;
    const avg =
      actWeightSum > 0
        ? roundScore(
            clampScore(actWeighted / actWeightSum, scale.minScore, scale.maxScore),
            scale.decimalPlaces,
            scale.roundingMode,
          )
        : null;
    breakdown.push({
      componentId: null,
      code: 'GENERAL',
      name: 'Actividades Generales',
      weightPct: effectiveWeight,
      average: avg,
      scoredCount,
      totalActivities: unassigned.length,
    });
    if (avg !== null && effectiveWeight > 0) {
      totalCompWeighted += (actWeighted / actWeightSum) * effectiveWeight;
      totalCompWeight += effectiveWeight;
    }
  }

  if (totalCompWeight <= 0) {
    return { numericScore: null, componentBreakdown: breakdown };
  }

  const rawPeriod = clampScore(totalCompWeighted / totalCompWeight, scale.minScore, scale.maxScore);
  return {
    numericScore: roundScore(rawPeriod, scale.decimalPlaces, scale.roundingMode),
    componentBreakdown: breakdown,
  };
}

export function computeFinalPeriodScore(
  numericScore: number,
  recoveryScore: number | null,
  scale: ScaleMathConfig,
): {
  numericScore: number;
  recoveryScore: number | null;
  finalPeriodScore: number;
} {
  const roundedNumeric = roundScore(
    clampScore(numericScore, scale.minScore, scale.maxScore),
    scale.decimalPlaces,
    scale.roundingMode,
  );
  const roundedRecovery =
    recoveryScore !== null && recoveryScore !== undefined
      ? roundScore(
          clampScore(recoveryScore, scale.minScore, scale.maxScore),
          scale.decimalPlaces,
          scale.roundingMode,
        )
      : null;

  const finalPeriodScore =
    roundedRecovery !== null && scale.enablePeriodRecovery
      ? Math.max(roundedNumeric, roundedRecovery)
      : roundedNumeric;

  return {
    numericScore: roundedNumeric,
    recoveryScore: roundedRecovery,
    finalPeriodScore,
  };
}

export function computeAnnualSubjectScore(
  periodEntries: Array<{ periodWeightPct: number; finalPeriodScore: number }>,
  yearEndRecovery: number | null,
  scale: ScaleMathConfig,
): {
  accumulatedScore: number;
  yearEndRecovery: number | null;
  finalScore: number;
  isPassed: boolean;
  evaluatedWeightPct: number;
} {
  let weightedSum = 0;
  let weightSum = 0;
  for (const entry of periodEntries) {
    const w = entry.periodWeightPct > 0 ? entry.periodWeightPct : 1;
    weightedSum += entry.finalPeriodScore * w;
    weightSum += w;
  }

  const rawAccumulated =
    weightSum > 0
      ? clampScore(weightedSum / weightSum, scale.minScore, scale.maxScore)
      : scale.minScore;
  const accumulatedScore = roundScore(rawAccumulated, scale.decimalPlaces, scale.roundingMode);

  const roundedRecovery =
    yearEndRecovery !== null && yearEndRecovery !== undefined
      ? roundScore(
          clampScore(yearEndRecovery, scale.minScore, scale.maxScore),
          scale.decimalPlaces,
          scale.roundingMode,
        )
      : null;

  const finalScore =
    roundedRecovery !== null && scale.enableYearEndRecovery
      ? Math.max(accumulatedScore, roundedRecovery)
      : accumulatedScore;

  return {
    accumulatedScore,
    yearEndRecovery: roundedRecovery,
    finalScore,
    isPassed: finalScore >= scale.passingScore - 1e-6,
    evaluatedWeightPct: Number(weightSum.toFixed(2)),
  };
}

export function computePeriodWindowStatus(
  period: {
    status: 'UPCOMING' | 'OPEN' | 'CLOSED';
    gradeEntryOpensAt: Date;
    gradeEntryClosesAt: Date;
  },
  now = new Date(),
): 'CLOSED' | 'UPCOMING' | 'WINDOW_OPEN' | 'WINDOW_UPCOMING' | 'WINDOW_EXPIRED' {
  if (period.status === 'CLOSED') return 'CLOSED';
  if (period.status === 'UPCOMING') return 'UPCOMING';
  if (now < period.gradeEntryOpensAt) return 'WINDOW_UPCOMING';
  if (now > period.gradeEntryClosesAt) return 'WINDOW_EXPIRED';
  return 'WINDOW_OPEN';
}

export function computeRecoveryWindowStatus(
  period: {
    status: 'UPCOMING' | 'OPEN' | 'CLOSED';
    gradeEntryOpensAt: Date;
    gradeEntryClosesAt: Date;
    recoveryOpensAt?: Date | null;
    recoveryClosesAt?: Date | null;
  },
  now = new Date(),
): 'CLOSED' | 'UPCOMING' | 'WINDOW_OPEN' | 'WINDOW_UPCOMING' | 'WINDOW_EXPIRED' {
  if (period.status === 'CLOSED') return 'CLOSED';
  if (period.status === 'UPCOMING') return 'UPCOMING';
  const opensAt = period.recoveryOpensAt ?? period.gradeEntryOpensAt;
  const closesAt = period.recoveryClosesAt ?? period.gradeEntryClosesAt;
  if (now < opensAt) return 'WINDOW_UPCOMING';
  if (now > closesAt) return 'WINDOW_EXPIRED';
  return 'WINDOW_OPEN';
}

export function validatePerformanceScaleRanges(
  levels: Array<{ label: string; minScore: number; maxScore: number }>,
  scaleMin: number,
  scaleMax: number,
  decimalPlaces = 2,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (levels.length === 0) {
    return { valid: false, errors: ['Debe definir al menos un nivel de desempeño.'] };
  }

  const step = Math.pow(10, -Math.max(0, Math.min(2, Math.trunc(decimalPlaces))));
  const eps = 1e-6;
  const sorted = [...levels].sort((a, b) => a.minScore - b.minScore || a.maxScore - b.maxScore);

  for (const lvl of sorted) {
    if (lvl.minScore < scaleMin - eps || lvl.maxScore > scaleMax + eps) {
      errors.push(
        `El nivel "${lvl.label}" [${lvl.minScore}–${lvl.maxScore}] sale de la escala [${scaleMin}–${scaleMax}].`,
      );
    }
    if (lvl.maxScore < lvl.minScore - eps) {
      errors.push(
        `El nivel "${lvl.label}" tiene nota máxima (${lvl.maxScore}) menor que la mínima (${lvl.minScore}).`,
      );
    }
  }

  if (Math.abs(sorted[0].minScore - scaleMin) > eps) {
    errors.push(
      `El rango inferior debe iniciar exactamente en ${scaleMin.toFixed(decimalPlaces)} (actual: ${sorted[0].minScore}).`,
    );
  }

  const last = sorted[sorted.length - 1];
  if (Math.abs(last.maxScore - scaleMax) > eps) {
    errors.push(
      `El rango superior debe cerrar exactamente en ${scaleMax.toFixed(decimalPlaces)} (actual: ${last.maxScore}).`,
    );
  }

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.minScore <= prev.maxScore + eps) {
      errors.push(
        `Los niveles "${prev.label}" [${prev.minScore}–${prev.maxScore}] y "${curr.label}" [${curr.minScore}–${curr.maxScore}] se solapan.`,
      );
    } else if (curr.minScore - prev.maxScore > step + 1e-4) {
      errors.push(
        `Existe un hueco sin cubrir entre "${prev.label}" (termina en ${prev.maxScore}) y "${curr.label}" (inicia en ${curr.minScore}).`,
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

export function resolveAnnualPromotionStatus(
  isPassed: boolean,
  enableYearEndRecovery: boolean,
  yearEndRecovery: number | null,
): AnnualPromotionStatusCode {
  if (isPassed) return 'PROMOTED';
  if (enableYearEndRecovery && (yearEndRecovery === null || yearEndRecovery === undefined)) {
    return 'PENDING_RECOVERY';
  }
  return 'NOT_PROMOTED';
}
