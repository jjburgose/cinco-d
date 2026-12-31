import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';
import {
  DOCUMENT_KINDS,
  getDefaultLayoutCodeForKind,
  isCertificateDocumentKind,
  type DocumentKindCode,
} from '../../packages/shared-types/src/index';

export function buildDefaultSignaturesForDocumentKind(
  kind: DocumentKindCode,
  legacyOverrides?: { showRectorSignature?: boolean; showSecretarySignature?: boolean },
) {
  const showRector = legacyOverrides?.showRectorSignature !== false;
  const showSecretary = legacyOverrides?.showSecretarySignature !== false;

  switch (kind) {
    case 'BOLETIN_PERIODO':
      return {
        enabled: true,
        layout: 'AUTO' as const,
        items: [
          ...(showRector
            ? [
                {
                  source: 'RECTOR' as const,
                  customRoleLabel: 'Rector(a)',
                  mode: 'DIGITAL_IMAGE' as const,
                  showDocumentNumber: false,
                  showSubtitle: true,
                },
              ]
            : []),
          {
            source: 'HOMEROOM_TEACHER' as const,
            customRoleLabel: 'Director(a) de Grupo',
            mode: 'DIGITAL_IMAGE' as const,
            showDocumentNumber: false,
            showSubtitle: true,
          },
        ],
      };
    case 'BOLETIN_ANUAL':
      return {
        enabled: true,
        layout: 'AUTO' as const,
        items: [
          ...(showRector
            ? [
                {
                  source: 'RECTOR' as const,
                  customRoleLabel: 'Rector(a)',
                  mode: 'DIGITAL_IMAGE' as const,
                  showDocumentNumber: false,
                  showSubtitle: true,
                },
              ]
            : []),
          {
            source: 'HOMEROOM_TEACHER' as const,
            customRoleLabel: 'Director(a) de Grupo',
            mode: 'DIGITAL_IMAGE' as const,
            showDocumentNumber: false,
            showSubtitle: true,
          },
          ...(showSecretary
            ? [
                {
                  source: 'SECRETARY' as const,
                  customRoleLabel: 'Secretario(a) Académico(a)',
                  mode: 'DIGITAL_IMAGE' as const,
                  showDocumentNumber: false,
                  showSubtitle: true,
                },
              ]
            : []),
        ],
      };
    case 'FICHA_MATRICULA':
      return {
        enabled: true,
        layout: '3' as const,
        items: [
          {
            source: 'PRIMARY_GUARDIAN' as const,
            customRoleLabel: 'Padre de Familia / Acudiente',
            mode: 'HANDWRITTEN_LINE' as const,
            showDocumentNumber: true,
            showSubtitle: false,
          },
          {
            source: 'STUDENT' as const,
            customRoleLabel: 'Estudiante',
            mode: 'HANDWRITTEN_LINE' as const,
            showDocumentNumber: true,
            showSubtitle: false,
          },
          ...(showRector
            ? [
                {
                  source: 'RECTOR' as const,
                  customRoleLabel: 'Rectoría / Matrículas',
                  mode: 'DIGITAL_IMAGE' as const,
                  showDocumentNumber: false,
                  showSubtitle: true,
                },
              ]
            : []),
        ],
      };
    case 'CERTIFICADO_ESTUDIO':
    case 'CERTIFICADO_NOTAS':
    case 'CERTIFICADO_MATRICULA':
      return {
        enabled: true,
        layout: 'AUTO' as const,
        items: [
          ...(showRector
            ? [
                {
                  source: 'RECTOR' as const,
                  customRoleLabel: 'Rector(a)',
                  mode: 'DIGITAL_IMAGE' as const,
                  showDocumentNumber: false,
                  showSubtitle: true,
                },
              ]
            : []),
          ...(showSecretary
            ? [
                {
                  source: 'SECRETARY' as const,
                  customRoleLabel: 'Secretario(a) Académico(a)',
                  mode: 'DIGITAL_IMAGE' as const,
                  showDocumentNumber: false,
                  showSubtitle: true,
                },
              ]
            : []),
        ],
      };
    case 'PLANILLA_NOTAS':
    case 'PLANILLA_ASISTENCIA':
      return {
        enabled: true,
        layout: '2' as const,
        items: [
          {
            source: 'SUBJECT_TEACHER' as const,
            customRoleLabel: 'Docente Titular',
            mode: 'HANDWRITTEN_LINE' as const,
            showDocumentNumber: false,
            showSubtitle: false,
          },
          {
            source: 'ACADEMIC_COORDINATOR' as const,
            customRoleLabel: 'Coordinador(a) Académico(a)',
            mode: 'HANDWRITTEN_LINE' as const,
            showDocumentNumber: false,
            showSubtitle: false,
          },
        ],
      };
    case 'LISTA_ESTUDIANTES':
    default:
      return {
        enabled: true,
        layout: '2' as const,
        items: [
          {
            source: 'HOMEROOM_TEACHER' as const,
            customRoleLabel: 'Director(a) de Grupo',
            mode: 'HANDWRITTEN_LINE' as const,
            showDocumentNumber: false,
            showSubtitle: false,
          },
          {
            source: 'ACADEMIC_COORDINATOR' as const,
            customRoleLabel: 'Coordinador(a) Académico(a)',
            mode: 'HANDWRITTEN_LINE' as const,
            showDocumentNumber: false,
            showSubtitle: false,
          },
        ],
      };
  }
}

