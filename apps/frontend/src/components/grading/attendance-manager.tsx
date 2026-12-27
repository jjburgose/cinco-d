'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarCheck,
  CheckCheck,
  CheckCircle2,
  Clock,
  FileCheck2,
  History,
  Loader2,
  Pencil,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { formatAcademicGroupLabel } from '@cincod/shared-validation';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { deriveAcademicCascade } from '@/lib/academic-cascade';
import { apiFetch } from '@/lib/api';
import type {
  AttendanceRecordHistoryItem,
  AttendanceSheetResponse,
  AttendanceStatusType,
  AttendanceSummaryResponse,
  AttendanceWorkspaceResponse,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  PdfPreviewModal,
  type PdfPreviewTarget,
} from '@/components/documents/pdf-preview-modal';
import type { GeneratedDocumentResult } from '@/components/documents/types';
import { PeriodCalendarAlertBanner } from './period-calendar-alert-banner';

interface AttendanceManagerProps {
  token: string;
  schoolName?: string;
  roleMode: 'ADMIN' | 'TEACHER';
  initialGroupId?: string;
  initialSubjectId?: string;
}

const STATUS_META: Record<
  AttendanceStatusType,
  { label: string; short: string; activeCls: string; badgeCls: string }
> = {
  PRESENT: {
    label: 'Presente',
    short: 'P',
    activeCls: 'bg-emerald-600 text-white border-emerald-600',
    badgeCls: 'bg-emerald-100 text-emerald-800',
  },
  ABSENT: {
    label: 'Ausente',
    short: 'A',
    activeCls: 'bg-red-600 text-white border-red-600',
    badgeCls: 'bg-red-100 text-red-800',
  },
  LATE: {
    label: 'Retardo',
    short: 'R',
    activeCls: 'bg-amber-500 text-white border-amber-500',
    badgeCls: 'bg-amber-100 text-amber-800',
  },
  EXCUSED: {
    label: 'Excusa',
    short: 'E',
    activeCls: 'bg-blue-600 text-white border-blue-600',
    badgeCls: 'bg-blue-100 text-blue-800',
  },
};

