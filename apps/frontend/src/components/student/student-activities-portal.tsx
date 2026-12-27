'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Accessibility,
  AlertCircle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  Loader2,
  Play,
  Send,
  Upload,
  X,
} from 'lucide-react';
import {
  ACTIVITY_CATEGORY_LABELS,
  ACTIVITY_DELIVERY_MODE_LABELS,
  type ActivityCategoryCode,
  type ActivityDeliveryModeCode,
} from '@cincod/shared-types';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiDownloadBlob, apiFetch } from '@/lib/api';
import { StudentAssessmentRunner } from './student-assessment-runner';

interface StudentBoardActivity {
  id: string;
  title: string;
  description: string | null;
  evaluationCriteria: string | null;
  piarAdaptationNote: string | null;
  externalResourceUrl: string | null;
  attachmentFile: {
    id: string;
    originalFilename: string;
    detectedMime: string;
    sizeBytes: number;
  } | null;
  activityCategory: ActivityCategoryCode;
  deliveryMode: ActivityDeliveryModeCode;
  isPeriodExam: boolean;
  availableFrom: string | null;
  dueDate: string | null;
  allowLateSubmission: boolean;
  studentStatus:
    | 'GRADED'
    | 'IN_PROGRESS'
    | 'PENDING_REVIEW'
    | 'SUBMITTED'
    | 'OVERDUE'
    | 'AVAILABLE';
  subject: { id: string; code: string; name: string };
  teacherName: string;
  component: {
    id: string;
    code: string;
    name: string;
    weightPct: number;
    isPeriodExam: boolean;
    colorHex: string | null;
  } | null;
  linkedPerformances: Array<{
    id: string;
    code: string;
    title: string;
    description: string;
    dimension: string | null;
  }>;
  grade: {
    score: number;
    observations: string | null;
    performanceLevel: {
      code: string;
      label: string;
      badgeColorHex: string;
      isPassing: boolean;
    } | null;
  } | null;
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
  onlineAssessment: {
    id: string;
    status: string;
    instructions: string | null;
    opensAt: string | null;
    closesAt: string | null;
    baseTimeLimitMinutes: number | null;
    effectiveTimeLimitMinutes: number | null;
    hasPiarExtraTime: boolean;
    maxAttempts: number;
    attemptGradingRule: string;
    feedbackMode: string;
    questionsCount: number;
    totalPoints: number;
    completedAttemptsCount: number;
    activeAttemptId: string | null;
    canStartOrResume: boolean;
    blockedReason: string | null;
    attempts: Array<{
      id: string;
      attemptNumber: number;
      status: string;
      earnedPoints: number | null;
      maxPoints: number | null;
      percentageScore: number | null;
      scaledScore: number | null;
      hasPendingManualReview: boolean;
      submittedAt: string | null;
    }>;
  } | null;
}

interface StudentActivitiesBoardResponse {
  isGuardianView: boolean;
  canSubmitWork: boolean;
  allowOnlineAssessments: boolean;
  linkedStudents: Array<{ studentId: string; fullName: string; groupLabel: string }>;
  student: {
    id: string;
    studentCode: string;
    fullName: string;
    hasPiar: boolean;
    groupLabel: string;
    campusName: string;
    shiftName: string;
  };
  academicYear: { id: string; yearCode: number; name: string };
  selectedPeriodId: string | null;
  periods: Array<{
    id: string;
    periodNumber: number;
    code: string | null;
    name: string;
    status: string;
  }>;
  subjects: Array<{
    id: string;
    code: string;
    name: string;
    areaName: string;
    teacherName: string;
  }>;
  scale: { minScore: number; maxScore: number; passingScore: number; decimalPlaces: number };
  activities: StudentBoardActivity[];
}

interface StudentActivitiesPortalProps {
  token: string;
}

const STATUS_BADGE: Record<
  StudentBoardActivity['studentStatus'],
  { label: string; className: string }
