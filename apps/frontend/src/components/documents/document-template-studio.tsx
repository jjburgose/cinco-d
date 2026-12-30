'use client';

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Eye,
  FileCode2,
  FileText,
  Image as ImageIcon,
  LayoutTemplate,
  Lock,
  Palette,
  PenTool,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  PDF_ORIENTATIONS,
  PDF_PAGE_FORMATS,
  SIGNATURE_LAYOUT_MODES,
  isCertificateDocumentKind,
  mapDocumentKindToFormatFamily,
  normalizeCertificateLayoutCode,
  type DocumentKindCode,
  type DocumentLayoutMeta,
  type FooterPresetCode,
  type FooterPresetMeta,
  type FormatFamilyCode,
  type HeaderPresetCode,
  type HeaderPresetMeta,
  type PdfOrientationCode,
  type SignatureLayoutMode,
  type SignatureRenderMode,
  type SignatureSourceMeta,
  type SignatureSourceType,
  type TemplateEducationLevelCode,
  type TemplateHeaderFooterMode,
} from '@cincod/shared-types';
import type {
  DocumentContentOptions,
  DocumentFooterConfig,
  DocumentHeaderConfig,
  DocumentSignatureBlockItem,
  DocumentSignaturesConfig,
  TenantTemplatePolicy,
} from '@cincod/shared-validation';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

interface StudioBaseConfig {
  masterPackageId: string | null;
  masterPackageCode: string;
  defaultHeaderPreset: HeaderPresetCode;
  defaultFooterPreset: FooterPresetCode;
  secondaryLogoFileId: string | null;
  secondaryLogoUrl: string | null;
  headerBannerFileId: string | null;
  headerBannerUrl: string | null;
  headerConfig: DocumentHeaderConfig;
  footerConfig: DocumentFooterConfig;
  overrides: {
    pageFormat: string;
    reportAccentBgHex?: string | null;
    showSecondaryLogo?: boolean;
    allowInscriptionCertificate?: boolean;
  };
}

interface StudioFormatsMatrix {
  boletinByLevel: Array<{
    educationLevel: TemplateEducationLevelCode;
    educationLevelLabel: string;
    layoutCode: string;
    customTemplateItemId: string | null;
    showStudentRanking: boolean;
  }>;
  boletinAnual: {
    layoutCode: string;
    customTemplateItemId: string | null;
  };
  certificadoUnificado: {
    layoutCode: string;
    customTemplateItemId: string | null;
    showCityOnCertificates: boolean;
    cityExpedition: string | null;
  };
  fichaMatricula: {
    layoutCode: string;
    customTemplateItemId: string | null;
  };
  planillas: {
    planillaNotasLayoutCode: string;
    planillaAsistenciaLayoutCode: string;
    listaEstudiantesLayoutCode: string;
  };
  quickOptions: {
    reportAccentBgHex: string | null;
    showSecondaryLogo: boolean;
    allowInscriptionCertificate: boolean;
    showRankingPreescolar: boolean;
    showRankingGeneral: boolean;
  };
}

interface StudioUnifiedCertLayout {
  code: string;
  name: string;
  description: string;
  isCustom: boolean;
  customTemplateItemId: string | null;
}

const REPORT_ACCENT_SWATCHES = [
  { hex: '#F9EBEA', label: 'Rosa Suave' },
  { hex: '#EFF6FF', label: 'Azul Claro' },
  { hex: '#ECFDF5', label: 'Verde Menta' },
  { hex: '#FEF3C7', label: 'Ámbar Suave' },
  { hex: '#F3E8FF', label: 'Lila Claro' },
  { hex: '#F1F5F9', label: 'Gris Neutro' },
];

interface StudioCustomDesign {
  id: string;
  packageCode: string;
  packageName: string;
  documentKind: DocumentKindCode;
  layoutCode: string;
  name: string;
  description: string | null;
  isExclusive: boolean;
  orientation: string;
}

interface StudioDocumentConfigItem {
  id: string;
  documentKind: DocumentKindCode;
  documentLabel: string;
  educationLevel: TemplateEducationLevelCode;
  educationLevelLabel: string;
  displayName: string | null;
  layoutCode: string;
  customTemplateItemId: string | null;
  themeStyleCode: string;
  headerMode: TemplateHeaderFooterMode;
  headerPresetCode: HeaderPresetCode | null;
  headerOverrides: DocumentHeaderConfig | null;
  footerMode: TemplateHeaderFooterMode;
  footerPresetCode: FooterPresetCode | null;
  footerOverrides: DocumentFooterConfig | null;
  pageFormat: string;
  orientation: PdfOrientationCode;
  signatures: DocumentSignaturesConfig;
  contentOptions: DocumentContentOptions;
  isActive: boolean;
  updatedAt: string;
}

interface TemplateStudioResponse {
  baseConfig: StudioBaseConfig;
  templatePolicy: TenantTemplatePolicy;
  activeEducationLevels: Array<{ code: TemplateEducationLevelCode; label: string }>;
  formatsMatrix: StudioFormatsMatrix;
  packages: Array<{
    id: string;
    code: string;
    name: string;
    description: string | null;
    minPlan: string;
    isDefault: boolean;
    isAllowed: boolean;
    isSelected: boolean;
  }>;
  catalogs: {
    documentKinds: Array<{ code: DocumentKindCode; label: string }>;
    educationLevels: Array<{ code: TemplateEducationLevelCode; label: string }>;
    headerPresets: HeaderPresetMeta[];
    footerPresets: FooterPresetMeta[];
    signatureSources: SignatureSourceMeta[];
    builtinLayouts: DocumentLayoutMeta[];
    unifiedCertificateLayouts: StudioUnifiedCertLayout[];
    customDesigns: StudioCustomDesign[];
  };
  documentConfigs: StudioDocumentConfigItem[];
  customSignatories: Array<{
    id: string;
    code: string;
    category: string;
    fullName: string;
    roleTitle: string;
    hasSignature: boolean;
  }>;
  brandingReadiness?: {
    hasLogo: boolean;
    hasSecondaryLogo: boolean;
    hasRectorSignature: boolean;
    hasSecretarySignature: boolean;
    brandPrimaryHex: string;
  };
}

interface DocumentTemplateStudioProps {
  token: string;
  schoolName?: string;
  onNavigateToSignatures?: () => void;
  onNavigateToInstitution?: () => void;
}

const CERTIFICATE_VARIABLE_CHIPS = [
  '{{estudiante}}',
  '{{documento}}',
  '{{grado}}',
  '{{grupo}}',
  '{{anio}}',
  '{{sede}}',
  '{{jornada}}',
  '{{estado_certificado}}',
  '{{codigo_matricula}}',
  '{{proposito}}',
  '{{ciudad}}',
  '{{fecha}}',
  '{{colegio}}',
];

