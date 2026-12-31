'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Blocks,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  LayoutTemplate,
  Loader2,
  Lock,
  Palette,
  Pencil,
  PenTool,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_CERTIFICATE_PRINT_LAYOUT,
  type CertificateGovernanceLimits,
  type CertificateNumericScoreMode,
  type CertificatePlanCode,
  type CertificatePreviousYearsFilter,
  type CertificatePrintLayoutSettings,
  type CertificateSnippetMeta,
  type CertificateVariableCategory,
  type CertificateVariableMeta,
  type FooterPresetCode,
  type HeaderPresetCode,
  type PdfOrientationCode,
  type PdfPageFormatCode,
  type SignatureLayoutMode,
  type SignatureRenderMode,
  type SignatureSourceType,
  type TemplateHeaderFooterMode,
} from '@cincod/shared-types';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { FormField, extractFieldErrors, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { ApiClientError, apiDownloadBlob, apiFetch } from '@/lib/api';
import {
  CertificateCodeEditor,
  type CertificateCodeEditorHandle,
} from './certificate-code-editor';
import { CertificatePrintSettingsPanel } from './certificate-print-settings-panel';

export interface CertificateSignatureItem {
  source: SignatureSourceType;
  signatoryId?: string | null;
  customRoleLabel?: string | null;
  mode: SignatureRenderMode;
  showDocumentNumber: boolean;
  showSubtitle: boolean;
}

export interface CertificateTemplateOptionsDto {
  showDoubleBorder: boolean;
  showApprovalDecreeBlock: boolean;
  showDecree2150Note: boolean;
  decree2150NoteText: string;
  fallbackToEnrollmentIfWithdrawn: boolean;
  showNumericScoreColumnMode: CertificateNumericScoreMode;
  previousYearsStatusFilter: CertificatePreviousYearsFilter;
  weeksPerYear: number;
  enableUniversityFields: boolean;
  enableGradesData: boolean;
  enablePreviousYearsData: boolean;
  enableHourlyIntensityData: boolean;
  showCityOnCertificates: boolean;
  cityExpedition?: string | null;
  defaultPurpose?: string | null;
  printLayout?: CertificatePrintLayoutSettings;
}

export interface CertificateTemplateItem {
  id: string;
  code: string;
  systemKey: string | null;
  sortOrder: number;
  name: string;
  description: string | null;
  htmlTemplate: string;
  cssTemplate: string;
  hasDefaultRestore: boolean;
  isModifiedFromDefault: boolean;
  headerMode: TemplateHeaderFooterMode;
  headerPresetCode: HeaderPresetCode | null;
  footerMode: TemplateHeaderFooterMode;
  footerPresetCode: FooterPresetCode | null;
  pageFormat: 'INHERIT' | PdfPageFormatCode;
  orientation: PdfOrientationCode;
  signaturesJson: {
    enabled: boolean;
    layout: SignatureLayoutMode;
    items: CertificateSignatureItem[];
  };
  optionsJson: CertificateTemplateOptionsDto;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface CustomSignatoryOption {
  id: string;
  code: string;
  category: string;
  fullName: string;
  roleTitle: string;
  subtitle: string | null;
  hasSignatureImage: boolean;
}

export interface CertificateWorkspaceGovernance {
  subscriptionPlan: CertificatePlanCode;
  isOverridden: boolean;
  familyEditable: boolean;
  planDefaults: CertificateGovernanceLimits;
  effective: CertificateGovernanceLimits;
  customCertificatesCount: number;
  remainingCustomSlots: number | null;
}

interface CertificateWorkspaceResponse {
  canEditCertificates: boolean;
  governance?: CertificateWorkspaceGovernance;
  templates: CertificateTemplateItem[];
  variables: CertificateVariableMeta[];
  variableCategoryLabels: Record<CertificateVariableCategory, string>;
  snippets: CertificateSnippetMeta[];
  starter: {
    htmlTemplate: string;
    cssTemplate: string;
    signaturesJson: {
      enabled: boolean;
      layout: SignatureLayoutMode;
      items: CertificateSignatureItem[];
    };
    optionsJson: CertificateTemplateOptionsDto;
  };
  catalogs: {
    headerPresets: Array<{ code: HeaderPresetCode; name: string; description: string }>;
    footerPresets: Array<{ code: FooterPresetCode; name: string; description: string }>;
    signatureSources: Array<{
      code: SignatureSourceType;
      label: string;
      defaultRoleLabel: string;
      defaultMode: SignatureRenderMode;
      kind: string;
    }>;
    customSignatories: CustomSignatoryOption[];
  };
  schoolDefaults: {
    cityName: string | null;
    departmentName: string | null;
    daneCode: string | null;
    icfesCode: string | null;
    calendarType: string;
    institutionCharacter: string;
    weeksPerYear: number;
  };
}

interface ValidationIssue {
  severity: 'error' | 'warning';
  message: string;
}

interface PreviewHtmlResponse {
  html: string;
  warnings: ValidationIssue[];
  consecutivePreview: string;
  usedRealStudent: boolean;
  effectiveTemplateCode: string;
  redirectedFromWithdrawn: boolean;
}

interface AcademicYearOption {
  id: string;
  yearCode: number;
  name: string;
  status: string;
}

interface PickerStudentOption {
  enrollmentId: string;
  enrollmentCode: string;
  groupLabel: string;
  student: {
    fullName: string;
    documentType: string;
    documentNumber: string;
  };
}

interface CertificateTemplatesEditorProps {
  token: string;
  schoolName?: string;
  initialTemplateCode?: string | null;
  onTemplatesChanged?: () => void;
  onNavigateToSignatures?: () => void;
}

function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function CertificateTemplatesEditor({
  token,
  schoolName,
  initialTemplateCode,
  onTemplatesChanged,
  onNavigateToSignatures,
}: CertificateTemplatesEditorProps) {
  const toast = useToast();
  const htmlEditorRef = useRef<CertificateCodeEditorHandle | null>(null);
  const cssEditorRef = useRef<CertificateCodeEditorHandle | null>(null);
  const initialHandledRef = useRef<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [workspace, setWorkspace] = useState<CertificateWorkspaceResponse | null>(null);
  const [activeMainTab, setActiveMainTab] = useState<'LIST' | 'FORM'>('LIST');
  const [activeFormTab, setActiveFormTab] = useState<'HTML' | 'CSS' | 'SETTINGS'>('HTML');

  // Formulario en edición (null id = creando nuevo certificado personalizado)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingIsSystem, setEditingIsSystem] = useState(false);
  const [editingHasRestore, setEditingHasRestore] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [htmlTemplate, setHtmlTemplate] = useState('');
  const [cssTemplate, setCssTemplate] = useState('');
  const [headerMode, setHeaderMode] = useState<TemplateHeaderFooterMode>('INHERIT_DEFAULT');
  const [headerPresetCode, setHeaderPresetCode] = useState<HeaderPresetCode | ''>('');
  const [footerMode, setFooterMode] = useState<TemplateHeaderFooterMode>('INHERIT_DEFAULT');
  const [footerPresetCode, setFooterPresetCode] = useState<FooterPresetCode | ''>('');
  const [pageFormat, setPageFormat] = useState<'INHERIT' | PdfPageFormatCode>('LETTER');
  const [orientation, setOrientation] = useState<PdfOrientationCode>('PORTRAIT');
  const [signaturesEnabled, setSignaturesEnabled] = useState(true);
  const [signaturesLayout, setSignaturesLayout] = useState<SignatureLayoutMode>('AUTO');
  const [signatureItems, setSignatureItems] = useState<CertificateSignatureItem[]>([]);
  const [options, setOptions] = useState<CertificateTemplateOptionsDto>({
    showDoubleBorder: true,
    showApprovalDecreeBlock: true,
    showDecree2150Note: true,
    decree2150NoteText:
      'De conformidad con el Decreto 2150 de 1995, la firma mecánica aquí plasmada tiene la misma validez legal.',
    fallbackToEnrollmentIfWithdrawn: false,
    showNumericScoreColumnMode: 'AUTO',
    previousYearsStatusFilter: 'PROMOTED_ONLY',
    weeksPerYear: 40,
    enableUniversityFields: false,
    enableGradesData: false,
    enablePreviousYearsData: false,
    enableHourlyIntensityData: false,
    showCityOnCertificates: true,
    cityExpedition: null,
    defaultPurpose: null,
    printLayout: { ...DEFAULT_CERTIFICATE_PRINT_LAYOUT },
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Panel lateral de variables y bloques
  const [sidePanelTab, setSidePanelTab] = useState<'VARIABLES' | 'SNIPPETS'>('VARIABLES');
  const [varSearch, setVarSearch] = useState('');
  const [varCategory, setVarCategory] = useState<string>('ALL');
  const [lastInsertedToken, setLastInsertedToken] = useState<string | null>(null);

  // Ventana Modal de Vista Previa (PDF Real Chromium predeterminado + HTML)
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewModalTab, setPreviewModalTab] = useState<'PDF' | 'HTML'>('PDF');
  const [previewTargetTemplate, setPreviewTargetTemplate] =
    useState<CertificateTemplateItem | null>(null);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewWarnings, setPreviewWarnings] = useState<ValidationIssue[]>([]);
  const [loadingPreviewHtml, setLoadingPreviewHtml] = useState(false);
  const [previewDataSource, setPreviewDataSource] = useState<'SAMPLE' | 'REAL'>('SAMPLE');
  const [years, setYears] = useState<AcademicYearOption[]>([]);
  const [previewYearId, setPreviewYearId] = useState('');
  const [previewStudents, setPreviewStudents] = useState<PickerStudentOption[]>([]);
  const [loadingPreviewStudents, setLoadingPreviewStudents] = useState(false);
  const [previewEnrollmentId, setPreviewEnrollmentId] = useState('');
  const [previewUniversity, setPreviewUniversity] = useState('Universidad Nacional de Colombia');
  const [previewTuition, setPreviewTuition] = useState('0');
  const [previewScoreMode, setPreviewScoreMode] = useState<CertificateNumericScoreMode>('AUTO');

  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfFilename, setPdfFilename] = useState('vista_previa_certificado.pdf');
  const [previewPrintPanelOpen, setPreviewPrintPanelOpen] = useState(false);
  const [previewListPrintLayout, setPreviewListPrintLayout] =
    useState<CertificatePrintLayoutSettings>({ ...DEFAULT_CERTIFICATE_PRINT_LAYOUT });
  const [previewListPageFormat, setPreviewListPageFormat] = useState<
    'INHERIT' | PdfPageFormatCode
  >('LETTER');
  const [savingPreviewPrintLayout, setSavingPreviewPrintLayout] = useState(false);

  // Modal breve de confirmación (restaurar / eliminar)
  const [confirmAction, setConfirmAction] = useState<{
    type: 'RESTORE' | 'DELETE';
    item: CertificateTemplateItem;
  } | null>(null);
  const [executingConfirm, setExecutingConfirm] = useState(false);

  const revokePdfUrl = useCallback(() => {
    setPdfBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      revokePdfUrl();
    };
  }, [revokePdfUrl]);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<CertificateWorkspaceResponse>('/api/templates/certificates', {
        token,
      });
      setWorkspace(data);
    } catch (err) {
      toast.error(
        'Error cargando plantillas de certificados',
        err instanceof Error ? err.message : 'No fue posible consultar el editor.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Cargar años lectivos para la vista previa con estudiante real
  useEffect(() => {
    if (previewDataSource !== 'REAL' || years.length > 0) return;
    let active = true;
    void (async () => {
      try {
        const docWs = await apiFetch<{ years: AcademicYearOption[] }>('/api/documents/workspace', {
          token,
        });
        if (!active) return;
        setYears(docWs.years ?? []);
        const current =
          docWs.years?.find((y) => y.status === 'VIGENTE') ?? docWs.years?.[0] ?? null;
        if (current) setPreviewYearId(current.id);
      } catch {
        // Silencioso; usuario puede seguir con datos de ejemplo
      }
    })();
    return () => {
      active = false;
    };
  }, [previewDataSource, token, years.length]);

  useEffect(() => {
    if (previewDataSource !== 'REAL' || !previewYearId) return;
    let active = true;
    setLoadingPreviewStudents(true);
    void (async () => {
      try {
        const list = await apiFetch<PickerStudentOption[]>(
          `/api/documents/students?academicYearId=${encodeURIComponent(previewYearId)}`,
          { token },
        );
        if (!active) return;
        setPreviewStudents(list);
        if (list.length > 0 && !list.some((s) => s.enrollmentId === previewEnrollmentId)) {
          setPreviewEnrollmentId(list[0].enrollmentId);
        }
      } catch {
        if (active) setPreviewStudents([]);
      } finally {
        if (active) setLoadingPreviewStudents(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [previewDataSource, previewYearId, token, previewEnrollmentId]);

  const populateFormFromTemplate = useCallback((tpl: CertificateTemplateItem) => {
    setEditingId(tpl.id);
    setEditingIsSystem(tpl.isSystem);
    setEditingHasRestore(tpl.hasDefaultRestore);
    setCode(tpl.code);
    setName(tpl.name);
    setDescription(tpl.description ?? '');
    setIsActive(tpl.isActive);
    setHtmlTemplate(tpl.htmlTemplate);
    setCssTemplate(tpl.cssTemplate ?? '');
    setHeaderMode(tpl.headerMode);
    setHeaderPresetCode(tpl.headerPresetCode ?? '');
    setFooterMode(tpl.footerMode);
    setFooterPresetCode(tpl.footerPresetCode ?? '');
    setPageFormat(tpl.pageFormat);
    setOrientation(tpl.orientation);
    setSignaturesEnabled(tpl.signaturesJson?.enabled ?? true);
    setSignaturesLayout(tpl.signaturesJson?.layout ?? 'AUTO');
    setSignatureItems(tpl.signaturesJson?.items ? [...tpl.signaturesJson.items] : []);
    setOptions({
      ...tpl.optionsJson,
      printLayout: {
        ...DEFAULT_CERTIFICATE_PRINT_LAYOUT,
        ...(tpl.optionsJson.printLayout ?? {}),
      },
    });
    setPreviewScoreMode(tpl.optionsJson.showNumericScoreColumnMode ?? 'AUTO');
    setFormErrors({});
    setActiveFormTab('HTML');
    setActiveMainTab('FORM');
  }, []);

  const startCreateNewTemplate = useCallback(
    (cloneFrom?: CertificateTemplateItem) => {
      if (!workspace) return;
      setEditingId(null);
      setEditingIsSystem(false);
      setEditingHasRestore(false);
      setCode(cloneFrom ? `${cloneFrom.code}_COPIA` : '');
      setName(cloneFrom ? `${cloneFrom.name} (Copia)` : '');
      setDescription(cloneFrom?.description ?? '');
      setIsActive(true);
      setHtmlTemplate(cloneFrom?.htmlTemplate ?? workspace.starter.htmlTemplate);
      setCssTemplate(cloneFrom?.cssTemplate ?? workspace.starter.cssTemplate);
      setHeaderMode(cloneFrom?.headerMode ?? 'INHERIT_DEFAULT');
      setHeaderPresetCode(cloneFrom?.headerPresetCode ?? '');
      setFooterMode(cloneFrom?.footerMode ?? 'INHERIT_DEFAULT');
      setFooterPresetCode(cloneFrom?.footerPresetCode ?? '');
      setPageFormat(cloneFrom?.pageFormat ?? 'LETTER');
      setOrientation(cloneFrom?.orientation ?? 'PORTRAIT');
      const sig = cloneFrom?.signaturesJson ?? workspace.starter.signaturesJson;
      setSignaturesEnabled(sig.enabled);
      setSignaturesLayout(sig.layout);
      setSignatureItems([...sig.items]);
      const opt = cloneFrom?.optionsJson ?? workspace.starter.optionsJson;
      setOptions({
        ...opt,
        printLayout: {
          ...DEFAULT_CERTIFICATE_PRINT_LAYOUT,
          ...(opt.printLayout ?? {}),
        },
      });
      setPreviewScoreMode(opt.showNumericScoreColumnMode ?? 'AUTO');
      setFormErrors({});
      setActiveFormTab('HTML');
      setActiveMainTab('FORM');
    },
    [workspace],
  );

  // Abrir directamente un certificado si se llega con `initialTemplateCode`
  useEffect(() => {
    if (!workspace || !initialTemplateCode) return;
    if (initialHandledRef.current === initialTemplateCode) return;
    const match = workspace.templates.find((t) => t.code === initialTemplateCode);
    if (match) {
      initialHandledRef.current = initialTemplateCode;
      populateFormFromTemplate(match);
    }
  }, [workspace, initialTemplateCode, populateFormFromTemplate]);

  const activeEditorPrintLayout = useMemo<CertificatePrintLayoutSettings>(
    () => ({
      ...DEFAULT_CERTIFICATE_PRINT_LAYOUT,
      ...(options.printLayout ?? {}),
    }),
    [options.printLayout],
  );

  const buildPreviewRequestBody = useCallback(
    (
      overrideTemplate?: CertificateTemplateItem | null,
      overrideLayout?: CertificatePrintLayoutSettings,
      overridePageFormat?: 'INHERIT' | PdfPageFormatCode,
    ) => {
      if (overrideTemplate) {
        return {
          certificateTemplateId: overrideTemplate.id,
          certificateCode: overrideTemplate.code,
          pageFormat: overridePageFormat ?? previewListPageFormat,
          printLayoutOverride: overrideLayout ?? previewListPrintLayout,
          enrollmentId:
            previewDataSource === 'REAL' && previewEnrollmentId ? previewEnrollmentId : null,
          universityName: previewUniversity || undefined,
          tuitionAmount: Number(previewTuition) || 0,
          showNumericScoreMode: previewScoreMode,
        };
      }
      const nextPrintLayout = overrideLayout ?? activeEditorPrintLayout;
      return {
        certificateTemplateId: editingId ?? undefined,
        certificateCode: code || 'CERTIFICADO_PERSONALIZADO',
        name: name || 'Certificado Oficial',
        htmlTemplate,
        cssTemplate,
        headerMode,
        headerPresetCode: headerMode === 'CUSTOM_PRESET' && headerPresetCode ? headerPresetCode : null,
        footerMode,
        footerPresetCode: footerMode === 'CUSTOM_PRESET' && footerPresetCode ? footerPresetCode : null,
        pageFormat: overridePageFormat ?? pageFormat,
        orientation,
        signaturesJson: {
          enabled: signaturesEnabled,
          layout: signaturesLayout,
          items: signatureItems,
        },
        optionsJson: {
          ...options,
          printLayout: nextPrintLayout,
        },
        printLayoutOverride: nextPrintLayout,
        enrollmentId:
          previewDataSource === 'REAL' && previewEnrollmentId ? previewEnrollmentId : null,
        universityName: previewUniversity || undefined,
        tuitionAmount: Number(previewTuition) || 0,
        showNumericScoreMode: previewScoreMode,
      };
    },
    [
      activeEditorPrintLayout,
      code,
      cssTemplate,
      editingId,
      footerMode,
      footerPresetCode,
      headerMode,
      headerPresetCode,
      htmlTemplate,
      name,
      options,
      orientation,
      pageFormat,
      previewDataSource,
      previewEnrollmentId,
      previewListPageFormat,
      previewListPrintLayout,
      previewScoreMode,
      previewTuition,
      previewUniversity,
      signatureItems,
      signaturesEnabled,
      signaturesLayout,
    ],
  );

  const fetchModalHtmlPreview = useCallback(
    async (
      targetTemplate?: CertificateTemplateItem | null,
      overrideLayout?: CertificatePrintLayoutSettings,
      overridePageFormat?: 'INHERIT' | PdfPageFormatCode,
    ) => {
      const target = targetTemplate !== undefined ? targetTemplate : previewTargetTemplate;
      if (!target && !htmlTemplate.trim()) {
        toast.warning('Sin contenido HTML', 'Escribe contenido HTML antes de generar la vista previa.');
        return;
      }
      setLoadingPreviewHtml(true);
      try {
        const res = await apiFetch<PreviewHtmlResponse>('/api/templates/certificates/preview-html', {
          method: 'POST',
          token,
          body: buildPreviewRequestBody(target, overrideLayout, overridePageFormat),
        });
        setPreviewHtml(res.html);
        setPreviewWarnings(res.warnings ?? []);
      } catch (err) {
        toast.error(
          'Error al generar vista previa HTML',
          err instanceof Error ? err.message : 'Verifica la sintaxis del certificado.',
        );
      } finally {
        setLoadingPreviewHtml(false);
      }
    },
    [buildPreviewRequestBody, htmlTemplate, previewTargetTemplate, toast, token],
  );

  const fetchModalPdfPreview = useCallback(
    async (
      targetTemplate?: CertificateTemplateItem | null,
      overrideLayout?: CertificatePrintLayoutSettings,
      overridePageFormat?: 'INHERIT' | PdfPageFormatCode,
    ) => {
      const target = targetTemplate !== undefined ? targetTemplate : previewTargetTemplate;
      revokePdfUrl();
      setPdfLoading(true);
      try {
        const res = await apiDownloadBlob('/api/templates/certificates/preview-pdf', {
          method: 'POST',
          token,
          body: buildPreviewRequestBody(target, overrideLayout, overridePageFormat),
        });
        const url = URL.createObjectURL(res.blob);
        setPdfBlobUrl(url);
        setPdfFilename(res.filename || 'vista_previa_certificado.pdf');
      } catch (err) {
        toast.error(
          'No se pudo generar el PDF de vista previa',
          err instanceof Error ? err.message : 'Intenta nuevamente.',
        );
      } finally {
        setPdfLoading(false);
      }
    },
    [buildPreviewRequestBody, previewTargetTemplate, revokePdfUrl, toast, token],
  );

  const openPreviewModal = useCallback(
    (initialMode: 'PDF' | 'HTML' = 'PDF', targetTemplate: CertificateTemplateItem | null = null) => {
      setPreviewTargetTemplate(targetTemplate);
      setPreviewModalTab(initialMode);
      setPreviewHtml('');
      setPreviewWarnings([]);
      setPreviewPrintPanelOpen(false);
      const initialLayout: CertificatePrintLayoutSettings = targetTemplate
        ? {
            ...DEFAULT_CERTIFICATE_PRINT_LAYOUT,
            ...(targetTemplate.optionsJson.printLayout ?? {}),
          }
        : activeEditorPrintLayout;
      const initialFormat: 'INHERIT' | PdfPageFormatCode = targetTemplate
        ? targetTemplate.pageFormat
        : pageFormat;
      if (targetTemplate) {
        setPreviewListPrintLayout(initialLayout);
        setPreviewListPageFormat(initialFormat);
      }
      revokePdfUrl();
      setPreviewModalOpen(true);
      if (initialMode === 'PDF') {
        void fetchModalPdfPreview(targetTemplate, initialLayout, initialFormat);
      } else {
        void fetchModalHtmlPreview(targetTemplate, initialLayout, initialFormat);
      }
    },
    [
      activeEditorPrintLayout,
      fetchModalHtmlPreview,
      fetchModalPdfPreview,
      pageFormat,
      revokePdfUrl,
    ],
  );

  const handleSavePrintLayoutFromPreview = useCallback(async () => {
    const targetId = previewTargetTemplate?.id ?? editingId;
    if (!targetId) {
      toast.info(
        'Plantilla aún no creada',
        'Guarda primero el nuevo certificado con "Guardar cambios"; tus ajustes de impresión ya quedaron aplicados en el formulario.',
      );
      return;
    }
    const baseOpts = previewTargetTemplate ? previewTargetTemplate.optionsJson : options;
    const nextLayout = previewTargetTemplate ? previewListPrintLayout : activeEditorPrintLayout;
    const nextFormat = previewTargetTemplate ? previewListPageFormat : pageFormat;

    setSavingPreviewPrintLayout(true);
    try {
      const res = await apiFetch<{ template: CertificateTemplateItem }>(
        `/api/templates/certificates/${targetId}`,
        {
          method: 'PUT',
          token,
          body: {
            pageFormat: nextFormat,
            optionsJson: {
              ...baseOpts,
              printLayout: nextLayout,
            },
          },
        },
      );
      if (previewTargetTemplate) {
        setPreviewTargetTemplate(res.template);
      }
      if (editingId === res.template.id) {
        setPageFormat(res.template.pageFormat);
        setOptions((prev) => ({
          ...prev,
          printLayout: {
            ...DEFAULT_CERTIFICATE_PRINT_LAYOUT,
            ...(res.template.optionsJson.printLayout ?? {}),
          },
        }));
      }
      toast.success(
        'Ajustes de impresión guardados en la plantilla',
        `"${res.template.name}" usará estos márgenes y espacios por defecto en cada expedición.`,
      );
      await loadWorkspace();
      onTemplatesChanged?.();
    } catch (err) {
      toast.error(
        'No se pudieron guardar los ajustes',
        err instanceof Error ? err.message : 'Intenta nuevamente.',
      );
    } finally {
      setSavingPreviewPrintLayout(false);
    }
  }, [
    activeEditorPrintLayout,
    editingId,
    loadWorkspace,
    onTemplatesChanged,
    options,
    pageFormat,
    previewListPageFormat,
    previewListPrintLayout,
    previewTargetTemplate,
    toast,
    token,
  ]);

  const closePreviewModal = useCallback(() => {
    setPreviewModalOpen(false);
    setPreviewTargetTemplate(null);
    revokePdfUrl();
  }, [revokePdfUrl]);

  // Cerrar ventana modal de vista previa con Escape
  useEffect(() => {
    if (!previewModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePreviewModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewModalOpen, closePreviewModal]);

  const handleSave = async () => {
    setFormErrors({});
    const localErrors: Record<string, string> = {};
    if (!editingId && !code.trim()) {
      localErrors.code = 'Ingresa un código único (ej. CONSTANCIA_CONDUCTA)';
    }
    if (name.trim().length < 3) {
      localErrors.name = 'El nombre debe tener al menos 3 caracteres';
    }
    if (htmlTemplate.trim().length < 10) {
      localErrors.htmlTemplate = 'El contenido HTML debe tener al menos 10 caracteres';
    }
    if (Object.keys(localErrors).length > 0) {
      setFormErrors(localErrors);
      toast.warning('Revisa los campos obligatorios', 'Hay campos pendientes antes de guardar.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(!editingId ? { code: code.trim().toUpperCase() } : {}),
        name: name.trim(),
        description: description.trim() || null,
        ...(!editingId || allowEditHtml ? { htmlTemplate } : {}),
        ...(!editingId || allowCustomCss ? { cssTemplate } : {}),
        ...(allowCustomHeaderFooter
          ? {
              headerMode,
              headerPresetCode:
                headerMode === 'CUSTOM_PRESET' && headerPresetCode ? headerPresetCode : null,
              footerMode,
              footerPresetCode:
                footerMode === 'CUSTOM_PRESET' && footerPresetCode ? footerPresetCode : null,
            }
          : {}),
        pageFormat,
        orientation,
        signaturesJson: {
          enabled: signaturesEnabled,
          layout: signaturesLayout,
          items: signatureItems,
        },
        optionsJson: options,
        isActive,
      };

      const res = editingId
        ? await apiFetch<{ template: CertificateTemplateItem; warnings: ValidationIssue[] }>(
            `/api/templates/certificates/${editingId}`,
            { method: 'PUT', token, body: payload },
          )
        : await apiFetch<{ template: CertificateTemplateItem; warnings: ValidationIssue[] }>(
            '/api/templates/certificates',
            { method: 'POST', token, body: payload },
          );

      toast.success(
        editingId ? 'Plantilla de certificado guardada' : 'Nuevo certificado creado',
        `"${res.template.name}" ya está disponible para emisión y vista previa.`,
      );
      setPreviewWarnings(res.warnings ?? []);
      setEditingId(res.template.id);
      setEditingIsSystem(res.template.isSystem);
      setEditingHasRestore(res.template.hasDefaultRestore);
      setCode(res.template.code);
      await loadWorkspace();
      onTemplatesChanged?.();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormErrors(extractFieldErrors(err));
        toast.error('No se pudo guardar la plantilla', err.message);
      } else {
        toast.error(
          'Error al guardar',
          err instanceof Error ? err.message : 'Ocurrió un error inesperado.',
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: CertificateTemplateItem) => {
    try {
      const updated = await apiFetch<CertificateTemplateItem>(
        `/api/templates/certificates/${item.id}/toggle`,
        {
          method: 'PATCH',
          token,
          body: { isActive: !item.isActive },
        },
      );
      toast.success(
        updated.isActive ? 'Certificado activado' : 'Certificado desactivado',
        `"${updated.name}" ahora está ${updated.isActive ? 'disponible' : 'oculto'} en el emisor.`,
      );
      await loadWorkspace();
      onTemplatesChanged?.();
    } catch (err) {
      toast.error(
        'No se pudo cambiar el estado',
        err instanceof Error ? err.message : 'Intenta nuevamente.',
      );
    }
  };

  const handleConfirmExecute = async () => {
    if (!confirmAction) return;
    setExecutingConfirm(true);
    try {
      if (confirmAction.type === 'RESTORE') {
        const restored = await apiFetch<CertificateTemplateItem>(
          `/api/templates/certificates/${confirmAction.item.id}/restore-default`,
          { method: 'POST', token },
        );
        toast.success(
          'Plantilla restaurada al original',
          `Se restableció el código y configuración predeterminada de "${restored.name}".`,
        );
        if (editingId === restored.id) {
          populateFormFromTemplate(restored);
        }
      } else {
        await apiFetch(`/api/templates/certificates/${confirmAction.item.id}`, {
          method: 'DELETE',
          token,
        });
        toast.success(
          'Certificado eliminado',
          `La plantilla personalizada "${confirmAction.item.name}" fue eliminada.`,
        );
        if (editingId === confirmAction.item.id) {
          setActiveMainTab('LIST');
          setEditingId(null);
        }
      }
      setConfirmAction(null);
      await loadWorkspace();
      onTemplatesChanged?.();
    } catch (err) {
      toast.error(
        'No se pudo completar la acción',
        err instanceof Error ? err.message : 'Intenta nuevamente.',
      );
    } finally {
      setExecutingConfirm(false);
    }
  };

  const handleInsertIntoEditor = (snippet: string, label?: string) => {
    if (activeFormTab !== 'HTML') {
      setActiveFormTab('HTML');
    }
    htmlEditorRef.current?.insertAtCursor(snippet);
    setLastInsertedToken(label ?? snippet);
    setTimeout(() => {
      setLastInsertedToken((cur) => (cur === (label ?? snippet) ? null : cur));
    }, 1800);
  };

  const filteredVariables = useMemo(() => {
    const vars = workspace?.variables ?? [];
    const q = normalizeSearch(varSearch);
    return vars.filter((v) => {
      if (varCategory !== 'ALL' && v.category !== varCategory) return false;
      if (!q) return true;
      return normalizeSearch(`${v.token} ${v.label} ${v.description} ${v.example}`).includes(q);
    });
  }, [workspace?.variables, varSearch, varCategory]);

  const filteredSnippets = useMemo(() => {
    const snips = workspace?.snippets ?? [];
    const q = normalizeSearch(varSearch);
    return snips.filter((s) => {
      if (varCategory !== 'ALL' && s.category !== varCategory) return false;
      if (!q) return true;
      return normalizeSearch(`${s.name} ${s.description}`).includes(q);
    });
  }, [workspace?.snippets, varSearch, varCategory]);

  const gov = workspace?.governance;
  const allowEditHtml = gov ? gov.effective.allowEditHtml : workspace?.canEditCertificates !== false;
  const allowCustomCss = gov ? gov.effective.allowCustomCss : allowEditHtml;
  const maxCustomCertificates = gov ? gov.effective.maxCustomCertificates : null;
  const customCount = gov?.customCertificatesCount ?? 0;
  const canCreateCustom =
    allowEditHtml && (maxCustomCertificates === null || customCount < maxCustomCertificates);
  const allowCustomHeaderFooter = gov ? gov.effective.allowCustomHeaderFooter : true;
  const allowCustomBankSignatories = gov ? gov.effective.allowCustomBankSignatories : true;
  const maxSignatories = gov ? gov.effective.maxSignatories : 8;
  const allowBatchEmission = gov ? gov.effective.allowBatchEmission : true;
  const maxBatchSize = gov ? gov.effective.maxBatchSize : 200;
  const canSaveExistingSettings = true;

  const listColumns: DataTableColumn<CertificateTemplateItem>[] = [
    {
      key: 'sortOrder',
      header: '#',
      exportValue: (r) => r.sortOrder,
      render: (r) => <span className="font-mono text-xs font-bold text-slate-500">{r.sortOrder}</span>,
    },
    {
      key: 'name',
      header: 'Certificado / Constancia',
      exportValue: (r) => `${r.name} (${r.code})`,
      render: (r) => (
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-900">{r.name}</span>
            {r.isSystem ? (
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                Oficial
              </span>
            ) : (
              <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-purple-800">
                Personalizado
              </span>
            )}
            {r.isModifiedFromDefault && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                Modificado
              </span>
            )}
          </div>
          <div className="font-mono text-[11px] text-slate-500">{r.code}</div>
          {r.description && (
            <p className="line-clamp-2 max-w-md text-[11px] text-slate-500">{r.description}</p>
          )}
        </div>
      ),
    },
    {
      key: 'features',
      header: 'Datos integrados',
      exportValue: (r) =>
        [
          r.optionsJson.enableGradesData ? 'Notas/Promoción' : null,
          r.optionsJson.enablePreviousYearsData ? 'Años anteriores' : null,
          r.optionsJson.enableHourlyIntensityData ? 'Intensidad horaria' : null,
          r.optionsJson.enableUniversityFields ? 'Universidad/Decreto 4807' : null,
        ]
          .filter(Boolean)
          .join(', ') || 'Estándar',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.optionsJson.enableGradesData && (
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
              Notas
            </span>
          )}
          {r.optionsJson.enablePreviousYearsData && (
            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
              Años anteriores
            </span>
          )}
          {r.optionsJson.enableHourlyIntensityData && (
            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
              Intensidad horaria
            </span>
          )}
          {r.optionsJson.enableUniversityFields && (
            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
              Universidad
            </span>
          )}
          {!r.optionsJson.enableGradesData &&
            !r.optionsJson.enablePreviousYearsData &&
            !r.optionsJson.enableHourlyIntensityData &&
            !r.optionsJson.enableUniversityFields && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                Datos base
              </span>
            )}
        </div>
      ),
    },
    {
      key: 'isActive',
      header: 'Estado',
      exportValue: (r) => (r.isActive ? 'Activo' : 'Inactivo'),
      render: (r) => (
        <button
          type="button"
          onClick={() => void handleToggleActive(r)}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
            r.isActive
              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
              : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
          }`}
          title={r.isActive ? 'Clic para desactivar' : 'Clic para activar'}
        >
          <CheckCircle2 className="h-3 w-3" />
          {r.isActive ? 'Activo' : 'Inactivo'}
        </button>
      ),
    },
    {
      key: 'actions',
      header: 'Acciones',
      excludeFromExport: true,
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => populateFormFromTemplate(r)}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
          >
            <Code2 className="h-3.5 w-3.5" />
            {allowEditHtml ? 'Editar HTML' : 'Ver / Configurar'}
          </button>
          <button
            type="button"
            onClick={() => openPreviewModal('PDF', r)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Eye className="h-3.5 w-3.5" />
            Vista Previa
          </button>
          <button
            type="button"
            disabled={!canCreateCustom}
            onClick={() => startCreateNewTemplate(r)}
            title={
              canCreateCustom
                ? 'Duplicar como nuevo certificado personalizado'
                : maxCustomCertificates === 0
                  ? `Tu plan (${gov?.subscriptionPlan ?? 'STARTER'}) no incluye certificados personalizados`
                  : `Límite alcanzado (${customCount}/${maxCustomCertificates} personalizados)`
            }
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          {r.hasDefaultRestore && r.isModifiedFromDefault && (
            <button
              type="button"
              onClick={() => setConfirmAction({ type: 'RESTORE', item: r })}
              title="Restaurar plantilla predeterminada"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          {!r.isSystem && (
            <button
              type="button"
              onClick={() => setConfirmAction({ type: 'DELETE', item: r })}
              title="Eliminar certificado personalizado"
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const addSignatureRow = () => {
    setSignatureItems((prev) => [
      ...prev,
      {
        source: 'SECRETARY',
        signatoryId: null,
        customRoleLabel: 'SECRETARIO(A) ACADÉMICO(A)',
        mode: 'DIGITAL_IMAGE',
        showDocumentNumber: false,
        showSubtitle: true,
      },
    ]);
  };

  const moveSignatureRow = (idx: number, dir: -1 | 1) => {
    setSignatureItems((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  if (loading && !workspace) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-xs text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
        Cargando plantillas editables de certificados...
      </div>
    );
  }

  if (!workspace) return null;

  return (
    <div className="space-y-5" data-tour="certificates-editor-root">
      {/* Barra de capacidades y cuota del plan vigente (Gobernanza SuperAdmin) */}
      {gov && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-900">
              Plan {gov.subscriptionPlan}
            </span>
            {gov.isOverridden && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-bold text-amber-900">
                Excepción SuperAdmin
              </span>
            )}
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                allowEditHtml ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
              }`}
            >
              HTML: {allowEditHtml ? 'Editable' : 'Solo lectura'}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                allowCustomCss ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
              }`}
            >
              CSS: {allowCustomCss ? 'Personalizable' : 'Institucional'}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                maxCustomCertificates === 0
                  ? 'bg-slate-200 text-slate-600'
                  : maxCustomCertificates === null || customCount < maxCustomCertificates
                    ? 'bg-indigo-100 text-indigo-800'
                    : 'bg-amber-100 text-amber-900'
              }`}
            >
              Personalizados:{' '}
              {maxCustomCertificates === 0
                ? 'No incluidos'
                : maxCustomCertificates === null
                  ? `${customCount} (Ilimitados)`
                  : `${customCount} / ${maxCustomCertificates}`}
            </span>
            <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10.5px] font-semibold text-slate-700">
              Lotes: {allowBatchEmission ? `Hasta ${maxBatchSize}` : 'Solo individual'}
            </span>
            <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10.5px] font-semibold text-slate-700">
              Firmantes: máx. {maxSignatories}
            </span>
          </div>

          {!gov.familyEditable && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800">
              <Lock className="h-3.5 w-3.5" />
              Edición restringida por SuperAdmin
            </span>
          )}
        </div>
      )}

      {/* Pestañas principales LIST / FORM a ancho completo */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <FileCode2 className="h-4 w-4 text-blue-700" />
              Editor de Plantillas de Certificados y Constancias
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Personaliza el contenido HTML/CSS de los <strong>5 certificados oficiales</strong> o
              crea nuevos certificados propios con variables dinámicas, inserción en 1 clic y vista
              previa en ventana modal.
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
                Firmas y Autoridades
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadWorkspace()}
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
                id: 'LIST',
                label: 'Plantillas de Certificados',
                icon: FileText,
                badgeCount: workspace.templates.length,
              },
              {
                id: 'FORM',
                label: editingId
                  ? `Editando: ${name || code}`
                  : 'Nuevo Certificado Personalizado',
                icon: editingId ? Pencil : Plus,
                hasError: Object.keys(formErrors).length > 0,
              },
            ]}
            activeTab={activeMainTab}
            onChange={(tabId) => {
              if (tabId === 'FORM' && activeMainTab === 'LIST') {
                if (canCreateCustom) {
                  startCreateNewTemplate();
                } else {
                  toast.warning(
                    'Creación de certificados limitada por plan',
                    maxCustomCertificates === 0
                      ? `Tu plan (${gov?.subscriptionPlan ?? 'STARTER'}) incluye los 5 certificados oficiales listos para emitir. Selecciona uno en el listado para previsualizarlo o configurarlo.`
                      : `Alcanzaste el tope de ${maxCustomCertificates} certificado(s) personalizado(s) de tu plan (${gov?.subscriptionPlan}).`,
                  );
                  if (workspace.templates[0]) {
                    populateFormFromTemplate(workspace.templates[0]);
                  }
                }
              } else {
                setActiveMainTab('LIST');
                setEditingId(null);
                setFormErrors({});
              }
            }}
          />
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB LIST: DIRECTORIO DE PLANTILLAS DE CERTIFICADOS                  */}
      {/* =================================================================== */}
      {activeMainTab === 'LIST' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <DataTable
            title="Plantillas de Certificados y Constancias"
            schoolName={schoolName}
            columns={listColumns}
            data={workspace.templates}
            getRowKey={(r) => r.id}
            searchPlaceholder="Buscar por nombre, código o descripción..."
            emptyMessage="No hay plantillas de certificados configuradas."
            exportFilename="plantillas_certificados"
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB FORM: EDITOR DE CÓDIGO + VARIABLES + VISTA PREVIA               */}
      {/* =================================================================== */}
      {activeMainTab === 'FORM' && (
        <div className="space-y-4">
          {/* Cabecera de identificación del certificado */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="grid gap-4 md:grid-cols-12">
              <div className="md:col-span-4">
                <FormField label="Nombre del Certificado" required error={formErrors.name}>
                  <input
                    type="text"
                    disabled={!canSaveExistingSettings}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setFormErrors((prev) => ({ ...prev, name: '' }));
                    }}
                    placeholder="Ej. Constancia de Buena Conducta"
                    className={fieldInputClass(Boolean(formErrors.name))}
                  />
                </FormField>
              </div>
              <div className="md:col-span-3">
                <FormField
                  label="Código único"
                  required
                  error={formErrors.code}
                  hint={editingId ? 'Inmutable tras creación' : 'Solo MAYÚSCULAS y _'}
                >
                  <input
                    type="text"
                    disabled={!canCreateCustom || Boolean(editingId)}
                    value={code}
                    onChange={(e) => {
                      setCode(
                        e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9_]/g, '_')
                          .slice(0, 64),
                      );
                      setFormErrors((prev) => ({ ...prev, code: '' }));
                    }}
                    placeholder="CONSTANCIA_CONDUCTA"
                    className={`${fieldInputClass(Boolean(formErrors.code))} font-mono`}
                  />
                </FormField>
              </div>
              <div className="md:col-span-5">
                <FormField label="Descripción corta (visible en Informes)">
                  <input
                    type="text"
                    disabled={!canSaveExistingSettings}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Explica brevemente cuándo y para qué se expide este certificado..."
                    className={fieldInputClass(false)}
                  />
                </FormField>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                Plantilla activa y disponible para emitir certificados
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openPreviewModal('PDF', null)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-800 shadow-2xs transition hover:bg-blue-100"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Vista Previa
                </button>
                {editingId && editingIsSystem && editingHasRestore && (
                  <button
                    type="button"
                    onClick={() => {
                      const item = workspace.templates.find((t) => t.id === editingId);
                      if (item) setConfirmAction({ type: 'RESTORE', item });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restaurar original
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveMainTab('LIST');
                    setEditingId(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                  Volver
                </button>
                {(editingId ? canSaveExistingSettings : canCreateCustom) && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {saving ? 'Guardando...' : editingId ? 'Guardar cambios' : 'Crear certificado'}
                  </button>
                )}
              </div>
            </div>

            {/* Sub-pestañas internas */}
            <div className="mt-4">
              <FormTabs
                tabs={[
                  {
                    id: 'HTML',
                    label: 'Editor HTML',
                    icon: Code2,
                    hasError: Boolean(formErrors.htmlTemplate),
                  },
                  {
                    id: 'CSS',
                    label: 'Estilos CSS (Opcional)',
                    icon: Palette,
                  },
                  {
                    id: 'SETTINGS',
                    label: 'Encabezado, Pie, Firmas y Reglas',
                    icon: SlidersHorizontal,
                  },
                ]}
                activeTab={activeFormTab}
                onChange={(id) =>
                  setActiveFormTab(id as 'HTML' | 'CSS' | 'SETTINGS')
                }
              />
            </div>
          </div>

          {/* --------------------------------------------------------------- */}
          {/* SUB-TAB 1: EDITOR HTML A ANCHO COMPLETO + PANEL DE VARIABLES    */}
          {/* --------------------------------------------------------------- */}
          {activeFormTab === 'HTML' && (
            <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-12">
              {/* Editor HTML (CodeMirror 6 + barra de herramientas HTML) */}
              <div className="space-y-2.5 lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Code2 className="h-4 w-4 text-blue-700" />
                      Editor de Código HTML
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Escribe <code className="rounded bg-slate-100 px-1 font-semibold">{'<'}</code>{' '}
                      para etiquetas HTML o{' '}
                      <code className="rounded bg-slate-100 px-1 font-semibold">{'{{'}</code> para
                      variables
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => openPreviewModal('PDF', null)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Vista Previa
                  </button>
                </div>

                {previewWarnings.length > 0 && (
                  <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs">
                    {previewWarnings.map((w, idx) => (
                      <div
                        key={idx}
                        className={`flex items-start gap-2 ${
                          w.severity === 'error' ? 'font-bold text-red-700' : 'text-amber-900'
                        }`}
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{w.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                {!allowEditHtml && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div>
                      <p className="font-bold">Código HTML en modo solo lectura</p>
                      <p className="mt-0.5 text-amber-900">
                        {gov?.familyEditable === false
                          ? 'La edición del código HTML de certificados está bloqueada por SuperAdmin.'
                          : `Tu plan (${gov?.subscriptionPlan ?? 'STARTER'}) incluye los 5 certificados oficiales listos para emitir. Actualiza a STANDARD para personalizar el código HTML o crear certificados propios; aún puedes ajustar reglas y firmas en la pestaña de Configuración.`}
                      </p>
                    </div>
                  </div>
                )}

                <CertificateCodeEditor
                  ref={htmlEditorRef}
                  value={htmlTemplate}
                  onChange={setHtmlTemplate}
                  language="html"
                  variables={workspace.variables}
                  readOnly={!allowEditHtml}
                  minHeight="520px"
                  maxHeight="680px"
                />

                {formErrors.htmlTemplate && (
                  <p className="text-xs font-semibold text-red-600">{formErrors.htmlTemplate}</p>
                )}
              </div>

              {/* Panel lateral de Variables y Snippets */}
              <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 lg:col-span-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex rounded-lg bg-slate-200/70 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setSidePanelTab('VARIABLES')}
                      className={`rounded-md px-2.5 py-1 transition ${
                        sidePanelTab === 'VARIABLES'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Variables ({filteredVariables.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSidePanelTab('SNIPPETS')}
                      className={`rounded-md px-2.5 py-1 transition ${
                        sidePanelTab === 'SNIPPETS'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Bloques ({filteredSnippets.length})
                    </button>
                  </div>

                  {lastInsertedToken && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                      <Check className="h-3 w-3" />
                      Insertado
                    </span>
                  )}
                </div>

                <div className="mt-2.5 space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={varSearch}
                      onChange={(e) => setVarSearch(e.target.value)}
                      placeholder="Buscar variable o bloque..."
                      className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <SearchableSelect
                    value={varCategory}
                    onChange={(e) => setVarCategory(e.target.value)}
                    className={fieldInputClass(false)}
                  >
                    <option value="ALL">Todas las categorías</option>
                    {Object.entries(workspace.variableCategoryLabels).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </SearchableSelect>
                </div>

                <p className="mt-2 text-[10.5px] text-slate-500">
                  Haz clic en cualquier variable o bloque para insertarlo en el cursor del editor
                  HTML.
                </p>

                <div className="mt-2 max-h-[520px] flex-1 space-y-1.5 overflow-y-auto pr-1">
                  {sidePanelTab === 'VARIABLES' ? (
                    filteredVariables.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                        Sin variables coincidentes.
                      </div>
                    ) : (
                      filteredVariables.map((v) => (
                        <button
                          key={`${v.category}_${v.token}`}
                          type="button"
                          disabled={!allowEditHtml}
                          onClick={() => handleInsertIntoEditor(v.token, v.label)}
                          className="group block w-full rounded-lg border border-slate-200 bg-white p-2 text-left transition hover:border-blue-400 hover:bg-blue-50/50 disabled:opacity-60"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <code className="truncate font-mono text-[11px] font-bold text-blue-800 group-hover:text-blue-900">
                              {v.token}
                            </code>
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600">
                              + Insertar
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] font-semibold text-slate-800">
                            {v.label}
                          </div>
                          <div className="text-[10.5px] leading-snug text-slate-500">
                            {v.description}
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-slate-400">
                            Ej: {v.example}
                          </div>
                        </button>
                      ))
                    )
                  ) : filteredSnippets.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                      Sin bloques coincidentes.
                    </div>
                  ) : (
                    filteredSnippets.map((s) => (
                      <button
                        key={s.code}
                        type="button"
                        disabled={!allowEditHtml}
                        onClick={() => handleInsertIntoEditor(`\n${s.html}\n`, s.name)}
                        className="group block w-full rounded-lg border border-indigo-200 bg-white p-2.5 text-left transition hover:border-indigo-400 hover:bg-indigo-50/50 disabled:opacity-60"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                            <Blocks className="h-3.5 w-3.5 text-indigo-600" />
                            {s.name}
                          </span>
                          <span className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-800">
                            + Bloque
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-slate-600">
                          {s.description}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* SUB-TAB 2: EDITOR CSS OPCIONAL                                  */}
          {/* --------------------------------------------------------------- */}
          {activeFormTab === 'CSS' && (
            <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-12">
              <div className="space-y-2 lg:col-span-8">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Palette className="h-4 w-4 text-blue-700" />
                    Hoja de Estilos CSS del Certificado
                  </span>
                  <button
                    type="button"
                    onClick={() => openPreviewModal('PDF', null)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Vista Previa
                  </button>
                </div>
                {!allowCustomCss && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div>
                      <p className="font-bold">Estilos CSS institucionales (solo lectura)</p>
                      <p className="mt-0.5 text-amber-900">
                        La personalización libre de CSS por certificado está disponible desde el
                        plan <strong>PREMIUM</strong> (plan actual:{' '}
                        <strong>{gov?.subscriptionPlan ?? 'STANDARD'}</strong>) o mediante excepción
                        en SuperAdmin.
                      </p>
                    </div>
                  </div>
                )}
                <CertificateCodeEditor
                  ref={cssEditorRef}
                  value={cssTemplate}
                  onChange={setCssTemplate}
                  language="css"
                  readOnly={!allowCustomCss}
                  minHeight="480px"
                  maxHeight="640px"
                />
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs lg:col-span-4">
                <h4 className="font-bold text-slate-900">Clases CSS disponibles</h4>
                <p className="text-slate-600">
                  Puedes usar las variables corporativas <code>var(--brand-primary)</code>,{' '}
                  <code>var(--brand-secondary)</code> y <code>var(--brand-accent)</code> o ajustar
                  estas clases base:
                </p>
                <ul className="space-y-1.5 font-mono text-[11px] text-slate-700">
                  <li><code>.cert-authority-intro</code> — Encabezado EL RECTOR DE LA ...</li>
                  <li><code>.cert-title-main</code> — Título central (CERTIFICA / HACE CONSTAR)</li>
                  <li><code>.cert-consecutive-line</code> — Línea derecha Nro: consecutivo</li>
                  <li><code>.cert-paragraph</code> — Párrafos del cuerpo justificados</li>
                  <li><code>.cert-meta-list</code> — Bloque ICFES / Carácter / Calendario</li>
                  <li><code>.cert-table</code> — Tablas de notas, años anteriores e IHS</li>
                  <li><code>.cert-recovery-row</code> — Fila de observaciones de recuperación</li>
                  <li><code>.cert-scale-strip</code> — Franja de escala de valoración</li>
                  <li><code>.cert-obs-box</code> — Caja de observaciones adicionales</li>
                  <li><code>.cert-double-frame</code> — Marco doble institucional</li>
                </ul>
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  Por seguridad, las reglas <code>@import</code> y URLs HTTP externas son removidas
                  automáticamente.
                </p>
              </div>
            </div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* SUB-TAB 3: ENCABEZADO, PIE, FIRMAS Y REGLAS                     */}
          {/* --------------------------------------------------------------- */}
          {activeFormTab === 'SETTINGS' && (
            <div className="space-y-5">
              {/* Hoja, encabezado y pie */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <LayoutTemplate className="h-4 w-4 text-blue-700" />
                  Hoja, Encabezado y Pie de Página
                </h4>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <FormField
                    label="Encabezado"
                    hint={
                      !allowCustomHeaderFooter
                        ? 'Presets propios disponibles desde plan PREMIUM.'
                        : undefined
                    }
                  >
                    <SearchableSelect
                      disabled={!allowCustomHeaderFooter}
                      value={headerMode}
                      onChange={(e) =>
                        setHeaderMode(e.target.value as TemplateHeaderFooterMode)
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="INHERIT_DEFAULT">Heredar del colegio</option>
                      {allowCustomHeaderFooter && (
                        <option value="CUSTOM_PRESET">Personalizar preset</option>
                      )}
                      <option value="NONE">Sin encabezado</option>
                    </SearchableSelect>
                  </FormField>

                  {allowCustomHeaderFooter && headerMode === 'CUSTOM_PRESET' && (
                    <FormField label="Preset de Encabezado">
                      <SearchableSelect
                        disabled={!allowCustomHeaderFooter}
                        value={headerPresetCode}
                        onChange={(e) =>
                          setHeaderPresetCode(e.target.value as HeaderPresetCode)
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="">— Predeterminado —</option>
                        {workspace.catalogs.headerPresets.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                  )}

                  <FormField
                    label="Pie de Página y QR"
                    hint={
                      !allowCustomHeaderFooter
                        ? 'Presets propios disponibles desde plan PREMIUM.'
                        : undefined
                    }
                  >
                    <SearchableSelect
                      disabled={!allowCustomHeaderFooter}
                      value={footerMode}
                      onChange={(e) =>
                        setFooterMode(e.target.value as TemplateHeaderFooterMode)
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="INHERIT_DEFAULT">Heredar del colegio</option>
                      {allowCustomHeaderFooter && (
                        <option value="CUSTOM_PRESET">Personalizar preset</option>
                      )}
                      <option value="NONE">Sin pie / Sin QR</option>
                    </SearchableSelect>
                  </FormField>

                  {allowCustomHeaderFooter && footerMode === 'CUSTOM_PRESET' && (
                    <FormField label="Preset de Pie">
                      <SearchableSelect
                        disabled={!allowCustomHeaderFooter}
                        value={footerPresetCode}
                        onChange={(e) =>
                          setFooterPresetCode(e.target.value as FooterPresetCode)
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="">— Predeterminado —</option>
                        {workspace.catalogs.footerPresets.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                  )}

                  <FormField label="Tamaño de Hoja">
                    <SearchableSelect
                      value={pageFormat}
                      onChange={(e) =>
                        setPageFormat(e.target.value as 'INHERIT' | PdfPageFormatCode)
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="LETTER">Carta (Letter)</option>
                      <option value="LEGAL">Oficio (Legal)</option>
                      <option value="A4">A4</option>
                      <option value="INHERIT">Heredar del colegio</option>
                    </SearchableSelect>
                  </FormField>

                  <FormField label="Orientación">
                    <SearchableSelect
                      value={orientation}
                      onChange={(e) =>
                        setOrientation(e.target.value as PdfOrientationCode)
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="PORTRAIT">Vertical (Portrait)</option>
                      <option value="LANDSCAPE">Horizontal (Landscape)</option>
                    </SearchableSelect>
                  </FormField>
                </div>
              </div>

              {/* Ajustes de impresión, auto-ajuste a 1 hoja y espacios manuales (guardados en plantilla) */}
              <CertificatePrintSettingsPanel
                value={activeEditorPrintLayout}
                onChange={(next) =>
                  setOptions((prev) => ({
                    ...prev,
                    printLayout: next,
                  }))
                }
                pageFormat={pageFormat}
                onPageFormatChange={(next) => setPageFormat(next)}
                onReset={() => {
                  setPageFormat('LETTER');
                  setOptions((prev) => ({
                    ...prev,
                    printLayout: { ...DEFAULT_CERTIFICATE_PRINT_LAYOUT },
                  }));
                }}
              />

              {/* Reglas, marco y campos contextuales */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <Settings2 className="h-4 w-4 text-blue-700" />
                  Marco, Reglas de Emisión y Datos Contextuales
                </h4>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    {
                      key: 'showDoubleBorder',
                      label: 'Marco solemne doble alrededor de la hoja',
                    },
                    {
                      key: 'showApprovalDecreeBlock',
                      label: 'Mostrar párrafo de Decreto / Resolución bajo encabezado',
                    },
                    {
                      key: 'showDecree2150Note',
                      label: 'Mostrar nota legal de firma mecánica (Decreto 2150)',
                    },
                    {
                      key: 'fallbackToEnrollmentIfWithdrawn',
                      label: 'Si el estudiante está RETIRADO, redirigir a Constancia de Matrícula',
                    },
                    {
                      key: 'enableGradesData',
                      label: 'Mostrar opciones de notas / columna NOTA al emitir',
                    },
                    {
                      key: 'enablePreviousYearsData',
                      label: 'Mostrar filtro de años anteriores al emitir',
                    },
                    {
                      key: 'enableHourlyIntensityData',
                      label: 'Mostrar opción de semanas lectivas (Intensidad Horaria)',
                    },
                    {
                      key: 'enableUniversityFields',
                      label: 'Habilitar campos de Universidad y Valor de Matrícula al emitir',
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(options[item.key as keyof CertificateTemplateOptionsDto])}
                        onChange={(e) =>
                          setOptions((prev) => ({
                            ...prev,
                            [item.key]: e.target.checked,
                          }))
                        }
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                      <span className="font-medium">{item.label}</span>
                    </label>
                  ))}
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <FormField label="Columna NOTA predeterminada">
                    <SearchableSelect
                      value={options.showNumericScoreColumnMode}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          showNumericScoreColumnMode: e.target.value as CertificateNumericScoreMode,
                        }))
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="AUTO">Automático según nivel/SIEE</option>
                      <option value="ALWAYS">Mostrar siempre</option>
                      <option value="NEVER">Ocultar (Solo Escala Nacional)</option>
                    </SearchableSelect>
                  </FormField>

                  <FormField label="Filtro Años Anteriores">
                    <SearchableSelect
                      value={options.previousYearsStatusFilter}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          previousYearsStatusFilter: e.target
                            .value as CertificatePreviousYearsFilter,
                        }))
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="PROMOTED_ONLY">Solo Promovidos y Graduados</option>
                      <option value="ALL_EXCEPT_CANCELLED">Todos los cursados (sin cancelados)</option>
                    </SearchableSelect>
                  </FormField>

                  <FormField label="Semanas lectivas / año">
                    <input
                      type="number"
                      min={1}
                      max={52}
                      value={options.weeksPerYear}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          weeksPerYear: Math.max(1, Math.min(52, Number(e.target.value) || 40)),
                        }))
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <FormField label="Ciudad de expedición (opcional)">
                    <input
                      type="text"
                      value={options.cityExpedition ?? ''}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          cityExpedition: e.target.value || null,
                        }))
                      }
                      placeholder={workspace.schoolDefaults.cityName || 'Usar ciudad del colegio'}
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                </div>

                {options.showDecree2150Note && (
                  <div className="mt-4">
                    <FormField label="Texto de nota legal bajo las firmas (Decreto 2150)">
                      <input
                        type="text"
                        value={options.decree2150NoteText}
                        onChange={(e) =>
                          setOptions((prev) => ({ ...prev, decree2150NoteText: e.target.value }))
                        }
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                )}
              </div>

              {/* Bloque dinámico de firmas */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                    <PenTool className="h-4 w-4 text-blue-700" />
                    Firmas del Certificado ({signatureItems.length} / {maxSignatories} máx. del plan)
                  </h4>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={signaturesEnabled}
                        onChange={(e) => setSignaturesEnabled(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                      Incluir bloque de firmas
                    </label>
                    <div className="w-40">
                      <SearchableSelect
                        disabled={!signaturesEnabled}
                        value={signaturesLayout}
                        onChange={(e) =>
                          setSignaturesLayout(e.target.value as SignatureLayoutMode)
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="AUTO">Columnas automáticas</option>
                        <option value="2">2 columnas</option>
                        <option value="3">3 columnas</option>
                        <option value="4">4 columnas</option>
                      </SearchableSelect>
                    </div>
                    {signaturesEnabled && (
                      <button
                        type="button"
                        disabled={signatureItems.length >= maxSignatories}
                        onClick={addSignatureRow}
                        title={
                          signatureItems.length >= maxSignatories
                            ? `Tu plan (${gov?.subscriptionPlan ?? 'STANDARD'}) permite hasta ${maxSignatories} firmantes`
                            : 'Agregar firmante'
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Agregar firmante
                      </button>
                    )}
                  </div>
                </div>

                {!allowCustomBankSignatories && (
                  <p className="mt-2 text-[11px] text-amber-800">
                    Tu plan (<strong>{gov?.subscriptionPlan ?? 'STARTER'}</strong>) incluye firmas
                    de Rectoría y Secretaría. Los firmantes del banco personalizado están
                    disponibles desde el plan <strong>STANDARD</strong>.
                  </p>
                )}

                {signaturesEnabled && (
                  <div className="mt-4 space-y-3">
                    {signatureItems.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                        Sin firmantes configurados. Pulsa <strong>Agregar firmante</strong> para
                        añadir Rectoría, Secretaría o un firmante personalizado.
                      </div>
                    ) : (
                      signatureItems.map((sig, idx) => (
                        <div
                          key={idx}
                          className="grid items-end gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 md:grid-cols-12"
                        >
                          <div className="md:col-span-3">
                            <FormField label="Autoridad / Origen">
                              <SearchableSelect
                                value={sig.source}
                                onChange={(e) => {
                                  const nextSrc = e.target.value as SignatureSourceType;
                                  const meta = workspace.catalogs.signatureSources.find(
                                    (s) => s.code === nextSrc,
                                  );
                                  setSignatureItems((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            source: nextSrc,
                                            customRoleLabel: meta?.defaultRoleLabel ?? item.customRoleLabel,
                                            mode: meta?.defaultMode ?? item.mode,
                                          }
                                        : item,
                                    ),
                                  );
                                }}
                                className={fieldInputClass(false)}
                              >
                                {workspace.catalogs.signatureSources
                                  .filter(
                                    (s) =>
                                      allowCustomBankSignatories || s.code !== 'CUSTOM_SIGNATORY',
                                  )
                                  .map((s) => (
                                    <option key={s.code} value={s.code}>
                                      {s.label}
                                    </option>
                                  ))}
                              </SearchableSelect>
                            </FormField>
                          </div>

                          {sig.source === 'CUSTOM_SIGNATORY' && allowCustomBankSignatories && (
                            <div className="md:col-span-3">
                              <FormField label="Firmante del Banco">
                                <SearchableSelect
                                  value={sig.signatoryId ?? ''}
                                  onChange={(e) =>
                                    setSignatureItems((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, signatoryId: e.target.value || null }
                                          : item,
                                      ),
                                    )
                                  }
                                  className={fieldInputClass(false)}
                                >
                                  <option value="">— Selecciona firmante —</option>
                                  {workspace.catalogs.customSignatories.map((cs) => (
                                    <option key={cs.id} value={cs.id}>
                                      {cs.fullName} ({cs.roleTitle})
                                    </option>
                                  ))}
                                </SearchableSelect>
                              </FormField>
                            </div>
                          )}

                          <div
                            className={
                              sig.source === 'CUSTOM_SIGNATORY' && allowCustomBankSignatories
                                ? 'md:col-span-2'
                                : 'md:col-span-4'
                            }
                          >
                            <FormField label="Etiqueta de cargo">
                              <input
                                type="text"
                                value={sig.customRoleLabel ?? ''}
                                onChange={(e) =>
                                  setSignatureItems((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, customRoleLabel: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                                className={fieldInputClass(false)}
                              />
                            </FormField>
                          </div>

                          <div className="md:col-span-2">
                            <FormField label="Modo">
                              <SearchableSelect
                                value={sig.mode}
                                onChange={(e) =>
                                  setSignatureItems((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, mode: e.target.value as SignatureRenderMode }
                                        : item,
                                    ),
                                  )
                                }
                                className={fieldInputClass(false)}
                              >
                                <option value="DIGITAL_IMAGE">Firma digital PNG</option>
                                <option value="HANDWRITTEN_LINE">Línea manuscrita</option>
                              </SearchableSelect>
                            </FormField>
                          </div>

                          <div className="flex items-center justify-end gap-1 md:col-span-2">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveSignatureRow(idx, -1)}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                              title="Subir"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === signatureItems.length - 1}
                              onClick={() => moveSignatureRow(idx, 1)}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                              title="Bajar"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setSignatureItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
                              title="Quitar firmante"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal breve de confirmación (restaurar / eliminar) */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              {confirmAction.type === 'RESTORE' ? (
                <>
                  <RotateCcw className="h-4 w-4 text-amber-600" />
                  Restaurar plantilla predeterminada
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4 text-red-600" />
                  Eliminar certificado personalizado
                </>
              )}
            </h4>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              {confirmAction.type === 'RESTORE' ? (
                <>
                  ¿Deseas restablecer <strong>{confirmAction.item.name}</strong> a su contenido HTML,
                  CSS y configuración oficial predeterminada? Se perderán las modificaciones
                  manuales actuales de esta plantilla.
                </>
              ) : (
                <>
                  ¿Seguro que deseas eliminar la plantilla personalizada{' '}
                  <strong>{confirmAction.item.name}</strong> (<code>{confirmAction.item.code}</code>
                  )? Los certificados ya emitidos en el historial conservarán su validez QR.
                </>
              )}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={executingConfirm}
                onClick={() => setConfirmAction(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={executingConfirm}
                onClick={() => void handleConfirmExecute()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white ${
                  confirmAction.type === 'RESTORE'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {executingConfirm && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {confirmAction.type === 'RESTORE' ? 'Sí, restaurar' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ventana Modal de Vista Previa (HTML instantáneo + PDF Real Chromium) */}
      {previewModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-3 backdrop-blur-xs sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={`Vista Previa — ${previewTargetTemplate?.name || name || 'Certificado'}`}
        >
          <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            {/* Cabecera del modal */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-slate-900">
                  Vista Previa — {previewTargetTemplate?.name || name || 'Nuevo Certificado'}
                </h3>
                <p className="truncate text-[11px] text-slate-500">
                  Simulación segura sin consumir consecutivo ni registrar en historial de documentos
                  emitidos.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Selector de modo: PDF Real (predeterminado) vs HTML */}
                <div className="flex rounded-lg bg-slate-200/80 p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewModalTab('PDF');
                      if (!pdfBlobUrl && !pdfLoading) void fetchModalPdfPreview();
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 transition ${
                      previewModalTab === 'PDF'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    PDF Real
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewModalTab('HTML');
                      if (!previewHtml && !loadingPreviewHtml) void fetchModalHtmlPreview();
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 transition ${
                      previewModalTab === 'HTML'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Vista HTML
                  </button>
                </div>

                {previewModalTab === 'PDF' && pdfBlobUrl && (
                  <a
                    href={pdfBlobUrl}
                    download={pdfFilename}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:opacity-90"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar PDF
                  </a>
                )}

                <button
                  type="button"
                  onClick={closePreviewModal}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                  Cerrar
                </button>
              </div>
            </div>

            {/* Barra de fuente de datos y parámetros de prueba dentro del modal */}
            <div className="border-b border-slate-200 bg-white px-5 py-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-52">
                  <FormField label="Datos de prueba">
                    <SearchableSelect
                      value={previewDataSource}
                      onChange={(e) =>
                        setPreviewDataSource(e.target.value as 'SAMPLE' | 'REAL')
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="SAMPLE">Datos de ejemplo</option>
                      <option value="REAL">Estudiante real del colegio</option>
                    </SearchableSelect>
                  </FormField>
                </div>

                {previewDataSource === 'REAL' && (
                  <>
                    <div className="w-44">
                      <FormField label="Año Lectivo">
                        <SearchableSelect
                          value={previewYearId}
                          onChange={(e) => setPreviewYearId(e.target.value)}
                          className={fieldInputClass(false)}
                        >
                          {years.map((y) => (
                            <option key={y.id} value={y.id}>
                              {y.name} ({y.status})
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                    </div>
                    <div className="min-w-[240px] flex-1">
                      <FormField
                        label={`Estudiante ${loadingPreviewStudents ? '(cargando...)' : `(${previewStudents.length})`}`}
                        icon={UserCheck}
                      >
                        <SearchableSelect
                          value={previewEnrollmentId}
                          onChange={(e) => setPreviewEnrollmentId(e.target.value)}
                          className={fieldInputClass(false)}
                        >
                          {previewStudents.length === 0 && (
                            <option value="">— Sin estudiantes —</option>
                          )}
                          {previewStudents.map((st) => (
                            <option key={st.enrollmentId} value={st.enrollmentId}>
                              {st.student.fullName} ({st.student.documentNumber}) · {st.groupLabel}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                    </div>
                  </>
                )}

                {(previewTargetTemplate?.optionsJson.enableUniversityFields ??
                  options.enableUniversityFields) && (
                  <>
                    <div className="w-52">
                      <FormField label="Universidad (prueba)">
                        <input
                          type="text"
                          value={previewUniversity}
                          onChange={(e) => setPreviewUniversity(e.target.value)}
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>
                    <div className="w-36">
                      <FormField label="Valor (0 = gratis)">
                        <input
                          type="number"
                          min={0}
                          step={10000}
                          value={previewTuition}
                          onChange={(e) => setPreviewTuition(e.target.value)}
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>
                  </>
                )}

                {(previewTargetTemplate?.optionsJson.enableGradesData ??
                  options.enableGradesData) && (
                  <div className="w-44">
                    <FormField label="Columna NOTA">
                      <SearchableSelect
                        value={previewScoreMode}
                        onChange={(e) =>
                          setPreviewScoreMode(e.target.value as CertificateNumericScoreMode)
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="AUTO">Automático según nivel</option>
                        <option value="ALWAYS">Mostrar siempre</option>
                        <option value="NEVER">Solo Escala Nacional</option>
                      </SearchableSelect>
                    </FormField>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setPreviewPrintPanelOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                    previewPrintPanelOpen
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Ajustes de impresión y espacios
                </button>

                <button
                  type="button"
                  disabled={loadingPreviewHtml || pdfLoading}
                  onClick={() => {
                    if (previewModalTab === 'PDF') {
                      void fetchModalPdfPreview();
                    } else {
                      void fetchModalHtmlPreview();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      loadingPreviewHtml || pdfLoading ? 'animate-spin' : ''
                    }`}
                  />
                  Actualizar
                </button>
              </div>

              {previewPrintPanelOpen && (
                <div className="mt-3">
                  <CertificatePrintSettingsPanel
                    compact
                    value={
                      previewTargetTemplate ? previewListPrintLayout : activeEditorPrintLayout
                    }
                    onChange={(next) => {
                      if (previewTargetTemplate) {
                        setPreviewListPrintLayout(next);
                      } else {
                        setOptions((prev) => ({ ...prev, printLayout: next }));
                      }
                    }}
                    pageFormat={previewTargetTemplate ? previewListPageFormat : pageFormat}
                    onPageFormatChange={(next) => {
                      if (previewTargetTemplate) {
                        setPreviewListPageFormat(next);
                      } else {
                        setPageFormat(next);
                      }
                    }}
                    onReset={() => {
                      const resetVal = { ...DEFAULT_CERTIFICATE_PRINT_LAYOUT };
                      if (previewTargetTemplate) {
                        setPreviewListPrintLayout(resetVal);
                        setPreviewListPageFormat('LETTER');
                      } else {
                        setOptions((prev) => ({ ...prev, printLayout: resetVal }));
                        setPageFormat('LETTER');
                      }
                    }}
                    onApplyPreview={() => {
                      if (previewModalTab === 'PDF') {
                        void fetchModalPdfPreview();
                      } else {
                        void fetchModalHtmlPreview();
                      }
                    }}
                    applyingPreview={loadingPreviewHtml || pdfLoading}
                    onSaveToTemplate={
                      previewTargetTemplate || editingId
                        ? () => void handleSavePrintLayoutFromPreview()
                        : undefined
                    }
                    savingToTemplate={savingPreviewPrintLayout}
                    saveLabel="Guardar en plantilla"
                  />
                </div>
              )}

              {previewWarnings.length > 0 && (
                <div className="mt-2.5 space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs">
                  {previewWarnings.map((w, idx) => (
                    <div
                      key={idx}
                      className={`flex items-start gap-2 ${
                        w.severity === 'error' ? 'font-bold text-red-700' : 'text-amber-900'
                      }`}
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{w.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Área del documento renderizado */}
            <div className="flex-1 bg-slate-100">
              {previewModalTab === 'HTML' ? (
                loadingPreviewHtml ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-600">
                    <Loader2 className="h-7 w-7 animate-spin text-blue-700" />
                    Generando vista previa HTML del certificado...
                  </div>
                ) : previewHtml ? (
                  <iframe
                    srcDoc={previewHtml}
                    sandbox=""
                    title="Vista previa HTML del certificado"
                    className="h-full w-full border-0 bg-white"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-slate-500">
                    Pulsa Actualizar para visualizar el certificado.
                  </div>
                )
              ) : pdfLoading ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-600">
                  <Loader2 className="h-7 w-7 animate-spin text-blue-700" />
                  Renderizando vista previa PDF real con Chromium...
                </div>
              ) : pdfBlobUrl ? (
                <iframe
                  src={pdfBlobUrl}
                  title="Vista previa PDF real del certificado"
                  className="h-full w-full border-0 bg-white"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-slate-500">
                  Pulsa Actualizar para generar el PDF real.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
