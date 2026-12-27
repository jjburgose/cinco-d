import { randomUUID } from 'crypto';
import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

const DEFAULT_INTEGRAL_5D_COMPONENTS = [
  {
    code: 'COGNITIVO',
    name: 'Saber (Cognitivo)',
    weightPct: 35,
    isPeriodExam: false,
    colorHex: '#1D4ED8',
    sortOrder: 1,
  },
  {
    code: 'PROCEDIMENTAL',
    name: 'Hacer (Procedimental)',
    weightPct: 35,
    isPeriodExam: false,
    colorHex: '#0F766E',
    sortOrder: 2,
  },
  {
    code: 'ACTITUDINAL',
    name: 'Ser (Actitudinal)',
    weightPct: 10,
    isPeriodExam: false,
    colorHex: '#D97706',
    sortOrder: 3,
  },
  {
    code: 'EVALUACION_PERIODO',
    name: 'Evaluación de Periodo',
    weightPct: 20,
    isPeriodExam: true,
    colorHex: '#7C3AED',
    sortOrder: 4,
  },
] as const;

/**
 * Pre-migración segura MariaDB 11 (Fase 5C) ejecutada ANTES de `prisma db push`:
 * - Si existe el índice único antiguo `(scale_config_id, code)` en `eva_componentes_5d`,
 *   crea un índice auxiliar en `scale_config_id` (para la FK), elimina el índice único antiguo
 *   y deja la tabla lista para la migración limpia a `UNIQUE(scheme_id, code)` sin `--accept-data-loss`.
 */
export async function preSyncGradingPhase5C(tenantPrisma: TenantPrismaClient): Promise<void> {
  try {
    const columns = await tenantPrisma.$queryRawUnsafe<Array<{ COLUMN_NAME: string }>>(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'eva_componentes_5d'`,
    );
    if (columns.length === 0) return;

    const colNames = new Set(columns.map((c) => c.COLUMN_NAME.toLowerCase()));
    if (!colNames.has('scheme_id')) {
      await tenantPrisma.$executeRawUnsafe(
        'ALTER TABLE `eva_componentes_5d` ADD COLUMN `scheme_id` CHAR(36) NULL AFTER `scale_config_id`',
      );
    }

    const indexes = await tenantPrisma.$queryRawUnsafe<
      Array<{ INDEX_NAME: string; NON_UNIQUE: number; COLS: string }>
    >(
      `SELECT INDEX_NAME, NON_UNIQUE, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',') AS COLS
       FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'eva_componentes_5d'
       GROUP BY INDEX_NAME, NON_UNIQUE`,
    );

    const hasScaleIdx = indexes.some(
      (idx) => idx.COLS.toLowerCase() === 'scale_config_id',
    );
    if (!hasScaleIdx) {
      await tenantPrisma.$executeRawUnsafe(
        'ALTER TABLE `eva_componentes_5d` ADD INDEX `eva_componentes_5d_scale_config_id_idx` (`scale_config_id`)',
      );
    }

    const oldUnique = indexes.find(
      (idx) =>
        Number(idx.NON_UNIQUE) === 0 &&
        idx.INDEX_NAME !== 'PRIMARY' &&
        idx.COLS.toLowerCase() === 'scale_config_id,code',
    );
    if (oldUnique) {
      await tenantPrisma.$executeRawUnsafe(
        `ALTER TABLE \`eva_componentes_5d\` DROP INDEX \`${oldUnique.INDEX_NAME}\``,
      );
    }

    const hasNewUnique = indexes.some(
      (idx) =>
        Number(idx.NON_UNIQUE) === 0 &&
        idx.COLS.toLowerCase() === 'scheme_id,code',
    );
    if (!hasNewUnique) {
      await tenantPrisma.$executeRawUnsafe(
        'ALTER TABLE `eva_componentes_5d` ADD UNIQUE INDEX `eva_componentes_5d_scheme_id_code_key` (`scheme_id`, `code`)',
      );
    }
  } catch {
    // La tabla aún no existe (colegio en aprovisionamiento inicial) o ya fue migrada.
  }
}

/**
 * Sincronización idempotente Fase 5C (`INTEGRAL_5D` + Cascada de Componentes):
 * - Crea un esquema `GLOBAL` en `eva_esquemas_componentes` por cada `eva_escalas_5d` que no lo tenga.
 * - Enlaza cualquier componente previo de `eva_componentes_5d` con `scheme_id IS NULL` al esquema `GLOBAL`.
 * - Si la escala activa aún no tiene ningún componente, siembra el esquema base MEN 100%
 *   (Saber 35% + Hacer 35% + Ser 10% + Evaluación de Periodo 20%).
 */
export async function syncTenantGradingPhase5C(tenantPrisma: TenantPrismaClient): Promise<void> {
  const scales = await tenantPrisma.gradingScaleConfig.findMany({
    orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    include: {
      componentSchemes: {
        where: { scopeKey: 'GLOBAL' },
      },
      evaluationComponents: {
        orderBy: { sortOrder: 'asc' },
      },
    },
  });

  for (const scale of scales) {
    let globalScheme = scale.componentSchemes[0] ?? null;
    if (!globalScheme) {
      globalScheme = await tenantPrisma.evaluationComponentScheme.create({
        data: {
          id: randomUUID(),
          scaleConfigId: scale.id,
          scopeType: 'GLOBAL',
          scopeKey: 'GLOBAL',
          name: 'Esquema Institucional Global 5D',
          isActive: true,
        },
      });
    }

    // Vincular componentes existentes sin schemeId al esquema GLOBAL
    const unlinkedIds = scale.evaluationComponents
      .filter((c) => !c.schemeId)
      .map((c) => c.id);

    if (unlinkedIds.length > 0) {
      await tenantPrisma.evaluationComponent.updateMany({
        where: { id: { in: unlinkedIds } },
        data: { schemeId: globalScheme.id },
      });
    }

    // Si la escala no tenía ningún componente aún, sembrar los 4 componentes base 100%
    if (scale.evaluationComponents.length === 0) {
      for (const comp of DEFAULT_INTEGRAL_5D_COMPONENTS) {
        await tenantPrisma.evaluationComponent.create({
          data: {
            scaleConfigId: scale.id,
            schemeId: globalScheme.id,
            code: comp.code,
            name: comp.name,
            weightPct: comp.weightPct,
            isPeriodExam: comp.isPeriodExam,
            colorHex: comp.colorHex,
            sortOrder: comp.sortOrder,
          },
        });
      }
    }
  }
}
