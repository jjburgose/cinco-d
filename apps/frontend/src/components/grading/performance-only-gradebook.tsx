'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Accessibility,
  AlertTriangle,
  Award,
  BookOpenCheck,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Copy,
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
import {
  DEFAULT_QUALITATIVE_SCALE_PREESCOLAR,
  LEVEL_EVALUATION_MODE_LABELS,
  PERFORMANCE_DIMENSIONS,
  PERFORMANCE_DIMENSION_LABELS,
  PERIOD_RECOVERY_RULE_LABELS,
  TEMPLATE_EDUCATION_LEVEL_LABELS,
  type EducationLevelCode,
  type PerformanceDimensionCode,
} from '@cincod/shared-types';
import {
  compareLearningPerformances,
  formatAcademicGroupLabel,
  getNextPerformanceCodeNumber,
} from '@cincod/shared-validation';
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
  GradebookRowItem,
  GradebookSheetResponse,
  GradingWorkspaceResponse,
  LearningPerformanceItem,
  PerformanceLevelItem,
  QualitativeScaleItemDto,
  RoundingModeType,
} from './types';

interface PerformanceOnlyGradebookProps {
  token: string;
  schoolName?: string;
  roleMode: 'ADMIN' | 'TEACHER';
  workspace: GradingWorkspaceResponse;
  initialGroupId?: string;
  initialSubjectId?: string;
  initialTab?: 'GRADES' | 'BANK' | 'ATTENDANCE' | 'BEHAVIOR' | 'CONSOLIDATED';
}

interface PerfCellDraft {
  numericScore: string;
  qualitativeCode: string;
  isPiarAdjusted: boolean;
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
  customPassingScore?: number | null,
): PerformanceLevelItem | null {
  if (score === null || Number.isNaN(score) || levels.length === 0) return null;
  const exact = levels.find((l) => score >= l.minScore - 1e-6 && score <= l.maxScore + 1e-6);
  let matched = exact ?? null;
  if (!matched) {
    let best = levels[0];
    let dist = Infinity;
    for (const l of levels) {
      const d = score < l.minScore ? l.minScore - score : score > l.maxScore ? score - l.maxScore : 0;
      if (d < dist) {
        dist = d;
        best = l;
      }
    }
    matched = best;
  }
  if (
    matched &&
    customPassingScore !== null &&
    customPassingScore !== undefined &&
    score >= customPassingScore - 1e-6 &&
    !matched.isPassing
  ) {
    const lowestPassing = levels.filter((l) => l.isPassing).sort((a, b) => a.minScore - b.minScore)[0];
    if (lowestPassing) return lowestPassing;
  }
  return matched;
}

function matchQualClient(
  score: number | null,
  qualScale: readonly QualitativeScaleItemDto[],
  levels: PerformanceLevelItem[],
): QualitativeScaleItemDto | null {
  if (score === null || Number.isNaN(score) || qualScale.length === 0) return null;
  const national = matchLevelClient(score, levels);
  if (national?.nationalLevel) {
    const exact = qualScale.find((q) => q.nationalLevel === national.nationalLevel);
    if (exact) return exact;
  }
  let best = qualScale[0];
  let dist = Infinity;
  for (const q of qualScale) {
    const d = Math.abs(score - q.numericEquivalent);
    if (d < dist) {
      dist = d;
      best = q;
    }
  }
  return best;
}

function computePerformancePreview(
  performances: LearningPerformanceItem[],
  rowMap: Record<string, PerfCellDraft>,
  sheet: GradebookSheetResponse,
): { score: number | null; qualItem: QualitativeScaleItemDto | null } {
  if (performances.length === 0) return { score: null, qualItem: null };
  const evalMode = sheet.levelConfig?.evaluationMode ?? 'NUMERIC';
  const isQual = evalMode === 'QUALITATIVE';
  const qualScale: readonly QualitativeScaleItemDto[] =
    sheet.levelConfig?.qualitativeScale && sheet.levelConfig.qualitativeScale.length > 0
      ? sheet.levelConfig.qualitativeScale
      : DEFAULT_QUALITATIVE_SCALE_PREESCOLAR;
  const allowWeights = Boolean(sheet.levelConfig?.allowPerformanceWeights);

  const numericMap = new Map<string, number>();
  for (const perf of performances) {
    const cell = rowMap[perf.id];
    if (!cell) continue;
    if (isQual) {
      if (cell.qualitativeCode) {
        const q = qualScale.find((x) => x.code === cell.qualitativeCode);
        if (q) numericMap.set(perf.id, q.numericEquivalent);
      }
    } else if (cell.numericScore.trim() !== '') {
      const n = Number(cell.numericScore);
      if (!Number.isNaN(n)) {
        numericMap.set(perf.id, Math.min(sheet.scale.maxScore, Math.max(sheet.scale.minScore, n)));
      }
    }
  }

  if (numericMap.size === 0) return { score: null, qualItem: null };

  const standardPerfs = performances.filter((p) => !p.isPiarAdapted);
  const weights = standardPerfs.map((p) =>
    p.weightPct !== null && p.weightPct !== undefined && p.weightPct > 0 ? p.weightPct : null,
  );
  const allHaveWeights = standardPerfs.length > 0 && weights.every((w) => w !== null);
  const weightSum = allHaveWeights
    ? Number((weights as number[]).reduce((acc, w) => acc + w, 0).toFixed(2))
    : 0;
  const useWeighted = allowWeights && allHaveWeights && Math.abs(weightSum - 100) <= 0.01;

  let raw: number | null = null;
  if (useWeighted) {
    let wSum = 0;
    let totalW = 0;
    for (const p of performances) {
      const s = numericMap.get(p.id);
      if (s !== undefined && p.weightPct !== null && p.weightPct !== undefined && p.weightPct > 0) {
        wSum += s * p.weightPct;
        totalW += p.weightPct;
      }
    }
    if (totalW > 0) raw = wSum / totalW;
  }
  if (raw === null) {
    let sum = 0;
    let count = 0;
    for (const s of numericMap.values()) {
      sum += s;
      count += 1;
    }
    raw = count > 0 ? sum / count : 0;
  }

  const rounded = roundClient(
    Math.min(sheet.scale.maxScore, Math.max(sheet.scale.minScore, raw)),
    sheet.scale.decimalPlaces,
    sheet.scale.roundingMode,
  );

  const qualItem =
    evalMode === 'QUALITATIVE' || evalMode === 'MIXED'
      ? matchQualClient(rounded, qualScale, sheet.scale.performanceLevels)
      : null;

  return { score: rounded, qualItem };
}

