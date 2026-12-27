'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  List,
  Loader2,
  Lock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Scale,
  Send,
  Shuffle,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  ASSESSMENT_ATTEMPT_GRADING_RULE_LABELS,
  ASSESSMENT_FEEDBACK_MODE_LABELS,
  ASSESSMENT_SCORE_CONVERSION_MODE_LABELS,
  QUESTION_DIFFICULTIES,
  QUESTION_DIFFICULTY_LABELS,
  QUESTION_TYPE_CATALOG,
  type AssessmentAttemptGradingRuleCode,
  type AssessmentFeedbackModeCode,
  type AssessmentScoreConversionModeCode,
  type AssessmentStatusCode,
  type QuestionTypeCode,
} from '@cincod/shared-types';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { QuestionBankManager } from './question-bank-manager';
import {
  QuestionEditorForm,
  buildDefaultQuestionValue,
  type QuestionEditorValue,
} from './question-editor-form';

interface AssessmentQuestionDto {
  id: string;
  sourceQuestionId: string | null;
  orderIndex: number;
  points: number;
  questionType: QuestionTypeCode;
  promptText: string;
  imageFileId: string | null;
  configJson: QuestionEditorValue['configJson'];
  explanationText: string | null;
}

interface OnlineAssessmentDto {
  id: string;
  activityId: string;
  status: AssessmentStatusCode;
  instructions: string | null;
  opensAt: string | null;
  closesAt: string | null;
  timeLimitMinutes: number | null;
  piarExtraTimePct: number;
  maxAttempts: number;
  attemptGradingRule: AssessmentAttemptGradingRuleCode;
  scoreConversionMode: AssessmentScoreConversionModeCode;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  feedbackMode: AssessmentFeedbackModeCode;
  autoSyncToGradebook: boolean;
  totalPoints: number;
  publishedAt: string | null;
  questions: AssessmentQuestionDto[];
  counts: { attempts: number; questions: number };
  scale: { minScore: number; maxScore: number; passingScore: number; decimalPlaces: number };
  conversionPreview: Array<{ pct: number; scaledScore: number; isPassing: boolean }>;
}

interface ByActivityResponse {
  activity: {
    id: string;
    title: string;
    description: string | null;
    activityCategory: string;
    deliveryMode: string;
    dueDate: string | null;
    subjectId: string;
    subjectName: string;
    gradeLevelId: string;
    gradeLevelName: string;
    groupCode: string;
    periodName: string;
    componentName: string | null;
  };
  scale: { minScore: number; maxScore: number; passingScore: number; decimalPlaces: number };
  assessment: OnlineAssessmentDto | null;
}

interface AssessmentResultsResponse {
  assessment: OnlineAssessmentDto;
  summary: {
    totalStudents: number;
    participatedCount: number;
    gradedCount: number;
    pendingManualReviewCount: number;
    passingCount: number;
    averageScore: number | null;
  };
  studentRows: Array<{
    enrollmentId: string;
    student: {
      id: string;
      studentCode: string;
      documentNumber: string;
      fullName: string;
      hasPiar: boolean;
    };
    attemptsCount: number;
    hasPendingManualReview: boolean;
    latestAttempt: {
      id: string;
      attemptNumber: number;
      status: string;
      earnedPoints: number | null;
      maxPoints: number | null;
      percentageScore: number | null;
      scaledScore: number | null;
      submittedAt: string | null;
      syncedToGradebookAt: string | null;
    } | null;
    officialAssessmentScore: number | null;
    gradebookScore: number | null;
    attempts: Array<{
      id: string;
      attemptNumber: number;
      status: string;
      scaledScore: number | null;
      hasPendingManualReview: boolean;
      submittedAt: string | null;
    }>;
  }>;
  questionStats: Array<{
    questionId: string;
    orderIndex: number;
    promptText: string;
    questionType: QuestionTypeCode;
    maxPoints: number;
    responsesCount: number;
    correctCount: number;
    accuracyPct: number | null;
    averagePoints: number | null;
  }>;
}

interface AttemptReviewResponse {
  attempt: {
    id: string;
    attemptNumber: number;
    status: string;
    startedAt: string;
    submittedAt: string | null;
    earnedPoints: number | null;
    maxPoints: number | null;
    percentageScore: number | null;
    scaledScore: number | null;
    hasPendingManualReview: boolean;
    teacherFeedback: string | null;
  };
  student: {
    id: string;
    studentCode: string;
    fullName: string;
    hasPiar: boolean;
  };
  items: Array<{
    questionId: string;
    orderIndex: number;
    questionType: QuestionTypeCode;
    promptText: string;
    points: number;
    configJson: Record<string, unknown>;
    answer: {
      id: string;
      answerPayload: Record<string, unknown>;
      isCorrect: boolean | null;
      earnedPoints: number | null;
      maxPoints: number;
      autoGraded: boolean;
      manualFeedback: string | null;
    } | null;
  }>;
}

interface SimulationResult {
  earnedPoints: number;
  maxPoints: number;
  percentageScore: number;
  scaledScore: number;
  isPassing: boolean;
  hasOpenEssay: boolean;
  breakdown: Array<{
    questionId: string;
    promptText: string;
    questionType: QuestionTypeCode;
    autoGraded: boolean;
    isCorrect: boolean | null;
    earnedPoints: number | null;
    maxPoints: number;
    explanationText: string | null;
  }>;
}

interface OnlineAssessmentBuilderProps {
  token: string;
  activityId: string;
  roleMode: 'ADMIN' | 'TEACHER';
  initialMode?: 'WIZARD' | 'RESULTS';
  inline?: boolean;
  onClose: () => void;
  onUpdated?: () => void;
}

const QUESTION_TYPE_MAP = new Map(QUESTION_TYPE_CATALOG.map((item) => [item.code, item]));

const ASSESSMENT_STATUS_LABELS: Record<AssessmentStatusCode, string> = {
  DRAFT: 'Borrador',
  PUBLISHED: 'Publicada',
  CLOSED: 'Cerrada',
};

function toLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function previewConversionClient(
  mode: AssessmentScoreConversionModeCode,
  minScore: number,
  maxScore: number,
  passingScore: number,
  decimalPlaces: number,
) {
  return [0, 30, 50, 60, 80, 100].map((pct) => {
    const ratio = pct / 100;
    let raw =
      mode === 'LINEAR_RANGE'
        ? minScore + ratio * (maxScore - minScore)
        : Math.max(minScore, ratio * maxScore);
    raw = Math.max(minScore, Math.min(maxScore, Number(raw.toFixed(decimalPlaces))));
    return { pct, scaledScore: raw, isPassing: raw >= passingScore - 1e-6 };
  });
}

