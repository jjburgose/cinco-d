import { ENROLLMENT_STATUS_CATALOG } from '@cincod/shared-types';
import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

/**
 * Sincroniza idempotentemente el catálogo oficial de estados de matrícula
 * (`est_estados_matricula`, IDs 1..8) en la BD aislada de un colegio.
 */
export async function syncTenantDefaultEnrollmentStatuses(
  tenantPrisma: TenantPrismaClient,
): Promise<void> {
  for (const item of ENROLLMENT_STATUS_CATALOG) {
    await tenantPrisma.enrollmentStatusCatalog.upsert({
      where: { id: item.id },
      update: {
        code: item.code,
        description: item.description,
        certificateLabel: item.certificateLabel,
        isActive: item.isActive,
        occupiesSeat: item.occupiesSeat,
      },
      create: {
        id: item.id,
        code: item.code,
        description: item.description,
        certificateLabel: item.certificateLabel,
        isActive: item.isActive,
        occupiesSeat: item.occupiesSeat,
      },
    });
  }
}