export function PerformanceOnlyGradebook({
  token,
  schoolName,
  roleMode,
  workspace,
  initialGroupId,
  initialSubjectId,
  initialTab = 'GRADES',
}: PerformanceOnlyGradebookProps) {
  const toast = useToast();
  const sheetRequestIdRef = useRef(0);

  // Selección inicial síncrona en cascada (Año VIGENTE → Sede Principal → Todos los grados y grupos)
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

  const [activeTab, setActiveTab] = useState<
    'GRADES' | 'BANK' | 'ATTENDANCE' | 'BEHAVIOR' | 'CONSOLIDATED'
  >(initialTab);
  const [viewMode, setViewMode] = useState<'EDIT' | 'TABLE'>('EDIT');

  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingGrades, setSavingGrades] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfPreviewTarget, setPdfPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  const [sheet, setSheet] = useState<GradebookSheetResponse | null>(null);
  const [cellDrafts, setCellDrafts] = useState<Record<string, Record<string, PerfCellDraft>>>({});
  const [closedModifyReason, setClosedModifyReason] = useState('');

  // Modal Crear / Editar Desempeño
  const [perfModalOpen, setPerfModalOpen] = useState(false);
  const [editingPerf, setEditingPerf] = useState<LearningPerformanceItem | null>(null);
  const [perfForm, setPerfForm] = useState({
    code: '',
    title: '',
    description: '',
    dimension: 'GENERAL' as PerformanceDimensionCode,
    scope: 'GRADE_BANK' as 'GRADE_BANK' | 'GROUP_ASSIGNMENT',
    weightPct: '',
    isPiarAdapted: false,
    piarNotes: '',
  });
  const [savingPerf, setSavingPerf] = useState(false);

  // Modal Clonar Desempeños
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [cloneSourcePeriodId, setCloneSourcePeriodId] = useState('');
  const [cloneIncludePiar, setCloneIncludePiar] = useState(true);
  const [cloningPerfs, setCloningPerfs] = useState(false);

  // Modal Ajuste Razonable PIAR
  const [piarTarget, setPiarTarget] = useState<GradebookRowItem | null>(null);
  const [piarForm, setPiarForm] = useState({
    hasReasonableAdjustment: true,
    adjustmentSummary: '',
    adaptedObjectives: '',
    evaluationAccommodations: '',
    customPassingScore: '',
    showPiarNoteOnReport: true,
  });
  const [savingPiar, setSavingPiar] = useState(false);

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
    () => workspace.periods.filter((p) => !effectiveYearId || p.academicYearId === effectiveYearId),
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

  const loadSheet = useCallback(async () => {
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
      const res = await apiFetch<GradebookSheetResponse>(
        `/api/grading/gradebook?${params.toString()}`,
        { token },
      );
      if (reqId !== sheetRequestIdRef.current) return;
      setSheet(res);

      const perfs = res.learningPerformances ?? [];
      const nextCells: Record<string, Record<string, PerfCellDraft>> = {};
      const nextBehavior: Record<
        string,
        { numericScore: string; performanceLevelId: string; observation: string }
      > = {};

      for (const row of res.rows) {
        const studentMap: Record<string, PerfCellDraft> = {};
        const savedScores = row.performanceScores ?? {};
        for (const perf of perfs) {
          const s = savedScores[perf.id];
          studentMap[perf.id] = {
            numericScore:
              s?.numericScore !== null && s?.numericScore !== undefined
                ? String(s.numericScore)
                : '',
            qualitativeCode: s?.qualitativeCode ?? '',
            isPiarAdjusted: Boolean(s?.isPiarAdjusted),
          };
        }
        nextCells[row.enrollmentId] = studentMap;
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
      setCellDrafts(nextCells);
      setBehaviorDrafts(nextBehavior);
    } catch (err) {
      if (reqId !== sheetRequestIdRef.current) return;
      toast.error(
        'Error cargando planilla por desempeños',
        err instanceof Error ? err.message : '',
      );
      setSheet(null);
    } finally {
      if (reqId === sheetRequestIdRef.current) {
        setLoadingSheet(false);
      }
    }
  }, [effectiveGroupId, effectiveSubjectId, effectivePeriodId, currentAssignment, token, toast]);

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

  const capabilities = sheet?.capabilities ?? workspace.capabilities;
  const allowAttendance = capabilities?.allowAttendance ?? true;
  const allowPiar = capabilities?.allowPiarAdjustments ?? false;
  const showBehaviorTab = Boolean(
    (capabilities?.allowBehaviorModule ?? true) &&
      (sheet?.scale.enableBehaviorGrading ?? workspace.activeScale.enableBehaviorGrading),
  );

  const performances = useMemo(
    () => [...(sheet?.learningPerformances ?? [])].sort(compareLearningPerformances),
    [sheet?.learningPerformances],
  );
  const evalMode = sheet?.levelConfig?.evaluationMode ?? 'NUMERIC';
  const isQualitativeMode = evalMode === 'QUALITATIVE';
  const qualScale: readonly QualitativeScaleItemDto[] =
    sheet?.levelConfig?.qualitativeScale && sheet.levelConfig.qualitativeScale.length > 0
      ? sheet.levelConfig.qualitativeScale
      : DEFAULT_QUALITATIVE_SCALE_PREESCOLAR;
  const piarStudentsCount = useMemo(
    () => (sheet?.rows ?? []).filter((r) => r.student.hasPiar).length,
    [sheet?.rows],
  );

  // --- CRUD Desempeños de Aprendizaje ---
  function openNewPerfModal() {
    setEditingPerf(null);
    const nextNum = getNextPerformanceCodeNumber(performances, false);
    setPerfForm({
      code: `DES-${String(nextNum).padStart(2, '0')}`,
      title: '',
      description: '',
      dimension: 'GENERAL',
      scope: roleMode === 'ADMIN' ? 'GRADE_BANK' : 'GROUP_ASSIGNMENT',
      weightPct: '',
      isPiarAdapted: false,
      piarNotes: '',
    });
    setPerfModalOpen(true);
  }

  function openEditPerfModal(p: LearningPerformanceItem) {
    setEditingPerf(p);
    setPerfForm({
      code: p.code,
      title: p.title,
      description: p.description,
      dimension: (p.dimension as PerformanceDimensionCode) || 'GENERAL',
      scope: p.scope,
      weightPct: p.weightPct !== null && p.weightPct !== undefined ? String(p.weightPct) : '',
      isPiarAdapted: p.isPiarAdapted,
      piarNotes: p.piarNotes ?? '',
    });
    setPerfModalOpen(true);
  }

  async function handleSavePerf(e: FormEvent) {
    e.preventDefault();
    if (!sheet || !effectivePeriodId || !effectiveSubjectId) return;
    if (perfForm.title.trim().length < 3 || perfForm.description.trim().length < 5) {
      toast.warning(
        'Completa los datos del desempeño',
        'El título requiere al menos 3 caracteres y la descripción al menos 5.',
      );
      return;
    }

    const assignmentId = sheet.teacherAssignment?.id ?? currentAssignment?.id ?? null;
    if (perfForm.scope === 'GROUP_ASSIGNMENT' && !assignmentId) {
      toast.warning('No existe carga docente asignada; guarda el desempeño a nivel de Grado.');
      return;
    }

    setSavingPerf(true);
    try {
      const basePayload = {
        code: perfForm.code.trim().toUpperCase() || undefined,
        title: perfForm.title.trim(),
        description: perfForm.description.trim(),
        dimension: perfForm.dimension || null,
        weightPct:
          sheet.levelConfig?.allowPerformanceWeights && perfForm.weightPct.trim()
            ? Number(perfForm.weightPct)
            : null,
        isPiarAdapted: allowPiar ? perfForm.isPiarAdapted : false,
        piarNotes: allowPiar && perfForm.isPiarAdapted ? perfForm.piarNotes.trim() || null : null,
        closedModifyReason: closedModifyReason.trim() || undefined,
      };

      if (editingPerf) {
        await apiFetch(`/api/grading/performances/${editingPerf.id}`, {
          method: 'PATCH',
          token,
          body: basePayload,
        });
        toast.success('Desempeño actualizado', basePayload.title);
      } else {
        await apiFetch('/api/grading/performances', {
          method: 'POST',
          token,
          body: {
            academicPeriodId: effectivePeriodId,
            subjectId: effectiveSubjectId,
            gradeLevelId: sheet.group.gradeLevel.id,
            teacherAssignmentId: perfForm.scope === 'GROUP_ASSIGNMENT' ? assignmentId : null,
            ...basePayload,
          },
        });
        toast.success('Desempeño creado en el banco', basePayload.title);
      }
      setPerfModalOpen(false);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo guardar el desempeño', err instanceof Error ? err.message : '');
    } finally {
      setSavingPerf(false);
    }
  }

  async function handleDeletePerf(p: LearningPerformanceItem) {
    if (
      !window.confirm(
        `¿Eliminar el desempeño "${p.code} — ${p.title}"? Se recalcularán las definitivas de los estudiantes.`,
      )
    ) {
      return;
    }
    try {
      const qs = closedModifyReason.trim()
        ? `?closedModifyReason=${encodeURIComponent(closedModifyReason.trim())}`
        : '';
      await apiFetch(`/api/grading/performances/${p.id}${qs}`, {
        method: 'DELETE',
        token,
      });
      toast.info('Desempeño eliminado', p.title);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo eliminar el desempeño', err instanceof Error ? err.message : '');
    }
  }

  async function handleClonePerfs(e: FormEvent) {
    e.preventDefault();
    if (!sheet || !cloneSourcePeriodId || !effectivePeriodId) return;
    setCloningPerfs(true);
    try {
      const res = await apiFetch<{ clonedCount: number; skippedCount: number }>(
        '/api/grading/performances/clone',
        {
          method: 'POST',
          token,
          body: {
            sourceAcademicPeriodId: cloneSourcePeriodId,
            targetAcademicPeriodId: effectivePeriodId,
            subjectId: sheet.subject.id,
            gradeLevelId: sheet.group.gradeLevel.id,
            teacherAssignmentId:
              roleMode === 'TEACHER' ? (sheet.teacherAssignment?.id ?? currentAssignment?.id) : null,
            includePiarAdapted: cloneIncludePiar && allowPiar,
          },
        },
      );
      toast.success(
        'Desempeños clonados',
        `${res.clonedCount} copiado(s), ${res.skippedCount} omitido(s) por código existente.`,
      );
      setCloneModalOpen(false);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudieron clonar los desempeños', err instanceof Error ? err.message : '');
    } finally {
      setCloningPerfs(false);
    }
  }

  // --- Guardado masivo de valoraciones por desempeño ---
  async function handleSavePerformanceGrades() {
    if (!sheet) return;
    const assignmentId = sheet.teacherAssignment?.id ?? currentAssignment?.id;
    if (!assignmentId) {
      toast.warning('Asigna primero un docente en Carga Académica para guardar valoraciones.');
      return;
    }
    if (performances.length === 0) {
      toast.warning('Registra al menos un desempeño de aprendizaje antes de guardar.');
      return;
    }

    const grades: Array<{
      enrollmentId: string;
      learningPerformanceId: string;
      numericScore: number | null;
      qualitativeCode: string | null;
      isPiarAdjusted: boolean;
    }> = [];

    for (const row of sheet.rows) {
      const studentMap = cellDrafts[row.enrollmentId] ?? {};
      const prevMap = row.performanceScores ?? {};
      for (const perf of performances) {
        const cell = studentMap[perf.id];
        const prev = prevMap[perf.id];
        if (!cell) continue;

        if (isQualitativeMode) {
          const qCode = cell.qualitativeCode.trim() || null;
          if (!qCode && !prev) continue;
          grades.push({
            enrollmentId: row.enrollmentId,
            learningPerformanceId: perf.id,
            numericScore: null,
            qualitativeCode: qCode,
            isPiarAdjusted: allowPiar && row.student.hasPiar && (cell.isPiarAdjusted || perf.isPiarAdapted),
          });
        } else {
          const rawStr = cell.numericScore.trim();
          if (!rawStr) {
            if (prev !== undefined) {
              grades.push({
                enrollmentId: row.enrollmentId,
                learningPerformanceId: perf.id,
                numericScore: null,
                qualitativeCode: null,
                isPiarAdjusted: false,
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
              `En "${perf.code}", ingresa un valor entre ${sheet.scale.minScore} y ${sheet.scale.maxScore}.`,
            );
            return;
          }
          grades.push({
            enrollmentId: row.enrollmentId,
            learningPerformanceId: perf.id,
            numericScore: parsed,
            qualitativeCode: null,
            isPiarAdjusted: allowPiar && row.student.hasPiar && (cell.isPiarAdjusted || perf.isPiarAdapted),
          });
        }
      }
    }

    if (grades.length === 0) {
      toast.info('No hay valoraciones por desempeño pendientes de guardar.');
      return;
    }

    setSavingGrades(true);
    try {
      const res = await apiFetch<{ savedItems: number; affectedStudents: number }>(
        '/api/grading/performance-grades/bulk',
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
        'Planilla por desempeños guardada',
        `${res.savedItems} valoración(es) procesadas y ${res.affectedStudents} estudiante(s) recalculados.`,
      );
      await loadSheet();
    } catch (err) {
      toast.error('Error guardando planilla por desempeños', err instanceof Error ? err.message : '');
    } finally {
      setSavingGrades(false);
    }
  }

  // --- Ajustes Razonables PIAR ---
  function openPiarModal(row: GradebookRowItem) {
    setPiarTarget(row);
    const existing = row.piarAdjustment;
    setPiarForm({
      hasReasonableAdjustment: existing?.hasReasonableAdjustment ?? true,
      adjustmentSummary: existing?.adjustmentSummary ?? '',
      adaptedObjectives: existing?.adaptedObjectives ?? '',
      evaluationAccommodations: existing?.evaluationAccommodations ?? '',
      customPassingScore:
        existing?.customPassingScore !== null && existing?.customPassingScore !== undefined
          ? String(existing.customPassingScore)
          : '',
      showPiarNoteOnReport: existing?.showPiarNoteOnReport ?? true,
    });
  }

  async function handleSavePiarAdjustment(e: FormEvent) {
    e.preventDefault();
    if (!sheet || !piarTarget) return;
    if (piarForm.adjustmentSummary.trim().length < 5) {
      toast.warning('Describe brevemente el ajuste razonable (mínimo 5 caracteres).');
      return;
    }
    setSavingPiar(true);
    try {
      await apiFetch('/api/grading/piar-adjustments', {
        method: 'PUT',
        token,
        body: {
          enrollmentId: piarTarget.enrollmentId,
          subjectId: sheet.subject.id,
          academicPeriodId: sheet.period.id,
          hasReasonableAdjustment: piarForm.hasReasonableAdjustment,
          adjustmentSummary: piarForm.adjustmentSummary.trim(),
          adaptedObjectives: piarForm.adaptedObjectives.trim() || null,
          evaluationAccommodations: piarForm.evaluationAccommodations.trim() || null,
          customPassingScore: piarForm.customPassingScore.trim()
            ? Number(piarForm.customPassingScore)
            : null,
          showPiarNoteOnReport: piarForm.showPiarNoteOnReport,
          closedModifyReason: closedModifyReason.trim() || undefined,
        },
      });
      toast.success(
        'Ajuste razonable PIAR guardado',
        `${piarTarget.student.fullName} actualizado según Decreto 1421.`,
      );
      setPiarTarget(null);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo guardar el ajuste PIAR', err instanceof Error ? err.message : '');
    } finally {
      setSavingPiar(false);
    }
  }

  async function handleDeletePiarAdjustment() {
    if (!piarTarget?.piarAdjustment?.id) return;
    setSavingPiar(true);
    try {
      const qs = closedModifyReason.trim()
        ? `?closedModifyReason=${encodeURIComponent(closedModifyReason.trim())}`
        : '';
      await apiFetch(`/api/grading/piar-adjustments/${piarTarget.piarAdjustment.id}${qs}`, {
        method: 'DELETE',
        token,
      });
      toast.info('Ajuste PIAR retirado del periodo');
      setPiarTarget(null);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo eliminar el ajuste PIAR', err instanceof Error ? err.message : '');
    } finally {
      setSavingPiar(false);
    }
  }

  // --- Nivelación de Periodo ---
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

  // --- Convivencia ---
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
        title: `Planilla por Desempeños — ${sheet.subject.name} (${formatAcademicGroupLabel(sheet.group)} · ${sheet.period.name})`,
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

  const levelEduCode = (sheet?.levelConfig?.educationLevel ??
    sheet?.group.gradeLevel.educationLevel ??
    '') as EducationLevelCode;

  return (
    <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Award className="h-5 w-5 text-indigo-700" />
              {roleMode === 'TEACHER'
                ? 'Mi Planilla por Desempeños'
                : 'Planillas por Desempeños y Consolidado'}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-indigo-900">
              <Sparkles className="h-3 w-3" />
              PERFORMANCE_ONLY · Desempeños
            </span>
            {sheet?.levelConfig && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  evalMode === 'QUALITATIVE'
                    ? 'bg-purple-100 text-purple-900'
                    : evalMode === 'MIXED'
                      ? 'bg-blue-100 text-blue-900'
                      : 'bg-emerald-100 text-emerald-900'
                }`}
              >
                {TEMPLATE_EDUCATION_LEVEL_LABELS[levelEduCode] ?? sheet.levelConfig.educationLevel} ·{' '}
                {LEVEL_EVALUATION_MODE_LABELS[evalMode].shortLabel}
              </span>
            )}
            {allowPiar && piarStudentsCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-100 px-2.5 py-0.5 text-[11px] font-bold text-fuchsia-900">
                <Accessibility className="h-3 w-3" />
                {piarStudentsCount} estudiante(s) PIAR
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Evalúa por desempeños de aprendizaje con reglas por nivel educativo (cualitativo o
            numérico), ajustes razonables PIAR (Decreto 1421), nivelaciones y asistencia.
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

      {isViewingHistoricalYear && selectedYearObj && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-950">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Estás consultando el año histórico <strong>{selectedYearObj.name}</strong> (Finalizado).
            Toda modificación requiere permiso <code>grades:modify_closed</code> y justificación
            auditada (<strong>ABAC-03</strong>).
          </span>
        </div>
      )}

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
                {sheet.summary.gradedCount}/{sheet.summary.totalStudents} valorados
              </span>
              {!isQualitativeMode && sheet.summary.averageScore !== null && (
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

      <FormTabs
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as typeof activeTab)}
        tabs={[
          {
            id: 'GRADES',
            label: 'Planilla de Desempeños',
            icon: Table2,
            badgeCount: sheet?.rows.length,
          },
          {
            id: 'BANK',
            label: 'Banco de Desempeños',
            icon: BookOpenCheck,
            badgeCount: performances.length,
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

      {/* PESTAÑA 1: PLANILLA POR DESEMPEÑOS */}
      {activeTab === 'GRADES' && (
        <div className="space-y-4">
          {loadingSheet ? (
            <div className="flex items-center justify-center p-12">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
            </div>
          ) : !sheet ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
              Selecciona grupo, asignatura y periodo para abrir la planilla por desempeños.
            </div>
          ) : (
            <>
              {isQualitativeMode && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200 bg-purple-50/70 px-4 py-2.5 text-xs text-purple-950">
                  <span>
                    <strong>Modo Cualitativo activo ({levelEduCode}):</strong> selecciona el nivel
                    descriptivo por desempeño; el boletín PDF mostrará la valoración cualitativa sin
                    exigir nota numérica.
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {qualScale.map((q) => (
                      <span
                        key={q.code}
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: q.colorHex }}
                      >
                        {q.shortCode} = {q.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                    Desempeños: <strong>{performances.length}</strong>
                  </span>
                  {sheet.performanceWeightsSummary?.allowPerformanceWeights && (
                    <span
                      className={`rounded-lg px-2.5 py-1 font-semibold ${
                        sheet.performanceWeightsSummary.isWeightedActive
                          ? 'bg-blue-50 text-blue-800'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      Pesos: {sheet.performanceWeightsSummary.totalWeightPct}%{' '}
                      {sheet.performanceWeightsSummary.isWeightedActive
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
                        onClick={openNewPerfModal}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Nuevo Desempeño
                      </button>
                      <button
                        type="button"
                        disabled={
                          savingGrades ||
                          performances.length === 0 ||
                          (!sheet.teacherAssignment && !currentAssignment)
                        }
                        onClick={() => void handleSavePerformanceGrades()}
                        className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingGrades ? 'Guardando...' : 'Guardar Valoraciones'}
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
                    <strong>Año Lectivo → Carga Académica</strong> para este grupo. Puedes alimentar
                    el Banco de Desempeños por grado, pero debes asignar docente para guardar notas.
                  </span>
                </div>
              )}

              {viewMode === 'TABLE' ? (
                <DataTable
                  title={`Planilla por Desempeños — ${sheet.subject.name} (${formatAcademicGroupLabel(sheet.group)} · ${sheet.period.name})`}
                  exportFilename={`desempenos_${sheet.subject.code}_${sheet.period.code ?? sheet.period.periodNumber}`}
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
                          <p className="font-semibold text-slate-900">
                            {r.student.fullName}
                            {r.student.hasPiar && (
                              <span className="ml-1.5 rounded bg-fuchsia-100 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-800">
                                PIAR
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {r.student.documentType} {r.student.documentNumber}
                          </p>
                        </div>
                      ),
                      exportValue: (r) => r.student.fullName,
                      searchValue: (r) => `${r.student.fullName} ${r.student.documentNumber}`,
                    },
                    ...performances.map((perf) => ({
                      key: `perf_${perf.id}`,
                      header: perf.weightPct ? `${perf.code} (${perf.weightPct}%)` : perf.code,
                      render: (r: GradebookRowItem) => {
                        const s = r.performanceScores?.[perf.id];
                        if (!s) return '—';
                        if (isQualitativeMode) return s.qualitativeLabel || s.qualitativeCode || '—';
                        return s.numericScore !== null
                          ? s.numericScore.toFixed(sheet.scale.decimalPlaces)
                          : '—';
                      },
                      exportValue: (r: GradebookRowItem) => {
                        const s = r.performanceScores?.[perf.id];
                        if (!s) return '';
                        return isQualitativeMode
                          ? (s.qualitativeLabel || s.qualitativeCode || '')
                          : (s.numericScore ?? '');
                      },
                    })),
                    {
                      key: 'final',
                      header: isQualitativeMode ? 'Valoración Consolidada' : 'Definitiva',
                      render: (r) => {
                        if (!r.grade) return '—';
                        if (r.grade.isQualitative && r.grade.qualitativeLabel) {
                          return (
                            <span
                              className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold text-white"
                              style={{
                                backgroundColor: r.grade.performanceLevel?.badgeColorHex ?? '#4F46E5',
                              }}
                            >
                              {r.grade.qualitativeLabel}
                            </span>
                          );
                        }
                        return (
                          <span className="font-mono font-bold text-slate-900">
                            {r.grade.finalPeriodScore.toFixed(sheet.scale.decimalPlaces)}
                          </span>
                        );
                      },
                      exportValue: (r) =>
                        r.grade
                          ? r.grade.isQualitative
                            ? (r.grade.qualitativeLabel ?? '')
                            : r.grade.finalPeriodScore
                          : '',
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
                            {r.grade.qualitativeLabel || r.grade.performanceLevel.label}
                          </span>
                        ) : (
                          '—'
                        ),
                      exportValue: (r) =>
                        r.grade?.qualitativeLabel || r.grade?.performanceLevel?.label || '',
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
                  <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                        <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2.5">#</th>
                        <th className="sticky left-8 z-10 min-w-[230px] bg-slate-50 px-3 py-2.5">
                          Estudiante
                        </th>
                        {performances.map((perf) => (
                          <th key={perf.id} className="min-w-[140px] px-2.5 py-2 text-center">
                            <div className="flex flex-col items-center gap-0.5">
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-[10px] text-indigo-700">
                                  {perf.code}
                                </span>
                                {perf.isPiarAdapted && (
                                  <span className="rounded bg-fuchsia-100 px-1 py-0.5 text-[9px] font-bold text-fuchsia-800">
                                    PIAR
                                  </span>
                                )}
                              </div>
                              <span
                                className="max-w-[140px] truncate text-[11px] font-bold normal-case text-slate-900"
                                title={`${perf.title} — ${perf.description}`}
                              >
                                {perf.title}
                              </span>
                              {sheet.levelConfig?.allowPerformanceWeights &&
                                perf.weightPct !== null && (
                                  <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] text-blue-800">
                                    {perf.weightPct}%
                                  </span>
                                )}
                              {sheet.permissions.canEditNow && (
                                <div className="mt-0.5 flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditPerfModal(perf)}
                                    title="Editar desempeño"
                                    className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeletePerf(perf)}
                                    title="Eliminar desempeño"
                                    className="rounded p-0.5 text-slate-400 hover:bg-red-100 hover:text-red-700"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </th>
                        ))}
                        {performances.length === 0 && (
                          <th className="px-4 py-2.5 text-center font-normal italic text-slate-400">
                            Sin desempeños en este periodo — usa &quot;Nuevo Desempeño&quot; o
                            clona desde el Banco
                          </th>
                        )}
                        <th className="px-3 py-2.5 text-center">
                          {isQualitativeMode ? 'Valoración' : 'Definitiva'}
                        </th>
                        <th className="px-3 py-2.5 text-center">Desempeño</th>
                        {sheet.scale.enablePeriodRecovery && !isQualitativeMode && (
                          <th className="px-3 py-2.5 text-center">Nivelación</th>
                        )}
                        {allowAttendance && <th className="px-2.5 py-2.5 text-center">Fallas</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sheet.rows.map((row, idx) => {
                        const studentCells = cellDrafts[row.enrollmentId] ?? {};
                        const preview = computePerformancePreview(performances, studentCells, sheet);
                        const saved = row.grade;
                        const customPassing =
                          row.piarAdjustment?.hasReasonableAdjustment &&
                          row.piarAdjustment.customPassingScore !== null
                            ? row.piarAdjustment.customPassingScore
                            : sheet.levelConfig?.passingScoreOverride ?? sheet.scale.passingScore;

                        const displayedComputed = preview.score ?? saved?.numericScore ?? null;
                        const displayedFinal =
                          saved &&
                          preview.score !== null &&
                          Math.abs(preview.score - saved.numericScore) < 1e-4
                            ? saved.finalPeriodScore
                            : displayedComputed;
                        const liveLevel = matchLevelClient(
                          displayedFinal,
                          sheet.scale.performanceLevels,
                          customPassing,
                        );
                        const displayedQual =
                          preview.qualItem ??
                          (saved?.qualitativeLabel
                            ? {
                                code: saved.qualitativeCode ?? '',
                                shortCode: saved.qualitativeCode?.slice(0, 2) ?? '',
                                label: saved.qualitativeLabel,
                                colorHex: liveLevel?.badgeColorHex ?? '#4F46E5',
                              }
                            : null);
                        const isFailingComputed =
                          saved !== null && saved.numericScore < customPassing - 1e-6;
                        const absences = saved?.absencesCount ?? row.trackedAttendanceAbsences;

                        return (
                          <tr key={row.enrollmentId} className="hover:bg-slate-50/70">
                            <td className="sticky left-0 bg-white px-3 py-2 font-mono text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="sticky left-8 bg-white px-3 py-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-900">
                                  {row.student.fullName}
                                </span>
                                {row.student.hasPiar && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-fuchsia-100 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-900">
                                    <Accessibility className="h-2.5 w-2.5" />
                                    PIAR
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[10px] text-slate-500">
                                  {row.student.documentType} {row.student.documentNumber}
                                </span>
                                {allowPiar && row.student.hasPiar && (
                                  <button
                                    type="button"
                                    onClick={() => openPiarModal(row)}
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                                      row.piarAdjustment
                                        ? 'bg-fuchsia-600 text-white hover:bg-fuchsia-700'
                                        : 'border border-fuchsia-300 bg-fuchsia-50 text-fuchsia-800 hover:bg-fuchsia-100'
                                    }`}
                                  >
                                    {row.piarAdjustment ? 'Ajuste PIAR ✓' : '+ Ajuste PIAR'}
                                  </button>
                                )}
                              </div>
                            </td>

                            {performances.map((perf) => {
                              const cell = studentCells[perf.id] ?? {
                                numericScore: '',
                                qualitativeCode: '',
                                isPiarAdjusted: false,
                              };
                              const hideNonPiarDisabled = perf.isPiarAdapted && !row.student.hasPiar;

                              return (
                                <td key={perf.id} className="px-2 py-2 text-center">
                                  {hideNonPiarDisabled ? (
                                    <span
                                      className="text-[10px] italic text-slate-300"
                                      title="Desempeño adaptado exclusivo para estudiantes PIAR"
                                    >
                                      Solo PIAR
                                    </span>
                                  ) : isQualitativeMode ? (
                                    <SearchableSelect
                                      disabled={!sheet.permissions.canEditNow}
                                      value={cell.qualitativeCode}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setCellDrafts((prev) => ({
                                          ...prev,
                                          [row.enrollmentId]: {
                                            ...(prev[row.enrollmentId] ?? {}),
                                            [perf.id]: { ...cell, qualitativeCode: val },
                                          },
                                        }));
                                      }}
                                      placeholder="Sin valorar"
                                      className="w-36 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 focus:border-purple-500 focus:outline-none disabled:bg-slate-100"
                                    >
                                      <option value="">— Sin valorar —</option>
                                      {qualScale.map((q) => (
                                        <option key={q.code} value={q.code}>
                                          {q.shortCode} · {q.label}
                                        </option>
                                      ))}
                                    </SearchableSelect>
                                  ) : (
                                    <input
                                      type="number"
                                      step="0.01"
                                      min={sheet.scale.minScore}
                                      max={sheet.scale.maxScore}
                                      disabled={!sheet.permissions.canEditNow}
                                      value={cell.numericScore}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setCellDrafts((prev) => ({
                                          ...prev,
                                          [row.enrollmentId]: {
                                            ...(prev[row.enrollmentId] ?? {}),
                                            [perf.id]: { ...cell, numericScore: val },
                                          },
                                        }));
                                      }}
                                      placeholder="—"
                                      className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center font-mono text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                                    />
                                  )}
                                </td>
                              );
                            })}

                            {performances.length === 0 && (
                              <td className="px-3 py-2 text-center text-slate-400">—</td>
                            )}

                            {/* Definitiva / Valoración Consolidada */}
                            <td className="px-3 py-2 text-center">
                              {isQualitativeMode ? (
                                displayedQual ? (
                                  <span
                                    className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                                    style={{ backgroundColor: displayedQual.colorHex }}
                                  >
                                    {displayedQual.shortCode || displayedQual.code}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )
                              ) : displayedFinal !== null ? (
                                <div className="inline-flex flex-col items-center">
                                  <span className="font-mono text-sm font-extrabold text-slate-900">
                                    {displayedFinal.toFixed(sheet.scale.decimalPlaces)}
                                  </span>
                                  {saved?.isRecovered && sheet.scale.showRecoveryBadgeOnReport && (
                                    <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-indigo-800">
                                      Nivelado
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            {/* Desempeño Nacional / Cualitativo */}
                            <td className="px-3 py-2 text-center">
                              {displayedQual && (evalMode === 'QUALITATIVE' || evalMode === 'MIXED') ? (
                                <span
                                  className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm"
                                  style={{ backgroundColor: displayedQual.colorHex }}
                                >
                                  {displayedQual.label}
                                </span>
                              ) : liveLevel ? (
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
                            {sheet.scale.enablePeriodRecovery && !isQualitativeMode && (
                              <td className="px-3 py-2 text-center">
                                {isFailingComputed ? (
                                  <button
                                    type="button"
                                    disabled={!sheet.permissions.canEditRecoveryNow}
                                    onClick={() => openRecoveryModal(row)}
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

                            {/* Fallas */}
                            {allowAttendance && (
                              <td className="px-2.5 py-2 text-center">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                                    row.absenceAlert
                                      ? 'bg-red-100 text-red-800'
                                      : 'bg-slate-100 text-slate-700'
                                  }`}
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

      {/* PESTAÑA 2: BANCO DE DESEMPEÑOS DE APRENDIZAJE */}
      {activeTab === 'BANK' && sheet && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Banco de Desempeños — {sheet.subject.name} · {sheet.group.gradeLevel.name} (
                {sheet.period.name})
              </h2>
              <p className="text-xs text-slate-500">
                Administra los desempeños que se evalúan en la planilla y se imprimen en el boletín
                PDF del periodo.
              </p>
            </div>
            {sheet.permissions.canEditNow && (
              <div className="flex flex-wrap gap-2">
                {yearPeriods.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const other = yearPeriods.find((p) => p.id !== effectivePeriodId);
                      setCloneSourcePeriodId(other?.id ?? '');
                      setCloneModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Clonar de otro periodo
                  </button>
                )}
                <button
                  type="button"
                  onClick={openNewPerfModal}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nuevo Desempeño
                </button>
              </div>
            )}
          </div>

          <DataTable
            title={`Banco de Desempeños — ${sheet.subject.name} (${sheet.period.name})`}
            exportFilename={`banco_desempenos_${sheet.subject.code}_${sheet.period.periodNumber}`}
            schoolName={schoolName}
            data={performances}
            getRowKey={(p) => p.id}
            searchPlaceholder="Buscar desempeño por código, título o descripción..."
            emptyMessage="Aún no hay desempeños registrados para esta asignatura y periodo."
            columns={[
              {
                key: 'code',
                header: 'Código',
                render: (p) => (
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-indigo-800">{p.code}</span>
                    {p.isPiarAdapted && (
                      <span className="rounded bg-fuchsia-100 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-900">
                        PIAR
                      </span>
                    )}
                  </div>
                ),
                exportValue: (p) => p.code,
                searchValue: (p) => `${p.code} ${p.title} ${p.description}`,
              },
              {
                key: 'title',
                header: 'Desempeño y Enunciado Pedagógico',
                render: (p) => (
                  <div>
                    <p className="font-semibold text-slate-900">{p.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-600">{p.description}</p>
                    {p.piarNotes && (
                      <p className="mt-1 text-[11px] text-fuchsia-800">
                        <strong>Nota PIAR:</strong> {p.piarNotes}
                      </p>
                    )}
                  </div>
                ),
                exportValue: (p) => `${p.title}: ${p.description}`,
              },
              {
                key: 'dimension',
                header: 'Dimensión / Alcance',
                render: (p) => (
                  <div className="space-y-1 text-[11px]">
                    <span className="block font-medium text-slate-700">
                      {p.dimension
                        ? PERFORMANCE_DIMENSION_LABELS[p.dimension as PerformanceDimensionCode] ??
                          p.dimension
                        : 'General'}
                    </span>
                    <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                      {p.scope === 'GRADE_BANK' ? 'Compartido Grado' : 'Solo este Grupo'}
                    </span>
                  </div>
                ),
                exportValue: (p) => p.dimension ?? 'GENERAL',
              },
              {
                key: 'weight',
                header: 'Peso (%)',
                render: (p) => (p.weightPct !== null ? `${p.weightPct}%` : 'Equitativo'),
                exportValue: (p) => p.weightPct ?? '',
              },
              {
                key: 'actions',
                header: 'Acciones',
                excludeFromExport: true,
                render: (p) =>
                  sheet.permissions.canEditNow ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditPerfModal(p)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                        title="Editar"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePerf(p)}
                        className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                        title="Eliminar"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">Solo lectura</span>
                  ),
              },
            ]}
          />
        </div>
      )}

      {/* PESTAÑA 3: ASISTENCIA INTEGRADA */}
      {activeTab === 'ATTENDANCE' && allowAttendance && (
        <AttendanceManager
          token={token}
          schoolName={schoolName}
          roleMode={roleMode}
          initialGroupId={effectiveGroupId}
          initialSubjectId={effectiveSubjectId}
        />
      )}

      {/* PESTAÑA 4: CONVIVENCIA */}
      {activeTab === 'BEHAVIOR' && showBehaviorTab && sheet && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Convivencia / Comportamiento — {formatAcademicGroupLabel(sheet.group)} (
                {sheet.period.name})
              </h2>
              <p className="text-xs text-slate-500">
                Valoración convivencial del periodo por estudiante.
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
                          placeholder="Observaciones de convivencia..."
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

      {/* PESTAÑA 5: CONSOLIDADO ANUAL */}
      {activeTab === 'CONSOLIDATED' && (
        <div className="space-y-4">
          {loadingConsolidated ? (
            <div className="flex items-center justify-center p-10">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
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

      {/* MODAL: CREAR / EDITAR DESEMPEÑO DE APRENDIZAJE */}
      {perfModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleSavePerf(e)}
            className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingPerf ? `Editar Desempeño: ${editingPerf.code}` : 'Nuevo Desempeño de Aprendizaje'}
              </h3>
              <button
                type="button"
                onClick={() => setPerfModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label="Código" hint="El número ordena lista y planilla.">
                <input
                  value={perfForm.code}
                  onChange={(e) => setPerfForm({ ...perfForm, code: e.target.value.toUpperCase() })}
                  placeholder="DES-01"
                  className={fieldInputClass(false)}
                />
              </FormField>
              <FormField label="Dimensión pedagógica" className="sm:col-span-2">
                <SearchableSelect
                  value={perfForm.dimension}
                  onChange={(e) =>
                    setPerfForm({ ...perfForm, dimension: e.target.value as PerformanceDimensionCode })
                  }
                  className={fieldInputClass(false)}
                >
                  {PERFORMANCE_DIMENSIONS.map((d) => (
                    <option key={d} value={d}>
                      {PERFORMANCE_DIMENSION_LABELS[d]}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            </div>

            <FormField label="Título corto (columna de planilla)" required>
              <input
                value={perfForm.title}
                onChange={(e) => setPerfForm({ ...perfForm, title: e.target.value })}
                placeholder="Ej. Resolución de problemas con fracciones"
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Enunciado pedagógico completo (aparece en el boletín PDF)" required>
              <textarea
                rows={3}
                value={perfForm.description}
                onChange={(e) => setPerfForm({ ...perfForm, description: e.target.value })}
                placeholder="Describe el saber, competencia o dimensión observable que alcanza el estudiante..."
                className={fieldInputClass(false)}
              />
            </FormField>

            <div className="grid gap-3 sm:grid-cols-2">
              {!editingPerf && (
                <FormField label="Alcance del desempeño">
                  <SearchableSelect
                    value={perfForm.scope}
                    onChange={(e) =>
                      setPerfForm({
                        ...perfForm,
                        scope: e.target.value as 'GRADE_BANK' | 'GROUP_ASSIGNMENT',
                      })
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="GRADE_BANK">
                      Banco del grado ({sheet?.group.gradeLevel.name}) — compartido
                    </option>
                    <option value="GROUP_ASSIGNMENT">Solo este grupo y carga docente</option>
                  </SearchableSelect>
                </FormField>
              )}

              {sheet?.levelConfig?.allowPerformanceWeights && (
                <FormField label="Peso porcentual (%)" hint="Opcional (ponderado al sumar 100%).">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="100"
                    value={perfForm.weightPct}
                    onChange={(e) => setPerfForm({ ...perfForm, weightPct: e.target.value })}
                    placeholder="Ej. 30"
                    className={fieldInputClass(false)}
                  />
                </FormField>
              )}
            </div>

            {allowPiar && (
              <div className="space-y-3 rounded-xl border border-fuchsia-200 bg-fuchsia-50/50 p-3.5">
                <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={perfForm.isPiarAdapted}
                    onChange={(e) => {
                      const nextPiar = e.target.checked;
                      setPerfForm((prev) => {
                        const shouldAutoSwap = !editingPerf && /^(DES|PIAR)-\d+$/i.test(prev.code.trim());
                        const nextCode = shouldAutoSwap
                          ? `${nextPiar ? 'PIAR' : 'DES'}-${String(getNextPerformanceCodeNumber(performances, nextPiar)).padStart(2, '0')}`
                          : prev.code;
                        return { ...prev, isPiarAdapted: nextPiar, code: nextCode };
                      });
                    }}
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>
                    <strong className="block text-fuchsia-950">
                      Desempeño adaptado para estudiantes PIAR (Decreto 1421)
                    </strong>
                    <span className="text-[11px] text-fuchsia-800">
                      Solo se habilita para calificar a estudiantes con indicador PIAR activo y se
                      imprime en sus boletines.
                    </span>
                  </span>
                </label>
                {perfForm.isPiarAdapted && (
                  <FormField label="Orientación metodológica PIAR (opcional)">
                    <textarea
                      rows={2}
                      value={perfForm.piarNotes}
                      onChange={(e) => setPerfForm({ ...perfForm, piarNotes: e.target.value })}
                      placeholder="Apoyos visuales, evaluación oral, simplificación de instrucciones..."
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPerfModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPerf}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Save className="h-3.5 w-3.5" />
                {savingPerf ? 'Guardando...' : 'Guardar Desempeño'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CLONAR DESEMPEÑOS DESDE OTRO PERIODO */}
      {cloneModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleClonePerfs(e)}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Clonar Desempeños</h3>
              <button
                type="button"
                onClick={() => setCloneModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <FormField label="Periodo origen" required>
              <SearchableSelect
                value={cloneSourcePeriodId}
                onChange={(e) => setCloneSourcePeriodId(e.target.value)}
                className={fieldInputClass(false)}
              >
                {yearPeriods
                  .filter((p) => p.id !== effectivePeriodId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code ? `[${p.code}] ` : ''}
                      {p.name}
                    </option>
                  ))}
              </SearchableSelect>
            </FormField>
            {allowPiar && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={cloneIncludePiar}
                  onChange={(e) => setCloneIncludePiar(e.target.checked)}
                  className="h-4 w-4"
                />
                Incluir desempeños adaptados PIAR
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCloneModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={cloningPerfs || !cloneSourcePeriodId}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Copy className="h-3.5 w-3.5" />
                {cloningPerfs ? 'Clonando...' : 'Clonar Desempeños'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: AJUSTE RAZONABLE PIAR (DECRETO 1421) */}
      {piarTarget && sheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleSavePiarAdjustment(e)}
            className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-fuchsia-950">
                  <Accessibility className="h-4 w-4 text-fuchsia-700" />
                  Ajuste Razonable PIAR (Decreto 1421)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {piarTarget.student.fullName} · {sheet.subject.name} ({sheet.period.name})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPiarTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-fuchsia-200 bg-fuchsia-50/70 p-3 text-[11px] text-fuchsia-950">
              Registra únicamente ajustes pedagógicos y evaluativos (no consignar diagnósticos
              clínicos ni datos médicos sensibles en este campo; Ley 1581).
            </div>

            <FormField label="Resumen del ajuste razonable aplicado" required>
              <textarea
                rows={3}
                value={piarForm.adjustmentSummary}
                onChange={(e) => setPiarForm({ ...piarForm, adjustmentSummary: e.target.value })}
                placeholder="Ej. Flexibilización de metas de comprensión lectora con apoyos visuales y tiempos ampliados."
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Metas / Objetivos adaptados (opcional)">
              <textarea
                rows={2}
                value={piarForm.adaptedObjectives}
                onChange={(e) => setPiarForm({ ...piarForm, adaptedObjectives: e.target.value })}
                placeholder="Objetivos priorizados para el estudiante en el periodo..."
                className={fieldInputClass(false)}
              />
            </FormField>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Acomodaciones evaluativas (opcional)">
                <input
                  value={piarForm.evaluationAccommodations}
                  onChange={(e) =>
                    setPiarForm({ ...piarForm, evaluationAccommodations: e.target.value })
                  }
                  placeholder="Ej. Evaluación oral, +50% tiempo"
                  className={fieldInputClass(false)}
                />
              </FormField>

              {!isQualitativeMode && (
                <FormField
                  label="Nota mínima aprobatoria diferencial"
                  hint={`Opcional (${sheet.scale.minScore}–${sheet.scale.maxScore}).`}
                >
                  <input
                    type="number"
                    step="0.01"
                    min={sheet.scale.minScore}
                    max={sheet.scale.maxScore}
                    value={piarForm.customPassingScore}
                    onChange={(e) =>
                      setPiarForm({ ...piarForm, customPassingScore: e.target.value })
                    }
                    placeholder={`Default: ${sheet.scale.passingScore}`}
                    className={fieldInputClass(false)}
                  />
                </FormField>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={piarForm.showPiarNoteOnReport}
                onChange={(e) =>
                  setPiarForm({ ...piarForm, showPiarNoteOnReport: e.target.checked })
                }
                className="h-4 w-4"
              />
              Incluir nota pedagógica de flexibilidad curricular PIAR en el boletín PDF
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              {piarTarget.piarAdjustment ? (
                <button
                  type="button"
                  disabled={savingPiar}
                  onClick={() => void handleDeletePiarAdjustment()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Retirar ajuste
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPiarTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPiar}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-fuchsia-700 px-4 py-2 text-xs font-semibold text-white hover:bg-fuchsia-800 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingPiar ? 'Guardando...' : 'Guardar Ajuste PIAR'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: NIVELACIÓN DE PERIODO */}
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
                Nota original:{' '}
                <strong className="font-mono">
                  {recoveryTarget.grade?.numericScore.toFixed(sheet.scale.decimalPlaces)}
                </strong>{' '}
                · Regla:{' '}
                <strong>
                  {PERIOD_RECOVERY_RULE_LABELS[sheet.scale.periodRecoveryRule]?.label ??
                    sheet.scale.periodRecoveryRule}
                </strong>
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
