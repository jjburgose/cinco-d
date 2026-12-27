'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  BookOpenCheck,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  HeartHandshake,
  Inbox,
  Layers,
  List,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ACTIVITY_CATEGORIES,
  ACTIVITY_CATEGORY_LABELS,
  ACTIVITY_DELIVERY_MODES,
  ACTIVITY_DELIVERY_MODE_LABELS,
  ANNUAL_EXAM_MODE_LABELS,
  COMPONENT_SCOPE_LABELS,
  DEFAULT_QUALITATIVE_SCALE_PREESCOLAR,
  PERFORMANCE_DIMENSIONS,
  PERFORMANCE_DIMENSION_LABELS,
  PERIOD_RECOVERY_RULE_LABELS,
  type ActivityCategoryCode,
  type ActivityDeliveryModeCode,
  type AnnualExamModeCode,
  type PerformanceDimensionCode,
} from '@cincod/shared-types';
import {
  compareLearningPerformances,
  formatAcademicGroupLabel,
  getNextPerformanceCodeNumber,
} from '@cincod/shared-validation';
import { OnlineAssessmentBuilder } from '@/components/assessments/online-assessment-builder';
import {
  PdfPreviewModal,
  type PdfPreviewTarget,
} from '@/components/documents/pdf-preview-modal';
import type { GeneratedDocumentResult } from '@/components/documents/types';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { deriveAcademicCascade } from '@/lib/academic-cascade';
import { apiDownloadBlob, apiFetch } from '@/lib/api';
import { AttendanceManager } from './attendance-manager';
import { PeriodCalendarAlertBanner } from './period-calendar-alert-banner';
import type {
  ConsolidatedResponse,
  EvaluationComponentItem,
  GradeActivityItem,
  GradebookRowItem,
  GradebookSheetResponse,
  GradingWorkspaceResponse,
  LearningPerformanceItem,
  PerformanceLevelItem,
  RoundingModeType,
} from './types';

export type Integral5dTabKey =
  | 'GRADES'
  | 'ACTIVITIES'
  | 'PERFORMANCES'
  | 'ATTENDANCE'
  | 'BEHAVIOR'
  | 'CONSOLIDATED';

interface Integral5dGradebookProps {
  token: string;
  schoolName?: string;
  roleMode: 'ADMIN' | 'TEACHER';
  workspace: GradingWorkspaceResponse;
  initialGroupId?: string;
  initialSubjectId?: string;
  initialTab?: Integral5dTabKey;
}

interface SubmissionRow {
  enrollmentId: string;
  student: {
    id: string;
    studentCode: string;
    documentNumber: string;
    fullName: string;
    hasPiar: boolean;
  };
  submission: {
    id: string;
    status: string;
    textResponse: string | null;
    attachmentFile: {
      id: string;
      originalFilename: string;
      detectedMime: string;
      sizeBytes: number;
    } | null;
    submittedAt: string | null;
    teacherFeedback: string | null;
    gradedAt: string | null;
  } | null;
  score: number | null;
  observations: string | null;
}

interface SubmissionsResponse {
  activity: {
    id: string;
    title: string;
    description: string | null;
    activityCategory: string;
    deliveryMode: string;
    dueDate: string | null;
  };
  rows: SubmissionRow[];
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
  let matched =
    levels.find((l) => score >= l.minScore - 1e-6 && score <= l.maxScore + 1e-6) ?? null;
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

const DEFAULT_COMPONENT_COLORS = ['#1d4ed8', '#0f766e', '#7c3aed', '#b45309', '#be123c', '#0369a1'];

export function Integral5dGradebook({
  token,
  schoolName,
  roleMode,
  workspace,
  initialGroupId,
  initialSubjectId,
  initialTab = 'GRADES',
}: Integral5dGradebookProps) {
  const toast = useToast();
  const sheetReqRef = useRef(0);

  // Selección inicial consistente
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

  const [activeTab, setActiveTab] = useState<Integral5dTabKey>(initialTab);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingScores, setSavingScores] = useState(false);
  const [sheet, setSheet] = useState<GradebookSheetResponse | null>(null);
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, Record<string, string>>>({});
  const [qualDrafts, setQualDrafts] = useState<Record<string, Record<string, string>>>({});
  const [closedModifyReason, setClosedModifyReason] = useState('');

  // PDF Planilla
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfPreviewTarget, setPdfPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  // Modal: Personalizar componentes docentes (TEACHING_LOAD override)
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [overrideDraft, setOverrideDraft] = useState<
    Array<{ code: string; name: string; weightPct: string; isPeriodExam: boolean; colorHex: string }>
  >([]);
  const [savingOverride, setSavingOverride] = useState(false);

  // Sub-pestañas de Actividades MEN (patrón CRUD en pestaña a ancho completo)
  const [activitiesSubTab, setActivitiesSubTab] = useState<
    'LIST' | 'FORM' | 'SUBMISSIONS' | 'ASSESSMENT'
  >('LIST');
  const [activityReturnTab, setActivityReturnTab] = useState<Integral5dTabKey>('ACTIVITIES');
  const [editingActivity, setEditingActivity] = useState<GradeActivityItem | null>(null);
  const [activityForm, setActivityForm] = useState({
    title: '',
    evaluationComponentId: '',
    activityCategory: 'TAREA' as ActivityCategoryCode,
    deliveryMode: 'PRESENCIAL_FISICA' as ActivityDeliveryModeCode,
    description: '',
    evaluationCriteria: '',
    piarAdaptationNote: '',
    externalResourceUrl: '',
    dueDate: '',
    allowLateSubmission: false,
    isVisibleToStudents: true,
    linkedPerformanceIds: [] as string[],
  });
  const [activityFile, setActivityFile] = useState<File | null>(null);
  const [savingActivity, setSavingActivity] = useState(false);

  // Sub-pestaña: Revisar Entregas Digitales
  const [submissionsView, setSubmissionsView] = useState<SubmissionsResponse | null>(null);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [submissionGradesDraft, setSubmissionGradesDraft] = useState<
    Record<string, { score: string; feedback: string }>
  >({});
  const [savingSubId, setSavingSubId] = useState<string | null>(null);

  // Sub-pestaña: Constructor de Evaluación en Línea (5C-2)
  const [assessmentView, setAssessmentView] = useState<{
    activityId: string;
    initialMode: 'WIZARD' | 'RESULTS';
  } | null>(null);

  // Modal: Nivelación de periodo
  const [recoveryTarget, setRecoveryTarget] = useState<GradebookRowItem | null>(null);
  const [recoveryForm, setRecoveryForm] = useState({
    recoveryScore: '',
    recoveryDate: new Date().toISOString().slice(0, 10),
    recoveryObservation: '',
  });
  const [savingRecovery, setSavingRecovery] = useState(false);

  // Modal: Ajuste PIAR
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

  // Banco de Desempeños (CRUD en pestañas LIST / FORM)
  const [performancesSubTab, setPerformancesSubTab] = useState<'LIST' | 'FORM'>('LIST');
  const [editingPerf, setEditingPerf] = useState<LearningPerformanceItem | null>(null);
  const [perfForm, setPerfForm] = useState({
    code: '',
    title: '',
    description: '',
    dimension: 'COGNITIVO' as PerformanceDimensionCode,
    isPiarAdapted: false,
    piarNotes: '',
    scope: 'GROUP_ASSIGNMENT' as 'GRADE_BANK' | 'GROUP_ASSIGNMENT',
  });
  const [savingPerf, setSavingPerf] = useState(false);
  const [cloneSourcePeriodId, setCloneSourcePeriodId] = useState('');

  // Convivencia
  const [behaviorDrafts, setBehaviorDrafts] = useState<
    Record<string, { numericScore: string; performanceLevelId: string; observation: string }>
  >({});
  const [savingBehavior, setSavingBehavior] = useState(false);

  // Consolidado + Evaluación Final de Año + Nivelación Anual
  const [consolidated, setConsolidated] = useState<ConsolidatedResponse | null>(null);
  const [loadingConsolidated, setLoadingConsolidated] = useState(false);
  const [finalExamDrafts, setFinalExamDrafts] = useState<Record<string, string>>({});
  const [yearRecoveryDrafts, setYearRecoveryDrafts] = useState<Record<string, string>>({});
  const [savingFinalExams, setSavingFinalExams] = useState(false);

  // Cascada de filtros
  const selectedYearObj = useMemo(
    () => workspace.years.find((y) => y.id === selectedYearId) ?? workspace.years[0] ?? null,
    [workspace.years, selectedYearId],
  );
  const isHistoricalYear = Boolean(
    selectedYearObj && (selectedYearObj.status === 'FINALIZADO' || selectedYearObj.isClosed),
  );
  const onlyActiveGroups = roleMode === 'TEACHER' || !isHistoricalYear;

  const yearCascade = useMemo(
    () =>
      deriveAcademicCascade(
        workspace.groups,
        { academicYearId: selectedYearId || undefined },
        { onlyActive: onlyActiveGroups },
      ),
    [workspace.groups, selectedYearId, onlyActiveGroups],
  );
  const campusCascade = useMemo(
    () =>
      deriveAcademicCascade(
        workspace.groups,
        { academicYearId: selectedYearId || undefined, campusId: selectedCampusId || undefined },
        { onlyActive: onlyActiveGroups },
      ),
    [workspace.groups, selectedYearId, selectedCampusId, onlyActiveGroups],
  );

  const periodsForYear = useMemo(
    () => workspace.periods.filter((p) => !selectedYearId || p.academicYearId === selectedYearId),
    [workspace.periods, selectedYearId],
  );

  const subjectsForGroup = useMemo(() => {
    const loads = workspace.assignments.filter((a) => a.academicGroupId === selectedGroupId);
    if (loads.length > 0) {
      const seen = new Set<string>();
      return loads
        .filter((l) => {
          if (seen.has(l.subjectId)) return false;
          seen.add(l.subjectId);
          return true;
        })
        .map((l) => l.subject);
    }
    return roleMode === 'ADMIN' ? workspace.subjects : [];
  }, [workspace.assignments, workspace.subjects, selectedGroupId, roleMode]);

  const loadSheet = useCallback(async () => {
    if (!selectedGroupId || !selectedSubjectId || !selectedPeriodId) {
      setSheet(null);
      return;
    }
    const reqId = ++sheetReqRef.current;
    setLoadingSheet(true);
    try {
      const params = new URLSearchParams({
        academicGroupId: selectedGroupId,
        subjectId: selectedSubjectId,
        academicPeriodId: selectedPeriodId,
        ensureDefaultPartial: 'false',
      });
      const res = await apiFetch<GradebookSheetResponse>(`/api/grading/sheet?${params}`, { token });
      if (reqId !== sheetReqRef.current) return;
      setSheet(res);

      // Hidratar borradores numéricos de actividades
      const nextScores: Record<string, Record<string, string>> = {};
      const nextQual: Record<string, Record<string, string>> = {};
      const nextBehavior: Record<
        string,
        { numericScore: string; performanceLevelId: string; observation: string }
      > = {};

      for (const row of res.rows) {
        nextScores[row.enrollmentId] = {};
        for (const act of res.activities) {
          const existing = row.activityScores[act.id];
          nextScores[row.enrollmentId][act.id] =
            existing !== undefined ? String(existing.score) : '';
        }

        nextQual[row.enrollmentId] = {};
        for (const perf of res.learningPerformances ?? []) {
          const ps = row.performanceScores?.[perf.id];
          nextQual[row.enrollmentId][perf.id] = ps?.qualitativeCode ?? '';
        }

        nextBehavior[row.enrollmentId] = {
          numericScore:
            row.behaviorGrade?.numericScore !== null && row.behaviorGrade?.numericScore !== undefined
              ? String(row.behaviorGrade.numericScore)
              : '',
          performanceLevelId: row.behaviorGrade?.performanceLevelId ?? '',
          observation: row.behaviorGrade?.observation ?? '',
        };
      }
      setScoreDrafts(nextScores);
      setQualDrafts(nextQual);
      setBehaviorDrafts(nextBehavior);
    } catch (err) {
      if (reqId === sheetReqRef.current) {
        toast.error('No se pudo cargar la planilla 5D', err instanceof Error ? err.message : '');
      }
    } finally {
      if (reqId === sheetReqRef.current) setLoadingSheet(false);
    }
  }, [selectedGroupId, selectedSubjectId, selectedPeriodId, token, toast]);

