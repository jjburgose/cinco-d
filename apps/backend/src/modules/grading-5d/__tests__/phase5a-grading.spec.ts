import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorCode } from '@cincod/shared-types';
import { DomainException } from '../../../core/exceptions/domain.exception';
import type { TenantContextStorage } from '../../../core/tenancy/tenant-context.storage';
import { AbacService } from '../../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../../rbac/auth.types';
import {
  roundScore,
  validatePerformanceScaleRanges,
  type PerformanceLevelMath,
  type ScaleMathConfig,
} from '../grading-5d.math';
import { PeriodRecoveryService } from '../period-recovery.service';
import { PartialSimpleStrategy } from '../strategies/partial-simple.strategy';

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
    evaluationModel: 'DIRECT_PERIOD_GRADE',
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

describe('Fase 5A — Redondeo y validación de Escala Nacional', () => {
  it('aplica correctamente los 4 modos de redondeo (HALF_UP, TRUNCATE, CEIL, NONE)', () => {
    assert.equal(roundScore(3.456, 2, 'HALF_UP'), 3.46);
    assert.equal(roundScore(3.455, 2, 'HALF_UP'), 3.46);
    assert.equal(roundScore(3.459, 2, 'TRUNCATE'), 3.45);
    assert.equal(roundScore(3.451, 2, 'CEIL'), 3.46);
    assert.equal(roundScore(3.456, 1, 'TRUNCATE'), 3.4);
    assert.equal(roundScore(3.456, 1, 'NONE'), 3.46);
  });

  it('valida continuidad de rangos sin solapamientos ni huecos', () => {
    const ok = validatePerformanceScaleRanges(MEN_LEVELS, 1.0, 5.0, 2);
    assert.equal(ok.valid, true);
    assert.equal(ok.errors.length, 0);

    const overlap = validatePerformanceScaleRanges(
      [
        { label: 'Bajo', minScore: 1.0, maxScore: 3.0 },
        { label: 'Básico', minScore: 3.0, maxScore: 5.0 },
      ],
      1.0,
      5.0,
      2,
    );
    assert.equal(overlap.valid, false);
    assert.ok(overlap.errors.some((e) => e.includes('solapan')));

    const gap = validatePerformanceScaleRanges(
      [
        { label: 'Bajo', minScore: 1.0, maxScore: 2.95 },
        { label: 'Básico', minScore: 3.0, maxScore: 5.0 },
      ],
      1.0,
      5.0,
      2,
    );
    assert.equal(gap.valid, false);
    assert.ok(gap.errors.some((e) => e.includes('hueco')));
  });
});

