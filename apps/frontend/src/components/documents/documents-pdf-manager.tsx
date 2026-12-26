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
  Palette,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { DocumentKindCode } from '@cincod/shared-types';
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
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { deriveAcademicCascade } from '@/lib/academic-cascade';
import { apiDownloadBlob, apiFetch } from '@/lib/api';
import { DocumentTemplateStudio } from './document-template-studio';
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
  singleView?: boolean;
  hideHeader?: boolean;
  initialGroupId?: string;
  initialSubjectId?: string;
  onNavigateToInstitution?: () => void;
  onNavigateToSignatures?: () => void;
}

const DOC_KIND_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todos los tipos' },
  { value: 'FICHA_MATRICULA', label: 'Ficha de Matrícula' },
  { value: 'BOLETIN_PERIODO', label: 'Boletín 5D por Periodo' },
  { value: 'BOLETIN_ANUAL', label: 'Informe Final Anual 5D' },
  { value: 'CERTIFICADO_ESTUDIO', label: 'Certificado de Estudio' },
  { value: 'CERTIFICADO_NOTAS', label: 'Certificado de Calificaciones' },
  { value: 'CERTIFICADO_MATRICULA', label: 'Constancia de Matrícula' },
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
  singleView = false,
  hideHeader = false,
  initialGroupId,
  initialSubjectId,
  onNavigateToInstitution,
  onNavigateToSignatures,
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

  // Formulario Certificados QR / Documentos de Estudiante
  const [certKind, setCertKind] = useState<
    'CERTIFICADO_ESTUDIO' | 'CERTIFICADO_NOTAS' | 'CERTIFICADO_MATRICULA' | 'FICHA_MATRICULA'
  >('CERTIFICADO_ESTUDIO');
  const [certEnrollmentId, setCertEnrollmentId] = useState('');
  const [certPurpose, setCertPurpose] = useState('');
  const [certObservations, setCertObservations] = useState('');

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
    if (initialDocumentKind === 'BOLETIN_PERIODO' || initialDocumentKind === 'BOLETIN_ANUAL') {
      setReportKind(initialDocumentKind);
    } else if (
      initialDocumentKind === 'CERTIFICADO_ESTUDIO' ||
      initialDocumentKind === 'CERTIFICADO_NOTAS' ||
      initialDocumentKind === 'CERTIFICADO_MATRICULA' ||
      initialDocumentKind === 'FICHA_MATRICULA'
    ) {
      setCertKind(initialDocumentKind);
    } else if (
      initialDocumentKind === 'PLANILLA_NOTAS' ||
      initialDocumentKind === 'PLANILLA_ASISTENCIA' ||
      initialDocumentKind === 'LISTA_ESTUDIANTES'
    ) {
      setRosterKind(initialDocumentKind);
    }
  }, [initialTab, initialDocumentKind]);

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
      setCertEnrollmentId((prev) =>
        visiblePickerStudents.some((r) => r.enrollmentId === prev)
          ? prev
          : visiblePickerStudents[0].enrollmentId,
      );
    } else {
      setReportEnrollmentId('');
      setCertEnrollmentId('');
    }
  }, [visiblePickerStudents]);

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

  async function handleGenerateCertificate(e: FormEvent) {
    e.preventDefault();
    if (!certEnrollmentId) {
      setFormErrors({ enrollmentId: 'Selecciona el estudiante para emitir el certificado.' });
      toast.warning('Selecciona un estudiante', 'Debes elegir una matrícula válida.');
      return;
    }

    await executeGenerate({
      documentKind: certKind,
      enrollmentId: certEnrollmentId,
      ...(selectedPackageCode ? { packageCode: selectedPackageCode } : {}),
      ...(certPurpose.trim() ? { purpose: certPurpose.trim() } : {}),
      ...(certObservations.trim() ? { observations: certObservations.trim() } : {}),
    });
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
                QR: {lastGenerated.verificationCode} · Plantilla:{' '}
                {lastGenerated.templatePackageName} · SHA-256:{' '}
                {lastGenerated.sha256Checksum.slice(0, 16)}…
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
      {/* ===================================================================== */}
      {activeTab !== 'HISTORY' && activeTab !== 'TEMPLATES' && (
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
      {/* TAB 2: CERTIFICADOS Y CONSTANCIAS OFICIALES CON QR                    */}
      {/* ===================================================================== */}
      {activeTab === 'CERTIFICATES' && roleMode === 'ADMIN' && (
        <form onSubmit={handleGenerateCertificate} className="space-y-5">
          <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
            <FormField label="Tipo de Documento / Certificado Oficial" required icon={FileBadge2}>
              <SearchableSelect
                value={certKind}
                onChange={(e) =>
                  setCertKind(
                    e.target.value as
                      | 'CERTIFICADO_ESTUDIO'
                      | 'CERTIFICADO_NOTAS'
                      | 'CERTIFICADO_MATRICULA'
                      | 'FICHA_MATRICULA',
                  )
                }
                className={fieldInputClass(false)}
              >
                <option value="CERTIFICADO_ESTUDIO">Certificado de Estudio</option>
                <option value="CERTIFICADO_NOTAS">Certificado Oficial de Calificaciones</option>
                <option value="CERTIFICADO_MATRICULA">Constancia Oficial de Matrícula</option>
                <option value="FICHA_MATRICULA">Ficha Oficial de Matrícula (SIMAT)</option>
              </SearchableSelect>
            </FormField>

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
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={`Estudiante Titular ${loadingStudents ? '(cargando...)' : `(${visiblePickerStudents.length})`}`}
              required
              error={formErrors.enrollmentId}
            >
              <SearchableSelect
                value={certEnrollmentId}
                onChange={(e) => setCertEnrollmentId(e.target.value)}
                className={fieldInputClass(Boolean(formErrors.enrollmentId))}
              >
                {visiblePickerStudents.length === 0 && (
                  <option value="">— Sin matrículas en el filtro —</option>
                )}
                {visiblePickerStudents.map((st) => (
                  <option key={st.enrollmentId} value={st.enrollmentId}>
                    {st.student.fullName} ({st.student.documentType} {st.student.documentNumber}) ·{' '}
                    {st.groupLabel}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField
              label="Propósito / Destinatario (opcional)"
              error={formErrors.purpose}
              hint="Aparecerá al cierre: 'Se expide el presente documento ...'"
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

          <FormField label="Observaciones Adicionales (opcional)" error={formErrors.observations}>
            <textarea
              rows={2}
              value={certObservations}
              onChange={(e) => setCertObservations(e.target.value)}
              placeholder="Notas aclaratorias opcionales para incluir en el cuerpo del certificado..."
              className={fieldInputClass(Boolean(formErrors.observations))}
            />
          </FormField>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <QrCode className="h-4 w-4 text-blue-700" />
              Cada certificado incluye un código QR único verificable públicamente en{' '}
              <code>/verificar/&lt;código&gt;</code> y firmas digitales de Rectoría y Secretaría.
            </p>
            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {generating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileCheck2 className="h-4 w-4" />
              )}
              {generating ? 'Emitiendo Certificado...' : 'Emitir Certificado Oficial (PDF + QR)'}
            </button>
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
                    <p className="text-xs font-semibold text-slate-900">{d.documentKindLabel}</p>
                    <p className="text-[11px] text-slate-500">
                      {typeof d.metadata.templatePackageName === 'string'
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
          onNavigateToSignatures={onNavigateToSignatures}
          onNavigateToInstitution={onNavigateToInstitution}
        />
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