  useEffect(() => {
    void loadSheet();
  }, [loadSheet]);

  useEffect(() => {
    setActivitiesSubTab('LIST');
    setEditingActivity(null);
    setSubmissionsView(null);
    setAssessmentView(null);
    setPerformancesSubTab('LIST');
    setEditingPerf(null);
  }, [selectedGroupId, selectedSubjectId, selectedPeriodId]);

  const loadConsolidated = useCallback(async () => {
    if (!selectedGroupId) return;
    setLoadingConsolidated(true);
    try {
      const params = new URLSearchParams({ academicGroupId: selectedGroupId });
      if (selectedSubjectId) params.set('subjectId', selectedSubjectId);
      const res = await apiFetch<ConsolidatedResponse>(`/api/grading/consolidated?${params}`, {
        token,
      });
      setConsolidated(res);
      const feDrafts: Record<string, string> = {};
      const yrDrafts: Record<string, string> = {};
      for (const r of res.rows) {
        const sub = r.subjects.find((s) => s.subjectId === selectedSubjectId) ?? r.subjects[0];
        if (sub) {
          feDrafts[r.enrollmentId] =
            sub.finalExamScore !== null && sub.finalExamScore !== undefined
              ? String(sub.finalExamScore)
              : '';
          yrDrafts[r.enrollmentId] =
            sub.yearEndRecovery !== null && sub.yearEndRecovery !== undefined
              ? String(sub.yearEndRecovery)
              : '';
        }
      }
      setFinalExamDrafts(feDrafts);
      setYearRecoveryDrafts(yrDrafts);
    } catch (err) {
      toast.error('No se pudo cargar el consolidado anual', err instanceof Error ? err.message : '');
    } finally {
      setLoadingConsolidated(false);
    }
  }, [selectedGroupId, selectedSubjectId, token, toast]);

  useEffect(() => {
    if (activeTab === 'CONSOLIDATED') {
      void loadConsolidated();
    }
  }, [activeTab, loadConsolidated]);

  const effectiveComponents: EvaluationComponentItem[] = useMemo(() => {
    if (sheet?.componentCascade?.components && sheet.componentCascade.components.length > 0) {
      return sheet.componentCascade.components;
    }
    return sheet?.scale.evaluationComponents ?? [];
  }, [sheet]);

  const isQualitativeLevel = sheet?.levelConfig?.effectiveEvaluationMode === 'QUALITATIVE';
  const qualitativeScale = useMemo(
    () =>
      sheet?.levelConfig?.qualitativeScale && sheet.levelConfig.qualitativeScale.length > 0
        ? sheet.levelConfig.qualitativeScale
        : DEFAULT_QUALITATIVE_SCALE_PREESCOLAR,
    [sheet],
  );

  // Agrupar actividades por componente efectivo para cabeceras de planilla 5D
  const groupedActivities = useMemo(() => {
    const acts = sheet?.activities ?? [];
    const groups: Array<{
      component: EvaluationComponentItem | null;
      activities: GradeActivityItem[];
    }> = [];

    for (const comp of effectiveComponents) {
      groups.push({
        component: comp,
        activities: acts.filter((a) => a.evaluationComponentId === comp.id),
      });
    }
    const orphan = acts.filter(
      (a) => !a.evaluationComponentId || !effectiveComponents.some((c) => c.id === a.evaluationComponentId),
    );
    if (orphan.length > 0) {
      groups.push({ component: null, activities: orphan });
    }
    return groups;
  }, [sheet?.activities, effectiveComponents]);

  // Cálculo en vivo de definitiva 5D por estudiante en la planilla
  const computeLiveRowSummary = useCallback(
    (row: GradebookRowItem) => {
      if (!sheet) return { componentAvgs: {} as Record<string, number | null>, finalScore: null as number | null };
      const rowDraft = scoreDrafts[row.enrollmentId] ?? {};
      const componentAvgs: Record<string, number | null> = {};
      let weightedSum = 0;
      let totalUsedWeight = 0;

      for (const grp of groupedActivities) {
        if (!grp.component) continue;
        const vals: number[] = [];
        for (const act of grp.activities) {
          const raw = rowDraft[act.id];
          if (raw !== undefined && raw.trim() !== '') {
            const num = Number(raw);
            if (!Number.isNaN(num)) vals.push(num);
          }
        }
        if (vals.length > 0) {
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          componentAvgs[grp.component.id] = roundClient(
            avg,
            sheet.scale.decimalPlaces,
            sheet.scale.roundingMode,
          );
          weightedSum += avg * (grp.component.weightPct / 100);
          totalUsedWeight += grp.component.weightPct / 100;
        } else {
          componentAvgs[grp.component.id] = null;
        }
      }

      if (totalUsedWeight <= 0) {
        return { componentAvgs, finalScore: null };
      }
      const normalized = weightedSum / totalUsedWeight;
      const clamped = Math.min(sheet.scale.maxScore, Math.max(sheet.scale.minScore, normalized));
      return {
        componentAvgs,
        finalScore: roundClient(clamped, sheet.scale.decimalPlaces, sheet.scale.roundingMode),
      };
    },
    [sheet, scoreDrafts, groupedActivities],
  );

  // Guardar planilla 5D (numérica o cualitativa Preescolar)
  async function handleSaveGradebook() {
    if (!sheet || !sheet.teacherAssignment) return;
    if (sheet.permissions.requiresClosedOverride && closedModifyReason.trim().length < 10) {
      toast.warning(
        'Justificación obligatoria (ABAC-03)',
        'El periodo está cerrado. Escribe una justificación de al menos 10 caracteres para guardar.',
      );
      return;
    }

    setSavingScores(true);
    try {
      if (isQualitativeLevel) {
        const grades: Array<{
          enrollmentId: string;
          learningPerformanceId: string;
          qualitativeCode: string | null;
        }> = [];
        for (const row of sheet.rows) {
          for (const perf of sheet.learningPerformances ?? []) {
            const code = qualDrafts[row.enrollmentId]?.[perf.id] ?? '';
            grades.push({
              enrollmentId: row.enrollmentId,
              learningPerformanceId: perf.id,
              qualitativeCode: code || null,
            });
          }
        }
        if (grades.length === 0) {
          toast.warning('Crea al menos un desempeño primero', 'Usa la pestaña Banco de Desempeños.');
          return;
        }
        await apiFetch('/api/grading/performance-grades/bulk', {
          method: 'PUT',
          token,
          body: {
            teacherAssignmentId: sheet.teacherAssignment.id,
            academicPeriodId: sheet.period.id,
            closedModifyReason: closedModifyReason.trim() || undefined,
            grades,
          },
        });
        toast.success('Valoración cualitativa guardada', 'Las notas de Preescolar fueron actualizadas.');
      } else {
        const scores: Array<{ enrollmentId: string; activityId: string; score: number | null }> = [];
        for (const row of sheet.rows) {
          for (const act of sheet.activities) {
            const raw = scoreDrafts[row.enrollmentId]?.[act.id] ?? '';
            const trimmed = raw.trim();
            if (trimmed === '') {
              if (row.activityScores[act.id] !== undefined) {
                scores.push({ enrollmentId: row.enrollmentId, activityId: act.id, score: null });
              }
            } else {
              const num = Number(trimmed);
              if (Number.isNaN(num) || num < sheet.scale.minScore || num > sheet.scale.maxScore) {
                toast.warning(
                  'Nota fuera de rango',
                  `Revisa la nota de ${row.student.fullName} en "${act.title}" (debe estar entre ${sheet.scale.minScore} y ${sheet.scale.maxScore}).`,
                );
                return;
              }
              scores.push({ enrollmentId: row.enrollmentId, activityId: act.id, score: num });
            }
          }
        }
        if (scores.length === 0) {
          toast.info('Sin cambios por guardar', 'Crea actividades o digita al menos una nota.');
          return;
        }
        await apiFetch('/api/grading/integral/scores/bulk', {
          method: 'PUT',
          token,
          body: {
            teacherAssignmentId: sheet.teacherAssignment.id,
            academicPeriodId: sheet.period.id,
            closedModifyReason: closedModifyReason.trim() || undefined,
            scores,
          },
        });
        toast.success(
          'Planilla 5D guardada',
          'Componentes, desempeños vinculados y definitivas recalculados automáticamente.',
        );
      }
      await loadSheet();
    } catch (err) {
      toast.error('Error al guardar planilla', err instanceof Error ? err.message : '');
    } finally {
      setSavingScores(false);
    }
  }

  // Personalización docente de componentes
  function openOverrideModal() {
    setOverrideDraft(
      effectiveComponents.map((c, idx) => ({
        code: c.code,
        name: c.name,
        weightPct: String(c.weightPct),
        isPeriodExam: Boolean(c.isPeriodExam),
        colorHex: c.colorHex || DEFAULT_COMPONENT_COLORS[idx % DEFAULT_COMPONENT_COLORS.length],
      })),
    );
    setOverrideModalOpen(true);
  }

  async function handleSaveOverride() {
    if (!sheet?.teacherAssignment) return;
    const sum = overrideDraft.reduce((acc, c) => acc + (Number(c.weightPct) || 0), 0);
    if (Math.abs(sum - 100) > 0.01) {
      toast.warning(
        'Los porcentajes deben sumar 100%',
        `Suma actual: ${sum.toFixed(2)}%.`,
      );
      return;
    }
    setSavingOverride(true);
    try {
      await apiFetch('/api/grading/teaching-load-components', {
        method: 'PUT',
        token,
        body: {
          teacherAssignmentId: sheet.teacherAssignment.id,
          name: `Componentes ${sheet.subject.name} · ${sheet.group.code}`,
          components: overrideDraft.map((c, idx) => ({
            code: c.code.trim().toUpperCase(),
            name: c.name.trim(),
            weightPct: Number(c.weightPct),
            isPeriodExam: c.isPeriodExam,
            colorHex: c.colorHex,
            sortOrder: idx + 1,
          })),
        },
      });
      toast.success('Componentes personalizados', 'Tu esquema de esta carga docente ya está activo.');
      setOverrideModalOpen(false);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo guardar la personalización', err instanceof Error ? err.message : '');
    } finally {
      setSavingOverride(false);
    }
  }

  async function handleResetOverride() {
    if (!sheet?.teacherAssignment) return;
    setSavingOverride(true);
    try {
      await apiFetch(`/api/grading/teaching-load-components/${sheet.teacherAssignment.id}`, {
        method: 'DELETE',
        token,
      });
      toast.info('Herencia restaurada', 'Se volvió al esquema institucional heredado.');
      setOverrideModalOpen(false);
      await loadSheet();
    } catch (err) {
      toast.error('Error al restaurar herencia', err instanceof Error ? err.message : '');
    } finally {
      setSavingOverride(false);
    }
  }

  // Actividades MEN (en pestaña a ancho completo)
  function resetActivityForm(presetComponentId?: string) {
    setEditingActivity(null);
    setActivityFile(null);
    setActivityForm({
      title: '',
      evaluationComponentId: presetComponentId ?? effectiveComponents[0]?.id ?? '',
      activityCategory: 'TAREA',
      deliveryMode: 'PRESENCIAL_FISICA',
      description: '',
      evaluationCriteria: '',
      piarAdaptationNote: '',
      externalResourceUrl: '',
      dueDate: '',
      allowLateSubmission: false,
      isVisibleToStudents: true,
      linkedPerformanceIds: [],
    });
  }

