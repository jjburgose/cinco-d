import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_QUALITATIVE_SCALE_PREESCOLAR } from '@cincod/shared-types';
import {
  componentSchemeUpsertSchema,
  resolveInstitutionalSettings,
} from '@cincod/shared-validation';
import type { PerformanceLevelMath, ScaleMathConfig } from '../grading-5d.math';
import { PeriodRecoveryService } from '../period-recovery.service';
import { Integral5dStrategy } from '../strategies/integral-5d.strategy';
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
    evaluationModel: 'WEIGHTED_COMPONENTS',
    enablePeriodRecovery: true,
    periodRecoveryRule: 'CAP_AT_MIN_PASSING',
    allowPartialWeights: false,
    allowTeacherComponentOverride: false,
    annualExamMode: 'DISABLED',
    annualExamWeightPct: 0,
    maxAbsencePercent: 25,
    enableBehaviorGrading: true,
    showRecoveryBadgeOnReport: true,
    enableYearEndRecovery: true,
    maxFailedAreasToPromote: 2,
    ...overrides,
  };
}

describe('Fase 5C-1 — Esquemas de Componentes en Cascada (Validación 100%)', () => {
  it('acepta esquema GLOBAL con 4 componentes (incluyendo isPeriodExam) sumando 100.00%', () => {
    const parsed = componentSchemeUpsertSchema.safeParse({
      scopeType: 'GLOBAL',
      name: 'Esquema Institucional 5D',
      components: [
        { code: 'COG', name: 'Cognitivo', weightPct: 35, isPeriodExam: false },
        { code: 'PROC', name: 'Procedimental', weightPct: 35, isPeriodExam: false },
        { code: 'ACT', name: 'Actitudinal', weightPct: 10, isPeriodExam: false },
        { code: 'EVAL_PER', name: 'Evaluación de Periodo', weightPct: 20, isPeriodExam: true },
      ],
    });
    assert.equal(parsed.success, true);
  });

  it('rechaza esquema cuya suma sea distinta de 100% (ej. 95%)', () => {
    const parsed = componentSchemeUpsertSchema.safeParse({
      scopeType: 'GLOBAL',
      components: [
        { code: 'COG', name: 'Cognitivo', weightPct: 50 },
        { code: 'PROC', name: 'Procedimental', weightPct: 45 },
      ],
    });
    assert.equal(parsed.success, false);
  });

  it('rechaza más de un componente marcado como Evaluación de Periodo', () => {
    const parsed = componentSchemeUpsertSchema.safeParse({
      scopeType: 'GLOBAL',
      components: [
        { code: 'EXAM1', name: 'Examen 1', weightPct: 50, isPeriodExam: true },
        { code: 'EXAM2', name: 'Examen 2', weightPct: 50, isPeriodExam: true },
      ],
    });
    assert.equal(parsed.success, false);
  });

  it('exige target obligatorio para alcances LEVEL, AREA, SUBJECT y TEACHING_LOAD', () => {
    const badArea = componentSchemeUpsertSchema.safeParse({
      scopeType: 'AREA',
      components: [{ code: 'UNICO', name: 'Único', weightPct: 100 }],
    });
    assert.equal(badArea.success, false);

    const okLevel = componentSchemeUpsertSchema.safeParse({
      scopeType: 'LEVEL',
      educationLevel: 'BASICA_SECUNDARIA',
      components: [{ code: 'UNICO', name: 'Único', weightPct: 100 }],
    });
    assert.equal(okLevel.success, true);
  });

  it('resuelve lessonPlanApprovalMode con valor predeterminado COORDINATOR_REVIEW y acepta AUTO_APPROVE', () => {
    const def = resolveInstitutionalSettings({}, 'COLOMBIA_MEN');
    assert.equal(def.lessonPlanApprovalMode, 'COORDINATOR_REVIEW');

    const auto = resolveInstitutionalSettings(
      { lessonPlanApprovalMode: 'AUTO_APPROVE' },
      'COLOMBIA_MEN',
    );
    assert.equal(auto.lessonPlanApprovalMode, 'AUTO_APPROVE');
  });
});

