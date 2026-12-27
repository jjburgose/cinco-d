'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  List,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Table2,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { formatAcademicGroupLabel } from '@cincod/shared-validation';
import { DataTable } from '@/components/ui/data-table';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { deriveAcademicCascade } from '@/lib/academic-cascade';
import { apiFetch } from '@/lib/api';
import type {
  AchievementIndicatorItem,
  ConsolidatedResponse,
  GradeActivityItem,
  GradebookSheetResponse,
  GradingWorkspaceResponse,
  PerformanceLevelItem,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  PdfPreviewModal,
  type PdfPreviewTarget,
} from '@/components/documents/pdf-preview-modal';
import type { GeneratedDocumentResult } from '@/components/documents/types';
import { GradebookDispatcher } from './gradebook-dispatcher';
import { PeriodCalendarAlertBanner } from './period-calendar-alert-banner';

export type GradebookTabKey = 'SHEET' | 'ACTIVITIES' | 'INDICATORS' | 'CONSOLIDATED';

interface GradebookManagerProps {
  token: string;
  schoolName?: string;
  roleMode: 'ADMIN' | 'TEACHER';
  initialGroupId?: string;
  initialSubjectId?: string;
  initialTab?: GradebookTabKey;
}

interface DraftRowState {
  numericScore: string;
  recoveryScore: string;
  absencesCount: string;
  teacherComments: string;
  activityScores: Record<string, string>;
}

function matchLevelClient(
  score: number | null,
  levels: PerformanceLevelItem[],
): PerformanceLevelItem | null {
  if (score === null || Number.isNaN(score) || levels.length === 0) return null;
  const exact = levels.find((l) => score >= l.minScore - 1e-6 && score <= l.maxScore + 1e-6);
  if (exact) return exact;
  let best = levels[0];
  let dist = Infinity;
  for (const l of levels) {
    const d = score < l.minScore ? l.minScore - score : score > l.maxScore ? score - l.maxScore : 0;
    if (d < dist) {
      dist = d;
      best = l;
    }
  }
  return best;
}

export function GradebookManager(props: GradebookManagerProps) {
  return <GradebookDispatcher {...props} />;
}

