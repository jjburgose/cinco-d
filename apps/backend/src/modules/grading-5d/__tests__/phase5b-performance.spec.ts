import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_QUALITATIVE_SCALE_PREESCOLAR } from '@cincod/shared-types';
import {
  compareLearningPerformances,
  extractPerformanceCodeSortOrder,
  getNextPerformanceCodeNumber,
} from '@cincod/shared-validation';
import type { PerformanceLevelMath, ScaleMathConfig } from '../grading-5d.math';
import { PeriodRecoveryService } from '../period-recovery.service';
import { PerformanceOnlyStrategy } from '../strategies/performance-only.strategy';

const MEN_LEVELS: PerformanceLevelMath[] = [
  {
    id: 'lvl-sup',
    nationalLevel: 'SUPERIOR',
    code: 'SUPERIOR',
    label: 'Desempeño Superior',
    minScore: 4.6,
    maxScore: 5.0,
    isPassing: true,
    badgeColorHex: '#15803D',
    sortOrder: 1,
  },
  {
    id: 'lvl-alt',
    nationalLevel: 'ALTO',
    code: 'ALTO',
    label: 'Desempeño Alto',
    minScore: 4.0,
    maxScore: 4.59,
    isPassing: true,
    badgeColorHex: '#1D4ED8',
    sortOrder: 2,
  },
  {
    id: 'lvl-bas',
    nationalLevel: 'BASICO',
    code: 'BASICO',
    label: 'Desempeño Básico',
    minScore: 3.0,
    maxScore: 3.99,
    isPassing: true,
    badgeColorHex: '#D97706',
    sortOrder: 3,
  },
  {
    id: 'lvl-baj',
    nationalLevel: 'BAJO',
    code: 'BAJO',
    label: 'Desempeño Bajo',
    minScore: 1.0,
    maxScore: 2.99,
    isPassing: false,
    badgeColorHex: '#DC2626',
    sortOrder: 4,
  },
];

function makeScale(overrides: Partial<ScaleMathConfig> = {}): ScaleMathConfig {
  return {
    minScore: 1.0,
    maxScore: 5.0,
    passingScore: 3.0,
    decimalPlaces: 2,
    roundingMode: 'HALF_UP',
    evaluationModel: 'ACHIEVEMENT_INDICATORS',
    enablePeriodRecovery: true,
    periodRecoveryRule: 'CAP_AT_MIN_PASSING',
    allowPartialWeights: false,
    maxAbsencePercent: 25,
    enableBehaviorGrading: true,
    showRecoveryBadgeOnReport: true,
    enableYearEndRecovery: true,
    maxFailedAreasToPromote: 2,
    ...overrides,
  };
}

