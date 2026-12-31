'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  Ban,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Code2,
  Download,
  ExternalLink,
  Eye,
  FileBadge2,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
  Loader2,
  Lock,
  Palette,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_CERTIFICATE_PRINT_LAYOUT,
  evaluateCertificateEnrollmentEligibility,
  type CertificateNumericScoreMode,
  type CertificatePreviousYearsFilter,
  type CertificatePrintLayoutSettings,
  type DocumentKindCode,
  type PdfPageFormatCode,
} from '@cincod/shared-types';
import {
  compareSimatGroups,
  formatAcademicGroupLabel,
} from '@cincod/shared-validation';
import { DataTable } from '@/components/ui/data-table';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import {
  SearchableSelect,
  type SearchableSelectOption,
} from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { deriveAcademicCascade } from '@/lib/academic-cascade';
import { apiDownloadBlob, apiFetch } from '@/lib/api';
import {
  CertificateStudentCaptureModal,
  type LiveStudentSearchItem,
  type LookedUpCertificateEnrollment,
  type StudentCertificateLookupResponse,
} from './certificate-student-capture-modal';
import { CertificatePrintSettingsPanel } from './certificate-print-settings-panel';
import type {
  CertificateTemplateItem,
  CertificateWorkspaceGovernance,
} from './certificate-templates-editor';
import {
  DocumentTemplateStudio,
  type DocumentTemplateStudioTabKey,
} from './document-template-studio';
import {
  PdfPreviewModal,
  triggerBlobDownload,
  type PdfPreviewTarget,
} from './pdf-preview-modal';
import {
  type DocumentPickerEnrollmentItem,
  type DocumentsWorkspaceResponse,
  type GeneratedDocumentResult,
  type IssuedDocumentItem,
} from './types';

export type DocumentsTabKey =
  | 'REPORT_CARDS'
  | 'CERTIFICATES'
  | 'ROSTERS'
  | 'HISTORY'
  | 'TEMPLATES';

interface DocumentsPdfManagerProps {
  token: string;
  schoolName?: string;
  roleMode: 'ADMIN' | 'TEACHER';
  initialTab?: DocumentsTabKey;
  initialDocumentKind?: DocumentKindCode | null;
  initialCertificateCode?: string | null;
  initialStudioTab?: DocumentTemplateStudioTabKey;
  singleView?: boolean;
  hideHeader?: boolean;
  initialGroupId?: string;
  initialSubjectId?: string;
  onNavigateToInstitution?: () => void;
  onNavigateToSignatures?: () => void;
  onOpenCertificateEditor?: (code?: string) => void;
  onCertificatesChanged?: () => void;
}

const DOC_KIND_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todos los tipos' },
  { value: 'FICHA_MATRICULA', label: 'Ficha de Matrícula' },
  { value: 'BOLETIN_PERIODO', label: 'Boletín 5D por Periodo' },
  { value: 'BOLETIN_ANUAL', label: 'Informe Final Anual 5D' },
  { value: 'CERTIFICADO_PROMOCION', label: 'Certificado de Promoción' },
  { value: 'CONSTANCIA_MATRICULA', label: 'Constancia de Matrícula' },
  { value: 'CONSTANCIA_ANIOS_ANTERIORES', label: 'Constancia Años Anteriores' },
  { value: 'CONSTANCIA_INTENSIDAD_HORARIA', label: 'Constancia Intensidad Horaria' },
  { value: 'CERTIFICADO_UNIVERSIDAD', label: 'Certificado Universidad' },
  { value: 'CERTIFICADO_PERSONALIZADO', label: 'Certificados Personalizados' },
  { value: 'PLANILLA_NOTAS', label: 'Planilla de Calificaciones 5D' },
  { value: 'PLANILLA_ASISTENCIA', label: 'Planilla de Asistencia' },
  { value: 'LISTA_ESTUDIANTES', label: 'Lista de Estudiantes' },
];