describe('Fase 5A — PeriodRecoveryService (3 reglas + nunca perjudica)', () => {
  const service = new PeriodRecoveryService();

  it('CAP_AT_MIN_PASSING limita la nota recuperada a la mínima aprobatoria (3.00)', () => {
    const res = service.apply({
      computedScore: 2.1,
      recoveryScore: 4.5,
      scale: makeScale({ periodRecoveryRule: 'CAP_AT_MIN_PASSING' }),
      performanceLevels: MEN_LEVELS,
    });
    assert.equal(res.computedScore, 2.1);
    assert.equal(res.recoveryScore, 4.5);
    assert.equal(res.finalScore, 3.0);
    assert.equal(res.isRecovered, true);
    assert.equal(res.performanceLevel?.nationalLevel, 'BASICO');
  });

  it('CAP_AT_MIN_PASSING nunca perjudica la nota original si la nivelación es más baja', () => {
    const res = service.apply({
      computedScore: 2.4,
      recoveryScore: 1.8,
      scale: makeScale({ periodRecoveryRule: 'CAP_AT_MIN_PASSING' }),
      performanceLevels: MEN_LEVELS,
    });
    assert.equal(res.finalScore, 2.4);
    assert.equal(res.isRecovered, false);
    assert.equal(res.performanceLevel?.nationalLevel, 'BAJO');
  });

  it('REPLACE_IF_HIGHER reemplaza por la nota de nivelación cuando es superior', () => {
    const res = service.apply({
      computedScore: 2.2,
      recoveryScore: 4.2,
      scale: makeScale({ periodRecoveryRule: 'REPLACE_IF_HIGHER' }),
      performanceLevels: MEN_LEVELS,
    });
    assert.equal(res.finalScore, 4.2);
    assert.equal(res.isRecovered, true);
    assert.equal(res.performanceLevel?.nationalLevel, 'ALTO');
  });

  it('AVERAGE promedia nota original y nivelación sin perjudicar la original', () => {
    const resUp = service.apply({
      computedScore: 2.0,
      recoveryScore: 4.0,
      scale: makeScale({ periodRecoveryRule: 'AVERAGE' }),
      performanceLevels: MEN_LEVELS,
    });
    assert.equal(resUp.finalScore, 3.0);
    assert.equal(resUp.isRecovered, true);
    assert.equal(resUp.performanceLevel?.nationalLevel, 'BASICO');

    const resFloor = service.apply({
      computedScore: 2.6,
      recoveryScore: 2.0,
      scale: makeScale({ periodRecoveryRule: 'AVERAGE' }),
      performanceLevels: MEN_LEVELS,
    });
    assert.equal(resFloor.finalScore, 2.6);
    assert.equal(resFloor.isRecovered, false);
  });

  it('rechaza nivelación para un estudiante que ya aprobó', () => {
    assert.throws(
      () =>
        service.apply({
          computedScore: 3.4,
          recoveryScore: 4.5,
          scale: makeScale(),
          performanceLevels: MEN_LEVELS,
        }),
      (err: unknown) => err instanceof DomainException && err.getStatus() === 400,
    );
  });

  it('limpia nivelación cuando recoveryScore es null', () => {
    const cleared = service.apply({
      computedScore: 2.3,
      recoveryScore: null,
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
    });
    assert.equal(cleared.finalScore, 2.3);
    assert.equal(cleared.recoveryScore, null);
    assert.equal(cleared.isRecovered, false);
    assert.equal(cleared.performanceLevel?.nationalLevel, 'BAJO');
  });
});