export function AttendanceManager({
  token,
  schoolName,
  roleMode,
  initialGroupId,
  initialSubjectId,
}: AttendanceManagerProps) {
  const toast = useToast();
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfPreviewTarget, setPdfPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  const [workspace, setWorkspace] = useState<AttendanceWorkspaceResponse | null>(null);
  const [activeTab, setActiveTab] = useState<'TAKE' | 'HISTORY' | 'SUMMARY'>('TAKE');

  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedCampusId, setSelectedCampusId] = useState('');
  const [selectedShiftId, setSelectedShiftId] = useState('');
  const [selectedGradeId, setSelectedGradeId] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState(initialGroupId ?? '');
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState(initialSubjectId ?? '');
  const [attendanceDate, setAttendanceDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Toma de asistencia
  const [sheet, setSheet] = useState<AttendanceSheetResponse | null>(null);
  const [drafts, setDrafts] = useState<
    Record<string, { status: AttendanceStatusType; excuseNote: string }>
  >({});

  // Historial y excusas
  const [history, setHistory] = useState<AttendanceRecordHistoryItem[]>([]);
  const [historyStatusFilter, setHistoryStatusFilter] = useState('');
  const [editingRecord, setEditingRecord] = useState<AttendanceRecordHistoryItem | null>(null);
  const [editStatus, setEditStatus] = useState<AttendanceStatusType>('EXCUSED');
  const [editNote, setEditNote] = useState('');

  // Resumen
  const [summary, setSummary] = useState<AttendanceSummaryResponse | null>(null);

  const loadWorkspace = useCallback(async () => {
    try {
      const ws = await apiFetch<AttendanceWorkspaceResponse>('/api/attendance/workspace', { token });
      setWorkspace(ws);

      const defaultYear =
        ws.years.find((y) => y.status === 'VIGENTE' || y.isCurrent) ?? ws.years[0];
      const nextYearId =
        selectedYearId && ws.years.some((y) => y.id === selectedYearId)
          ? selectedYearId
          : defaultYear?.id || '';
      setSelectedYearId(nextYearId);

      const yearGroups = ws.groups.filter((g) => !nextYearId || g.academicYearId === nextYearId);
      const initMatch = initialGroupId ? ws.groups.find((g) => g.id === initialGroupId) : null;
      if (initMatch) {
        setSelectedYearId(initMatch.academicYearId);
        setSelectedCampusId(initMatch.campus.id);
        setSelectedShiftId(initMatch.shift.id);
        setSelectedGradeId(initMatch.gradeLevel.id);
      }
      const nextGroupId = initialGroupId || selectedGroupId || yearGroups[0]?.id || ws.groups[0]?.id || '';
      setSelectedGroupId(nextGroupId);

      const yearPeriods = ws.periods.filter((p) => !nextYearId || p.academicYearId === nextYearId);
      if (!selectedPeriodId && yearPeriods.length > 0) {
        const openP = yearPeriods.find((p) => p.status === 'OPEN') ?? yearPeriods[0];
        setSelectedPeriodId(openP.id);
      }

      if (initialSubjectId) {
        setSelectedSubjectId(initialSubjectId);
      } else if (roleMode === 'TEACHER' && nextGroupId) {
        const isHomeroom = ws.homeroomGroupIds.includes(nextGroupId);
        if (!isHomeroom) {
          const firstAssign = ws.assignments.find((a) => a.academicGroupId === nextGroupId);
          if (firstAssign) setSelectedSubjectId(firstAssign.subjectId);
        }
      }
    } catch (err) {
      toast.error(
        'No se pudo cargar el módulo de asistencia',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, [token, initialGroupId, initialSubjectId, roleMode, selectedYearId, selectedGroupId, selectedPeriodId, toast]);

  useEffect(() => {
    void loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (initialGroupId) setSelectedGroupId(initialGroupId);
    if (initialSubjectId !== undefined) setSelectedSubjectId(initialSubjectId);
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

  const filteredPeriods = useMemo(
    () => (workspace?.periods ?? []).filter((p) => !selectedYearId || p.academicYearId === selectedYearId),
    [workspace, selectedYearId],
  );

  const groupSubjects = useMemo(() => {
    if (!workspace) return [];
    if (roleMode === 'TEACHER') {
      const map = new Map<string, { id: string; code: string; name: string }>();
      for (const a of workspace.assignments) {
        if (!selectedGroupId || a.academicGroupId === selectedGroupId) {
          map.set(a.subject.id, a.subject);
        }
      }
      return Array.from(map.values());
    }
    return workspace.subjects;
  }, [workspace, roleMode, selectedGroupId]);

  const canSelectDaily = useMemo(() => {
    if (!workspace) return false;
    if (roleMode === 'ADMIN') return true;
    return workspace.homeroomGroupIds.includes(selectedGroupId);
  }, [workspace, roleMode, selectedGroupId]);

  useEffect(() => {
    if (!workspace) return;
    if (filteredGroups.length === 0) {
      if (selectedGroupId) setSelectedGroupId('');
    } else if (!filteredGroups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(filteredGroups[0].id);
    }
    if (filteredPeriods.length > 0 && !filteredPeriods.some((p) => p.id === selectedPeriodId)) {
      const openP = filteredPeriods.find((p) => p.status === 'OPEN') ?? filteredPeriods[0];
      setSelectedPeriodId(openP.id);
    }
  }, [workspace, filteredGroups, filteredPeriods, selectedGroupId, selectedPeriodId]);

  // Si un docente selecciona un grupo donde NO es director de grupo, preseleccionar su primera asignatura en ese grupo
  useEffect(() => {
    if (roleMode === 'TEACHER' && !canSelectDaily && !selectedSubjectId && groupSubjects.length > 0) {
      setSelectedSubjectId(groupSubjects[0].id);
    }
  }, [roleMode, canSelectDaily, selectedSubjectId, groupSubjects]);

  const loadSheet = useCallback(async () => {
    if (!selectedGroupId || !selectedPeriodId || !attendanceDate) {
      setSheet(null);
      return;
    }
    setLoadingSheet(true);
    try {
      const qs = new URLSearchParams({
        academicGroupId: selectedGroupId,
        academicPeriodId: selectedPeriodId,
        attendanceDate,
      });
      if (selectedSubjectId) qs.set('subjectId', selectedSubjectId);
      const res = await apiFetch<AttendanceSheetResponse>(`/api/attendance/sheet?${qs.toString()}`, {
        token,
      });
      setSheet(res);

      const nextDrafts: Record<string, { status: AttendanceStatusType; excuseNote: string }> = {};
      for (const row of res.rows) {
        nextDrafts[row.enrollmentId] = {
          status: row.status ?? 'PRESENT',
          excuseNote: row.excuseNote ?? '',
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      setSheet(null);
      toast.error('No se pudo cargar la lista de asistencia', err instanceof Error ? err.message : '');
    } finally {
      setLoadingSheet(false);
    }
  }, [token, selectedGroupId, selectedPeriodId, attendanceDate, selectedSubjectId, toast]);

  const loadHistory = useCallback(async () => {
    if (!selectedGroupId) return;
    try {
      const qs = new URLSearchParams({ academicGroupId: selectedGroupId });
      if (selectedPeriodId) qs.set('academicPeriodId', selectedPeriodId);
      if (selectedSubjectId) qs.set('subjectId', selectedSubjectId);
      if (historyStatusFilter) qs.set('status', historyStatusFilter);
      const res = await apiFetch<AttendanceRecordHistoryItem[]>(
        `/api/attendance/records?${qs.toString()}`,
        { token },
      );
      setHistory(res);
    } catch (err) {
      toast.error('No se pudo cargar el historial de asistencia', err instanceof Error ? err.message : '');
    }
  }, [token, selectedGroupId, selectedPeriodId, selectedSubjectId, historyStatusFilter, toast]);

  const loadSummary = useCallback(async () => {
    if (!selectedGroupId) return;
    try {
      const qs = new URLSearchParams({ academicGroupId: selectedGroupId });
      if (selectedPeriodId) qs.set('academicPeriodId', selectedPeriodId);
      if (selectedSubjectId) qs.set('subjectId', selectedSubjectId);
      const res = await apiFetch<AttendanceSummaryResponse>(
        `/api/attendance/summary?${qs.toString()}`,
        { token },
      );
      setSummary(res);
    } catch (err) {
      toast.error('No se pudo cargar el resumen de asistencia', err instanceof Error ? err.message : '');
    }
  }, [token, selectedGroupId, selectedPeriodId, selectedSubjectId, toast]);

  useEffect(() => {
    if (activeTab === 'TAKE') void loadSheet();
    else if (activeTab === 'HISTORY') void loadHistory();
    else if (activeTab === 'SUMMARY') void loadSummary();
  }, [activeTab, loadSheet, loadHistory, loadSummary]);

  function markAllPresent() {
    if (!sheet) return;
    const next: Record<string, { status: AttendanceStatusType; excuseNote: string }> = {};
    for (const row of sheet.rows) {
      next[row.enrollmentId] = { status: 'PRESENT', excuseNote: '' };
    }
    setDrafts(next);
  }

  async function handleSaveSheet() {
    if (!sheet || sheet.rows.length === 0) return;
    setSaving(true);
    try {
      const records = sheet.rows.map((r) => ({
        enrollmentId: r.enrollmentId,
        status: drafts[r.enrollmentId]?.status ?? 'PRESENT',
        excuseNote: drafts[r.enrollmentId]?.excuseNote?.trim() || null,
      }));
      const res = await apiFetch<{ savedCount: number; highAbsenceAlertsCount: number }>(
        '/api/attendance/sheet',
        {
          method: 'PUT',
          token,
          body: {
            academicGroupId: sheet.group.id,
            academicPeriodId: sheet.period.id,
            subjectId: selectedSubjectId || null,
            attendanceDate,
            records,
          },
        },
      );
      toast.success(
        `Asistencia guardada (${res.savedCount} estudiantes)`,
        res.highAbsenceAlertsCount > 0
          ? `Se emitieron ${res.highAbsenceAlertsCount} alerta(s) SSE de ausentismo SIMPADE.`
          : 'Faltas sincronizadas con las planillas 5D del periodo.',
      );
      await loadSheet();
    } catch (err) {
      toast.error('Error guardando asistencia', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveExcuseEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingRecord) return;
    setSaving(true);
    try {
      await apiFetch(`/api/attendance/records/${editingRecord.id}`, {
        method: 'PATCH',
        token,
        body: {
          status: editStatus,
          excuseNote: editNote.trim() || null,
        },
      });
      toast.success('Registro actualizado', editingRecord.student.fullName);
      setEditingRecord(null);
      await loadHistory();
    } catch (err) {
      toast.error('Error actualizando registro', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  if (loadingWorkspace) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  if (roleMode === 'TEACHER' && workspace && workspace.groups.length === 0) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-900">
        <p className="font-bold">Sin grupos asignados para control de asistencia (ABAC-01)</p>
        <p className="mt-1">
          Aún no tienes grupos en tu carga docente ni direcciones de grupo asignadas.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <CalendarCheck className="h-5 w-5 text-blue-700" />
            Control de Asistencia y Alertas Tempranas
          </h1>
          <p className="text-xs text-slate-500">
            Registro diario o por asignatura (<code>asi_asistencias</code>) con sincronización
            automática de faltas en planillas 5D y alertas SSE SIMPADE.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generatingPdf || !selectedGroupId || !selectedPeriodId}
            onClick={async () => {
              setGeneratingPdf(true);
              try {
                const res = await apiFetch<GeneratedDocumentResult>('/api/documents/generate', {
                  method: 'POST',
                  token,
                  body: {
                    documentKind: 'PLANILLA_ASISTENCIA',
                    academicGroupId: selectedGroupId,
                    academicPeriodId: selectedPeriodId,
                    ...(selectedSubjectId ? { subjectId: selectedSubjectId } : {}),
                    includeBlankRows: 3,
                  },
                });
                toast.success('Planilla de Asistencia PDF generada', `QR: ${res.verificationCode}`);
                setPdfPreviewTarget({
                  id: res.id,
                  title: res.documentKindLabel,
                  filename: res.filename,
                  verificationCode: res.verificationCode,
                  sha256Checksum: res.sha256Checksum,
                  downloadUrl: res.downloadUrl,
                  previewUrl: res.previewUrl,
                  sizeBytes: res.sizeBytes,
                });
              } catch (err) {
                toast.error(
                  'No se pudo generar la Planilla PDF',
                  err instanceof Error ? err.message : '',
                );
              } finally {
                setGeneratingPdf(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
          >
            {generatingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Printer className="h-3.5 w-3.5" />
            )}
            {generatingPdf ? 'Generando PDF...' : 'Planilla PDF'}
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'TAKE') void loadSheet();
              else if (activeTab === 'HISTORY') void loadHistory();
              else void loadSummary();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingSheet ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </div>

      {/* Filtros dependientes en cascada: Año → Sede → Jornada → Grado → Grupo + Periodo + Alcance + Fecha */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label="Año Lectivo">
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
                  {y.name} ({y.yearCode}){' '}
                  {y.status === 'VIGENTE' || y.isCurrent
                    ? '★ Vigente'
                    : y.status === 'FINALIZADO' || y.isClosed
                      ? '(Finalizado · Histórico)'
                      : ''}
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
        </div>

        <div className="grid gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label="Grupo Académico">
            <SearchableSelect
              value={selectedGroupId}
              onChange={(e) => setSelectedGroupId(e.target.value)}
              className={fieldInputClass(false)}
            >
              {filteredGroups.length === 0 && <option value="">— Sin grupos —</option>}
              {filteredGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {formatAcademicGroupLabel(g)} · {g.campus.name}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Periodo">
            <SearchableSelect
              value={selectedPeriodId}
              onChange={(e) => setSelectedPeriodId(e.target.value)}
              className={fieldInputClass(false)}
            >
              {filteredPeriods.length === 0 && <option value="">— Sin periodos —</option>}
              {filteredPeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.periodNumber} · {p.name}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Alcance (Diaria / Clase)">
            <SearchableSelect
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className={fieldInputClass(false)}
            >
              {canSelectDaily && <option value="">Asistencia Diaria General</option>}
              {groupSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  Clase: {s.name}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Fecha">
            <input
              type="date"
              value={attendanceDate}
              onChange={(e) => setAttendanceDate(e.target.value)}
              className={fieldInputClass(false)}
            />
          </FormField>
        </div>
      </div>

      {/* Alerta visual de calendario académico y tiempo para cierre del periodo */}
      <PeriodCalendarAlertBanner
        period={filteredPeriods.find((p) => p.id === selectedPeriodId) ?? null}
        allYearPeriods={filteredPeriods}
        enablePeriodRecovery={false}
        warningDaysThreshold={workspace?.periodClosingAlertDays ?? 5}
        contextLabel="ATTENDANCE"
      />

      <FormTabs
        activeTab={activeTab}
        onChange={(id) => {
          setActiveTab(id as typeof activeTab);
          setEditingRecord(null);
        }}
        tabs={[
          { id: 'TAKE', label: 'Toma de Lista', icon: UserCheck },
          {
            id: 'HISTORY',
            label: 'Historial y Excusas',
            icon: History,
            badgeCount: history.length || undefined,
          },
          { id: 'SUMMARY', label: 'Resumen y Alertas SIMPADE', icon: BarChart3 },
        ]}
      />

      {/* TAB 1: TOMA DE ASISTENCIA */}
      {activeTab === 'TAKE' && (
        <div className="space-y-4">
          {!sheet ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              Selecciona grupo, periodo y fecha para tomar asistencia.
            </div>
          ) : (
            <>
              {sheet.writeBlockedReason && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>{sheet.writeBlockedReason}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2 text-xs font-semibold">
                  <span className="rounded-lg bg-slate-100 px-3 py-1 text-slate-800">
                    Total: {sheet.summary.totalStudents}
                  </span>
                  <span className="rounded-lg bg-emerald-100 px-3 py-1 text-emerald-800">
                    Presentes: {Object.values(drafts).filter((d) => d.status === 'PRESENT').length}
                  </span>
                  <span className="rounded-lg bg-red-100 px-3 py-1 text-red-800">
                    Ausentes: {Object.values(drafts).filter((d) => d.status === 'ABSENT').length}
                  </span>
                  <span className="rounded-lg bg-amber-100 px-3 py-1 text-amber-800">
                    Retardos: {Object.values(drafts).filter((d) => d.status === 'LATE').length}
                  </span>
                  <span className="rounded-lg bg-blue-100 px-3 py-1 text-blue-800">
                    Excusas: {Object.values(drafts).filter((d) => d.status === 'EXCUSED').length}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!sheet.canWriteNow}
                    onClick={markAllPresent}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-45"
                  >
                    <CheckCheck className="h-4 w-4" />
                    Todos Presentes
                  </button>
                  <button
                    type="button"
                    disabled={saving || !sheet.canWriteNow || sheet.rows.length === 0}
                    onClick={handleSaveSheet}
                    className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-45"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Save className="h-4 w-4" />
                    {saving ? 'Guardando...' : 'Guardar Asistencia'}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Estudiante</th>
                      <th className="px-4 py-3 text-center font-semibold">
                        Estado ({sheet.attendanceDate})
                      </th>
                      <th className="px-4 py-3 font-semibold">Nota / Excusa</th>
                      <th className="px-4 py-3 text-center font-semibold">Faltas Periodo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sheet.rows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                          No hay estudiantes matriculados en este grupo.
                        </td>
                      </tr>
                    ) : (
                      sheet.rows.map((row) => {
                        const d = drafts[row.enrollmentId] ?? {
                          status: 'PRESENT' as AttendanceStatusType,
                          excuseNote: '',
                        };
                        return (
                          <tr key={row.enrollmentId} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2.5">
                              <p className="font-semibold text-slate-900">{row.student.fullName}</p>
                              <p className="text-[11px] text-slate-500">
                                {row.student.documentType} {row.student.documentNumber}
                              </p>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex flex-wrap justify-center gap-1.5">
                                {(
                                  ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as AttendanceStatusType[]
                                ).map((st) => {
                                  const isSelected = d.status === st;
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      disabled={!sheet.canWriteNow}
                                      onClick={() =>
                                        setDrafts((prev) => ({
                                          ...prev,
                                          [row.enrollmentId]: { ...d, status: st },
                                        }))
                                      }
                                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                                        isSelected
                                          ? STATUS_META[st].activeCls
                                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                      }`}
                                    >
                                      {STATUS_META[st].label}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="px-4 py-2.5">
                              <input
                                type="text"
                                disabled={!sheet.canWriteNow}
                                value={d.excuseNote}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [row.enrollmentId]: { ...d, excuseNote: e.target.value },
                                  }))
                                }
                                placeholder={
                                  d.status === 'EXCUSED'
                                    ? 'Motivo de la excusa médica o familiar...'
                                    : 'Observación opcional...'
                                }
                                className="w-full rounded-md border border-slate-300 px-2.5 py-1 text-xs focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                              />
                            </td>
                            <td className="px-4 py-2.5 text-center">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                                  row.periodStats.ABSENT >= 3
                                    ? 'bg-red-100 text-red-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {row.periodStats.ABSENT >= 3 && (
                                  <AlertTriangle className="h-3 w-3" />
                                )}
                                {row.periodStats.ABSENT} aus.
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: HISTORIAL Y GESTIÓN DE EXCUSAS */}
      {activeTab === 'HISTORY' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SearchableSelect
              value={historyStatusFilter}
              onChange={(e) => setHistoryStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="">Todos los estados</option>
              <option value="PRESENT">Presentes</option>
              <option value="ABSENT">Ausentes</option>
              <option value="LATE">Retardos</option>
              <option value="EXCUSED">Excusados</option>
            </SearchableSelect>
          </div>

          {editingRecord && (
            <form
              noValidate
              onSubmit={handleSaveExcuseEdit}
              className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4"
            >
              <div className="flex items-center justify-between text-xs font-bold text-blue-950">
                <span>
                  Editar Asistencia / Excusa — {editingRecord.student.fullName} (
                  {editingRecord.attendanceDate})
                </span>
                <button
                  type="button"
                  onClick={() => setEditingRecord(null)}
                  className="rounded p-1 text-slate-500 hover:bg-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField label="Nuevo Estado">
                  <SearchableSelect
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as AttendanceStatusType)}
                    className={fieldInputClass(false)}
                  >
                    <option value="PRESENT">Presente</option>
                    <option value="ABSENT">Ausente</option>
                    <option value="LATE">Retardo</option>
                    <option value="EXCUSED">Excusado</option>
                  </SearchableSelect>
                </FormField>
                <FormField label="Justificación / Excusa" className="sm:col-span-2">
                  <input
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="Ej. Incapacidad médica EPS radicada en coordinación"
                    className={fieldInputClass(false)}
                  />
                </FormField>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingRecord(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Save className="h-3.5 w-3.5" />
                  Actualizar Registro
                </button>
              </div>
            </form>
          )}

          <DataTable
            title="Historial de Asistencia"
            exportFilename="historial_asistencia_5d"
            schoolName={schoolName}
            data={history}
            getRowKey={(r) => r.id}
            emptyMessage="No se encontraron registros de asistencia con los filtros seleccionados."
            columns={[
              {
                key: 'date',
                header: 'Fecha',
                render: (r) => <span className="font-mono font-semibold">{r.attendanceDate}</span>,
                exportValue: (r) => r.attendanceDate,
              },
              {
                key: 'student',
                header: 'Estudiante',
                render: (r) => (
                  <div>
                    <p className="font-semibold text-slate-900">{r.student.fullName}</p>
                    <p className="text-[11px] text-slate-500">
                      {r.student.documentType} {r.student.documentNumber}
                    </p>
                  </div>
                ),
                exportValue: (r) => r.student.fullName,
              },
              {
                key: 'scope',
                header: 'Alcance / Periodo',
                render: (r) => (
                  <div>
                    <p className="font-semibold text-slate-800">
                      {r.subject ? r.subject.name : 'Asistencia Diaria General'}
                    </p>
                    <p className="text-[11px] text-slate-500">{r.academicPeriod.name}</p>
                  </div>
                ),
                exportValue: (r) =>
                  `${r.subject ? r.subject.name : 'Diaria General'} (${r.academicPeriod.name})`,
              },
              {
                key: 'status',
                header: 'Estado',
                render: (r) => (
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${STATUS_META[r.status].badgeCls}`}
                  >
                    {STATUS_META[r.status].label}
                  </span>
                ),
                exportValue: (r) => STATUS_META[r.status].label,
              },
              {
                key: 'note',
                header: 'Excusa / Observación',
                render: (r) => <span className="text-slate-600">{r.excuseNote ?? '—'}</span>,
                exportValue: (r) => r.excuseNote ?? '',
              },
              {
                key: 'actions',
                header: 'Acción',
                excludeFromExport: true,
                render: (r) => (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRecord(r);
                      setEditStatus(r.status);
                      setEditNote(r.excuseNote ?? '');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3 w-3" />
                    Excusa
                  </button>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* TAB 3: RESUMEN Y ALERTAS DE AUSENTISMO SIMPADE */}
      {activeTab === 'SUMMARY' && summary && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase text-slate-500">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Asistencia Global
              </p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900">
                {summary.kpis.overallAttendancePct}%
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase text-slate-500">
                <XCircle className="h-3.5 w-3.5 text-red-600" />
                Ausencias sin Excusa
              </p>
              <p className="mt-1 text-2xl font-extrabold text-red-700">
                {summary.kpis.totalAbsences}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase text-slate-500">
                <Clock className="h-3.5 w-3.5 text-amber-600" />
                Retardos Registrados
              </p>
              <p className="mt-1 text-2xl font-extrabold text-amber-700">
                {summary.kpis.totalLates}
              </p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/60 p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase text-red-700">
                <AlertTriangle className="h-3.5 w-3.5" />
                Alertas SIMPADE
              </p>
              <p className="mt-1 text-2xl font-extrabold text-red-800">
                {summary.kpis.criticalStudentsCount + summary.kpis.watchStudentsCount}
              </p>
              <p className="text-[11px] text-red-700">
                {summary.kpis.criticalStudentsCount} críticas · {summary.kpis.watchStudentsCount} en
                seguimiento
              </p>
            </div>
          </div>

          <DataTable
            title={`Resumen de Asistencia — ${formatAcademicGroupLabel(summary.group)}`}
            exportFilename={`resumen_asistencia_${summary.group.code}`}
            schoolName={schoolName}
            data={summary.students}
            getRowKey={(s) => s.enrollmentId}
            emptyMessage="No hay registros de asistencia para resumir."
            columns={[
              {
                key: 'student',
                header: 'Estudiante',
                render: (s) => (
                  <div>
                    <p className="font-semibold text-slate-900">{s.student.fullName}</p>
                    <p className="text-[11px] text-slate-500">
                      {s.student.documentType} {s.student.documentNumber}
                    </p>
                  </div>
                ),
                exportValue: (s) => s.student.fullName,
              },
              {
                key: 'sessions',
                header: 'Sesiones',
                render: (s) => <span className="font-mono font-semibold">{s.totalSessions}</span>,
                exportValue: (s) => s.totalSessions,
              },
              {
                key: 'present',
                header: 'Presentes',
                render: (s) => (
                  <span className="font-mono text-emerald-700">{s.presentCount}</span>
                ),
                exportValue: (s) => s.presentCount,
              },
              {
                key: 'absent',
                header: 'Ausentes',
                render: (s) => (
                  <span className="font-mono font-bold text-red-700">{s.absentCount}</span>
                ),
                exportValue: (s) => s.absentCount,
              },
              {
                key: 'late',
                header: 'Retardos',
                render: (s) => <span className="font-mono text-amber-700">{s.lateCount}</span>,
                exportValue: (s) => s.lateCount,
              },
              {
                key: 'excused',
                header: 'Excusas',
                render: (s) => <span className="font-mono text-blue-700">{s.excusedCount}</span>,
                exportValue: (s) => s.excusedCount,
              },
              {
                key: 'rate',
                header: '% Asistencia',
                render: (s) => (
                  <span className="font-mono font-bold text-slate-900">
                    {s.attendanceRatePct}%
                  </span>
                ),
                exportValue: (s) => `${s.attendanceRatePct}%`,
              },
              {
                key: 'alert',
                header: 'Alerta SIMPADE',
                render: (s) =>
                  s.alertLevel === 'CRITICAL' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-800">
                      <AlertTriangle className="h-3 w-3" />
                      Crítico
                    </span>
                  ) : s.alertLevel === 'WATCH' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                      <FileCheck2 className="h-3 w-3" />
                      Seguimiento
                    </span>
                  ) : (
                    <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                      Normal
                    </span>
                  ),
                exportValue: (s) => s.alertLevel,
              },
            ]}
          />
        </div>
      )}

      <PdfPreviewModal
        target={pdfPreviewTarget}
        token={token}
        onClose={() => setPdfPreviewTarget(null)}
      />
    </div>
  );
}
