import { DEFAULT_ENROLLMENT_REQUIREMENTS } from '@cincod/shared-types';
import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

/**
 * Siembra idempotentemente el catálogo inicial de requisitos de matrícula
 * (`est_requisitos_matricula`) únicamente cuando la tabla está vacía en el colegio,
 * respetando cualquier personalización que realice el administrador.
 */
export async function syncTenantDefaultEnrollmentRequirements(
  tenantPrisma: TenantPrismaClient,
): Promise<number> {
  const existingCount = await tenantPrisma.enrollmentRequirement.count();
  if (existingCount > 0) {
    return 0;
  }

  await tenantPrisma.enrollmentRequirement.createMany({
    data: DEFAULT_ENROLLMENT_REQUIREMENTS.map((item) => ({
      educationLevel: item.educationLevel,
      description: item.description,
      sortOrder: item.sortOrder,
      isActive: true,
      showOnPublicPortal: true,
    })),
  });

  return DEFAULT_ENROLLMENT_REQUIREMENTS.length;
}