export function OnlineAssessmentBuilder({
  token,
  activityId,
  roleMode,
  initialMode = 'WIZARD',
  inline = false,
  onClose,
  onUpdated,
}: OnlineAssessmentBuilderProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [activityInfo, setActivityInfo] = useState<ByActivityResponse['activity'] | null>(null);
  const [scale, setScale] = useState<ByActivityResponse['scale']>({
    minScore: 1,
    maxScore: 5,
    passingScore: 3,
    decimalPlaces: 2,
  });
  const [assessment, setAssessment] = useState<OnlineAssessmentDto | null>(null);

  const [viewMode, setViewMode] = useState<'WIZARD' | 'RESULTS'>(initialMode);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Paso 1: Reglas
  const [instructions, setInstructions] = useState('');
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<string>('30');
  const [piarExtraTimePct, setPiarExtraTimePct] = useState<number>(25);
  const [maxAttempts, setMaxAttempts] = useState<number>(1);
  const [attemptGradingRule, setAttemptGradingRule] =
    useState<AssessmentAttemptGradingRuleCode>('HIGHEST');
  const [scoreConversionMode, setScoreConversionMode] =
    useState<AssessmentScoreConversionModeCode>('PROPORTIONAL_FLOOR');
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [feedbackMode, setFeedbackMode] = useState<AssessmentFeedbackModeCode>('IMMEDIATE');
  const [autoSyncToGradebook, setAutoSyncToGradebook] = useState(true);

  // Paso 2: Pestañas internas (LIST | FORM nueva/editar pregunta | BANK traer del banco)
  const [step2Tab, setStep2Tab] = useState<'LIST' | 'FORM' | 'BANK'>('LIST');
  const [editingQuestion, setEditingQuestion] = useState<AssessmentQuestionDto | null>(null);
  const [questionDraft, setQuestionDraft] = useState<QuestionEditorValue>(
    buildDefaultQuestionValue(),
  );
  const [bankModalTab, setBankModalTab] = useState<'MANUAL' | 'RANDOM'>('MANUAL');
  const [randomCount, setRandomCount] = useState<number>(5);
  const [randomDifficulty, setRandomDifficulty] = useState<string>('ALL');
  const [randomOnlyAuto, setRandomOnlyAuto] = useState<boolean>(true);

  // Paso 3: Simulador interactivo "Probar como Estudiante"
  const [simAnswers, setSimAnswers] = useState<Record<string, Record<string, unknown>>>({});
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [simulating, setSimulating] = useState(false);

  // Resultados y Revisión Manual
  const [resultsData, setResultsData] = useState<AssessmentResultsResponse | null>(null);
  const [loadingResults, setLoadingResults] = useState(false);
  const [reviewAttempt, setReviewAttempt] = useState<AttemptReviewResponse | null>(null);
  const [manualGrades, setManualGrades] = useState<
    Record<string, { earnedPoints: string; manualFeedback: string }>
  >({});
  const [attemptTeacherFeedback, setAttemptTeacherFeedback] = useState('');

  const hydrateRules = useCallback((a: OnlineAssessmentDto | null, fallbackDueDate: string | null) => {
    if (!a) {
      setClosesAt(toLocalDateTimeInput(fallbackDueDate));
      return;
    }
    setInstructions(a.instructions ?? '');
    setOpensAt(toLocalDateTimeInput(a.opensAt));
    setClosesAt(toLocalDateTimeInput(a.closesAt ?? fallbackDueDate));
    setTimeLimitMinutes(a.timeLimitMinutes !== null ? String(a.timeLimitMinutes) : '');
    setPiarExtraTimePct(a.piarExtraTimePct);
    setMaxAttempts(a.maxAttempts);
    setAttemptGradingRule(a.attemptGradingRule);
    setScoreConversionMode(a.scoreConversionMode);
    setShuffleQuestions(a.shuffleQuestions);
    setShuffleOptions(a.shuffleOptions);
    setFeedbackMode(a.feedbackMode);
    setAutoSyncToGradebook(a.autoSyncToGradebook);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<ByActivityResponse>(
        `/api/assessments/by-activity/${activityId}`,
        { token },
      );
      setActivityInfo(res.activity);
      setScale(res.scale);
      setAssessment(res.assessment);
      hydrateRules(res.assessment, res.activity.dueDate);
      if (res.assessment && initialMode === 'WIZARD' && res.assessment.questions.length > 0 && step === 1) {
        // Mantener paso 1 al abrir por primera vez para que el docente vea el progreso completo
      }
    } catch (err) {
      toast.error(
        'No se pudo cargar la evaluación en línea',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activityId, token, hydrateRules]);

  const loadResults = useCallback(
    async (assessmentId: string) => {
      setLoadingResults(true);
      try {
        const res = await apiFetch<AssessmentResultsResponse>(
          `/api/assessments/${assessmentId}/results`,
          { token },
        );
        setResultsData(res);
      } catch (err) {
        toast.error('No se pudieron cargar los resultados', err instanceof Error ? err.message : '');
      } finally {
        setLoadingResults(false);
      }
    },
    [token, toast],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (viewMode === 'RESULTS' && assessment?.id) {
      void loadResults(assessment.id);
    }
  }, [viewMode, assessment?.id, loadResults]);

  async function saveRules(advanceToStep2 = false) {
    setSaving(true);
    try {
      const parsedMinutes = timeLimitMinutes.trim() ? Number(timeLimitMinutes) : null;
      const saved = await apiFetch<OnlineAssessmentDto>('/api/assessments', {
        method: 'PUT',
        token,
        body: {
          activityId,
          instructions: instructions.trim() || null,
          opensAt: opensAt ? new Date(opensAt).toISOString() : null,
          closesAt: closesAt ? new Date(closesAt).toISOString() : null,
          timeLimitMinutes:
            parsedMinutes !== null && !Number.isNaN(parsedMinutes) && parsedMinutes > 0
              ? parsedMinutes
              : null,
          piarExtraTimePct,
          maxAttempts,
          attemptGradingRule,
          scoreConversionMode,
          shuffleQuestions,
          shuffleOptions,
          feedbackMode,
          autoSyncToGradebook,
        },
      });
      setAssessment(saved);
      toast.success('Reglas guardadas', 'La configuración de la evaluación fue actualizada.');
      onUpdated?.();
      if (advanceToStep2) setStep(2);
    } catch (err) {
      toast.error('No se pudieron guardar las reglas', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  function openNewQuestionTab() {
    setEditingQuestion(null);
    setQuestionDraft(buildDefaultQuestionValue('MULTIPLE_CHOICE_SINGLE'));
    setStep2Tab('FORM');
  }

  function openEditQuestionTab(q: AssessmentQuestionDto) {
    setEditingQuestion(q);
    setQuestionDraft({
      questionType: q.questionType,
      difficulty: 'BASIC',
      promptText: q.promptText,
      imageFileId: q.imageFileId,
      points: q.points,
      explanationText: q.explanationText ?? '',
      saveToBank: false,
      bankScope: 'PERSONAL',
      configJson: q.configJson ?? {},
    });
    setStep2Tab('FORM');
  }

  function handleBackToStep2List() {
    setEditingQuestion(null);
    setStep2Tab('LIST');
  }

  async function handleSaveQuestion(keepCreating = false) {
    if (!assessment) return;
    if (!questionDraft.promptText.trim() || questionDraft.promptText.trim().length < 3) {
      toast.warning('Falta el enunciado', 'Escribe la pregunta antes de guardar.');
      return;
    }

    setSaving(true);
    try {
      const url = editingQuestion
        ? `/api/assessments/${assessment.id}/questions/${editingQuestion.id}`
        : `/api/assessments/${assessment.id}/questions`;
      const updated = await apiFetch<OnlineAssessmentDto>(url, {
        method: editingQuestion ? 'PATCH' : 'POST',
        token,
        body: {
          questionType: questionDraft.questionType,
          difficulty: questionDraft.difficulty,
          promptText: questionDraft.promptText.trim(),
          imageFileId: questionDraft.imageFileId,
          points: questionDraft.points || 10,
          explanationText: questionDraft.explanationText.trim() || null,
          configJson: questionDraft.configJson,
          saveToBank: editingQuestion ? false : questionDraft.saveToBank,
          bankScope: questionDraft.bankScope,
        },
      });
      setAssessment(updated);
      setSimResult(null);
      if (keepCreating && !editingQuestion) {
        const fresh = buildDefaultQuestionValue(questionDraft.questionType);
        setQuestionDraft({
          ...fresh,
          difficulty: questionDraft.difficulty,
          points: questionDraft.points || 10,
          saveToBank: questionDraft.saveToBank,
          bankScope: questionDraft.bankScope,
        });
      } else {
        setEditingQuestion(null);
        setStep2Tab('LIST');
      }
      toast.success(
        editingQuestion ? 'Pregunta actualizada' : 'Pregunta agregada',
        `Total actual: ${updated.questions.length} preguntas (${updated.totalPoints} pts).`,
      );
      onUpdated?.();
    } catch (err) {
      toast.error(
        'No se pudo guardar la pregunta',
        err instanceof Error ? err.message : 'Verifica que tenga al menos una respuesta correcta.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteQuestion(qId: string) {
    if (!assessment) return;
    if (!window.confirm('¿Eliminar esta pregunta de la evaluación?')) return;
    try {
      const updated = await apiFetch<OnlineAssessmentDto>(
        `/api/assessments/${assessment.id}/questions/${qId}`,
        { method: 'DELETE', token },
      );
      setAssessment(updated);
      setSimResult(null);
      toast.info('Pregunta retirada', 'Se recalculó el puntaje total automáticamente.');
      onUpdated?.();
    } catch (err) {
      toast.error('No se pudo eliminar', err instanceof Error ? err.message : '');
    }
  }

  async function handleEqualizePoints() {
    if (!assessment) return;
    setSaving(true);
    try {
      const updated = await apiFetch<OnlineAssessmentDto>(
        `/api/assessments/${assessment.id}/questions/equalize-points`,
        { method: 'POST', token, body: { targetTotalPoints: 100 } },
      );
      setAssessment(updated);
      toast.success('Puntaje repartido', 'Todas las preguntas ahora suman 100 puntos por igual.');
      onUpdated?.();
    } catch (err) {
      toast.error('No se pudo repartir el puntaje', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleAttachManual(questionIds: string[]) {
    if (!assessment) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ addedCount: number; assessment: OnlineAssessmentDto }>(
        `/api/assessments/${assessment.id}/questions/attach-bank`,
        { method: 'POST', token, body: { questionIds } },
      );
      setAssessment(res.assessment);
      setStep2Tab('LIST');
      toast.success(
        `${res.addedCount} pregunta${res.addedCount === 1 ? '' : 's'} importada${res.addedCount === 1 ? '' : 's'}`,
        'Ya forman parte de esta evaluación.',
      );
      onUpdated?.();
    } catch (err) {
      toast.error('No se pudieron importar las preguntas', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleAttachRandom() {
    if (!assessment) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ addedCount: number; assessment: OnlineAssessmentDto }>(
        `/api/assessments/${assessment.id}/questions/attach-bank`,
        {
          method: 'POST',
          token,
          body: {
            randomFilter: {
              count: randomCount,
              ...(randomDifficulty !== 'ALL' ? { difficulty: randomDifficulty } : {}),
              onlyAutoGradable: randomOnlyAuto,
            },
          },
        },
      );
      setAssessment(res.assessment);
      setStep2Tab('LIST');
      toast.success(
        `Sorteo completado (${res.addedCount} preguntas)`,
        'Se trajeron preguntas al azar desde el banco.',
      );
      onUpdated?.();
    } catch (err) {
      toast.error('No se pudieron sortear preguntas', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleSimulate() {
    if (!assessment) return;
    setSimulating(true);
    try {
      const answers = assessment.questions.map((q) => ({
        assessmentQuestionId: q.id,
        answerPayload: simAnswers[q.id] ?? {},
      }));
      const res = await apiFetch<SimulationResult>(
        `/api/assessments/${assessment.id}/preview-simulate`,
        { method: 'POST', token, body: { answers } },
      );
      setSimResult(res);
    } catch (err) {
      toast.error('Error al simular', err instanceof Error ? err.message : '');
    } finally {
      setSimulating(false);
    }
  }

  async function handleChangeStatus(action: 'publish' | 'close') {
    if (!assessment) return;
    setSaving(true);
    try {
      const updated = await apiFetch<OnlineAssessmentDto>(
        `/api/assessments/${assessment.id}/${action}`,
        { method: 'POST', token },
      );
      setAssessment(updated);
      toast.success(
        action === 'publish' ? 'Evaluación publicada' : 'Evaluación cerrada',
        action === 'publish'
          ? 'Tus estudiantes ya pueden visualizarla y responderla en su portal.'
          : 'Se cerró la recepción de nuevos intentos.',
      );
      onUpdated?.();
    } catch (err) {
      toast.error('No se pudo cambiar el estado', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleSyncAllToGradebook() {
    if (!assessment) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ syncedCount: number }>(
        `/api/assessments/${assessment.id}/sync-gradebook`,
        { method: 'POST', token },
      );
      toast.success(
        'Planilla sincronizada',
        `Se sincronizaron ${res.syncedCount} calificaciones hacia la planilla 5D.`,
      );
      await loadResults(assessment.id);
      onUpdated?.();
    } catch (err) {
      toast.error('Error al sincronizar', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function openAttemptReview(attemptId: string) {
    try {
      const res = await apiFetch<AttemptReviewResponse>(
        `/api/assessments/attempts/${attemptId}/review`,
        { token },
      );
      setReviewAttempt(res);
      setAttemptTeacherFeedback(res.attempt.teacherFeedback ?? '');
      const initial: Record<string, { earnedPoints: string; manualFeedback: string }> = {};
      for (const item of res.items) {
        if (item.answer) {
          initial[item.answer.id] = {
            earnedPoints:
              item.answer.earnedPoints !== null ? String(item.answer.earnedPoints) : '',
            manualFeedback: item.answer.manualFeedback ?? '',
          };
        }
      }
      setManualGrades(initial);
    } catch (err) {
      toast.error('No se pudo abrir el intento', err instanceof Error ? err.message : '');
    }
  }

  async function handleSaveManualGrade() {
    if (!reviewAttempt || !assessment) return;
    const grades = Object.entries(manualGrades)
      .filter(([, v]) => v.earnedPoints.trim() !== '' && !Number.isNaN(Number(v.earnedPoints)))
      .map(([answerId, v]) => ({
        answerId,
        earnedPoints: Number(v.earnedPoints),
        manualFeedback: v.manualFeedback.trim() || null,
      }));
    if (grades.length === 0) {
      toast.warning('Ingresa al menos un puntaje', 'Digita el puntaje asignado para guardar.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ scaledScore: number; syncedGradebookScore: number | null }>(
        `/api/assessments/attempts/${reviewAttempt.attempt.id}/grade`,
        {
          method: 'PATCH',
          token,
          body: {
            grades,
            teacherFeedback: attemptTeacherFeedback.trim() || null,
            syncToGradebook: true,
          },
        },
      );
      toast.success(
        'Calificación guardada y sincronizada',
        `Nota final SIEE: ${res.scaledScore.toFixed(scale.decimalPlaces)}`,
      );
      setReviewAttempt(null);
      await loadResults(assessment.id);
      onUpdated?.();
    } catch (err) {
      toast.error('No se pudo calificar el intento', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  const liveConversionRows = previewConversionClient(
    scoreConversionMode,
    scale.minScore,
    scale.maxScore,
    scale.passingScore,
    scale.decimalPlaces,
  );

  return (
    <div
      className={
        inline
          ? 'w-full'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-5'
      }
    >
      <div
        className={
          inline
            ? 'flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-sm'
            : 'flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl'
        }
      >
        {/* Cabecera fija */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-indigo-600" />
              <h2 className="truncate text-base font-extrabold text-slate-900">
                Evaluación en Línea: {activityInfo?.title ?? 'Cargando...'}
              </h2>
              {assessment && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    assessment.status === 'PUBLISHED'
                      ? 'bg-emerald-100 text-emerald-800'
                      : assessment.status === 'CLOSED'
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {ASSESSMENT_STATUS_LABELS[assessment.status]}
                </span>
              )}
            </div>
            {activityInfo && (
              <p className="mt-0.5 text-xs text-slate-500">
                {activityInfo.subjectName} · {activityInfo.gradeLevelName} ({activityInfo.groupCode}) ·{' '}
                {activityInfo.periodName}
                {activityInfo.componentName ? ` · Componente: ${activityInfo.componentName}` : ''}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {assessment && (
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setReviewAttempt(null);
                    setViewMode('WIZARD');
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    viewMode === 'WIZARD'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Constructor (3 pasos)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReviewAttempt(null);
                    setViewMode('RESULTS');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    viewMode === 'RESULTS'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Resultados ({assessment.counts.attempts})
                </button>
              </div>
            )}

            {inline ? (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Volver a Actividades
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {/* Contenido */}
        {loading ? (
          <div className="flex flex-1 items-center justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
          </div>
        ) : viewMode === 'WIZARD' ? (
          <div className={inline ? 'flex flex-col' : 'flex flex-1 flex-col overflow-hidden'}>
            {/* Stepper guiado */}
            <div className="border-b border-slate-200 bg-white px-5 py-3">
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    n: 1 as const,
                    title: '1. Reglas y Escala SIEE',
                    subtitle: 'Tiempo, intentos y nota automática',
                  },
                  {
                    n: 2 as const,
                    title: `2. Preguntas (${assessment?.questions.length ?? 0})`,
                    subtitle: `${assessment?.totalPoints ?? 0} puntos en total`,
                  },
                  {
                    n: 3 as const,
                    title: '3. Probar y Publicar',
                    subtitle: 'Simular vista de estudiante',
                  },
                ].map((s) => {
                  const locked = s.n > 1 && !assessment;
                  const active = step === s.n;
                  return (
                    <button
                      key={s.n}
                      type="button"
                      disabled={locked}
                      onClick={() => {
                        if (s.n !== 2) handleBackToStep2List();
                        setStep(s.n);
                      }}
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition disabled:opacity-45 ${
                        active
                          ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-300'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                          active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {s.n}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">{s.title}</p>
                        <p className="truncate text-[11px] text-slate-500">{s.subtitle}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cuerpo de cada paso */}
            <div className={inline ? 'p-5' : 'flex-1 overflow-y-auto p-5'}>
              {step === 1 && (
                <div className="mx-auto max-w-4xl space-y-5">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Instrucciones y Tiempo de Respuesta
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Estas indicaciones aparecerán al estudiante justo antes de iniciar la prueba.
                    </p>

                    <div className="mt-4 space-y-4">
                      <FormField label="Instrucciones para el estudiante">
                        <textarea
                          rows={2}
                          value={instructions}
                          onChange={(e) => setInstructions(e.target.value)}
                          placeholder="Ej: Lee atentamente cada pregunta. Tienes 30 minutos y la calificación se calcula automáticamente al finalizar."
                          className={fieldInputClass()}
                        />
                      </FormField>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <FormField label="Disponible desde (opcional)">
                          <input
                            type="datetime-local"
                            value={opensAt}
                            onChange={(e) => setOpensAt(e.target.value)}
                            className={fieldInputClass()}
                          />
                        </FormField>
                        <FormField label="Cierra el (opcional)">
                          <input
                            type="datetime-local"
                            value={closesAt}
                            onChange={(e) => setClosesAt(e.target.value)}
                            className={fieldInputClass()}
                          />
                        </FormField>
                        <FormField label="Tiempo límite (minutos)" hint="Vacío = sin límite">
                          <input
                            type="number"
                            min={1}
                            max={300}
                            value={timeLimitMinutes}
                            onChange={(e) => setTimeLimitMinutes(e.target.value)}
                            placeholder="Ej: 30"
                            className={fieldInputClass()}
                          />
                        </FormField>
                        <FormField label="Tiempo extra PIAR" hint="Decreto 1421 automático">
                          <SearchableSelect
                            value={String(piarExtraTimePct)}
                            onChange={(e) => setPiarExtraTimePct(Number(e.target.value))}
                            className={fieldInputClass()}
                          >
                            <option value="0">Sin tiempo adicional (0%)</option>
                            <option value="25">+25% extra (Recomendado)</option>
                            <option value="50">+50% extra</option>
                            <option value="100">+100% (Doble tiempo)</option>
                          </SearchableSelect>
                        </FormField>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Intentos, Conversión Automática SIEE y Retroalimentación
                    </h3>

                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <FormField label="Número de intentos permitidos">
                        <SearchableSelect
                          value={String(maxAttempts)}
                          onChange={(e) => setMaxAttempts(Number(e.target.value))}
                          className={fieldInputClass()}
                        >
                          <option value="1">1 intento único</option>
                          <option value="2">2 intentos</option>
                          <option value="3">3 intentos</option>
                          <option value="5">5 intentos</option>
                        </SearchableSelect>
                      </FormField>

                      <FormField label="Si hay varios intentos, ¿cuál nota cuenta?">
                        <SearchableSelect
                          value={attemptGradingRule}
                          onChange={(e) =>
                            setAttemptGradingRule(
                              e.target.value as AssessmentAttemptGradingRuleCode,
                            )
                          }
                          className={fieldInputClass()}
                        >
                          {(['HIGHEST', 'LATEST', 'AVERAGE'] as const).map((r) => (
                            <option key={r} value={r}>
                              {ASSESSMENT_ATTEMPT_GRADING_RULE_LABELS[r]}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>

                      <FormField label="Cuándo mostrar respuestas correctas">
                        <SearchableSelect
                          value={feedbackMode}
                          onChange={(e) =>
                            setFeedbackMode(e.target.value as AssessmentFeedbackModeCode)
                          }
                          className={fieldInputClass()}
                        >
                          {(['IMMEDIATE', 'AFTER_CLOSE', 'SCORE_ONLY'] as const).map((m) => (
                            <option key={m} value={m}>
                              {ASSESSMENT_FEEDBACK_MODE_LABELS[m]}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                    </div>

                    {/* Modo de conversión SIEE con tabla visual en vivo */}
                    <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
                      <FormField
                        label="Fórmula de conversión de puntaje a nota del colegio (SIEE)"
                        hint={`Escala activa: ${scale.minScore.toFixed(1)} a ${scale.maxScore.toFixed(1)} · Nota mínima aprobatoria: ${scale.passingScore.toFixed(1)}`}
                      >
                        <SearchableSelect
                          value={scoreConversionMode}
                          onChange={(e) =>
                            setScoreConversionMode(
                              e.target.value as AssessmentScoreConversionModeCode,
                            )
                          }
                          className={fieldInputClass()}
                        >
                          {(['PROPORTIONAL_FLOOR', 'LINEAR_RANGE'] as const).map((m) => (
                            <option key={m} value={m}>
                              {ASSESSMENT_SCORE_CONVERSION_MODE_LABELS[m].label}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>

                      <div className="mt-3">
                        <p className="mb-1.5 text-[11px] font-bold text-slate-600">
                          Ejemplo real de nota que obtendrá el estudiante según sus aciertos:
                        </p>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                          {liveConversionRows.map((row) => (
                            <div
                              key={row.pct}
                              className={`rounded-lg border px-2 py-1.5 text-center ${
                                row.isPassing
                                  ? 'border-emerald-200 bg-emerald-50/70'
                                  : 'border-rose-200 bg-rose-50/70'
                              }`}
                            >
                              <div className="text-[10px] font-semibold text-slate-500">
                                {row.pct}% aciertos
                              </div>
                              <div
                                className={`text-sm font-extrabold ${
                                  row.isPassing ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {row.scaledScore.toFixed(scale.decimalPlaces)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Toggles amigables */}
                    <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={shuffleQuestions}
                          onChange={(e) => setShuffleQuestions(e.target.checked)}
                          className="h-4 w-4 rounded accent-indigo-600"
                        />
                        Barajar orden de preguntas
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={shuffleOptions}
                          onChange={(e) => setShuffleOptions(e.target.checked)}
                          className="h-4 w-4 rounded accent-indigo-600"
                        />
                        Barajar opciones A, B, C, D
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2.5 text-xs font-bold text-emerald-800">
                        <input
                          type="checkbox"
                          checked={autoSyncToGradebook}
                          onChange={(e) => setAutoSyncToGradebook(e.target.checked)}
                          className="h-4 w-4 rounded accent-emerald-600"
                        />
                        Enviar nota automático a planilla
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {step === 2 && assessment && (
                <div className="mx-auto max-w-5xl space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  {/* Encabezado resumen de preguntas */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-extrabold text-slate-900">
                        Preguntas de la Evaluación ({assessment.questions.length})
                      </p>
                      <p className="text-xs text-slate-500">
                        Puntaje acumulado: <strong>{assessment.totalPoints} pts</strong>. Al enviar,
                        el sistema convierte automáticamente a la escala {scale.minScore}–
                        {scale.maxScore}.
                      </p>
                    </div>
                    {assessment.questions.length > 0 && step2Tab === 'LIST' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleEqualizePoints()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        <Scale className="h-3.5 w-3.5" />
                        Repartir 100 pts por igual
                      </button>
                    )}
                  </div>

                  {/* Pestañas internas del Paso 2 (sin modales apilados) */}
                  <FormTabs
                    activeTab={step2Tab}
                    onChange={(id) => {
                      const next = id as 'LIST' | 'FORM' | 'BANK';
                      if (next === 'FORM') {
                        if (!editingQuestion) openNewQuestionTab();
                        else setStep2Tab('FORM');
                      } else if (next === 'BANK') {
                        setEditingQuestion(null);
                        setStep2Tab('BANK');
                      } else {
                        handleBackToStep2List();
                      }
                    }}
                    tabs={[
                      {
                        id: 'LIST',
                        label: 'Listado de Preguntas',
                        icon: List,
                        badgeCount: assessment.questions.length,
                      },
                      {
                        id: 'FORM',
                        label: editingQuestion ? 'Editando Pregunta' : 'Nueva Pregunta',
                        icon: editingQuestion ? Pencil : Plus,
                      },
                      {
                        id: 'BANK',
                        label: 'Traer del Banco',
                        icon: BookOpen,
                      },
                    ]}
                  />

                  {/* Sub-pestaña LISTADO */}
                  {step2Tab === 'LIST' && (
                    <>
                      {assessment.questions.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-10 text-center">
                          <Sparkles className="mx-auto h-8 w-8 text-indigo-400" />
                          <p className="mt-2 text-sm font-bold text-slate-800">
                            Esta evaluación aún no tiene preguntas
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Crea preguntas nuevas en la pestaña &quot;Nueva Pregunta&quot; o tráelas
                            desde el Banco de Preguntas.
                          </p>
                          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={openNewQuestionTab}
                              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm"
                              style={{ backgroundColor: 'var(--brand-primary)' }}
                            >
                              <Plus className="h-4 w-4" />
                              Agregar primera pregunta
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setBankModalTab('RANDOM');
                                setStep2Tab('BANK');
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Shuffle className="h-4 w-4" />
                              Sortear del Banco
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {assessment.questions.map((q, idx) => {
                            const meta = QUESTION_TYPE_MAP.get(q.questionType);
                            return (
                              <div
                                key={q.id}
                                className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/40 p-4 shadow-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-[11px] font-extrabold text-white">
                                      {idx + 1}
                                    </span>
                                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                      {meta?.label ?? q.questionType}
                                    </span>
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                        meta?.isAutoGradable
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : 'bg-amber-50 text-amber-800'
                                      }`}
                                    >
                                      {meta?.isAutoGradable ? 'Autocalificable' : 'Revisión manual'}
                                    </span>
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                      {q.points} pts
                                    </span>
                                  </div>
                                  <p className="mt-2 whitespace-pre-wrap text-sm font-semibold text-slate-900">
                                    {q.promptText}
                                  </p>
                                </div>

                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditQuestionTab(q)}
                                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                                    title="Editar"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteQuestion(q.id)}
                                    className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                                    title="Eliminar"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  {/* Sub-pestaña FORMULARIO: CREAR / EDITAR PREGUNTA A ANCHO COMPLETO */}
                  {step2Tab === 'FORM' && (
                    <div className="space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">
                            {editingQuestion
                              ? 'Editando Pregunta de la Evaluación'
                              : 'Nueva Pregunta en la Evaluación'}
                          </h3>
                          <p className="text-xs text-slate-500">
                            Configura el tipo, enunciado y clave de respuesta correcta con comodidad.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleBackToStep2List}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          Volver al listado
                        </button>
                      </div>

                      <QuestionEditorForm
                        token={token}
                        value={questionDraft}
                        onChange={setQuestionDraft}
                        showBankSaveToggle={!editingQuestion}
                        showPointsField
                      />

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                        <button
                          type="button"
                          onClick={handleBackToStep2List}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancelar
                        </button>
                        <div className="flex flex-wrap items-center gap-2">
                          {!editingQuestion && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleSaveQuestion(true)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                            >
                              {saving ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Plus className="h-3.5 w-3.5" />
                              )}
                              Guardar y agregar otra
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleSaveQuestion(false)}
                            className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50"
                            style={{ backgroundColor: 'var(--brand-primary)' }}
                          >
                            {saving ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Save className="h-3.5 w-3.5" />
                            )}
                            {editingQuestion ? 'Guardar cambios' : 'Agregar pregunta'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Sub-pestaña TRAER DEL BANCO (MANUAL O ALEATORIO) */}
                  {step2Tab === 'BANK' && activityInfo && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">
                            Importar Preguntas desde el Banco ({activityInfo.subjectName})
                          </h3>
                          <div className="mt-2 inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                            <button
                              type="button"
                              onClick={() => setBankModalTab('MANUAL')}
                              className={`rounded-lg px-3 py-1 text-xs font-bold ${
                                bankModalTab === 'MANUAL'
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600'
                              }`}
                            >
                              Seleccionar manualmente
                            </button>
                            <button
                              type="button"
                              onClick={() => setBankModalTab('RANDOM')}
                              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-bold ${
                                bankModalTab === 'RANDOM'
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600'
                              }`}
                            >
                              <Shuffle className="h-3 w-3" />
                              Sorteo aleatorio rápido
                            </button>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleBackToStep2List}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          Volver al listado
                        </button>
                      </div>

                      {bankModalTab === 'MANUAL' ? (
                        <QuestionBankManager
                          token={token}
                          roleMode={roleMode}
                          pickerMode
                          fixedSubjectId={activityInfo.subjectId}
                          excludeIds={assessment.questions
                            .map((q) => q.sourceQuestionId)
                            .filter((x): x is string => Boolean(x))}
                          onConfirmSelection={(ids) => void handleAttachManual(ids)}
                          onCancelPicker={handleBackToStep2List}
                        />
                      ) : (
                        <div className="mx-auto max-w-lg space-y-4 py-4">
                          <p className="text-xs text-slate-600">
                            El sistema seleccionará automáticamente preguntas disponibles del banco
                            de <strong>{activityInfo.subjectName}</strong> sin repetir las que ya
                            están en la evaluación.
                          </p>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <FormField label="¿Cuántas preguntas traer?">
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={randomCount}
                                onChange={(e) =>
                                  setRandomCount(Math.max(1, Number(e.target.value) || 1))
                                }
                                className={fieldInputClass()}
                              />
                            </FormField>
                            <FormField label="Nivel de dificultad">
                              <SearchableSelect
                                value={randomDifficulty}
                                onChange={(e) => setRandomDifficulty(e.target.value)}
                                className={fieldInputClass()}
                              >
                                <option value="ALL">Cualquier dificultad</option>
                                {QUESTION_DIFFICULTIES.map((d) => (
                                  <option key={d} value={d}>
                                    {QUESTION_DIFFICULTY_LABELS[d]}
                                  </option>
                                ))}
                              </SearchableSelect>
                            </FormField>
                          </div>
                          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 p-3 text-xs font-semibold text-slate-700">
                            <input
                              type="checkbox"
                              checked={randomOnlyAuto}
                              onChange={(e) => setRandomOnlyAuto(e.target.checked)}
                              className="h-4 w-4 rounded accent-indigo-600"
                            />
                            Incluir solo preguntas con calificación automática (excluir ensayos
                            abiertos)
                          </label>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleAttachRandom()}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-sm disabled:opacity-50"
                            style={{ backgroundColor: 'var(--brand-primary)' }}
                          >
                            {saving ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Shuffle className="h-4 w-4" />
                            )}
                            Sortear y Agregar Preguntas
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {step === 3 && assessment && (
                <div className="mx-auto max-w-4xl space-y-5">
                  {/* Panel de estado y publicación */}
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Revisión Final y Publicación
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Prueba cómo responderán tus estudiantes (no guarda notas reales) y cuando
                        estés listo, haz clic en <strong>Publicar Evaluación</strong>.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-semibold text-slate-600">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1">
                          <ClipboardCheck className="h-3.5 w-3.5 text-indigo-600" />
                          {assessment.questions.length} preguntas ({assessment.totalPoints} pts)
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1">
                          <Clock className="h-3.5 w-3.5 text-indigo-600" />
                          {assessment.timeLimitMinutes
                            ? `${assessment.timeLimitMinutes} min (+${assessment.piarExtraTimePct}% PIAR)`
                            : 'Sin límite de tiempo'}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1">
                          <Award className="h-3.5 w-3.5 text-emerald-600" />
                          {assessment.maxAttempts} intento{assessment.maxAttempts > 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {assessment.status !== 'PUBLISHED' ? (
                        <button
                          type="button"
                          disabled={saving || assessment.questions.length === 0}
                          onClick={() => void handleChangeStatus('publish')}
                          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <Send className="h-4 w-4" />
                          Publicar para Estudiantes
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleChangeStatus('close')}
                          className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                        >
                          <Lock className="h-4 w-4" />
                          Cerrar Evaluación
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Simulador interactivo "Probar como Estudiante" */}
                  <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <Eye className="h-4 w-4 text-indigo-600" />
                        <h4 className="text-sm font-extrabold text-slate-900">
                          Simulador: Probar como Estudiante
                        </h4>
                      </div>
                      <button
                        type="button"
                        disabled={simulating || assessment.questions.length === 0}
                        onClick={() => void handleSimulate()}
                        className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        {simulating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        Simular Calificación Automática
                      </button>
                    </div>

                    {simResult && (
                      <div
                        className={`mt-4 rounded-xl border p-4 ${
                          simResult.isPassing
                            ? 'border-emerald-200 bg-emerald-50/70'
                            : 'border-rose-200 bg-rose-50/70'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                              Resultado Simulado (sin guardar)
                            </p>
                            <p className="mt-0.5 text-lg font-extrabold text-slate-900">
                              Nota SIEE: {simResult.scaledScore.toFixed(scale.decimalPlaces)} /{' '}
                              {scale.maxScore.toFixed(scale.decimalPlaces)} ({simResult.percentageScore}%)
                            </p>
                            <p className="text-xs text-slate-600">
                              Puntos obtenidos: {simResult.earnedPoints} / {simResult.maxPoints}
                              {simResult.hasOpenEssay
                                ? ' · Contiene pregunta(s) abierta(s) de calificación docente.'
                                : ''}
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                              simResult.isPassing
                                ? 'bg-emerald-600 text-white'
                                : 'bg-rose-600 text-white'
                            }`}
                          >
                            {simResult.isPassing ? 'Aprobado' : 'Bajo (No aprobado)'}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="mt-4 space-y-4">
                      {assessment.questions.map((q, idx) => {
                        const ans = simAnswers[q.id] ?? {};
                        const simItem = simResult?.breakdown.find((b) => b.questionId === q.id);
                        return (
                          <div
                            key={q.id}
                            className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-bold text-slate-900">
                                {idx + 1}. {q.promptText}{' '}
                                <span className="font-semibold text-slate-400">
                                  ({q.points} pts)
                                </span>
                              </p>
                              {simItem && (
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    !simItem.autoGraded
                                      ? 'bg-amber-100 text-amber-800'
                                      : simItem.isCorrect
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-rose-100 text-rose-700'
                                  }`}
                                >
                                  {!simItem.autoGraded
                                    ? 'Revisión manual'
                                    : `${simItem.earnedPoints ?? 0} / ${simItem.maxPoints} pts`}
                                </span>
                              )}
                            </div>

                            <div className="mt-3">
                              {q.questionType === 'MULTIPLE_CHOICE_SINGLE' && (
                                <div className="space-y-1.5">
                                  {(q.configJson.options ?? []).map((opt) => (
                                    <label
                                      key={opt.id}
                                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 hover:bg-indigo-50/40"
                                    >
                                      <input
                                        type="radio"
                                        name={`sim_${q.id}`}
                                        checked={ans.selectedOptionId === opt.id}
                                        onChange={() =>
                                          setSimAnswers((p) => ({
                                            ...p,
                                            [q.id]: { selectedOptionId: opt.id },
                                          }))
                                        }
                                        className="accent-indigo-600"
                                      />
                                      <span>{opt.text}</span>
                                    </label>
                                  ))}
                                </div>
                              )}

                              {q.questionType === 'MULTIPLE_CHOICE_MULTI' && (
                                <div className="space-y-1.5">
                                  {(q.configJson.options ?? []).map((opt) => {
                                    const current = Array.isArray(ans.selectedOptionIds)
                                      ? (ans.selectedOptionIds as string[])
                                      : [];
                                    const checked = current.includes(opt.id);
                                    return (
                                      <label
                                        key={opt.id}
                                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => {
                                            const next = checked
                                              ? current.filter((x) => x !== opt.id)
                                              : [...current, opt.id];
                                            setSimAnswers((p) => ({
                                              ...p,
                                              [q.id]: { selectedOptionIds: next },
                                            }));
                                          }}
                                          className="accent-indigo-600"
                                        />
                                        <span>{opt.text}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              )}

                              {q.questionType === 'TRUE_FALSE' && (
                                <div className="flex gap-2">
                                  {[true, false].map((val) => (
                                    <button
                                      key={String(val)}
                                      type="button"
                                      onClick={() =>
                                        setSimAnswers((p) => ({ ...p, [q.id]: { value: val } }))
                                      }
                                      className={`rounded-lg border px-4 py-1.5 text-xs font-bold ${
                                        ans.value === val
                                          ? 'border-indigo-500 bg-indigo-600 text-white'
                                          : 'border-slate-200 bg-white text-slate-700'
                                      }`}
                                    >
                                      {val ? 'Verdadero' : 'Falso'}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {(q.questionType === 'SHORT_ANSWER' ||
                                q.questionType === 'OPEN_ESSAY') && (
                                <textarea
                                  rows={q.questionType === 'OPEN_ESSAY' ? 3 : 1}
                                  value={typeof ans.text === 'string' ? ans.text : ''}
                                  onChange={(e) =>
                                    setSimAnswers((p) => ({ ...p, [q.id]: { text: e.target.value } }))
                                  }
                                  placeholder="Escribe una respuesta de prueba..."
                                  className={fieldInputClass()}
                                />
                              )}

                              {q.questionType === 'MATCHING' && (
                                <div className="space-y-2">
                                  {(q.configJson.pairs ?? []).map((pair) => {
                                    const matchesMap =
                                      ((ans.matches ?? ans.pairs) as Record<string, string> | undefined) ?? {};
                                    return (
                                      <div
                                        key={pair.id}
                                        className="grid grid-cols-1 items-center gap-2 sm:grid-cols-2"
                                      >
                                        <span className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 border border-slate-200">
                                          {pair.leftText}
                                        </span>
                                        <SearchableSelect
                                          value={matchesMap[pair.id] ?? ''}
                                          onChange={(e) =>
                                            setSimAnswers((p) => ({
                                              ...p,
                                              [q.id]: {
                                                matches: { ...matchesMap, [pair.id]: e.target.value },
                                              },
                                            }))
                                          }
                                          className={fieldInputClass()}
                                        >
                                          <option value="">Emparejar con...</option>
                                          {(q.configJson.pairs ?? []).map((optP) => (
                                            <option key={optP.id} value={optP.rightText}>
                                              {optP.rightText}
                                            </option>
                                          ))}
                                        </SearchableSelect>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {q.questionType === 'FILL_BLANKS' && (
                                <div className="space-y-2">
                                  <p className="text-xs text-slate-600">
                                    Plantilla: {(q.configJson.templateText ?? '').replace(/\[[^\]]+\]/g, '______')}
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    {Array.from(
                                      (q.configJson.templateText ?? '').matchAll(/\[[^\]]+\]/g),
                                    ).map((_, bIdx) => {
                                      const values = Array.isArray(ans.values ?? ans.blanks)
                                        ? [...((ans.values ?? ans.blanks) as string[])]
                                        : [];
                                      return (
                                        <input
                                          key={bIdx}
                                          type="text"
                                          value={values[bIdx] ?? ''}
                                          onChange={(e) => {
                                            values[bIdx] = e.target.value;
                                            setSimAnswers((p) => ({
                                              ...p,
                                              [q.id]: { values },
                                            }));
                                          }}
                                          placeholder={`Espacio #${bIdx + 1}`}
                                          className="w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                        />
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer de navegación del Wizard */}
            <div className="flex items-center justify-between border-t border-slate-200 bg-white px-5 py-3">
              <div>
                {step > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      handleBackToStep2List();
                      setStep((s) => (s === 3 ? 2 : 1));
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Paso anterior
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {step === 1 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveRules(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Guardar y continuar a Preguntas
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                {step === 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      handleBackToStep2List();
                      setStep(3);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white shadow-sm"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    Ir a Probar y Publicar
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                {step === 3 && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Finalizar y volver a Planilla
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Vista de Resultados y Revisión Manual */
          <div className={inline ? 'p-5' : 'flex-1 overflow-y-auto p-5'}>
            {reviewAttempt ? (
              <div className="mx-auto max-w-5xl space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Revisión de Intento #{reviewAttempt.attempt.attemptNumber} ·{' '}
                      {reviewAttempt.student.fullName}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Nota actual:{' '}
                      {reviewAttempt.attempt.scaledScore !== null
                        ? reviewAttempt.attempt.scaledScore.toFixed(scale.decimalPlaces)
                        : 'Pendiente'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReviewAttempt(null)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Volver a Resultados
                  </button>
                </div>

                <div className="space-y-3">
                  {reviewAttempt.items.map((item) => {
                    const ans = item.answer;
                    const draft = ans ? manualGrades[ans.id] : null;
                    return (
                      <div
                        key={item.questionId}
                        className={`rounded-xl border p-4 ${
                          ans && !ans.autoGraded && ans.earnedPoints === null
                            ? 'border-amber-300 bg-amber-50/40'
                            : 'border-slate-200 bg-slate-50/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900">
                            {item.orderIndex}. {item.promptText}
                          </p>
                          <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                            Máx: {item.points} pts
                          </span>
                        </div>
                        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700">
                          <span className="font-semibold text-slate-500">
                            Respuesta estudiante:{' '}
                          </span>
                          {ans ? (
                            <span className="whitespace-pre-wrap">
                              {typeof ans.answerPayload?.text === 'string'
                                ? ans.answerPayload.text
                                : JSON.stringify(ans.answerPayload)}
                            </span>
                          ) : (
                            <span className="italic text-slate-400">Sin respuesta</span>
                          )}
                        </div>

                        {ans && draft && (
                          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <FormField label={`Puntaje (0 a ${item.points})`}>
                              <input
                                type="number"
                                step="0.5"
                                min={0}
                                max={item.points}
                                value={draft.earnedPoints}
                                onChange={(e) =>
                                  setManualGrades((p) => ({
                                    ...p,
                                    [ans.id]: { ...draft, earnedPoints: e.target.value },
                                  }))
                                }
                                className={fieldInputClass()}
                              />
                            </FormField>
                            <div className="sm:col-span-2">
                              <FormField label="Comentario para el estudiante (opcional)">
                                <input
                                  type="text"
                                  value={draft.manualFeedback}
                                  onChange={(e) =>
                                    setManualGrades((p) => ({
                                      ...p,
                                      [ans.id]: { ...draft, manualFeedback: e.target.value },
                                    }))
                                  }
                                  placeholder="Ej: Excelente argumentación..."
                                  className={fieldInputClass()}
                                />
                              </FormField>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <FormField label="Retroalimentación general del docente">
                    <textarea
                      rows={2}
                      value={attemptTeacherFeedback}
                      onChange={(e) => setAttemptTeacherFeedback(e.target.value)}
                      placeholder="Mensaje opcional para el estudiante..."
                      className={fieldInputClass()}
                    />
                  </FormField>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setReviewAttempt(null)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveManualGrade()}
                    className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    Guardar Revisión y Sincronizar Planilla
                  </button>
                </div>
              </div>
            ) : loadingResults || !resultsData ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
              </div>
            ) : (
              <div className="space-y-5">
                {/* KPIs */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-[11px] font-semibold text-slate-500">Participación</p>
                    <p className="mt-1 text-xl font-extrabold text-slate-900">
                      {resultsData.summary.participatedCount} / {resultsData.summary.totalStudents}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-[11px] font-semibold text-slate-500">Calificados</p>
                    <p className="mt-1 text-xl font-extrabold text-indigo-700">
                      {resultsData.summary.gradedCount}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
                    <p className="text-[11px] font-semibold text-amber-800">
                      Pendientes revisión abierta
                    </p>
                    <p className="mt-1 text-xl font-extrabold text-amber-900">
                      {resultsData.summary.pendingManualReviewCount}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
                    <p className="text-[11px] font-semibold text-emerald-700">Aprobados</p>
                    <p className="mt-1 text-xl font-extrabold text-emerald-800">
                      {resultsData.summary.passingCount}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-[11px] font-semibold text-slate-500">Promedio Grupo</p>
                    <p className="mt-1 text-xl font-extrabold text-slate-900">
                      {resultsData.summary.averageScore !== null
                        ? resultsData.summary.averageScore.toFixed(scale.decimalPlaces)
                        : '—'}
                    </p>
                  </div>
                </div>

                {/* Acción de sincronización masiva */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <Users className="h-4 w-4 text-indigo-600" />
                    Las calificaciones automáticas se sincronizan a la planilla 5D al finalizar cada
                    intento.
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSyncAllToGradebook()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${saving ? 'animate-spin' : ''}`} />
                    Re-sincronizar todas a Planilla 5D
                  </button>
                </div>

                {/* Tabla de resultados por estudiante */}
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-3">Estudiante</th>
                          <th className="px-3 py-3 text-center">Intentos</th>
                          <th className="px-3 py-3 text-center">Estado</th>
                          <th className="px-3 py-3 text-center">Nota Evaluación</th>
                          <th className="px-3 py-3 text-center">En Planilla 5D</th>
                          <th className="px-4 py-3 text-right">Revisión</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {resultsData.studentRows.map((row) => (
                          <tr key={row.enrollmentId} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-slate-900">
                                  {row.student.fullName}
                                </span>
                                {row.student.hasPiar && (
                                  <span className="rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">
                                    PIAR
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {row.student.studentCode}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold text-slate-700">
                              {row.attemptsCount} / {resultsData.assessment.maxAttempts}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {row.hasPendingManualReview ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                  <AlertCircle className="h-3 w-3" />
                                  Por revisar abierta
                                </span>
                              ) : row.latestAttempt?.status === 'IN_PROGRESS' ? (
                                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                                  En progreso
                                </span>
                              ) : row.officialAssessmentScore !== null ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Calificado
                                </span>
                              ) : (
                                <span className="text-slate-400">Sin presentar</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center font-extrabold text-slate-900">
                              {row.officialAssessmentScore !== null
                                ? row.officialAssessmentScore.toFixed(scale.decimalPlaces)
                                : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center font-bold text-indigo-700">
                              {row.gradebookScore !== null
                                ? row.gradebookScore.toFixed(scale.decimalPlaces)
                                : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {row.latestAttempt && (
                                <button
                                  type="button"
                                  onClick={() => void openAttemptReview(row.latestAttempt!.id)}
                                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                                >
                                  {row.hasPendingManualReview ? 'Calificar abierta' : 'Ver respuestas'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Estadística por pregunta */}
                {resultsData.questionStats.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                      Desempeño por Pregunta (Tasa de acierto)
                    </h4>
                    <div className="mt-3 space-y-2.5">
                      {resultsData.questionStats.map((qs) => (
                        <div key={qs.questionId} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-semibold text-slate-800">
                              #{qs.orderIndex} · {qs.promptText}
                            </span>
                            <span className="shrink-0 font-bold text-slate-700">
                              {qs.accuracyPct !== null
                                ? `${qs.accuracyPct}% acierto (${qs.correctCount}/${qs.responsesCount})`
                                : 'Sin respuestas'}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${qs.accuracyPct ?? 0}%`,
                                backgroundColor:
                                  (qs.accuracyPct ?? 0) >= 60 ? '#10b981' : '#f59e0b',
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
