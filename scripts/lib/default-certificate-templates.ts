import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';
import { DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES } from '../../packages/shared-types/src/index';

/**
 * Pre-paso seguro MariaDB: agrega `consecutive_year`, `consecutive_number` y el índice único
 * compuesto en `doc_emitidos` de forma idempotente para que `prisma db push` no requiera
 * `--accept-data-loss` sobre colegios que ya tienen historial emitido.
 */
export async function preSyncCertificateTemplatesSchema(
  tenantPrisma: TenantPrismaClient,
): Promise<void> {
  const cols = await tenantPrisma.$queryRaw<Array<{ COLUMN_NAME: string }>>`
    SELECT COLUMN_NAME
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'doc_emitidos'
      AND COLUMN_NAME IN ('consecutive_year', 'consecutive_number')
  `;
  const colSet = new Set(cols.map((c) => c.COLUMN_NAME));
  if (!colSet.has('consecutive_year')) {
    await tenantPrisma.$executeRawUnsafe(
      'ALTER TABLE doc_emitidos ADD COLUMN consecutive_year INT NULL AFTER verification_code',
    );
  }
  if (!colSet.has('consecutive_number')) {
    await tenantPrisma.$executeRawUnsafe(
      'ALTER TABLE doc_emitidos ADD COLUMN consecutive_number INT NULL AFTER consecutive_year',
    );
  }

  const indexes = await tenantPrisma.$queryRaw<Array<{ INDEX_NAME: string }>>`
    SELECT DISTINCT INDEX_NAME
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'doc_emitidos'
      AND INDEX_NAME = 'doc_emitidos_consecutive_year_consecutive_number_key'
  `;
  if (indexes.length === 0) {
    await tenantPrisma.$executeRawUnsafe(
      'CREATE UNIQUE INDEX doc_emitidos_consecutive_year_consecutive_number_key ON doc_emitidos (consecutive_year, consecutive_number)',
    );
  }
}

export function buildDefaultCertificateSignatures(options?: {
  showRectorSignature?: boolean;
  showSecretarySignature?: boolean;
}) {
  const showRector = options?.showRectorSignature !== false;
  const items = [];
  if (showRector) {
    items.push({
      source: 'RECTOR' as const,
      customRoleLabel: 'RECTOR(A)',
      mode: 'DIGITAL_IMAGE' as const,
      showDocumentNumber: false,
      showSubtitle: true,
    });
  }
  if (options?.showSecretarySignature === true) {
    items.push({
      source: 'SECRETARY' as const,
      customRoleLabel: 'SECRETARIO(A) ACADÉMICO(A)',
      mode: 'DIGITAL_IMAGE' as const,
      showDocumentNumber: false,
      showSubtitle: true,
    });
  }
  return {
    enabled: items.length > 0,
    layout: 'AUTO' as const,
    items,
  };
}

/**
 * Siembra de forma idempotente las 5 plantillas oficiales de certificados en
 * `cfg_certificados_plantillas` sin sobrescribir cambios personalizados por la institución.
 */
export async function syncTenantDefaultCertificateTemplates(
  tenantPrisma: TenantPrismaClient,
): Promise<{ created: number; defaultsRefreshed: number }> {
  let created = 0;
  let defaultsRefreshed = 0;

  for (const tpl of DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES) {
    const existing = await tenantPrisma.certificateTemplate.findUnique({
      where: { code: tpl.code },
      select: {
        id: true,
        htmlTemplate: true,
        cssTemplate: true,
        defaultHtmlTemplate: true,
        defaultCssTemplate: true,
      },
    });

    if (!existing) {
      await tenantPrisma.certificateTemplate.create({
        data: {
          code: tpl.code,
          systemKey: tpl.code,
          sortOrder: tpl.sortOrder,
          name: tpl.name,
          description: tpl.description,
          htmlTemplate: tpl.htmlTemplate,
          cssTemplate: tpl.cssTemplate,
          defaultHtmlTemplate: tpl.htmlTemplate,
          defaultCssTemplate: tpl.cssTemplate,
          headerMode: 'INHERIT_DEFAULT',
          headerPresetCode: null,
          footerMode: 'INHERIT_DEFAULT',
          footerPresetCode: null,
          pageFormat: 'LETTER',
          orientation: 'PORTRAIT',
          signaturesJson: buildDefaultCertificateSignatures({
            showRectorSignature: true,
            showSecretarySignature: false,
          }),
          optionsJson: tpl.options as unknown as object,
          isSystem: true,
          isActive: true,
        },
      });
      created += 1;
    } else if (
      existing.defaultHtmlTemplate !== tpl.htmlTemplate ||
      existing.defaultCssTemplate !== tpl.cssTemplate
    ) {
      const htmlUntouched =
        existing.defaultHtmlTemplate !== null &&
        existing.htmlTemplate.trim() === existing.defaultHtmlTemplate.trim();
      const cssUntouched =
        existing.defaultCssTemplate !== null &&
        existing.cssTemplate.trim() === existing.defaultCssTemplate.trim();

      await tenantPrisma.certificateTemplate.update({
        where: { id: existing.id },
        data: {
          systemKey: tpl.code,
          isSystem: true,
          ...(htmlUntouched ? { htmlTemplate: tpl.htmlTemplate } : {}),
          ...(cssUntouched ? { cssTemplate: tpl.cssTemplate } : {}),
          defaultHtmlTemplate: tpl.htmlTemplate,
          defaultCssTemplate: tpl.cssTemplate,
        },
      });
      defaultsRefreshed += 1;
    }
  }

  return { created, defaultsRefreshed };
}
