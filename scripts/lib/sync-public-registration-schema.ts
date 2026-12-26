import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

/**
 * Pre-paso idempotente para MariaDB 11 antes de `prisma db push`:
 * `seg_solicitudes_registro.created_user_id` pasa de `@unique` a índice normal para permitir
 * que un acudiente radique múltiples inscripciones (varios hijos o re-postulaciones).
 * MariaDB exige crear el índice normal ANTES de eliminar el índice UNIQUE usado por la FK.
 */
export async function preSyncPublicRegistrationIndexes(
  prisma: TenantPrismaClient,
): Promise<void> {
  const tables = await prisma.$queryRawUnsafe<Array<{ TABLE_NAME: string }>>(
    `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'seg_solicitudes_registro'`,
  );
  if (tables.length === 0) return;

  const indexes = await prisma.$queryRawUnsafe<
    Array<{ INDEX_NAME: string; NON_UNIQUE: number; COLUMN_NAME: string }>
  >(
    `SELECT INDEX_NAME, NON_UNIQUE, COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'seg_solicitudes_registro'`,
  );

  const uniqueCreatedIdx = indexes.find(
    (i) => i.COLUMN_NAME === 'created_user_id' && Number(i.NON_UNIQUE) === 0,
  );
  if (!uniqueCreatedIdx) return;

  const hasNonUniqueCreatedIdx = indexes.some(
    (i) => i.COLUMN_NAME === 'created_user_id' && Number(i.NON_UNIQUE) === 1,
  );
  if (!hasNonUniqueCreatedIdx) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE seg_solicitudes_registro ADD INDEX seg_solicitudes_registro_created_user_id_idx (created_user_id)`,
    );
  }

  await prisma.$executeRawUnsafe(
    `ALTER TABLE seg_solicitudes_registro DROP INDEX \`${uniqueCreatedIdx.INDEX_NAME}\``,
  );
}

/**
 * Backfill idempotente post `prisma db push`: copia `payload_json.radicadoCode` hacia la
 * columna indexada `radicado_code` en solicitudes anteriores.
 */
export async function backfillPublicRegistrationRadicados(
  prisma: TenantPrismaClient,
): Promise<number> {
  const rows = await prisma.publicRegistrationRequest.findMany({
    where: { radicadoCode: null },
    select: { id: true, payloadJson: true },
  });
  let updated = 0;
  for (const r of rows) {
    const payload =
      r.payloadJson && typeof r.payloadJson === 'object' && !Array.isArray(r.payloadJson)
        ? (r.payloadJson as Record<string, unknown>)
        : {};
    if (typeof payload.radicadoCode === 'string' && payload.radicadoCode.trim().length > 0) {
      await prisma.publicRegistrationRequest.update({
        where: { id: r.id },
        data: { radicadoCode: payload.radicadoCode.trim().toUpperCase() },
      });
      updated += 1;
    }
  }
  return updated;
}