/**
 * Siembra de forma idempotente la configuración base en `cfg_plantillas_documento`
 * para los 9 tipos de documento (`educationLevel = 'ALL'`), migrando sin pérdida
 * las preferencias previas de `cfg_plantillas.overrides_json`.
 */
export async function syncTenantDefaultDocumentTemplates(
  tenantPrisma: TenantPrismaClient,
): Promise<void> {
  const selection = await tenantPrisma.tenantTemplateSelection.findFirst({
    where: { isActive: true },
    orderBy: { updatedAt: 'desc' },
  });

  const legacy =
    selection?.overridesJson && typeof selection.overridesJson === 'object'
      ? (selection.overridesJson as Record<string, unknown>)
      : {};

  // Migrar configuración base compartida si headerConfigJson / footerConfigJson aún están vacíos
  if (selection && (!selection.headerConfigJson || !selection.footerConfigJson)) {
    const defaultHeaderPreset =
      selection.masterPackageCode === 'executive'
        ? 'EXECUTIVE_BANNER'
        : selection.masterPackageCode === 'modern_minimal'
          ? 'MODERN_LEFT'
          : 'CLASSIC_CENTERED';

    await tenantPrisma.tenantTemplateSelection.update({
      where: { id: selection.id },
      data: {
        defaultHeaderPreset: selection.defaultHeaderPreset || defaultHeaderPreset,
        defaultFooterPreset:
          legacy.showQrCode === false ? 'LEGAL_ONLY' : selection.defaultFooterPreset || 'OFFICIAL_QR',
        ...(selection.headerConfigJson
          ? {}
          : {
              headerConfigJson: {
                showLogo: legacy.showLogo !== false,
                showSecondaryLogo: false,
                showSlogan: true,
                showApprovalResolution: true,
                showDaneCode: true,
                showNit: true,
                showIcfesCode: true,
                showAddressContact: true,
                showDocumentBadge: true,
                headerNote: typeof legacy.headerNote === 'string' ? legacy.headerNote : null,
                bannerMaxHeightPx: 100,
              },
            }),
        ...(selection.footerConfigJson
          ? {}
          : {
              footerConfigJson: {
                showQrCode: legacy.showQrCode !== false,
                showPageNumbers: true,
                showContactLine: true,
                showVerificationMetadata: true,
                footerNote: typeof legacy.footerNote === 'string' ? legacy.footerNote : null,
              },
            }),
      },
    });
  }

  for (const kind of DOCUMENT_KINDS) {
    // Los certificados configurables viven ahora en cfg_certificados_plantillas;
    // conservamos solo CERTIFICADO_ESTUDIO en cfg_plantillas_documento por compatibilidad de Formatos
    if (isCertificateDocumentKind(kind) && kind !== 'CERTIFICADO_ESTUDIO') {
      continue;
    }
    const existing = await tenantPrisma.documentTemplateConfig.findUnique({
      where: {
        documentKind_educationLevel: {
          documentKind: kind,
          educationLevel: 'ALL',
        },
      },
      select: { id: true },
    });

    if (existing) continue;

    const isRoster =
      kind === 'PLANILLA_NOTAS' || kind === 'PLANILLA_ASISTENCIA';

    await tenantPrisma.documentTemplateConfig.create({
      data: {
        documentKind: kind,
        educationLevel: 'ALL',
        layoutCode: getDefaultLayoutCodeForKind(kind),
        themeStyleCode: 'INHERIT',
        headerMode: isRoster ? 'CUSTOM_PRESET' : 'INHERIT_DEFAULT',
        headerPresetCode: isRoster ? 'COMPACT_ONE_LINE' : null,
        footerMode: isRoster ? 'CUSTOM_PRESET' : 'INHERIT_DEFAULT',
        footerPresetCode: isRoster ? 'LEGAL_ONLY' : null,
        pageFormat: 'INHERIT',
        orientation: isRoster ? 'LANDSCAPE' : 'PORTRAIT',
        signaturesJson: buildDefaultSignaturesForDocumentKind(kind, {
          showRectorSignature: legacy.showRectorSignature !== false,
          showSecretarySignature: legacy.showSecretarySignature !== false,
        }),
        contentOptionsJson: {
          showIndicators: legacy.showIndicators !== false,
          showAbsences: legacy.showAbsences !== false,
          showAreaSummary: legacy.showAreaSummary !== false,
          showStudentRanking: legacy.showStudentRanking !== false,
          showScaleLegend: true,
          showNumericScore: true,
          showTeacherComments: true,
          showHomeroomObservationBox: true,
          showCityOnCertificates: true,
          cityExpedition: typeof legacy.cityExpedition === 'string' ? legacy.cityExpedition : null,
          certificatePurposeDefault:
            typeof legacy.certificatePurposeDefault === 'string'
              ? legacy.certificatePurposeDefault
              : null,
        },
        isActive: true,
      },
    });
  }

  // Semilla predeterminada de Boletín Cualitativo para Preescolar (Decreto 2247) en colegios nuevos
  const existingPreescolarBoletin = await tenantPrisma.documentTemplateConfig.findUnique({
    where: {
      documentKind_educationLevel: {
        documentKind: 'BOLETIN_PERIODO',
        educationLevel: 'PREESCOLAR',
      },
    },
    select: { id: true },
  });

  if (!existingPreescolarBoletin) {
    await tenantPrisma.documentTemplateConfig.create({
      data: {
        documentKind: 'BOLETIN_PERIODO',
        educationLevel: 'PREESCOLAR',
        displayName: 'Boletín Preescolar / Transición (Cualitativo)',
        layoutCode: 'boletin_preescolar_cualitativo',
        themeStyleCode: 'INHERIT',
        headerMode: 'INHERIT_DEFAULT',
        headerPresetCode: null,
        footerMode: 'INHERIT_DEFAULT',
        footerPresetCode: null,
        pageFormat: 'INHERIT',
        orientation: 'PORTRAIT',
        signaturesJson: buildDefaultSignaturesForDocumentKind('BOLETIN_PERIODO', {
          showRectorSignature: legacy.showRectorSignature !== false,
          showSecretarySignature: legacy.showSecretarySignature !== false,
        }),
        contentOptionsJson: {
          showIndicators: true,
          showAbsences: legacy.showAbsences !== false,
          showAreaSummary: false,
          showStudentRanking: false,
          showScaleLegend: false,
          showNumericScore: false,
          showTeacherComments: true,
          showHomeroomObservationBox: true,
          showCityOnCertificates: true,
          cityExpedition: null,
          certificatePurposeDefault: null,
        },
        isActive: true,
      },
    });
  }
}