export function LegacyGradebookManager({
  token,
  schoolName,
  roleMode,
  initialGroupId,
  initialSubjectId,
  initialTab = 'SHEET',
}: GradebookManagerProps) {
  const toast = useToast();
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfPreviewTarget, setPdfPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  const [workspace, setWorkspace] = useState<GradingWorkspaceResponse | null>(null);
  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedCampusId, setSelectedCampusId] = useState('');
  const [selectedShiftId, setSelectedShiftId] = useState('');
  const [selectedGradeId, setSelectedGradeId] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState(initialGroupId ?? '');
  const [selectedSubjectId, setSelectedSubjectId] = useState(initialSubjectId ?? '');
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [activeTab, setActiveTab] = useState<GradebookTabKey>(initialTab);

  // Planilla 5D
  const [sheet, setSheet] = useState<GradebookSheetResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftRowState>>({});
  const [sheetViewMode, setSheetViewMode] = useState<'EDIT' | 'TABLE'>('EDIT');
  const [closedModifyReason, setClosedModifyReason] = useState('');
  const [closedReasonError, setClosedReasonError] = useState('');

  // Actividades (LIST / FORM)
  const [activitiesView, setActivitiesView] = useState<'LIST' | 'FORM'>('LIST');
  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const [activityForm, setActivityForm] = useState({
    evaluationComponentId: '',
    title: '',
    description: '',
    weightPct: '100',
    dueDate: '',
  });
  const [activityErrors, setActivityErrors] = useState<FieldErrors>({});

  // Logros (LIST / FORM)
  const [indicatorsView, setIndicatorsView] = useState<'LIST' | 'FORM'>('LIST');
  const [editingIndicatorId, setEditingIndicatorId] = useState<string | null>(null);
  const [indicatorForm, setIndicatorForm] = useState({
    code: '',
    description: '',
  });
  const [indicatorErrors, setIndicatorErrors] = useState<FieldErrors>({});

  // Consolidado anual y nivelación final
  const [consolidated, setConsolidated] = useState<ConsolidatedResponse | null>(null);
  const [loadingConsolidated, setLoadingConsolidated] = useState(false);
  const [recoveryTarget, setRecoveryTarget] = useState<{
    enrollmentId: string;
    studentName: string;
    subjectId: string;
    subjectName: string;
    accumulatedScore: number;
    currentRecovery: number | null;
  } | null>(null);
  const [recoveryScoreInput, setRecoveryScoreInput] = useState('');
  const [recoveryReasonInput, setRecoveryReasonInput] = useState('');

  // Cargar contexto inicial (/api/grading/workspace)
  const loadWorkspace = useCallback(async () => {
    try {
      const ws = await apiFetch<GradingWorkspaceResponse>('/api/grading/workspace', { token });
      setWorkspace(ws);

      const defaultYear =
        ws.years.find((y) => y.status === 'VIGENTE' || y.isCurrent) ?? ws.years[0];
      const nextYearId =
        selectedYearId && ws.years.some((y) => y.id === selectedYearId)
          ? selectedYearId
          : defaultYear?.id || '';
      setSelectedYearId(nextYearId);

      // Si viene initialGroupId/initialSubjectId desde /docente
      if (initialGroupId) {
        const g = ws.groups.find((gr) => gr.id === initialGroupId);
        if (g) {
          setSelectedYearId(g.academicYearId);
          setSelectedCampusId(g.campus.id);
          setSelectedShiftId(g.shift.id);
          setSelectedGradeId(g.gradeLevel.id);
          setSelectedGroupId(g.id);
        }
      } else if (!selectedGroupId && ws.groups.length > 0) {
        const yearGroups = ws.groups.filter((g) => !nextYearId || g.academicYearId === nextYearId);
        const firstGroup = yearGroups[0] ?? ws.groups[0];
        if (firstGroup) setSelectedGroupId(firstGroup.id);
      }

      if (initialSubjectId) {
        setSelectedSubjectId(initialSubjectId);
      } else if (!selectedSubjectId && ws.assignments.length > 0) {
        setSelectedSubjectId(ws.assignments[0].subjectId);
      } else if (!selectedSubjectId && ws.subjects.length > 0) {
        setSelectedSubjectId(ws.subjects[0].id);
      }

      const yearPeriods = ws.periods.filter((p) => !nextYearId || p.academicYearId === nextYearId);
      if (!selectedPeriodId && yearPeriods.length > 0) {
        const openP = yearPeriods.find((p) => p.status === 'OPEN') ?? yearPeriods[0];
        setSelectedPeriodId(openP.id);
      }
    } catch (err) {
      toast.error(
        'No se pudo cargar el espacio de calificaciones 5D',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, [token, initialGroupId, initialSubjectId, selectedYearId, selectedGroupId, selectedSubjectId, selectedPeriodId, toast]);

  useEffect(() => {
    void loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (initialGroupId) setSelectedGroupId(initialGroupId);
    if (initialSubjectId) setSelectedSubjectId(initialSubjectId);
  }, [initialGroupId, initialSubjectId]);

  const filteredPeriods = useMemo(
    () => (workspace?.periods ?? []).filter((p) => !selectedYearId || p.academicYearId === selectedYearId),
    [workspace, selectedYearId],
  );

  const selectedYearObj = useMemo(
    () => (workspace?.years ?? []).find((y) => y.id === selectedYearId) ?? null,
    [workspace, selectedYearId],
  );
  const isViewingHistoricalYear = Boolean(
    selectedYearObj && (selectedYearObj.status === 'FINALIZADO' || selectedYearObj.isClosed),
  );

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
        { onlyActive: roleMode === 'TEACHER' || !isViewingHistoricalYear },
      ),
    [
      workspace,
      selectedYearId,
      selectedCampusId,
      selectedShiftId,
      selectedGradeId,
      roleMode,
      isViewingHistoricalYear,
    ],
  );

  const filteredGroups = cascade.groups;

  const availableSubjectsForGroup = useMemo(() => {
    if (!workspace) return [];
    if (roleMode === 'TEACHER') {
      const assigned = workspace.assignments.filter(
        (a) => !selectedGroupId || a.academicGroupId === selectedGroupId,
      );
      const map = new Map<string, (typeof workspace.subjects)[number]>();
      for (const a of assigned) map.set(a.subject.id, a.subject);
      return Array.from(map.values());
    }
    // En ADMIN mostrar primero las que tienen carga en el grupo, o todas las asignaturas activas
    return workspace.subjects;
  }, [workspace, roleMode, selectedGroupId]);

  const activeAssignment = useMemo(() => {
    if (!workspace || !selectedGroupId || !selectedSubjectId) return null;
    return (
      workspace.assignments.find(
        (a) => a.academicGroupId === selectedGroupId && a.subjectId === selectedSubjectId,
      ) ?? null
    );
  }, [workspace, selectedGroupId, selectedSubjectId]);

  // Ajustar periodo/grupo/asignatura cuando cambia el año lectivo o la cascada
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

  useEffect(() => {
    if (
      availableSubjectsForGroup.length > 0 &&
      !availableSubjectsForGroup.some((s) => s.id === selectedSubjectId)
    ) {
      setSelectedSubjectId(availableSubjectsForGroup[0].id);
    }
  }, [availableSubjectsForGroup, selectedSubjectId]);

  // Cargar planilla 5D
  const loadSheet = useCallback(async () => {
    if (!selectedGroupId || !selectedSubjectId || !selectedPeriodId) {
      setSheet(null);
      return;
    }
    const groupObj = filteredGroups.find((g) => g.id === selectedGroupId);
    const periodObj = filteredPeriods.find((p) => p.id === selectedPeriodId);
    if (!groupObj || !periodObj || groupObj.academicYearId !== periodObj.academicYearId) {
      return;
    }
    setLoadingSheet(true);
    try {
      const qs = new URLSearchParams({
        academicGroupId: selectedGroupId,
        subjectId: selectedSubjectId,
        academicPeriodId: selectedPeriodId,
      });
      const res = await apiFetch<GradebookSheetResponse>(`/api/grading/sheet?${qs.toString()}`, {
        token,
      });
      setSheet(res);

      const nextDrafts: Record<string, DraftRowState> = {};
      for (const row of res.rows) {
        const actMap: Record<string, string> = {};
        for (const act of res.activities) {
          const existingScore = row.activityScores[act.id]?.score;
          actMap[act.id] = existingScore !== undefined ? String(existingScore) : '';
        }
        nextDrafts[row.enrollmentId] = {
          numericScore:
            row.grade !== null
              ? String(row.grade.numericScore)
              : row.computedNumericScore !== null
                ? String(row.computedNumericScore)
                : '',
          recoveryScore:
            row.grade?.recoveryScore !== null && row.grade?.recoveryScore !== undefined
              ? String(row.grade.recoveryScore)
              : '',
          absencesCount: String(row.grade?.absencesCount ?? row.trackedAttendanceAbsences ?? 0),
          teacherComments: row.grade?.teacherComments ?? '',
          activityScores: actMap,
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      setSheet(null);
      toast.error('No se pudo cargar la planilla 5D', err instanceof Error ? err.message : '');
    } finally {
      setLoadingSheet(false);
    }
  }, [token, selectedGroupId, selectedSubjectId, selectedPeriodId, filteredGroups, filteredPeriods, toast]);

  useEffect(() => {
    void loadSheet();
  }, [loadSheet]);

  // Cargar consolidado anual
  const loadConsolidated = useCallback(async () => {
    if (!selectedGroupId) return;
    setLoadingConsolidated(true);
    try {
      const qs = new URLSearchParams({ academicGroupId: selectedGroupId });
      if (roleMode === 'TEACHER' && selectedSubjectId) {
        qs.set('subjectId', selectedSubjectId);
      }
      const res = await apiFetch<ConsolidatedResponse>(`/api/grading/consolidated?${qs.toString()}`, {
        token,
      });
      setConsolidated(res);
    } catch (err) {
      toast.error('No se pudo cargar el consolidado anual', err instanceof Error ? err.message : '');
    } finally {
      setLoadingConsolidated(false);
    }
  }, [token, selectedGroupId, selectedSubjectId, roleMode, toast]);

  useEffect(() => {
    if (activeTab === 'CONSOLIDATED') {
      void loadConsolidated();
    }
  }, [activeTab, loadConsolidated]);

  // Helper de cálculo previo en vivo para cada fila de la planilla
  function previewRowScores(enrollmentId: string) {
    if (!sheet) return { numeric: null as number | null, final: null as number | null };
    const draft = drafts[enrollmentId];
    if (!draft) return { numeric: null, final: null };

    let numeric: number | null = null;
    if (
      sheet.scale.evaluationModel !== 'DIRECT_PERIOD_GRADE' &&
      sheet.activities.length > 0
    ) {
      // Calcular ponderación previa en el cliente
      const hasComps =
        sheet.scale.evaluationModel === 'WEIGHTED_COMPONENTS' &&
        sheet.scale.evaluationComponents.length > 0 &&
        sheet.activities.some((a) => Boolean(a.evaluationComponentId));

      if (hasComps) {
        let compWeighted = 0;
        let compWeightSum = 0;
        for (const comp of sheet.scale.evaluationComponents) {
          const acts = sheet.activities.filter((a) => a.evaluationComponentId === comp.id);
          let aSum = 0;
          let aW = 0;
          for (const a of acts) {
            const raw = draft.activityScores[a.id];
            if (raw !== undefined && raw.trim() !== '' && !Number.isNaN(Number(raw))) {
              aSum += Number(raw) * (a.weightPct || 1);
              aW += a.weightPct || 1;
            }
          }
          if (aW > 0) {
            compWeighted += (aSum / aW) * comp.weightPct;
            compWeightSum += comp.weightPct;
          }
        }
        if (compWeightSum > 0) {
          numeric = Number((compWeighted / compWeightSum).toFixed(sheet.scale.decimalPlaces));
        }
      } else {
        let aSum = 0;
        let aW = 0;
        for (const a of sheet.activities) {
          const raw = draft.activityScores[a.id];
          if (raw !== undefined && raw.trim() !== '' && !Number.isNaN(Number(raw))) {
            aSum += Number(raw) * (a.weightPct || 1);
            aW += a.weightPct || 1;
          }
        }
        if (aW > 0) {
          numeric = Number((aSum / aW).toFixed(sheet.scale.decimalPlaces));
        }
      }
    }

    if (numeric === null && draft.numericScore.trim() !== '' && !Number.isNaN(Number(draft.numericScore))) {
      numeric = Number(draft.numericScore);
    }

    const rec =
      draft.recoveryScore.trim() !== '' && !Number.isNaN(Number(draft.recoveryScore))
        ? Number(draft.recoveryScore)
        : null;

    const final =
      numeric !== null
        ? rec !== null && sheet.scale.enablePeriodRecovery
          ? Math.max(numeric, rec)
          : numeric
        : null;

    return { numeric, final };
  }

  // Guardar planilla 5D completa
  async function handleSaveSheet() {
    if (!sheet) return;
    if (sheet.permissions.requiresClosedOverride && closedModifyReason.trim().length < 15) {
      setClosedReasonError('Debes ingresar una justificación de al menos 15 caracteres (ABAC-03).');
      toast.warning(
        'Justificación obligatoria (ABAC-03)',
        'El periodo está cerrado; documenta el motivo de la modificación.',
      );
      return;
    }
    setClosedReasonError('');

    const entries = [];
    for (const row of sheet.rows) {
      const d = drafts[row.enrollmentId];
      if (!d) continue;
      const activityScores = sheet.activities.map((act) => {
        const raw = d.activityScores[act.id]?.trim() ?? '';
        return {
          activityId: act.id,
          score: raw === '' ? null : Number(raw),
        };
      });

      const hasAnyActScore = activityScores.some((s) => s.score !== null);
      const hasNumeric = d.numericScore.trim() !== '';
      if (!hasAnyActScore && !hasNumeric && !row.grade) {
        continue;
      }

      entries.push({
        enrollmentId: row.enrollmentId,
        ...(hasNumeric ? { numericScore: Number(d.numericScore) } : {}),
        recoveryScore: d.recoveryScore.trim() === '' ? null : Number(d.recoveryScore),
        absencesCount: Math.max(0, Number(d.absencesCount) || 0),
        teacherComments: d.teacherComments.trim() || null,
        ...(sheet.activities.length > 0 ? { activityScores } : {}),
      });
    }

    if (entries.length === 0) {
      toast.warning('Sin notas para guardar', 'Ingresa al menos una calificación antes de guardar.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ savedCount: number; isClosedOverride: boolean }>(
        '/api/grading/sheet',
        {
          method: 'PUT',
          token,
          body: {
            academicGroupId: sheet.group.id,
            subjectId: sheet.subject.id,
            academicPeriodId: sheet.period.id,
            teacherAssignmentId: sheet.teacherAssignment?.id,
            ...(closedModifyReason.trim() ? { closedModifyReason: closedModifyReason.trim() } : {}),
            entries,
          },
        },
      );
      toast.success(
        res.isClosedOverride
          ? `Planilla actualizada con auditoría ABAC-03 (${res.savedCount} est.)`
          : `Planilla 5D guardada (${res.savedCount} estudiantes)`,
        'Se actualizaron desempeños y definitivas anuales acumuladas.',
      );
      setClosedModifyReason('');
      await loadSheet();
    } catch (err) {
      toast.error('Error guardando planilla 5D', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  // --- CRUD Actividades (eva_actividades) ---
  function resetActivityForm() {
    setEditingActivityId(null);
    setActivityErrors({});
    setActivityForm({
      evaluationComponentId: sheet?.scale.evaluationComponents[0]?.id ?? '',
      title: '',
      description: '',
      weightPct: '100',
      dueDate: '',
    });
  }

  function startEditActivity(act: GradeActivityItem) {
    setEditingActivityId(act.id);
    setActivityErrors({});
    setActivityForm({
      evaluationComponentId: act.evaluationComponentId ?? '',
      title: act.title,
      description: act.description ?? '',
      weightPct: String(act.weightPct),
      dueDate: act.dueDate ? act.dueDate.slice(0, 10) : '',
    });
    setActivitiesView('FORM');
  }

  async function handleSaveActivity(e: FormEvent) {
    e.preventDefault();
    if (!sheet) return;
    const assignmentId = sheet.teacherAssignment?.id ?? activeAssignment?.id;
    if (!assignmentId) {
      toast.warning(
        'Sin asignación docente',
        'Primero debes asignar un docente a este grupo y asignatura en Carga Académica.',
      );
      return;
    }

    const errs: FieldErrors = {};
    if (activityForm.title.trim().length < 2) errs.title = 'El título es obligatorio.';
    const weight = Number(activityForm.weightPct);
    if (Number.isNaN(weight) || weight <= 0 || weight > 100) {
      errs.weightPct = 'Porcentaje entre 0.01% y 100%.';
    }
    if (Object.keys(errs).length > 0) {
      setActivityErrors(errs);
      toast.warning('Revisa los datos de la actividad');
      return;
    }

    setSaving(true);
    setActivityErrors({});
    try {
      const base = {
        evaluationComponentId: activityForm.evaluationComponentId || null,
        title: activityForm.title.trim(),
        description: activityForm.description.trim() || null,
        weightPct: weight,
        dueDate: activityForm.dueDate || null,
        ...(closedModifyReason.trim() ? { closedModifyReason: closedModifyReason.trim() } : {}),
      };
      if (editingActivityId) {
        await apiFetch(`/api/grading/activities/${editingActivityId}`, {
          method: 'PATCH',
          token,
          body: base,
        });
        toast.success('Actividad actualizada', base.title);
      } else {
        await apiFetch('/api/grading/activities', {
          method: 'POST',
          token,
          body: {
            teacherAssignmentId: assignmentId,
            academicPeriodId: sheet.period.id,
            ...base,
          },
        });
        toast.success('Actividad creada', 'Ya aparece como columna en la Planilla 5D.');
      }
      resetActivityForm();
      setActivitiesView('LIST');
      await loadSheet();
    } catch (err) {
      setActivityErrors(extractFieldErrors(err));
      toast.error('Error guardando actividad', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteActivity(id: string) {
    try {
      const qs = closedModifyReason.trim()
        ? `?closedModifyReason=${encodeURIComponent(closedModifyReason.trim())}`
        : '';
      await apiFetch(`/api/grading/activities/${id}${qs}`, { method: 'DELETE', token });
      toast.info('Actividad eliminada');
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo eliminar la actividad', err instanceof Error ? err.message : '');
    }
  }

  // --- CRUD Logros (eva_logros) ---
  function resetIndicatorForm() {
    setEditingIndicatorId(null);
    setIndicatorErrors({});
    setIndicatorForm({
      code: `LOG-${(sheet?.indicators.length ?? 0) + 1}`,
      description: '',
    });
  }

  function startEditIndicator(ind: AchievementIndicatorItem) {
    setEditingIndicatorId(ind.id);
    setIndicatorErrors({});
    setIndicatorForm({
      code: ind.code,
      description: ind.description,
    });
    setIndicatorsView('FORM');
  }

  async function handleSaveIndicator(e: FormEvent) {
    e.preventDefault();
    if (!sheet) return;
    const errs: FieldErrors = {};
    if (indicatorForm.code.trim().length < 2) errs.code = 'Código obligatorio (ej. LOG-01).';
    if (indicatorForm.description.trim().length < 5) {
      errs.description = 'Describe el logro (mínimo 5 caracteres).';
    }
    if (Object.keys(errs).length > 0) {
      setIndicatorErrors(errs);
      toast.warning('Revisa los campos del logro');
      return;
    }

    setSaving(true);
    setIndicatorErrors({});
    try {
      if (editingIndicatorId) {
        await apiFetch(`/api/grading/indicators/${editingIndicatorId}`, {
          method: 'PATCH',
          token,
          body: {
            code: indicatorForm.code.trim().toUpperCase(),
            description: indicatorForm.description.trim(),
          },
        });
        toast.success('Logro actualizado');
      } else {
        await apiFetch('/api/grading/indicators', {
          method: 'POST',
          token,
          body: {
            academicPeriodId: sheet.period.id,
            subjectId: sheet.subject.id,
            code: indicatorForm.code.trim().toUpperCase(),
            description: indicatorForm.description.trim(),
          },
        });
        toast.success('Logro registrado en el periodo');
      }
      resetIndicatorForm();
      setIndicatorsView('LIST');
      await loadSheet();
    } catch (err) {
      setIndicatorErrors(extractFieldErrors(err));
      toast.error('Error guardando logro', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteIndicator(id: string) {
    try {
      await apiFetch(`/api/grading/indicators/${id}`, { method: 'DELETE', token });
      toast.info('Logro eliminado');
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo eliminar el logro', err instanceof Error ? err.message : '');
    }
  }

  // Nivelación fin de año y recálculo de definitivas
  async function handleSaveYearEndRecovery(e: FormEvent) {
    e.preventDefault();
    if (!recoveryTarget || !consolidated) return;
    setSaving(true);
    try {
      await apiFetch('/api/grading/final-grades/recovery', {
        method: 'PUT',
        token,
        body: {
          enrollmentId: recoveryTarget.enrollmentId,
          subjectId: recoveryTarget.subjectId,
          academicYearId: consolidated.group.academicYearId,
          yearEndRecovery:
            recoveryScoreInput.trim() === '' ? null : Number(recoveryScoreInput),
          reason: recoveryReasonInput.trim() || undefined,
        },
      });
      toast.success('Nivelación final guardada', recoveryTarget.studentName);
      setRecoveryTarget(null);
      setRecoveryScoreInput('');
      setRecoveryReasonInput('');
      await loadConsolidated();
    } catch (err) {
      toast.error('Error registrando nivelación final', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleRecalculateGroup() {
    if (!selectedGroupId) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ recalculatedCount: number }>(
        `/api/grading/consolidated/${selectedGroupId}/recalculate`,
        { method: 'POST', token },
      );
      toast.success(
        'Definitivas recalculadas',
        `${res.recalculatedCount} registro(s) consolidados actualizados.`,
      );
      await loadConsolidated();
    } catch (err) {
      toast.error('Error recalculando definitivas', err instanceof Error ? err.message : '');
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

  if (roleMode === 'TEACHER' && workspace && workspace.assignments.length === 0) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-900">
        <p className="font-bold">Sin carga académica activa asignada (ABAC-01)</p>
        <p className="mt-1">
          Aún no tienes grupos y asignaturas activos en <code>aca_carga_docente</code> para
          diligenciar planillas 5D.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Award className="h-5 w-5 text-blue-700" />
            {roleMode === 'TEACHER'
              ? 'Planillas 5D por Periodo (ABAC-01 / ABAC-02)'
              : 'Planillas 5D, Logros y Consolidado Anual'}
          </h1>
          <p className="text-xs text-slate-500">
            Escala activa:{' '}
            <strong>
              {workspace?.activeScale.name} ({workspace?.activeScale.minScore}–
              {workspace?.activeScale.maxScore}, aprueba ≥ {workspace?.activeScale.passingScore})
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generatingPdf || !selectedGroupId || !selectedSubjectId || !selectedPeriodId}
            onClick={async () => {
              setGeneratingPdf(true);
              try {
                const res = await apiFetch<GeneratedDocumentResult>('/api/documents/generate', {
                  method: 'POST',
                  token,
                  body: {
                    documentKind: 'PLANILLA_NOTAS',
                    academicGroupId: selectedGroupId,
                    subjectId: selectedSubjectId,
                    academicPeriodId: selectedPeriodId,
                    includeBlankRows: 2,
                  },
                });
                toast.success('Planilla 5D PDF generada', `QR: ${res.verificationCode}`);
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
            onClick={() => void loadSheet()}
            disabled={loadingSheet}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingSheet ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </div>

      {/* Filtros dependientes en cascada: Año → Sede → Jornada → Grado → Grupo + Asignatura + Periodo */}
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

        <div className="grid gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-3">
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

          <FormField label="Asignatura">
            <SearchableSelect
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className={fieldInputClass(false)}
            >
              {availableSubjectsForGroup.length === 0 && <option value="">— Sin asignaturas —</option>}
              {availableSubjectsForGroup.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.area.name})
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Periodo Académico">
            <SearchableSelect
              value={selectedPeriodId}
              onChange={(e) => setSelectedPeriodId(e.target.value)}
              className={fieldInputClass(false)}
            >
              {filteredPeriods.length === 0 && <option value="">— Sin periodos —</option>}
              {filteredPeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.periodNumber} · {p.name} ({p.weightPct}%) [{p.status}]
                </option>
              ))}
            </SearchableSelect>
          </FormField>
        </div>
      </div>

      {/* Alerta de Calendario Académico, Cuenta Regresiva de Cierre y Estado ABAC-02 / ABAC-03 */}
      <PeriodCalendarAlertBanner
        period={sheet?.period ?? filteredPeriods.find((p) => p.id === selectedPeriodId) ?? null}
        allYearPeriods={filteredPeriods}
        enablePeriodRecovery={
          sheet?.scale.enablePeriodRecovery ?? workspace?.activeScale?.enablePeriodRecovery ?? true
        }
        canModifyClosed={Boolean(sheet?.permissions.requiresClosedOverride)}
        teacherLabel={
          sheet?.teacherAssignment?.teacher
            ? `${sheet.teacherAssignment.teacher.user.firstName} ${sheet.teacherAssignment.teacher.user.lastName}`
            : null
        }
        contextLabel="GRADEBOOK"
        warningDaysThreshold={workspace?.periodClosingAlertDays ?? 5}
        extraRightBadges={
          sheet ? (
            <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
              <span className="rounded-lg bg-white/85 px-2.5 py-1 text-slate-800 ring-1 ring-black/10">
                {sheet.summary.gradedCount}/{sheet.summary.totalStudents} calificados
              </span>
              {sheet.summary.averageScore !== null && (
                <span className="rounded-lg bg-white/85 px-2.5 py-1 text-slate-800 ring-1 ring-black/10">
                  Prom: {sheet.summary.averageScore.toFixed(sheet.scale.decimalPlaces)}
                </span>
              )}
              <span className="rounded-lg bg-white/85 px-2.5 py-1 text-emerald-800 ring-1 ring-black/10">
                Aprob: {sheet.summary.passingCount}
              </span>
              <span className="rounded-lg bg-white/85 px-2.5 py-1 text-red-700 ring-1 ring-black/10">
                Reprob: {sheet.summary.failingCount}
              </span>
            </div>
          ) : null
        }
      />

      {/* Panel de justificación obligatoria ABAC-03 cuando el periodo está cerrado y el usuario tiene grades:modify_closed */}
      {sheet?.permissions.requiresClosedOverride && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4">
          <FormField
            label="Justificación obligatoria de modificación en periodo cerrado (ABAC-03)"
            required
            icon={ShieldAlert}
            error={closedReasonError}
            hint="Mínimo 15 caracteres. Se registrará de forma inmutable en aud_eventos y notificará a Rectoría."
          >
            <input
              value={closedModifyReason}
              onChange={(e) => {
                setClosedModifyReason(e.target.value);
                setClosedReasonError('');
              }}
              placeholder="Ej. Corrección autorizada por Consejo Académico mediante acta #14 tras revisión de evaluación."
              className={fieldInputClass(Boolean(closedReasonError))}
            />
          </FormField>
        </div>
      )}

      {/* Pestañas principales del módulo de planillas */}
      <FormTabs
        activeTab={activeTab}
        onChange={(id) => {
          setActiveTab(id as GradebookTabKey);
          setActivitiesView('LIST');
          setIndicatorsView('LIST');
        }}
        tabs={[
          {
            id: 'SHEET',
            label: 'Planilla 5D',
            icon: ClipboardCheck,
            badgeCount: sheet?.rows.length,
          },
          {
            id: 'ACTIVITIES',
            label: 'Actividades 5D',
            icon: Sparkles,
            badgeCount: sheet?.activities.length,
          },
          {
            id: 'INDICATORS',
            label: 'Logros del Periodo',
            icon: Target,
            badgeCount: sheet?.indicators.length,
          },
          {
            id: 'CONSOLIDATED',
            label: 'Consolidado Anual y Promoción',
            icon: FileSpreadsheet,
          },
        ]}
      />

      {/* ===================================================================== */}
      {/* TAB 1: PLANILLA DE CALIFICACIONES 5D                                  */}
      {/* ===================================================================== */}
      {activeTab === 'SHEET' && (
        <div className="space-y-4">
          {!sheet ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              {filteredPeriods.length === 0
                ? 'Aún no hay periodos académicos creados para este año lectivo. Configúralos en Periodos y Ventanas ABAC.'
                : 'Selecciona un grupo, asignatura y periodo para visualizar la planilla 5D.'}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setSheetViewMode('EDIT')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
                      sheetViewMode === 'EDIT'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Modo Digitación 5D
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetViewMode('TABLE')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
                      sheetViewMode === 'TABLE'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    Vista Tabla (Imprimir / Excel .xlsx)
                  </button>
                </div>

                {sheetViewMode === 'EDIT' && (
                  <button
                    type="button"
                    disabled={saving || !sheet.permissions.canEditNow}
                    onClick={handleSaveSheet}
                    className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Save className="h-4 w-4" />
                    {saving ? 'Guardando...' : 'Guardar Planilla 5D'}
                  </button>
                )}
              </div>

              {sheetViewMode === 'EDIT' ? (
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="sticky left-0 z-10 bg-slate-50 px-3 py-3 font-semibold">
                          Estudiante
                        </th>
                        {sheet.activities.map((act) => (
                          <th key={act.id} className="min-w-[105px] px-2 py-3 text-center font-semibold">
                            <div className="truncate max-w-[120px]" title={act.title}>
                              {act.title}
                            </div>
                            <span className="text-[10px] font-normal text-slate-500">
                              {act.evaluationComponent?.code ?? 'GRAL'} ({act.weightPct}%)
                            </span>
                          </th>
                        ))}
                        <th className="min-w-[92px] px-2 py-3 text-center font-semibold">
                          Nota Per.
                        </th>
                        {sheet.scale.enablePeriodRecovery && (
                          <th className="min-w-[92px] px-2 py-3 text-center font-semibold">
                            Nivelación
                          </th>
                        )}
                        <th className="min-w-[115px] px-2 py-3 text-center font-semibold">
                          Definitiva / Desemp.
                        </th>
                        <th className="w-[70px] px-2 py-3 text-center font-semibold">Faltas</th>
                        <th className="min-w-[170px] px-3 py-3 font-semibold">Observaciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sheet.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6 + sheet.activities.length}
                            className="px-4 py-8 text-center text-slate-500"
                          >
                            No hay estudiantes matriculados activamente en este grupo.
                          </td>
                        </tr>
                      ) : (
                        sheet.rows.map((row) => {
                          const draft = drafts[row.enrollmentId];
                          const preview = previewRowScores(row.enrollmentId);
                          const level = matchLevelClient(
                            preview.final,
                            sheet.scale.performanceLevels,
                          );
                          const disabled = !sheet.permissions.canEditNow;

                          return (
                            <tr key={row.enrollmentId} className="hover:bg-slate-50/70">
                              <td className="sticky left-0 z-10 bg-white px-3 py-2.5">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-slate-900">
                                    {row.student.fullName}
                                  </span>
                                  {row.student.hasPiar && (
                                    <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-800">
                                      PIAR
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500">
                                  {row.student.documentType} {row.student.documentNumber} ·{' '}
                                  {row.enrollmentCode}
                                </p>
                              </td>

                              {sheet.activities.map((act) => (
                                <td key={act.id} className="px-2 py-2 text-center">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min={sheet.scale.minScore}
                                    max={sheet.scale.maxScore}
                                    disabled={disabled}
                                    value={draft?.activityScores[act.id] ?? ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setDrafts((prev) => ({
                                        ...prev,
                                        [row.enrollmentId]: {
                                          ...prev[row.enrollmentId],
                                          activityScores: {
                                            ...prev[row.enrollmentId].activityScores,
                                            [act.id]: val,
                                          },
                                        },
                                      }));
                                    }}
                                    placeholder="—"
                                    className="w-20 rounded-md border border-slate-300 px-2 py-1 text-center font-mono text-xs focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                                  />
                                </td>
                              ))}

                              <td className="px-2 py-2 text-center">
                                <input
                                  type="number"
                                  step="0.01"
                                  min={sheet.scale.minScore}
                                  max={sheet.scale.maxScore}
                                  disabled={
                                    disabled ||
                                    (sheet.scale.evaluationModel !== 'DIRECT_PERIOD_GRADE' &&
                                      sheet.activities.length > 0)
                                  }
                                  value={
                                    sheet.scale.evaluationModel !== 'DIRECT_PERIOD_GRADE' &&
                                    sheet.activities.length > 0 &&
                                    preview.numeric !== null
                                      ? preview.numeric.toFixed(sheet.scale.decimalPlaces)
                                      : draft?.numericScore ?? ''
                                  }
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [row.enrollmentId]: {
                                        ...prev[row.enrollmentId],
                                        numericScore: val,
                                      },
                                    }));
                                  }}
                                  placeholder="—"
                                  className="w-20 rounded-md border border-slate-300 px-2 py-1 text-center font-mono text-xs font-bold focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                                />
                              </td>

                              {sheet.scale.enablePeriodRecovery && (
                                <td className="px-2 py-2 text-center">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min={sheet.scale.minScore}
                                    max={sheet.scale.maxScore}
                                    disabled={disabled}
                                    value={draft?.recoveryScore ?? ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setDrafts((prev) => ({
                                        ...prev,
                                        [row.enrollmentId]: {
                                          ...prev[row.enrollmentId],
                                          recoveryScore: val,
                                        },
                                      }));
                                    }}
                                    placeholder="Opcional"
                                    className="w-20 rounded-md border border-slate-300 px-2 py-1 text-center font-mono text-xs focus:border-amber-600 focus:outline-none disabled:bg-slate-100"
                                  />
                                </td>
                              )}

                              <td className="px-2 py-2 text-center">
                                {preview.final !== null ? (
                                  <div className="flex flex-col items-center gap-0.5">
                                    <span className="font-mono text-sm font-extrabold text-slate-900">
                                      {preview.final.toFixed(sheet.scale.decimalPlaces)}
                                    </span>
                                    {level && (
                                      <span
                                        className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                                        style={{ backgroundColor: level.badgeColorHex }}
                                      >
                                        {level.code}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-400">Sin nota</span>
                                )}
                              </td>

                              <td className="px-2 py-2 text-center">
                                <input
                                  type="number"
                                  min={0}
                                  max={365}
                                  disabled={disabled}
                                  value={draft?.absencesCount ?? '0'}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [row.enrollmentId]: {
                                        ...prev[row.enrollmentId],
                                        absencesCount: val,
                                      },
                                    }));
                                  }}
                                  className="w-14 rounded-md border border-slate-300 px-1.5 py-1 text-center font-mono text-xs disabled:bg-slate-100"
                                />
                              </td>

                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  disabled={disabled}
                                  value={draft?.teacherComments ?? ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [row.enrollmentId]: {
                                        ...prev[row.enrollmentId],
                                        teacherComments: val,
                                      },
                                    }));
                                  }}
                                  placeholder="Observación pedagógica..."
                                  className="w-full rounded-md border border-slate-300 px-2.5 py-1 text-xs focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                                />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <DataTable
                  title={`Planilla 5D — ${formatAcademicGroupLabel(sheet.group)} · ${sheet.subject.name} · ${sheet.period.name}`}
                  exportFilename={`planilla_5d_${sheet.group.code}_${sheet.subject.code}_p${sheet.period.periodNumber}`}
                  schoolName={schoolName}
                  data={sheet.rows}
                  getRowKey={(r) => r.enrollmentId}
                  emptyMessage="No hay estudiantes matriculados en este grupo."
                  columns={[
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
                      exportValue: (r) =>
                        `${r.student.fullName} (${r.student.documentType} ${r.student.documentNumber})`,
                    },
                    {
                      key: 'numeric',
                      header: 'Nota Periodo',
                      render: (r) => (
                        <span className="font-mono font-semibold">
                          {r.grade ? r.grade.numericScore.toFixed(sheet.scale.decimalPlaces) : '—'}
                        </span>
                      ),
                      exportValue: (r) => (r.grade ? r.grade.numericScore : ''),
                    },
                    {
                      key: 'recovery',
                      header: 'Nivelación',
                      render: (r) => (
                        <span className="font-mono">
                          {r.grade?.recoveryScore !== null && r.grade?.recoveryScore !== undefined
                            ? r.grade.recoveryScore.toFixed(sheet.scale.decimalPlaces)
                            : '—'}
                        </span>
                      ),
                      exportValue: (r) => r.grade?.recoveryScore ?? '',
                    },
                    {
                      key: 'final',
                      header: 'Definitiva Periodo',
                      render: (r) => (
                        <span className="font-mono font-bold text-slate-900">
                          {r.grade
                            ? r.grade.finalPeriodScore.toFixed(sheet.scale.decimalPlaces)
                            : '—'}
                        </span>
                      ),
                      exportValue: (r) => (r.grade ? r.grade.finalPeriodScore : ''),
                    },
                    {
                      key: 'level',
                      header: 'Desempeño',
                      render: (r) =>
                        r.grade?.performanceLevel ? (
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                            style={{ backgroundColor: r.grade.performanceLevel.badgeColorHex }}
                          >
                            {r.grade.performanceLevel.label}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        ),
                      exportValue: (r) => r.grade?.performanceLevel?.label ?? '',
                    },
                    {
                      key: 'absences',
                      header: 'Faltas',
                      render: (r) => (
                        <span className="font-mono">
                          {r.grade?.absencesCount ?? r.trackedAttendanceAbsences}
                        </span>
                      ),
                      exportValue: (r) => r.grade?.absencesCount ?? r.trackedAttendanceAbsences,
                    },
                    {
                      key: 'comments',
                      header: 'Observaciones',
                      render: (r) => (
                        <span className="text-slate-600">{r.grade?.teacherComments ?? '—'}</span>
                      ),
                      exportValue: (r) => r.grade?.teacherComments ?? '',
                    },
                  ]}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: ACTIVIDADES EVALUATIVAS (LIST / FORM)                          */}
      {/* ===================================================================== */}
      {activeTab === 'ACTIVITIES' && sheet && (
        <div className="space-y-4">
          {!sheet.teacherAssignment && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Este grupo y asignatura aún no tiene un docente asignado en Carga Académica. Asígnalo
              para poder crear actividades evaluativas.
            </div>
          )}

          <FormTabs
            activeTab={activitiesView}
            onChange={(tab) => {
              if (tab === 'FORM' && activitiesView === 'LIST') resetActivityForm();
              if (tab === 'LIST') {
                setEditingActivityId(null);
                setActivityErrors({});
              }
              setActivitiesView(tab as 'LIST' | 'FORM');
            }}
            tabs={[
              {
                id: 'LIST',
                label: 'Listado de Actividades',
                icon: List,
                badgeCount: sheet.activities.length,
              },
              {
                id: 'FORM',
                label: editingActivityId
                  ? `Editando: ${activityForm.title}`
                  : 'Registrar Actividad',
                icon: editingActivityId ? Pencil : Plus,
                hasError: Object.keys(activityErrors).length > 0,
              },
            ]}
          />

          {activitiesView === 'LIST' ? (
            <DataTable
              title={`Actividades — ${formatAcademicGroupLabel(sheet.group)} · ${sheet.subject.name} · ${sheet.period.name}`}
              exportFilename={`actividades_5d_${sheet.group.code}_${sheet.subject.code}`}
              schoolName={schoolName}
              data={sheet.activities}
              getRowKey={(a) => a.id}
              emptyMessage="No hay actividades creadas en este periodo. Registra evaluaciones, talleres o tareas vinculadas a tus componentes 5D."
              columns={[
                {
                  key: 'title',
                  header: 'Actividad',
                  render: (a) => (
                    <div>
                      <p className="font-semibold text-slate-900">{a.title}</p>
                      {a.description && (
                        <p className="text-[11px] text-slate-500">{a.description}</p>
                      )}
                    </div>
                  ),
                  exportValue: (a) => a.title,
                },
                {
                  key: 'component',
                  header: 'Componente 5D',
                  render: (a) =>
                    a.evaluationComponent ? (
                      <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-semibold text-blue-900">
                        {a.evaluationComponent.name} ({a.evaluationComponent.weightPct}%)
                      </span>
                    ) : (
                      <span className="text-slate-400">General</span>
                    ),
                  exportValue: (a) => a.evaluationComponent?.name ?? 'General',
                },
                {
                  key: 'weight',
                  header: 'Peso Interno',
                  render: (a) => <span className="font-mono font-bold">{a.weightPct}%</span>,
                  exportValue: (a) => `${a.weightPct}%`,
                },
                {
                  key: 'dueDate',
                  header: 'Fecha Entrega',
                  render: (a) => (
                    <span className="font-mono text-slate-600">
                      {a.dueDate ? a.dueDate.slice(0, 10) : '—'}
                    </span>
                  ),
                  exportValue: (a) => (a.dueDate ? a.dueDate.slice(0, 10) : ''),
                },
                {
                  key: 'actions',
                  header: 'Acciones',
                  excludeFromExport: true,
                  render: (a) => (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!sheet.permissions.canEditNow}
                        onClick={() => startEditActivity(a)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      >
                        <Pencil className="h-3 w-3" />
                        Editar
                      </button>
                      <button
                        type="button"
                        disabled={!sheet.permissions.canEditNow}
                        onClick={() => handleDeleteActivity(a.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <form noValidate onSubmit={handleSaveActivity} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField
                  label="Título de la Actividad"
                  required
                  error={activityErrors.title}
                  className="sm:col-span-2"
                >
                  <input
                    value={activityForm.title}
                    onChange={(e) => {
                      setActivityForm({ ...activityForm, title: e.target.value });
                      setActivityErrors((p) => ({ ...p, title: '' }));
                    }}
                    placeholder="Ej. Evaluación Parcial 1 — Álgebra"
                    className={fieldInputClass(Boolean(activityErrors.title))}
                  />
                </FormField>

                <FormField label="Componente 5D" error={activityErrors.evaluationComponentId}>
                  <SearchableSelect
                    value={activityForm.evaluationComponentId}
                    onChange={(e) =>
                      setActivityForm({ ...activityForm, evaluationComponentId: e.target.value })
                    }
                    className={fieldInputClass(Boolean(activityErrors.evaluationComponentId))}
                  >
                    <option value="">— Sin componente (General) —</option>
                    {sheet.scale.evaluationComponents.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.weightPct}%)
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>

                <FormField label="Peso dentro del Componente (%)" required error={activityErrors.weightPct}>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="100"
                    value={activityForm.weightPct}
                    onChange={(e) => {
                      setActivityForm({ ...activityForm, weightPct: e.target.value });
                      setActivityErrors((p) => ({ ...p, weightPct: '' }));
                    }}
                    className={fieldInputClass(Boolean(activityErrors.weightPct))}
                  />
                </FormField>

                <FormField label="Fecha de Entrega / Aplicación" error={activityErrors.dueDate}>
                  <input
                    type="date"
                    value={activityForm.dueDate}
                    onChange={(e) => setActivityForm({ ...activityForm, dueDate: e.target.value })}
                    className={fieldInputClass(Boolean(activityErrors.dueDate))}
                  />
                </FormField>

                <FormField label="Descripción (opcional)" className="sm:col-span-2 lg:col-span-3">
                  <textarea
                    rows={2}
                    value={activityForm.description}
                    onChange={(e) =>
                      setActivityForm({ ...activityForm, description: e.target.value })
                    }
                    className={fieldInputClass(false)}
                  />
                </FormField>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    resetActivityForm();
                    setActivitiesView('LIST');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-4 w-4" />
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || !sheet.permissions.canEditNow}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-45"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Save className="h-4 w-4" />
                  {editingActivityId ? 'Actualizar Actividad' : 'Guardar Actividad'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: LOGROS E INDICADORES (LIST / FORM)                             */}
      {/* ===================================================================== */}
      {activeTab === 'INDICATORS' && sheet && (
        <div className="space-y-4">
          <FormTabs
            activeTab={indicatorsView}
            onChange={(tab) => {
              if (tab === 'FORM' && indicatorsView === 'LIST') resetIndicatorForm();
              if (tab === 'LIST') {
                setEditingIndicatorId(null);
                setIndicatorErrors({});
              }
              setIndicatorsView(tab as 'LIST' | 'FORM');
            }}
            tabs={[
              {
                id: 'LIST',
                label: 'Banco de Logros del Periodo',
                icon: List,
                badgeCount: sheet.indicators.length,
              },
              {
                id: 'FORM',
                label: editingIndicatorId
                  ? `Editando: ${indicatorForm.code}`
                  : 'Registrar Logro',
                icon: editingIndicatorId ? Pencil : Plus,
                hasError: Object.keys(indicatorErrors).length > 0,
              },
            ]}
          />

          {indicatorsView === 'LIST' ? (
            <DataTable
              title={`Logros — ${sheet.subject.name} · ${sheet.period.name}`}
              exportFilename={`logros_${sheet.subject.code}_p${sheet.period.periodNumber}`}
              schoolName={schoolName}
              data={sheet.indicators}
              getRowKey={(i) => i.id}
              emptyMessage="No hay logros registrados para esta asignatura y periodo."
              columns={[
                {
                  key: 'code',
                  header: 'Código',
                  render: (i) => (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800">
                      {i.code}
                    </span>
                  ),
                  exportValue: (i) => i.code,
                },
                {
                  key: 'description',
                  header: 'Descripción del Logro / Competencia',
                  render: (i) => <p className="text-slate-800">{i.description}</p>,
                  exportValue: (i) => i.description,
                },
                {
                  key: 'actions',
                  header: 'Acciones',
                  excludeFromExport: true,
                  render: (i) => (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditIndicator(i)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteIndicator(i.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <form noValidate onSubmit={handleSaveIndicator} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <FormField label="Código del Logro" required error={indicatorErrors.code}>
                  <input
                    value={indicatorForm.code}
                    onChange={(e) => {
                      setIndicatorForm({ ...indicatorForm, code: e.target.value.toUpperCase() });
                      setIndicatorErrors((p) => ({ ...p, code: '' }));
                    }}
                    placeholder="LOG-01"
                    className={fieldInputClass(Boolean(indicatorErrors.code))}
                  />
                </FormField>

                <FormField
                  label="Descripción Pedagógica"
                  required
                  error={indicatorErrors.description}
                  className="sm:col-span-2"
                >
                  <textarea
                    rows={3}
                    value={indicatorForm.description}
                    onChange={(e) => {
                      setIndicatorForm({ ...indicatorForm, description: e.target.value });
                      setIndicatorErrors((p) => ({ ...p, description: '' }));
                    }}
                    placeholder="Comprende y aplica propiedades algebraicas en la resolución de problemas cotidianos..."
                    className={fieldInputClass(Boolean(indicatorErrors.description))}
                  />
                </FormField>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    resetIndicatorForm();
                    setIndicatorsView('LIST');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-4 w-4" />
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-45"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Save className="h-4 w-4" />
                  {editingIndicatorId ? 'Actualizar Logro' : 'Guardar Logro'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: CONSOLIDADO ANUAL, NIVELACIÓN FIN DE AÑO Y PROMOCIÓN           */}
      {/* ===================================================================== */}
      {activeTab === 'CONSOLIDATED' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <BookOpen className="h-4 w-4 text-blue-700" />
              <span>
                Consolidado ponderado de definitivas anuales (<code>eva_calificaciones_finales</code>)
                y criterio de promoción (máx. {workspace?.activeScale.maxFailedAreasToPromote}{' '}
                áreas reprobadas).
              </span>
            </div>

            {workspace?.canManagePeriods && (
              <button
                type="button"
                disabled={saving}
                onClick={handleRecalculateGroup}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${saving ? 'animate-spin' : ''}`} />
                Recalcular Definitivas del Grupo
              </button>
            )}
          </div>

          {recoveryTarget && consolidated && (
            <form
              noValidate
              onSubmit={handleSaveYearEndRecovery}
              className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-blue-950">
                  Nivelación Fin de Año — {recoveryTarget.studentName} ·{' '}
                  {recoveryTarget.subjectName} (Acumulado:{' '}
                  {recoveryTarget.accumulatedScore.toFixed(consolidated.scale.decimalPlaces)})
                </p>
                <button
                  type="button"
                  onClick={() => setRecoveryTarget(null)}
                  className="rounded p-1 text-slate-500 hover:bg-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField label="Nota Nivelación Fin de Año">
                  <input
                    type="number"
                    step="0.01"
                    min={consolidated.scale.minScore}
                    max={consolidated.scale.maxScore}
                    value={recoveryScoreInput}
                    onChange={(e) => setRecoveryScoreInput(e.target.value)}
                    placeholder="Vacío para limpiar"
                    className={fieldInputClass(false)}
                  />
                </FormField>
                <FormField label="Observación / Acta" className="sm:col-span-2">
                  <input
                    value={recoveryReasonInput}
                    onChange={(e) => setRecoveryReasonInput(e.target.value)}
                    placeholder="Ej. Nivelación aprobada según cronograma de recuperación anual"
                    className={fieldInputClass(false)}
                  />
                </FormField>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRecoveryTarget(null)}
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
                  Guardar Nivelación Final
                </button>
              </div>
            </form>
          )}

          {loadingConsolidated ? (
            <div className="flex justify-center py-12">
              <div className="h-7 w-7 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
            </div>
          ) : consolidated ? (
            <DataTable
              title={`Consolidado Anual — ${formatAcademicGroupLabel(consolidated.group)} (${consolidated.group.academicYear.yearCode})`}
              exportFilename={`consolidado_5d_${consolidated.group.code}_${consolidated.group.academicYear.yearCode}`}
              schoolName={schoolName}
              data={consolidated.rows}
              getRowKey={(r) => r.enrollmentId}
              emptyMessage="Aún no hay estudiantes matriculados o calificaciones registradas en este grupo."
              columns={[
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
                  exportValue: (r) =>
                    `${r.student.fullName} (${r.student.documentType} ${r.student.documentNumber})`,
                },
                {
                  key: 'subjectDetail',
                  header: 'Asignatura Seleccionada (Periodos → Final)',
                  render: (r) => {
                    const subj =
                      r.subjects.find((s) => s.subjectId === selectedSubjectId) ?? r.subjects[0];
                    if (!subj) return <span className="text-slate-400">—</span>;
                    return (
                      <div className="space-y-1">
                        <p className="font-semibold text-slate-800">{subj.subjectName}</p>
                        <div className="flex flex-wrap items-center gap-1 text-[11px]">
                          {consolidated.periods.map((p) => (
                            <span
                              key={p.id}
                              className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700"
                            >
                              P{p.periodNumber}:{' '}
                              {subj.periodScores[p.id] !== null &&
                              subj.periodScores[p.id] !== undefined
                                ? subj.periodScores[p.id]!.toFixed(consolidated.scale.decimalPlaces)
                                : '—'}
                            </span>
                          ))}
                          {subj.finalScore !== null && (
                            <span
                              className="rounded-full px-2 py-0.5 font-mono font-bold text-white"
                              style={{
                                backgroundColor:
                                  subj.performanceLevel?.badgeColorHex ?? '#1E3A8A',
                              }}
                            >
                              Final: {subj.finalScore.toFixed(consolidated.scale.decimalPlaces)}
                              {subj.yearEndRecovery !== null
                                ? ` (Niv: ${subj.yearEndRecovery.toFixed(consolidated.scale.decimalPlaces)})`
                                : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  },
                  exportValue: (r) => {
                    const subj =
                      r.subjects.find((s) => s.subjectId === selectedSubjectId) ?? r.subjects[0];
                    if (!subj) return '';
                    return `${subj.subjectName}: Final ${subj.finalScore ?? 'N/A'}`;
                  },
                },
                {
                  key: 'generalAvg',
                  header: 'Promedio General',
                  render: (r) => (
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {r.generalAverage !== null
                        ? r.generalAverage.toFixed(consolidated.scale.decimalPlaces)
                        : '—'}
                    </span>
                  ),
                  exportValue: (r) => r.generalAverage ?? '',
                },
                {
                  key: 'failedAreas',
                  header: 'Áreas Reprobadas',
                  render: (r) => (
                    <span
                      className={`font-mono font-bold ${
                        r.failedAreasCount > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {r.failedAreasCount} / {r.areas.length}
                    </span>
                  ),
                  exportValue: (r) => `${r.failedAreasCount}/${r.areas.length}`,
                },
                {
                  key: 'promotion',
                  header: 'Estado Promoción',
                  render: (r) => {
                    if (r.promotionStatus === 'PROMOVIBLE') {
                      return (
                        <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          Promovible
                        </span>
                      );
                    }
                    if (r.promotionStatus === 'EN_RIESGO_NIVELACION') {
                      return (
                        <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          En Nivelación
                        </span>
                      );
                    }
                    if (r.promotionStatus === 'NO_PROMOVIBLE') {
                      return (
                        <span className="inline-flex rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-800">
                          No Promovible
                        </span>
                      );
                    }
                    return <span className="text-slate-400">Sin notas</span>;
                  },
                  exportValue: (r) => r.promotionStatus,
                },
                {
                  key: 'actions',
                  header: 'Nivelación Anual',
                  excludeFromExport: true,
                  render: (r) => {
                    const subj =
                      r.subjects.find((s) => s.subjectId === selectedSubjectId) ?? r.subjects[0];
                    if (
                      !subj ||
                      subj.accumulatedScore === null ||
                      !consolidated.scale.enableYearEndRecovery
                    ) {
                      return <span className="text-slate-400">—</span>;
                    }
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryTarget({
                            enrollmentId: r.enrollmentId,
                            studentName: r.student.fullName,
                            subjectId: subj.subjectId,
                            subjectName: subj.subjectName,
                            accumulatedScore: subj.accumulatedScore!,
                            currentRecovery: subj.yearEndRecovery,
                          });
                          setRecoveryScoreInput(
                            subj.yearEndRecovery !== null ? String(subj.yearEndRecovery) : '',
                          );
                          setRecoveryReasonInput('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                      >
                        <Award className="h-3 w-3" />
                        Nivelar
                      </button>
                    );
                  },
                },
              ]}
            />
          ) : null}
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