  function openNewActivityTab(presetComponentId?: string, returnTo?: Integral5dTabKey) {
    resetActivityForm(presetComponentId);
    setActivityReturnTab(returnTo ?? activeTab);
    setActiveTab('ACTIVITIES');
    setActivitiesSubTab('FORM');
  }

  function openEditActivityTab(act: GradeActivityItem) {
    setEditingActivity(act);
    setActivityFile(null);
    setActivityForm({
      title: act.title,
      evaluationComponentId: act.evaluationComponentId ?? effectiveComponents[0]?.id ?? '',
      activityCategory: (act.activityCategory ?? 'TAREA') as ActivityCategoryCode,
      deliveryMode: (act.deliveryMode ?? 'PRESENCIAL_FISICA') as ActivityDeliveryModeCode,
      description: act.description ?? '',
      evaluationCriteria: act.evaluationCriteria ?? '',
      piarAdaptationNote: act.piarAdaptationNote ?? '',
      externalResourceUrl: act.externalResourceUrl ?? '',
      dueDate: act.dueDate ? act.dueDate.slice(0, 10) : '',
      allowLateSubmission: Boolean(act.allowLateSubmission),
      isVisibleToStudents: act.isVisibleToStudents !== false,
      linkedPerformanceIds: act.linkedPerformanceIds ?? [],
    });
    setActivityReturnTab('ACTIVITIES');
    setActiveTab('ACTIVITIES');
    setActivitiesSubTab('FORM');
  }

  function handleCancelActivityForm() {
    setEditingActivity(null);
    setActivityFile(null);
    setActivitiesSubTab('LIST');
    if (activityReturnTab === 'GRADES') {
      setActiveTab('GRADES');
    }
  }

  async function handleSaveActivity(keepCreating = false) {
    if (!sheet?.teacherAssignment) return;
    if (activityForm.title.trim().length < 2) {
      toast.warning('Falta el título', 'Escribe un nombre claro para la actividad.');
      return;
    }
    setSavingActivity(true);
    try {
      const compObj = effectiveComponents.find((c) => c.id === activityForm.evaluationComponentId);
      const body = {
        teacherAssignmentId: sheet.teacherAssignment.id,
        academicPeriodId: sheet.period.id,
        evaluationComponentId: activityForm.evaluationComponentId || null,
        activityKind: 'COMPONENT_ACTIVITY' as const,
        activityCategory: activityForm.activityCategory,
        deliveryMode: activityForm.deliveryMode,
        title: activityForm.title.trim(),
        description: activityForm.description.trim() || null,
        evaluationCriteria: activityForm.evaluationCriteria.trim() || null,
        piarAdaptationNote: activityForm.piarAdaptationNote.trim() || null,
        externalResourceUrl: activityForm.externalResourceUrl.trim() || null,
        dueDate: activityForm.dueDate || null,
        allowLateSubmission: activityForm.allowLateSubmission,
        isVisibleToStudents: activityForm.isVisibleToStudents,
        isPeriodExam: Boolean(
          compObj?.isPeriodExam || activityForm.activityCategory === 'EVALUACION_PERIODO',
        ),
        linkedPerformanceIds: activityForm.linkedPerformanceIds,
        closedModifyReason: closedModifyReason.trim() || undefined,
      };

      const wasEditing = Boolean(editingActivity);
      const selectedDeliveryMode = activityForm.deliveryMode;
      const currentComponentId = activityForm.evaluationComponentId;
      const returnTab = activityReturnTab;

      let savedId: string;
      if (editingActivity) {
        const res = await apiFetch<{ id: string }>(`/api/grading/activities/${editingActivity.id}`, {
          method: 'PATCH',
          token,
          body,
        });
        savedId = res.id ?? editingActivity.id;
      } else {
        const res = await apiFetch<{ id: string }>('/api/grading/activities', {
          method: 'POST',
          token,
          body,
        });
        savedId = res.id;
      }

      if (activityFile && savedId) {
        const fd = new FormData();
        fd.append('file', activityFile);
        await apiFetch(`/api/grading/activities/${savedId}/attachment`, {
          method: 'POST',
          token,
          body: fd,
          isFormData: true,
        });
      }

      toast.success(
        wasEditing ? 'Actividad actualizada' : 'Actividad creada',
        selectedDeliveryMode === 'EVALUACION_EN_LINEA'
          ? 'Ahora puedes configurar las preguntas en la pestaña "Evaluación en Línea".'
          : keepCreating
            ? 'Guardada en la Planilla 5D. El formulario está listo para crear otra actividad.'
            : 'La columna ya aparece en tu Planilla 5D.',
      );

      await loadSheet();

      if (!wasEditing && selectedDeliveryMode === 'EVALUACION_EN_LINEA' && savedId) {
        setEditingActivity(null);
        setActivityFile(null);
        setAssessmentView({ activityId: savedId, initialMode: 'WIZARD' });
        setActiveTab('ACTIVITIES');
        setActivitiesSubTab('ASSESSMENT');
      } else if (keepCreating && !wasEditing) {
        resetActivityForm(currentComponentId);
        setActivitiesSubTab('FORM');
      } else {
        setEditingActivity(null);
        setActivityFile(null);
        setActivitiesSubTab('LIST');
        if (returnTab === 'GRADES') {
          setActiveTab('GRADES');
        }
      }
    } catch (err) {
      toast.error('No se pudo guardar la actividad', err instanceof Error ? err.message : '');
    } finally {
      setSavingActivity(false);
    }
  }

  async function handleDeleteActivity(act: GradeActivityItem) {
    if (!window.confirm(`¿Eliminar la actividad "${act.title}" y sus notas asociadas?`)) return;
    try {
      const qs = closedModifyReason.trim()
        ? `?closedModifyReason=${encodeURIComponent(closedModifyReason.trim())}`
        : '';
      await apiFetch(`/api/grading/activities/${act.id}${qs}`, { method: 'DELETE', token });
      toast.info('Actividad eliminada', 'Se recalcularon las definitivas del periodo.');
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo eliminar la actividad', err instanceof Error ? err.message : '');
    }
  }

  // Entregas digitales (en sub-pestaña a ancho completo)
  async function openSubmissions(activityId: string) {
    setLoadingSubmissions(true);
    setActiveTab('ACTIVITIES');
    setActivitiesSubTab('SUBMISSIONS');
    try {
      const res = await apiFetch<SubmissionsResponse>(
        `/api/grading/activities/${activityId}/submissions`,
        { token },
      );
      setSubmissionsView(res);
      const drafts: Record<string, { score: string; feedback: string }> = {};
      for (const r of res.rows) {
        if (r.submission) {
          drafts[r.submission.id] = {
            score: r.score !== null ? String(r.score) : '',
            feedback: r.submission.teacherFeedback ?? '',
          };
        }
      }
      setSubmissionGradesDraft(drafts);
    } catch (err) {
      toast.error('No se pudieron cargar las entregas', err instanceof Error ? err.message : '');
      setActivitiesSubTab('LIST');
    } finally {
      setLoadingSubmissions(false);
    }
  }

  async function handleGradeSubmission(submissionId: string) {
    const draft = submissionGradesDraft[submissionId];
    if (!draft) return;
    setSavingSubId(submissionId);
    try {
      await apiFetch(`/api/grading/submissions/${submissionId}/grade`, {
        method: 'PATCH',
        token,
        body: {
          score: draft.score.trim() !== '' ? Number(draft.score) : null,
          status: 'GRADED',
          teacherFeedback: draft.feedback.trim() || null,
          closedModifyReason: closedModifyReason.trim() || undefined,
        },
      });
      toast.success('Entrega calificada', 'La nota se sincronizó con la Planilla 5D.');
      if (submissionsView) await openSubmissions(submissionsView.activity.id);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo calificar la entrega', err instanceof Error ? err.message : '');
    } finally {
      setSavingSubId(null);
    }
  }

  async function handleDownloadFile(fileId: string, filename: string) {
    try {
      const res = await apiDownloadBlob(`/api/grading/files/${fileId}`, { token });
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error('Error al descargar archivo', err instanceof Error ? err.message : '');
    }
  }

  // Nivelación de periodo
  async function handleSaveRecovery() {
    if (!sheet || !recoveryTarget) return;
    setSavingRecovery(true);
    try {
      await apiFetch('/api/grading/period-recovery', {
        method: 'PUT',
        token,
        body: {
          teacherAssignmentId: sheet.teacherAssignment?.id,
          academicGroupId: sheet.group.id,
          subjectId: sheet.subject.id,
          academicPeriodId: sheet.period.id,
          enrollmentId: recoveryTarget.enrollmentId,
          recoveryScore: recoveryForm.recoveryScore.trim()
            ? Number(recoveryForm.recoveryScore)
            : null,
          recoveryDate: recoveryForm.recoveryDate || null,
          recoveryObservation: recoveryForm.recoveryObservation.trim() || null,
          closedModifyReason: closedModifyReason.trim() || undefined,
        },
      });
      toast.success('Nivelación registrada', 'Se aplicó la regla SIEE de nivelación del colegio.');
      setRecoveryTarget(null);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo guardar la nivelación', err instanceof Error ? err.message : '');
    } finally {
      setSavingRecovery(false);
    }
  }

