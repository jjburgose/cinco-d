import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

const DEFAULT_GROUP_CATALOG_ITEMS: Array<{
  code: string;
  name: string | null;
  sortOrder: number;
  isActive: boolean;
}> = [
  { code: '01', name: 'A', sortOrder: 1, isActive: true },
  { code: '02', name: 'B', sortOrder: 2, isActive: true },
  { code: '03', name: 'C', sortOrder: 3, isActive: true },
  { code: '04', name: 'D', sortOrder: 4, isActive: true },
];

/**
 * Sincroniza idempotentemente el catálogo maestro de grupos (`aca_catalogo_grupos`):
 * - Importa todos los códigos ya existentes en `aca_grupos` (sin sobrescribir su estado si ya existen).
 * - Si el catálogo está vacío y no había grupos ofertados, siembra los códigos SIMAT base (01, 02, 03, 04).
 */
export async function syncTenantDefaultGroupCatalog(
  tenantPrisma: TenantPrismaClient,
): Promise<void> {
  const [existingCatalog, existingOfferCodes] = await Promise.all([
    tenantPrisma.groupCatalog.findMany({ select: { code: true, sortOrder: true } }),
    tenantPrisma.academicGroup.findMany({
      where: { deletedAt: null },
      distinct: ['code'],
      select: { code: true },
    }),
  ]);

  const existingSet = new Set(existingCatalog.map((c) => c.code.trim().toUpperCase()));
  let nextSortOrder =
    existingCatalog.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1;

  const sortedOfferCodes = existingOfferCodes
    .map((g) => g.code.trim().toUpperCase())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' }));

  for (const code of sortedOfferCodes) {
    if (existingSet.has(code)) continue;
    await tenantPrisma.groupCatalog.create({
      data: {
        code,
        name: null,
        sortOrder: nextSortOrder,
        isActive: true,
      },
    });
    existingSet.add(code);
    nextSortOrder += 1;
  }

  if (existingSet.size === 0) {
    for (const item of DEFAULT_GROUP_CATALOG_ITEMS) {
      await tenantPrisma.groupCatalog.upsert({
        where: { code: item.code },
        update: {},
        create: item,
      });
    }
  }
}
