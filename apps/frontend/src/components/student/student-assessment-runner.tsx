'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Loader2,
  Send,
  XCircle,
} from 'lucide-react';
import type { QuestionTypeCode } from '@cincod/shared-types';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiDownloadBlob, apiFetch } from '@/lib/api';

interface StudentQuestionItem {
  id: string;
  orderIndex: number;
  points: number;
  questionType: QuestionTypeCode;
  promptText: string;
  imageFileId: string | null;
  studentConfig: {
    options?: Array<{ id: string; text: string }>;
    leftItems?: Array<{ id: string; text: string }>;
    rightOptions?: string[];
    segments?: string[];
    blanksCount?: number;
    maxWords?: number | null;
  };
  savedAnswer: Record<string, unknown> | null;
  feedback: {
    isCorrect: boolean | null;
    earnedPoints: number | null;
    maxPoints: number;
    autoGraded: boolean;
    explanationText: string | null;
    manualFeedback: string | null;
    correctReference: Record<string, unknown> | null;
  } | null;
}

export interface StudentAttemptPayload {
  attempt: {
    id: string;
    attemptNumber: number;
    maxAttempts: number;
    status: string;
    startedAt: string;
    expiresAt: string | null;
    remainingSeconds: number | null;
    submittedAt: string | null;
    earnedPoints: number | null;
    maxPoints: number | null;
    percentageScore: number | null;
    scaledScore: number | null;
    isPassing: boolean | null;
    hasPendingManualReview: boolean;
    teacherFeedback: string | null;
    canShowDetailedFeedback: boolean;
    feedbackMode: string;
  };
  assessment: {
    id: string;
    title: string;
    description: string | null;
    instructions: string | null;
  };
  scale: {
    minScore: number;
    maxScore: number;
    passingScore: number;
    decimalPlaces: number;
  };
  questions: StudentQuestionItem[];
}

