import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

function inferNationalLevel(code: string, isPassing: boolean, sortOrder: number): 'SUPERIOR' | 'ALTO' | 'BASICO' | 'BAJO' {
  const norm = code.trim().toUpperCase();
  if (norm === 'SUPERIOR' || norm.includes('SUPERIOR') || norm === 'EXCELENTE') return 'SUPERIOR';
  if (norm === 'ALTO' || norm.includes('ALTO') || norm === 'SOBRESALIENTE') return 'ALTO';
  if (norm === 'BASICO' || norm.includes('BASIC') || norm === 'APROBADO') return 'BASICO';
  if (norm === 'BAJO' || norm.includes('BAJO') || norm === 'REPROBADO' || !isPassing) return 'BAJO';
  if (sortOrder <= 1) return 'SUPERIOR';
  if (sortOrder === 2) return 'ALTO';
  return 'BASICO';
}

/**
 * Sincronización idempotente Fase 5A (Motor Multi-Modelo y PARTIAL_SIMPLE):
 * - Rellena `national_level` en `eva_desempenos_5d` si es NULL.
 * - Rellena `code` (P1, P2, ...) en `eva_periodos` si es NULL.
 * - Marca `is_recovered` en `eva_calificaciones_periodo` cuando exista `recovery_score` aplicado.
 * - Normaliza `promotion_status` en `eva_calificaciones_finales` según `is_passed`.
 */
export async function syncTenantGradingPhase5A(tenantPrisma: TenantPrismaClient): Promise<void> {
  const levelsWithoutNational = await tenantPrisma.performanceLevel.findMany({
    where: { nationalLevel: null },
    select: { id: true, code: true, isPassing: true, sortOrder: true },
  });

  for (const lvl of levelsWithoutNational) {
    await tenantPrisma.performanceLevel.update({
      where: { id: lvl.id },
      data: { nationalLevel: inferNationalLevel(lvl.code, lvl.isPassing, lvl.sortOrder) },
    });
  }

  const periodsWithoutCode = await tenantPrisma.academicPeriod.findMany({
    where: { code: null },
    select: { id: true, periodNumber: true },
  });

  for (const period of periodsWithoutCode) {
    await tenantPrisma.academicPeriod.update({
      where: { id: period.id },
      data: { code: `P${period.periodNumber}` },
    });
  }

  const recoveredGrades = await tenantPrisma.periodSubjectGrade.findMany({
    where: { recoveryScore: { not: null }, isRecovered: false },
    select: { id: true, numericScore: true, finalPeriodScore: true },
  });

  for (const g of recoveredGrades) {
    if (Number(g.finalPeriodScore) > Number(g.numericScore)) {
      await tenantPrisma.periodSubjectGrade.update({
        where: { id: g.id },
        data: { isRecovered: true },
      });
    }
  }

  await tenantPrisma.finalSubjectGrade.updateMany({
    where: { isPassed: true, promotionStatus: 'PENDING_RECOVERY' },
    data: { promotionStatus: 'PROMOTED' },
  });
}