> = {
  AVAILABLE: { label: 'Disponible', className: 'bg-blue-50 text-blue-700' },
  IN_PROGRESS: { label: 'En progreso', className: 'bg-indigo-100 text-indigo-800' },
  SUBMITTED: { label: 'Entregada', className: 'bg-teal-100 text-teal-800' },
  PENDING_REVIEW: { label: 'Por revisar docente', className: 'bg-amber-100 text-amber-800' },
  GRADED: { label: 'Calificada', className: 'bg-emerald-100 text-emerald-800' },
  OVERDUE: { label: 'Plazo vencido', className: 'bg-rose-100 text-rose-700' },
};

function formatDateShort(iso: string | null): string {
  if (!iso) return 'Sin fecha límite';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function StudentActivitiesPortal({ token }: StudentActivitiesPortalProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [board, setBoard] = useState<StudentActivitiesBoardResponse | null>(null);

  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('ALL');
  const [quickFilter, setQuickFilter] = useState<'ALL' | 'PENDING' | 'ONLINE' | 'GRADED'>('ALL');

  // Modo sala de evaluación
  const [activeRunner, setActiveRunner] = useState<{
    assessmentId?: string;
    attemptId?: string;
    hasPiarExtraTime?: boolean;
  } | null>(null);

  // Modal de entrega digital
  const [submissionModalActivity, setSubmissionModalActivity] =
    useState<StudentBoardActivity | null>(null);
  const [submissionText, setSubmissionText] = useState('');
  const [submissionFileId, setSubmissionFileId] = useState<string | null>(null);
  const [submissionFileName, setSubmissionFileName] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [savingSubmission, setSavingSubmission] = useState(false);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      if (selectedPeriodId) params.set('academicPeriodId', selectedPeriodId);
      if (selectedSubjectId !== 'ALL') params.set('subjectId', selectedSubjectId);
      if (selectedStudentId) params.set('studentId', selectedStudentId);
      const qs = params.toString();
      const res = await apiFetch<StudentActivitiesBoardResponse>(
        `/api/student-portal/activities${qs ? `?${qs}` : ''}`,
        { token },
      );
      setBoard(res);
      if (!selectedPeriodId && res.selectedPeriodId) {
        setSelectedPeriodId(res.selectedPeriodId);
      }
      if (!selectedStudentId && res.student.id) {
        setSelectedStudentId(res.student.id);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudieron cargar las actividades del estudiante.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, selectedPeriodId, selectedSubjectId, selectedStudentId]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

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
      toast.error('No se pudo descargar el archivo', err instanceof Error ? err.message : '');
    }
  }

  function openSubmissionModal(act: StudentBoardActivity) {
    setSubmissionModalActivity(act);
    setSubmissionText(act.submission?.textResponse ?? '');
    setSubmissionFileId(act.submission?.attachmentFile?.id ?? null);
    setSubmissionFileName(act.submission?.attachmentFile?.originalFilename ?? null);
  }

  async function handleUploadSubmissionFile(file: File) {
    if (!submissionModalActivity) return;
    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch<{ fileId: string; originalFilename: string }>(
        `/api/student-portal/activities/${submissionModalActivity.id}/submission-file`,
        { method: 'POST', token, body: fd, isFormData: true },
      );
      setSubmissionFileId(res.fileId);
      setSubmissionFileName(res.originalFilename);
      toast.success('Archivo adjuntado', res.originalFilename);
    } catch (err) {
      toast.error('Error al subir archivo', err instanceof Error ? err.message : '');
    } finally {
      setUploadingFile(false);
    }
  }

  async function handleSaveSubmission(submit: boolean) {
    if (!submissionModalActivity) return;
    setSavingSubmission(true);
    try {
      await apiFetch(`/api/student-portal/activities/${submissionModalActivity.id}/submission`, {
        method: 'POST',
        token,
        body: {
          textResponse: submissionText.trim() || null,
          attachmentFileId: submissionFileId,
          submit,
        },
      });
      toast.success(
        submit ? 'Entrega enviada al docente' : 'Borrador guardado',
        submit
          ? 'Tu docente recibirá una notificación para revisar y calificar tu trabajo.'
          : 'Puedes continuar editándolo antes de la fecha límite.',
      );
      setSubmissionModalActivity(null);
      await loadBoard();
    } catch (err) {
      toast.error('No se pudo guardar la entrega', err instanceof Error ? err.message : '');
    } finally {
      setSavingSubmission(false);
    }
  }

  const filteredActivities = useMemo(() => {
    const list = board?.activities ?? [];
    if (quickFilter === 'PENDING') {
      return list.filter(
        (a) => a.studentStatus === 'AVAILABLE' || a.studentStatus === 'IN_PROGRESS',
      );
    }
    if (quickFilter === 'ONLINE') {
      return list.filter((a) => a.deliveryMode === 'EVALUACION_EN_LINEA');
    }
    if (quickFilter === 'GRADED') {
      return list.filter((a) => a.studentStatus === 'GRADED');
    }
    return list;
  }, [board, quickFilter]);

  if (activeRunner) {
    return (
      <StudentAssessmentRunner
        token={token}
        assessmentId={activeRunner.assessmentId}
        attemptId={activeRunner.attemptId}
        hasPiarExtraTime={activeRunner.hasPiarExtraTime}
        onExit={() => {
          setActiveRunner(null);
          void loadBoard();
        }}
      />
    );
  }

  if (loading && !board) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-14 shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (errorMsg || !board) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 text-center shadow-sm">
        <AlertCircle className="mx-auto h-8 w-8 text-amber-600" />
        <h2 className="mt-2 text-sm font-extrabold text-amber-950">
          No hay matrícula activa asociada a esta vista
        </h2>
        <p className="mt-1 text-xs text-amber-800">{errorMsg}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Encabezado del Estudiante */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-sm"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <GraduationCap className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-extrabold text-slate-900">
                  Actividades y Evaluaciones · {board.student.fullName}
                </h1>
                {board.student.hasPiar && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-0.5 text-[10px] font-bold text-violet-800">
                    <Accessibility className="h-3 w-3" />
                    Acompañamiento PIAR
                  </span>
                )}
                {board.isGuardianView && (
                  <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[10px] font-bold text-teal-800">
                    Vista Acudiente (Solo lectura)
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {board.student.groupLabel} · {board.student.campusName} · Jornada{' '}
                {board.student.shiftName} · {board.academicYear.name}
              </p>
            </div>
          </div>

          {board.linkedStudents.length > 1 && (
            <div className="w-64">
              <SearchableSelect
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                searchPlaceholder="Cambiar estudiante..."
                className={fieldInputClass()}
              >
                {board.linkedStudents.map((st) => (
                  <option key={st.studentId} value={st.studentId}>
                    {st.fullName} ({st.groupLabel})
                  </option>
                ))}
              </SearchableSelect>
            </div>
          )}
        </div>

        {/* Filtros de Periodo, Asignatura y Pestañas rápidas */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-48">
              <SearchableSelect
                value={selectedPeriodId}
                onChange={(e) => setSelectedPeriodId(e.target.value)}
                className={fieldInputClass()}
              >
                {board.periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.status === 'OPEN' ? 'Abierto' : p.status === 'CLOSED' ? 'Cerrado' : 'Próximo'})
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div className="w-56">
              <SearchableSelect
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                searchPlaceholder="Todas las asignaturas..."
                className={fieldInputClass()}
              >
                <option value="ALL">Todas las asignaturas ({board.subjects.length})</option>
                {board.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SearchableSelect>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'ALL', label: `Todas (${board.activities.length})` },
                { id: 'PENDING', label: 'Pendientes' },
                { id: 'ONLINE', label: 'Evaluaciones en Línea' },
                { id: 'GRADED', label: 'Calificadas' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setQuickFilter(tab.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  quickFilter === tab.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tarjetas de actividades */}
      {filteredActivities.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <BookOpen className="mx-auto h-9 w-9 text-slate-300" />
          <p className="mt-2 text-sm font-bold text-slate-800">
            No hay actividades visibles para este filtro
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Cuando tus docentes publiquen talleres, tareas o evaluaciones en línea aparecerán aquí.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredActivities.map((act) => {
            const stBadge = STATUS_BADGE[act.studentStatus];
            const oa = act.onlineAssessment;
            const latestAttempt = oa && oa.attempts.length > 0 ? oa.attempts[oa.attempts.length - 1] : null;
            return (
              <div
                key={act.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {/* Etiquetas normativas MEN */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-bold text-white">
                        {act.subject.name}
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${stBadge.className}`}>
                        {stBadge.label}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                        {ACTIVITY_CATEGORY_LABELS[act.activityCategory] ?? act.activityCategory}
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        {ACTIVITY_DELIVERY_MODE_LABELS[act.deliveryMode]?.shortLabel ?? act.deliveryMode}
                      </span>
                      {act.component && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                          style={{ backgroundColor: act.component.colorHex || '#4f46e5' }}
                        >
                          {act.component.name} ({act.component.weightPct}%)
                        </span>
                      )}
                    </div>

                    <h2 className="mt-2 text-base font-extrabold text-slate-900">{act.title}</h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Docente: {act.teacherName} ·{' '}
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        Entrega: {formatDateShort(act.dueDate)}
                      </span>
                    </p>

                    {act.description && (
                      <p className="mt-2.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                        {act.description}
                      </p>
                    )}

                    {act.evaluationCriteria && (
                      <div className="mt-2.5 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        <strong className="text-slate-900">Criterios de evaluación (SIEE): </strong>
                        {act.evaluationCriteria}
                      </div>
                    )}

                    {act.piarAdaptationNote && (
                      <div className="mt-2.5 rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-2 text-xs text-violet-900">
                        <strong>Ajuste razonable PIAR: </strong>
                        {act.piarAdaptationNote}
                      </div>
                    )}

                    {act.linkedPerformances.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {act.linkedPerformances.map((lp) => (
                          <span
                            key={lp.id}
                            className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
                            title={lp.description}
                          >
                            {lp.code}: {lp.title}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Recursos y guías adjuntas */}
                    {(act.attachmentFile || act.externalResourceUrl) && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {act.attachmentFile && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleDownloadFile(
                                act.attachmentFile!.id,
                                act.attachmentFile!.originalFilename,
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="h-3.5 w-3.5 text-indigo-600" />
                            Guía: {act.attachmentFile.originalFilename}
                          </button>
                        )}
                        {act.externalResourceUrl && (
                          <a
                            href={act.externalResourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            Abrir material de apoyo
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Columna derecha: Nota y Acción principal */}
                  <div className="flex w-full flex-col items-stretch gap-2 sm:w-56 sm:items-end">
                    {act.grade && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 sm:w-full">
                        <div>
                          <p className="text-[10px] font-bold uppercase text-emerald-700">
                            Calificación
                          </p>
                          <p className="text-lg font-extrabold text-emerald-900">
                            {act.grade.score.toFixed(board.scale.decimalPlaces)}
                          </p>
                        </div>
                        {act.grade.performanceLevel && (
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[10px] font-extrabold text-white"
                            style={{ backgroundColor: act.grade.performanceLevel.badgeColorHex }}
                          >
                            {act.grade.performanceLevel.label}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Botones para Evaluación en Línea */}
                    {act.deliveryMode === 'EVALUACION_EN_LINEA' && oa && (
                      <div className="w-full space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-slate-700">
                          <span className="inline-flex items-center gap-1">
                            <ClipboardCheck className="h-3.5 w-3.5 text-indigo-600" />
                            {oa.questionsCount} preguntas
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5 text-indigo-600" />
                            {oa.effectiveTimeLimitMinutes
                              ? `${oa.effectiveTimeLimitMinutes} min`
                              : 'Libre'}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500">
                          Intentos: {oa.completedAttemptsCount} / {oa.maxAttempts}
                          {oa.hasPiarExtraTime ? ' · Incluye tiempo extra PIAR' : ''}
                        </p>

                        {oa.canStartOrResume ? (
                          <button
                            type="button"
                            onClick={() =>
                              setActiveRunner({
                                assessmentId: oa.id,
                                hasPiarExtraTime: oa.hasPiarExtraTime,
                              })
                            }
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold text-white shadow-sm"
                            style={{ backgroundColor: 'var(--brand-primary)' }}
                          >
                            <Play className="h-3.5 w-3.5" />
                            {oa.activeAttemptId ? 'Reanudar Evaluación' : 'Responder Evaluación'}
                          </button>
                        ) : oa.blockedReason ? (
                          <p className="rounded-lg bg-white/80 px-2.5 py-1.5 text-center text-[11px] font-semibold text-slate-600">
                            {oa.blockedReason}
                          </p>
                        ) : null}

                        {latestAttempt && latestAttempt.status !== 'IN_PROGRESS' && (
                          <button
                            type="button"
                            onClick={() => setActiveRunner({ attemptId: latestAttempt.id })}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
                          >
                            <Award className="h-3.5 w-3.5" />
                            Ver Resultado Intento #{latestAttempt.attemptNumber}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Botón para Entrega Digital */}
                    {act.deliveryMode === 'ENTREGA_DIGITAL' && (
                      <div className="w-full space-y-1.5">
                        {act.submission?.teacherFeedback && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                            <strong>Retroalimentación:</strong> {act.submission.teacherFeedback}
                          </div>
                        )}
                        {board.canSubmitWork ? (
                          <button
                            type="button"
                            onClick={() => openSubmissionModal(act)}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold text-white shadow-sm"
                            style={{ backgroundColor: 'var(--brand-primary)' }}
                          >
                            <Upload className="h-3.5 w-3.5" />
                            {act.submission?.submittedAt ? 'Ver / Actualizar Entrega' : 'Subir Entrega Digital'}
                          </button>
                        ) : act.submission ? (
                          <span className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-800">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Entregada el {formatDateShort(act.submission.submittedAt)}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Entrega Digital */}
      {submissionModalActivity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Entrega Digital · {submissionModalActivity.title}
                </h3>
                <p className="text-xs text-slate-500">
                  {submissionModalActivity.subject.name} · Fecha límite:{' '}
                  {formatDateShort(submissionModalActivity.dueDate)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubmissionModalActivity(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <FormField label="Tu respuesta o comentario para el docente">
                <textarea
                  rows={4}
                  value={submissionText}
                  onChange={(e) => setSubmissionText(e.target.value)}
                  placeholder="Escribe aquí la solución, enlace o comentarios de tu trabajo..."
                  className={fieldInputClass()}
                />
              </FormField>

              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-700">
                    <FileText className="h-4 w-4 text-indigo-600" />
                    {submissionFileName ? (
                      <span className="font-bold text-slate-900">{submissionFileName}</span>
                    ) : (
                      <span>Adjunta tu taller en PDF o imagen (máx. 12 MB)</span>
                    )}
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100">
                    {uploadingFile ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {submissionFileName ? 'Cambiar archivo' : 'Subir archivo'}
                    <input
                      type="file"
                      accept="application/pdf,image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadSubmissionFile(f);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button
                type="button"
                disabled={savingSubmission}
                onClick={() => void handleSaveSubmission(false)}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Guardar borrador
              </button>
              <button
                type="button"
                disabled={savingSubmission}
                onClick={() => void handleSaveSubmission(true)}
                className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-extrabold text-white shadow-sm disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                {savingSubmission ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Enviar Entrega al Docente
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