interface StudentAssessmentRunnerProps {
  token: string;
  assessmentId?: string;
  attemptId?: string;
  hasPiarExtraTime?: boolean;
  onExit: () => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function isAnswerFilled(type: QuestionTypeCode, payload: Record<string, unknown> | undefined): boolean {
  if (!payload) return false;
  if (type === 'MULTIPLE_CHOICE_SINGLE') return typeof payload.selectedOptionId === 'string' && payload.selectedOptionId.length > 0;
  if (type === 'MULTIPLE_CHOICE_MULTI') return Array.isArray(payload.selectedOptionIds) && payload.selectedOptionIds.length > 0;
  if (type === 'TRUE_FALSE') return typeof payload.value === 'boolean';
  if (type === 'SHORT_ANSWER' || type === 'OPEN_ESSAY') return typeof payload.text === 'string' && payload.text.trim().length > 0;
  if (type === 'MATCHING') {
    const matches = (payload.matches ?? payload.pairs) as Record<string, string> | undefined;
    return Boolean(matches && Object.values(matches).some((v) => v && v.trim().length > 0));
  }
  if (type === 'FILL_BLANKS') {
    const values = (payload.values ?? payload.blanks) as string[] | undefined;
    return Boolean(values && values.some((b) => b && b.trim().length > 0));
  }
  return false;
}

function AuthenticatedQuestionImage({ token, fileId }: { token: string; fileId: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    apiDownloadBlob(`/api/grading/files/${fileId}`, { token })
      .then((res) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(res.blob);
        setUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [token, fileId]);

  if (!url) return null;
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Imagen de la pregunta" className="mx-auto max-h-72 rounded-lg object-contain" />
    </div>
  );
}

export function StudentAssessmentRunner({
  token,
  assessmentId,
  attemptId,
  hasPiarExtraTime = false,
  onExit,
}: StudentAssessmentRunnerProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<StudentAttemptPayload | null>(null);
  const [answers, setAnswers] = useState<Record<string, Record<string, unknown>>>({});
  const [activeIndex, setActiveIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const autosaveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const autoSubmittedRef = useRef(false);

  const hydratePayload = useCallback((payload: StudentAttemptPayload) => {
    setData(payload);
    setRemainingSeconds(payload.attempt.remainingSeconds);
    const map: Record<string, Record<string, unknown>> = {};
    for (const q of payload.questions) {
      if (q.savedAnswer && typeof q.savedAnswer === 'object') {
        map[q.id] = q.savedAnswer;
      }
    }
    setAnswers(map);
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      setLoading(true);
      try {
        const res = attemptId
          ? await apiFetch<StudentAttemptPayload>(`/api/student-portal/attempts/${attemptId}`, {
              token,
            })
          : await apiFetch<StudentAttemptPayload>(
              `/api/student-portal/assessments/${assessmentId}/attempts/start`,
              { method: 'POST', token },
            );
        if (active) hydratePayload(res);
      } catch (err) {
        if (active) {
          toast.error(
            'No se pudo abrir la evaluación',
            err instanceof Error ? err.message : '',
          );
          onExit();
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
      Object.values(autosaveTimers.current).forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assessmentId, attemptId, token]);

  const submitFinal = useCallback(
    async (isTimeout = false) => {
      if (!data || submitting) return;
      setSubmitting(true);
      setConfirmOpen(false);
      try {
        const answersList = data.questions.map((q) => ({
          assessmentQuestionId: q.id,
          answerPayload: answers[q.id] ?? {},
        }));
        const res = await apiFetch<StudentAttemptPayload>(
          `/api/student-portal/attempts/${data.attempt.id}/submit`,
          {
            method: 'POST',
            token,
            body: { answers: answersList },
          },
        );
        hydratePayload(res);
        toast.success(
          isTimeout ? 'Tiempo finalizado: evaluación enviada' : 'Evaluación enviada y calificada',
          res.attempt.hasPendingManualReview
            ? 'Las preguntas automáticas fueron calificadas; tu docente revisará las preguntas abiertas.'
            : res.attempt.scaledScore !== null
              ? `Tu calificación automática es ${res.attempt.scaledScore.toFixed(res.scale.decimalPlaces)}.`
              : 'Tus respuestas fueron registradas.',
        );
      } catch (err) {
        toast.error(
          'No se pudo enviar la evaluación',
          err instanceof Error ? err.message : '',
        );
      } finally {
        setSubmitting(false);
      }
    },
    [data, submitting, answers, token, hydratePayload, toast],
  );

  // Temporizador sincronizado con servidor
  useEffect(() => {
    if (!data || data.attempt.status !== 'IN_PROGRESS' || remainingSeconds === null) return;
    if (remainingSeconds <= 0) {
      if (!autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void submitFinal(true);
      }
      return;
    }
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
    }, 1000);
    return () => clearInterval(timer);
  }, [data, remainingSeconds, submitFinal]);

  function handleAnswerChange(questionId: string, nextPayload: Record<string, unknown>) {
    if (!data || data.attempt.status !== 'IN_PROGRESS') return;
    setAnswers((prev) => ({ ...prev, [questionId]: nextPayload }));

    if (autosaveTimers.current[questionId]) {
      clearTimeout(autosaveTimers.current[questionId]);
    }
    autosaveTimers.current[questionId] = setTimeout(async () => {
      setSavingAnswer(true);
      try {
        await apiFetch(`/api/student-portal/attempts/${data.attempt.id}/answers`, {
          method: 'PATCH',
          token,
          body: {
            assessmentQuestionId: questionId,
            answerPayload: nextPayload,
          },
        });
        const now = new Date();
        setLastSavedAt(
          `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`,
        );
      } catch {
        // Silencioso; al enviar final se envían todas las respuestas locales
      } finally {
        setSavingAnswer(false);
      }
    }, 550);
  }

  if (loading || !data) {
    return (
      <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 shadow-sm">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="mt-3 text-xs font-semibold text-slate-500">
          Preparando tu evaluación en línea...
        </p>
      </div>
    );
  }

  const isInProgress = data.attempt.status === 'IN_PROGRESS';
  const currentQuestion = data.questions[activeIndex] ?? data.questions[0];
  const answeredCount = data.questions.filter((q) =>
    isAnswerFilled(q.questionType, answers[q.id]),
  ).length;
  const unansweredCount = data.questions.length - answeredCount;
  const isUrgentClock = remainingSeconds !== null && remainingSeconds <= 180;

  // =========================================================================
  // VISTA DE RESULTADO FINALIZADO (CALIFICACIÓN AUTOMÁTICA + RETROALIMENTACIÓN)
  // =========================================================================
  if (!isInProgress) {
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Volver a mis Actividades
          </button>
          <span className="text-xs font-semibold text-slate-500">
            Intento #{data.attempt.attemptNumber} de {data.attempt.maxAttempts}
          </span>
        </div>

        {/* Tarjeta resumen de calificación */}
        <div
          className={`rounded-2xl border p-6 shadow-sm ${
            data.attempt.hasPendingManualReview
              ? 'border-amber-200 bg-amber-50/70'
              : data.attempt.isPassing
                ? 'border-emerald-200 bg-emerald-50/70'
                : 'border-rose-200 bg-rose-50/70'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                {data.assessment.title}
              </p>
              <h1 className="mt-1 text-2xl font-extrabold text-slate-900">
                {data.attempt.hasPendingManualReview
                  ? 'Enviada · Pendiente revisión docente'
                  : data.attempt.scaledScore !== null
                    ? `Calificación: ${data.attempt.scaledScore.toFixed(data.scale.decimalPlaces)} / ${data.scale.maxScore.toFixed(data.scale.decimalPlaces)}`
                    : 'Evaluación completada'}
              </h1>
              <p className="mt-1 text-xs text-slate-600">
                {data.attempt.earnedPoints !== null && data.attempt.maxPoints !== null
                  ? `Puntaje obtenido: ${data.attempt.earnedPoints} / ${data.attempt.maxPoints} pts (${data.attempt.percentageScore ?? 0}%).`
                  : ''}
                {data.attempt.hasPendingManualReview
                  ? ' Contiene preguntas abiertas que serán calificadas por tu docente.'
                  : ' Tu nota ya fue sincronizada automáticamente con la planilla del docente.'}
              </p>
              {data.attempt.teacherFeedback && (
                <div className="mt-3 rounded-xl border border-indigo-200 bg-white/80 p-3 text-xs text-slate-700">
                  <span className="font-bold text-indigo-800">Comentario del docente: </span>
                  {data.attempt.teacherFeedback}
                </div>
              )}
            </div>

            <div className="flex flex-col items-end gap-1.5">
              <div
                className={`flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-md ${
                  data.attempt.hasPendingManualReview
                    ? 'bg-amber-500'
                    : data.attempt.isPassing
                      ? 'bg-emerald-600'
                      : 'bg-rose-600'
                }`}
              >
                <Award className="h-7 w-7" />
              </div>
              <span className="text-[11px] font-bold text-slate-700">
                {data.attempt.hasPendingManualReview
                  ? 'Revisión en curso'
                  : data.attempt.isPassing
                    ? 'Desempeño Aprobatorio'
                    : 'Por debajo de la nota mínima'}
              </span>
            </div>
          </div>
        </div>

        {/* Retroalimentación pregunta por pregunta si feedbackMode lo permite */}
        {data.attempt.canShowDetailedFeedback ? (
          <div className="space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900">
              Revisión Detallada de tus Respuestas
            </h2>
            {data.questions.map((q, idx) => {
              const fb = q.feedback;
              const isOk = fb?.isCorrect === true;
              const isPending = fb && !fb.autoGraded && fb.earnedPoints === null;
              return (
                <div
                  key={q.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-xs font-bold text-slate-900">
                      {idx + 1}. {q.promptText}
                    </p>
                    {fb && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isPending
                            ? 'bg-amber-100 text-amber-800'
                            : isOk
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {isPending ? (
                          'Por revisar'
                        ) : isOk ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" />
                            {fb.earnedPoints} / {fb.maxPoints} pts
                          </>
                        ) : (
                          <>
                            <XCircle className="h-3 w-3" />
                            {fb.earnedPoints ?? 0} / {fb.maxPoints} pts
                          </>
                        )}
                      </span>
                    )}
                  </div>

                  {fb?.explanationText && (
                    <div className="mt-2.5 rounded-xl bg-indigo-50/70 px-3 py-2 text-xs text-indigo-900">
                      <strong>Explicación:</strong> {fb.explanationText}
                    </div>
                  )}
                  {fb?.manualFeedback && (
                    <div className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <strong>Nota del docente:</strong> {fb.manualFeedback}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center text-xs text-slate-600">
            {data.attempt.feedbackMode === 'AFTER_CLOSE'
              ? 'Las respuestas detalladas se habilitarán automáticamente cuando cierre la fecha límite de la evaluación.'
              : 'Tu docente configuró esta evaluación para mostrar únicamente el puntaje final obtenido.'}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // SALA ACTIVA DE EVALUACIÓN (SIN DISTRACCIONES + AUTOGUARDADO + RELOJ)
  // =========================================================================
  const qAns = currentQuestion ? (answers[currentQuestion.id] ?? {}) : {};

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Barra superior con reloj, progreso y estado de autoguardado */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-sm font-extrabold text-slate-900">
              {data.assessment.title}
            </h1>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
              Intento {data.attempt.attemptNumber}/{data.attempt.maxAttempts}
            </span>
            {hasPiarExtraTime && (
              <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                Tiempo PIAR incluido
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-3 text-[11px] text-slate-500">
            <span>
              Respondidas: <strong>{answeredCount}</strong> / {data.questions.length}
            </span>
            <span className="inline-flex items-center gap-1">
              {savingAnswer ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin text-indigo-500" />
                  Guardando...
                </>
              ) : lastSavedAt ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  Guardado {lastSavedAt}
                </>
              ) : (
                'Autoguardado activo'
              )}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {remainingSeconds !== null && (
            <div
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-extrabold tabular-nums ${
                isUrgentClock
                  ? 'animate-pulse border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-800'
              }`}
            >
              <Clock className="h-4 w-4" />
              {formatClock(remainingSeconds)}
            </div>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Entregar Evaluación
          </button>
        </div>
      </div>

      {data.assessment.instructions && (
        <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-2.5 text-xs text-indigo-900">
          <strong>Instrucciones:</strong> {data.assessment.instructions}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        {/* Navegador de preguntas */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-1">
          <p className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
            Preguntas ({answeredCount}/{data.questions.length})
          </p>
          <div className="mt-3 grid grid-cols-5 gap-1.5 sm:grid-cols-8 lg:grid-cols-4">
            {data.questions.map((q, idx) => {
              const filled = isAnswerFilled(q.questionType, answers[q.id]);
              const isCurrent = idx === activeIndex;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`flex h-9 items-center justify-center rounded-xl border text-xs font-extrabold transition ${
                    isCurrent
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                      : filled
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
          <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-sm bg-emerald-100 border border-emerald-300" />
              Respondida
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-sm bg-white border border-slate-300" />
              Sin responder
            </div>
          </div>
        </div>

        {/* Tarjeta de pregunta activa */}
        {currentQuestion && (
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-3">
            <div>
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-extrabold text-indigo-700">
                  Pregunta {activeIndex + 1} de {data.questions.length}
                </span>
                <span className="text-xs font-bold text-slate-500">
                  Valor: {currentQuestion.points} pts
                </span>
              </div>

              <p className="mt-4 whitespace-pre-wrap text-base font-bold leading-relaxed text-slate-900">
                {currentQuestion.promptText}
              </p>

              {currentQuestion.imageFileId && (
                <AuthenticatedQuestionImage token={token} fileId={currentQuestion.imageFileId} />
              )}

              {/* Controles de respuesta según tipo */}
              <div className="mt-5">
                {currentQuestion.questionType === 'MULTIPLE_CHOICE_SINGLE' && (
                  <div className="space-y-2.5">
                    {(currentQuestion.studentConfig.options ?? []).map((opt, oIdx) => {
                      const selected = qAns.selectedOptionId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            handleAnswerChange(currentQuestion.id, { selectedOptionId: opt.id })
                          }
                          className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left text-sm transition ${
                            selected
                              ? 'border-indigo-500 bg-indigo-50 font-bold text-indigo-950 ring-1 ring-indigo-300'
                              : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                              selected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {String.fromCharCode(65 + oIdx)}
                          </span>
                          <span className="flex-1">{opt.text}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {currentQuestion.questionType === 'MULTIPLE_CHOICE_MULTI' && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-indigo-700">
                      Selecciona todas las opciones que consideres correctas:
                    </p>
                    {(currentQuestion.studentConfig.options ?? []).map((opt, oIdx) => {
                      const current = Array.isArray(qAns.selectedOptionIds)
                        ? (qAns.selectedOptionIds as string[])
                        : [];
                      const checked = current.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const next = checked
                              ? current.filter((x) => x !== opt.id)
                              : [...current, opt.id];
                            handleAnswerChange(currentQuestion.id, { selectedOptionIds: next });
                          }}
                          className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left text-sm transition ${
                            checked
                              ? 'border-indigo-500 bg-indigo-50 font-bold text-indigo-950 ring-1 ring-indigo-300'
                              : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-extrabold ${
                              checked
                                ? 'border-indigo-600 bg-indigo-600 text-white'
                                : 'border-slate-300 bg-white text-slate-500'
                            }`}
                          >
                            {checked ? '✓' : String.fromCharCode(65 + oIdx)}
                          </span>
                          <span className="flex-1">{opt.text}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {currentQuestion.questionType === 'TRUE_FALSE' && (
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { val: true, label: 'Verdadero' },
                      { val: false, label: 'Falso' },
                    ].map((opt) => {
                      const selected = qAns.value === opt.val;
                      return (
                        <button
                          key={String(opt.val)}
                          type="button"
                          onClick={() =>
                            handleAnswerChange(currentQuestion.id, { value: opt.val })
                          }
                          className={`rounded-2xl border py-5 text-center text-sm font-extrabold transition ${
                            selected
                              ? 'border-indigo-600 bg-indigo-600 text-white shadow-md'
                              : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {currentQuestion.questionType === 'SHORT_ANSWER' && (
                  <div>
                    <input
                      type="text"
                      value={typeof qAns.text === 'string' ? qAns.text : ''}
                      onChange={(e) =>
                        handleAnswerChange(currentQuestion.id, { text: e.target.value })
                      }
                      placeholder="Escribe tu respuesta corta aquí..."
                      className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                    />
                  </div>
                )}

                {currentQuestion.questionType === 'OPEN_ESSAY' && (
                  <div>
                    <textarea
                      rows={6}
                      value={typeof qAns.text === 'string' ? qAns.text : ''}
                      onChange={(e) =>
                        handleAnswerChange(currentQuestion.id, { text: e.target.value })
                      }
                      placeholder="Escribe aquí tu respuesta desarrollada..."
                      className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                    />
                    {currentQuestion.studentConfig.maxWords && (
                      <p className="mt-1 text-right text-[11px] text-slate-500">
                        Palabras escritas:{' '}
                        {typeof qAns.text === 'string' && qAns.text.trim()
                          ? qAns.text.trim().split(/\s+/).length
                          : 0}{' '}
                        / sugerido máx. {currentQuestion.studentConfig.maxWords}
                      </p>
                    )}
                  </div>
                )}

                {currentQuestion.questionType === 'MATCHING' && (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-600">
                      Relaciona cada concepto de la izquierda con su pareja correcta de la derecha:
                    </p>
                    {(currentQuestion.studentConfig.leftItems ?? []).map((left) => {
                      const currentMatches =
                        ((qAns.matches ?? qAns.pairs) as Record<string, string> | undefined) ?? {};
                      return (
                        <div
                          key={left.id}
                          className="grid grid-cols-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2"
                        >
                          <span className="text-sm font-bold text-slate-900">{left.text}</span>
                          <SearchableSelect
                            value={currentMatches[left.id] ?? ''}
                            onChange={(e) =>
                              handleAnswerChange(currentQuestion.id, {
                                matches: { ...currentMatches, [left.id]: e.target.value },
                              })
                            }
                            searchPlaceholder="Elegir pareja..."
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                          >
                            <option value="">Selecciona la pareja...</option>
                            {(currentQuestion.studentConfig.rightOptions ?? []).map((rText, rIdx) => (
                              <option key={`${rIdx}-${rText}`} value={rText}>
                                {rText}
                              </option>
                            ))}
                          </SearchableSelect>
                        </div>
                      );
                    })}
                  </div>
                )}

                {currentQuestion.questionType === 'FILL_BLANKS' && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 leading-9 text-sm text-slate-900">
                    {(currentQuestion.studentConfig.segments ?? []).map((seg, sIdx, arr) => {
                      const values = Array.isArray(qAns.values ?? qAns.blanks)
                        ? [...((qAns.values ?? qAns.blanks) as string[])]
                        : [];
                      return (
                        <span key={sIdx}>
                          <span>{seg}</span>
                          {sIdx < arr.length - 1 && (
                            <input
                              type="text"
                              value={values[sIdx] ?? ''}
                              onChange={(e) => {
                                const nextValues = [...values];
                                nextValues[sIdx] = e.target.value;
                                handleAnswerChange(currentQuestion.id, { values: nextValues });
                              }}
                              placeholder={`Espacio ${sIdx + 1}`}
                              className="mx-1.5 inline-block w-36 rounded-lg border-2 border-indigo-300 bg-white px-2.5 py-0.5 text-center text-sm font-bold text-indigo-900 focus:border-indigo-600 focus:outline-none"
                            />
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Botones Anterior / Siguiente */}
            <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={activeIndex === 0}
                onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" />
                Anterior
              </button>

              {activeIndex < data.questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setActiveIndex((i) => Math.min(data.questions.length - 1, i + 1))
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white shadow-sm"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  Siguiente
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700"
                >
                  <Send className="h-4 w-4" />
                  Finalizar y Entregar
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal de confirmación antes de enviar */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  ¿Listo para entregar tu evaluación?
                </h3>
                <p className="text-xs text-slate-500">
                  Has respondido {answeredCount} de {data.questions.length} preguntas.
                </p>
              </div>
            </div>

            {unansweredCount > 0 && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                Tienes {unansweredCount} pregunta{unansweredCount === 1 ? '' : 's'} sin responder.
                Puedes volver atrás para completarlas o entregar ahora mismo.
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Seguir revisando
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitFinal(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Sí, Entregar Ahora
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
