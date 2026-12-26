import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

/**
 * Sincroniza idempotentemente las firmas existentes en cfg_colegio (rector / secretaría)
 * hacia los perfiles seg_usuarios correspondientes (signature_file_id) cuando el usuario
 * aún no tiene firma cargada, sin sobrescribir cambios posteriores.
 */
export async function syncTenantInitialSignatures(
  tenantPrisma: TenantPrismaClient,
): Promise<void> {
  const cfg = await tenantPrisma.schoolConfig.findFirst({
    select: {
      rectorUserId: true,
      rectorSignatureId: true,
      secretaryUserId: true,
      secretarySignatureId: true,
    },
  });

  if (!cfg) return;

  const now = new Date();

  if (cfg.rectorUserId && cfg.rectorSignatureId) {
    const user = await tenantPrisma.user.findUnique({
      where: { id: cfg.rectorUserId },
      select: { id: true, signatureFileId: true, signatureTitle: true },
    });
    if (user && !user.signatureFileId) {
      await tenantPrisma.user.update({
        where: { id: user.id },
        data: {
          signatureFileId: cfg.rectorSignatureId,
          signatureTitle: user.signatureTitle || 'Rector(a)',
          signatureUpdatedAt: now,
        },
      });
    }
  }

  if (cfg.secretaryUserId && cfg.secretarySignatureId) {
    const user = await tenantPrisma.user.findUnique({
      where: { id: cfg.secretaryUserId },
      select: { id: true, signatureFileId: true, signatureTitle: true },
    });
    if (user && !user.signatureFileId) {
      await tenantPrisma.user.update({
        where: { id: user.id },
        data: {
          signatureFileId: cfg.secretarySignatureId,
          signatureTitle: user.signatureTitle || 'Secretario(a) Académico(a)',
          signatureUpdatedAt: now,
        },
      });
    }
  }
}