export function DocumentTemplateStudio({
  token,
  schoolName,
  onNavigateToSignatures,
  onNavigateToInstitution,
}: DocumentTemplateStudioProps) {
  const toast = useToast();
  const [studioTab, setStudioTab] = useState<'FORMATS' | 'DOCUMENTS' | 'BASE' | 'PACKAGES'>('FORMATS');
  const [loading, setLoading] = useState(true);
  const [studio, setStudio] = useState<TemplateStudioResponse | null>(null);

  // Estado Tab FORMATS (asignación rápida de formatos y opciones visuales — sin firmas)
  const [formatsDraft, setFormatsDraft] = useState<StudioFormatsMatrix | null>(null);
  const [savingFormats, setSavingFormats] = useState(false);

  // Estado Tab BASE (encabezado y pie compartidos)
  const [baseDraft, setBaseDraft] = useState<StudioBaseConfig | null>(null);
  const [savingBase, setSavingBase] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'SECONDARY_LOGO' | 'HEADER_BANNER' | null>(
    null,
  );

  // Estado Tab DOCUMENTS (lista / editor por documento y nivel educativo)
  const [docView, setDocView] = useState<'LIST' | 'EDIT'>('LIST');
  const [editingDoc, setEditingDoc] = useState<StudioDocumentConfigItem | null>(null);
  const [isNewVariant, setIsNewVariant] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);

  // Estado Tab PACKAGES
  const [applyingPkgId, setApplyingPkgId] = useState<string | null>(null);
  const [resetDocsOnPkg, setResetDocsOnPkg] = useState(false);

  // Vista previa PDF real con datos de muestra
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    blobUrl: string | null;
    filename: string;
  }>({ open: false, title: '', subtitle: '', blobUrl: null, filename: 'vista_previa.pdf' });

  const loadStudio = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<TemplateStudioResponse>('/api/templates/studio', { token });
      setStudio(res);
      setBaseDraft(res.baseConfig);
      setFormatsDraft(structuredClone(res.formatsMatrix));
    } catch (err) {
      toast.error(
        'No se pudo cargar el Centro de Diseño Documental',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  const closePreview = () => {
    if (previewState.blobUrl) URL.revokeObjectURL(previewState.blobUrl);
    setPreviewState({ open: false, title: '', subtitle: '', blobUrl: null, filename: 'vista_previa.pdf' });
  };

  async function runPreview(params: {
    documentKind: DocumentKindCode;
    educationLevel: TemplateEducationLevelCode;
    title: string;
    useBaseDraft?: boolean;
    useDocDraft?: StudioDocumentConfigItem | null;
    quickOverride?: {
      layoutCode: string;
      customTemplateItemId?: string | null;
      showStudentRanking?: boolean;
      showCityOnCertificates?: boolean;
      cityExpedition?: string | null;
      reportAccentBgHex?: string | null;
      showSecondaryLogo?: boolean;
    };
  }) {
    setPreviewLoading(true);
    try {
      const res = await fetch('/api/templates/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          documentKind: params.documentKind,
          educationLevel: params.educationLevel,
          ...(params.useBaseDraft && baseDraft
            ? {
                baseConfigOverride: {
                  defaultHeaderPreset: baseDraft.defaultHeaderPreset,
                  defaultFooterPreset: baseDraft.defaultFooterPreset,
                  headerConfigJson: baseDraft.headerConfig,
                  footerConfigJson: baseDraft.footerConfig,
                  overridesJson: { pageFormat: baseDraft.overrides.pageFormat },
                },
              }
            : params.quickOverride
              ? {
                  baseConfigOverride: {
                    ...(params.quickOverride.showSecondaryLogo !== undefined
                      ? {
                          headerConfigJson: {
                            showSecondaryLogo: params.quickOverride.showSecondaryLogo,
                          },
                        }
                      : {}),
                    overridesJson: {
                      reportAccentBgHex: params.quickOverride.reportAccentBgHex ?? null,
                      showSecondaryLogo: Boolean(params.quickOverride.showSecondaryLogo),
                    },
                  },
                }
              : {}),
          ...(params.useDocDraft
            ? {
                documentConfigOverride: {
                  documentKind: params.useDocDraft.documentKind,
                  educationLevel: params.useDocDraft.educationLevel,
                  layoutCode: params.useDocDraft.layoutCode,
                  customTemplateItemId: params.useDocDraft.customTemplateItemId,
                  themeStyleCode: params.useDocDraft.themeStyleCode,
                  headerMode: params.useDocDraft.headerMode,
                  headerPresetCode: params.useDocDraft.headerPresetCode,
                  footerMode: params.useDocDraft.footerMode,
                  footerPresetCode: params.useDocDraft.footerPresetCode,
                  pageFormat: params.useDocDraft.pageFormat,
                  orientation: params.useDocDraft.orientation,
                  signaturesJson: params.useDocDraft.signatures,
                  contentOptionsJson: params.useDocDraft.contentOptions,
                },
              }
            : params.quickOverride
              ? {
                  documentConfigOverride: {
                    documentKind: params.documentKind,
                    educationLevel: params.educationLevel,
                    layoutCode: params.quickOverride.layoutCode,
                    customTemplateItemId: params.quickOverride.customTemplateItemId ?? null,
                    contentOptionsJson: {
                      ...(params.quickOverride.showStudentRanking !== undefined
                        ? { showStudentRanking: params.quickOverride.showStudentRanking }
                        : {}),
                      ...(params.quickOverride.showCityOnCertificates !== undefined
                        ? { showCityOnCertificates: params.quickOverride.showCityOnCertificates }
                        : {}),
                      ...(params.quickOverride.cityExpedition !== undefined
                        ? { cityExpedition: params.quickOverride.cityExpedition }
                        : {}),
                    },
                  },
                }
              : {}),
        }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(errJson?.error?.message || `Error HTTP ${res.status}`);
      }
      const blob = await res.blob();
      if (previewState.blobUrl) URL.revokeObjectURL(previewState.blobUrl);
      const blobUrl = URL.createObjectURL(blob);
      setPreviewState({
        open: true,
        title: `Vista Previa — ${params.title}`,
        subtitle: 'Generado con datos de muestra (no crea registros en Historial de Emitidos).',
        blobUrl,
        filename: `vista_previa_${params.documentKind.toLowerCase()}.pdf`,
      });
    } catch (err) {
      toast.error('No se pudo generar la vista previa PDF', err instanceof Error ? err.message : '');
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleSaveFormatsMatrix() {
    if (!formatsDraft || !studio) return;
    setSavingFormats(true);
    try {
      const updated = await apiFetch<TemplateStudioResponse>('/api/templates/formats-matrix', {
        method: 'PUT',
        token,
        body: {
          boletinByLevel: formatsDraft.boletinByLevel.map((b) => ({
            educationLevel: b.educationLevel,
            layoutCode: b.layoutCode,
            customTemplateItemId: b.customTemplateItemId,
            showStudentRanking:
              b.educationLevel === 'PREESCOLAR'
                ? formatsDraft.quickOptions.showRankingPreescolar
                : formatsDraft.quickOptions.showRankingGeneral,
          })),
          boletinAnual: {
            layoutCode: formatsDraft.boletinAnual.layoutCode,
            customTemplateItemId: formatsDraft.boletinAnual.customTemplateItemId,
          },
          certificadoUnificado: {
            layoutCode: formatsDraft.certificadoUnificado.layoutCode,
            customTemplateItemId: formatsDraft.certificadoUnificado.customTemplateItemId,
            showCityOnCertificates: formatsDraft.certificadoUnificado.showCityOnCertificates,
            cityExpedition: formatsDraft.certificadoUnificado.cityExpedition || null,
          },
          fichaMatricula: {
            layoutCode: formatsDraft.fichaMatricula.layoutCode,
            customTemplateItemId: formatsDraft.fichaMatricula.customTemplateItemId,
          },
          ...(studio.templatePolicy.editableFamilies.includes('PLANILLAS')
            ? {
                planillas: {
                  planillaNotasLayoutCode: formatsDraft.planillas.planillaNotasLayoutCode,
                  planillaAsistenciaLayoutCode: formatsDraft.planillas.planillaAsistenciaLayoutCode,
                  listaEstudiantesLayoutCode: formatsDraft.planillas.listaEstudiantesLayoutCode,
                },
              }
            : {}),
          quickOptions: {
            reportAccentBgHex: formatsDraft.quickOptions.reportAccentBgHex || null,
            showSecondaryLogo: formatsDraft.quickOptions.showSecondaryLogo,
            allowInscriptionCertificate: formatsDraft.quickOptions.allowInscriptionCertificate,
            showRankingPreescolar: formatsDraft.quickOptions.showRankingPreescolar,
            showRankingGeneral: formatsDraft.quickOptions.showRankingGeneral,
          },
        },
      });
      setStudio(updated);
      setBaseDraft(updated.baseConfig);
      setFormatsDraft(structuredClone(updated.formatsMatrix));
      toast.success(
        'Formatos de informes guardados',
        'Los nuevos formatos y opciones visuales se aplicarán inmediatamente en todos los PDF.',
      );
    } catch (err) {
      toast.error('No se pudieron guardar los formatos', err instanceof Error ? err.message : '');
    } finally {
      setSavingFormats(false);
    }
  }

  async function handleSaveBaseConfig() {
    if (!baseDraft) return;
    setSavingBase(true);
    try {
      const updated = await apiFetch<TemplateStudioResponse>('/api/templates/base-config', {
        method: 'PUT',
        token,
        body: {
          defaultHeaderPreset: baseDraft.defaultHeaderPreset,
          defaultFooterPreset: baseDraft.defaultFooterPreset,
          secondaryLogoFileId: baseDraft.secondaryLogoFileId,
          headerBannerFileId: baseDraft.headerBannerFileId,
          headerConfigJson: {
            ...baseDraft.headerConfig,
            headerNote: baseDraft.headerConfig.headerNote?.trim() || null,
          },
          footerConfigJson: {
            ...baseDraft.footerConfig,
            footerNote: baseDraft.footerConfig.footerNote?.trim() || null,
          },
          overridesJson: { pageFormat: baseDraft.overrides.pageFormat },
        },
      });
      setStudio(updated);
      setBaseDraft(updated.baseConfig);
      setFormatsDraft(structuredClone(updated.formatsMatrix));
      toast.success(
        'Identidad documental compartida guardada',
        'Todos los informes que heredan encabezado y pie ya aplican estos cambios.',
      );
    } catch (err) {
      toast.error('Error guardando identidad base', err instanceof Error ? err.message : '');
    } finally {
      setSavingBase(false);
    }
  }

  async function handleUploadBaseAsset(
    e: ChangeEvent<HTMLInputElement>,
    kind: 'SECONDARY_LOGO' | 'HEADER_BANNER',
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAsset(kind);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await apiFetch<{ fileId: string; publicUrl: string }>(
        `/api/templates/base-config/assets?kind=${kind}`,
        { method: 'POST', token, body: form, isFormData: true },
      );
      setBaseDraft((prev) =>
        prev
          ? kind === 'SECONDARY_LOGO'
            ? {
                ...prev,
                secondaryLogoFileId: uploaded.fileId,
                secondaryLogoUrl: uploaded.publicUrl,
                headerConfig: { ...prev.headerConfig, showSecondaryLogo: true },
              }
            : {
                ...prev,
                headerBannerFileId: uploaded.fileId,
                headerBannerUrl: uploaded.publicUrl,
              }
          : prev,
      );
      toast.success(
        kind === 'SECONDARY_LOGO' ? 'Segundo escudo cargado' : 'Imagen de membrete cargada',
        'Pulsa "Guardar Identidad Compartida" para confirmar cualquier ajuste adicional.',
      );
      await loadStudio();
    } catch (err) {
      toast.error('Error subiendo imagen', err instanceof Error ? err.message : '');
    } finally {
      setUploadingAsset(null);
      e.target.value = '';
    }
  }

  function openEditDocument(item: StudioDocumentConfigItem) {
    setIsNewVariant(false);
    setEditingDoc(JSON.parse(JSON.stringify(item)) as StudioDocumentConfigItem);
    setDocView('EDIT');
  }

  function openCreateLevelVariant() {
    if (!studio) return;
    const baseBoletin =
      studio.documentConfigs.find(
        (d) => d.documentKind === 'BOLETIN_PERIODO' && d.educationLevel === 'ALL',
      ) ?? studio.documentConfigs[0];
    if (!baseBoletin) return;
    const clone = JSON.parse(JSON.stringify(baseBoletin)) as StudioDocumentConfigItem;
    clone.id = '';
    clone.educationLevel = 'PREESCOLAR';
    clone.educationLevelLabel = 'Preescolar';
    clone.layoutCode = 'boletin_preescolar_cualitativo';
    clone.displayName = 'Boletín Preescolar por Dimensiones';
    setIsNewVariant(true);
    setEditingDoc(clone);
    setDocView('EDIT');
  }

  async function handleSaveDocumentConfig() {
    if (!editingDoc) return;
    setSavingDoc(true);
    try {
      const updated = await apiFetch<TemplateStudioResponse>('/api/templates/documents', {
        method: 'PUT',
        token,
        body: {
          documentKind: editingDoc.documentKind,
          educationLevel: editingDoc.educationLevel,
          displayName: editingDoc.displayName?.trim() || null,
          layoutCode: editingDoc.layoutCode,
          customTemplateItemId: editingDoc.customTemplateItemId,
          themeStyleCode: editingDoc.themeStyleCode,
          headerMode: editingDoc.headerMode,
          headerPresetCode:
            editingDoc.headerMode === 'CUSTOM_PRESET'
              ? editingDoc.headerPresetCode ?? baseDraft?.defaultHeaderPreset ?? 'CLASSIC_CENTERED'
              : null,
          footerMode: editingDoc.footerMode,
          footerPresetCode:
            editingDoc.footerMode === 'CUSTOM_PRESET'
              ? editingDoc.footerPresetCode ?? baseDraft?.defaultFooterPreset ?? 'OFFICIAL_QR'
              : null,
          pageFormat: editingDoc.pageFormat,
          orientation: editingDoc.orientation,
          signaturesJson: editingDoc.signatures,
          contentOptionsJson: {
            ...editingDoc.contentOptions,
            cityExpedition: editingDoc.contentOptions.cityExpedition?.trim() || null,
            certificatePurposeDefault:
              editingDoc.contentOptions.certificatePurposeDefault?.trim() || null,
            certificateBodyTemplate:
              editingDoc.contentOptions.certificateBodyTemplate?.trim() || null,
            commitmentClauseText: editingDoc.contentOptions.commitmentClauseText?.trim() || null,
          },
          isActive: editingDoc.isActive,
        },
      });
      setStudio(updated);
      setFormatsDraft(structuredClone(updated.formatsMatrix));
      setDocView('LIST');
      setEditingDoc(null);
      toast.success(
        'Plantilla del informe guardada',
        `${editingDoc.documentLabel} (${editingDoc.educationLevel}) actualizado.`,
      );
    } catch (err) {
      toast.error(
        'No se pudo guardar la configuración del informe',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSavingDoc(false);
    }
  }

  async function handleDeleteVariant(item: StudioDocumentConfigItem) {
    if (item.educationLevel === 'ALL') return;
    if (
      !window.confirm(
        `¿Eliminar la variante "${item.documentLabel} — ${item.educationLevelLabel}"? Los estudiantes de este nivel pasarán a usar el diseño general.`,
      )
    ) {
      return;
    }
    try {
      const updated = await apiFetch<TemplateStudioResponse>(
        `/api/templates/documents/${item.id}`,
        { method: 'DELETE', token },
      );
      setStudio(updated);
      setFormatsDraft(structuredClone(updated.formatsMatrix));
      toast.success('Variante eliminada', `${item.documentLabel} (${item.educationLevelLabel})`);
    } catch (err) {
      toast.error('No se pudo eliminar la variante', err instanceof Error ? err.message : '');
    }
  }

  async function handleApplyPackage(pkgId: string) {
    setApplyingPkgId(pkgId);
    try {
      const updated = await apiFetch<TemplateStudioResponse>('/api/templates/apply-package', {
        method: 'POST',
        token,
        body: {
          masterPackageId: pkgId,
          resetDocumentOverrides: resetDocsOnPkg,
        },
      });
      setStudio(updated);
      setBaseDraft(updated.baseConfig);
      setFormatsDraft(structuredClone(updated.formatsMatrix));
      toast.success(
        'Paquete aplicado como estilo base',
        resetDocsOnPkg
          ? 'Se actualizó el estilo base y se restablecieron los diseños generales.'
          : 'Se actualizó el estilo base conservando tus personalizaciones por informe.',
      );
    } catch (err) {
      toast.error('No se pudo aplicar el paquete', err instanceof Error ? err.message : '');
    } finally {
      setApplyingPkgId(null);
    }
  }

  // Helpers para manipular la lista de firmas del informe en edición
  function addSignatureSlot() {
    if (!editingDoc) return;
    const nextItem: DocumentSignatureBlockItem = {
      source: 'ACADEMIC_COORDINATOR',
      customRoleLabel: 'Coordinador(a) Académico(a)',
      mode: 'DIGITAL_IMAGE',
      showDocumentNumber: false,
      showSubtitle: true,
    };
    setEditingDoc({
      ...editingDoc,
      signatures: {
        ...editingDoc.signatures,
        items: [...editingDoc.signatures.items, nextItem],
      },
    });
  }

  function updateSignatureSlot(index: number, patch: Partial<DocumentSignatureBlockItem>) {
    if (!editingDoc) return;
    const items = [...editingDoc.signatures.items];
    items[index] = { ...items[index], ...patch };
    setEditingDoc({
      ...editingDoc,
      signatures: { ...editingDoc.signatures, items },
    });
  }

  function moveSignatureSlot(index: number, delta: -1 | 1) {
    if (!editingDoc) return;
    const target = index + delta;
    const items = [...editingDoc.signatures.items];
    if (target < 0 || target >= items.length) return;
    const [removed] = items.splice(index, 1);
    items.splice(target, 0, removed);
    setEditingDoc({
      ...editingDoc,
      signatures: { ...editingDoc.signatures, items },
    });
  }

  function removeSignatureSlot(index: number) {
    if (!editingDoc) return;
    const items = editingDoc.signatures.items.filter((_, idx) => idx !== index);
    setEditingDoc({
      ...editingDoc,
      signatures: { ...editingDoc.signatures, items },
    });
  }

  const availableLayoutsForEditing = useMemo(() => {
    if (!studio || !editingDoc) return { builtin: [] as DocumentLayoutMeta[], custom: [] as StudioCustomDesign[] };
    const family = mapDocumentKindToFormatFamily(editingDoc.documentKind);
    const allowedList = studio.templatePolicy?.allowedLayoutCodesByFamily?.[family] ?? [];
    const allowedSet =
      allowedList.length > 0
        ? new Set(
            allowedList.map((c) =>
              family === 'CERTIFICADOS' ? normalizeCertificateLayoutCode(c) : c,
            ),
          )
        : null;
    const isAllowedCode = (code: string) => {
      if (!allowedSet) return true;
      const norm = family === 'CERTIFICADOS' ? normalizeCertificateLayoutCode(code) : code;
      return allowedSet.has(norm) || norm === editingDoc.layoutCode;
    };
    return {
      builtin: studio.catalogs.builtinLayouts.filter(
        (l) => l.documentKind === editingDoc.documentKind && isAllowedCode(l.code),
      ),
      custom: studio.catalogs.customDesigns.filter(
        (c) =>
          (c.documentKind === editingDoc.documentKind ||
            (isCertificateDocumentKind(editingDoc.documentKind) &&
              isCertificateDocumentKind(c.documentKind))) &&
          isAllowedCode(c.layoutCode),
      ),
    };
  }, [studio, editingDoc]);

  if (loading && !studio) {
    return (
      <div className="flex justify-center rounded-2xl border border-slate-200 bg-white p-12 shadow-sm">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
      </div>
    );
  }

  if (!studio || !baseDraft || !formatsDraft) return null;

  const isFamilyEditable = (family: FormatFamilyCode) =>
    studio.templatePolicy?.editableFamilies?.includes(family) ?? true;

  const getOptionsForKind = (
    kind: DocumentKindCode,
    currentCode: string,
  ): Array<{ code: string; name: string; customTemplateItemId: string | null }> => {
    const family = mapDocumentKindToFormatFamily(kind);
    const allowedList = studio.templatePolicy?.allowedLayoutCodesByFamily?.[family] ?? [];
    const allowedSet =
      allowedList.length > 0
        ? new Set(
            allowedList.map((c) =>
              family === 'CERTIFICADOS' ? normalizeCertificateLayoutCode(c) : c,
            ),
          )
        : null;

    if (family === 'CERTIFICADOS') {
      const normalizedCurrent = normalizeCertificateLayoutCode(currentCode);
      const list = (studio.catalogs.unifiedCertificateLayouts ?? []).filter(
        (item) =>
          !allowedSet ||
          allowedSet.has(normalizeCertificateLayoutCode(item.code)) ||
          normalizeCertificateLayoutCode(item.code) === normalizedCurrent,
      );
      return list.map((item) => ({
        code: item.code,
        name: item.name,
        customTemplateItemId: item.customTemplateItemId,
      }));
    }

    const builtins = studio.catalogs.builtinLayouts
      .filter(
        (l) => l.documentKind === kind && (!allowedSet || allowedSet.has(l.code) || l.code === currentCode),
      )
      .map((l) => ({ code: l.code, name: l.name, customTemplateItemId: null as string | null }));

    const customs = studio.catalogs.customDesigns
      .filter(
        (c) =>
          c.documentKind === kind &&
          (!allowedSet || allowedSet.has(c.layoutCode) || c.layoutCode === currentCode),
      )
      .map((c) => ({
        code: c.layoutCode,
        name: `${c.name}${c.isExclusive ? ' (Exclusiva)' : ' (A medida)'}`,
        customTemplateItemId: c.id,
      }));

    return [...builtins, ...customs];
  };

  const canEditBoletin = isFamilyEditable('BOLETIN_PERIODO');
  const canEditAnual = isFamilyEditable('BOLETIN_ANUAL');
  const canEditCertificados = isFamilyEditable('CERTIFICADOS');
  const canEditFicha = isFamilyEditable('FICHA_MATRICULA');
  const canEditPlanillas = isFamilyEditable('PLANILLAS');
  const hasPreescolarLevel = formatsDraft.boletinByLevel.some(
    (b) => b.educationLevel === 'PREESCOLAR',
  );

  const isEditingCertificate =
    editingDoc?.documentKind === 'CERTIFICADO_ESTUDIO' ||
    editingDoc?.documentKind === 'CERTIFICADO_NOTAS' ||
    editingDoc?.documentKind === 'CERTIFICADO_MATRICULA';

  const isEditingGradeReport =
    editingDoc?.documentKind === 'BOLETIN_PERIODO' || editingDoc?.documentKind === 'BOLETIN_ANUAL';

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <LayoutTemplate className="h-5 w-5 text-blue-700" />
              Centro de Diseño Documental Modular (4 Capas)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Comparte un <strong>encabezado y pie de página</strong> institucionales entre todos
              tus documentos, y configura de forma <strong>independiente</strong> el diseño, nivel
              educativo y bloque de firmas de cada informe.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onNavigateToSignatures && (
              <button
                type="button"
                onClick={onNavigateToSignatures}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
              >
                <PenTool className="h-3.5 w-3.5" />
                Banco de Firmas
              </button>
            )}
            {onNavigateToInstitution && (
              <button
                type="button"
                onClick={onNavigateToInstitution}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Escudo Institucional
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadStudio()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Recargar
            </button>
          </div>
        </div>

        <div className="mt-4">
          <FormTabs
            tabs={[
              {
                id: 'FORMATS',
                label: 'Formatos',
                icon: Sparkles,
              },
              {
                id: 'DOCUMENTS',
                label: 'Diseño Avanzado por Informe',
                icon: FileText,
                badgeCount: studio.documentConfigs.length,
              },
              {
                id: 'BASE',
                label: 'Encabezado y Pie Compartidos',
                icon: LayoutTemplate,
              },
              {
                id: 'PACKAGES',
                label: 'Paquetes (Presets Rápidos)',
                icon: Palette,
                badgeCount: studio.packages.filter((p) => p.isAllowed).length,
              },
            ]}
            activeTab={studioTab}
            onChange={(id) => {
              setStudioTab(id as 'FORMATS' | 'DOCUMENTS' | 'BASE' | 'PACKAGES');
              setDocView('LIST');
            }}
          />
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 0: ASIGNACIÓN RÁPIDA DE FORMATOS (BOLETINES, CERTIFICADO ÚNICO) */}
      {/* =================================================================== */}
      {studioTab === 'FORMATS' && (
        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Asignación Rápida de Formatos de Informes
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Elige la plantilla para cada formato habilitado en tu institución y valida al
                instante con el botón de <strong>Vista Previa PDF</strong>. Los certificados
                institucionales heredan todos del mismo modelo base.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFormatsDraft(structuredClone(studio.formatsMatrix))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Descartar
              </button>
              <button
                type="button"
                disabled={savingFormats}
                onClick={() => void handleSaveFormatsMatrix()}
                className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Save className="h-3.5 w-3.5" />
                {savingFormats ? 'Guardando...' : 'Guardar Formatos'}
              </button>
            </div>
          </div>

          {/* Bloque 1: Boletines por Nivel Educativo */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Boletines por Nivel Educativo
              </h4>
              {!canEditBoletin && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600">
                  <Lock className="h-3 w-3" />
                  Asignado por plataforma
                </span>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {formatsDraft.boletinByLevel.map((entry, idx) => {
                const options = getOptionsForKind('BOLETIN_PERIODO', entry.layoutCode);
                const levelLabel =
                  entry.educationLevel === 'PREESCOLAR'
                    ? 'Boletín Preescolar / Transición'
                    : `Boletín de ${entry.educationLevelLabel}`;

                return (
                  <FormField key={entry.educationLevel} label={levelLabel} required>
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <SearchableSelect
                          disabled={!canEditBoletin}
                          value={entry.layoutCode}
                          onChange={(e) => {
                            const nextCode = e.target.value;
                            const matched = options.find((o) => o.code === nextCode);
                            setFormatsDraft((prev) => {
                              if (!prev) return prev;
                              const nextLevels = [...prev.boletinByLevel];
                              nextLevels[idx] = {
                                ...nextLevels[idx],
                                layoutCode: nextCode,
                                customTemplateItemId: matched?.customTemplateItemId ?? null,
                              };
                              return { ...prev, boletinByLevel: nextLevels };
                            });
                          }}
                          className={fieldInputClass(false)}
                        >
                          {options.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.name}
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>
                      <button
                        type="button"
                        disabled={previewLoading}
                        onClick={() =>
                          void runPreview({
                            documentKind: 'BOLETIN_PERIODO',
                            educationLevel: entry.educationLevel,
                            title: levelLabel,
                            quickOverride: {
                              layoutCode: entry.layoutCode,
                              customTemplateItemId: entry.customTemplateItemId,
                              showStudentRanking:
                                entry.educationLevel === 'PREESCOLAR'
                                  ? formatsDraft.quickOptions.showRankingPreescolar
                                  : formatsDraft.quickOptions.showRankingGeneral,
                              reportAccentBgHex: formatsDraft.quickOptions.reportAccentBgHex,
                              showSecondaryLogo: formatsDraft.quickOptions.showSecondaryLogo,
                            },
                          })
                        }
                        title={`Vista previa PDF — ${levelLabel}`}
                        aria-label={`Vista previa PDF — ${levelLabel}`}
                        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Eye className="h-4 w-4 text-blue-600" />
                      </button>
                    </div>
                  </FormField>
                );
              })}
            </div>
          </div>

          {/* Bloque 2: Informe Final, Certificados (Modelo Único) y Ficha de Matrícula */}
          <div className="space-y-3 border-t border-slate-100 pt-5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Informe Final, Certificados y Matrícula
            </h4>

            <div className="grid gap-4 md:grid-cols-2">
              {/* Informe Final Anual */}
              {(() => {
                const anualOptions = getOptionsForKind(
                  'BOLETIN_ANUAL',
                  formatsDraft.boletinAnual.layoutCode,
                );
                return (
                  <FormField
                    label="Informe Final Anual"
                    required
                    hint={!canEditAnual ? 'Formato fijado por el administrador de plataforma.' : undefined}
                  >
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <SearchableSelect
                          disabled={!canEditAnual}
                          value={formatsDraft.boletinAnual.layoutCode}
                          onChange={(e) => {
                            const nextCode = e.target.value;
                            const matched = anualOptions.find((o) => o.code === nextCode);
                            setFormatsDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    boletinAnual: {
                                      layoutCode: nextCode,
                                      customTemplateItemId: matched?.customTemplateItemId ?? null,
                                    },
                                  }
                                : prev,
                            );
                          }}
                          className={fieldInputClass(false)}
                        >
                          {anualOptions.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.name}
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>
                      <button
                        type="button"
                        disabled={previewLoading}
                        onClick={() =>
                          void runPreview({
                            documentKind: 'BOLETIN_ANUAL',
                            educationLevel: 'ALL',
                            title: 'Informe Final Anual',
                            quickOverride: {
                              layoutCode: formatsDraft.boletinAnual.layoutCode,
                              customTemplateItemId: formatsDraft.boletinAnual.customTemplateItemId,
                              reportAccentBgHex: formatsDraft.quickOptions.reportAccentBgHex,
                              showSecondaryLogo: formatsDraft.quickOptions.showSecondaryLogo,
                            },
                          })
                        }
                        title="Vista previa PDF — Informe Final Anual"
                        aria-label="Vista previa PDF — Informe Final Anual"
                        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Eye className="h-4 w-4 text-blue-600" />
                      </button>
                    </div>
                  </FormField>
                );
              })()}

              {/* Certificados y Constancias (Modelo Unificado) */}
              {(() => {
                const certOptions = getOptionsForKind(
                  'CERTIFICADO_ESTUDIO',
                  formatsDraft.certificadoUnificado.layoutCode,
                );
                return (
                  <FormField
                    label="Certificado / Constancia (Modelo Único)"
                    required
                    hint={
                      !canEditCertificados
                        ? 'Formato fijado por el administrador de plataforma.'
                        : 'Aplica de forma unificada a todos los certificados institucionales (estudio, notas, matrícula y constancias).'
                    }
                  >
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <SearchableSelect
                          disabled={!canEditCertificados}
                          value={formatsDraft.certificadoUnificado.layoutCode}
                          onChange={(e) => {
                            const nextCode = e.target.value;
                            const matched = certOptions.find((o) => o.code === nextCode);
                            setFormatsDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    certificadoUnificado: {
                                      ...prev.certificadoUnificado,
                                      layoutCode: nextCode,
                                      customTemplateItemId: matched?.customTemplateItemId ?? null,
                                    },
                                  }
                                : prev,
                            );
                          }}
                          className={fieldInputClass(false)}
                        >
                          {certOptions.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.name}
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>
                      <button
                        type="button"
                        disabled={previewLoading}
                        onClick={() =>
                          void runPreview({
                            documentKind: 'CERTIFICADO_ESTUDIO',
                            educationLevel: 'ALL',
                            title: 'Certificado Institucional (Modelo Único)',
                            quickOverride: {
                              layoutCode: formatsDraft.certificadoUnificado.layoutCode,
                              customTemplateItemId:
                                formatsDraft.certificadoUnificado.customTemplateItemId,
                              showCityOnCertificates:
                                formatsDraft.certificadoUnificado.showCityOnCertificates,
                              cityExpedition: formatsDraft.certificadoUnificado.cityExpedition,
                              reportAccentBgHex: formatsDraft.quickOptions.reportAccentBgHex,
                              showSecondaryLogo: formatsDraft.quickOptions.showSecondaryLogo,
                            },
                          })
                        }
                        title="Vista previa PDF — Certificado Institucional"
                        aria-label="Vista previa PDF — Certificado Institucional"
                        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Eye className="h-4 w-4 text-blue-600" />
                      </button>
                    </div>
                  </FormField>
                );
              })()}

              {/* Ficha de Matrícula */}
              {(() => {
                const fichaOptions = getOptionsForKind(
                  'FICHA_MATRICULA',
                  formatsDraft.fichaMatricula.layoutCode,
                );
                return (
                  <FormField
                    label="Ficha de Matrícula"
                    required
                    hint={!canEditFicha ? 'Formato fijado por el administrador de plataforma.' : undefined}
                  >
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <SearchableSelect
                          disabled={!canEditFicha}
                          value={formatsDraft.fichaMatricula.layoutCode}
                          onChange={(e) => {
                            const nextCode = e.target.value;
                            const matched = fichaOptions.find((o) => o.code === nextCode);
                            setFormatsDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    fichaMatricula: {
                                      layoutCode: nextCode,
                                      customTemplateItemId: matched?.customTemplateItemId ?? null,
                                    },
                                  }
                                : prev,
                            );
                          }}
                          className={fieldInputClass(false)}
                        >
                          {fichaOptions.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.name}
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>
                      <button
                        type="button"
                        disabled={previewLoading}
                        onClick={() =>
                          void runPreview({
                            documentKind: 'FICHA_MATRICULA',
                            educationLevel: 'ALL',
                            title: 'Ficha de Matrícula',
                            quickOverride: {
                              layoutCode: formatsDraft.fichaMatricula.layoutCode,
                              customTemplateItemId: formatsDraft.fichaMatricula.customTemplateItemId,
                              reportAccentBgHex: formatsDraft.quickOptions.reportAccentBgHex,
                              showSecondaryLogo: formatsDraft.quickOptions.showSecondaryLogo,
                            },
                          })
                        }
                        title="Vista previa PDF — Ficha de Matrícula"
                        aria-label="Vista previa PDF — Ficha de Matrícula"
                        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Eye className="h-4 w-4 text-blue-600" />
                      </button>
                    </div>
                  </FormField>
                );
              })()}
            </div>
          </div>

          {/* Bloque 3: Opciones Visuales y Generales (SIN firmas) */}
          <div className="space-y-4 border-t border-slate-100 pt-5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Opciones de Presentación de los Informes
            </h4>

            <div className="grid gap-4 md:grid-cols-2">
              {/* Color de los Informes */}
              <FormField
                label="Color de los Informes (Encabezados de Tabla y Acentos)"
                hint="Opcional: elige un tono suave (ej. #F9EBEA) o déjalo vacío para heredar el color principal de la institución."
              >
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={formatsDraft.quickOptions.reportAccentBgHex || '#F9EBEA'}
                      onChange={(e) =>
                        setFormatsDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                quickOptions: {
                                  ...prev.quickOptions,
                                  reportAccentBgHex: e.target.value.toUpperCase(),
                                },
                              }
                            : prev,
                        )
                      }
                      className="h-10 w-12 cursor-pointer rounded-xl border border-slate-200 bg-white p-1"
                    />
                    <input
                      type="text"
                      value={formatsDraft.quickOptions.reportAccentBgHex ?? ''}
                      onChange={(e) =>
                        setFormatsDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                quickOptions: {
                                  ...prev.quickOptions,
                                  reportAccentBgHex: e.target.value.trim() || null,
                                },
                              }
                            : prev,
                        )
                      }
                      placeholder="Heredar color institucional"
                      className={`${fieldInputClass(false)} font-mono uppercase`}
                    />
                    {formatsDraft.quickOptions.reportAccentBgHex && (
                      <button
                        type="button"
                        onClick={() =>
                          setFormatsDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  quickOptions: { ...prev.quickOptions, reportAccentBgHex: null },
                                }
                              : prev,
                          )
                        }
                        title="Restablecer al color institucional"
                        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {REPORT_ACCENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() =>
                          setFormatsDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  quickOptions: { ...prev.quickOptions, reportAccentBgHex: sw.hex },
                                }
                              : prev,
                          )
                        }
                        title={`${sw.label} (${sw.hex})`}
                        className={`h-5 w-7 rounded-md border transition ${
                          formatsDraft.quickOptions.reportAccentBgHex?.toUpperCase() === sw.hex
                            ? 'border-slate-900 ring-2 ring-blue-500/40'
                            : 'border-slate-300 hover:scale-105'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>
              </FormField>

              {/* Mostrar municipio en certificados */}
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="¿Mostrar municipio en certificados?">
                  <SearchableSelect
                    value={formatsDraft.certificadoUnificado.showCityOnCertificates ? 'SI' : 'NO'}
                    onChange={(e) =>
                      setFormatsDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              certificadoUnificado: {
                                ...prev.certificadoUnificado,
                                showCityOnCertificates: e.target.value === 'SI',
                              },
                            }
                          : prev,
                      )
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="SI">SÍ</option>
                    <option value="NO">NO</option>
                  </SearchableSelect>
                </FormField>

                {formatsDraft.certificadoUnificado.showCityOnCertificates && (
                  <FormField label="Municipio de expedición">
                    <input
                      type="text"
                      value={formatsDraft.certificadoUnificado.cityExpedition ?? ''}
                      onChange={(e) =>
                        setFormatsDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                certificadoUnificado: {
                                  ...prev.certificadoUnificado,
                                  cityExpedition: e.target.value,
                                },
                              }
                            : prev,
                        )
                      }
                      placeholder="Ej. Mocoa, Putumayo"
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                )}
              </div>

              {/* Expedir Certificado de Inscripción */}
              <FormField
                label="¿Expedir Certificado / Constancia de Inscripción?"
                hint="Controla si el colegio habilita la emisión de constancias para estudiantes en estado Inscrito."
              >
                <SearchableSelect
                  value={formatsDraft.quickOptions.allowInscriptionCertificate ? 'SI' : 'NO'}
                  onChange={(e) =>
                    setFormatsDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            quickOptions: {
                              ...prev.quickOptions,
                              allowInscriptionCertificate: e.target.value === 'SI',
                            },
                          }
                        : prev,
                    )
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="SI">SÍ</option>
                  <option value="NO">NO</option>
                </SearchableSelect>
              </FormField>

              {/* Mostrar Segundo Escudo / Escudo Nacional */}
              <FormField
                label="¿Mostrar Segundo Escudo / Escudo Nacional en Informes?"
                hint={
                  studio.brandingReadiness?.hasSecondaryLogo
                    ? 'Imagen de segundo escudo cargada correctamente.'
                    : 'Sube el Escudo Nacional o segundo escudo en la pestaña "Encabezado y Pie Compartidos".'
                }
              >
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <SearchableSelect
                      value={formatsDraft.quickOptions.showSecondaryLogo ? 'SI' : 'NO'}
                      onChange={(e) =>
                        setFormatsDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                quickOptions: {
                                  ...prev.quickOptions,
                                  showSecondaryLogo: e.target.value === 'SI',
                                },
                              }
                            : prev,
                        )
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="NO">NO</option>
                      <option value="SI">SÍ</option>
                    </SearchableSelect>
                  </div>
                  {!studio.brandingReadiness?.hasSecondaryLogo && (
                    <button
                      type="button"
                      onClick={() => setStudioTab('BASE')}
                      className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Subir
                    </button>
                  )}
                </div>
              </FormField>

              {/* Mostrar Puestos en Boletín Preescolar */}
              {hasPreescolarLevel && (
                <FormField
                  label="¿Mostrar puestos en Boletín Preescolar / Transición?"
                  hint="Recomendado NO según enfoque cualitativo Decreto 2247."
                >
                  <SearchableSelect
                    value={formatsDraft.quickOptions.showRankingPreescolar ? 'SI' : 'NO'}
                    onChange={(e) =>
                      setFormatsDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              quickOptions: {
                                ...prev.quickOptions,
                                showRankingPreescolar: e.target.value === 'SI',
                              },
                            }
                          : prev,
                      )
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="NO">NO</option>
                    <option value="SI">SÍ</option>
                  </SearchableSelect>
                </FormField>
              )}

              {/* Mostrar Puestos en Boletines Primaria / Secundaria / Media */}
              <FormField label="¿Mostrar puestos en Boletines Primaria / Bachillerato?">
                <SearchableSelect
                  value={formatsDraft.quickOptions.showRankingGeneral ? 'SI' : 'NO'}
                  onChange={(e) =>
                    setFormatsDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            quickOptions: {
                              ...prev.quickOptions,
                              showRankingGeneral: e.target.value === 'SI',
                            },
                          }
                        : prev,
                    )
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="SI">SÍ</option>
                  <option value="NO">NO</option>
                </SearchableSelect>
              </FormField>
            </div>
          </div>

          {/* Bloque 4: Planillas y Listas Docentes (fijas por defecto salvo habilitación SuperAdmin) */}
          <div className="space-y-3 border-t border-slate-100 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Planillas y Listas Docentes
              </h4>
              {!canEditPlanillas && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600">
                  <Lock className="h-3 w-3" />
                  Modelo estándar asignado por plataforma
                </span>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {(
                [
                  {
                    kind: 'PLANILLA_NOTAS' as const,
                    label: 'Planilla de Notas',
                    value: formatsDraft.planillas.planillaNotasLayoutCode,
                    field: 'planillaNotasLayoutCode' as const,
                  },
                  {
                    kind: 'PLANILLA_ASISTENCIA' as const,
                    label: 'Planilla de Asistencia',
                    value: formatsDraft.planillas.planillaAsistenciaLayoutCode,
                    field: 'planillaAsistenciaLayoutCode' as const,
                  },
                  {
                    kind: 'LISTA_ESTUDIANTES' as const,
                    label: 'Lista de Estudiantes',
                    value: formatsDraft.planillas.listaEstudiantesLayoutCode,
                    field: 'listaEstudiantesLayoutCode' as const,
                  },
                ] as const
              ).map((item) => {
                const opts = getOptionsForKind(item.kind, item.value);
                return (
                  <FormField key={item.kind} label={item.label}>
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <SearchableSelect
                          disabled={!canEditPlanillas}
                          value={item.value}
                          onChange={(e) => {
                            const nextCode = e.target.value;
                            setFormatsDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    planillas: {
                                      ...prev.planillas,
                                      [item.field]: nextCode,
                                    },
                                  }
                                : prev,
                            );
                          }}
                          className={fieldInputClass(false)}
                        >
                          {opts.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.name}
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>
                      <button
                        type="button"
                        disabled={previewLoading}
                        onClick={() =>
                          void runPreview({
                            documentKind: item.kind,
                            educationLevel: 'ALL',
                            title: item.label,
                            quickOverride: {
                              layoutCode: item.value,
                              reportAccentBgHex: formatsDraft.quickOptions.reportAccentBgHex,
                              showSecondaryLogo: formatsDraft.quickOptions.showSecondaryLogo,
                            },
                          })
                        }
                        title={`Vista previa PDF — ${item.label}`}
                        aria-label={`Vista previa PDF — ${item.label}`}
                        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Eye className="h-4 w-4 text-blue-600" />
                      </button>
                    </div>
                  </FormField>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <p className="text-[11px] text-slate-500">
              ¿Necesitas editar párrafos de certificados, cláusulas de compromiso o reglas detalladas?
              Usa la pestaña{' '}
              <button
                type="button"
                onClick={() => setStudioTab('DOCUMENTS')}
                className="font-semibold text-blue-700 hover:underline"
              >
                Diseño Avanzado por Informe
              </button>
              .
            </p>
            <button
              type="button"
              disabled={savingFormats}
              onClick={() => void handleSaveFormatsMatrix()}
              className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Save className="h-4 w-4" />
              {savingFormats ? 'Guardando...' : 'Guardar Formatos'}
            </button>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 1: DISEÑO Y FIRMAS INDEPENDIENTES POR INFORME Y NIVEL EDUCATIVO */}
      {/* =================================================================== */}
      {studioTab === 'DOCUMENTS' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {docView === 'LIST' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600">
                  Cada informe tiene su configuración base (<strong>Todos los niveles</strong>). Si
                  necesitas un boletín diferente para <strong>Preescolar</strong>,{' '}
                  <strong>Primaria</strong> o <strong>Bachillerato</strong>, agrega una variante por
                  nivel educativo.
                </p>
                <button
                  type="button"
                  onClick={openCreateLevelVariant}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nueva Variante por Nivel Educativo
                </button>
              </div>

              <DataTable
                title="Configuración Independiente por Informe"
                exportFilename="configuracion_plantillas_informes"
                schoolName={schoolName}
                data={studio.documentConfigs}
                getRowKey={(d) => d.id}
                emptyMessage="No hay configuraciones de informes."
                columns={[
                  {
                    key: 'doc',
                    header: 'Informe / Nivel Educativo',
                    render: (d) => (
                      <div>
                        <p className="font-bold text-slate-900">
                          {d.displayName || d.documentLabel}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                            {d.documentKind}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              d.educationLevel === 'ALL'
                                ? 'bg-blue-50 text-blue-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
                            {d.educationLevelLabel}
                          </span>
                        </div>
                      </div>
                    ),
                    exportValue: (d) => `${d.documentLabel} (${d.educationLevelLabel})`,
                  },
                  {
                    key: 'layout',
                    header: 'Diseño / Membrete',
                    render: (d) => {
                      const builtin = studio.catalogs.builtinLayouts.find(
                        (l) => l.code === d.layoutCode,
                      );
                      const custom = studio.catalogs.customDesigns.find(
                        (c) => c.id === d.customTemplateItemId || c.layoutCode === d.layoutCode,
                      );
                      return (
                        <div className="text-xs">
                          <p className="font-semibold text-slate-800">
                            {custom ? `${custom.name} (A medida)` : builtin?.name ?? d.layoutCode}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Encabezado:{' '}
                            {d.headerMode === 'INHERIT_DEFAULT'
                              ? 'Heredado'
                              : d.headerMode === 'NONE'
                                ? 'Oculto'
                                : d.headerPresetCode}{' '}
                            · {d.orientation === 'LANDSCAPE' ? 'Horizontal' : 'Vertical'}
                          </p>
                        </div>
                      );
                    },
                    exportValue: (d) => `${d.layoutCode} (${d.orientation})`,
                  },
                  {
                    key: 'signatures',
                    header: 'Firmas Configuradas',
                    render: (d) =>
                      !d.signatures.enabled || d.signatures.items.length === 0 ? (
                        <span className="text-[11px] italic text-slate-400">Sin firmas</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {d.signatures.items.map((sig, i) => (
                            <span
                              key={`${sig.source}-${i}`}
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                sig.mode === 'DIGITAL_IMAGE'
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {i + 1}. {sig.customRoleLabel || sig.source} (
                              {sig.mode === 'DIGITAL_IMAGE' ? 'PNG' : 'Manual'})
                            </span>
                          ))}
                        </div>
                      ),
                    exportValue: (d) =>
                      d.signatures.items.map((s) => s.customRoleLabel || s.source).join(', '),
                  },
                  {
                    key: 'actions',
                    header: 'Acciones',
                    excludeFromExport: true,
                    render: (d) => (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditDocument(d)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white hover:opacity-90"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          Configurar
                        </button>
                        <button
                          type="button"
                          disabled={previewLoading}
                          onClick={() =>
                            void runPreview({
                              documentKind: d.documentKind,
                              educationLevel: d.educationLevel,
                              title: `${d.documentLabel} (${d.educationLevelLabel})`,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Eye className="h-3 w-3" />
                          PDF
                        </button>
                        {d.educationLevel !== 'ALL' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteVariant(d)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                            title="Eliminar variante de nivel"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          ) : editingDoc ? (
            <div className="space-y-6">
              {/* Cabecera del editor */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {isNewVariant
                      ? 'Crear Variante por Nivel Educativo'
                      : `Configurar: ${editingDoc.documentLabel}`}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Nivel aplicable:{' '}
                    <strong>
                      {studio.catalogs.educationLevels.find(
                        (l) => l.code === editingDoc.educationLevel,
                      )?.label ?? editingDoc.educationLevel}
                    </strong>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={previewLoading}
                    onClick={() =>
                      void runPreview({
                        documentKind: editingDoc.documentKind,
                        educationLevel: editingDoc.educationLevel,
                        title: editingDoc.displayName || editingDoc.documentLabel,
                        useBaseDraft: true,
                        useDocDraft: editingDoc,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {previewLoading ? 'Renderizando PDF...' : 'Vista Previa PDF (en vivo)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDocView('LIST');
                      setEditingDoc(null);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    disabled={savingDoc}
                    onClick={() => void handleSaveDocumentConfig()}
                    className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-xs hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingDoc ? 'Guardando...' : 'Guardar Configuración'}
                  </button>
                </div>
              </div>

              {/* Selección de informe y nivel educativo cuando es nueva variante */}
              {isNewVariant && (
                <div className="grid gap-4 rounded-xl border border-purple-200 bg-purple-50/40 p-4 md:grid-cols-3">
                  <FormField label="Tipo de Informe">
                    <SearchableSelect
                      value={editingDoc.documentKind}
                      onValueChange={(v) => {
                        const kind = v as DocumentKindCode;
                        const label =
                          studio.catalogs.documentKinds.find((d) => d.code === kind)?.label ?? kind;
                        const firstLayout =
                          studio.catalogs.builtinLayouts.find((l) => l.documentKind === kind)
                            ?.code ?? editingDoc.layoutCode;
                        setEditingDoc({
                          ...editingDoc,
                          documentKind: kind,
                          documentLabel: label,
                          layoutCode: firstLayout,
                          customTemplateItemId: null,
                        });
                      }}
                      options={studio.catalogs.documentKinds.map((d) => ({
                        value: d.code,
                        label: d.label,
                      }))}
                    />
                  </FormField>

                  <FormField label="Nivel Educativo Específico">
                    <SearchableSelect
                      value={editingDoc.educationLevel}
                      onValueChange={(v) => {
                        const lvl = v as TemplateEducationLevelCode;
                        setEditingDoc({
                          ...editingDoc,
                          educationLevel: lvl,
                          educationLevelLabel:
                            studio.catalogs.educationLevels.find((l) => l.code === lvl)?.label ??
                            lvl,
                        });
                      }}
                      options={studio.catalogs.educationLevels
                        .filter((l) => l.code !== 'ALL')
                        .map((l) => ({ value: l.code, label: l.label }))}
                    />
                  </FormField>

                  <FormField label="Nombre descriptivo (opcional)">
                    <input
                      value={editingDoc.displayName ?? ''}
                      onChange={(e) =>
                        setEditingDoc({ ...editingDoc, displayName: e.target.value })
                      }
                      placeholder="Ej. Boletín Preescolar Dimensiones"
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                </div>
              )}

              {/* SECCIÓN 1: DISEÑO DEL CUERPO */}
              <div className="space-y-3">
                <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  1. Diseño Estructural del Cuerpo del Documento
                </h4>
                <div className="grid gap-3 md:grid-cols-2">
                  {availableLayoutsForEditing.builtin.map((layout) => {
                    const selected =
                      editingDoc.layoutCode === layout.code && !editingDoc.customTemplateItemId;
                    return (
                      <button
                        key={layout.code}
                        type="button"
                        onClick={() =>
                          setEditingDoc({
                            ...editingDoc,
                            layoutCode: layout.code,
                            customTemplateItemId: null,
                            orientation: layout.recommendedOrientation,
                          })
                        }
                        className={`rounded-xl border p-3.5 text-left transition ${
                          selected
                            ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-200'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-slate-900">
                            {layout.name}
                          </span>
                          {selected && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              <CheckCircle2 className="h-3 w-3" /> Activo
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                          {layout.description}
                        </p>
                      </button>
                    );
                  })}

                  {availableLayoutsForEditing.custom.map((custom) => {
                    const selected = editingDoc.customTemplateItemId === custom.id;
                    return (
                      <button
                        key={custom.id}
                        type="button"
                        onClick={() =>
                          setEditingDoc({
                            ...editingDoc,
                            layoutCode: custom.layoutCode,
                            customTemplateItemId: custom.id,
                            orientation:
                              custom.orientation === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
                          })
                        }
                        className={`rounded-xl border p-3.5 text-left transition ${
                          selected
                            ? 'border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-200'
                            : 'border-indigo-200 bg-white hover:border-indigo-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                            <FileCode2 className="h-3.5 w-3.5 text-indigo-600" />
                            {custom.name}
                          </span>
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                            {custom.isExclusive ? 'Exclusivo Colegio' : 'Plantilla A Medida'}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-600">
                          {custom.description || 'Plantilla personalizada administrada desde SuperAdmin.'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SECCIÓN 2: ENCABEZADO, PIE, PAPEL Y ORIENTACIÓN */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  2. Encabezado, Pie de Página, Papel y Orientación
                </h4>
                <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-5">
                  <FormField label="Encabezado">
                    <SearchableSelect
                      value={editingDoc.headerMode}
                      onValueChange={(v) =>
                        setEditingDoc({
                          ...editingDoc,
                          headerMode: v as TemplateHeaderFooterMode,
                          headerPresetCode:
                            v === 'CUSTOM_PRESET'
                              ? editingDoc.headerPresetCode || baseDraft.defaultHeaderPreset
                              : null,
                        })
                      }
                      options={[
                        { value: 'INHERIT_DEFAULT', label: 'Heredar del colegio' },
                        { value: 'CUSTOM_PRESET', label: 'Personalizar estilo' },
                        { value: 'NONE', label: 'Sin encabezado' },
                      ]}
                    />
                  </FormField>

                  {editingDoc.headerMode === 'CUSTOM_PRESET' && (
                    <FormField label="Estilo Encabezado">
                      <SearchableSelect
                        value={editingDoc.headerPresetCode || baseDraft.defaultHeaderPreset}
                        onValueChange={(v) =>
                          setEditingDoc({ ...editingDoc, headerPresetCode: v as HeaderPresetCode })
                        }
                        options={studio.catalogs.headerPresets.map((p) => ({
                          value: p.code,
                          label: p.name,
                        }))}
                      />
                    </FormField>
                  )}

                  <FormField label="Pie de Página">
                    <SearchableSelect
                      value={editingDoc.footerMode}
                      onValueChange={(v) =>
                        setEditingDoc({
                          ...editingDoc,
                          footerMode: v as TemplateHeaderFooterMode,
                          footerPresetCode:
                            v === 'CUSTOM_PRESET'
                              ? editingDoc.footerPresetCode || baseDraft.defaultFooterPreset
                              : null,
                        })
                      }
                      options={[
                        { value: 'INHERIT_DEFAULT', label: 'Heredar del colegio' },
                        { value: 'CUSTOM_PRESET', label: 'Personalizar estilo' },
                        { value: 'NONE', label: 'Sin pie de página' },
                      ]}
                    />
                  </FormField>

                  {editingDoc.footerMode === 'CUSTOM_PRESET' && (
                    <FormField label="Estilo Pie de Página">
                      <SearchableSelect
                        value={editingDoc.footerPresetCode || baseDraft.defaultFooterPreset}
                        onValueChange={(v) =>
                          setEditingDoc({ ...editingDoc, footerPresetCode: v as FooterPresetCode })
                        }
                        options={studio.catalogs.footerPresets.map((p) => ({
                          value: p.code,
                          label: p.name,
                        }))}
                      />
                    </FormField>
                  )}

                  <FormField label="Tamaño de Papel">
                    <SearchableSelect
                      value={editingDoc.pageFormat}
                      onValueChange={(v) => setEditingDoc({ ...editingDoc, pageFormat: v })}
                      options={[
                        { value: 'INHERIT', label: `Heredar (${baseDraft.overrides.pageFormat})` },
                        ...PDF_PAGE_FORMATS.map((f) => ({ value: f, label: f })),
                      ]}
                    />
                  </FormField>

                  <FormField label="Orientación">
                    <SearchableSelect
                      value={editingDoc.orientation}
                      onValueChange={(v) =>
                        setEditingDoc({ ...editingDoc, orientation: v as PdfOrientationCode })
                      }
                      options={PDF_ORIENTATIONS.map((o) => ({
                        value: o,
                        label: o === 'LANDSCAPE' ? 'Horizontal (Landscape)' : 'Vertical (Portrait)',
                      }))}
                    />
                  </FormField>

                  <FormField label="Tema Visual CSS">
                    <SearchableSelect
                      value={editingDoc.themeStyleCode}
                      onValueChange={(v) => setEditingDoc({ ...editingDoc, themeStyleCode: v })}
                      options={[
                        { value: 'INHERIT', label: 'Heredar paquete activo' },
                        ...studio.packages
                          .filter((p) => p.isAllowed)
                          .map((p) => ({ value: p.code, label: p.name })),
                      ]}
                    />
                  </FormField>
                </div>
              </div>

              {/* SECCIÓN 3: BLOQUE DE FIRMAS INDEPENDIENTE */}
              <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-blue-950">
                      <PenTool className="h-3.5 w-3.5 text-blue-700" />
                      3. Firmas Independientes de Este Informe
                    </h4>
                    <p className="text-[11px] text-slate-600">
                      Elige exactamente quién firma este documento, en qué orden y si estampa firma
                      digital PNG o deja línea para firma a mano.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-800">
                      <input
                        type="checkbox"
                        checked={editingDoc.signatures.enabled}
                        onChange={(e) =>
                          setEditingDoc({
                            ...editingDoc,
                            signatures: { ...editingDoc.signatures, enabled: e.target.checked },
                          })
                        }
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                      Mostrar firmas
                    </label>

                    <div className="w-40">
                      <SearchableSelect
                        value={editingDoc.signatures.layout}
                        onValueChange={(v) =>
                          setEditingDoc({
                            ...editingDoc,
                            signatures: {
                              ...editingDoc.signatures,
                              layout: v as SignatureLayoutMode,
                            },
                          })
                        }
                        options={SIGNATURE_LAYOUT_MODES.map((m) => ({
                          value: m,
                          label: m === 'AUTO' ? 'Columnas: Auto' : `${m} columnas`,
                        }))}
                      />
                    </div>

                    <button
                      type="button"
                      onClick={addSignatureSlot}
                      disabled={editingDoc.signatures.items.length >= 8}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Agregar firmante
                    </button>
                  </div>
                </div>

                {editingDoc.signatures.enabled && (
                  <div className="space-y-2.5">
                    {editingDoc.signatures.items.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500">
                        Sin firmantes configurados. Pulsa &quot;Agregar firmante&quot; para añadir
                        Rectoría, Director de Grupo, Coordinadores, Acudiente o Estudiante.
                      </div>
                    ) : (
                      editingDoc.signatures.items.map((sig, idx) => (
                        <div
                          key={`${sig.source}-${idx}`}
                          className="grid items-end gap-2.5 rounded-xl border border-slate-200 bg-white p-3 md:grid-cols-12"
                        >
                          <div className="md:col-span-4">
                            <FormField label={`Firmante #${idx + 1}`}>
                              <SearchableSelect
                                value={sig.source}
                                onValueChange={(v) => {
                                  const src = v as SignatureSourceType;
                                  const meta = studio.catalogs.signatureSources.find(
                                    (s) => s.code === src,
                                  );
                                  updateSignatureSlot(idx, {
                                    source: src,
                                    customRoleLabel: meta?.defaultRoleLabel ?? '',
                                    mode: meta?.defaultMode ?? 'DIGITAL_IMAGE',
                                    signatoryId:
                                      src === 'CUSTOM_SIGNATORY'
                                        ? studio.customSignatories[0]?.id ?? null
                                        : null,
                                  });
                                }}
                                options={studio.catalogs.signatureSources.map((s) => ({
                                  value: s.code,
                                  label: s.label,
                                }))}
                              />
                            </FormField>
                          </div>

                          {sig.source === 'CUSTOM_SIGNATORY' ? (
                            <div className="md:col-span-3">
                              <FormField label="Firmante del Banco">
                                <SearchableSelect
                                  value={sig.signatoryId ?? ''}
                                  onValueChange={(v) => {
                                    const found = studio.customSignatories.find((c) => c.id === v);
                                    updateSignatureSlot(idx, {
                                      signatoryId: v || null,
                                      customRoleLabel: found?.roleTitle ?? sig.customRoleLabel,
                                    });
                                  }}
                                  options={[
                                    { value: '', label: 'Seleccionar firmante...' },
                                    ...studio.customSignatories.map((c) => ({
                                      value: c.id,
                                      label: `${c.fullName} — ${c.roleTitle}`,
                                    })),
                                  ]}
                                />
                              </FormField>
                            </div>
                          ) : (
                            <div className="md:col-span-3">
                              <FormField label="Etiqueta de cargo en PDF">
                                <input
                                  value={sig.customRoleLabel ?? ''}
                                  onChange={(e) =>
                                    updateSignatureSlot(idx, { customRoleLabel: e.target.value })
                                  }
                                  placeholder="Cargo mostrado"
                                  className={fieldInputClass(false)}
                                />
                              </FormField>
                            </div>
                          )}

                          <div className="md:col-span-2">
                            <FormField label="Modo">
                              <SearchableSelect
                                value={sig.mode}
                                onValueChange={(v) =>
                                  updateSignatureSlot(idx, { mode: v as SignatureRenderMode })
                                }
                                options={[
                                  { value: 'DIGITAL_IMAGE', label: 'Imagen PNG' },
                                  { value: 'HANDWRITTEN_LINE', label: 'Línea manual' },
                                ]}
                              />
                            </FormField>
                          </div>

                          <div className="flex items-center justify-between gap-2 pb-1 md:col-span-3">
                            <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={Boolean(sig.showDocumentNumber)}
                                onChange={(e) =>
                                  updateSignatureSlot(idx, { showDocumentNumber: e.target.checked })
                                }
                                className="h-3.5 w-3.5 rounded border-slate-300"
                              />
                              Mostrar Doc.
                            </label>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveSignatureSlot(idx, -1)}
                                className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                title="Mover arriba"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === editingDoc.signatures.items.length - 1}
                                onClick={() => moveSignatureSlot(idx, 1)}
                                className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                title="Mover abajo"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeSignatureSlot(idx)}
                                className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                                title="Quitar firmante"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* SECCIÓN 4: OPCIONES DE CONTENIDO Y REDACCIÓN EDITABLE */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  4. Opciones de Contenido y Textos Personalizados
                </h4>

                {isEditingGradeReport && (
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                    {[
                      { key: 'showIndicators', label: 'Mostrar indicadores de logro' },
                      { key: 'showAbsences', label: 'Mostrar columna de inasistencias' },
                      { key: 'showAreaSummary', label: 'Mostrar promedio por área' },
                      { key: 'showStudentRanking', label: 'Mostrar puesto en el grupo' },
                      { key: 'showScaleLegend', label: 'Mostrar leyenda de escala 5D' },
                      { key: 'showTeacherComments', label: 'Mostrar observaciones de docentes' },
                      {
                        key: 'showHomeroomObservationBox',
                        label: 'Mostrar cuadro de observaciones del Director de Grupo',
                      },
                    ].map((opt) => (
                      <label
                        key={opt.key}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 font-semibold text-slate-700"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(
                            editingDoc.contentOptions[opt.key as keyof DocumentContentOptions],
                          )}
                          onChange={(e) =>
                            setEditingDoc({
                              ...editingDoc,
                              contentOptions: {
                                ...editingDoc.contentOptions,
                                [opt.key]: e.target.checked,
                              },
                            })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                )}

                {editingDoc.documentKind === 'FICHA_MATRICULA' && (
                  <FormField
                    label="Cláusula de Compromiso / Contrato de Matrícula (para variante Ficha + Compromiso)"
                    hint="Variables disponibles: {{colegio}}, {{anio}}, {{estudiante}}, {{documento}}, {{grado}}, {{grupo}}, {{sede}}, {{acudiente}}."
                  >
                    <textarea
                      rows={4}
                      value={editingDoc.contentOptions.commitmentClauseText ?? ''}
                      onChange={(e) =>
                        setEditingDoc({
                          ...editingDoc,
                          contentOptions: {
                            ...editingDoc.contentOptions,
                            commitmentClauseText: e.target.value,
                          },
                        })
                      }
                      placeholder="Deja vacío para usar la cláusula oficial predeterminada (Ley 1581 + PEI + SIEE + Manual de Convivencia)."
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                )}

                {isEditingCertificate && (
                  <div className="space-y-3">
                    <div className="grid gap-3 md:grid-cols-2">
                      <FormField label="Ciudad de expedición">
                        <input
                          value={editingDoc.contentOptions.cityExpedition ?? ''}
                          onChange={(e) =>
                            setEditingDoc({
                              ...editingDoc,
                              contentOptions: {
                                ...editingDoc.contentOptions,
                                cityExpedition: e.target.value,
                              },
                            })
                          }
                          placeholder="Ej. Bogotá D.C."
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Propósito predeterminado">
                        <input
                          value={editingDoc.contentOptions.certificatePurposeDefault ?? ''}
                          onChange={(e) =>
                            setEditingDoc({
                              ...editingDoc,
                              contentOptions: {
                                ...editingDoc.contentOptions,
                                certificatePurposeDefault: e.target.value,
                              },
                            })
                          }
                          placeholder="Ej. trámites administrativos y académicos"
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>

                    <FormField
                      label="Redacción personalizada del cuerpo del certificado (opcional)"
                      hint="Deja vacío para usar la redacción oficial. Haz clic en cualquier variable para insertarla."
                    >
                      <div className="mb-2 flex flex-wrap gap-1">
                        {CERTIFICATE_VARIABLE_CHIPS.map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() =>
                              setEditingDoc({
                                ...editingDoc,
                                contentOptions: {
                                  ...editingDoc.contentOptions,
                                  certificateBodyTemplate: `${editingDoc.contentOptions.certificateBodyTemplate ?? ''} ${v}`.trim(),
                                },
                              })
                            }
                            className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-800"
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={5}
                        value={editingDoc.contentOptions.certificateBodyTemplate ?? ''}
                        onChange={(e) =>
                          setEditingDoc({
                            ...editingDoc,
                            contentOptions: {
                              ...editingDoc.contentOptions,
                              certificateBodyTemplate: e.target.value,
                            },
                          })
                        }
                        placeholder="Que el(la) estudiante {{estudiante}}, identificado(a) con {{documento}}, se encuentra {{estado_certificado}}..."
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: ENCABEZADO Y PIE DE PÁGINA COMPARTIDOS (IDENTIDAD BASE)      */}
      {/* =================================================================== */}
      {studioTab === 'BASE' && (
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Encabezado y Pie de Página Institucionales Compartidos
              </h3>
              <p className="text-xs text-slate-500">
                Todos los informes configurados en modo &quot;Heredar del colegio&quot; usarán
                automáticamente este membrete y pie de página.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={previewLoading}
                onClick={() =>
                  void runPreview({
                    documentKind: 'BOLETIN_PERIODO',
                    educationLevel: 'ALL',
                    title: 'Encabezado y Pie Compartidos',
                    useBaseDraft: true,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
              >
                <Eye className="h-3.5 w-3.5" />
                {previewLoading ? 'Renderizando...' : 'Vista Previa PDF'}
              </button>
              <button
                type="button"
                disabled={savingBase}
                onClick={() => void handleSaveBaseConfig()}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-xs hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Save className="h-3.5 w-3.5" />
                {savingBase ? 'Guardando...' : 'Guardar Identidad Compartida'}
              </button>
            </div>
          </div>

          {/* Presets de Encabezado */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
              Estilo de Encabezado Predeterminado
            </h4>
            <div className="grid gap-3 md:grid-cols-3">
              {studio.catalogs.headerPresets.map((preset) => {
                const selected = baseDraft.defaultHeaderPreset === preset.code;
                return (
                  <button
                    key={preset.code}
                    type="button"
                    onClick={() =>
                      setBaseDraft({ ...baseDraft, defaultHeaderPreset: preset.code })
                    }
                    className={`rounded-xl border p-3.5 text-left transition ${
                      selected
                        ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-200'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <p className="text-xs font-extrabold text-slate-900">{preset.name}</p>
                    <p className="mt-1 text-[11px] text-slate-600">{preset.description}</p>
                  </button>
                );
              })}
            </div>

            {/* Carga de Segundo Escudo y Membrete Oficial */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <ImageIcon className="h-4 w-4 text-blue-600" />
                  Segundo Escudo / Sello de Calidad (para Doble Escudo)
                </p>
                <div className="mt-2.5 flex items-center gap-3">
                  {baseDraft.secondaryLogoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={baseDraft.secondaryLogoUrl}
                      alt="Segundo escudo"
                      className="h-14 w-14 rounded-lg border border-slate-200 bg-white object-contain p-1"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-[10px] text-slate-400">
                      Sin logo
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <Upload className="h-3.5 w-3.5 text-blue-600" />
                      {uploadingAsset === 'SECONDARY_LOGO' ? 'Subiendo...' : 'Subir imagen'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => void handleUploadBaseAsset(e, 'SECONDARY_LOGO')}
                      />
                    </label>
                    {baseDraft.secondaryLogoFileId && (
                      <button
                        type="button"
                        onClick={() =>
                          setBaseDraft({
                            ...baseDraft,
                            secondaryLogoFileId: null,
                            secondaryLogoUrl: null,
                          })
                        }
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <ImageIcon className="h-4 w-4 text-indigo-600" />
                  Imagen de Membrete Oficial (para estilo Imagen de Membrete)
                </p>
                <div className="mt-2.5 space-y-2">
                  {baseDraft.headerBannerUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={baseDraft.headerBannerUrl}
                      alt="Membrete oficial"
                      className="max-h-16 w-full rounded-lg border border-slate-200 bg-white object-contain p-1"
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <Upload className="h-3.5 w-3.5 text-indigo-600" />
                      {uploadingAsset === 'HEADER_BANNER' ? 'Subiendo...' : 'Subir membrete'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => void handleUploadBaseAsset(e, 'HEADER_BANNER')}
                      />
                    </label>
                    {baseDraft.headerBannerFileId && (
                      <button
                        type="button"
                        onClick={() =>
                          setBaseDraft({
                            ...baseDraft,
                            headerBannerFileId: null,
                            headerBannerUrl: null,
                          })
                        }
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Toggles de Encabezado */}
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5 text-xs">
              {[
                { key: 'showLogo', label: 'Escudo principal' },
                { key: 'showSlogan', label: 'Lema institucional' },
                { key: 'showApprovalResolution', label: 'Resolución aprobación' },
                { key: 'showDaneCode', label: 'Código DANE' },
                { key: 'showNit', label: 'NIT' },
                { key: 'showIcfesCode', label: 'Código ICFES' },
                { key: 'showAddressContact', label: 'Dirección y contacto' },
                { key: 'showDocumentBadge', label: 'Insignia título' },
              ].map((t) => (
                <label
                  key={t.key}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(
                      baseDraft.headerConfig[t.key as keyof DocumentHeaderConfig],
                    )}
                    onChange={(e) =>
                      setBaseDraft({
                        ...baseDraft,
                        headerConfig: { ...baseDraft.headerConfig, [t.key]: e.target.checked },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>

            <FormField label="Nota superior adicional del encabezado (opcional)">
              <input
                value={baseDraft.headerConfig.headerNote ?? ''}
                onChange={(e) =>
                  setBaseDraft({
                    ...baseDraft,
                    headerConfig: { ...baseDraft.headerConfig, headerNote: e.target.value },
                  })
                }
                placeholder="Ej. Aprobación Oficial Secretaría de Educación — Sistema de Gestión de Calidad"
                className={fieldInputClass(false)}
              />
            </FormField>
          </div>

          {/* Presets de Pie de Página */}
          <div className="space-y-3 border-t border-slate-200 pt-5">
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
              Estilo de Pie de Página Predeterminado y Papel Base
            </h4>
            <div className="grid gap-3 md:grid-cols-4">
              {studio.catalogs.footerPresets.map((preset) => {
                const selected = baseDraft.defaultFooterPreset === preset.code;
                return (
                  <button
                    key={preset.code}
                    type="button"
                    onClick={() =>
                      setBaseDraft({ ...baseDraft, defaultFooterPreset: preset.code })
                    }
                    className={`rounded-xl border p-3.5 text-left transition ${
                      selected
                        ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-200'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <p className="text-xs font-extrabold text-slate-900">{preset.name}</p>
                    <p className="mt-1 text-[11px] text-slate-600">{preset.description}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <FormField label="Tamaño de papel predeterminado">
                <SearchableSelect
                  value={baseDraft.overrides.pageFormat}
                  onValueChange={(v) =>
                    setBaseDraft({ ...baseDraft, overrides: { ...baseDraft.overrides, pageFormat: v } })
                  }
                  options={PDF_PAGE_FORMATS.map((f) => ({ value: f, label: f }))}
                />
              </FormField>
              <div className="md:col-span-2 flex flex-wrap items-end gap-3 pb-1 text-xs">
                {[
                  { key: 'showQrCode', label: 'Incluir código QR verificable' },
                  { key: 'showPageNumbers', label: 'Numeración "Página X de Y"' },
                  { key: 'showContactLine', label: 'Línea de dirección/contacto' },
                  { key: 'showVerificationMetadata', label: 'Fecha y trazabilidad SHA-256' },
                ].map((opt) => (
                  <label
                    key={opt.key}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(
                        baseDraft.footerConfig[opt.key as keyof DocumentFooterConfig],
                      )}
                      onChange={(e) =>
                        setBaseDraft({
                          ...baseDraft,
                          footerConfig: { ...baseDraft.footerConfig, [opt.key]: e.target.checked },
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <FormField label="Nota legal institucional en el pie de página (opcional)">
              <input
                value={baseDraft.footerConfig.footerNote ?? ''}
                onChange={(e) =>
                  setBaseDraft({
                    ...baseDraft,
                    footerConfig: { ...baseDraft.footerConfig, footerNote: e.target.value },
                  })
                }
                placeholder="Ej. Este documento pierde validez si presenta tachaduras o enmendaduras."
                className={fieldInputClass(false)}
              />
            </FormField>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: PAQUETES COMO PRESETS RÁPIDOS                                */}
      {/* =================================================================== */}
      {studioTab === 'PACKAGES' && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Paquetes Visuales de Plataforma (Presets Rápidos)
              </h3>
              <p className="text-xs text-slate-500">
                Aplica un paquete habilitado por tu plan en 1 clic como estética base. Después
                puedes ajustar cada informe individualmente.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={resetDocsOnPkg}
                onChange={(e) => setResetDocsOnPkg(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              Restablecer diseños base de certificados al aplicar
            </label>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {studio.packages.map((pkg) => (
              <div
                key={pkg.id}
                className={`flex flex-col justify-between rounded-2xl border p-5 ${
                  pkg.isSelected
                    ? 'border-blue-600 bg-blue-50/40 ring-2 ring-blue-200'
                    : pkg.isAllowed
                      ? 'border-slate-200 bg-white'
                      : 'border-slate-200 bg-slate-50 opacity-75'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-slate-500">
                      {pkg.code}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      Plan {pkg.minPlan}
                    </span>
                  </div>
                  <h4 className="mt-1.5 text-sm font-extrabold text-slate-900">{pkg.name}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{pkg.description}</p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100">
                  {pkg.isAllowed ? (
                    <button
                      type="button"
                      disabled={applyingPkgId === pkg.id}
                      onClick={() => void handleApplyPackage(pkg.id)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {applyingPkgId === pkg.id
                        ? 'Aplicando...'
                        : pkg.isSelected
                          ? 'Paquete Base Activo (Re-aplicar)'
                          : 'Aplicar Estilo Base'}
                    </button>
                  ) : (
                    <div className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">
                      <Lock className="h-3.5 w-3.5" />
                      Bloqueado por plan (SuperAdmin)
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal Vista Previa PDF Real */}
      {previewState.open && previewState.blobUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-3 backdrop-blur-xs sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={previewState.title}
        >
          <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-slate-900">
                  {previewState.title}
                </h3>
                <p className="truncate text-[11px] text-slate-500">{previewState.subtitle}</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewState.blobUrl}
                  download={previewState.filename}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Descargar muestra PDF
                </a>
                <button
                  type="button"
                  onClick={closePreview}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                  Cerrar
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100">
              <iframe
                src={previewState.blobUrl}
                title={previewState.title}
                className="h-full w-full border-0 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
