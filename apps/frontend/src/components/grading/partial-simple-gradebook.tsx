'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  CalendarCheck,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  HeartHandshake,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { PERIOD_RECOVERY_RULE_LABELS } from '@cincod/shared-types';
import { formatAcademicGroupLabel } from '@cincod/shared-validation';
import { OnlineAssessmentBuilder } from '@/components/assessments/online-assessment-builder';
import {
  PdfPreviewModal,
  type PdfPreviewTarget,
} from '@/components/documents/pdf-preview-modal';
import type { GeneratedDocumentResult } from '@/components/documents/types';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { deriveAcademicCascade } from '@/lib/academic-cascade';
import { apiFetch } from '@/lib/api';
import { AttendanceManager } from './attendance-manager';
import { PeriodCalendarAlertBanner } from './period-calendar-alert-banner';
import type {
  ConsolidatedResponse,
  GradeActivityItem,
  GradebookRowItem,
  GradebookSheetResponse,
  GradingWorkspaceResponse,
  PerformanceLevelItem,
  RoundingModeType,
} from './types';

interface PartialSimpleGradebookProps {
  token: string;
  schoolName?: string;
  roleMode: 'ADMIN' | 'TEACHER';
  workspace: GradingWorkspaceResponse;
  initialGroupId?: string;
  initialSubjectId?: string;
  initialTab?: 'PARTIALS' | 'ATTENDANCE' | 'BEHAVIOR' | 'CONSOLIDATED';
}