describe('Fase 5A — PartialSimpleStrategy (promedio simple, ponderado, asistencia y anual)', () => {
  const strategy = new PartialSimpleStrategy(new PeriodRecoveryService());

  it('calcula promedio simple de 3 parciales y asigna Escala Nacional', () => {
    const out = strategy.calculatePeriodGrade({
      scale: makeScale({ allowPartialWeights: false }),
      performanceLevels: MEN_LEVELS,
      partialAssessments: [
        { id: 'p1', weightPct: null },
        { id: 'p2', weightPct: null },
        { id: 'p3', weightPct: null },
      ],
      scoresByAssessmentId: new Map([
        ['p1', 4.0],
        ['p2', 4.5],
        ['p3', 5.0],
      ]),
    });
    assert.equal(out.usedWeightedMode, false);
    assert.equal(out.computedScore, 4.5);
    assert.equal(out.finalScore, 4.5);
    assert.equal(out.performanceLevel?.nationalLevel, 'ALTO');
  });

  it('calcula promedio ponderado cuando allowPartialWeights=true y suman 100%', () => {
    const out = strategy.calculatePeriodGrade({
      scale: makeScale({ allowPartialWeights: true }),
      performanceLevels: MEN_LEVELS,
      partialAssessments: [
        { id: 'p1', weightPct: 20 },
        { id: 'p2', weightPct: 30 },
        { id: 'p3', weightPct: 50 },
      ],
      scoresByAssessmentId: new Map([
        ['p1', 3.0],
        ['p2', 4.0],
        ['p3', 5.0],
      ]),
    });
    // 3*0.2 + 4*0.3 + 5*0.5 = 0.6 + 1.2 + 2.5 = 4.30
    assert.equal(out.usedWeightedMode, true);
    assert.equal(out.computedScore, 4.3);
    assert.equal(out.performanceLevel?.nationalLevel, 'ALTO');
  });

  it('aplica nivelación de periodo y alerta de inasistencia > 25%', () => {
    const out = strategy.calculatePeriodGrade({
      scale: makeScale({ periodRecoveryRule: 'CAP_AT_MIN_PASSING', maxAbsencePercent: 25 }),
      performanceLevels: MEN_LEVELS,
      partialAssessments: [
        { id: 'p1', weightPct: null },
        { id: 'p2', weightPct: null },
      ],
      scoresByAssessmentId: new Map([
        ['p1', 2.0],
        ['p2', 2.4],
      ]),
      recoveryScore: 3.8,
      absencesCount: 3,
      totalAttendanceSessions: 10, // 30% > 25%
    });
    assert.equal(out.computedScore, 2.2);
    assert.equal(out.recoveryScore, 3.8);
    assert.equal(out.finalScore, 3.0);
    assert.equal(out.isRecovered, true);
    assert.equal(out.performanceLevel?.nationalLevel, 'BASICO');
    assert.equal(out.absenceAlert, true);
  });

  it('consolida calificación anual ponderada y promotionStatus', () => {
    const annualPass = strategy.calculateAnnualGrade({
      scale: makeScale(),
      performanceLevels: MEN_LEVELS,
      periodEntries: [
        { periodWeightPct: 25, finalPeriodScore: 4.6, absencesCount: 1 },
        { periodWeightPct: 25, finalPeriodScore: 4.8, absencesCount: 0 },
        { periodWeightPct: 25, finalPeriodScore: 4.7, absencesCount: 2 },
        { periodWeightPct: 25, finalPeriodScore: 4.9, absencesCount: 0 },
      ],
    });
    assert.equal(annualPass.finalScore, 4.75);
    assert.equal(annualPass.totalAbsences, 3);
    assert.equal(annualPass.isPassed, true);
    assert.equal(annualPass.promotionStatus, 'PROMOTED');
    assert.equal(annualPass.performanceLevel?.nationalLevel, 'SUPERIOR');

    const annualFail = strategy.calculateAnnualGrade({
      scale: makeScale({ enableYearEndRecovery: true }),
      performanceLevels: MEN_LEVELS,
      periodEntries: [
        { periodWeightPct: 50, finalPeriodScore: 2.2, absencesCount: 4 },
        { periodWeightPct: 50, finalPeriodScore: 2.6, absencesCount: 2 },
      ],
    });
    assert.equal(annualFail.finalScore, 2.4);
    assert.equal(annualFail.isPassed, false);
    assert.equal(annualFail.promotionStatus, 'PENDING_RECOVERY');
  });
});