describe('Fase 5C-1 — Integral5dStrategy (Periodo, Proyección Dual, Preescolar, PIAR y Eval. Final)', () => {
  const recoveryService = new PeriodRecoveryService();
  const perfStrategy = new PerformanceOnlyStrategy(recoveryService);
  const strategy = new Integral5dStrategy(recoveryService, perfStrategy);

  const components = [
    { id: 'c-cog', code: 'COG', name: 'Cognitivo', weightPct: 35, isPeriodExam: false, sortOrder: 1 },
    { id: 'c-proc', code: 'PROC', name: 'Procedimental', weightPct: 35, isPeriodExam: false, sortOrder: 2 },
    { id: 'c-act', code: 'ACT', name: 'Actitudinal', weightPct: 10, isPeriodExam: false, sortOrder: 3 },
    { id: 'c-exam', code: 'EXAM', name: 'Evaluación Periodo', weightPct: 20, isPeriodExam: true, sortOrder: 4 },
  ];

  const activities = [
    { id: 'a1', evaluationComponentId: 'c-cog', weightPct: 0 },
    { id: 'a2', evaluationComponentId: 'c-cog', weightPct: 0 },
    { id: 'a3', evaluationComponentId: 'c-proc', weightPct: 0 },
    { id: 'a4', evaluationComponentId: 'c-act', weightPct: 0 },
    { id: 'a5', evaluationComponentId: 'c-exam', weightPct: 0 },
  ];

  it('pondera componentes (incluyendo Evaluación de Periodo) y proyecta desempeños vinculados N:M', () => {
    // COG avg = (4.0 + 5.0)/2 = 4.5 (35% -> 1.575)
    // PROC avg = 3.8 (35% -> 1.330)
    // ACT avg = 5.0 (10% -> 0.500)
    // EXAM avg = 4.0 (20% -> 0.800)
    // Total = 4.205 -> HALF_UP(2) = 4.21 (ALTO)
    const result = strategy.calculatePeriodGrade({
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
      components,
      activities,
      activityPerformanceLinks: [
        { activityId: 'a1', learningPerformanceId: 'lp-1' },
        { activityId: 'a3', learningPerformanceId: 'lp-1' },
        { activityId: 'a5', learningPerformanceId: 'lp-2' },
      ],
      scoresByAssessmentId: new Map([
        ['a1', 4.0],
        ['a2', 5.0],
        ['a3', 3.8],
        ['a4', 5.0],
        ['a5', 4.0],
      ]),
    });

    assert.equal(result.computedScore, 4.21);
    assert.equal(result.finalScore, 4.21);
    assert.equal(result.performanceLevel?.code, 'ALTO');
    assert.equal(result.isQualitative, false);

    // Proyección dual de desempeños: lp-1 = avg(4.0, 3.8) = 3.90; lp-2 = 4.00
    const lp1 = result.performanceBreakdown?.find((p) => p.learningPerformanceId === 'lp-1');
    const lp2 = result.performanceBreakdown?.find((p) => p.learningPerformanceId === 'lp-2');
    assert.equal(lp1?.average, 3.9);
    assert.equal(lp1?.performanceLevel?.code, 'BASICO');
    assert.equal(lp2?.average, 4.0);
    assert.equal(lp2?.performanceLevel?.code, 'ALTO');
  });

  it('aplica fallback automático Preescolar QUALITATIVE (Decreto 2247) dentro de INTEGRAL_5D', () => {
    const result = strategy.calculatePeriodGrade({
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
      levelConfig: {
        educationLevel: 'PREESCOLAR',
        evaluationMode: 'QUALITATIVE',
        showNumericScoreOnReport: false,
        allowPerformanceWeights: false,
        passingScoreOverride: null,
        qualitativeScale: [...DEFAULT_QUALITATIVE_SCALE_PREESCOLAR],
      },
      learningPerformances: [
        { id: 'p1', weightPct: null },
        { id: 'p2', weightPct: null },
      ],
      scoresByAssessmentId: new Map(),
      qualitativeCodesByAssessmentId: new Map([
        ['p1', 'SUPERIOR'],
        ['p2', 'ALTO'],
      ]),
    });

    assert.equal(result.isQualitative, true);
    assert.ok(result.qualitativeCode === 'SUPERIOR' || result.qualitativeCode === 'ALTO');
  });

  it('aplica nota aprobatoria diferencial PIAR (Decreto 1421) y recuperación transversal', () => {
    // Estudiante PIAR con nota computada 2.60 y passing diferencial 2.50 -> aprueba en nivel BASICO
    const piarPass = strategy.calculatePeriodGrade({
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
      components: [{ id: 'c1', code: 'UNICO', name: 'Único', weightPct: 100, sortOrder: 1 }],
      activities: [{ id: 'a1', evaluationComponentId: 'c1', weightPct: 0 }],
      scoresByAssessmentId: new Map([['a1', 2.6]]),
      isPiarEvaluated: true,
      piarCustomPassingScore: 2.5,
    });
    assert.equal(piarPass.finalScore, 2.6);
    assert.equal(piarPass.effectivePassingScore, 2.5);
    assert.equal(piarPass.performanceLevel?.isPassing, true);
    assert.equal(piarPass.performanceLevel?.code, 'BASICO');

    // Estudiante regular con 2.20 que nivela con 4.50 bajo regla CAP_AT_MIN_PASSING -> tope 3.00
    const recovered = strategy.calculatePeriodGrade({
      scale: makeScale({ periodRecoveryRule: 'CAP_AT_MIN_PASSING' }),
      performanceLevels: MEN_LEVELS,
      components: [{ id: 'c1', code: 'UNICO', name: 'Único', weightPct: 100, sortOrder: 1 }],
      activities: [{ id: 'a1', evaluationComponentId: 'c1', weightPct: 0 }],
      scoresByAssessmentId: new Map([['a1', 2.2]]),
      recoveryScore: 4.5,
    });
    assert.equal(recovered.computedScore, 2.2);
    assert.equal(recovered.finalScore, 3.0);
    assert.equal(recovered.isRecovered, true);
    assert.equal(recovered.performanceLevel?.code, 'BASICO');
  });

  it('calcula Evaluación Final de Año en sus 3 modos: DISABLED, WEIGHTED_ANNUAL y RECOVERY_ONLY', () => {
    const periodsPass = [
      { periodWeightPct: 25, finalPeriodScore: 4.0 },
      { periodWeightPct: 25, finalPeriodScore: 4.0 },
      { periodWeightPct: 25, finalPeriodScore: 4.0 },
      { periodWeightPct: 25, finalPeriodScore: 4.0 },
    ];
    const periodsFail = [
      { periodWeightPct: 25, finalPeriodScore: 2.4 },
      { periodWeightPct: 25, finalPeriodScore: 2.6 },
      { periodWeightPct: 25, finalPeriodScore: 2.5 },
      { periodWeightPct: 25, finalPeriodScore: 2.5 },
    ];

    // 1. DISABLED
    const disabled = strategy.calculateAnnualGrade({
      scale: makeScale({ annualExamMode: 'DISABLED', annualExamWeightPct: 0 }),
      performanceLevels: MEN_LEVELS,
      periodEntries: periodsPass,
      finalExamScore: 1.0,
    });
    assert.equal(disabled.finalScore, 4.0);
    assert.equal(disabled.annualExamPending, false);

    // 2. WEIGHTED_ANNUAL (20% examen final + 80% periodos)
    // 4.0 * 0.8 + 5.0 * 0.2 = 3.2 + 1.0 = 4.20
    const weighted = strategy.calculateAnnualGrade({
      scale: makeScale({ annualExamMode: 'WEIGHTED_ANNUAL', annualExamWeightPct: 20 }),
      performanceLevels: MEN_LEVELS,
      periodEntries: periodsPass,
      finalExamScore: 5.0,
    });
    assert.equal(weighted.periodsWeightedScore, 4.0);
    assert.equal(weighted.finalScore, 4.2);
    assert.equal(weighted.annualExamPending, false);

    const weightedPending = strategy.calculateAnnualGrade({
      scale: makeScale({ annualExamMode: 'WEIGHTED_ANNUAL', annualExamWeightPct: 20 }),
      performanceLevels: MEN_LEVELS,
      periodEntries: periodsPass,
      finalExamScore: null,
    });
    assert.equal(weightedPending.annualExamPending, true);

    // 3. RECOVERY_ONLY: si aprobó no aplica examen; si reprobó (2.5) y saca 4.2 -> tope 3.00
    const recOnlyPassed = strategy.calculateAnnualGrade({
      scale: makeScale({
        annualExamMode: 'RECOVERY_ONLY',
        periodRecoveryRule: 'CAP_AT_MIN_PASSING',
      }),
      performanceLevels: MEN_LEVELS,
      periodEntries: periodsPass,
      finalExamScore: 2.0,
    });
    assert.equal(recOnlyPassed.finalScore, 4.0);

    const recOnlyFailed = strategy.calculateAnnualGrade({
      scale: makeScale({
        annualExamMode: 'RECOVERY_ONLY',
        periodRecoveryRule: 'CAP_AT_MIN_PASSING',
      }),
      performanceLevels: MEN_LEVELS,
      periodEntries: periodsFail,
      finalExamScore: 4.2,
    });
    assert.equal(recOnlyFailed.periodsWeightedScore, 2.5);
    assert.equal(recOnlyFailed.finalScore, 3.0);
    assert.equal(recOnlyFailed.isPassed, true);
  });
});