function roundClient(value: number, decimals: number, mode: RoundingModeType): number {
  if (mode === 'NONE') return Number(value.toFixed(2));
  const safeDec = Math.max(0, Math.min(2, Math.trunc(decimals)));
  const factor = Math.pow(10, safeDec);
  const scaled = value * factor;
  const roundedInt =
    mode === 'TRUNCATE'
      ? Math.trunc(scaled + (scaled >= 0 ? 1e-9 : -1e-9))
      : mode === 'CEIL'
        ? Math.ceil(scaled - 1e-9)
        : Math.floor(scaled + 0.5 + 1e-9);
  return Number((roundedInt / factor).toFixed(safeDec));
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

function computePartialPreview(
  assessments: GradeActivityItem[],
  scoresMap: Record<string, string>,
  scale: GradebookSheetResponse['scale'],
): number | null {
  if (assessments.length === 0) return null;
  const weights = assessments.map((a) =>
    a.weightPct !== null && a.weightPct !== undefined && a.weightPct > 0 ? a.weightPct : null,
  );
  const allHaveWeights = weights.every((w) => w !== null);
  const weightSum = allHaveWeights
    ? Number((weights as number[]).reduce((acc, w) => acc + w, 0).toFixed(2))
    : 0;
  const useWeighted =
    Boolean(scale.allowPartialWeights) && allHaveWeights && Math.abs(weightSum - 100) <= 0.01;

  let raw: number | null = null;
  if (useWeighted) {
    let weightedSum = 0;
    let scoredWeight = 0;
    for (const item of assessments) {
      const valStr = (scoresMap[item.id] ?? '').trim();
      if (!valStr) continue;
      const num = Number(valStr);
      if (Number.isNaN(num)) continue;
      const w = item.weightPct ?? 0;
      weightedSum += Math.min(scale.maxScore, Math.max(scale.minScore, num)) * w;
      scoredWeight += w;
    }
    if (scoredWeight > 0) raw = weightedSum / scoredWeight;
  } else {
    let sum = 0;
    let count = 0;
    for (const item of assessments) {
      const valStr = (scoresMap[item.id] ?? '').trim();
      if (!valStr) continue;
      const num = Number(valStr);
      if (Number.isNaN(num)) continue;
      sum += Math.min(scale.maxScore, Math.max(scale.minScore, num));
      count += 1;
    }
    if (count > 0) raw = sum / count;
  }

  if (raw === null) return null;
  return roundClient(
    Math.min(scale.maxScore, Math.max(scale.minScore, raw)),
    scale.decimalPlaces,
    scale.roundingMode,
  );
}

export function PartialSimpleGradebook({
  token,
  schoolName,
  roleMode,
  workspace,
  initialGroupId,
  initialSubjectId,
  initialTab = 'PARTIALS',
}: PartialSimpleGradebookProps) {
  const toast = useToast();
  const sheetRequestIdRef = useRef(0);

  // Derivar selección inicial síncrona y consistente (priorizando año VIGENTE y Sede Principal,
  // sin filtros ocultos de jornada/grado que oculten el resto de grados y grupos al cargar)
  const initialSelection = useMemo(() => {
    const initialGroup = initialGroupId
      ? workspace.groups.find((g) => g.id === initialGroupId) ?? null
      : null;
    const vigenteYear =
      workspace.years.find((y) => y.status === 'VIGENTE' || y.isCurrent) ??
      workspace.years[0] ??
      null;
    const yearId = initialGroup?.academicYearId || vigenteYear?.id || '';
    const yearObj = workspace.years.find((y) => y.id === yearId) ?? null;
    const isHist = Boolean(yearObj && (yearObj.status === 'FINALIZADO' || yearObj.isClosed));
    const onlyActive = roleMode === 'TEACHER' || !isHist;

    const yCascade = deriveAcademicCascade(
      workspace.groups,
      { academicYearId: yearId || undefined },
      { onlyActive },
    );
    const campusId =
      initialGroup && yCascade.campuses.some((c) => c.id === initialGroup.campus.id)
        ? initialGroup.campus.id
        : yCascade.campuses[0]?.id ?? '';

    const cCascade = deriveAcademicCascade(
      workspace.groups,
      { academicYearId: yearId || undefined, campusId: campusId || undefined },
      { onlyActive },
    );
    const groupId =
      initialGroup && cCascade.groups.some((g) => g.id === initialGroup.id)
        ? initialGroup.id
        : cCascade.groups[0]?.id ?? '';

    const yPeriods = workspace.periods.filter((p) => !yearId || p.academicYearId === yearId);
    const periodId = (yPeriods.find((p) => p.status === 'OPEN') ?? yPeriods[0])?.id ?? '';

    const groupAssignments = workspace.assignments.filter((a) => a.academicGroupId === groupId);
    const subjectId =
      initialSubjectId ||
      groupAssignments[0]?.subjectId ||
      (roleMode === 'ADMIN' ? workspace.subjects[0]?.id : '') ||
      '';

    return { yearId, campusId, groupId, subjectId, periodId };
  }, [workspace, initialGroupId, initialSubjectId, roleMode]);

  const [selectedYearId, setSelectedYearId] = useState(initialSelection.yearId);
  const [selectedCampusId, setSelectedCampusId] = useState(initialSelection.campusId);
  const [selectedGroupId, setSelectedGroupId] = useState(initialSelection.groupId);
  const [selectedSubjectId, setSelectedSubjectId] = useState(initialSelection.subjectId);
  const [selectedPeriodId, setSelectedPeriodId] = useState(initialSelection.periodId);

  const [activeTab, setActiveTab] = useState<'PARTIALS' | 'ATTENDANCE' | 'BEHAVIOR' | 'CONSOLIDATED'>(
    initialTab,
  );
  const [viewMode, setViewMode] = useState<'EDIT' | 'TABLE'>('EDIT');

  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingGrades, setSavingGrades] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfPreviewTarget, setPdfPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  const [sheet, setSheet] = useState<GradebookSheetResponse | null>(null);
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, Record<string, string>>>({});
  const [closedModifyReason, setClosedModifyReason] = useState('');

  // Modal Crear / Editar Parcial
  const [partialModalOpen, setPartialModalOpen] = useState(false);
  const [editingPartial, setEditingPartial] = useState<GradeActivityItem | null>(null);
  const [partialForm, setPartialForm] = useState({
    title: '',
    weightPct: '',
    assessmentDate: new Date().toISOString().slice(0, 10),
    description: '',
  });
  const [savingPartial, setSavingPartial] = useState(false);
  const [assessmentModalActivityId, setAssessmentModalActivityId] = useState<string | null>(null);

  // Modal Nivelación de Periodo
  const [recoveryTarget, setRecoveryTarget] = useState<GradebookRowItem | null>(null);
  const [recoveryForm, setRecoveryForm] = useState({
    recoveryScore: '',
    recoveryDate: new Date().toISOString().slice(0, 10),
    recoveryObservation: '',
  });
  const [savingRecovery, setSavingRecovery] = useState(false);

  // Convivencia
  const [behaviorDrafts, setBehaviorDrafts] = useState<
    Record<string, { numericScore: string; performanceLevelId: string; observation: string }>
  >({});
  const [savingBehavior, setSavingBehavior] = useState(false);

  // Consolidado anual
  const [consolidated, setConsolidated] = useState<ConsolidatedResponse | null>(null);
  const [loadingConsolidated, setLoadingConsolidated] = useState(false);

  // Sincronizar si cambian los props iniciales (navegación desde /docente o recarga de workspace)
  useEffect(() => {
    setSelectedYearId(initialSelection.yearId);
    setSelectedCampusId(initialSelection.campusId);
    setSelectedGroupId(initialSelection.groupId);
    setSelectedSubjectId(initialSelection.subjectId);
    setSelectedPeriodId(initialSelection.periodId);
  }, [initialSelection]);

  const effectiveYearId = useMemo(() => {
    if (selectedYearId && workspace.years.some((y) => y.id === selectedYearId)) {
      return selectedYearId;
    }
    return (
      workspace.years.find((y) => y.status === 'VIGENTE' || y.isCurrent)?.id ??
      workspace.years[0]?.id ??
      ''
    );
  }, [workspace.years, selectedYearId]);

  const selectedYearObj = useMemo(
    () => workspace.years.find((y) => y.id === effectiveYearId) ?? null,
    [workspace.years, effectiveYearId],
  );
  const isViewingHistoricalYear = Boolean(
    selectedYearObj && (selectedYearObj.status === 'FINALIZADO' || selectedYearObj.isClosed),
  );
  const onlyActiveGroups = roleMode === 'TEACHER' || !isViewingHistoricalYear;

  // Etapa 1: Sedes disponibles en el año lectivo efectivo (Sede Principal primero)
  const yearCascade = useMemo(
    () =>
      deriveAcademicCascade(
        workspace.groups,
        { academicYearId: effectiveYearId || undefined },
        { onlyActive: onlyActiveGroups },
      ),
    [workspace.groups, effectiveYearId, onlyActiveGroups],
  );

  const effectiveCampusId = useMemo(() => {
    if (selectedCampusId && yearCascade.campuses.some((c) => c.id === selectedCampusId)) {
      return selectedCampusId;
    }
    return yearCascade.campuses[0]?.id ?? '';
  }, [yearCascade.campuses, selectedCampusId]);

  // Etapa 2: Todos los grados y grupos de la sede y año lectivo efectivos (orden SIMAT ascendente)
  const campusCascade = useMemo(
    () =>
      deriveAcademicCascade(
        workspace.groups,
        {
          academicYearId: effectiveYearId || undefined,
          campusId: effectiveCampusId || undefined,
        },
        { onlyActive: onlyActiveGroups },
      ),
    [workspace.groups, effectiveYearId, effectiveCampusId, onlyActiveGroups],
  );

  const effectiveGroupId = useMemo(() => {
    if (selectedGroupId && campusCascade.groups.some((g) => g.id === selectedGroupId)) {
      return selectedGroupId;
    }
    return campusCascade.groups[0]?.id ?? '';
  }, [campusCascade.groups, selectedGroupId]);

  const availableSubjects = useMemo(() => {
    const groupAssignments = workspace.assignments.filter(
      (a) => a.academicGroupId === effectiveGroupId,
    );
    if (groupAssignments.length > 0) {
      const seen = new Set<string>();
      return groupAssignments
        .filter((a) => {
          if (seen.has(a.subjectId)) return false;
          seen.add(a.subjectId);
          return true;
        })
        .map((a) => a.subject);
    }
    return roleMode === 'TEACHER' ? [] : workspace.subjects;
  }, [workspace.assignments, workspace.subjects, effectiveGroupId, roleMode]);

  const effectiveSubjectId = useMemo(() => {
    if (selectedSubjectId && availableSubjects.some((s) => s.id === selectedSubjectId)) {
      return selectedSubjectId;
    }
    return availableSubjects[0]?.id ?? '';
  }, [availableSubjects, selectedSubjectId]);

  const yearPeriods = useMemo(
    () =>
      workspace.periods.filter(
        (p) => !effectiveYearId || p.academicYearId === effectiveYearId,
      ),
    [workspace.periods, effectiveYearId],
  );

  const effectivePeriodId = useMemo(() => {
    if (selectedPeriodId && yearPeriods.some((p) => p.id === selectedPeriodId)) {
      return selectedPeriodId;
    }
    return (yearPeriods.find((p) => p.status === 'OPEN') ?? yearPeriods[0])?.id ?? '';
  }, [yearPeriods, selectedPeriodId]);

  const currentAssignment = useMemo(
    () =>
      workspace.assignments.find(
        (a) => a.academicGroupId === effectiveGroupId && a.subjectId === effectiveSubjectId,
      ) ?? null,
    [workspace.assignments, effectiveGroupId, effectiveSubjectId],
  );

  const loadSheet = useCallback(
    async (options?: { ensureDefaultPartial?: boolean }) => {
      if (!effectiveGroupId || !effectiveSubjectId || !effectivePeriodId) {
        setSheet(null);
        return;
      }
      const reqId = ++sheetRequestIdRef.current;
      setLoadingSheet(true);
      try {
        const params = new URLSearchParams();
        if (currentAssignment) {
          params.set('teachingLoadId', currentAssignment.id);
          params.set('periodId', effectivePeriodId);
        } else {
          params.set('academicGroupId', effectiveGroupId);
          params.set('subjectId', effectiveSubjectId);
          params.set('academicPeriodId', effectivePeriodId);
        }
        if (options?.ensureDefaultPartial === false) {
          params.set('ensureDefaultPartial', 'false');
        }
        const res = await apiFetch<GradebookSheetResponse>(
          `/api/grading/gradebook?${params.toString()}`,
          { token },
        );
        if (reqId !== sheetRequestIdRef.current) return;
        setSheet(res);

        const nextScores: Record<string, Record<string, string>> = {};
        const nextBehavior: Record<
          string,
          { numericScore: string; performanceLevelId: string; observation: string }
        > = {};

        for (const row of res.rows) {
          const studentScores: Record<string, string> = {};
          for (const act of res.activities) {
            const val = row.activityScores[act.id];
            studentScores[act.id] = val !== undefined ? String(val.score) : '';
          }
          nextScores[row.enrollmentId] = studentScores;
          nextBehavior[row.enrollmentId] = {
            numericScore:
              row.behaviorGrade?.numericScore !== null &&
              row.behaviorGrade?.numericScore !== undefined
                ? String(row.behaviorGrade.numericScore)
                : '',
            performanceLevelId: row.behaviorGrade?.performanceLevelId ?? '',
            observation: row.behaviorGrade?.observation ?? '',
          };
        }
        setScoreDrafts(nextScores);
        setBehaviorDrafts(nextBehavior);
      } catch (err) {
        if (reqId !== sheetRequestIdRef.current) return;
        toast.error('Error cargando planilla de parciales', err instanceof Error ? err.message : '');
        setSheet(null);
      } finally {
        if (reqId === sheetRequestIdRef.current) {
          setLoadingSheet(false);
        }
      }
    },
    [effectiveGroupId, effectiveSubjectId, effectivePeriodId, currentAssignment, token, toast],
  );

  useEffect(() => {
    void loadSheet();
  }, [loadSheet]);

  const loadConsolidated = useCallback(async () => {
    if (!effectiveGroupId) return;
    setLoadingConsolidated(true);
    try {
      const res = await apiFetch<ConsolidatedResponse>(
        `/api/grading/consolidated?academicGroupId=${encodeURIComponent(effectiveGroupId)}`,
        { token },
      );
      setConsolidated(res);
    } catch (err) {
      toast.error('Error cargando consolidado anual', err instanceof Error ? err.message : '');
    } finally {
      setLoadingConsolidated(false);
    }
  }, [effectiveGroupId, token, toast]);

  useEffect(() => {
    if (activeTab === 'CONSOLIDATED') {
      void loadConsolidated();
    }
  }, [activeTab, loadConsolidated]);

  function openNewPartialModal() {
    setEditingPartial(null);
    const nextIdx = (sheet?.activities.length ?? 0) + 1;
    setPartialForm({
      title: `Parcial ${nextIdx}`,
      weightPct: sheet?.scale.allowPartialWeights ? '' : '',
      assessmentDate: new Date().toISOString().slice(0, 10),
      description: '',
    });
    setPartialModalOpen(true);
  }

  function openEditPartialModal(act: GradeActivityItem) {
    setEditingPartial(act);
    setPartialForm({
      title: act.title,
      weightPct: act.weightPct !== null && act.weightPct !== undefined ? String(act.weightPct) : '',
      assessmentDate: act.dueDate ? act.dueDate.slice(0, 10) : '',
      description: act.description ?? '',
    });
    setPartialModalOpen(true);
  }

  async function handleSavePartialColumn(e: FormEvent) {
    e.preventDefault();
    const assignmentId = sheet?.teacherAssignment?.id ?? currentAssignment?.id;
    if (!assignmentId || !effectivePeriodId) {
      toast.warning('No existe una carga docente activa asignada a esta asignatura y grupo.');
      return;
    }
    if (partialForm.title.trim().length < 2) {
      toast.warning('Ingresa un nombre válido para el parcial.');
      return;
    }

    setSavingPartial(true);
    try {
      const payload = {
        title: partialForm.title.trim(),
        description: partialForm.description.trim() || null,
        weightPct:
          sheet?.scale.allowPartialWeights && partialForm.weightPct.trim()
            ? Number(partialForm.weightPct)
            : null,
        assessmentDate: partialForm.assessmentDate || null,
        closedModifyReason: closedModifyReason.trim() || undefined,
      };
      if (editingPartial) {
        await apiFetch(`/api/grading/partial-assessments/${editingPartial.id}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Parcial actualizado', payload.title);
      } else {
        await apiFetch('/api/grading/partial-assessments', {
          method: 'POST',
          token,
          body: {
            teacherAssignmentId: assignmentId,
            academicPeriodId: effectivePeriodId,
            ...payload,
          },
        });
        toast.success('Columna parcial creada', payload.title);
      }
      setPartialModalOpen(false);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo guardar el parcial', err instanceof Error ? err.message : '');
    } finally {
      setSavingPartial(false);
    }
  }

  async function handleDeletePartialColumn(act: GradeActivityItem) {
    if (
      !window.confirm(
        `¿Eliminar la columna "${act.title}"? Se recalcularán las definitivas de los estudiantes.`,
      )
    ) {
      return;
    }
    const wasLastPartial = (sheet?.activities.length ?? 0) <= 1;
    try {
      const qs = closedModifyReason.trim()
        ? `?closedModifyReason=${encodeURIComponent(closedModifyReason.trim())}`
        : '';
      await apiFetch(`/api/grading/partial-assessments/${act.id}${qs}`, {
        method: 'DELETE',
        token,
      });
      toast.info('Parcial eliminado', act.title);
      await loadSheet({ ensureDefaultPartial: !wasLastPartial });
    } catch (err) {
      toast.error('No se pudo eliminar el parcial', err instanceof Error ? err.message : '');
    }
  }

  async function handleSavePartialGrades() {
    if (!sheet) return;
    const assignmentId = sheet.teacherAssignment?.id ?? currentAssignment?.id;
    if (!assignmentId) {
      toast.warning('Asigna primero un docente en Carga Académica para guardar notas parciales.');
      return;
    }
    if (sheet.activities.length === 0) {
      toast.warning('Crea al menos una columna parcial antes de guardar notas.');
      return;
    }

    const grades: Array<{
      enrollmentId: string;
      partialAssessmentId: string;
      score: number | null;
    }> = [];

    for (const row of sheet.rows) {
      const studentMap = scoreDrafts[row.enrollmentId] ?? {};
      for (const act of sheet.activities) {
        const rawStr = (studentMap[act.id] ?? '').trim();
        const prev = row.activityScores[act.id];
        if (!rawStr) {
          if (prev !== undefined) {
            grades.push({
              enrollmentId: row.enrollmentId,
              partialAssessmentId: act.id,
              score: null,
            });
          }
          continue;
        }
        const parsed = Number(rawStr);
        if (
          Number.isNaN(parsed) ||
          parsed < sheet.scale.minScore ||
          parsed > sheet.scale.maxScore
        ) {
          toast.error(
            `Nota fuera de rango para ${row.student.fullName}`,
            `En "${act.title}", ingresa un valor entre ${sheet.scale.minScore} y ${sheet.scale.maxScore}.`,
          );
          return;
        }
        grades.push({
          enrollmentId: row.enrollmentId,
          partialAssessmentId: act.id,
          score: parsed,
        });
      }
    }

    if (grades.length === 0) {
      toast.info('No hay calificaciones parciales por guardar.');
      return;
    }

    setSavingGrades(true);
    try {
      const res = await apiFetch<{ savedItems: number; affectedStudents: number }>(
        '/api/grading/partial-grades/bulk',
        {
          method: 'PUT',
          token,
          body: {
            teacherAssignmentId: assignmentId,
            academicPeriodId: sheet.period.id,
            closedModifyReason: closedModifyReason.trim() || undefined,
            grades,
          },
        },
      );
      toast.success(
        'Planilla de parciales guardada',
        `${res.savedItems} nota(s) procesadas y ${res.affectedStudents} estudiante(s) recalculados.`,
      );
      await loadSheet();
    } catch (err) {
      toast.error('Error guardando notas parciales', err instanceof Error ? err.message : '');
    } finally {
      setSavingGrades(false);
    }
  }

  function openRecoveryModal(row: GradebookRowItem) {
    setRecoveryTarget(row);
    setRecoveryForm({
      recoveryScore:
        row.grade?.recoveryScore !== null && row.grade?.recoveryScore !== undefined
          ? String(row.grade.recoveryScore)
          : '',
      recoveryDate: row.grade?.recoveryDate
        ? row.grade.recoveryDate.slice(0, 10)
        : new Date().toISOString().slice(0, 10),
      recoveryObservation: row.grade?.recoveryObservation ?? '',
    });
  }

  async function handleSaveRecovery(clear = false) {
    if (!sheet || !recoveryTarget) return;
    const scoreVal = clear ? null : Number(recoveryForm.recoveryScore);
    if (!clear && (recoveryForm.recoveryScore.trim() === '' || Number.isNaN(scoreVal!))) {
      toast.warning('Ingresa la nota de nivelación.');
      return;
    }
    setSavingRecovery(true);
    try {
      await apiFetch('/api/grading/period-recovery', {
        method: 'PUT',
        token,
        body: {
          teacherAssignmentId: sheet.teacherAssignment?.id ?? currentAssignment?.id,
          academicGroupId: sheet.group.id,
          subjectId: sheet.subject.id,
          academicPeriodId: sheet.period.id,
          enrollmentId: recoveryTarget.enrollmentId,
          recoveryScore: scoreVal,
          recoveryDate: clear ? null : recoveryForm.recoveryDate || null,
          recoveryObservation: clear ? null : recoveryForm.recoveryObservation.trim() || null,
          closedModifyReason: closedModifyReason.trim() || undefined,
        },
      });
      toast.success(
        clear ? 'Nivelación eliminada' : 'Nivelación de periodo aplicada',
        `${recoveryTarget.student.fullName} recalculado según regla ${sheet.scale.periodRecoveryRule}.`,
      );
      setRecoveryTarget(null);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo aplicar la nivelación', err instanceof Error ? err.message : '');
    } finally {
      setSavingRecovery(false);
    }
  }

  async function handleSaveBehavior() {
    if (!sheet) return;
    setSavingBehavior(true);
    try {
      const entries = sheet.rows.map((row) => {
        const d = behaviorDrafts[row.enrollmentId] ?? {
          numericScore: '',
          performanceLevelId: '',
          observation: '',
        };
        const num = d.numericScore.trim() ? Number(d.numericScore) : null;
        return {
          enrollmentId: row.enrollmentId,
          numericScore: num !== null && !Number.isNaN(num) ? num : null,
          performanceLevelId: d.performanceLevelId || null,
          observation: d.observation.trim() || null,
        };
      });
      const res = await apiFetch<{ savedCount: number }>('/api/grading/behavior/bulk', {
        method: 'PUT',
        token,
        body: {
          academicGroupId: sheet.group.id,
          academicPeriodId: sheet.period.id,
          closedModifyReason: closedModifyReason.trim() || undefined,
          entries,
        },
      });
      toast.success(
        'Convivencia guardada',
        `Se actualizaron ${res.savedCount} valoraciones del periodo.`,
      );
      await loadSheet();
    } catch (err) {
      toast.error('Error guardando convivencia', err instanceof Error ? err.message : '');
    } finally {
      setSavingBehavior(false);
    }
  }

  async function handlePrintRosterPdf() {
    if (!sheet) return;
    setGeneratingPdf(true);
    try {
      const doc = await apiFetch<GeneratedDocumentResult>('/api/documents/generate', {
        method: 'POST',
        token,
        body: {
          documentKind: 'PLANILLA_NOTAS',
          academicGroupId: sheet.group.id,
          subjectId: sheet.subject.id,
          academicPeriodId: sheet.period.id,
        },
      });
      setPdfPreviewTarget({
        id: doc.id,
        title: `Planilla de Parciales — ${sheet.subject.name} (${formatAcademicGroupLabel(sheet.group)} · ${sheet.period.name})`,
        verificationCode: doc.verificationCode,
        sha256Checksum: doc.sha256Checksum,
        downloadUrl: doc.downloadUrl,
        previewUrl: doc.previewUrl,
        sizeBytes: doc.sizeBytes,
        filename: doc.filename,
      });
    } catch (err) {
      toast.error('No se pudo generar la planilla PDF', err instanceof Error ? err.message : '');
    } finally {
      setGeneratingPdf(false);
    }
  }

  const capabilities = sheet?.capabilities ?? workspace.capabilities;
  const allowAttendance = capabilities?.allowAttendance ?? true;
  const showBehaviorTab = Boolean(
    (capabilities?.allowBehaviorModule ?? true) &&
      (sheet?.scale.enableBehaviorGrading ?? workspace.activeScale.enableBehaviorGrading),
  );

  return (
    <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Award className="h-5 w-5 text-blue-700" />
              {roleMode === 'TEACHER'
                ? 'Mi Planilla de Parciales'
                : 'Planillas de Evaluación y Consolidado'}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-blue-900">
              <Sparkles className="h-3 w-3" />
              PARTIAL_SIMPLE · Parciales Ágil
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Registra notas parciales con cálculo automático en vivo, equivalencia a la Escala
            Nacional, nivelaciones de periodo, asistencia y convivencia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadSheet()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingSheet ? 'animate-spin' : ''}`} />
            Recargar
          </button>
          {sheet && (
            <button
              type="button"
              disabled={generatingPdf}
              onClick={() => void handlePrintRosterPdf()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              {generatingPdf ? 'Generando PDF...' : 'Planilla PDF'}
            </button>
          )}
        </div>
      </div>

      {/* Cascada de filtros Año → Sede → Grado y Grupo → Asignatura → Periodo */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label="Año Lectivo">
          <SearchableSelect
            value={effectiveYearId}
            onChange={(e) => {
              setSelectedYearId(e.target.value);
              setSelectedCampusId('');
              setSelectedGroupId('');
              setSelectedPeriodId('');
            }}
            className={fieldInputClass(false)}
          >
            {workspace.years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.yearCode} — {y.name}{' '}
                {y.status === 'VIGENTE' || y.isCurrent
                  ? '★ Vigente'
                  : y.status === 'FINALIZADO' || y.isClosed
                    ? '(Finalizado · Histórico)'
                    : ''}
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        <FormField label="Sede">
          <SearchableSelect
            value={effectiveCampusId}
            onChange={(e) => {
              setSelectedCampusId(e.target.value);
              setSelectedGroupId('');
            }}
            className={fieldInputClass(false)}
          >
            {yearCascade.campuses.length === 0 && <option value="">— Sin sedes —</option>}
            {yearCascade.campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        <FormField label="Grado y Grupo">
          <SearchableSelect
            value={effectiveGroupId}
            onChange={(e) => setSelectedGroupId(e.target.value)}
            className={fieldInputClass(false)}
          >
            {campusCascade.groups.length === 0 && <option value="">— Sin grupos —</option>}
            {campusCascade.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {formatAcademicGroupLabel(g)} ({g.shift.name})
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        <FormField label="Asignatura">
          <SearchableSelect
            value={effectiveSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className={fieldInputClass(false)}
          >
            {availableSubjects.length === 0 && <option value="">— Sin asignaturas —</option>}
            {availableSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        <FormField label="Periodo Académico" className="sm:col-span-2">
          <SearchableSelect
            value={effectivePeriodId}
            onChange={(e) => setSelectedPeriodId(e.target.value)}
            className={fieldInputClass(false)}
          >
            {yearPeriods.length === 0 && <option value="">— Sin periodos —</option>}
            {yearPeriods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code ? `[${p.code}] ` : ''}
                {p.name} ({p.weightPct}%) · {p.status}
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        {sheet && (
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:pt-5">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                sheet.permissions.canEditNow
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-red-100 text-red-800'
              }`}
            >
              {sheet.permissions.canEditNow ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              {sheet.permissions.canEditNow
                ? 'Digitación Habilitada'
                : sheet.permissions.abacReason || 'Solo lectura'}
            </span>

            {sheet.scale.enablePeriodRecovery && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  sheet.permissions.canEditRecoveryNow
                    ? 'bg-indigo-100 text-indigo-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {sheet.permissions.canEditRecoveryNow
                  ? 'Nivelaciones Abiertas'
                  : 'Nivelaciones Cerradas'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Aviso si el Administrador está consultando un año histórico/finalizado */}
      {isViewingHistoricalYear && selectedYearObj && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-950">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Estás consultando el año histórico <strong>{selectedYearObj.name}</strong>{' '}
            (Finalizado). Cualquier corrección de notas requiere permiso{' '}
            <code>grades:modify_closed</code> y justificación auditada (<strong>ABAC-03</strong>).
          </span>
        </div>
      )}

      {/* Alerta visual de calendario académico, cuenta regresiva de cierre y ventana de nivelaciones */}
      <PeriodCalendarAlertBanner
        period={sheet?.period ?? yearPeriods.find((p) => p.id === effectivePeriodId) ?? null}
        allYearPeriods={yearPeriods}
        enablePeriodRecovery={
          sheet?.scale.enablePeriodRecovery ?? workspace.activeScale.enablePeriodRecovery
        }
        canModifyClosed={Boolean(sheet?.permissions.requiresClosedOverride)}
        teacherLabel={
          sheet?.teacherAssignment?.teacher
            ? `${sheet.teacherAssignment.teacher.user.firstName} ${sheet.teacherAssignment.teacher.user.lastName}`
            : null
        }
        contextLabel="GRADEBOOK"
        warningDaysThreshold={workspace.periodClosingAlertDays ?? 5}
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

      {/* Pestañas funcionales */}
      <FormTabs
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as typeof activeTab)}
        tabs={[
          {
            id: 'PARTIALS',
            label: 'Planilla de Parciales',
            icon: Table2,
            badgeCount: sheet?.activities.length,
          },
          ...(allowAttendance
            ? [{ id: 'ATTENDANCE', label: 'Asistencia', icon: CalendarCheck }]
            : []),
          ...(showBehaviorTab
            ? [{ id: 'BEHAVIOR', label: 'Convivencia', icon: HeartHandshake }]
            : []),
          { id: 'CONSOLIDATED', label: 'Consolidado Anual', icon: FileSpreadsheet },
        ]}
      />

      {/* Override ABAC-03 para periodos cerrados */}
      {sheet?.permissions.requiresClosedOverride && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs">
          <p className="flex items-center gap-1.5 font-bold text-amber-950">
            <ShieldAlert className="h-4 w-4 text-amber-700" />
            Periodo cerrado o bloqueado (Override auditado ABAC-03)
          </p>
          <input
            value={closedModifyReason}
            onChange={(e) => setClosedModifyReason(e.target.value)}
            placeholder="Ingresa la justificación obligatoria (mínimo 15 caracteres) para modificar este periodo cerrado..."
            className={`${fieldInputClass(false)} mt-2`}
          />
        </div>
      )}

      {/* PESTAÑA 1: PLANILLA ÁGIL DE PARCIALES */}
      {activeTab === 'PARTIALS' && (
        <div className="space-y-4">
          {loadingSheet ? (
            <div className="flex items-center justify-center p-12">
              <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
            </div>
          ) : !sheet ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
              Selecciona grupo, asignatura y periodo para abrir la planilla de parciales.
            </div>
          ) : (
            <>
              {/* Barra de acciones + KPIs */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                    Estudiantes: <strong>{sheet.summary.totalStudents}</strong>
                  </span>
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                    Aprobados: <strong>{sheet.summary.passingCount}</strong>
                  </span>
                  <span className="rounded-lg bg-rose-50 px-2.5 py-1 font-semibold text-rose-800">
                    Reprobados: <strong>{sheet.summary.failingCount}</strong>
                  </span>
                  {(sheet.summary.recoveredCount ?? 0) > 0 && (
                    <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800">
                      Nivelados: <strong>{sheet.summary.recoveredCount}</strong>
                    </span>
                  )}
                  {sheet.partialWeightsSummary?.allowPartialWeights && (
                    <span
                      className={`rounded-lg px-2.5 py-1 font-semibold ${
                        sheet.partialWeightsSummary.isWeightedActive
                          ? 'bg-blue-50 text-blue-800'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      Pesos parciales: {sheet.partialWeightsSummary.totalWeightPct}%{' '}
                      {sheet.partialWeightsSummary.isWeightedActive
                        ? '(Ponderado activo)'
                        : '(Promedio simple hasta sumar 100%)'}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewMode((v) => (v === 'EDIT' ? 'TABLE' : 'EDIT'))}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {viewMode === 'EDIT' ? 'Vista Tabla / Excel' : 'Volver a Digitación'}
                  </button>

                  {sheet.permissions.canEditNow && (
                    <>
                      <button
                        type="button"
                        disabled={!sheet.teacherAssignment && !currentAssignment}
                        title={
                          !sheet.teacherAssignment && !currentAssignment
                            ? 'Asigna un docente en Carga Académica para crear parciales'
                            : undefined
                        }
                        onClick={openNewPartialModal}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Agregar Parcial
                      </button>
                      <button
                        type="button"
                        disabled={
                          savingGrades ||
                          sheet.activities.length === 0 ||
                          (!sheet.teacherAssignment && !currentAssignment)
                        }
                        onClick={() => void handleSavePartialGrades()}
                        className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingGrades ? 'Guardando...' : 'Guardar Notas'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {!sheet.teacherAssignment && !currentAssignment && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-950">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Esta asignatura aún no tiene un docente asignado en{' '}
                    <strong>Año Lectivo → Carga Académica</strong> para este grupo. Asígnala para
                    habilitar el <strong>Parcial 1</strong> automático y guardar calificaciones.
                  </span>
                </div>
              )}

              {viewMode === 'TABLE' ? (
                <DataTable
                  title={`Planilla ${sheet.subject.name} — ${formatAcademicGroupLabel(sheet.group)} (${sheet.period.name})`}
                  exportFilename={`planilla_${sheet.subject.code}_${sheet.period.code ?? sheet.period.periodNumber}`}
                  schoolName={schoolName}
                  data={sheet.rows}
                  getRowKey={(r) => r.enrollmentId}
                  searchPlaceholder="Buscar estudiante..."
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
                      exportValue: (r) => r.student.fullName,
                      searchValue: (r) => `${r.student.fullName} ${r.student.documentNumber}`,
                    },
                    ...sheet.activities.map((act) => ({
                      key: `act_${act.id}`,
                      header: act.weightPct ? `${act.title} (${act.weightPct}%)` : act.title,
                      render: (r: GradebookRowItem) =>
                        r.activityScores[act.id]?.score !== undefined
                          ? r.activityScores[act.id].score.toFixed(sheet.scale.decimalPlaces)
                          : '—',
                      exportValue: (r: GradebookRowItem) =>
                        r.activityScores[act.id]?.score !== undefined
                          ? r.activityScores[act.id].score
                          : '',
                    })),
                    {
                      key: 'computed',
                      header: 'Computada',
                      render: (r) =>
                        r.grade ? r.grade.numericScore.toFixed(sheet.scale.decimalPlaces) : '—',
                      exportValue: (r) => (r.grade ? r.grade.numericScore : ''),
                    },
                    {
                      key: 'recovery',
                      header: 'Nivelación',
                      render: (r) =>
                        r.grade?.recoveryScore !== null && r.grade?.recoveryScore !== undefined
                          ? r.grade.recoveryScore.toFixed(sheet.scale.decimalPlaces)
                          : '—',
                      exportValue: (r) =>
                        r.grade?.recoveryScore !== null && r.grade?.recoveryScore !== undefined
                          ? r.grade.recoveryScore
                          : '',
                    },
                    {
                      key: 'final',
                      header: 'Definitiva',
                      render: (r) =>
                        r.grade ? (
                          <span className="font-bold text-slate-900">
                            {r.grade.finalPeriodScore.toFixed(sheet.scale.decimalPlaces)}
                          </span>
                        ) : (
                          '—'
                        ),
                      exportValue: (r) => (r.grade ? r.grade.finalPeriodScore : ''),
                    },
                    {
                      key: 'level',
                      header: 'Desempeño Nacional',
                      render: (r) =>
                        r.grade?.performanceLevel ? (
                          <span
                            className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold text-white"
                            style={{ backgroundColor: r.grade.performanceLevel.badgeColorHex }}
                          >
                            {r.grade.performanceLevel.label}
                          </span>
                        ) : (
                          '—'
                        ),
                      exportValue: (r) => r.grade?.performanceLevel?.label ?? '',
                    },
                    {
                      key: 'absences',
                      header: 'Fallas',
                      render: (r) => r.grade?.absencesCount ?? r.trackedAttendanceAbsences,
                      exportValue: (r) => r.grade?.absencesCount ?? r.trackedAttendanceAbsences,
                    },
                  ]}
                />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                        <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2.5">#</th>
                        <th className="sticky left-8 z-10 min-w-[210px] bg-slate-50 px-3 py-2.5">
                          Estudiante
                        </th>
                        {sheet.activities.map((act) => (
                          <th key={act.id} className="min-w-[120px] px-2.5 py-2 text-center">
                            <div className="flex flex-col items-center gap-0.5">
                              <span className="font-bold text-slate-900">{act.title}</span>
                              {sheet.scale.allowPartialWeights && act.weightPct !== null && (
                                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] text-blue-800">
                                  {act.weightPct}%
                                </span>
                              )}
                              {sheet.permissions.canEditNow && (
                                <div className="mt-0.5 flex items-center gap-1">
                                  {workspace.capabilities?.allowOnlineAssessments !== false && (
                                    <button
                                      type="button"
                                      onClick={() => setAssessmentModalActivityId(act.id)}
                                      title="Configurar o revisar evaluación en línea"
                                      className="rounded p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-700"
                                    >
                                      <Sparkles className="h-3 w-3" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openEditPartialModal(act)}
                                    title="Editar parcial"
                                    className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeletePartialColumn(act)}
                                    title="Eliminar parcial"
                                    className="rounded p-0.5 text-slate-400 hover:bg-red-100 hover:text-red-700"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </th>
                        ))}
                        {sheet.activities.length === 0 && (
                          <th className="px-3 py-2.5 text-center font-normal italic text-slate-400">
                            Sin parciales — usa &quot;Agregar Parcial&quot;
                          </th>
                        )}
                        <th className="px-3 py-2.5 text-center">Definitiva</th>
                        <th className="px-3 py-2.5 text-center">Desempeño Nacional</th>
                        {sheet.scale.enablePeriodRecovery && (
                          <th className="px-3 py-2.5 text-center">Nivelación</th>
                        )}
                        {allowAttendance && (
                          <th className="px-2.5 py-2.5 text-center">Fallas</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sheet.rows.map((row, idx) => {
                        const studentScores = scoreDrafts[row.enrollmentId] ?? {};
                        const liveComputed = computePartialPreview(
                          sheet.activities,
                          studentScores,
                          sheet.scale,
                        );
                        const saved = row.grade;
                        const displayedComputed = liveComputed ?? saved?.numericScore ?? null;
                        const displayedFinal =
                          saved &&
                          liveComputed !== null &&
                          Math.abs(liveComputed - saved.numericScore) < 1e-4
                            ? saved.finalPeriodScore
                            : displayedComputed;
                        const liveLevel = matchLevelClient(
                          displayedFinal,
                          sheet.scale.performanceLevels,
                        );
                        const isFailingComputed =
                          saved !== null && saved.numericScore < sheet.scale.passingScore - 1e-6;
                        const absences = saved?.absencesCount ?? row.trackedAttendanceAbsences;

                        return (
                          <tr key={row.enrollmentId} className="hover:bg-slate-50/70">
                            <td className="sticky left-0 bg-white px-3 py-2 font-mono text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="sticky left-8 bg-white px-3 py-2">
                              <p className="font-semibold text-slate-900">{row.student.fullName}</p>
                              <p className="font-mono text-[10px] text-slate-500">
                                {row.student.documentType} {row.student.documentNumber}
                              </p>
                            </td>

                            {sheet.activities.map((act) => (
                              <td key={act.id} className="px-2 py-2 text-center">
                                <input
                                  type="number"
                                  step="0.01"
                                  min={sheet.scale.minScore}
                                  max={sheet.scale.maxScore}
                                  disabled={!sheet.permissions.canEditNow}
                                  value={studentScores[act.id] ?? ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setScoreDrafts((prev) => ({
                                      ...prev,
                                      [row.enrollmentId]: {
                                        ...(prev[row.enrollmentId] ?? {}),
                                        [act.id]: val,
                                      },
                                    }));
                                  }}
                                  placeholder="—"
                                  className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center font-mono text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                                />
                              </td>
                            ))}

                            {sheet.activities.length === 0 && (
                              <td className="px-3 py-2 text-center text-slate-400">—</td>
                            )}

                            {/* Definitiva */}
                            <td className="px-3 py-2 text-center">
                              {displayedFinal !== null ? (
                                <div className="inline-flex flex-col items-center">
                                  <span className="font-mono text-sm font-extrabold text-slate-900">
                                    {displayedFinal.toFixed(sheet.scale.decimalPlaces)}
                                  </span>
                                  {saved?.isRecovered && sheet.scale.showRecoveryBadgeOnReport && (
                                    <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-indigo-800">
                                      Nivelado (orig {saved.numericScore.toFixed(sheet.scale.decimalPlaces)})
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            {/* Desempeño Nacional */}
                            <td className="px-3 py-2 text-center">
                              {liveLevel ? (
                                <span
                                  className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm"
                                  style={{ backgroundColor: liveLevel.badgeColorHex }}
                                >
                                  {liveLevel.label}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            {/* Nivelación de Periodo */}
                            {sheet.scale.enablePeriodRecovery && (
                              <td className="px-3 py-2 text-center">
                                {isFailingComputed ? (
                                  <button
                                    type="button"
                                    disabled={!sheet.permissions.canEditRecoveryNow}
                                    onClick={() => openRecoveryModal(row)}
                                    title={
                                      sheet.permissions.canEditRecoveryNow
                                        ? 'Registrar o editar nivelación de periodo'
                                        : sheet.permissions.recoveryAbacReason ??
                                          'Ventana de nivelaciones cerrada'
                                    }
                                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                                      saved?.recoveryScore !== null
                                        ? 'bg-indigo-100 text-indigo-900 hover:bg-indigo-200'
                                        : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                    }`}
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    {saved?.recoveryScore !== null &&
                                    saved?.recoveryScore !== undefined
                                      ? `Niv: ${saved.recoveryScore.toFixed(sheet.scale.decimalPlaces)}`
                                      : 'Nivelar'}
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-400">
                                    {saved ? 'Aprobado' : '—'}
                                  </span>
                                )}
                              </td>
                            )}

                            {/* Fallas + alerta inasistencia */}
                            {allowAttendance && (
                              <td className="px-2.5 py-2 text-center">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                                    row.absenceAlert
                                      ? 'bg-red-100 text-red-800'
                                      : 'bg-slate-100 text-slate-700'
                                  }`}
                                  title={
                                    row.absenceAlert
                                      ? `Supera el ${sheet.scale.maxAbsencePercent}% máximo de inasistencia`
                                      : undefined
                                  }
                                >
                                  {row.absenceAlert && <AlertTriangle className="h-3 w-3" />}
                                  {absences}
                                </span>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* PESTAÑA 2: ASISTENCIA INTEGRADA */}
      {activeTab === 'ATTENDANCE' && allowAttendance && (
        <AttendanceManager
          token={token}
          schoolName={schoolName}
          roleMode={roleMode}
          initialGroupId={effectiveGroupId}
          initialSubjectId={effectiveSubjectId}
        />
      )}

      {/* PESTAÑA 3: CONVIVENCIA / COMPORTAMIENTO DEL PERIODO */}
      {activeTab === 'BEHAVIOR' && showBehaviorTab && sheet && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Valoración de Convivencia / Comportamiento — {formatAcademicGroupLabel(sheet.group)} ({sheet.period.name})
              </h2>
              <p className="text-xs text-slate-500">
                Registra nota numérica (con equivalencia automática a Escala Nacional) o elige
                directamente el desempeño y agrega observaciones comportamentales.
              </p>
            </div>
            {sheet.permissions.canEditNow && (
              <button
                type="button"
                disabled={savingBehavior}
                onClick={() => void handleSaveBehavior()}
                className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Save className="h-4 w-4" />
                {savingBehavior ? 'Guardando...' : 'Guardar Convivencia'}
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[700px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                  <th className="px-3 py-2.5">Estudiante</th>
                  <th className="w-28 px-3 py-2.5 text-center">Nota</th>
                  <th className="w-56 px-3 py-2.5">Desempeño</th>
                  <th className="px-3 py-2.5">Observación comportamental</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sheet.rows.map((row) => {
                  const d = behaviorDrafts[row.enrollmentId] ?? {
                    numericScore: '',
                    performanceLevelId: '',
                    observation: '',
                  };
                  return (
                    <tr key={row.enrollmentId} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {row.student.fullName}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <input
                          type="number"
                          step="0.01"
                          min={sheet.scale.minScore}
                          max={sheet.scale.maxScore}
                          disabled={!sheet.permissions.canEditNow}
                          value={d.numericScore}
                          onChange={(e) => {
                            const val = e.target.value;
                            const num = val.trim() ? Number(val) : null;
                            const matched =
                              num !== null && !Number.isNaN(num)
                                ? matchLevelClient(num, sheet.scale.performanceLevels)
                                : null;
                            setBehaviorDrafts((prev) => ({
                              ...prev,
                              [row.enrollmentId]: {
                                ...d,
                                numericScore: val,
                                performanceLevelId: matched?.id ?? d.performanceLevelId,
                              },
                            }));
                          }}
                          placeholder="—"
                          className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center font-mono text-xs"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <SearchableSelect
                          disabled={!sheet.permissions.canEditNow}
                          value={d.performanceLevelId}
                          onChange={(e) =>
                            setBehaviorDrafts((prev) => ({
                              ...prev,
                              [row.enrollmentId]: { ...d, performanceLevelId: e.target.value },
                            }))
                          }
                          className={fieldInputClass(false)}
                        >
                          <option value="">Sin valorar</option>
                          {sheet.scale.performanceLevels.map((lvl) => (
                            <option key={lvl.id} value={lvl.id}>
                              {lvl.label} ({lvl.minScore}–{lvl.maxScore})
                            </option>
                          ))}
                        </SearchableSelect>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          disabled={!sheet.permissions.canEditNow}
                          value={d.observation}
                          onChange={(e) =>
                            setBehaviorDrafts((prev) => ({
                              ...prev,
                              [row.enrollmentId]: { ...d, observation: e.target.value },
                            }))
                          }
                          placeholder="Observaciones de convivencia del periodo..."
                          className={fieldInputClass(false)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PESTAÑA 4: CONSOLIDADO ANUAL */}
      {activeTab === 'CONSOLIDATED' && (
        <div className="space-y-4">
          {loadingConsolidated ? (
            <div className="flex items-center justify-center p-10">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            </div>
          ) : consolidated ? (
            <DataTable
              title={`Consolidado Anual — ${formatAcademicGroupLabel(consolidated.group)}`}
              exportFilename={`consolidado_${consolidated.group.code}`}
              schoolName={schoolName}
              data={consolidated.rows}
              getRowKey={(r) => r.enrollmentId}
              searchPlaceholder="Buscar estudiante en el consolidado..."
              columns={[
                {
                  key: 'student',
                  header: 'Estudiante',
                  render: (r) => <span className="font-semibold text-slate-900">{r.student.fullName}</span>,
                  exportValue: (r) => r.student.fullName,
                  searchValue: (r) => `${r.student.fullName} ${r.student.documentNumber}`,
                },
                {
                  key: 'avg',
                  header: 'Promedio General',
                  render: (r) =>
                    r.generalAverage !== null ? (
                      <span className="font-mono font-bold text-slate-900">
                        {r.generalAverage.toFixed(consolidated.scale.decimalPlaces)}
                      </span>
                    ) : (
                      '—'
                    ),
                  exportValue: (r) => r.generalAverage ?? '',
                },
                {
                  key: 'failed',
                  header: 'Áreas Reprobadas',
                  render: (r) => r.failedAreasCount,
                  exportValue: (r) => r.failedAreasCount,
                },
                {
                  key: 'status',
                  header: 'Estado Promoción',
                  render: (r) => (
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        r.promotionStatus === 'PROMOVIBLE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : r.promotionStatus === 'EN_RIESGO_NIVELACION'
                            ? 'bg-amber-100 text-amber-900'
                            : r.promotionStatus === 'NO_PROMOVIBLE'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {r.promotionStatus}
                    </span>
                  ),
                  exportValue: (r) => r.promotionStatus,
                },
              ]}
            />
          ) : (
            <p className="text-xs text-slate-500">Sin datos de consolidado disponibles.</p>
          )}
        </div>
      )}

      {/* MODAL: CREAR / EDITAR PARCIAL */}
      {partialModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleSavePartialColumn(e)}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingPartial ? `Editar Parcial: ${editingPartial.title}` : 'Nueva Columna Parcial'}
              </h3>
              <button
                type="button"
                onClick={() => setPartialModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <FormField label="Nombre del Parcial" required>
              <input
                value={partialForm.title}
                onChange={(e) => setPartialForm({ ...partialForm, title: e.target.value })}
                placeholder="Ej. Taller 1, Quiz 2, Examen Parcial"
                className={fieldInputClass(false)}
              />
            </FormField>

            {sheet?.scale.allowPartialWeights && (
              <FormField
                label="Peso porcentual (%)"
                hint="Opcional. Se aplica promedio ponderado cuando los parciales del periodo suman 100%."
              >
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  value={partialForm.weightPct}
                  onChange={(e) => setPartialForm({ ...partialForm, weightPct: e.target.value })}
                  placeholder="Ej. 30"
                  className={fieldInputClass(false)}
                />
              </FormField>
            )}

            <FormField label="Fecha de evaluación">
              <input
                type="date"
                value={partialForm.assessmentDate}
                onChange={(e) => setPartialForm({ ...partialForm, assessmentDate: e.target.value })}
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Descripción (opcional)">
              <input
                value={partialForm.description}
                onChange={(e) => setPartialForm({ ...partialForm, description: e.target.value })}
                placeholder="Tema o criterio evaluado..."
                className={fieldInputClass(false)}
              />
            </FormField>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPartialModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPartial}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Save className="h-3.5 w-3.5" />
                {savingPartial ? 'Guardando...' : 'Guardar Parcial'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: NIVELACIÓN / RECUPERACIÓN DE PERIODO */}
      {recoveryTarget && sheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <RotateCcw className="h-4 w-4 text-indigo-700" />
                  Nivelación / Recuperación de Periodo
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {recoveryTarget.student.fullName} · {sheet.subject.name} ({sheet.period.name})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecoveryTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-indigo-950">
              <p>
                Nota computada original:{' '}
                <strong className="font-mono">
                  {recoveryTarget.grade?.numericScore.toFixed(sheet.scale.decimalPlaces)}
                </strong>{' '}
                (Mínima aprobatoria: <strong>{sheet.scale.passingScore}</strong>)
              </p>
              <p className="mt-1 text-[11px] text-indigo-900">
                Regla SIEE activa:{' '}
                <strong>
                  {PERIOD_RECOVERY_RULE_LABELS[sheet.scale.periodRecoveryRule]?.label ??
                    sheet.scale.periodRecoveryRule}
                </strong>
                . Nunca perjudica la nota original.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Nota obtenida en nivelación" required>
                <input
                  type="number"
                  step="0.01"
                  min={sheet.scale.minScore}
                  max={sheet.scale.maxScore}
                  value={recoveryForm.recoveryScore}
                  onChange={(e) =>
                    setRecoveryForm({ ...recoveryForm, recoveryScore: e.target.value })
                  }
                  placeholder={`Entre ${sheet.scale.minScore} y ${sheet.scale.maxScore}`}
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Fecha de nivelación">
                <input
                  type="date"
                  value={recoveryForm.recoveryDate}
                  onChange={(e) =>
                    setRecoveryForm({ ...recoveryForm, recoveryDate: e.target.value })
                  }
                  className={fieldInputClass(false)}
                />
              </FormField>
            </div>

            <FormField label="Observación / Acta de nivelación (opcional)">
              <textarea
                rows={2}
                value={recoveryForm.recoveryObservation}
                onChange={(e) =>
                  setRecoveryForm({ ...recoveryForm, recoveryObservation: e.target.value })
                }
                placeholder="Detalle del plan de mejoramiento o sustentación realizada..."
                className={fieldInputClass(false)}
              />
            </FormField>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              {recoveryTarget.grade?.recoveryScore !== null ? (
                <button
                  type="button"
                  disabled={savingRecovery}
                  onClick={() => void handleSaveRecovery(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Quitar nivelación
                </button>
              ) : (
                <span />
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRecoveryTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingRecovery}
                  onClick={() => void handleSaveRecovery(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingRecovery ? 'Aplicando...' : 'Aplicar Nivelación'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {assessmentModalActivityId && (
        <OnlineAssessmentBuilder
          token={token}
          activityId={assessmentModalActivityId}
          roleMode={roleMode}
          onClose={() => setAssessmentModalActivityId(null)}
          onUpdated={() => void loadSheet()}
        />
      )}

      {pdfPreviewTarget && (
        <PdfPreviewModal
          token={token}
          target={pdfPreviewTarget}
          onClose={() => setPdfPreviewTarget(null)}
        />
      )}
    </div>
  );
}
