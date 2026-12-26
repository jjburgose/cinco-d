import type { PrismaClient as MasterPrismaClient } from '../../apps/backend/node_modules/@prisma/client-master';
import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

const PLAN_RANK: Record<string, number> = {
  STARTER: 1,
  STANDARD: 2,
  PREMIUM: 3,
  ENTERPRISE: 4,
};

export interface GlobalModuleSyncRef {
  id: string;
  code: string;
  name: string;
  minPlan: string;
  isCore: boolean;
  defaultOn: boolean;
}

export interface SyncTenantModulesResult {
  createdEntitlements: number;
  createdTenantModules: number;
  createdModuleCodes: string[];
}

/**
 * Sincroniza idempotentemente módulos nuevos del catálogo global (db_cincod.mod_catalogo_global)
 * hacia ten_modulos_habilitados y cfg_modulos en colegios ya aprovisionados.
 *
 * Reglas estrictas:
 * 1. Nunca sobrescribe ten_modulos_habilitados existentes.
 * 2. Nunca sobrescribe cfg_modulos existentes (respeta cambios manuales hechos por el colegio o SuperAdmin).
 * 3. Al insertar por primera vez un módulo faltante en cfg_modulos, respeta ten_modulos_habilitados.is_allowed
 *    y mod_catalogo_global.default_on (isEnabled = isAllowed ? mod.defaultOn : false).
 */
export async function syncTenantModulesFromCatalog(
  masterPrisma: MasterPrismaClient,
  tenantPrisma: TenantPrismaClient,
  tenant: { id: string; subscriptionPlan: string },
  preloadedGlobalModules?: GlobalModuleSyncRef[],
): Promise<SyncTenantModulesResult> {
  const globalModules =
    preloadedGlobalModules ??
    (await masterPrisma.globalModule.findMany({
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        minPlan: true,
        isCore: true,
        defaultOn: true,
      },
    }));

  if (globalModules.length === 0) {
    return { createdEntitlements: 0, createdTenantModules: 0, createdModuleCodes: [] };
  }

  const [existingEntitlements, existingTenantModules] = await Promise.all([
    masterPrisma.tenantModuleEntitlement.findMany({
      where: { tenantId: tenant.id },
      select: { moduleId: true, isAllowed: true },
    }),
    tenantPrisma.tenantModule.findMany({
      select: { moduleCode: true },
    }),
  ]);

  const entByModuleId = new Map(existingEntitlements.map((e) => [e.moduleId, e.isAllowed]));
  const existingTenantCodes = new Set(existingTenantModules.map((m) => m.moduleCode));
  const tenantPlanRank = PLAN_RANK[tenant.subscriptionPlan] ?? 2;

  let createdEntitlements = 0;
  let createdTenantModules = 0;
  const createdModuleCodes: string[] = [];

  for (const mod of globalModules) {
    let isAllowed: boolean;

    if (entByModuleId.has(mod.id)) {
      isAllowed = mod.isCore ? true : Boolean(entByModuleId.get(mod.id));
    } else {
      isAllowed = mod.isCore ? true : (PLAN_RANK[mod.minPlan] ?? 1) <= tenantPlanRank;
      await masterPrisma.tenantModuleEntitlement.create({
        data: {
          tenantId: tenant.id,
          moduleId: mod.id,
          isAllowed,
          reason: isAllowed
            ? null
            : `Requiere plan ${mod.minPlan} o superior (sincronizado automáticamente)`,
        },
      });
      createdEntitlements += 1;
    }

    if (!existingTenantCodes.has(mod.code)) {
      await tenantPrisma.tenantModule.create({
        data: {
          moduleCode: mod.code,
          name: mod.name,
          isEnabled: isAllowed ? mod.defaultOn : false,
        },
      });
      createdTenantModules += 1;
      createdModuleCodes.push(mod.code);
    }
  }

  return {
    createdEntitlements,
    createdTenantModules,
    createdModuleCodes,
  };
}