describe('Fase 5A — Validaciones ABAC de ventanas regulares, nivelaciones y cierre', () => {
  const abac = new AbacService({} as TenantContextStorage);
  const teacherActor: TenantAccessJwtPayload = {
    sub: 'teacher-1',
    email: 'docente@demo.edu.co',
    scope: 'TENANT',
    tenantId: 'tenant-1',
    tenantSlug: 'demo',
    roles: ['TEACHER'],
    permissions: ['grades:read', 'grades:write'],
  };
  const adminActor: TenantAccessJwtPayload = {
    sub: 'admin-1',
    email: 'admin@demo.edu.co',
    scope: 'TENANT',
    tenantId: 'tenant-1',
    tenantSlug: 'demo',
    roles: ['SCHOOL_ADMIN'],
    permissions: ['grades:read', 'grades:write', 'grades:modify_closed'],
  };

  const basePeriod = {
    id: 'per-1',
    name: 'Periodo 1',
    status: 'OPEN' as const,
    gradeEntryOpensAt: new Date('2026-02-01T00:00:00.000Z'),
    gradeEntryClosesAt: new Date('2026-04-15T23:59:59.000Z'),
    recoveryOpensAt: new Date('2026-04-16T00:00:00.000Z'),
    recoveryClosesAt: new Date('2026-04-25T23:59:59.000Z'),
  };

  it('bloquea digitación regular docente fuera de [gradeEntryOpensAt, gradeEntryClosesAt]', () => {
    assert.throws(
      () =>
        abac.assertGradeWriteWindowAndLock(teacherActor, basePeriod, {
          now: new Date('2026-04-18T12:00:00.000Z'),
        }),
      (err: unknown) =>
        err instanceof DomainException && err.code === ErrorCode.PERIOD_ENTRY_WINDOW_CLOSED,
    );
  });

  it('permite nivelaciones docentes en ventana de recuperación y bloquea fuera de ella', () => {
    const ok = abac.assertRecoveryWriteWindowAndLock(teacherActor, basePeriod, {
      now: new Date('2026-04-18T12:00:00.000Z'),
    });
    assert.equal(ok.isClosedOverride, false);

    assert.throws(
      () =>
        abac.assertRecoveryWriteWindowAndLock(teacherActor, basePeriod, {
          now: new Date('2026-04-28T12:00:00.000Z'),
        }),
      (err: unknown) =>
        err instanceof DomainException && err.code === ErrorCode.RECOVERY_WINDOW_CLOSED,
    );
  });

  it('bloquea periodo CLOSED salvo grades:modify_closed con justificación >= 15 chars', () => {
    const closedPeriod = { ...basePeriod, status: 'CLOSED' as const };

    assert.throws(
      () => abac.assertRecoveryWriteWindowAndLock(teacherActor, closedPeriod),
      (err: unknown) => err instanceof DomainException && err.code === ErrorCode.GRADE_PERIOD_CLOSED,
    );

    assert.throws(
      () =>
        abac.assertRecoveryWriteWindowAndLock(adminActor, closedPeriod, {
          closedModifyReason: 'corto',
        }),
      (err: unknown) => err instanceof DomainException && err.code === ErrorCode.GRADE_PERIOD_CLOSED,
    );

    const override = abac.assertRecoveryWriteWindowAndLock(adminActor, closedPeriod, {
      closedModifyReason: 'Corrección por acta oficial del Consejo Académico #14',
    });
    assert.equal(override.isClosedOverride, true);
  });

  it('desbloquea periodos CLOSED únicamente para SCHOOL_ADMIN cuando allowClosedPeriodEdit=true (docentes y otros roles siguen respetando cierre)', () => {
    const closedPeriod = { ...basePeriod, status: 'CLOSED' as const };
    const coordActor: TenantAccessJwtPayload = {
      sub: 'coord-1',
      email: 'coord@demo.edu.co',
      scope: 'TENANT',
      tenantId: 'tenant-1',
      tenantSlug: 'demo',
      roles: ['ACADEMIC_COORDINATOR'],
      permissions: ['grades:read', 'grades:write', 'grades:modify_closed'],
    };

    // SCHOOL_ADMIN sí queda desbloqueado sin exigir justificación
    const adminGradeOk = abac.assertGradeWriteWindowAndLock(adminActor, closedPeriod, {
      allowClosedPeriodEdit: true,
    });
    assert.equal(adminGradeOk.isClosedOverride, false);

    const adminRecoveryOk = abac.assertRecoveryWriteWindowAndLock(adminActor, closedPeriod, {
      allowClosedPeriodEdit: true,
    });
    assert.equal(adminRecoveryOk.isClosedOverride, false);

    // TEACHER sigue bloqueado en periodo CLOSED incluso si la bandera está activa
    assert.throws(
      () =>
        abac.assertGradeWriteWindowAndLock(teacherActor, closedPeriod, {
          allowClosedPeriodEdit: true,
        }),
      (err: unknown) => err instanceof DomainException && err.code === ErrorCode.GRADE_PERIOD_CLOSED,
    );

    // ACADEMIC_COORDINATOR sigue requiriendo justificación obligatoria ABAC-03
    assert.throws(
      () =>
        abac.assertGradeWriteWindowAndLock(coordActor, closedPeriod, {
          allowClosedPeriodEdit: true,
          closedModifyReason: 'corto',
        }),
      (err: unknown) => err instanceof DomainException && err.code === ErrorCode.GRADE_PERIOD_CLOSED,
    );
  });
});
