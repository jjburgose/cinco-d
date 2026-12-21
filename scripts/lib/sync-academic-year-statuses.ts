import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

/**
 * Sincroniza idempotentemente el ciclo de vida de los años lectivos (`aca_anios_lectivos`):
 * - Garantiza exactamente 1 año `VIGENTE` (`isCurrent = true, isClosed = false`) si existen años.
 * - Marca como `FINALIZADO` (`isCurrent = false, isClosed = true`) todos los años anteriores al `VIGENTE`
 *   (o marcados previamente como cerrados).
 * - Permite máximo 1 año posterior al `VIGENTE` en estado `INSCRIPCION` (`isCurrent = false, isClosed = false`).
 */
export async function syncTenantAcademicYearStatuses(
  tenantPrisma: TenantPrismaClient,
): Promise<void> {
  const years = await tenantPrisma.academicYear.findMany({
    where: { deletedAt: null },
    orderBy: [{ yearCode: 'desc' }],
  });

  if (years.length === 0) return;

  const currentYear =
    years.find((y) => y.isCurrent) ??
    years.find((y) => !y.isClosed) ??
    years[0];

  let assignedInscription = false;

  for (const year of years) {
    let targetStatus: 'VIGENTE' | 'INSCRIPCION' | 'FINALIZADO';
    let targetIsCurrent = false;
    let targetIsClosed = false;

    if (year.id === currentYear.id) {
      targetStatus = 'VIGENTE';
      targetIsCurrent = true;
      targetIsClosed = false;
    } else if (year.yearCode < currentYear.yearCode || year.isClosed) {
      targetStatus = 'FINALIZADO';
      targetIsCurrent = false;
      targetIsClosed = true;
    } else if (!assignedInscription) {
      targetStatus = 'INSCRIPCION';
      targetIsCurrent = false;
      targetIsClosed = false;
      assignedInscription = true;
    } else {
      targetStatus = 'FINALIZADO';
      targetIsCurrent = false;
      targetIsClosed = true;
    }

    if (
      year.status !== targetStatus ||
      year.isCurrent !== targetIsCurrent ||
      year.isClosed !== targetIsClosed
    ) {
      await tenantPrisma.academicYear.update({
        where: { id: year.id },
        data: {
          status: targetStatus,
          isCurrent: targetIsCurrent,
          isClosed: targetIsClosed,
        },
      });
    }
  }
}