  // Ajuste PIAR
  async function handleSavePiar() {
    if (!sheet || !piarTarget) return;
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
      toast.success('Ajuste PIAR guardado', 'Se aplicaron los criterios Decreto 1421 al estudiante.');
      setPiarTarget(null);
      await loadSheet();
    } catch (err) {
      toast.error('No se pudo guardar ajuste PIAR', err instanceof Error ? err.message : '');
    } finally {
      setSavingPiar(false);
    }
  }

  // Banco de Desempeños (en pestañas LIST / FORM)
  function resetPerfForm(extraOffset = 0) {
    const nextNum = getNextPerformanceCodeNumber(sheet?.learningPerformances ?? []) + extraOffset;
    setEditingPerf(null);
    setPerfForm({
      code: `D${String(nextNum).padStart(2, '0')}`,
      title: '',
      description: '',
      dimension: 'COGNITIVO',
      isPiarAdapted: false,
      piarNotes: '',
      scope: 'GROUP_ASSIGNMENT',
    });
  }

  function openNewPerfTab() {
    resetPerfForm(0);
    setPerformancesSubTab('FORM');
  }

  function openEditPerfTab(perf: LearningPerformanceItem) {
    setEditingPerf(perf);
    setPerfForm({
      code: perf.code,
      title: perf.title,
      description: perf.description,
      dimension: (perf.dimension ?? 'COGNITIVO') as PerformanceDimensionCode,
      isPiarAdapted: perf.isPiarAdapted,
      piarNotes: perf.piarNotes ?? '',
      scope: perf.scope,
    });
    setPerformancesSubTab('FORM');
  }

  async function handleSavePerf(keepCreating = false) {
    if (!sheet) return;
    if (!perfForm.code.trim() || !perfForm.title.trim() || !perfForm.description.trim()) {
      toast.warning(
        'Completa los campos obligatorios',
        'Código, título breve y descripción son requeridos.',
      );
      return;
    }
    setSavingPerf(true);
    try {
      const payload = {
        academicPeriodId: sheet.period.id,
        subjectId: sheet.subject.id,
        gradeLevelId: sheet.group.gradeLevel.id,
        teacherAssignmentId:
          perfForm.scope === 'GROUP_ASSIGNMENT' ? sheet.teacherAssignment?.id ?? null : null,
        scope: perfForm.scope,
        code: perfForm.code.trim().toUpperCase(),
        title: perfForm.title.trim(),
        description: perfForm.description.trim(),
        dimension: perfForm.dimension,
        isPiarAdapted: perfForm.isPiarAdapted,
        piarNotes: perfForm.piarNotes.trim() || null,
      };
      const wasEditing = Boolean(editingPerf);
      if (editingPerf) {
        await apiFetch(`/api/grading/performances/${editingPerf.id}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
      } else {
        await apiFetch('/api/grading/performances', {
          method: 'POST',
          token,
          body: payload,
        });
      }
      toast.success(wasEditing ? 'Desempeño actualizado' : 'Desempeño creado');
      await loadSheet();
      if (keepCreating && !wasEditing) {
        resetPerfForm(1);
        setPerformancesSubTab('FORM');
      } else {
        setEditingPerf(null);
        setPerformancesSubTab('LIST');
      }
    } catch (err) {
      toast.error('No se pudo guardar el desempeño', err instanceof Error ? err.message : '');
    } finally {
      setSavingPerf(false);
    }
  }

  async function handleClonePerfs() {
    if (!sheet || !cloneSourcePeriodId) return;
    try {
      await apiFetch('/api/grading/performances/clone', {
        method: 'POST',
        token,
        body: {
          sourceAcademicPeriodId: cloneSourcePeriodId,
          targetAcademicPeriodId: sheet.period.id,
          subjectId: sheet.subject.id,
          gradeLevelId: sheet.group.gradeLevel.id,
          teacherAssignmentId: sheet.teacherAssignment?.id ?? null,
        },
      });
      toast.success('Desempeños clonados', 'Se copiaron los desempeños al periodo actual.');
      await loadSheet();
    } catch (err) {
      toast.error('No se pudieron clonar desempeños', err instanceof Error ? err.message : '');
    }
  }

  // Convivencia
  async function handleSaveBehavior() {
    if (!sheet) return;
    setSavingBehavior(true);
    try {
      const entries = sheet.rows.map((r) => {
        const d = behaviorDrafts[r.enrollmentId];
        return {
          enrollmentId: r.enrollmentId,
          numericScore: d?.numericScore?.trim() ? Number(d.numericScore) : null,
          performanceLevelId: d?.performanceLevelId || null,
          observation: d?.observation?.trim() || null,
        };
      });
      await apiFetch('/api/grading/behavior/bulk', {
        method: 'PUT',
        token,
        body: {
          academicGroupId: sheet.group.id,
          academicPeriodId: sheet.period.id,
          closedModifyReason: closedModifyReason.trim() || undefined,
          entries,
        },
      });
      toast.success('Convivencia guardada', 'Las valoraciones del grupo fueron actualizadas.');
      await loadSheet();
    } catch (err) {
      toast.error('Error al guardar convivencia', err instanceof Error ? err.message : '');
    } finally {
      setSavingBehavior(false);
    }
  }

  // Guardar Evaluaciones Finales de Año en Consolidado
  async function handleSaveFinalExams() {
    if (!consolidated || !selectedSubjectId) return;
    setSavingFinalExams(true);
    try {
      const entries = consolidated.rows.map((r) => ({
        enrollmentId: r.enrollmentId,
        finalExamScore: finalExamDrafts[r.enrollmentId]?.trim()
          ? Number(finalExamDrafts[r.enrollmentId])
          : null,
      }));
      await apiFetch('/api/grading/final-grades/exam/bulk', {
        method: 'PUT',
        token,
        body: {
          academicGroupId: consolidated.group.id,
          subjectId: selectedSubjectId,
          academicYearId: consolidated.group.academicYearId,
          entries,
        },
      });
      toast.success('Evaluación Final guardada', 'Se recalcularon las definitivas anuales.');
      await loadConsolidated();
    } catch (err) {
      toast.error('Error al guardar Evaluación Final', err instanceof Error ? err.message : '');
    } finally {
      setSavingFinalExams(false);
    }
  }

  async function handleSaveSingleYearRecovery(enrollmentId: string) {
    if (!consolidated || !selectedSubjectId) return;
    const raw = yearRecoveryDrafts[enrollmentId] ?? '';
    try {
      await apiFetch('/api/grading/final-grades/recovery', {
        method: 'PUT',
        token,
        body: {
          enrollmentId,
          subjectId: selectedSubjectId,
          academicYearId: consolidated.group.academicYearId,
          yearEndRecovery: raw.trim() ? Number(raw) : null,
        },
      });
      toast.success('Nivelación anual guardada');
      await loadConsolidated();
    } catch (err) {
      toast.error('Error al guardar nivelación anual', err instanceof Error ? err.message : '');
    }
  }

  // Planilla PDF
  async function handlePrintPlanillaPdf() {
    if (!sheet) return;
    setGeneratingPdf(true);
    try {
      const res = await apiFetch<GeneratedDocumentResult>('/api/documents/generate', {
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
        id: res.id,
        title: `Planilla 5D — ${sheet.subject.name} (${sheet.group.code})`,
        filename: res.filename || `Planilla_${sheet.group.code}_${sheet.subject.code}.pdf`,
        verificationCode: res.verificationCode,
        sha256Checksum: res.sha256Checksum,
        downloadUrl: res.downloadUrl,
        previewUrl: res.previewUrl,
        sizeBytes: res.sizeBytes,
      });
    } catch (err) {
      toast.error('No se pudo generar la Planilla PDF', err instanceof Error ? err.message : '');
    } finally {
      setGeneratingPdf(false);
    }
  }

  const tabs = useMemo(() => {
    const list: Array<{ id: Integral5dTabKey; label: string; icon: typeof FileSpreadsheet }> = [
      { id: 'GRADES', label: 'Planilla 5D', icon: FileSpreadsheet },
      { id: 'ACTIVITIES', label: 'Actividades MEN y Entregas', icon: ClipboardCheck },
      { id: 'PERFORMANCES', label: 'Banco de Desempeños', icon: BookOpenCheck },
    ];
    if (workspace.capabilities?.allowAttendance !== false) {
      list.push({ id: 'ATTENDANCE', label: 'Asistencia', icon: CalendarCheck });
    }
    if (workspace.capabilities?.allowBehaviorModule !== false) {
      list.push({ id: 'BEHAVIOR', label: 'Convivencia', icon: HeartHandshake });
    }
    list.push({ id: 'CONSOLIDATED', label: 'Consolidado y Eval. Final', icon: Award });
    return list;
  }, [workspace.capabilities]);

  const sortedPerformances = useMemo(
    () => [...(sheet?.learningPerformances ?? [])].sort(compareLearningPerformances),
    [sheet?.learningPerformances],
  );

  const allowOnline = workspace.capabilities?.allowOnlineAssessments !== false;

  return (
    <div className="space-y-4">
      {/* Encabezado y selectores en cascada */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-indigo-800">
                Modelo Integral 5D
              </span>
              {sheet?.componentCascade && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                  Componentes:{' '}
                  {COMPONENT_SCOPE_LABELS[sheet.componentCascade.inheritedFromScope]?.shortLabel ??
                    sheet.componentCascade.inheritedFromScope}
                </span>
              )}
              {isQualitativeLevel && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                  Preescolar Cualitativo (Decreto 2247)
                </span>
              )}
            </div>
            <h1 className="mt-1 text-lg font-extrabold text-slate-900">
              Planilla Integral 5D, Actividades Normativas y Evaluaciones
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sheet?.componentCascade?.canTeacherCustomize && !isQualitativeLevel && (
              <button
                type="button"
                onClick={openOverrideModal}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Personalizar mis componentes
              </button>
            )}
            {sheet && (
              <button
                type="button"
                disabled={generatingPdf}
                onClick={() => void handlePrintPlanillaPdf()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                {generatingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Printer className="h-3.5 w-3.5" />
                )}
                Planilla PDF
              </button>
            )}
          </div>
        </div>

        {/* Filtros en cascada */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <FormField label="Año lectivo">
            <SearchableSelect
              value={selectedYearId}
              onChange={(e) => {
                const nextYear = e.target.value;
                setSelectedYearId(nextYear);
                const nextPeriods = workspace.periods.filter((p) => p.academicYearId === nextYear);
                setSelectedPeriodId(
                  (nextPeriods.find((p) => p.status === 'OPEN') ?? nextPeriods[0])?.id ?? '',
                );
              }}
              className={fieldInputClass()}
            >
              {workspace.years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name} ({y.yearCode})
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Sede">
            <SearchableSelect
              value={selectedCampusId}
              onChange={(e) => {
                const nextCampus = e.target.value;
                setSelectedCampusId(nextCampus);
                const c = deriveAcademicCascade(
                  workspace.groups,
                  { academicYearId: selectedYearId, campusId: nextCampus },
                  { onlyActive: onlyActiveGroups },
                );
                setSelectedGroupId(c.groups[0]?.id ?? '');
              }}
              className={fieldInputClass()}
            >
              {yearCascade.campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Grupo">
            <SearchableSelect
              value={selectedGroupId}
              onChange={(e) => {
                const nextG = e.target.value;
                setSelectedGroupId(nextG);
                const loads = workspace.assignments.filter((a) => a.academicGroupId === nextG);
                if (loads.length > 0 && !loads.some((l) => l.subjectId === selectedSubjectId)) {
                  setSelectedSubjectId(loads[0].subjectId);
                }
              }}
              searchPlaceholder="Buscar grupo..."
              className={fieldInputClass()}
            >
              {campusCascade.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {formatAcademicGroupLabel(g)}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Asignatura">
            <SearchableSelect
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              searchPlaceholder="Buscar asignatura..."
              className={fieldInputClass()}
            >
              {subjectsForGroup.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Periodo">
            <SearchableSelect
              value={selectedPeriodId}
              onChange={(e) => setSelectedPeriodId(e.target.value)}
              className={fieldInputClass()}
            >
              {periodsForYear.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.weightPct}%)
                </option>
              ))}
            </SearchableSelect>
          </FormField>
        </div>

        {/* Chips de componentes efectivos */}
        {sheet && !isQualitativeLevel && effectiveComponents.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-[11px] font-bold text-slate-500">
              Esquema activo ({sheet.componentCascade?.inheritedFromLabel ?? 'Global'}):
            </span>
            {effectiveComponents.map((comp) => (
              <span
                key={comp.id}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold text-white shadow-xs"
                style={{ backgroundColor: comp.colorHex || '#1d4ed8' }}
              >
                {comp.name} · {comp.weightPct}%
                {comp.isPeriodExam && (
                  <span className="rounded bg-white/25 px-1 py-0.2 text-[9px] uppercase">
                    Eval. Periodo
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Alerta de calendario de periodo */}
      {sheet?.period && (
        <PeriodCalendarAlertBanner
          period={sheet.period}
          warningDaysThreshold={workspace.periodClosingAlertDays ?? 5}
        />
      )}

      {/* Pestañas principales */}
      <FormTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as Integral5dTabKey)}
      />

      {/* Contenido por pestaña */}
      {activeTab === 'ATTENDANCE' ? (
        <AttendanceManager
          token={token}
          roleMode={roleMode}
          initialGroupId={selectedGroupId}
          initialSubjectId={selectedSubjectId}
        />
      ) : activeTab === 'CONSOLIDATED' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Consolidado Anual y Evaluación Final de Año
              </h2>
              <p className="text-xs text-slate-500">
                Modo Evaluación Final SIEE:{' '}
                <strong>
                  {ANNUAL_EXAM_MODE_LABELS[
                    (sheet?.scale.annualExamMode ?? 'DISABLED') as AnnualExamModeCode
                  ]?.label}
                </strong>
                {sheet?.scale.annualExamMode === 'WEIGHTED_ANNUAL'
                  ? ` (${sheet.scale.annualExamWeightPct ?? 0}% de la definitiva anual)`
                  : ''}
              </p>
            </div>
            {sheet?.scale.annualExamMode && sheet.scale.annualExamMode !== 'DISABLED' && (
              <button
                type="button"
                disabled={savingFinalExams}
                onClick={() => void handleSaveFinalExams()}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                {savingFinalExams ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Guardar Evaluaciones Finales
              </button>
            )}
          </div>

          {loadingConsolidated || !consolidated ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Estudiante</th>
                    {consolidated.periods.map((p) => (
                      <th key={p.id} className="px-2 py-2.5 text-center">
                        P{p.periodNumber} ({p.weightPct}%)
                      </th>
                    ))}
                    <th className="px-2 py-2.5 text-center">Acum.</th>
                    {consolidated.scale.annualExamMode &&
                      consolidated.scale.annualExamMode !== 'DISABLED' && (
                        <th className="px-2 py-2.5 text-center">Eval. Final</th>
                      )}
                    {consolidated.scale.enableYearEndRecovery && (
                      <th className="px-2 py-2.5 text-center">Nivelación Anual</th>
                    )}
                    <th className="px-3 py-2.5 text-center">Definitiva</th>
                    <th className="px-3 py-2.5 text-center">Promoción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {consolidated.rows.map((row) => {
                    const sub =
                      row.subjects.find((s) => s.subjectId === selectedSubjectId) ?? row.subjects[0];
                    return (
                      <tr key={row.enrollmentId} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-bold text-slate-900">
                          {row.student.fullName}
                        </td>
                        {consolidated.periods.map((p) => (
                          <td key={p.id} className="px-2 py-2 text-center tabular-nums">
                            {sub?.periodScores[p.id] !== null && sub?.periodScores[p.id] !== undefined
                              ? sub.periodScores[p.id]!.toFixed(consolidated.scale.decimalPlaces)
                              : '—'}
                          </td>
                        ))}
                        <td className="px-2 py-2 text-center font-semibold tabular-nums">
                          {sub?.accumulatedScore !== null && sub?.accumulatedScore !== undefined
                            ? sub.accumulatedScore.toFixed(consolidated.scale.decimalPlaces)
                            : '—'}
                        </td>
                        {consolidated.scale.annualExamMode &&
                          consolidated.scale.annualExamMode !== 'DISABLED' && (
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                step="0.1"
                                min={consolidated.scale.minScore}
                                max={consolidated.scale.maxScore}
                                value={finalExamDrafts[row.enrollmentId] ?? ''}
                                onChange={(e) =>
                                  setFinalExamDrafts((p) => ({
                                    ...p,
                                    [row.enrollmentId]: e.target.value,
                                  }))
                                }
                                className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-center text-xs font-bold"
                              />
                            </td>
                          )}
                        {consolidated.scale.enableYearEndRecovery && (
                          <td className="px-2 py-2 text-center">
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                step="0.1"
                                min={consolidated.scale.minScore}
                                max={consolidated.scale.maxScore}
                                value={yearRecoveryDrafts[row.enrollmentId] ?? ''}
                                onChange={(e) =>
                                  setYearRecoveryDrafts((p) => ({
                                    ...p,
                                    [row.enrollmentId]: e.target.value,
                                  }))
                                }
                                className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-center text-xs font-bold"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveSingleYearRecovery(row.enrollmentId)}
                                title="Guardar nivelación anual"
                                className="rounded-lg bg-slate-100 p-1 text-slate-600 hover:bg-slate-200"
                              >
                                <Save className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                        )}
                        <td className="px-3 py-2 text-center">
                          {sub?.finalScore !== null && sub?.finalScore !== undefined ? (
                            <span
                              className="inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold text-white"
                              style={{
                                backgroundColor: sub.performanceLevel?.badgeColorHex || '#334155',
                              }}
                            >
                              {sub.finalScore.toFixed(consolidated.scale.decimalPlaces)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              row.promotionStatus === 'PROMOVIBLE'
                                ? 'bg-emerald-100 text-emerald-800'
                                : row.promotionStatus === 'EN_RIESGO_NIVELACION'
                                  ? 'bg-amber-100 text-amber-800'
                                  : row.promotionStatus === 'NO_PROMOVIBLE'
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {row.promotionStatus.replace(/_/g, ' ')}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : loadingSheet || !sheet ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-14 shadow-sm">
          {loadingSheet ? (
            <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
          ) : (
            <p className="text-xs text-slate-500">
              Selecciona grupo, asignatura y periodo para abrir la planilla 5D.
            </p>
          )}
        </div>
      ) : activeTab === 'GRADES' ? (
        /* TAB 1: PLANILLA 5D */
        <div className="space-y-4">
          {sheet.permissions.requiresClosedOverride && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
                <Lock className="h-4 w-4" />
                Periodo Cerrado (ABAC-03): Justificación obligatoria para modificar notas
              </div>
              <input
                type="text"
                value={closedModifyReason}
                onChange={(e) => setClosedModifyReason(e.target.value)}
                placeholder="Ej: Corrección autorizada por Consejo Académico Acta #12..."
                className={`${fieldInputClass()} mt-2`}
              />
            </div>
          )}

          {!sheet.permissions.canEditNow && sheet.permissions.abacReason && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
              <AlertTriangle className="mr-1.5 inline h-4 w-4" />
              {sheet.permissions.abacReason}
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span>
                  Estudiantes: <strong>{sheet.summary.totalStudents}</strong>
                </span>
                <span>
                  Calificados: <strong>{sheet.summary.gradedCount}</strong>
                </span>
                <span className="text-emerald-700">
                  Aprobando: <strong>{sheet.summary.passingCount}</strong>
                </span>
                <span className="text-rose-700">
                  Bajo: <strong>{sheet.summary.failingCount}</strong>
                </span>
                {sheet.summary.averageScore !== null && (
                  <span>
                    Promedio:{' '}
                    <strong>{sheet.summary.averageScore.toFixed(sheet.scale.decimalPlaces)}</strong>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {sheet.permissions.canEditNow && !isQualitativeLevel && (
                  <button
                    type="button"
                    onClick={() => openNewActivityTab(undefined, 'GRADES')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Nueva Actividad MEN
                  </button>
                )}
                {sheet.permissions.canEditNow && (
                  <button
                    type="button"
                    disabled={savingScores}
                    onClick={() => void handleSaveGradebook()}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-white shadow-sm disabled:opacity-50"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    {savingScores ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    Guardar Planilla 5D
                  </button>
                )}
              </div>
            </div>

            {isQualitativeLevel ? (
              /* Fallback Preescolar Cualitativo (Decreto 2247) */
              sortedPerformances.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
                  <p className="text-sm font-bold text-slate-800">
                    Este grado Preescolar evalúa por Desempeños Cualitativos (Decreto 2247)
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Crea al menos un desempeño en la pestaña "Banco de Desempeños" para valorar a
                    los estudiantes.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5">Estudiante</th>
                        {sortedPerformances.map((p) => (
                          <th key={p.id} className="px-2 py-2.5 text-center">
                            {p.code}
                            <div className="max-w-[130px] truncate text-[10px] font-normal text-slate-400">
                              {p.title}
                            </div>
                          </th>
                        ))}
                        <th className="px-3 py-2.5 text-center">Concepto Final</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sheet.rows.map((row) => (
                        <tr key={row.enrollmentId}>
                          <td className="px-3 py-2 font-bold text-slate-900">
                            {row.student.fullName}
                          </td>
                          {sortedPerformances.map((p) => (
                            <td key={p.id} className="px-2 py-2">
                              <SearchableSelect
                                value={qualDrafts[row.enrollmentId]?.[p.id] ?? ''}
                                onChange={(e) =>
                                  setQualDrafts((prev) => ({
                                    ...prev,
                                    [row.enrollmentId]: {
                                      ...(prev[row.enrollmentId] ?? {}),
                                      [p.id]: e.target.value,
                                    },
                                  }))
                                }
                                disabled={!sheet.permissions.canEditNow}
                                className="w-36 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold"
                              >
                                <option value="">Sin valorar</option>
                                {qualitativeScale.map((q) => (
                                  <option key={q.code} value={q.code}>
                                    {q.shortCode} · {q.label}
                                  </option>
                                ))}
                              </SearchableSelect>
                            </td>
                          ))}
                          <td className="px-3 py-2 text-center font-bold text-emerald-700">
                            {row.grade?.qualitativeLabel ?? '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : sheet.activities.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 p-10 text-center">
                <Layers className="mx-auto h-9 w-9 text-indigo-400" />
                <p className="mt-2 text-sm font-extrabold text-slate-900">
                  Aún no has creado actividades para este periodo
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Agrega tareas, talleres, proyectos o evaluaciones en línea vinculadas a los
                  componentes del periodo.
                </p>
                {sheet.permissions.canEditNow && (
                  <button
                    type="button"
                    onClick={() => openNewActivityTab(undefined, 'GRADES')}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Plus className="h-4 w-4" />
                    Crear primera actividad MEN
                  </button>
                )}
              </div>
            ) : (
              /* Matriz numérica agrupada por componentes 5D */
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    {/* Fila superior: Componentes */}
                    <tr className="border-b border-slate-200 bg-slate-100/80 text-[10px] font-extrabold uppercase text-slate-700">
                      <th rowSpan={2} className="sticky left-0 z-10 min-w-[210px] bg-slate-100 px-3 py-2">
                        Estudiante
                      </th>
                      {groupedActivities.map((grp, gIdx) => {
                        if (grp.activities.length === 0) return null;
                        return (
                          <th
                            key={grp.component?.id ?? `orphan-${gIdx}`}
                            colSpan={grp.activities.length + (grp.component ? 1 : 0)}
                            className="border-l border-slate-200 px-2 py-1.5 text-center text-white"
                            style={{ backgroundColor: grp.component?.colorHex || '#475569' }}
                          >
                            {grp.component
                              ? `${grp.component.name} (${grp.component.weightPct}%)`
                              : 'Sin componente'}
                          </th>
                        );
                      })}
                      <th rowSpan={2} className="border-l border-slate-200 bg-slate-900 px-3 py-2 text-center text-white">
                        Definitiva
                      </th>
                      <th rowSpan={2} className="bg-slate-100 px-2 py-2 text-center">
                        Acciones
                      </th>
                    </tr>

                    {/* Fila inferior: Actividades + Subtotal por componente */}
                    <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold text-slate-600">
                      {groupedActivities.map((grp, gIdx) => {
                        if (grp.activities.length === 0) return null;
                        return [
                          ...grp.activities.map((act) => (
                            <th
                              key={act.id}
                              className="min-w-[82px] border-l border-slate-200 px-1.5 py-2 text-center"
                              title={`${act.title} (${ACTIVITY_DELIVERY_MODE_LABELS[act.deliveryMode ?? 'PRESENCIAL_FISICA'].shortLabel})`}
                            >
                              <div className="mx-auto max-w-[90px] truncate font-bold text-slate-800">
                                {act.title}
                              </div>
                              {act.deliveryMode === 'EVALUACION_EN_LINEA' && (
                                <span className="mt-0.5 inline-block rounded bg-indigo-100 px-1 text-[9px] text-indigo-700">
                                  En línea
                                </span>
                              )}
                            </th>
                          )),
                          grp.component ? (
                            <th
                              key={`sub-${grp.component.id}-${gIdx}`}
                              className="min-w-[58px] border-l border-slate-200 bg-slate-100 px-1.5 py-2 text-center text-[10px] font-extrabold text-slate-700"
                            >
                              Prom.
                            </th>
                          ) : null,
                        ];
                      })}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {sheet.rows.map((row) => {
                      const live = computeLiveRowSummary(row);
                      const effectiveScore = row.grade?.isRecovered
                        ? row.grade.finalPeriodScore
                        : live.finalScore ?? row.grade?.finalPeriodScore ?? null;
                      const level = matchLevelClient(
                        effectiveScore,
                        sheet.scale.performanceLevels,
                        row.piarAdjustment?.customPassingScore,
                      );

                      return (
                        <tr key={row.enrollmentId} className="hover:bg-slate-50/70">
                          <td className="sticky left-0 z-10 bg-white px-3 py-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-900">
                                {row.student.fullName}
                              </span>
                              {row.student.hasPiar && (
                                <span className="rounded-full bg-violet-100 px-1.5 py-0.5 text-[9px] font-extrabold text-violet-700">
                                  PIAR
                                </span>
                              )}
                              {row.grade?.isRecovered && (
                                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-800">
                                  NIV
                                </span>
                              )}
                            </div>
                          </td>

                          {groupedActivities.map((grp, gIdx) => {
                            if (grp.activities.length === 0) return null;
                            return [
                              ...grp.activities.map((act) => (
                                <td
                                  key={act.id}
                                  className="border-l border-slate-100 px-1 py-1.5 text-center"
                                >
                                  <input
                                    type="number"
                                    step="0.1"
                                    min={sheet.scale.minScore}
                                    max={sheet.scale.maxScore}
                                    disabled={!sheet.permissions.canEditNow}
                                    value={scoreDrafts[row.enrollmentId]?.[act.id] ?? ''}
                                    onChange={(e) =>
                                      setScoreDrafts((prev) => ({
                                        ...prev,
                                        [row.enrollmentId]: {
                                          ...(prev[row.enrollmentId] ?? {}),
                                          [act.id]: e.target.value,
                                        },
                                      }))
                                    }
                                    className="w-16 rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-center text-xs font-bold tabular-nums focus:border-indigo-500 focus:outline-none disabled:bg-slate-50"
                                  />
                                </td>
                              )),
                              grp.component ? (
                                <td
                                  key={`subval-${grp.component.id}-${gIdx}`}
                                  className="border-l border-slate-100 bg-slate-50/80 px-1.5 py-1.5 text-center font-extrabold tabular-nums text-slate-700"
                                >
                                  {live.componentAvgs[grp.component.id] !== null &&
                                  live.componentAvgs[grp.component.id] !== undefined
                                    ? live.componentAvgs[grp.component.id]!.toFixed(
                                        sheet.scale.decimalPlaces,
                                      )
                                    : '—'}
                                </td>
                              ) : null,
                            ];
                          })}

                          <td className="border-l border-slate-200 px-2 py-1.5 text-center">
                            {effectiveScore !== null ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold text-white"
                                style={{ backgroundColor: level?.badgeColorHex || '#334155' }}
                              >
                                {effectiveScore.toFixed(sheet.scale.decimalPlaces)}
                                {level ? ` · ${level.code}` : ''}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="px-2 py-1.5 text-center">
                            <div className="inline-flex items-center gap-1">
                              {sheet.scale.enablePeriodRecovery && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRecoveryTarget(row);
                                    setRecoveryForm({
                                      recoveryScore:
                                        row.grade?.recoveryScore !== null &&
                                        row.grade?.recoveryScore !== undefined
                                          ? String(row.grade.recoveryScore)
                                          : '',
                                      recoveryDate:
                                        row.grade?.recoveryDate?.slice(0, 10) ??
                                        new Date().toISOString().slice(0, 10),
                                      recoveryObservation: row.grade?.recoveryObservation ?? '',
                                    });
                                  }}
                                  title="Nivelación de periodo"
                                  className="rounded-lg border border-amber-200 bg-amber-50 p-1 text-amber-800 hover:bg-amber-100"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {workspace.capabilities?.allowPiarAdjustments !== false && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPiarTarget(row);
                                    setPiarForm({
                                      hasReasonableAdjustment:
                                        row.piarAdjustment?.hasReasonableAdjustment ?? true,
                                      adjustmentSummary:
                                        row.piarAdjustment?.adjustmentSummary ?? '',
                                      adaptedObjectives:
                                        row.piarAdjustment?.adaptedObjectives ?? '',
                                      evaluationAccommodations:
                                        row.piarAdjustment?.evaluationAccommodations ?? '',
                                      customPassingScore:
                                        row.piarAdjustment?.customPassingScore !== null &&
                                        row.piarAdjustment?.customPassingScore !== undefined
                                          ? String(row.piarAdjustment.customPassingScore)
                                          : '',
                                      showPiarNoteOnReport:
                                        row.piarAdjustment?.showPiarNoteOnReport ?? true,
                                    });
                                  }}
                                  title="Ajuste razonable PIAR (Decreto 1421)"
                                  className={`rounded-lg border p-1 ${
                                    row.piarAdjustment?.hasReasonableAdjustment
                                      ? 'border-violet-400 bg-violet-100 text-violet-800'
                                      : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                                  }`}
                                >
                                  <Accessibility className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'ACTIVITIES' ? (
        /* TAB 2: ACTIVIDADES NORMATIVAS MEN, ENTREGAS DIGITALES Y EVALUACIONES EN LÍNEA */
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Actividades Evaluativas Normativas ({sheet.activities.length})
            </h2>
            <p className="text-xs text-slate-500">
              Crea tareas, talleres, proyectos o evaluaciones en línea con descripción completa,
              criterios SIEE, vínculo a desempeños/DBA y guías descargables.
            </p>
          </div>

          <FormTabs
            activeTab={activitiesSubTab}
            onChange={(id) => {
              const next = id as 'LIST' | 'FORM' | 'SUBMISSIONS' | 'ASSESSMENT';
              if (next === 'FORM') {
                if (!editingActivity) {
                  resetActivityForm();
                  setActivityReturnTab('ACTIVITIES');
                }
                setActivitiesSubTab('FORM');
              } else if (next === 'LIST') {
                setEditingActivity(null);
                setActivityFile(null);
                setActivitiesSubTab('LIST');
              } else {
                setActivitiesSubTab(next);
              }
            }}
            tabs={[
              {
                id: 'LIST',
                label: 'Listado de Actividades',
                icon: List,
                badgeCount: sheet.activities.length,
              },
              ...(sheet.permissions.canEditNow || editingActivity
                ? [
                    {
                      id: 'FORM',
                      label: editingActivity ? 'Editando Actividad' : 'Nueva Actividad',
                      icon: editingActivity ? Pencil : Plus,
                    },
                  ]
                : []),
              ...(submissionsView || loadingSubmissions
                ? [
                    {
                      id: 'SUBMISSIONS',
                      label: 'Entregas Digitales',
                      icon: Inbox,
                    },
                  ]
                : []),
              ...(assessmentView
                ? [
                    {
                      id: 'ASSESSMENT',
                      label: 'Evaluación en Línea',
                      icon: Sparkles,
                    },
                  ]
                : []),
            ]}
          />

          {/* Sub-pestaña LISTADO DE ACTIVIDADES */}
          {activitiesSubTab === 'LIST' && (
            <>
              {sheet.activities.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-10 text-center">
                  <ClipboardCheck className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-2 text-sm font-bold text-slate-800">
                    No hay actividades registradas en este periodo
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Abre la pestaña &quot;Nueva Actividad&quot; para registrar tareas, talleres,
                    entregas digitales o evaluaciones en línea.
                  </p>
                  {sheet.permissions.canEditNow && (
                    <button
                      type="button"
                      onClick={() => openNewActivityTab(undefined, 'ACTIVITIES')}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Plus className="h-4 w-4" />
                      Crear primera actividad MEN
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3">
                  {sheet.activities.map((act) => (
                    <div
                      key={act.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 shadow-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {act.evaluationComponent && (
                              <span
                                className="rounded-full px-2.5 py-0.5 text-[10px] font-bold text-white"
                                style={{
                                  backgroundColor: act.evaluationComponent.colorHex || '#1d4ed8',
                                }}
                              >
                                {act.evaluationComponent.name} ({act.evaluationComponent.weightPct}%)
                              </span>
                            )}
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                              {ACTIVITY_CATEGORY_LABELS[act.activityCategory ?? 'TAREA']}
                            </span>
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                              {
                                ACTIVITY_DELIVERY_MODE_LABELS[
                                  act.deliveryMode ?? 'PRESENCIAL_FISICA'
                                ].shortLabel
                              }
                            </span>
                            {act.isVisibleToStudents === false && (
                              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                Oculta a estudiantes
                              </span>
                            )}
                          </div>

                          <h3 className="mt-1.5 text-sm font-extrabold text-slate-900">
                            {act.title}
                          </h3>
                          {act.description && (
                            <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">
                              {act.description}
                            </p>
                          )}
                          {act.evaluationCriteria && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              <strong>Criterios SIEE:</strong> {act.evaluationCriteria}
                            </p>
                          )}

                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            {act.dueDate && <span>Fecha límite: {act.dueDate.slice(0, 10)}</span>}
                            {act.attachmentFile && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDownloadFile(
                                    act.attachmentFile!.id,
                                    act.attachmentFile!.originalFilename,
                                  )
                                }
                                className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline"
                              >
                                <Download className="h-3 w-3" />
                                {act.attachmentFile.originalFilename}
                              </button>
                            )}
                            {act.externalResourceUrl && (
                              <a
                                href={act.externalResourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline"
                              >
                                <ExternalLink className="h-3 w-3" />
                                Enlace de apoyo
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {act.deliveryMode === 'ENTREGA_DIGITAL' && (
                            <button
                              type="button"
                              onClick={() => void openSubmissions(act.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
                            >
                              <Inbox className="h-3.5 w-3.5" />
                              Entregas ({act.submissionsCount ?? 0})
                            </button>
                          )}

                          {allowOnline &&
                            (act.deliveryMode === 'EVALUACION_EN_LINEA' || act.onlineAssessment) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAssessmentView({ activityId: act.id, initialMode: 'WIZARD' });
                                    setActivitiesSubTab('ASSESSMENT');
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-white shadow-xs"
                                  style={{ backgroundColor: 'var(--brand-primary)' }}
                                >
                                  <Sparkles className="h-3.5 w-3.5" />
                                  {act.onlineAssessment
                                    ? `Editar Evaluación (${act.onlineAssessment.questionsCount} preg.)`
                                    : 'Configurar Evaluación en Línea'}
                                </button>
                                {act.onlineAssessment && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAssessmentView({
                                        activityId: act.id,
                                        initialMode: 'RESULTS',
                                      });
                                      setActivitiesSubTab('ASSESSMENT');
                                    }}
                                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                                  >
                                    Resultados ({act.onlineAssessment.attemptsCount})
                                  </button>
                                )}
                              </>
                            )}

                          {sheet.permissions.canEditNow && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditActivityTab(act)}
                                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                                title="Editar actividad"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteActivity(act)}
                                className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                                title="Eliminar actividad"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Sub-pestaña FORMULARIO: CREAR / EDITAR ACTIVIDAD MEN A ANCHO COMPLETO */}
          {activitiesSubTab === 'FORM' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {editingActivity
                      ? `Editando Actividad: ${editingActivity.title}`
                      : 'Nueva Actividad Normativa MEN'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Configura la modalidad de entrega, el componente 5D, la descripción pedagógica,
                    los criterios SIEE y el vínculo con los desempeños del periodo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCancelActivityForm}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {activityReturnTab === 'GRADES' ? 'Volver a Planilla 5D' : 'Volver al Listado'}
                </button>
              </div>

              {/* 1. Modalidad de entrega en tarjetas */}
              <div>
                <label className="mb-2 block text-xs font-bold text-slate-800">
                  1. ¿Cómo la realizarán los estudiantes?
                </label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {ACTIVITY_DELIVERY_MODES.map((m) => {
                    const selected = activityForm.deliveryMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setActivityForm((p) => ({ ...p, deliveryMode: m }))}
                        className={`rounded-xl border p-3.5 text-left transition ${
                          selected
                            ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-300/60'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <p className="text-xs font-extrabold text-slate-900">
                          {ACTIVITY_DELIVERY_MODE_LABELS[m].shortLabel}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {m === 'PRESENCIAL_FISICA'
                            ? 'Cuaderno, exposición, taller físico o prueba en aula'
                            : m === 'ENTREGA_DIGITAL'
                              ? 'El estudiante sube PDF, foto o respuesta escrita en su portal'
                              : 'Cuestionario interactivo con calificación automática a planilla'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Identificación y clasificación 5D / MEN */}
              <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-xs font-bold text-slate-800">
                  2. Identificación, Componente 5D y Calendario
                </p>
                <FormField label="Título de la actividad" required>
                  <input
                    type="text"
                    value={activityForm.title}
                    onChange={(e) => setActivityForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="Ej: Taller de fracciones equivalentes y problemas cotidianos"
                    className={fieldInputClass()}
                  />
                </FormField>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <FormField label="Componente Evaluativo (5D)" required>
                    <SearchableSelect
                      value={activityForm.evaluationComponentId}
                      onChange={(e) =>
                        setActivityForm((p) => ({ ...p, evaluationComponentId: e.target.value }))
                      }
                      className={fieldInputClass()}
                    >
                      {effectiveComponents.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.weightPct}%){c.isPeriodExam ? ' · Eval. Periodo' : ''}
                        </option>
                      ))}
                    </SearchableSelect>
                  </FormField>

                  <FormField label="Tipo pedagógico (MEN)">
                    <SearchableSelect
                      value={activityForm.activityCategory}
                      onChange={(e) =>
                        setActivityForm((p) => ({
                          ...p,
                          activityCategory: e.target.value as ActivityCategoryCode,
                        }))
                      }
                      className={fieldInputClass()}
                    >
                      {ACTIVITY_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {ACTIVITY_CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </SearchableSelect>
                  </FormField>

                  <FormField label="Fecha límite de entrega">
                    <input
                      type="date"
                      value={activityForm.dueDate}
                      onChange={(e) => setActivityForm((p) => ({ ...p, dueDate: e.target.value }))}
                      className={fieldInputClass()}
                    />
                  </FormField>
                </div>
              </div>

              {/* 3. Descripción pedagógica, criterios SIEE e inclusión PIAR */}
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-bold text-slate-800">
                  3. Descripción Pedagógica, Criterios SIEE y Ajustes PIAR
                </p>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <FormField label="Descripción e instrucciones pedagógicas">
                    <textarea
                      rows={4}
                      value={activityForm.description}
                      onChange={(e) =>
                        setActivityForm((p) => ({ ...p, description: e.target.value }))
                      }
                      placeholder="Explica paso a paso qué debe hacer el estudiante..."
                      className={fieldInputClass()}
                    />
                  </FormField>

                  <FormField label="Criterios de evaluación (SIEE / Rúbrica resumida)">
                    <textarea
                      rows={4}
                      value={activityForm.evaluationCriteria}
                      onChange={(e) =>
                        setActivityForm((p) => ({ ...p, evaluationCriteria: e.target.value }))
                      }
                      placeholder="Ej: Claridad conceptual (40%), procedimiento completo (40%), presentación puntual (20%)."
                      className={fieldInputClass()}
                    />
                  </FormField>
                </div>

                <FormField label="Nota de ajuste razonable PIAR (opcional, visible solo a estudiantes PIAR)">
                  <input
                    type="text"
                    value={activityForm.piarAdaptationNote}
                    onChange={(e) =>
                      setActivityForm((p) => ({ ...p, piarAdaptationNote: e.target.value }))
                    }
                    placeholder="Ej: Puede resolver los puntos 1 al 4 con apoyo visual..."
                    className={fieldInputClass()}
                  />
                </FormField>
              </div>

              {/* 4. Vínculo dual con Desempeños / DBA */}
              {sortedPerformances.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <label className="block text-xs font-bold text-slate-800">
                    4. Desempeños / DBA que evalúa esta actividad (proyección automática)
                  </label>
                  <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto md:grid-cols-2">
                    {sortedPerformances.map((perf) => {
                      const checked = activityForm.linkedPerformanceIds.includes(perf.id);
                      return (
                        <label
                          key={perf.id}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 text-xs transition ${
                            checked
                              ? 'border-indigo-300 bg-indigo-50/60'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setActivityForm((p) => ({
                                ...p,
                                linkedPerformanceIds: checked
                                  ? p.linkedPerformanceIds.filter((x) => x !== perf.id)
                                  : [...p.linkedPerformanceIds, perf.id],
                              }))
                            }
                            className="mt-0.5 h-4 w-4 accent-indigo-600"
                          />
                          <span>
                            <strong>{perf.code}:</strong> {perf.title}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 5. Recursos de apoyo y visibilidad */}
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-4 lg:grid-cols-2">
                <div className="space-y-3">
                  <FormField label="Enlace externo de apoyo (video, guía, recurso web)">
                    <input
                      type="url"
                      value={activityForm.externalResourceUrl}
                      onChange={(e) =>
                        setActivityForm((p) => ({ ...p, externalResourceUrl: e.target.value }))
                      }
                      placeholder="https://..."
                      className={fieldInputClass()}
                    />
                  </FormField>

                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={activityForm.isVisibleToStudents}
                        onChange={(e) =>
                          setActivityForm((p) => ({ ...p, isVisibleToStudents: e.target.checked }))
                        }
                        className="h-4 w-4 accent-indigo-600"
                      />
                      Visible para estudiantes en su portal
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={activityForm.allowLateSubmission}
                        onChange={(e) =>
                          setActivityForm((p) => ({ ...p, allowLateSubmission: e.target.checked }))
                        }
                        className="h-4 w-4 accent-indigo-600"
                      />
                      Permitir entregas fuera de fecha
                    </label>
                  </div>
                </div>

                {/* Adjuntar guía PDF/imagen */}
                <div className="flex flex-col justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-xs text-slate-600">
                      <FileText className="h-4 w-4 shrink-0 text-indigo-600" />
                      <span className="break-all">
                        {activityFile
                          ? activityFile.name
                          : editingActivity?.attachmentFile
                            ? `Actual: ${editingActivity.attachmentFile.originalFilename}`
                            : 'Adjuntar guía o taller en PDF/Imagen (opcional)'}
                      </span>
                    </span>
                    <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100">
                      <Upload className="h-3.5 w-3.5" />
                      Seleccionar archivo
                      <input
                        type="file"
                        accept="application/pdf,image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => setActivityFile(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Barra inferior de acciones */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={handleCancelActivityForm}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancelar
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  {!editingActivity && activityForm.deliveryMode !== 'EVALUACION_EN_LINEA' && (
                    <button
                      type="button"
                      disabled={savingActivity}
                      onClick={() => void handleSaveActivity(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      {savingActivity ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      Guardar y crear otra
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingActivity}
                    onClick={() => void handleSaveActivity(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-extrabold text-white shadow-sm disabled:opacity-50"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    {savingActivity ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {editingActivity
                      ? 'Guardar Cambios'
                      : activityForm.deliveryMode === 'EVALUACION_EN_LINEA'
                        ? 'Crear y Configurar Preguntas →'
                        : 'Crear Actividad'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Sub-pestaña ENTREGAS DIGITALES A ANCHO COMPLETO */}
          {activitiesSubTab === 'SUBMISSIONS' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Entregas Digitales · {submissionsView?.activity.title ?? 'Cargando...'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Al calificar una entrega, la nota se actualiza automáticamente en tu Planilla 5D.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSubmissionsView(null);
                    setActivitiesSubTab('LIST');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Volver al Listado
                </button>
              </div>

              {loadingSubmissions || !submissionsView ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
                </div>
              ) : (
                <div className="space-y-3">
                  {submissionsView.rows.map((r) => {
                    const sub = r.submission;
                    const draft = sub ? submissionGradesDraft[sub.id] : null;
                    return (
                      <div
                        key={r.enrollmentId}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-slate-900">
                            {r.student.fullName}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              sub?.status === 'GRADED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : sub?.status === 'SUBMITTED' || sub?.status === 'LATE'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {sub ? sub.status : 'SIN ENTREGA'}
                          </span>
                        </div>

                        {sub && (
                          <div className="mt-2.5 space-y-2.5">
                            {sub.textResponse && (
                              <p className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
                                {sub.textResponse}
                              </p>
                            )}
                            {sub.attachmentFile && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDownloadFile(
                                    sub.attachmentFile!.id,
                                    sub.attachmentFile!.originalFilename,
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                              >
                                <Download className="h-3.5 w-3.5" />
                                Descargar: {sub.attachmentFile.originalFilename}
                              </button>
                            )}
                            {draft && (
                              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-6">
                                <input
                                  type="number"
                                  step="0.1"
                                  min={sheet?.scale.minScore ?? 1}
                                  max={sheet?.scale.maxScore ?? 5}
                                  value={draft.score}
                                  onChange={(e) =>
                                    setSubmissionGradesDraft((p) => ({
                                      ...p,
                                      [sub.id]: { ...draft, score: e.target.value },
                                    }))
                                  }
                                  placeholder="Nota"
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold sm:col-span-1"
                                />
                                <input
                                  type="text"
                                  value={draft.feedback}
                                  onChange={(e) =>
                                    setSubmissionGradesDraft((p) => ({
                                      ...p,
                                      [sub.id]: { ...draft, feedback: e.target.value },
                                    }))
                                  }
                                  placeholder="Retroalimentación para el estudiante..."
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs sm:col-span-4"
                                />
                                <button
                                  type="button"
                                  disabled={savingSubId === sub.id}
                                  onClick={() => void handleGradeSubmission(sub.id)}
                                  className="rounded-lg px-3 py-2 text-xs font-bold text-white disabled:opacity-50 sm:col-span-1"
                                  style={{ backgroundColor: 'var(--brand-primary)' }}
                                >
                                  {savingSubId === sub.id ? '...' : 'Calificar'}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Sub-pestaña CONSTRUCTOR DE EVALUACIÓN EN LÍNEA A ANCHO COMPLETO */}
          {activitiesSubTab === 'ASSESSMENT' && assessmentView && (
            <OnlineAssessmentBuilder
              token={token}
              activityId={assessmentView.activityId}
              roleMode={roleMode}
              initialMode={assessmentView.initialMode}
              inline
              onClose={() => {
                setAssessmentView(null);
                setActivitiesSubTab('LIST');
              }}
              onUpdated={() => void loadSheet()}
            />
          )}
        </div>
      ) : activeTab === 'PERFORMANCES' ? (
        /* TAB 3: BANCO DE DESEMPEÑOS (PATRÓN LIST / FORM EN PESTAÑAS) */
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Desempeños de Aprendizaje / DBA ({sortedPerformances.length})
              </h2>
              <p className="text-xs text-slate-500">
                Vincula tus actividades a estos desempeños para proyectar notas automáticamente en
                el boletín.
              </p>
            </div>
            {performancesSubTab === 'LIST' && periodsForYear.length > 1 && (
              <div className="flex items-center gap-1.5">
                <div className="w-44">
                  <SearchableSelect
                    value={cloneSourcePeriodId}
                    onChange={(e) => setCloneSourcePeriodId(e.target.value)}
                    className={fieldInputClass()}
                  >
                    <option value="">Clonar de periodo...</option>
                    {periodsForYear
                      .filter((p) => p.id !== sheet.period.id)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </SearchableSelect>
                </div>
                <button
                  type="button"
                  disabled={!cloneSourcePeriodId}
                  onClick={() => void handleClonePerfs()}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Clonar
                </button>
              </div>
            )}
          </div>

          <FormTabs
            activeTab={performancesSubTab}
            onChange={(id) => {
              const next = id as 'LIST' | 'FORM';
              if (next === 'FORM') {
                if (!editingPerf) openNewPerfTab();
                else setPerformancesSubTab('FORM');
              } else {
                setEditingPerf(null);
                setPerformancesSubTab('LIST');
              }
            }}
            tabs={[
              {
                id: 'LIST',
                label: 'Listado de Desempeños',
                icon: List,
                badgeCount: sortedPerformances.length,
              },
              {
                id: 'FORM',
                label: editingPerf ? `Editando ${editingPerf.code}` : 'Nuevo Desempeño',
                icon: editingPerf ? Pencil : Plus,
              },
            ]}
          />

          {performancesSubTab === 'LIST' ? (
            sortedPerformances.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-10 text-center">
                <BookOpenCheck className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-2 text-sm font-bold text-slate-800">
                  Aún no hay desempeños registrados en este periodo
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Abre la pestaña &quot;Nuevo Desempeño&quot; o clona los de un periodo anterior.
                </p>
                <button
                  type="button"
                  onClick={openNewPerfTab}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Crear primer desempeño
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {sortedPerformances.map((perf) => (
                  <div
                    key={perf.id}
                    className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/40 p-4 shadow-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-extrabold text-white">
                          {perf.code}
                        </span>
                        {perf.dimension && (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                            {PERFORMANCE_DIMENSION_LABELS[
                              perf.dimension as PerformanceDimensionCode
                            ] ?? perf.dimension}
                          </span>
                        )}
                        {perf.isPiarAdapted && (
                          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                            PIAR
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1.5 text-sm font-bold text-slate-900">{perf.title}</h3>
                      <p className="mt-0.5 text-xs text-slate-600">{perf.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditPerfTab(perf)}
                      title="Editar desempeño"
                      className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {editingPerf
                      ? `Editando Desempeño ${editingPerf.code}`
                      : 'Nuevo Desempeño de Aprendizaje / DBA'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Define el código, la dimensión formativa y la redacción oficial que aparecerá en
                    el boletín.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPerf(null);
                    setPerformancesSubTab('LIST');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Volver al Listado
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3">
                <FormField label="Código" required>
                  <input
                    type="text"
                    value={perfForm.code}
                    onChange={(e) =>
                      setPerfForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))
                    }
                    placeholder="Ej: D01"
                    className={fieldInputClass()}
                  />
                </FormField>
                <FormField label="Dimensión formativa">
                  <SearchableSelect
                    value={perfForm.dimension}
                    onChange={(e) =>
                      setPerfForm((p) => ({
                        ...p,
                        dimension: e.target.value as PerformanceDimensionCode,
                      }))
                    }
                    className={fieldInputClass()}
                  >
                    {PERFORMANCE_DIMENSIONS.map((d) => (
                      <option key={d} value={d}>
                        {PERFORMANCE_DIMENSION_LABELS[d]}
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>
                <FormField label="Alcance del desempeño">
                  <SearchableSelect
                    value={perfForm.scope}
                    onChange={(e) =>
                      setPerfForm((p) => ({
                        ...p,
                        scope: e.target.value as 'GRADE_BANK' | 'GROUP_ASSIGNMENT',
                      }))
                    }
                    className={fieldInputClass()}
                  >
                    <option value="GROUP_ASSIGNMENT">Solo este grupo</option>
                    <option value="GRADE_BANK">Banco compartido del grado</option>
                  </SearchableSelect>
                </FormField>
              </div>

              <div className="space-y-4">
                <FormField label="Título breve" required>
                  <input
                    type="text"
                    value={perfForm.title}
                    onChange={(e) => setPerfForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="Ej: Resuelve problemas con fracciones equivalentes"
                    className={fieldInputClass()}
                  />
                </FormField>

                <FormField label="Descripción completa (para boletín)" required>
                  <textarea
                    rows={4}
                    value={perfForm.description}
                    onChange={(e) => setPerfForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Redacta el logro o DBA completo tal como se mostrará a familias y estudiantes..."
                    className={fieldInputClass()}
                  />
                </FormField>

                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={perfForm.isPiarAdapted}
                      onChange={(e) =>
                        setPerfForm((p) => ({ ...p, isPiarAdapted: e.target.checked }))
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                    Desempeño con adaptación PIAR (Decreto 1421)
                  </label>
                  {perfForm.isPiarAdapted && (
                    <FormField label="Nota de adaptación PIAR">
                      <input
                        type="text"
                        value={perfForm.piarNotes}
                        onChange={(e) => setPerfForm((p) => ({ ...p, piarNotes: e.target.value }))}
                        placeholder="Describe el ajuste razonable aplicado a este desempeño..."
                        className={fieldInputClass()}
                      />
                    </FormField>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPerf(null);
                    setPerformancesSubTab('LIST');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancelar
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  {!editingPerf && (
                    <button
                      type="button"
                      disabled={savingPerf}
                      onClick={() => void handleSavePerf(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      {savingPerf ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      Guardar y crear otro
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingPerf}
                    onClick={() => void handleSavePerf(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-extrabold text-white shadow-sm disabled:opacity-50"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    {savingPerf ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {editingPerf ? 'Guardar Cambios' : 'Guardar Desempeño'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* TAB 5: CONVIVENCIA */
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Valoración de Convivencia Escolar · {sheet.period.name}
              </h2>
              <p className="text-xs text-slate-500">
                Registra nota o nivel de desempeño de convivencia y observación para el boletín.
              </p>
            </div>
            <button
              type="button"
              disabled={savingBehavior}
              onClick={() => void handleSaveBehavior()}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {savingBehavior ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Guardar Convivencia
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-500">
                <tr>
                  <th className="px-3 py-2">Estudiante</th>
                  <th className="px-3 py-2 w-28">Nota</th>
                  <th className="px-3 py-2 w-48">Nivel</th>
                  <th className="px-3 py-2">Observación</th>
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
                    <tr key={row.enrollmentId}>
                      <td className="px-3 py-2 font-bold text-slate-900">{row.student.fullName}</td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.1"
                          min={sheet.scale.minScore}
                          max={sheet.scale.maxScore}
                          value={d.numericScore}
                          onChange={(e) =>
                            setBehaviorDrafts((p) => ({
                              ...p,
                              [row.enrollmentId]: { ...d, numericScore: e.target.value },
                            }))
                          }
                          className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-center font-bold"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <SearchableSelect
                          value={d.performanceLevelId}
                          onChange={(e) =>
                            setBehaviorDrafts((p) => ({
                              ...p,
                              [row.enrollmentId]: { ...d, performanceLevelId: e.target.value },
                            }))
                          }
                          className="w-44 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                        >
                          <option value="">Automático por nota</option>
                          {sheet.scale.performanceLevels.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.label}
                            </option>
                          ))}
                        </SearchableSelect>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={d.observation}
                          onChange={(e) =>
                            setBehaviorDrafts((p) => ({
                              ...p,
                              [row.enrollmentId]: { ...d, observation: e.target.value },
                            }))
                          }
                          placeholder="Observación convivencial..."
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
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

      {/* =================================================================== */}
      {/* DIÁLOGOS RÁPIDOS DE FILA Y VISTA PREVIA PDF                         */}
      {/* =================================================================== */}

      {/* Modal: Personalizar Componentes Docentes */}
      {overrideModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Personalizar Componentes de esta Carga Docente
                </h3>
                <p className="text-xs text-slate-500">
                  Los porcentajes deben sumar exactamente 100.00%.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverrideModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2.5 p-5">
              {overrideDraft.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2">
                  <input
                    type="text"
                    value={item.code}
                    onChange={(e) =>
                      setOverrideDraft((p) =>
                        p.map((x, i) => (i === idx ? { ...x, code: e.target.value.toUpperCase() } : x)),
                      )
                    }
                    placeholder="CÓDIGO"
                    className="col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold uppercase"
                  />
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) =>
                      setOverrideDraft((p) =>
                        p.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                      )
                    }
                    placeholder="Nombre del componente"
                    className="col-span-4 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    step="0.5"
                    value={item.weightPct}
                    onChange={(e) =>
                      setOverrideDraft((p) =>
                        p.map((x, i) => (i === idx ? { ...x, weightPct: e.target.value } : x)),
                      )
                    }
                    className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-center text-xs font-bold"
                  />
                  <label className="col-span-2 flex items-center gap-1 text-[10px] font-semibold text-slate-600">
                    <input
                      type="checkbox"
                      checked={item.isPeriodExam}
                      onChange={(e) =>
                        setOverrideDraft((p) =>
                          p.map((x, i) => ({
                            ...x,
                            isPeriodExam: i === idx ? e.target.checked : false,
                          })),
                        )
                      }
                    />
                    Eval. Per.
                  </label>
                  <button
                    type="button"
                    onClick={() => setOverrideDraft((p) => p.filter((_, i) => i !== idx))}
                    className="col-span-1 text-rose-600 hover:text-rose-800"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setOverrideDraft((p) => [
                    ...p,
                    {
                      code: `COMP_${p.length + 1}`,
                      name: 'Nuevo componente',
                      weightPct: '0',
                      isPeriodExam: false,
                      colorHex: DEFAULT_COMPONENT_COLORS[p.length % DEFAULT_COMPONENT_COLORS.length],
                    },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Agregar componente
              </button>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-5 py-3">
              <div>
                {sheet?.componentCascade?.isOverriddenAtTeachingLoad && (
                  <button
                    type="button"
                    onClick={() => void handleResetOverride()}
                    className="text-xs font-bold text-rose-700 hover:underline"
                  >
                    Restaurar herencia institucional
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOverrideModalOpen(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingOverride}
                  onClick={() => void handleSaveOverride()}
                  className="rounded-xl px-5 py-2 text-xs font-bold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  Guardar Esquema (100%)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Nivelación de Periodo */}
      {recoveryTarget && sheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-extrabold text-slate-900">
              Nivelación de Periodo · {recoveryTarget.student.fullName}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Regla SIEE activa: {PERIOD_RECOVERY_RULE_LABELS[sheet.scale.periodRecoveryRule].label}
            </p>
            <div className="mt-4 space-y-3">
              <FormField label="Nota de nivelación (vacío para quitar)">
                <input
                  type="number"
                  step="0.1"
                  min={sheet.scale.minScore}
                  max={sheet.scale.maxScore}
                  value={recoveryForm.recoveryScore}
                  onChange={(e) =>
                    setRecoveryForm((p) => ({ ...p, recoveryScore: e.target.value }))
                  }
                  className={fieldInputClass()}
                />
              </FormField>
              <FormField label="Fecha de nivelación">
                <input
                  type="date"
                  value={recoveryForm.recoveryDate}
                  onChange={(e) =>
                    setRecoveryForm((p) => ({ ...p, recoveryDate: e.target.value }))
                  }
                  className={fieldInputClass()}
                />
              </FormField>
              <FormField label="Observación">
                <textarea
                  rows={2}
                  value={recoveryForm.recoveryObservation}
                  onChange={(e) =>
                    setRecoveryForm((p) => ({ ...p, recoveryObservation: e.target.value }))
                  }
                  className={fieldInputClass()}
                />
              </FormField>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRecoveryTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingRecovery}
                onClick={() => void handleSaveRecovery()}
                className="rounded-xl px-4 py-2 text-xs font-bold text-white"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                Guardar Nivelación
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Ajuste PIAR */}
      {piarTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-extrabold text-slate-900">
              Ajuste Razonable PIAR (Decreto 1421) · {piarTarget.student.fullName}
            </h3>
            <div className="mt-4 space-y-3">
              <FormField label="Resumen del ajuste razonable" required>
                <textarea
                  rows={2}
                  value={piarForm.adjustmentSummary}
                  onChange={(e) =>
                    setPiarForm((p) => ({ ...p, adjustmentSummary: e.target.value }))
                  }
                  className={fieldInputClass()}
                />
              </FormField>
              <FormField label="Adecuaciones de evaluación">
                <textarea
                  rows={2}
                  value={piarForm.evaluationAccommodations}
                  onChange={(e) =>
                    setPiarForm((p) => ({ ...p, evaluationAccommodations: e.target.value }))
                  }
                  className={fieldInputClass()}
                />
              </FormField>
              <FormField label="Nota mínima aprobatoria diferencial (opcional)">
                <input
                  type="number"
                  step="0.1"
                  value={piarForm.customPassingScore}
                  onChange={(e) =>
                    setPiarForm((p) => ({ ...p, customPassingScore: e.target.value }))
                  }
                  placeholder="Ej: 2.5"
                  className={fieldInputClass()}
                />
              </FormField>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPiarTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingPiar}
                onClick={() => void handleSavePiar()}
                className="rounded-xl px-4 py-2 text-xs font-bold text-white"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                Guardar PIAR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Vista Previa PDF */}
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