export function DocumentsPdfManager({
  token,
  schoolName,
  roleMode,
  initialTab,
  initialDocumentKind = null,
  initialCertificateCode = null,
  initialStudioTab = 'FORMATS',
  singleView = false,
  hideHeader = false,
  initialGroupId,
  initialSubjectId,
  onNavigateToInstitution,
  onNavigateToSignatures,
  onOpenCertificateEditor,
  onCertificatesChanged,
}: DocumentsPdfManagerProps) {
  const toast = useToast();

  const defaultTab: DocumentsTabKey =
    roleMode === 'TEACHER'
      ? initialTab === 'HISTORY'
        ? 'HISTORY'
        : 'ROSTERS'
      : initialTab ?? 'REPORT_CARDS';

  const [activeTab, setActiveTab] = useState<DocumentsTabKey>(defaultTab);
  const [loading, setLoading] = useState(true);
  const [workspace, setWorkspace] = useState<DocumentsWorkspaceResponse | null>(null);

  // Estado compartido de filtros en cascada (Año => Sede => Jornada => Grado => Grupo)
  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedCampusId, setSelectedCampusId] = useState('');
  const [selectedShiftId, setSelectedShiftId] = useState('');
  const [selectedGradeId, setSelectedGradeId] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState(initialGroupId ?? '');
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState(initialSubjectId ?? '');
  const [selectedPackageCode, setSelectedPackageCode] = useState('');

  // Picker de estudiantes (para boletines individuales y certificados)
  const [pickerStudents, setPickerStudents] = useState<DocumentPickerEnrollmentItem[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);

  // Formulario Boletines 5D
  const [reportKind, setReportKind] = useState<'BOLETIN_PERIODO' | 'BOLETIN_ANUAL'>('BOLETIN_PERIODO');
  const [reportScope, setReportScope] = useState<'SINGLE' | 'GROUP'>('SINGLE');
  const [reportEnrollmentId, setReportEnrollmentId] = useState('');
  const [reportShowIndicators, setReportShowIndicators] = useState(true);
  const [reportShowSignatures, setReportShowSignatures] = useState(true);
  const [reportObservations, setReportObservations] = useState('');

  // Formulario Certificados QR / Documentos de Estudiante (5 oficiales + personalizados + Ficha)
  const [certTemplates, setCertTemplates] = useState<CertificateTemplateItem[]>([]);
  const [certGovernance, setCertGovernance] = useState<CertificateWorkspaceGovernance | null>(null);
  const [selectedCertCode, setSelectedCertCode] = useState<string>(
    initialDocumentKind === 'FICHA_MATRICULA'
      ? 'FICHA_MATRICULA'
      : initialCertificateCode || initialDocumentKind || 'CERTIFICADO_PROMOCION',
  );
  const [certScope, setCertScope] = useState<'SINGLE' | 'GROUP' | 'MULTI'>('SINGLE');
  const [certEnrollmentId, setCertEnrollmentId] = useState('');
  const [certCaptureModalOpen, setCertCaptureModalOpen] = useState(false);
  const [capturedStudentLookup, setCapturedStudentLookup] =
    useState<StudentCertificateLookupResponse | null>(null);
  const [loadingCapturedEnrollments, setLoadingCapturedEnrollments] = useState(false);
  const [certSelectedEnrollmentIds, setCertSelectedEnrollmentIds] = useState<string[]>([]);
  const [certUniversity, setCertUniversity] = useState('');
  const [certTuitionAmount, setCertTuitionAmount] = useState('0');
  const [certScoreMode, setCertScoreMode] = useState<CertificateNumericScoreMode>('AUTO');
  const [certPrevYearsFilter, setCertPrevYearsFilter] =
    useState<CertificatePreviousYearsFilter>('PROMOTED_ONLY');
  const [certWeeksPerYear, setCertWeeksPerYear] = useState('40');
  const [certApplyWithdrawnFallback, setCertApplyWithdrawnFallback] = useState(true);
  const [certPurpose, setCertPurpose] = useState('');
  const [certObservations, setCertObservations] = useState('');
  const [certPrintLayout, setCertPrintLayout] = useState<CertificatePrintLayoutSettings>({
    ...DEFAULT_CERTIFICATE_PRINT_LAYOUT,
  });
  const [certPageFormat, setCertPageFormat] = useState<'INHERIT' | PdfPageFormatCode>('LETTER');
  const [certPrintPanelOpen, setCertPrintPanelOpen] = useState(false);
  const [certPreviewPrintPanelOpen, setCertPreviewPrintPanelOpen] = useState(false);
  const [savingCertPrintLayout, setSavingCertPrintLayout] = useState(false);
  const [certPreviewModal, setCertPreviewModal] = useState<{
    open: boolean;
    loading: boolean;
    blobUrl: string | null;
    filename: string;
    title: string;
  }>({ open: false, loading: false, blobUrl: null, filename: 'vista_previa.pdf', title: '' });
  const [studioTabInternal, setStudioTabInternal] =
    useState<DocumentTemplateStudioTabKey>(initialStudioTab);
  const [studioCertCodeInternal, setStudioCertCodeInternal] = useState<string | null>(
    initialCertificateCode,
  );

  // Formulario Planillas / Listas
  const [rosterKind, setRosterKind] = useState<
    'PLANILLA_NOTAS' | 'PLANILLA_ASISTENCIA' | 'LISTA_ESTUDIANTES'
  >('PLANILLA_NOTAS');
  const [rosterBlankRows, setRosterBlankRows] = useState('3');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
      setFormErrors({});
    }
    if (initialStudioTab) {
      setStudioTabInternal(initialStudioTab);
    }
    if (initialCertificateCode !== undefined) {
      setStudioCertCodeInternal(initialCertificateCode);
    }
    if (initialDocumentKind === 'BOLETIN_PERIODO' || initialDocumentKind === 'BOLETIN_ANUAL') {
      setReportKind(initialDocumentKind);
    } else if (initialDocumentKind === 'FICHA_MATRICULA') {
      setSelectedCertCode('FICHA_MATRICULA');
    } else if (initialCertificateCode) {
      setSelectedCertCode(initialCertificateCode);
    } else if (
      initialDocumentKind === 'CERTIFICADO_PROMOCION' ||
      initialDocumentKind === 'CONSTANCIA_MATRICULA' ||
      initialDocumentKind === 'CONSTANCIA_ANIOS_ANTERIORES' ||
      initialDocumentKind === 'CONSTANCIA_INTENSIDAD_HORARIA' ||
      initialDocumentKind === 'CERTIFICADO_UNIVERSIDAD'
    ) {
      setSelectedCertCode(initialDocumentKind);
    } else if (
      initialDocumentKind === 'PLANILLA_NOTAS' ||
      initialDocumentKind === 'PLANILLA_ASISTENCIA' ||
      initialDocumentKind === 'LISTA_ESTUDIANTES'
    ) {
      setRosterKind(initialDocumentKind);
    }
  }, [initialTab, initialDocumentKind, initialCertificateCode, initialStudioTab]);

  const loadCertificateTemplates = useCallback(async () => {
    if (roleMode !== 'ADMIN') return;
    try {
      const data = await apiFetch<{
        templates: CertificateTemplateItem[];
        governance?: CertificateWorkspaceGovernance;
      }>('/api/templates/certificates', { token });
      const activeList = (data.templates ?? []).filter((t) => t.isActive);
      setCertTemplates(activeList);
      setCertGovernance(data.governance ?? null);
      if (data.governance && !data.governance.effective.allowBatchEmission) {
        setCertScope('SINGLE');
      }
      setSelectedCertCode((prev) => {
        if (prev === 'FICHA_MATRICULA') return prev;
        if (activeList.some((t) => t.code === prev)) return prev;
        return activeList[0]?.code ?? prev;
      });
    } catch {
      // Silencioso; si aún no se cargó, mantiene lista vacía
    }
  }, [roleMode, token]);

  useEffect(() => {
    void loadCertificateTemplates();
  }, [loadCertificateTemplates]);

  const selectedCertTemplate = useMemo(
    () => certTemplates.find((t) => t.code === selectedCertCode) ?? null,
    [certTemplates, selectedCertCode],
  );

  useEffect(() => {
    if (!selectedCertTemplate) return;
    setCertScoreMode(selectedCertTemplate.optionsJson.showNumericScoreColumnMode ?? 'AUTO');
    setCertPrevYearsFilter(
      selectedCertTemplate.optionsJson.previousYearsStatusFilter ?? 'PROMOTED_ONLY',
    );
    setCertWeeksPerYear(String(selectedCertTemplate.optionsJson.weeksPerYear ?? 40));
    setCertApplyWithdrawnFallback(
      selectedCertTemplate.optionsJson.fallbackToEnrollmentIfWithdrawn !== false,
    );
    setCertPrintLayout({
      ...DEFAULT_CERTIFICATE_PRINT_LAYOUT,
      ...(selectedCertTemplate.optionsJson.printLayout ?? {}),
    });
    setCertPageFormat(selectedCertTemplate.pageFormat ?? 'LETTER');
  }, [selectedCertTemplate]);

  // Generación y visor PDF
  const [generating, setGenerating] = useState(false);
  const [formErrors, setFormErrors] = useState<FieldErrors>({});
  const [lastGenerated, setLastGenerated] = useState<GeneratedDocumentResult | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  // Historial doc_emitidos
  const [issuedDocs, setIssuedDocs] = useState<IssuedDocumentItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyKindFilter, setHistoryKindFilter] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState('');

  // Modal de anulación
  const [revokingDoc, setRevokingDoc] = useState<IssuedDocumentItem | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeError, setRevokeError] = useState('');
  const [revokingBusy, setRevokingBusy] = useState(false);

  const loadWorkspace = useCallback(async () => {
    try {
      const ws = await apiFetch<DocumentsWorkspaceResponse>('/api/documents/workspace', { token });
      setWorkspace(ws);

      const defaultYear = ws.years.find((y) => y.isCurrent) ?? ws.years[0];
      const nextYearId = selectedYearId || defaultYear?.id || '';
      setSelectedYearId(nextYearId);

      const yearGroups = [...ws.groups]
        .filter((g) => !nextYearId || g.academicYearId === nextYearId)
        .sort(compareSimatGroups);

      if (initialGroupId && ws.groups.some((g) => g.id === initialGroupId)) {
        const g = ws.groups.find((gr) => gr.id === initialGroupId)!;
        setSelectedYearId(g.academicYearId);
        setSelectedCampusId(g.campus.id);
        setSelectedShiftId(g.shift.id);
        setSelectedGradeId(g.gradeLevel.id);
        setSelectedGroupId(g.id);
      } else if (!selectedGroupId && yearGroups.length > 0) {
        setSelectedGroupId(yearGroups[0].id);
      }

      const yearPeriods = ws.periods.filter((p) => !nextYearId || p.academicYearId === nextYearId);
      if (!selectedPeriodId && yearPeriods.length > 0) {
        const openP = yearPeriods.find((p) => p.status === 'OPEN') ?? yearPeriods[0];
        setSelectedPeriodId(openP.id);
      }

      if (initialSubjectId) {
        setSelectedSubjectId(initialSubjectId);
      } else if (!selectedSubjectId && ws.subjects.length > 0) {
        setSelectedSubjectId(ws.subjects[0].id);
      }

      const sel = ws.templateSelection;
      setSelectedPackageCode(sel.effectivePackageCode);
    } catch (err) {
      toast.error(
        'No se pudo cargar el espacio de documentos PDF',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [
    token,
    initialGroupId,
    initialSubjectId,
    selectedYearId,
    selectedGroupId,
    selectedPeriodId,
    selectedSubjectId,
    toast,
  ]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const qs = new URLSearchParams();
      if (historyKindFilter) qs.set('documentKind', historyKindFilter);
      if (historyStatusFilter) qs.set('status', historyStatusFilter);
      const queryStr = qs.toString() ? `?${qs.toString()}` : '';
      const list = await apiFetch<IssuedDocumentItem[]>(`/api/documents/issued${queryStr}`, {
        token,
      });
      setIssuedDocs(list);
    } catch (err) {
      toast.error(
        'Error cargando historial de documentos emitidos',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoadingHistory(false);
    }
  }, [token, historyKindFilter, historyStatusFilter, toast]);

  useEffect(() => {
    void loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialGroupId) setSelectedGroupId(initialGroupId);
    if (initialSubjectId) setSelectedSubjectId(initialSubjectId);
  }, [initialGroupId, initialSubjectId]);

  const cascade = useMemo(
    () =>
      deriveAcademicCascade(
        workspace?.groups ?? [],
        {
          academicYearId: selectedYearId,
          campusId: selectedCampusId,
          shiftId: selectedShiftId,
          gradeLevelId: selectedGradeId,
        },
        { onlyActive: true },
      ),
    [workspace, selectedYearId, selectedCampusId, selectedShiftId, selectedGradeId],
  );

  const filteredGroups = cascade.groups;

  const filteredPeriods = useMemo(() => {
    return (workspace?.periods ?? []).filter(
      (p) => !selectedYearId || p.academicYearId === selectedYearId,
    );
  }, [workspace, selectedYearId]);

  const availableSubjectsForGroup = useMemo(() => {
    if (!workspace) return [];
    if (roleMode === 'TEACHER') {
      const assignedIds = new Set(
        workspace.assignments
          .filter((a) => !selectedGroupId || a.academicGroupId === selectedGroupId)
          .map((a) => a.subjectId),
      );
      return workspace.subjects.filter((s) => assignedIds.has(s.id));
    }
    return workspace.subjects;
  }, [workspace, roleMode, selectedGroupId]);

  useEffect(() => {
    if (!workspace) return;
    if (filteredGroups.length === 0) {
      if (selectedGroupId) setSelectedGroupId('');
    } else if (activeTab === 'CERTIFICATES') {
      if (selectedGroupId && !filteredGroups.some((g) => g.id === selectedGroupId)) {
        setSelectedGroupId('');
      }
    } else if (!filteredGroups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(filteredGroups[0].id);
    }
    if (filteredPeriods.length > 0 && !filteredPeriods.some((p) => p.id === selectedPeriodId)) {
      const openP = filteredPeriods.find((p) => p.status === 'OPEN') ?? filteredPeriods[0];
      setSelectedPeriodId(openP.id);
    }
  }, [workspace, activeTab, filteredGroups, filteredPeriods, selectedGroupId, selectedPeriodId]);

  useEffect(() => {
    if (
      availableSubjectsForGroup.length > 0 &&
      !availableSubjectsForGroup.some((s) => s.id === selectedSubjectId)
    ) {
      setSelectedSubjectId(availableSubjectsForGroup[0].id);
    }
  }, [availableSubjectsForGroup, selectedSubjectId]);

  // Cargar matrículas del grupo/año cuando estamos en ADMIN (Boletines / Certificados)
  useEffect(() => {
    if (roleMode !== 'ADMIN' || !selectedYearId) return;
    let cancelled = false;
    setLoadingStudents(true);
    const qs = new URLSearchParams({ academicYearId: selectedYearId });
    if (selectedGroupId) qs.set('academicGroupId', selectedGroupId);

    apiFetch<DocumentPickerEnrollmentItem[]>(`/api/documents/students?${qs.toString()}`, { token })
      .then((rows) => {
        if (cancelled) return;
        setPickerStudents(rows);
      })
      .catch(() => {
        if (!cancelled) setPickerStudents([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingStudents(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, roleMode, selectedYearId, selectedGroupId]);

  const visiblePickerStudents = useMemo(() => {
    if (selectedGroupId) return pickerStudents;
    const allowedGroupIds = new Set(filteredGroups.map((g) => g.id));
    if (allowedGroupIds.size === 0) return [];
    return pickerStudents.filter((s) => allowedGroupIds.has(s.academicGroupId));
  }, [pickerStudents, filteredGroups, selectedGroupId]);

  useEffect(() => {
    if (visiblePickerStudents.length > 0) {
      setReportEnrollmentId((prev) =>
        visiblePickerStudents.some((r) => r.enrollmentId === prev)
          ? prev
          : visiblePickerStudents[0].enrollmentId,
      );
    } else {
      setReportEnrollmentId('');
    }
  }, [visiblePickerStudents]);

  const handlePickStudentFromModal = useCallback(
    async (picked: LiveStudentSearchItem) => {
      setCertCaptureModalOpen(false);
      setLoadingCapturedEnrollments(true);
      setFormErrors((prev) => ({ ...prev, enrollmentId: '' }));
      try {
        const qs = new URLSearchParams({
          studentId: picked.id,
          certificateCode: selectedCertCode,
          previousYearsFilter: certPrevYearsFilter,
        });
        const res = await apiFetch<StudentCertificateLookupResponse>(
          `/api/documents/certificates/student-lookup?${qs.toString()}`,
          { token },
        );
        setCapturedStudentLookup(res);
        const firstEligible = res.enrollments.find((e) => e.eligible);
        setCertEnrollmentId(firstEligible?.enrollmentId ?? '');
      } catch (err) {
        setCapturedStudentLookup(null);
        setCertEnrollmentId('');
        toast.error(
          'No se pudieron cargar las matrículas del estudiante',
          err instanceof Error ? err.message : '',
        );
      } finally {
        setLoadingCapturedEnrollments(false);
      }
    },
    [certPrevYearsFilter, selectedCertCode, toast, token],
  );

  // Evaluar en vivo elegibilidad de todas las matrículas del estudiante capturado según certificado y filtro activos
  const evaluatedCapturedEnrollments = useMemo<LookedUpCertificateEnrollment[]>(() => {
    if (!capturedStudentLookup?.found) return [];
    const effectivePrevCount =
      certPrevYearsFilter === 'ALL_EXCEPT_CANCELLED'
        ? capturedStudentLookup.summary.formalizedYearsCount
        : capturedStudentLookup.summary.promotedOrGraduatedYearsCount;

    return capturedStudentLookup.enrollments.map((enr) => {
      if (enr.blockReason && enr.blockReason.includes('ABAC-')) {
        return { ...enr, eligible: false };
      }
      const check = evaluateCertificateEnrollmentEligibility({
        certificateCode: selectedCertCode,
        enrollmentStatus: enr.status,
        simatGradeCode: enr.simatGradeCode,
        gradeName: enr.gradeName,
        academicYearCode: enr.academicYearCode,
        weeklyHoursTotal: enr.weeklyHoursTotal,
        eligiblePreviousYearsCount: effectivePrevCount,
        previousYearsFilter: certPrevYearsFilter,
        templateOptions: selectedCertTemplate
          ? {
              enableUniversityFields: selectedCertTemplate.optionsJson.enableUniversityFields,
              enableGradesData: selectedCertTemplate.optionsJson.enableGradesData,
              enablePreviousYearsData: selectedCertTemplate.optionsJson.enablePreviousYearsData,
              enableHourlyIntensityData: selectedCertTemplate.optionsJson.enableHourlyIntensityData,
            }
          : undefined,
      });
      return { ...enr, eligible: check.eligible, blockReason: check.blockReason };
    });
  }, [capturedStudentLookup, selectedCertCode, selectedCertTemplate, certPrevYearsFilter]);

  const certEnrollmentSelectOptions = useMemo<SearchableSelectOption[]>(
    () =>
      evaluatedCapturedEnrollments.map((e) => ({
        value: e.enrollmentId,
        label: `${e.academicYearCode} · ${e.gradeName} (${e.groupLabel}) — ${e.statusLabel}`,
        disabled: !e.eligible,
        badge: e.eligible ? 'Habilitada' : 'Bloqueada',
        description: e.eligible
          ? `${e.campusName} · Jornada ${e.shiftName} · Mat. ${e.enrollmentCode}`
          : `Bloqueada: ${e.blockReason ?? 'No cumple los requisitos de este certificado.'}`,
      })),
    [evaluatedCapturedEnrollments],
  );

  const blockedCapturedEnrollments = useMemo(
    () => evaluatedCapturedEnrollments.filter((e) => !e.eligible),
    [evaluatedCapturedEnrollments],
  );

  const eligibleCapturedCount = evaluatedCapturedEnrollments.length - blockedCapturedEnrollments.length;

  // Mantener matrícula seleccionada válida al cambiar de tipo de certificado o filtro
  useEffect(() => {
    if (!capturedStudentLookup?.found) return;
    if (evaluatedCapturedEnrollments.some((e) => e.enrollmentId === certEnrollmentId && e.eligible)) {
      return;
    }
    const firstEligible = evaluatedCapturedEnrollments.find((e) => e.eligible);
    setCertEnrollmentId(firstEligible?.enrollmentId ?? '');
  }, [capturedStudentLookup, evaluatedCapturedEnrollments, certEnrollmentId]);

  const allowedPackages = useMemo(
    () => (workspace?.templateSelection.packages ?? []).filter((p) => p.isAllowed),
    [workspace],
  );

  async function executeGenerate(payload: Record<string, unknown>, openPreview = true) {
    setFormErrors({});
    setGenerating(true);
    try {
      const generated = await apiFetch<GeneratedDocumentResult>('/api/documents/generate', {
        method: 'POST',
        token,
        body: payload,
      });
      setLastGenerated(generated);
      toast.success(
        'Documento PDF oficial generado',
        `${generated.documentKindLabel} · QR ${generated.verificationCode}`,
      );
      void loadHistory();
      if (openPreview) {
        setPreviewTarget({
          id: generated.id,
          title: generated.documentKindLabel,
          filename: generated.filename,
          verificationCode: generated.verificationCode,
          sha256Checksum: generated.sha256Checksum,
          downloadUrl: generated.downloadUrl,
          previewUrl: generated.previewUrl,
          sizeBytes: generated.sizeBytes,
        });
      }
    } catch (err) {
      setFormErrors(extractFieldErrors(err));
      toast.error(
        'No se pudo generar el PDF',
        err instanceof Error ? err.message : 'Verifica los parámetros seleccionados.',
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleGenerateReportCard(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (reportKind === 'BOLETIN_PERIODO' && !selectedPeriodId) {
      errs.academicPeriodId = 'Selecciona un periodo académico.';
    }
    if (reportScope === 'SINGLE' && !reportEnrollmentId) {
      errs.enrollmentId = 'Selecciona un estudiante matriculado.';
    }
    if (reportScope === 'GROUP' && !selectedGroupId) {
      errs.academicGroupId = 'Selecciona un grupo académico.';
    }
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      toast.warning('Faltan parámetros del boletín', 'Revisa los campos marcados en rojo.');
      return;
    }

    await executeGenerate({
      documentKind: reportKind,
      ...(reportKind === 'BOLETIN_PERIODO' ? { academicPeriodId: selectedPeriodId } : {}),
      ...(reportScope === 'SINGLE'
        ? { enrollmentId: reportEnrollmentId }
        : { academicGroupId: selectedGroupId }),
      ...(selectedPackageCode ? { packageCode: selectedPackageCode } : {}),
      showIndicators: reportShowIndicators,
      showSignatures: reportShowSignatures,
      ...(reportObservations.trim() ? { observations: reportObservations.trim() } : {}),
    });
  }

  async function handleSaveCertPrintLayoutToTemplate(
    layoutToSave: CertificatePrintLayoutSettings = certPrintLayout,
    formatToSave: 'INHERIT' | PdfPageFormatCode = certPageFormat,
  ) {
    if (!selectedCertTemplate) return;
    setSavingCertPrintLayout(true);
    try {
      const res = await apiFetch<{ template: CertificateTemplateItem }>(
        `/api/templates/certificates/${selectedCertTemplate.id}`,
        {
          method: 'PUT',
          token,
          body: {
            pageFormat: formatToSave,
            optionsJson: {
              ...selectedCertTemplate.optionsJson,
              printLayout: layoutToSave,
            },
          },
        },
      );
      setCertTemplates((prev) =>
        prev.map((t) => (t.id === res.template.id ? res.template : t)),
      );
      toast.success(
        'Ajustes guardados en la plantilla',
        `"${res.template.name}" conservará estos ajustes de impresión y espacios para futuras expediciones.`,
      );
      onCertificatesChanged?.();
    } catch (err) {
      toast.error(
        'No se pudieron guardar los ajustes en la plantilla',
        err instanceof Error ? err.message : 'Intenta nuevamente.',
      );
    } finally {
      setSavingCertPrintLayout(false);
    }
  }

  async function handlePreviewCertificatePdf(
    overrideLayout?: CertificatePrintLayoutSettings,
    overrideFormat?: 'INHERIT' | PdfPageFormatCode,
  ) {
    if (!selectedCertTemplate) return;
    if (!certEnrollmentId) {
      setFormErrors({ enrollmentId: 'Selecciona un estudiante para previsualizar el certificado.' });
      toast.warning('Selecciona un estudiante', 'Elige el estudiante para generar la vista previa.');
      return;
    }
    const effectiveLayout = overrideLayout ?? certPrintLayout;
    const effectiveFormat = overrideFormat ?? certPageFormat;
    setCertPreviewModal((prev) => {
      if (prev.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return {
        open: true,
        loading: true,
        blobUrl: null,
        filename: `vista_previa_${selectedCertTemplate.code.toLowerCase()}.pdf`,
        title: `Vista Previa PDF — ${selectedCertTemplate.name}`,
      };
    });
    try {
      const { blob, filename } = await apiDownloadBlob('/api/templates/certificates/preview-pdf', {
        method: 'POST',
        token,
        body: {
          certificateTemplateId: selectedCertTemplate.id,
          certificateCode: selectedCertTemplate.code,
          enrollmentId: certEnrollmentId,
          pageFormat: effectiveFormat,
          printLayoutOverride: effectiveLayout,
          ...(certUniversity.trim() ? { universityName: certUniversity.trim() } : {}),
          ...(selectedCertTemplate.optionsJson.enableUniversityFields
            ? { tuitionAmount: Number(certTuitionAmount) || 0 }
            : {}),
          ...(selectedCertTemplate.optionsJson.enableGradesData
            ? { showNumericScoreMode: certScoreMode }
            : {}),
          ...(selectedCertTemplate.optionsJson.enablePreviousYearsData
            ? { previousYearsFilter: certPrevYearsFilter }
            : {}),
          ...(selectedCertTemplate.optionsJson.enableHourlyIntensityData
            ? { weeksPerYear: Math.max(1, Math.min(52, Number(certWeeksPerYear) || 40)) }
            : {}),
          ...(certPurpose.trim() ? { purpose: certPurpose.trim() } : {}),
          ...(certObservations.trim() ? { observations: certObservations.trim() } : {}),
          applyWithdrawnFallback: certApplyWithdrawnFallback,
        },
      });
      const url = URL.createObjectURL(blob);
      setCertPreviewModal((prev) => ({
        ...prev,
        loading: false,
        blobUrl: url,
        filename: filename || prev.filename,
      }));
    } catch (err) {
      setCertPreviewModal({
        open: false,
        loading: false,
        blobUrl: null,
        filename: 'vista_previa.pdf',
        title: '',
      });
      toast.error(
        'Error al generar vista previa PDF',
        err instanceof Error ? err.message : 'Intenta nuevamente.',
      );
    }
  }

  async function handleGenerateCertificate(e: FormEvent) {
    e.preventDefault();
    setFormErrors({});

    // Flujo clásico de Ficha Oficial de Matrícula (SIMAT)
    if (selectedCertCode === 'FICHA_MATRICULA') {
      if (!certEnrollmentId) {
        setFormErrors({ enrollmentId: 'Selecciona el estudiante para emitir la Ficha de Matrícula.' });
        toast.warning('Selecciona un estudiante', 'Debes elegir una matrícula válida.');
        return;
      }
      await executeGenerate({
        documentKind: 'FICHA_MATRICULA',
        enrollmentId: certEnrollmentId,
        ...(selectedPackageCode ? { packageCode: selectedPackageCode } : {}),
        ...(certPurpose.trim() ? { purpose: certPurpose.trim() } : {}),
        ...(certObservations.trim() ? { observations: certObservations.trim() } : {}),
      });
      return;
    }

    if (!selectedCertTemplate) {
      toast.warning('Selecciona un certificado', 'No hay una plantilla de certificado activa seleccionada.');
      return;
    }

    if (certScope === 'SINGLE' && !certEnrollmentId) {
      setFormErrors({ enrollmentId: 'Selecciona el estudiante para emitir el certificado.' });
      toast.warning('Selecciona un estudiante', 'Debes elegir una matrícula válida.');
      return;
    }
    if (certScope === 'GROUP' && !selectedGroupId) {
      setFormErrors({ academicGroupId: 'Selecciona un grupo académico para emisión en lote.' });
      toast.warning('Selecciona un grupo', 'Elige un grupo en los filtros superiores.');
      return;
    }
    if (certScope === 'MULTI' && certSelectedEnrollmentIds.length === 0) {
      setFormErrors({ enrollmentId: 'Marca al menos un estudiante en la lista para emitir.' });
      toast.warning('Sin estudiantes marcados', 'Selecciona uno o más estudiantes.');
      return;
    }

    setGenerating(true);
    try {
      const res = await apiFetch<GeneratedDocumentResult>('/api/documents/certificates/emit', {
        method: 'POST',
        token,
        body: {
          certificateTemplateId: selectedCertTemplate.id,
          certificateCode: selectedCertTemplate.code,
          ...(certScope === 'SINGLE'
            ? { enrollmentId: certEnrollmentId }
            : certScope === 'GROUP'
              ? { academicGroupId: selectedGroupId }
              : { enrollmentIds: certSelectedEnrollmentIds }),
          ...(certUniversity.trim() ? { universityName: certUniversity.trim() } : {}),
          ...(selectedCertTemplate.optionsJson.enableUniversityFields
            ? { tuitionAmount: Number(certTuitionAmount) || 0 }
            : {}),
          ...(selectedCertTemplate.optionsJson.enableGradesData
            ? { showNumericScoreMode: certScoreMode }
            : {}),
          ...(selectedCertTemplate.optionsJson.enablePreviousYearsData
            ? { previousYearsFilter: certPrevYearsFilter }
            : {}),
          ...(selectedCertTemplate.optionsJson.enableHourlyIntensityData
            ? { weeksPerYear: Math.max(1, Math.min(52, Number(certWeeksPerYear) || 40)) }
            : {}),
          ...(certPurpose.trim() ? { purpose: certPurpose.trim() } : {}),
          ...(certObservations.trim() ? { observations: certObservations.trim() } : {}),
          applyWithdrawnFallback: certApplyWithdrawnFallback,
          pageFormatOverride: certPageFormat,
          printLayoutOverride: certPrintLayout,
        },
      });

      setLastGenerated(res);
      setPreviewTarget({
        id: res.id,
        title:
          res.consecutiveNumber != null
            ? `${res.documentKindLabel} — Nro. ${res.consecutiveNumber}`
            : res.documentKindLabel,
        filename: res.filename,
        verificationCode: res.verificationCode,
        sha256Checksum: res.sha256Checksum,
        downloadUrl: res.downloadUrl,
        previewUrl: res.previewUrl,
        sizeBytes: res.sizeBytes,
      });
      toast.success(
        res.totalGenerated && res.totalGenerated > 1
          ? `Lote emitido (${res.totalGenerated} certificados)`
          : `Certificado Nro. ${res.consecutiveNumber ?? ''} emitido`,
        res.redirectedCount
          ? `Consecutivo y QR generados. ${res.redirectedCount} estudiante(s) RETIRADO(S) fueron emitidos con Constancia de Matrícula.`
          : `Código QR: ${res.verificationCode}`,
      );
      void loadHistory();
    } catch (err) {
      const errs = extractFieldErrors(err);
      if (Object.keys(errs).length > 0) setFormErrors(errs);
      toast.error(
        'No se pudo emitir el certificado',
        err instanceof Error ? err.message : 'Verifica los datos e intenta nuevamente.',
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleGenerateRoster(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!selectedGroupId) errs.academicGroupId = 'Selecciona un grupo académico.';
    if (rosterKind === 'PLANILLA_NOTAS') {
      if (!selectedSubjectId) errs.subjectId = 'Selecciona una asignatura.';
      if (!selectedPeriodId) errs.academicPeriodId = 'Selecciona un periodo académico.';
    }
    if (rosterKind === 'PLANILLA_ASISTENCIA' && !selectedPeriodId) {
      errs.academicPeriodId = 'Selecciona un periodo académico.';
    }
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      toast.warning('Faltan parámetros de la planilla', 'Revisa los campos marcados.');
      return;
    }

    await executeGenerate({
      documentKind: rosterKind,
      academicGroupId: selectedGroupId,
      ...(rosterKind !== 'LISTA_ESTUDIANTES' ? { academicPeriodId: selectedPeriodId } : {}),
      ...(rosterKind === 'PLANILLA_NOTAS' ||
      (rosterKind === 'PLANILLA_ASISTENCIA' && selectedSubjectId)
        ? { subjectId: selectedSubjectId }
        : {}),
      includeBlankRows: Math.max(0, Math.min(20, Number(rosterBlankRows) || 0)),
      ...(selectedPackageCode ? { packageCode: selectedPackageCode } : {}),
    });
  }

  async function handleDirectDownload(doc: { downloadUrl: string; filename: string }) {
    try {
      const { blob, filename } = await apiDownloadBlob(doc.downloadUrl, { token });
      triggerBlobDownload(blob, filename || doc.filename);
    } catch (err) {
      toast.error('Error descargando PDF', err instanceof Error ? err.message : '');
    }
  }

  async function handleConfirmRevoke(e: FormEvent) {
    e.preventDefault();
    if (!revokingDoc) return;
    const trimmed = revokeReason.trim();
    if (trimmed.length < 5) {
      setRevokeError('El motivo de anulación debe tener al menos 5 caracteres.');
      return;
    }
    setRevokingBusy(true);
    setRevokeError('');
    try {
      await apiFetch(`/api/documents/${revokingDoc.id}/revoke`, {
        method: 'PATCH',
        token,
        body: { reason: trimmed },
      });
      toast.success(
        'Documento anulado',
        `El código QR ${revokingDoc.verificationCode} ahora reportará estado REVOCADO.`,
      );
      setRevokingDoc(null);
      setRevokeReason('');
      await loadHistory();
    } catch (err) {
      setRevokeError(err instanceof Error ? err.message : 'Error anulando el documento.');
    } finally {
      setRevokingBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  const readiness = workspace?.templateSelection.brandingReadiness;

  const tabs =
    roleMode === 'TEACHER'
      ? [
          { id: 'ROSTERS', label: 'Planillas y Listas PDF', icon: ClipboardList },
          {
            id: 'HISTORY',
            label: 'Mis Planillas Emitidas',
            icon: History,
            badgeCount: issuedDocs.length,
          },
        ]
      : [
          { id: 'REPORT_CARDS', label: 'Boletines 5D', icon: Award },
          { id: 'CERTIFICATES', label: 'Certificados con QR', icon: FileBadge2 },
          { id: 'ROSTERS', label: 'Planillas y Listas', icon: ClipboardList },
          {
            id: 'HISTORY',
            label: 'Historial Emitidos (QR)',
            icon: History,
            badgeCount: issuedDocs.length,
          },
          { id: 'TEMPLATES', label: 'Paquetes de Plantillas', icon: Palette },
        ];

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Cabecera */}
      {!hideHeader && (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <FileSpreadsheet className="h-5 w-5 text-blue-700" />
              {roleMode === 'TEACHER'
                ? 'Planillas y Listas Oficiales PDF (ABAC-01)'
                : singleView && activeTab === 'HISTORY'
                  ? 'Historial de Documentos e Informes Emitidos (QR)'
                  : singleView && activeTab === 'TEMPLATES'
                    ? 'Paquetes de Plantillas Documentales PDF'
                    : 'Boletines 5D, Certificados QR y Plantillas Documentales'}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Motor HTML/CSS → PDF con herencia de escudo, paleta <code>--brand-*</code>, firmas
              digitales, huella SHA-256 en <code>doc_archivos</code> y verificación pública QR en{' '}
              <code>doc_emitidos</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/verificar"
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <QrCode className="h-3.5 w-3.5 text-blue-700" />
              Portal /verificar
              <ExternalLink className="h-3 w-3 opacity-70" />
            </Link>
            <button
              type="button"
              onClick={() => {
                void loadWorkspace();
                void loadHistory();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar
            </button>
          </div>
        </div>
      )}

      {/* Pestañas funcionales (FormTabs) */}
      {!singleView && (
        <FormTabs
          activeTab={activeTab}
          onChange={(id) => {
            setActiveTab(id as DocumentsTabKey);
            setFormErrors({});
          }}
          tabs={tabs}
        />
      )}

      {/* Tarjeta de último PDF generado */}
      {lastGenerated && activeTab !== 'HISTORY' && activeTab !== 'TEMPLATES' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <p className="font-bold">
                Último PDF emitido: {lastGenerated.documentKindLabel} ({lastGenerated.filename})
              </p>
              <p className="font-mono text-[11px] text-emerald-800">
                {lastGenerated.consecutiveNumber != null
                  ? `Nro: ${lastGenerated.consecutiveNumber} · `
                  : ''}
                QR: {lastGenerated.verificationCode}
                {lastGenerated.templatePackageName
                  ? ` · Plantilla: ${lastGenerated.templatePackageName}`
                  : ''}{' '}
                · SHA-256: {lastGenerated.sha256Checksum.slice(0, 16)}…
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setPreviewTarget({
                  id: lastGenerated.id,
                  title: lastGenerated.documentKindLabel,
                  filename: lastGenerated.filename,
                  verificationCode: lastGenerated.verificationCode,
                  sha256Checksum: lastGenerated.sha256Checksum,
                  downloadUrl: lastGenerated.downloadUrl,
                  previewUrl: lastGenerated.previewUrl,
                  sizeBytes: lastGenerated.sizeBytes,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Eye className="h-3.5 w-3.5" />
              Ver PDF
            </button>
            <button
              type="button"
              onClick={() => void handleDirectDownload(lastGenerated)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar
            </button>
            <Link
              href={`/verificar/${encodeURIComponent(lastGenerated.verificationCode)}`}
              target="_blank"
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <QrCode className="h-3.5 w-3.5" />
              Verificar QR
            </Link>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* FILTROS DEPENDIENTES EN CASCADA (Año => Sede => Jornada => Grado => Grupo) */}
      {/* En Certificados individuales se oculta porque la captura es por Identificación */}
      {/* ===================================================================== */}
      {activeTab !== 'HISTORY' &&
        activeTab !== 'TEMPLATES' &&
        !(
          activeTab === 'CERTIFICATES' &&
          (selectedCertCode === 'FICHA_MATRICULA' || certScope === 'SINGLE')
        ) && (
        <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/90 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <FormField label="Año Lectivo" required>
            <SearchableSelect
              value={selectedYearId}
              onChange={(e) => {
                setSelectedYearId(e.target.value);
                setSelectedCampusId('');
                setSelectedShiftId('');
                setSelectedGradeId('');
              }}
              className={fieldInputClass(false)}
            >
              {(workspace?.years ?? []).map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name} ({y.yearCode}) {y.isCurrent ? '★' : ''}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Sede Educativa">
            <SearchableSelect
              value={selectedCampusId}
              onChange={(e) => {
                setSelectedCampusId(e.target.value);
                setSelectedShiftId('');
                setSelectedGradeId('');
              }}
              className={fieldInputClass(false)}
            >
              <option value="">Todas las sedes ({cascade.campuses.length})</option>
              {cascade.campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Jornada">
            <SearchableSelect
              value={selectedShiftId}
              onChange={(e) => {
                setSelectedShiftId(e.target.value);
                setSelectedGradeId('');
              }}
              className={fieldInputClass(false)}
            >
              <option value="">Todas las jornadas ({cascade.shifts.length})</option>
              {cascade.shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Grado / CLEI">
            <SearchableSelect
              value={selectedGradeId}
              onChange={(e) => setSelectedGradeId(e.target.value)}
              className={fieldInputClass(false)}
            >
              <option value="">Todos los grados ({cascade.grades.length})</option>
              {cascade.grades.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField
            label="Grupo Académico (SIMAT)"
            required={activeTab !== 'CERTIFICATES'}
            error={formErrors.academicGroupId}
          >
            <SearchableSelect
              value={selectedGroupId}
              onChange={(e) => setSelectedGroupId(e.target.value)}
              className={fieldInputClass(Boolean(formErrors.academicGroupId))}
            >
              {activeTab === 'CERTIFICATES' ? (
                <option value="">Todos los grupos filtrados ({filteredGroups.length})</option>
              ) : (
                filteredGroups.length === 0 && <option value="">— Sin grupos —</option>
              )}
              {filteredGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {formatAcademicGroupLabel(g)} · {g.campus.name} ({g.enrolledCount} est.)
                </option>
              ))}
            </SearchableSelect>
          </FormField>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: BOLETINES 5D (POR PERIODO / FINAL ANUAL)                       */}
      {/* ===================================================================== */}
      {activeTab === 'REPORT_CARDS' && roleMode === 'ADMIN' && (
        <form onSubmit={handleGenerateReportCard} className="space-y-5">
          <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Tipo de Boletín 5D" required icon={Award}>
              <SearchableSelect
                value={reportKind}
                onChange={(e) =>
                  setReportKind(e.target.value as 'BOLETIN_PERIODO' | 'BOLETIN_ANUAL')
                }
                className={fieldInputClass(false)}
              >
                <option value="BOLETIN_PERIODO">Boletín 5D por Periodo</option>
                <option value="BOLETIN_ANUAL">Informe Final Anual 5D</option>
              </SearchableSelect>
            </FormField>

            {reportKind === 'BOLETIN_PERIODO' ? (
              <FormField
                label="Periodo Académico"
                required
                error={formErrors.academicPeriodId}
              >
                <SearchableSelect
                  value={selectedPeriodId}
                  onChange={(e) => setSelectedPeriodId(e.target.value)}
                  className={fieldInputClass(Boolean(formErrors.academicPeriodId))}
                >
                  {filteredPeriods.length === 0 && <option value="">— Sin periodos —</option>}
                  {filteredPeriods.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.periodNumber} · {p.name} ({p.weightPct}%) [{p.status}]
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            ) : (
              <FormField label="Paquete de Plantilla PDF" icon={Palette}>
                <SearchableSelect
                  value={selectedPackageCode}
                  onChange={(e) => setSelectedPackageCode(e.target.value)}
                  className={fieldInputClass(false)}
                >
                  {allowedPackages.map((pkg) => (
                    <option key={pkg.code} value={pkg.code}>
                      {pkg.name} ({pkg.minPlan})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            )}

            <FormField label="Alcance de Emisión" icon={Users}>
              <SearchableSelect
                value={reportScope}
                onChange={(e) => setReportScope(e.target.value as 'SINGLE' | 'GROUP')}
                className={fieldInputClass(false)}
              >
                <option value="SINGLE">Estudiante individual</option>
                <option value="GROUP">Grupo completo (lote multi-página PDF)</option>
              </SearchableSelect>
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {reportScope === 'SINGLE' && (
              <FormField
                label={`Estudiante Matriculado ${loadingStudents ? '(cargando...)' : `(${visiblePickerStudents.length})`}`}
                required
                error={formErrors.enrollmentId}
              >
                <SearchableSelect
                  value={reportEnrollmentId}
                  onChange={(e) => setReportEnrollmentId(e.target.value)}
                  className={fieldInputClass(Boolean(formErrors.enrollmentId))}
                >
                  {visiblePickerStudents.length === 0 && (
                    <option value="">— Sin estudiantes en el grupo —</option>
                  )}
                  {visiblePickerStudents.map((st) => (
                    <option key={st.enrollmentId} value={st.enrollmentId}>
                      {st.student.fullName} ({st.student.documentType} {st.student.documentNumber})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            )}

            {reportKind === 'BOLETIN_PERIODO' && (
              <FormField label="Paquete de Plantilla PDF" icon={Palette}>
                <SearchableSelect
                  value={selectedPackageCode}
                  onChange={(e) => setSelectedPackageCode(e.target.value)}
                  className={fieldInputClass(false)}
                >
                  {allowedPackages.map((pkg) => (
                    <option key={pkg.code} value={pkg.code}>
                      {pkg.name} ({pkg.minPlan})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-wrap items-center gap-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
              {reportKind === 'BOLETIN_PERIODO' && (
                <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={reportShowIndicators}
                    onChange={(e) => setReportShowIndicators(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Incluir logros e indicadores (<code>eva_logros</code>)
                </label>
              )}
              <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={reportShowSignatures}
                  onChange={(e) => setReportShowSignatures(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Incluir firmas digitales (Rector / Director de Grupo)
              </label>
            </div>

            <FormField label="Observaciones Institucionales (opcional)" error={formErrors.observations}>
              <input
                type="text"
                value={reportObservations}
                onChange={(e) => setReportObservations(e.target.value)}
                placeholder="Ej. Felicitaciones por el rendimiento académico del periodo..."
                className={fieldInputClass(Boolean(formErrors.observations))}
              />
            </FormField>
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {generating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Printer className="h-4 w-4" />
              )}
              {generating
                ? 'Renderizando PDF...'
                : reportScope === 'GROUP'
                  ? 'Generar Boletines del Grupo (PDF + QR)'
                  : 'Generar Boletín Individual (PDF + QR)'}
            </button>
          </div>
        </form>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: CERTIFICADOS Y CONSTANCIAS OFICIALES CON QR (EDITABLES)        */}
      {/* ===================================================================== */}
      {activeTab === 'CERTIFICATES' && roleMode === 'ADMIN' && (
        <form onSubmit={handleGenerateCertificate} className="space-y-5">
          <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
            <FormField
              label="Tipo de Certificado / Constancia Oficial"
              required
              icon={FileBadge2}
              hint={selectedCertTemplate?.description || undefined}
            >
              <SearchableSelect
                value={selectedCertCode}
                onChange={(e) => {
                  setSelectedCertCode(e.target.value);
                  setFormErrors({});
                }}
                className={fieldInputClass(false)}
              >
                {certTemplates.map((tpl) => (
                  <option key={tpl.code} value={tpl.code}>
                    {tpl.name} {tpl.isSystem ? '' : '(Personalizado)'}
                  </option>
                ))}
                {(!singleView || initialDocumentKind === 'FICHA_MATRICULA') && (
                  <option value="FICHA_MATRICULA">Ficha Oficial de Matrícula (SIMAT)</option>
                )}
              </SearchableSelect>
            </FormField>

            {selectedCertCode === 'FICHA_MATRICULA' ? (
              <FormField label="Paquete de Plantilla PDF" icon={Palette}>
                <SearchableSelect
                  value={selectedPackageCode}
                  onChange={(e) => setSelectedPackageCode(e.target.value)}
                  className={fieldInputClass(false)}
                >
                  {allowedPackages.map((pkg) => (
                    <option key={pkg.code} value={pkg.code}>
                      {pkg.name} ({pkg.minPlan})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            ) : (
              <FormField
                label="Alcance de Emisión"
                icon={Users}
                hint={
                  certGovernance
                    ? certGovernance.effective.allowBatchEmission
                      ? `Plan ${certGovernance.subscriptionPlan}: lotes de hasta ${certGovernance.effective.maxBatchSize} estudiantes.`
                      : `Plan ${certGovernance.subscriptionPlan}: solo emisión individual. Emisión por lote disponible desde STANDARD.`
                    : undefined
                }
              >
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <SearchableSelect
                      disabled={certGovernance ? !certGovernance.effective.allowBatchEmission : false}
                      value={
                        certGovernance && !certGovernance.effective.allowBatchEmission
                          ? 'SINGLE'
                          : certScope
                      }
                      onChange={(e) =>
                        setCertScope(e.target.value as 'SINGLE' | 'GROUP' | 'MULTI')
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="SINGLE">Individual (1 estudiante)</option>
                      {(!certGovernance || certGovernance.effective.allowBatchEmission) && (
                        <>
                          <option value="GROUP">Lote: Todo el grupo filtrado</option>
                          <option value="MULTI">Lote: Selección manual de estudiantes</option>
                        </>
                      )}
                    </SearchableSelect>
                  </div>
                  {workspace?.capabilities.canSelectTemplates && selectedCertTemplate && (
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenCertificateEditor) {
                          onOpenCertificateEditor(selectedCertTemplate.code);
                        } else {
                          setStudioTabInternal('CERTIFICATES_EDITOR');
                          setStudioCertCodeInternal(selectedCertTemplate.code);
                          setActiveTab('TEMPLATES');
                        }
                      }}
                      title={
                        certGovernance && !certGovernance.effective.allowEditHtml
                          ? 'Ver HTML, vista previa y configuración de este certificado'
                          : 'Modificar código HTML, variables y vista previa de este certificado'
                      }
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                    >
                      <Code2 className="h-4 w-4" />
                      {certGovernance && !certGovernance.effective.allowEditHtml
                        ? 'Ver / Configurar'
                        : 'Editar plantilla'}
                    </button>
                  )}
                </div>
              </FormField>
            )}
          </div>

          {/* Selección de Estudiante + Select directo sin buscador de todas sus Matrículas */}
          {selectedCertCode === 'FICHA_MATRICULA' || certScope === 'SINGLE' ? (
            <div className="space-y-4">
              <div className="grid gap-4 lg:grid-cols-12">
                {/* 1. Estudiante capturado (botón abre modal liviano de búsqueda en vivo) */}
                <div className="lg:col-span-5">
                  <FormField label="Estudiante" required>
                    {capturedStudentLookup?.found && capturedStudentLookup.student ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 truncate text-xs font-bold text-blue-950">
                            <UserCheck className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                            <span className="truncate">{capturedStudentLookup.student.fullName}</span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-blue-900/80">
                            {capturedStudentLookup.student.documentType}{' '}
                            {capturedStudentLookup.student.documentNumber} ·{' '}
                            {evaluatedCapturedEnrollments.length} mat.
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setCertCaptureModalOpen(true)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-50"
                          >
                            <Search className="h-3 w-3" />
                            Cambiar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCapturedStudentLookup(null);
                              setCertEnrollmentId('');
                            }}
                            title="Limpiar estudiante"
                            className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setCertCaptureModalOpen(true)}
                        className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-dashed border-blue-300 bg-blue-50/50 px-3.5 text-xs font-semibold text-blue-800 transition hover:border-blue-400 hover:bg-blue-50"
                      >
                        <span className="flex items-center gap-2">
                          <Search className="h-4 w-4 text-blue-700" />
                          Buscar y capturar estudiante...
                        </span>
                        <span className="rounded-md bg-white px-2 py-0.5 text-[10.5px] font-bold text-blue-700 shadow-2xs">
                          Abrir buscador
                        </span>
                      </button>
                    )}
                  </FormField>
                </div>

                {/* 2. Select SIN buscador con todas las matrículas y estados del estudiante */}
                <div className="lg:col-span-7">
                  <FormField
                    label={`Matrícula y Estado ${
                      loadingCapturedEnrollments
                        ? '(cargando...)'
                        : capturedStudentLookup?.found
                          ? `(${eligibleCapturedCount} habilitada(s) de ${evaluatedCapturedEnrollments.length})`
                          : ''
                    }`}
                    required
                    error={formErrors.enrollmentId}
                    hint={
                      capturedStudentLookup?.found && blockedCapturedEnrollments.length > 0
                        ? 'Las matrículas bloqueadas aparecen con candado y no se pueden seleccionar.'
                        : undefined
                    }
                  >
                    <SearchableSelect
                      searchable={false}
                      disabled={
                        !capturedStudentLookup?.found ||
                        loadingCapturedEnrollments ||
                        evaluatedCapturedEnrollments.length === 0
                      }
                      value={certEnrollmentId}
                      onValueChange={(val) => {
                        setCertEnrollmentId(val);
                        setFormErrors((prev) => ({ ...prev, enrollmentId: '' }));
                      }}
                      options={certEnrollmentSelectOptions}
                      placeholder={
                        !capturedStudentLookup?.found
                          ? 'Primero captura un estudiante...'
                          : loadingCapturedEnrollments
                            ? 'Cargando matrículas...'
                            : eligibleCapturedCount > 0
                              ? 'Selecciona una matrícula...'
                              : 'Ninguna matrícula habilitada para este certificado'
                      }
                      className={fieldInputClass(
                        Boolean(formErrors.enrollmentId) ||
                          Boolean(capturedStudentLookup?.found && eligibleCapturedCount === 0),
                      )}
                    />
                  </FormField>
                </div>
              </div>

              {/* Motivos visibles de matrículas bloqueadas para este certificado */}
              {capturedStudentLookup?.found && blockedCapturedEnrollments.length > 0 && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                    eligibleCapturedCount === 0
                      ? 'border-red-200 bg-red-50/80 text-red-950'
                      : 'border-amber-200 bg-amber-50/70 text-amber-950'
                  }`}
                >
                  <p className="flex items-center gap-1.5 font-bold">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    {eligibleCapturedCount === 0
                      ? `Ninguna matrícula del estudiante es elegible para «${
                          selectedCertCode === 'FICHA_MATRICULA'
                            ? 'Ficha de Matrícula'
                            : selectedCertTemplate?.name || selectedCertCode
                        }»:`
                      : `Matrículas bloqueadas para este certificado (${blockedCapturedEnrollments.length}):`}
                  </p>
                  <ul className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                    {blockedCapturedEnrollments.map((b) => (
                      <li
                        key={b.enrollmentId}
                        className="rounded-lg border border-amber-200/80 bg-white/90 px-2.5 py-1 text-slate-700"
                      >
                        <strong className="text-slate-900">
                          {b.academicYearCode} · {b.gradeName} ({b.statusLabel}):
                        </strong>{' '}
                        {b.blockReason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Propósito / Destinatario */}
              <FormField
                label="Propósito / Destinatario (opcional)"
                error={formErrors.purpose}
                hint="Variable {{proposito}} si tu plantilla la utiliza."
              >
                <input
                  type="text"
                  value={certPurpose}
                  onChange={(e) => setCertPurpose(e.target.value)}
                  placeholder="Ej. para trámites de Caja de Compensación / EPS / traslado"
                  className={fieldInputClass(Boolean(formErrors.purpose))}
                />
              </FormField>
            </div>
          ) : certScope === 'GROUP' ? (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs ${
                certGovernance &&
                visiblePickerStudents.length > certGovernance.effective.maxBatchSize
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-blue-200 bg-blue-50/70 text-blue-950'
              }`}
            >
              <div>
                <p className="font-bold">
                  Emisión en lote para todo el grupo seleccionado ({visiblePickerStudents.length}{' '}
                  estudiantes visibles
                  {certGovernance
                    ? ` · límite del plan: ${certGovernance.effective.maxBatchSize}`
                    : ''}
                  )
                </p>
                {certGovernance &&
                visiblePickerStudents.length > certGovernance.effective.maxBatchSize ? (
                  <p className="mt-0.5 text-amber-900">
                    Este grupo supera el máximo de{' '}
                    <strong>{certGovernance.effective.maxBatchSize}</strong> certificados por lote
                    del plan <strong>{certGovernance.subscriptionPlan}</strong>. Usa{' '}
                    <strong>Selección manual</strong> para emitir en bloques o amplía tu plan.
                  </p>
                ) : (
                  <p className="mt-0.5 text-blue-900">
                    Se generará un único PDF multipágina con un consecutivo anual correlativo y
                    código QR independiente por cada estudiante del grupo.
                  </p>
                )}
              </div>
              {formErrors.academicGroupId && (
                <p className="font-semibold text-red-700">{formErrors.academicGroupId}</p>
              )}
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Estudiantes seleccionados ({certSelectedEnrollmentIds.length} de{' '}
                  {visiblePickerStudents.length}
                  {certGovernance
                    ? ` · máx. ${certGovernance.effective.maxBatchSize} por lote`
                    : ''}
                  )
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const limit = certGovernance?.effective.maxBatchSize ?? 500;
                      const ids = visiblePickerStudents.slice(0, limit).map((s) => s.enrollmentId);
                      setCertSelectedEnrollmentIds(ids);
                      if (visiblePickerStudents.length > limit) {
                        toast.info(
                          'Selección ajustada al límite del plan',
                          `Se marcaron los primeros ${limit} estudiantes (máximo por lote en plan ${certGovernance?.subscriptionPlan}).`,
                        );
                      }
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Marcar todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setCertSelectedEnrollmentIds([])}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Limpiar
                  </button>
                </div>
              </div>
              {formErrors.enrollmentId && (
                <p className="text-xs font-semibold text-red-600">{formErrors.enrollmentId}</p>
              )}
              <div className="grid max-h-56 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {visiblePickerStudents.map((st) => {
                  const checked = certSelectedEnrollmentIds.includes(st.enrollmentId);
                  const maxBatch = certGovernance?.effective.maxBatchSize ?? 500;
                  const atMax = !checked && certSelectedEnrollmentIds.length >= maxBatch;
                  return (
                    <label
                      key={st.enrollmentId}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                        checked
                          ? 'cursor-pointer border-blue-400 bg-blue-50 text-blue-950'
                          : atMax
                            ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                            : 'cursor-pointer border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={atMax}
                        checked={checked}
                        onChange={(e) =>
                          setCertSelectedEnrollmentIds((prev) =>
                            e.target.checked
                              ? prev.length < maxBatch
                                ? [...prev, st.enrollmentId]
                                : prev
                              : prev.filter((id) => id !== st.enrollmentId),
                          )
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                      />
                      <span className="truncate">
                        <strong>{st.student.fullName}</strong> ({st.student.documentNumber})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Campos contextuales dinámicos según el tipo de certificado seleccionado */}
          {selectedCertTemplate &&
            (selectedCertTemplate.optionsJson.enableUniversityFields ||
              selectedCertTemplate.optionsJson.enableGradesData ||
              selectedCertTemplate.optionsJson.enablePreviousYearsData ||
              selectedCertTemplate.optionsJson.enableHourlyIntensityData ||
              selectedCertTemplate.optionsJson.fallbackToEnrollmentIfWithdrawn) && (
              <div className="grid gap-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {selectedCertTemplate.optionsJson.enableUniversityFields && (
                  <>
                    <FormField
                      label="Universidad / Entidad Destinataria"
                      hint="Variable {{universidad}} en el cierre del certificado."
                    >
                      <input
                        type="text"
                        value={certUniversity}
                        onChange={(e) => setCertUniversity(e.target.value)}
                        placeholder="Ej. Universidad Nacional de Colombia"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <FormField
                      label="Valor Matrícula / Pensión (COP)"
                      hint="0 = CERO PESOS ($0.oo) + Decreto de gratuidad 4807 de 2011."
                    >
                      <input
                        type="number"
                        min={0}
                        step={10000}
                        value={certTuitionAmount}
                        onChange={(e) => setCertTuitionAmount(e.target.value)}
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </>
                )}

                {selectedCertTemplate.optionsJson.enableGradesData && (
                  <FormField label="Columna NOTA numérica">
                    <SearchableSelect
                      value={certScoreMode}
                      onChange={(e) =>
                        setCertScoreMode(e.target.value as CertificateNumericScoreMode)
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="AUTO">Automático según nivel / SIEE</option>
                      <option value="ALWAYS">Mostrar siempre columna NOTA</option>
                      <option value="NEVER">Ocultar (Solo Escala Nacional)</option>
                    </SearchableSelect>
                  </FormField>
                )}

                {selectedCertTemplate.optionsJson.enablePreviousYearsData && (
                  <FormField label="Matrículas Históricas a Incluir">
                    <SearchableSelect
                      value={certPrevYearsFilter}
                      onChange={(e) =>
                        setCertPrevYearsFilter(e.target.value as CertificatePreviousYearsFilter)
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="PROMOTED_ONLY">Solo Promovidos y Graduados</option>
                      <option value="ALL_EXCEPT_CANCELLED">
                        Todos los años cursados (excepto cancelados)
                      </option>
                    </SearchableSelect>
                  </FormField>
                )}

                {selectedCertTemplate.optionsJson.enableHourlyIntensityData && (
                  <FormField
                    label="Semanas Lectivas Anuales"
                    hint="Calcula {{total_horas_anuales}} = IHS × semanas."
                  >
                    <input
                      type="number"
                      min={1}
                      max={52}
                      value={certWeeksPerYear}
                      onChange={(e) => setCertWeeksPerYear(e.target.value)}
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                )}

                {selectedCertTemplate.optionsJson.fallbackToEnrollmentIfWithdrawn && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-indigo-200 bg-white p-3 text-xs text-slate-700 sm:col-span-2 lg:col-span-3">
                    <input
                      type="checkbox"
                      checked={certApplyWithdrawnFallback}
                      onChange={(e) => setCertApplyWithdrawnFallback(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>
                      <strong>Regla de estudiante RETIRADO:</strong> si el estudiante figura en
                      estado <code>RETIRADO</code>, emitir automáticamente con{' '}
                      <strong>Constancia de Matrícula</strong> en lugar de Certificado de Promoción.
                    </span>
                  </label>
                )}
              </div>
            )}

          <FormField label="Observaciones Adicionales (opcional)" error={formErrors.observations}>
            <textarea
              rows={2}
              value={certObservations}
              onChange={(e) => setCertObservations(e.target.value)}
              placeholder="Notas aclaratorias opcionales para incluir en el cuerpo del certificado ({{observaciones}})..."
              className={fieldInputClass(Boolean(formErrors.observations))}
            />
          </FormField>

          {/* Panel plegable de Ajustes de Impresión y Espacios (cargados desde la plantilla y guardables) */}
          {selectedCertTemplate && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setCertPrintPanelOpen((v) => !v)}
                className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-100/70"
              >
                <span className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-blue-700" />
                  <span>Ajustes de impresión, escala y espacios</span>
                  <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10.5px] font-semibold text-slate-600 ring-1 ring-slate-200">
                    {certPageFormat === 'LEGAL'
                      ? 'Oficio'
                      : certPageFormat === 'A4'
                        ? 'A4'
                        : certPageFormat === 'INHERIT'
                          ? 'Heredado'
                          : 'Carta'}{' '}
                    · {certPrintLayout.fitToOnePage ? 'Auto 1 pág.' : 'Multipágina'} ·{' '}
                    {certPrintLayout.fontSizePx.toFixed(1)}px · {certPrintLayout.scalePct}%
                  </span>
                </span>
                <span className="text-[11px] font-semibold text-blue-700">
                  {certPrintPanelOpen ? 'Ocultar ajustes' : 'Ajustar espacios / impresión'}
                </span>
              </button>
              {certPrintPanelOpen && (
                <div className="border-t border-slate-200 p-3.5">
                  <CertificatePrintSettingsPanel
                    compact
                    showHeader
                    value={certPrintLayout}
                    onChange={setCertPrintLayout}
                    pageFormat={certPageFormat}
                    onPageFormatChange={setCertPageFormat}
                    onReset={() => {
                      setCertPrintLayout({ ...DEFAULT_CERTIFICATE_PRINT_LAYOUT });
                      setCertPageFormat('LETTER');
                    }}
                    onSaveToTemplate={
                      workspace?.capabilities.canSelectTemplates
                        ? () => void handleSaveCertPrintLayoutToTemplate()
                        : undefined
                    }
                    savingToTemplate={savingCertPrintLayout}
                    saveLabel="Guardar en plantilla"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <QrCode className="h-4 w-4 text-blue-700" />
              Cada certificado emitido recibe un <strong>consecutivo anual automático</strong> y
              código QR verificable en <code>/verificar/&lt;código&gt;</code>.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {selectedCertTemplate && certScope === 'SINGLE' && (
                <button
                  type="button"
                  disabled={generating || !certEnrollmentId}
                  onClick={() => void handlePreviewCertificatePdf()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-800 transition hover:bg-blue-100 disabled:opacity-50"
                >
                  <Eye className="h-4 w-4" />
                  Vista Previa PDF
                </button>
              )}
              <button
                type="submit"
                disabled={
                  generating ||
                  ((selectedCertCode === 'FICHA_MATRICULA' || certScope === 'SINGLE') &&
                    !certEnrollmentId) ||
                  Boolean(
                    selectedCertTemplate &&
                      certGovernance &&
                      ((certScope === 'GROUP' &&
                        visiblePickerStudents.length > certGovernance.effective.maxBatchSize) ||
                        (certScope === 'MULTI' &&
                          certSelectedEnrollmentIds.length >
                            certGovernance.effective.maxBatchSize)),
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                {generating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileCheck2 className="h-4 w-4" />
                )}
                {generating
                  ? 'Emitiendo...'
                  : selectedCertCode === 'FICHA_MATRICULA'
                    ? 'Emitir Ficha de Matrícula (PDF + QR)'
                    : certScope === 'SINGLE'
                      ? 'Emitir Certificado Oficial (PDF + QR)'
                      : 'Emitir Lote de Certificados (PDF + QR)'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: PLANILLAS Y LISTAS (ADMIN Y DOCENTE ABAC-01)                   */}
      {/* ===================================================================== */}
      {activeTab === 'ROSTERS' && (
        <form onSubmit={handleGenerateRoster} className="space-y-5">
          {roleMode === 'TEACHER' && filteredGroups.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <p className="font-bold">Sin grupos asignados en tu carga docente (ABAC-01)</p>
              <p className="mt-1">
                Solo puedes descargar planillas y listas de grupos en los que tengas asignaturas
                activas o dirección de grupo.
              </p>
            </div>
          ) : (
            <>
              <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <FormField label="Tipo de Planilla / Lista" required icon={ClipboardList}>
                  <SearchableSelect
                    value={rosterKind}
                    onChange={(e) =>
                      setRosterKind(
                        e.target.value as
                          | 'PLANILLA_NOTAS'
                          | 'PLANILLA_ASISTENCIA'
                          | 'LISTA_ESTUDIANTES',
                      )
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="PLANILLA_NOTAS">Planilla de Calificaciones 5D (Horizontal)</option>
                    <option value="PLANILLA_ASISTENCIA">
                      Planilla de Control de Asistencia (Horizontal)
                    </option>
                    <option value="LISTA_ESTUDIANTES">Lista Oficial de Estudiantes (Vertical)</option>
                  </SearchableSelect>
                </FormField>

                {rosterKind !== 'LISTA_ESTUDIANTES' && (
                  <FormField
                    label="Periodo Académico"
                    required
                    error={formErrors.academicPeriodId}
                  >
                    <SearchableSelect
                      value={selectedPeriodId}
                      onChange={(e) => setSelectedPeriodId(e.target.value)}
                      className={fieldInputClass(Boolean(formErrors.academicPeriodId))}
                    >
                      {filteredPeriods.length === 0 && <option value="">— Sin periodos —</option>}
                      {filteredPeriods.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.periodNumber} · {p.name} [{p.status}]
                        </option>
                      ))}
                    </SearchableSelect>
                  </FormField>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                {rosterKind !== 'LISTA_ESTUDIANTES' && (
                  <FormField
                    label={
                      rosterKind === 'PLANILLA_NOTAS'
                        ? 'Asignatura'
                        : 'Asignatura (vacío = Asistencia Diaria)'
                    }
                    required={rosterKind === 'PLANILLA_NOTAS'}
                    icon={BookOpen}
                    error={formErrors.subjectId}
                  >
                    <SearchableSelect
                      value={selectedSubjectId}
                      onChange={(e) => setSelectedSubjectId(e.target.value)}
                      className={fieldInputClass(Boolean(formErrors.subjectId))}
                    >
                      {rosterKind === 'PLANILLA_ASISTENCIA' && (
                        <option value="">Asistencia Diaria General (Director de Grupo)</option>
                      )}
                      {availableSubjectsForGroup.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.area.name})
                        </option>
                      ))}
                    </SearchableSelect>
                  </FormField>
                )}

                <FormField label="Filas Adicionales en Blanco (0 – 20)">
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={rosterBlankRows}
                    onChange={(e) => setRosterBlankRows(e.target.value)}
                    className={fieldInputClass(false)}
                  />
                </FormField>

                {allowedPackages.length > 1 && (
                  <FormField label="Paquete de Plantilla PDF" icon={Palette}>
                    <SearchableSelect
                      value={selectedPackageCode}
                      onChange={(e) => setSelectedPackageCode(e.target.value)}
                      className={fieldInputClass(false)}
                    >
                      {allowedPackages.map((pkg) => (
                        <option key={pkg.code} value={pkg.code}>
                          {pkg.name}
                        </option>
                      ))}
                    </SearchableSelect>
                  </FormField>
                )}
              </div>

              <div className="flex justify-end border-t border-slate-100 pt-4">
                <button
                  type="submit"
                  disabled={generating}
                  className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {generating ? 'Generando Planilla PDF...' : 'Generar Planilla Oficial (PDF + QR)'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: HISTORIAL DE DOCUMENTOS EMITIDOS (doc_emitidos en DataTable)   */}
      {/* ===================================================================== */}
      {activeTab === 'HISTORY' && (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Filtrar por Tipo de Documento">
              <SearchableSelect
                value={historyKindFilter}
                onChange={(e) => setHistoryKindFilter(e.target.value)}
                className={fieldInputClass(false)}
              >
                {DOC_KIND_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Estado de Vigencia QR">
              <SearchableSelect
                value={historyStatusFilter}
                onChange={(e) => setHistoryStatusFilter(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todos los estados</option>
                <option value="VALID">Válidos / Vigentes</option>
                <option value="REVOKED">Anulados / Revocados</option>
              </SearchableSelect>
            </FormField>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() => void loadHistory()}
                disabled={loadingHistory}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
                Recargar Historial
              </button>
            </div>
          </div>

          <DataTable
            title="Historial de Documentos Oficiales Emitidos (doc_emitidos)"
            exportFilename="documentos_emitidos_qr"
            schoolName={schoolName}
            data={issuedDocs}
            getRowKey={(d) => d.id}
            emptyMessage="Aún no se han emitido documentos PDF registrados en esta vista."
            columns={[
              {
                key: 'code',
                header: 'Código QR',
                render: (d) => (
                  <div>
                    <p className="font-mono text-xs font-bold text-slate-900">
                      {d.verificationCode}
                    </p>
                    <p className="font-mono text-[10px] text-slate-400">
                      SHA256: {d.sha256Checksum.slice(0, 12)}…
                    </p>
                  </div>
                ),
                exportValue: (d) => d.verificationCode,
              },
              {
                key: 'kind',
                header: 'Tipo / Plantilla',
                render: (d) => (
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      {d.documentKindLabel}
                      {d.consecutiveNumber != null && (
                        <span className="ml-1.5 rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-800">
                          Nro. {d.consecutiveNumber}
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {typeof d.metadata.certificateTemplateCode === 'string'
                        ? d.metadata.certificateTemplateCode
                        : typeof d.metadata.templatePackageName === 'string'
                          ? d.metadata.templatePackageName
                          : 'Plantilla institucional'}
                    </p>
                  </div>
                ),
                exportValue: (d) => d.documentKindLabel,
              },
              {
                key: 'subject',
                header: 'Estudiante / Grupo',
                render: (d) => (
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      {d.student?.fullName ||
                        (typeof d.metadata.groupLabel === 'string'
                          ? d.metadata.groupLabel
                          : 'Documento grupal')}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {[
                        d.student ? `${d.student.documentType} ${d.student.documentNumber}` : '',
                        typeof d.metadata.groupLabel === 'string' && d.student
                          ? d.metadata.groupLabel
                          : '',
                        typeof d.metadata.periodName === 'string' ? d.metadata.periodName : '',
                        typeof d.metadata.subjectName === 'string' ? d.metadata.subjectName : '',
                        d.academicYearCode ? `Año ${d.academicYearCode}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                ),
                exportValue: (d) =>
                  d.student?.fullName ||
                  (typeof d.metadata.groupLabel === 'string' ? d.metadata.groupLabel : ''),
              },
              {
                key: 'issued',
                header: 'Emisión',
                render: (d) => (
                  <div>
                    <p className="text-xs text-slate-800">
                      {new Date(d.issuedAt).toLocaleString('es-CO')}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {d.issuedBy?.fullName || d.issuedBy?.email || 'Sistema'} ·{' '}
                      {(d.sizeBytes / 1024).toFixed(1)} KB
                    </p>
                  </div>
                ),
                exportValue: (d) => new Date(d.issuedAt).toISOString(),
              },
              {
                key: 'status',
                header: 'Estado',
                render: (d) =>
                  d.status === 'VALID' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" />
                      VÁLIDO
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-800">
                      <Ban className="h-3 w-3" />
                      ANULADO
                    </span>
                  ),
                exportValue: (d) => d.status,
              },
              {
                key: 'actions',
                header: 'Acciones',
                excludeFromExport: true,
                render: (d) => (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewTarget({
                          id: d.id,
                          title: d.documentKindLabel,
                          filename: d.filename,
                          verificationCode: d.verificationCode,
                          sha256Checksum: d.sha256Checksum,
                          downloadUrl: d.downloadUrl,
                          previewUrl: d.previewUrl,
                          sizeBytes: d.sizeBytes,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                    >
                      <Eye className="h-3 w-3" />
                      Ver
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDirectDownload(d)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3 w-3" />
                      PDF
                    </button>
                    <Link
                      href={`/verificar/${encodeURIComponent(d.verificationCode)}`}
                      target="_blank"
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                    >
                      <QrCode className="h-3 w-3" />
                      QR
                    </Link>
                    {workspace?.capabilities.canRevokeDocuments && d.status === 'VALID' && (
                      <button
                        type="button"
                        onClick={() => {
                          setRevokingDoc(d);
                          setRevokeReason('');
                          setRevokeError('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Ban className="h-3 w-3" />
                        Anular
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: CENTRO DE DISEÑO DOCUMENTAL MODULAR (4 CAPAS + NIVELES + FIRMAS)*/}
      {/* ===================================================================== */}
      {activeTab === 'TEMPLATES' && roleMode === 'ADMIN' && (
        <DocumentTemplateStudio
          token={token}
          schoolName={schoolName}
          initialStudioTab={studioTabInternal}
          initialCertificateCode={studioCertCodeInternal}
          onCertificatesChanged={() => {
            void loadCertificateTemplates();
            onCertificatesChanged?.();
          }}
          onNavigateToSignatures={onNavigateToSignatures}
          onNavigateToInstitution={onNavigateToInstitution}
        />
      )}

      {/* Modal liviano de Búsqueda en Vivo de Estudiante (Nombres o Identificación, máx. 10) */}
      <CertificateStudentCaptureModal
        open={certCaptureModalOpen}
        token={token}
        initialQuery={capturedStudentLookup?.student?.documentNumber ?? ''}
        onClose={() => setCertCaptureModalOpen(false)}
        onSelectStudent={(picked) => void handlePickStudentFromModal(picked)}
      />

      {/* Modal Vista Previa PDF sin emitir (Certificados) */}
      {certPreviewModal.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-3 backdrop-blur-xs sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={certPreviewModal.title}
        >
          <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-slate-900">
                  {certPreviewModal.title}
                </h3>
                <p className="truncate text-[11px] text-slate-500">
                  Vista previa sin consumir consecutivo anual ni registrar en el historial oficial.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCertPreviewPrintPanelOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    certPreviewPrintPanelOpen
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Ajustar impresión y espacios
                </button>
                {certPreviewModal.blobUrl && (
                  <a
                    href={certPreviewModal.blobUrl}
                    download={certPreviewModal.filename}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:opacity-90"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar muestra
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setCertPreviewPrintPanelOpen(false);
                    setCertPreviewModal((prev) => {
                      if (prev.blobUrl) URL.revokeObjectURL(prev.blobUrl);
                      return {
                        open: false,
                        loading: false,
                        blobUrl: null,
                        filename: 'vista_previa.pdf',
                        title: '',
                      };
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                  Cerrar
                </button>
              </div>
            </div>
            {certPreviewPrintPanelOpen && selectedCertTemplate && (
              <div className="border-b border-slate-200 bg-white px-5 py-3">
                <CertificatePrintSettingsPanel
                  compact
                  value={certPrintLayout}
                  onChange={setCertPrintLayout}
                  pageFormat={certPageFormat}
                  onPageFormatChange={setCertPageFormat}
                  onReset={() => {
                    const resetLayout = { ...DEFAULT_CERTIFICATE_PRINT_LAYOUT };
                    setCertPrintLayout(resetLayout);
                    setCertPageFormat('LETTER');
                  }}
                  onApplyPreview={() => void handlePreviewCertificatePdf()}
                  applyingPreview={certPreviewModal.loading}
                  onSaveToTemplate={
                    workspace?.capabilities.canSelectTemplates
                      ? () => void handleSaveCertPrintLayoutToTemplate()
                      : undefined
                  }
                  savingToTemplate={savingCertPrintLayout}
                  saveLabel="Guardar en plantilla"
                />
              </div>
            )}
            <div className="flex-1 bg-slate-100">
              {certPreviewModal.loading ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-600">
                  <Loader2 className="h-7 w-7 animate-spin text-blue-700" />
                  Generando vista previa PDF con los datos del estudiante...
                </div>
              ) : certPreviewModal.blobUrl ? (
                <iframe
                  src={certPreviewModal.blobUrl}
                  title={certPreviewModal.title}
                  className="h-full w-full border-0 bg-white"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Visor Modal PDF Real */}
      <PdfPreviewModal
        target={previewTarget}
        token={token}
        onClose={() => setPreviewTarget(null)}
      />

      {/* Modal de confirmación de anulación de documento */}
      {revokingDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmRevoke}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-100 text-red-700">
                  <Ban className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Anular Documento Oficial Emitido
                  </h3>
                  <p className="font-mono text-[11px] text-slate-500">
                    {revokingDoc.verificationCode} · {revokingDoc.documentKindLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRevokingDoc(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-xs text-slate-600">
              Esta acción queda auditada en <code>aud_eventos</code>. Quien escanee el código QR
              verá inmediatamente el aviso de <strong>DOCUMENTO ANULADO / REVOCADO</strong>.
            </p>

            <div className="mt-4">
              <FormField label="Motivo de Anulación" required error={revokeError}>
                <textarea
                  rows={3}
                  value={revokeReason}
                  onChange={(e) => {
                    setRevokeReason(e.target.value);
                    setRevokeError('');
                  }}
                  placeholder="Ej. Corrección de calificación o datos del estudiante; reemplazado por nuevo folio."
                  className={fieldInputClass(Boolean(revokeError))}
                />
              </FormField>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokingDoc(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={revokingBusy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-60"
              >
                {revokingBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Ban className="h-3.5 w-3.5" />
                )}
                Confirmar Anulación
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