describe('Fase 5B — PerformanceOnlyStrategy (Numérico, Cualitativo, Mixto y PIAR)', () => {
  const strategy = new PerformanceOnlyStrategy(new PeriodRecoveryService());

  it('calcula promedio simple y ponderado en modo NUMERIC por desempeños', () => {
    const simple = strategy.calculatePeriodGrade({
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
      learningPerformances: [
        { id: 'd1', weightPct: null },
        { id: 'd2', weightPct: null },
        { id: 'd3', weightPct: null },
      ],
      levelConfig: {
        educationLevel: 'BASICA_PRIMARIA',
        evaluationMode: 'NUMERIC',
        showNumericScoreOnReport: true,
        allowPerformanceWeights: false,
        passingScoreOverride: null,
        qualitativeScale: [],
      },
      scoresByAssessmentId: new Map([
        ['d1', 4.0],
        ['d2', 4.6],
        ['d3', 4.9],
      ]),
    });
    assert.equal(simple.usedWeightedMode, false);
    assert.equal(simple.isQualitative, false);
    assert.equal(simple.computedScore, 4.5);
    assert.equal(simple.performanceLevel?.nationalLevel, 'ALTO');

    const weighted = strategy.calculatePeriodGrade({
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
      learningPerformances: [
        { id: 'd1', weightPct: 25 },
        { id: 'd2', weightPct: 25 },
        { id: 'd3', weightPct: 50 },
      ],
      levelConfig: {
        educationLevel: 'BASICA_SECUNDARIA',
        evaluationMode: 'NUMERIC',
        showNumericScoreOnReport: true,
        allowPerformanceWeights: true,
        passingScoreOverride: null,
        qualitativeScale: [],
      },
      scoresByAssessmentId: new Map([
        ['d1', 3.0],
        ['d2', 4.0],
        ['d3', 5.0],
      ]),
    });
    // 3*0.25 + 4*0.25 + 5*0.50 = 0.75 + 1.0 + 2.5 = 4.25
    assert.equal(weighted.usedWeightedMode, true);
    assert.equal(weighted.computedScore, 4.25);
    assert.equal(weighted.performanceLevel?.nationalLevel, 'ALTO');
  });

  it('consolida valoración cualitativa en Preescolar (Decreto 2247) sin exigir nota numérica', () => {
    const qual = strategy.calculatePeriodGrade({
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
      learningPerformances: [
        { id: 'dim1', weightPct: null },
        { id: 'dim2', weightPct: null },
      ],
      levelConfig: {
        educationLevel: 'PREESCOLAR',
        evaluationMode: 'QUALITATIVE',
        showNumericScoreOnReport: false,
        allowPerformanceWeights: false,
        passingScoreOverride: null,
        qualitativeScale: [...DEFAULT_QUALITATIVE_SCALE_PREESCOLAR],
      },
      scoresByAssessmentId: new Map(),
      qualitativeCodesByAssessmentId: new Map([
        ['dim1', 'SUPERIOR'], // 4.80
        ['dim2', 'ALTO'], // 4.25 -> avg 4.53 -> ALTO
      ]),
    });
    assert.equal(qual.isQualitative, true);
    assert.equal(qual.computedScore, 4.53);
    assert.equal(qual.qualitativeCode, 'ALTO');
    assert.equal(qual.qualitativeLabel, 'Alcanzado');
    assert.equal(qual.performanceLevel?.nationalLevel, 'ALTO');
  });

  it('proyecta descriptor cualitativo junto a la nota en modo MIXED', () => {
    const mixed = strategy.calculatePeriodGrade({
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
      learningPerformances: [{ id: 'd1', weightPct: null }],
      levelConfig: {
        educationLevel: 'BASICA_PRIMARIA',
        evaluationMode: 'MIXED',
        showNumericScoreOnReport: true,
        allowPerformanceWeights: false,
        passingScoreOverride: null,
        qualitativeScale: [...DEFAULT_QUALITATIVE_SCALE_PREESCOLAR],
      },
      scoresByAssessmentId: new Map([['d1', 4.75]]),
    });
    assert.equal(mixed.isQualitative, false);
    assert.equal(mixed.finalScore, 4.75);
    assert.equal(mixed.qualitativeCode, 'SUPERIOR');
    assert.equal(mixed.qualitativeLabel, 'Alcanzado con Excelencia');
  });

  it('aplica ajuste razonable PIAR con nota aprobatoria diferencial (promueve BAJO → BASICO)', () => {
    const piar = strategy.calculatePeriodGrade({
      scale: makeScale({ passingScore: 3.0 }),
      performanceLevels: MEN_LEVELS,
      learningPerformances: [
        { id: 'd1', weightPct: null },
        { id: 'd2-piar', weightPct: null, isPiarAdapted: true },
      ],
      levelConfig: {
        educationLevel: 'BASICA_PRIMARIA',
        evaluationMode: 'NUMERIC',
        showNumericScoreOnReport: true,
        allowPerformanceWeights: false,
        passingScoreOverride: null,
        qualitativeScale: [],
      },
      scoresByAssessmentId: new Map([['d2-piar', 2.7]]),
      piarCustomPassingScore: 2.5,
      isPiarEvaluated: true,
    });
    assert.equal(piar.isPiarEvaluated, true);
    assert.equal(piar.effectivePassingScore, 2.5);
    assert.equal(piar.finalScore, 2.7);
    assert.equal(piar.performanceLevel?.isPassing, true);
    assert.equal(piar.performanceLevel?.nationalLevel, 'BASICO');
  });

  it('mantiene ponderación 100% en desempeños estándar aunque coexista un desempeño PIAR sin peso', () => {
    const weightedWithPiarPresent = strategy.calculatePeriodGrade({
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
      learningPerformances: [
        { id: 'd1', weightPct: 40, isPiarAdapted: false },
        { id: 'd2', weightPct: 60, isPiarAdapted: false },
        { id: 'd-piar', weightPct: null, isPiarAdapted: true },
      ],
      levelConfig: {
        educationLevel: 'BASICA_PRIMARIA',
        evaluationMode: 'NUMERIC',
        showNumericScoreOnReport: true,
        allowPerformanceWeights: true,
        passingScoreOverride: null,
        qualitativeScale: [],
      },
      scoresByAssessmentId: new Map([
        ['d1', 4.0],
        ['d2', 5.0],
      ]),
    });
    // 4.0*0.4 + 5.0*0.6 = 4.60 (SUPERIOR), no 4.50
    assert.equal(weightedWithPiarPresent.usedWeightedMode, true);
    assert.equal(weightedWithPiarPresent.finalScore, 4.6);
    assert.equal(weightedWithPiarPresent.performanceLevel?.nationalLevel, 'SUPERIOR');
  });

  it('aplica nivelación de periodo transversal con tope en nota mínima aprobatoria PIAR/Nivel', () => {
    const recovered = strategy.calculatePeriodGrade({
      scale: makeScale({ periodRecoveryRule: 'CAP_AT_MIN_PASSING' }),
      performanceLevels: MEN_LEVELS,
      learningPerformances: [{ id: 'd1', weightPct: null }],
      levelConfig: {
        educationLevel: 'MEDIA',
        evaluationMode: 'NUMERIC',
        showNumericScoreOnReport: true,
        allowPerformanceWeights: false,
        passingScoreOverride: 3.5,
        qualitativeScale: [],
      },
      scoresByAssessmentId: new Map([['d1', 2.8]]),
      recoveryScore: 4.2,
    });
    assert.equal(recovered.effectivePassingScore, 3.5);
    assert.equal(recovered.computedScore, 2.8);
    assert.equal(recovered.finalScore, 3.5);
    assert.equal(recovered.isRecovered, true);
    assert.equal(recovered.performanceLevel?.nationalLevel, 'BASICO');
  });

  it('ordena desempeños por la parte numérica del código sin requerir sortOrder manual', () => {
    const unsorted = [
      { code: 'DES-10', isPiarAdapted: false, sortOrder: 1 },
      { code: 'PIAR-02', isPiarAdapted: true, sortOrder: 1 },
      { code: 'DES-2', isPiarAdapted: false, sortOrder: 5 },
      { code: 'LOG-05', isPiarAdapted: false, sortOrder: 2 },
      { code: 'DES-01', isPiarAdapted: false, sortOrder: 9 },
      { code: 'PIAR-10', isPiarAdapted: true, sortOrder: 1 },
      { code: 'PIAR-01', isPiarAdapted: true, sortOrder: 10 },
      { code: 'SINNUM', isPiarAdapted: false, sortOrder: 1 },
    ];
    const sortedCodes = [...unsorted].sort(compareLearningPerformances).map((p) => p.code);
    assert.deepEqual(sortedCodes, [
      'DES-01',
      'DES-2',
      'LOG-05',
      'DES-10',
      'SINNUM',
      'PIAR-01',
      'PIAR-02',
      'PIAR-10',
    ]);

    assert.equal(extractPerformanceCodeSortOrder('DES-01'), 1);
    assert.equal(extractPerformanceCodeSortOrder('DES-10'), 10);
    assert.equal(extractPerformanceCodeSortOrder('DES-P3-02'), 2);
    assert.equal(extractPerformanceCodeSortOrder('ABC', 99), 99);

    assert.equal(getNextPerformanceCodeNumber(unsorted, false), 11);
    assert.equal(getNextPerformanceCodeNumber(unsorted, true), 11);
  });
});
