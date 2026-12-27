'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileCheck2,
  History,
  Layers,
  List,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACTIVITY_CATEGORIES,
  ACTIVITY_CATEGORY_LABELS,
  ACTIVITY_DELIVERY_MODES,
  ACTIVITY_DELIVERY_MODE_LABELS,
  LESSON_PLAN_APPROVAL_MODE_LABELS,
  LESSON_PLAN_STATUS_LABELS,
  LESSON_PLAN_TARGET_SCOPES,
  LESSON_PLAN_TARGET_SCOPE_LABELS,
  PERFORMANCE_DIMENSIONS,
  PERFORMANCE_DIMENSION_LABELS,
  type ActivityCategoryCode,
  type ActivityDeliveryModeCode,
  type LessonPlanApprovalModeCode,
  type LessonPlanStatusCode,
  type LessonPlanTargetScopeCode,
  type PerformanceDimensionCode,
} from '@cincod/shared-types';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

interface LessonPlanWorkspace {
  gradingProfile: 'PARTIAL_SIMPLE' | 'PERFORMANCE_ONLY' | 'INTEGRAL_5D';
  lessonPlanApprovalMode?: LessonPlanApprovalModeCode;
  isCoordinatorScoped?: boolean;
  assignedGroups?: Array<{ id: string; code: string; name: string | null; gradeName: string }>;
  mode: 'MANAGER' | 'READER' | 'TEACHER';
  canReview: boolean;
  canPublish: boolean;
  hasTeacherProfile: boolean;
  pendingReviewCount: number;
  years: Array<{ id: string; yearCode: number; name: string; status?: string; isCurrent: boolean }>;
  periods: Array<{
    id: string;
    academicYearId: string;
    periodNumber: number;
    name: string;
    status: string;
  }>;
  assignments: Array<{
    id: string;
    teacherId: string;
    academicGroupId: string;
    subjectId: string;
    academicYearId: string;
    gradeLevelId: string;
    teacherName: string;
    subject: { id: string; code: string; name: string; area: { id: string; name: string } };
    academicGroup: {
      id: string;
      code: string;
      name: string | null;
      campus: { name: string };
      shift: { name: string };
      gradeLevel: { id: string; name: string; educationLevel: string };
    };
  }>;
}

interface LessonPlanSummary {
  id: string;
  academicYearId: string;
  academicPeriodId: string;
  subjectId: string;
  gradeLevelId: string;
  targetScope: LessonPlanTargetScopeCode;
  teacherAssignmentId: string | null;
  title: string;
  status: LessonPlanStatusCode;
  version: number;
  estimatedWeeks: number | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  publishedAt: string | null;
  updatedAt: string;
  academicPeriod: { id: string; periodNumber: number; name: string; status: string };
  subject: { id: string; code: string; name: string; area: { id: string; name: string } };
  gradeLevel: { id: string; code: string; name: string; educationLevel: string };
  teacher: { id: string; userId: string; fullName: string; email: string };
  teacherAssignment: { id: string; groupId: string; groupCode: string; groupName: string | null } | null;
  reviewedByName: string | null;
  publishedByName: string | null;
  counts: { performances: number; activities: number; reviewLogs: number };
}

interface LessonPlanDetail extends LessonPlanSummary {
  standardsDba: string | null;
  learningObjectives: string | null;
  thematicUnits: string | null;
  methodology: string | null;
  resources: string | null;
  evaluationCriteria: string | null;
  piarStrategies: string | null;
  performances: Array<{
    id: string;
    code: string;
    title: string;
    description: string;
    dimension: string | null;
    weightPct: number | null;
    isPiarAdapted: boolean;
    piarNotes: string | null;
    sortOrder: number;
  }>;
  activities: Array<{
    id: string;
    evaluationComponentId: string | null;
    componentCode: string | null;
    activityCategory: ActivityCategoryCode;
    deliveryMode: ActivityDeliveryModeCode;
    isPeriodExam: boolean;
    title: string;
    description: string | null;
    evaluationCriteria: string | null;
    piarAdaptationNote: string | null;
    weightPct: number | null;
    plannedDueDate: string | null;
    orderIndex: number;
    linkedPerformanceIds: string[];
  }>;
  reviewLogs: Array<{
    id: string;
    action: string;
    fromStatus: string;
    toStatus: string;
    version: number;
    notes: string | null;
    actorName: string;
    createdAt: string;
  }>;
  effectiveComponents: {
    inheritedFromLabel: string;
    components: Array<{ id: string; code: string; name: string; weightPct: number; isPeriodExam: boolean }>;
  };
  eligibleAssignments: Array<{ id: string; groupCode: string; groupName: string | null; shiftName: string }>;
}

interface PlanPerfDraft {
  tempKey: string;
  code: string;
  title: string;
  description: string;
  dimension: PerformanceDimensionCode;
  weightPct: string;
  isPiarAdapted: boolean;
  piarNotes: string;
}

interface PlanActDraft {
  componentCode: string;
  activityCategory: ActivityCategoryCode;
  deliveryMode: ActivityDeliveryModeCode;
  isPeriodExam: boolean;
  title: string;
  description: string;
  evaluationCriteria: string;
  weightPct: string;
  plannedDueDate: string;
  linkedPerformanceKeys: string[];
}

const STATUS_BADGE: Record<LessonPlanStatusCode, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  SUBMITTED: 'bg-blue-100 text-blue-800',
  CHANGES_REQUESTED: 'bg-amber-100 text-amber-900',
  APPROVED: 'bg-emerald-100 text-emerald-800',
  PUBLISHED: 'bg-violet-100 text-violet-900',
  ARCHIVED: 'bg-slate-200 text-slate-500',
};

interface LessonPlansManagerProps {
  token: string;
  roleMode: 'ADMIN' | 'TEACHER';
}

export function LessonPlansManager({ token, roleMode }: LessonPlansManagerProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [workspace, setWorkspace] = useState<LessonPlanWorkspace | null>(null);
  const [plans, setPlans] = useState<LessonPlanSummary[]>([]);

  const [mainTab, setMainTab] = useState<'PENDING' | 'LIST' | 'EDITOR'>(
    roleMode === 'ADMIN' ? 'PENDING' : 'LIST',
  );
  const [editorSubTab, setEditorSubTab] = useState<'PEDAGOGY' | 'PERFORMANCES' | 'ACTIVITIES'>('PEDAGOGY');

  const [filterYearId, setFilterYearId] = useState('');
  const [filterPeriodId, setFilterPeriodId] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');

  // Editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');
  const [formPeriodId, setFormPeriodId] = useState('');
  const [targetScope, setTargetScope] = useState<LessonPlanTargetScopeCode>('TEACHING_LOAD');
  const [title, setTitle] = useState('');
  const [estimatedWeeks, setEstimatedWeeks] = useState('10');
  const [standardsDba, setStandardsDba] = useState('');
  const [learningObjectives, setLearningObjectives] = useState('');
  const [thematicUnits, setThematicUnits] = useState('');
  const [methodology, setMethodology] = useState('');
  const [resources, setResources] = useState('');
  const [evaluationCriteria, setEvaluationCriteria] = useState('');
  const [piarStrategies, setPiarStrategies] = useState('');
  const [perfsDraft, setPerfsDraft] = useState<PlanPerfDraft[]>([]);
  const [actsDraft, setActsDraft] = useState<PlanActDraft[]>([]);
  const [effectiveComps, setEffectiveComps] = useState<
    Array<{ id: string; code: string; name: string; weightPct: number; isPeriodExam: boolean }>
  >([]);

  // Review / Inspection modal
  const [inspectPlan, setInspectPlan] = useState<LessonPlanDetail | null>(null);
  const [loadingInspect, setLoadingInspect] = useState(false);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewing, setReviewing] = useState(false);

  const loadWorkspaceAndPlans = useCallback(async () => {
    setLoading(true);
    try {
      const ws = await apiFetch<LessonPlanWorkspace>('/api/lesson-plans/workspace', { token });
      setWorkspace(ws);
      const defaultYear = ws.years.find((y) => y.isCurrent) ?? ws.years[0];
      const nextYearId = filterYearId || defaultYear?.id || '';
      if (!filterYearId && nextYearId) setFilterYearId(nextYearId);

      const yearPeriods = ws.periods.filter((p) => !nextYearId || p.academicYearId === nextYearId);
      const openPeriod = yearPeriods.find((p) => p.status === 'OPEN') ?? yearPeriods[0];
      if (!formPeriodId && openPeriod) setFormPeriodId(openPeriod.id);
      if (!selectedAssignmentId && ws.assignments.length > 0) {
        setSelectedAssignmentId(ws.assignments[0].id);
      }

      const qs = new URLSearchParams();
      if (nextYearId) qs.set('academicYearId', nextYearId);
      if (filterPeriodId) qs.set('academicPeriodId', filterPeriodId);
      if (filterStatus !== 'ALL') qs.set('status', filterStatus);

      const list = await apiFetch<LessonPlanSummary[]>(`/api/lesson-plans?${qs.toString()}`, {
        token,
      });
      setPlans(list);
    } catch (err) {
      toast.error(
        'No se pudo cargar Planeaciones Docentes',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, filterYearId, filterPeriodId, filterStatus, formPeriodId, selectedAssignmentId, toast]);

  useEffect(() => {
    void loadWorkspaceAndPlans();
  }, [token, filterYearId, filterPeriodId, filterStatus]);

  // Cargar componentes efectivos cuando cambia la carga docente en el editor
  useEffect(() => {
    if (!selectedAssignmentId) return;
    apiFetch<{
      components: Array<{ id: string; code: string; name: string; weightPct: number; isPeriodExam: boolean }>;
    }>(`/api/grading/effective-components?teacherAssignmentId=${encodeURIComponent(selectedAssignmentId)}`, {
      token,
    })
      .then((res) => setEffectiveComps(res.components ?? []))
      .catch(() => setEffectiveComps([]));
  }, [selectedAssignmentId, token]);

  function startNewPlan() {
    setEditingId(null);
    setEditorSubTab('PEDAGOGY');
    const firstAssign = workspace?.assignments[0];
    if (firstAssign) {
      setSelectedAssignmentId(firstAssign.id);
      setTitle(`Planeación ${firstAssign.subject.name} — ${firstAssign.academicGroup.gradeLevel.name}`);
    } else {
      setTitle('');
    }
    setTargetScope('TEACHING_LOAD');
    setEstimatedWeeks('10');
    setStandardsDba('');
    setLearningObjectives('');
    setThematicUnits('');
    setMethodology('');
    setResources('');
    setEvaluationCriteria('');
    setPiarStrategies('');
    setPerfsDraft([
      {
        tempKey: 'perf_1',
        code: 'DES-01',
        title: '',
        description: '',
        dimension: 'COGNITIVO',
        weightPct: '',
        isPiarAdapted: false,
        piarNotes: '',
      },
    ]);
    setActsDraft([]);
    setMainTab('EDITOR');
  }

  async function openPlanForEdit(id: string) {
    setLoadingInspect(true);
    try {
      const detail = await apiFetch<LessonPlanDetail>(`/api/lesson-plans/${id}`, { token });
      setEditingId(detail.id);
      if (detail.teacherAssignmentId) setSelectedAssignmentId(detail.teacherAssignmentId);
      setFormPeriodId(detail.academicPeriodId);
      setTargetScope(detail.targetScope);
      setTitle(detail.title);
      setEstimatedWeeks(detail.estimatedWeeks ? String(detail.estimatedWeeks) : '10');
      setStandardsDba(detail.standardsDba ?? '');
      setLearningObjectives(detail.learningObjectives ?? '');
      setThematicUnits(detail.thematicUnits ?? '');
      setMethodology(detail.methodology ?? '');
      setResources(detail.resources ?? '');
      setEvaluationCriteria(detail.evaluationCriteria ?? '');
      setPiarStrategies(detail.piarStrategies ?? '');
      setPerfsDraft(
        detail.performances.map((p) => ({
          tempKey: p.id,
          code: p.code,
          title: p.title,
          description: p.description,
          dimension: (p.dimension as PerformanceDimensionCode) || 'COGNITIVO',
          weightPct: p.weightPct !== null ? String(p.weightPct) : '',
          isPiarAdapted: p.isPiarAdapted,
          piarNotes: p.piarNotes ?? '',
        })),
      );
      setActsDraft(
        detail.activities.map((a) => ({
          componentCode: a.componentCode ?? '',
          activityCategory: a.activityCategory,
          deliveryMode: a.deliveryMode,
          isPeriodExam: a.isPeriodExam,
          title: a.title,
          description: a.description ?? '',
          evaluationCriteria: a.evaluationCriteria ?? '',
          weightPct: a.weightPct !== null ? String(a.weightPct) : '100',
          plannedDueDate: a.plannedDueDate ? a.plannedDueDate.slice(0, 10) : '',
          linkedPerformanceKeys: a.linkedPerformanceIds ?? [],
        })),
      );
      setEditorSubTab('PEDAGOGY');
      setMainTab('EDITOR');
    } catch (err) {
      toast.error('No se pudo cargar la planeación', err instanceof Error ? err.message : '');
    } finally {
      setLoadingInspect(false);
    }
  }

  async function openPlanInspection(id: string) {
    setLoadingInspect(true);
    setReviewNotes('');
    try {
      const detail = await apiFetch<LessonPlanDetail>(`/api/lesson-plans/${id}`, { token });
      setInspectPlan(detail);
    } catch (err) {
      toast.error('No se pudo cargar el detalle', err instanceof Error ? err.message : '');
    } finally {
      setLoadingInspect(false);
    }
  }

  async function handleSavePlan(andSubmit = false) {
    const selectedAssign = workspace?.assignments.find((a) => a.id === selectedAssignmentId);
    if (!selectedAssign && !editingId) {
      toast.warning('Selecciona una carga docente (grupo y asignatura)');
      return;
    }
    if (title.trim().length < 3) {
      toast.warning('Ingresa un título descriptivo para la planeación');
      return;
    }

    const cleanPerfs = perfsDraft
      .filter((p) => p.title.trim().length >= 3 && p.description.trim().length >= 5)
      .map((p, idx) => ({
        tempKey: p.tempKey,
        code: p.code.trim().toUpperCase() || `DES-${String(idx + 1).padStart(2, '0')}`,
        title: p.title.trim(),
        description: p.description.trim(),
        dimension: p.dimension,
        weightPct: p.weightPct ? Number(p.weightPct) : null,
        isPiarAdapted: p.isPiarAdapted,
        piarNotes: p.piarNotes.trim() || null,
      }));

    const cleanActs = actsDraft
      .filter((a) => a.title.trim().length >= 2)
      .map((a, idx) => ({
        componentCode: a.componentCode || null,
        activityCategory: a.activityCategory,
        deliveryMode: a.deliveryMode,
        isPeriodExam: a.isPeriodExam,
        title: a.title.trim(),
        description: a.description.trim() || null,
        evaluationCriteria: a.evaluationCriteria.trim() || null,
        weightPct: a.weightPct ? Number(a.weightPct) : 100,
        plannedDueDate: a.plannedDueDate || null,
        orderIndex: idx + 1,
        linkedPerformanceKeys: a.linkedPerformanceKeys,
      }));

    setSaving(true);
    try {
      let savedId = editingId;
      if (editingId) {
        await apiFetch(`/api/lesson-plans/${editingId}`, {
          method: 'PATCH',
          token,
          body: {
            targetScope,
            teacherAssignmentId: selectedAssignmentId || null,
            title: title.trim(),
            standardsDba: standardsDba.trim() || null,
            learningObjectives: learningObjectives.trim() || null,
            thematicUnits: thematicUnits.trim() || null,
            methodology: methodology.trim() || null,
            resources: resources.trim() || null,
            evaluationCriteria: evaluationCriteria.trim() || null,
            piarStrategies: piarStrategies.trim() || null,
            estimatedWeeks: estimatedWeeks ? Number(estimatedWeeks) : null,
            performances: cleanPerfs,
            activities: cleanActs,
          },
        });
      } else {
        const created = await apiFetch<LessonPlanDetail>('/api/lesson-plans', {
          method: 'POST',
          token,
          body: {
            academicPeriodId: formPeriodId,
            subjectId: selectedAssign!.subjectId,
            gradeLevelId: selectedAssign!.gradeLevelId,
            targetScope,
            teacherAssignmentId: selectedAssign!.id,
            title: title.trim(),
            standardsDba: standardsDba.trim() || null,
            learningObjectives: learningObjectives.trim() || null,
            thematicUnits: thematicUnits.trim() || null,
            methodology: methodology.trim() || null,
            resources: resources.trim() || null,
            evaluationCriteria: evaluationCriteria.trim() || null,
            piarStrategies: piarStrategies.trim() || null,
            estimatedWeeks: estimatedWeeks ? Number(estimatedWeeks) : null,
            performances: cleanPerfs,
            activities: cleanActs,
          },
        });
        savedId = created.id;
        setEditingId(created.id);
      }

      if (andSubmit && savedId) {
        const submitted = await apiFetch<{ autoApproved?: boolean; status?: string }>(
          `/api/lesson-plans/${savedId}/submit`,
          { method: 'POST', token },
        );
        if (submitted.autoApproved || workspace?.lessonPlanApprovalMode === 'AUTO_APPROVE') {
          toast.success(
            submitted.status === 'PUBLISHED'
              ? 'Planeación aprobada y publicada automáticamente'
              : 'Planeación aprobada automáticamente',
            submitted.status === 'PUBLISHED'
              ? 'Los desempeños y actividades ya están visibles en tu planilla según la configuración institucional.'
              : 'La planeación quedó aprobada según la configuración institucional.',
          );
        } else {
          toast.success(
            'Planeación enviada a Coordinación Académica',
            'El coordinador asignado a tus grupos recibió una notificación en vivo para revisarla.',
          );
        }
        setMainTab('LIST');
      } else {
        toast.success('Planeación guardada como borrador');
      }
      await loadWorkspaceAndPlans();
    } catch (err) {
      toast.error('Error guardando planeación', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleReviewAction(action: 'APPROVE' | 'APPROVE_AND_PUBLISH' | 'REQUEST_CHANGES') {
    if (!inspectPlan) return;
    if (action === 'REQUEST_CHANGES' && reviewNotes.trim().length < 10) {
      toast.warning('Escribe observaciones claras (mínimo 10 caracteres) para el docente');
      return;
    }
    setReviewing(true);
    try {
      await apiFetch(`/api/lesson-plans/${inspectPlan.id}/review`, {
        method: 'POST',
        token,
        body: { action, reviewNotes: reviewNotes.trim() || null },
      });
      toast.success(
        action === 'APPROVE_AND_PUBLISH'
          ? 'Planeación aprobada y publicada en planilla'
          : action === 'APPROVE'
            ? 'Planeación aprobada'
            : 'Planeación devuelta con observaciones',
      );
      setInspectPlan(null);
      await loadWorkspaceAndPlans();
    } catch (err) {
      toast.error('Error en la revisión', err instanceof Error ? err.message : '');
    } finally {
      setReviewing(false);
    }
  }

  async function handlePublishApproved(id: string) {
    setReviewing(true);
    try {
      const res = await apiFetch<{
        publishResult?: {
          createdPerformances: number;
          createdActivities: number;
          targetGroupsCount: number;
        };
      }>(`/api/lesson-plans/${id}/publish`, {
        method: 'POST',
        token,
        body: {},
      });
      const r = res.publishResult;
      toast.success(
        'Planeación publicada en planilla',
        r
          ? `${r.createdPerformances} desempeño(s) y ${r.createdActivities} actividad(es) publicados en ${r.targetGroupsCount} grupo(s).`
          : 'Los contenidos ya están disponibles en la planilla.',
      );
      setInspectPlan(null);
      await loadWorkspaceAndPlans();
    } catch (err) {
      toast.error('No se pudo publicar en planilla', err instanceof Error ? err.message : '');
    } finally {
      setReviewing(false);
    }
  }

  async function handleDeletePlan(id: string) {
    try {
      await apiFetch(`/api/lesson-plans/${id}`, { method: 'DELETE', token });
      toast.info('Planeación eliminada');
      await loadWorkspaceAndPlans();
    } catch (err) {
      toast.error('No se pudo eliminar', err instanceof Error ? err.message : '');
    }
  }

  const pendingPlans = useMemo(
    () => plans.filter((p) => p.status === 'SUBMITTED'),
    [plans],
  );

  const visiblePeriods = useMemo(
    () =>
      (workspace?.periods ?? []).filter(
        (p) => !filterYearId || p.academicYearId === filterYearId,
      ),
    [workspace, filterYearId],
  );

  if (loading && !workspace) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        El módulo de Planeaciones Docentes no se encuentra habilitado para esta institución.
      </div>
    );
  }

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <BookOpenCheck className="h-5 w-5 text-blue-700" />
            Planeaciones Docentes ({workspace.gradingProfile})
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {workspace.lessonPlanApprovalMode === 'AUTO_APPROVE'
              ? 'Modo activo: Aprobación automática. Al enviar tu planeación queda aprobada y publicada automáticamente en la planilla.'
              : 'Diseña planeaciones alineadas a estándares/DBA MEN, envíalas a revisión de Coordinación Académica y publícalas automáticamente en la planilla de calificaciones.'}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                workspace.lessonPlanApprovalMode === 'AUTO_APPROVE'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-blue-100 text-blue-800'
              }`}
            >
              {
                LESSON_PLAN_APPROVAL_MODE_LABELS[
                  workspace.lessonPlanApprovalMode ?? 'COORDINATOR_REVIEW'
                ].shortLabel
              }
            </span>
            {workspace.isCoordinatorScoped && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                Alcance Coordinación: {workspace.assignedGroups?.length ?? 0} grupo(s) asignado(s)
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadWorkspaceAndPlans()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
          {(workspace.hasTeacherProfile || workspace.mode === 'MANAGER') && (
            <button
              type="button"
              onClick={startNewPlan}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Plus className="h-4 w-4" />
              Nueva Planeación
            </button>
          )}
        </div>
      </div>

      {workspace.isCoordinatorScoped && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            (workspace.assignedGroups?.length ?? 0) === 0
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-blue-200 bg-blue-50/70 text-blue-950'
          }`}
        >
          {(workspace.assignedGroups?.length ?? 0) === 0 ? (
            <p>
              <strong>Sin grupos asignados en Coordinación:</strong> aún no tienes grupos asignados
              para el año lectivo en <em>Coordinadores por Grupo</em>. Solicita al Administrador
              asignar tus grupos para visualizar y aprobar sus planeaciones.
            </p>
          ) : (
            <p>
              <strong>Grupos bajo tu coordinación ({workspace.assignedGroups?.length}):</strong>{' '}
              {workspace.assignedGroups
                ?.map((g) => `${g.gradeName} ${g.code}${g.name ? ` (${g.name})` : ''}`)
                .join(' · ')}
              . Solo se muestran y aprueban las planeaciones correspondientes a estos grupos.
            </p>
          )}
        </div>
      )}

      <FormTabs
        activeTab={mainTab}
        onChange={(id) => setMainTab(id as typeof mainTab)}
        tabs={[
          ...(workspace.canReview
            ? [
                {
                  id: 'PENDING',
                  label: 'Pendientes de Revisión',
                  icon: Clock,
                  badgeCount: pendingPlans.length,
                },
              ]
            : []),
          {
            id: 'LIST',
            label:
              roleMode === 'TEACHER'
                ? 'Mis Planeaciones'
                : workspace.isCoordinatorScoped
                  ? 'Planeaciones de Mis Grupos'
                  : 'Todas las Planeaciones',
            icon: List,
            badgeCount: plans.length,
          },
          {
            id: 'EDITOR',
            label: editingId ? 'Editando Planeación' : 'Nueva Planeación',
            icon: editingId ? Pencil : Plus,
          },
        ]}
      />

      {/* Filtros en vistas de lista */}
      {mainTab !== 'EDITOR' && (
        <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-3">
          <FormField label="Año Lectivo">
            <SearchableSelect
              value={filterYearId}
              onChange={(e) => {
                setFilterYearId(e.target.value);
                setFilterPeriodId('');
              }}
              className={fieldInputClass(false)}
            >
              {workspace.years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          <FormField label="Periodo Académico">
            <SearchableSelect
              value={filterPeriodId}
              onChange={(e) => setFilterPeriodId(e.target.value)}
              className={fieldInputClass(false)}
            >
              <option value="">Todos los periodos</option>
              {visiblePeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          {mainTab === 'LIST' && (
            <FormField label="Estado">
              <SearchableSelect
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="ALL">Todos los estados</option>
                {(Object.keys(LESSON_PLAN_STATUS_LABELS) as LessonPlanStatusCode[]).map((st) => (
                  <option key={st} value={st}>
                    {LESSON_PLAN_STATUS_LABELS[st]}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>
          )}
        </div>
      )}

      {/* PESTAÑA PENDIENTES / LISTADO */}
      {mainTab !== 'EDITOR' && (
        <DataTable<LessonPlanSummary>
          title={
            mainTab === 'PENDING'
              ? 'Bandeja de Planeaciones por Aprobar'
              : roleMode === 'TEACHER'
                ? 'Historial de Mis Planeaciones'
                : 'Consolidado de Planeaciones Docentes'
          }
          exportFilename="planeaciones-docentes"
          data={mainTab === 'PENDING' ? pendingPlans : plans}
          getRowKey={(r) => r.id}
          emptyMessage={
            mainTab === 'PENDING'
              ? 'No hay planeaciones pendientes de revisión en este momento.'
              : 'Aún no hay planeaciones registradas con los filtros actuales.'
          }
          columns={[
            {
              key: 'title',
              header: 'Planeación y Asignatura',
              searchValue: (r) => `${r.title} ${r.subject.name} ${r.gradeLevel.name}`,
              render: (r) => (
                <div>
                  <p className="font-bold text-slate-900">{r.title}</p>
                  <p className="text-[11px] text-slate-500">
                    {r.subject.name} · {r.gradeLevel.name}
                    {r.teacherAssignment ? ` · Grupo ${r.teacherAssignment.groupCode}` : ' · Todos mis grupos'}
                  </p>
                </div>
              ),
            },
            {
              key: 'period',
              header: 'Periodo',
              render: (r) => <span className="text-xs font-semibold">{r.academicPeriod.name}</span>,
            },
            {
              key: 'teacher',
              header: 'Docente',
              render: (r) => <span className="text-xs text-slate-700">{r.teacher.fullName}</span>,
            },
            {
              key: 'counts',
              header: 'Contenido',
              render: (r) => (
                <span className="text-[11px] text-slate-600">
                  {r.counts.performances} desemp. · {r.counts.activities} act.
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Estado',
              render: (r) => (
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${STATUS_BADGE[r.status]}`}
                >
                  {LESSON_PLAN_STATUS_LABELS[r.status]} (v{r.version})
                </span>
              ),
            },
            {
              key: 'actions',
              header: 'Acciones',
              excludeFromExport: true,
              className: 'text-right',
              render: (r) => (
                <div className="flex flex-wrap justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openPlanInspection(r.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {r.status === 'SUBMITTED' && workspace.canReview ? 'Revisar' : 'Ver'}
                  </button>
                  {(r.status === 'DRAFT' || r.status === 'CHANGES_REQUESTED') && (
                    <button
                      type="button"
                      onClick={() => void openPlanForEdit(r.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Editar
                    </button>
                  )}
                  {r.status === 'APPROVED' && workspace.canPublish && (
                    <button
                      type="button"
                      onClick={() => void handlePublishApproved(r.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-500"
                    >
                      <Rocket className="h-3.5 w-3.5" />
                      Publicar
                    </button>
                  )}
                  {(r.status === 'DRAFT' || r.status === 'CHANGES_REQUESTED') && (
                    <button
                      type="button"
                      onClick={() => void handleDeletePlan(r.id)}
                      className="rounded-lg border border-red-200 p-1 text-red-600 hover:bg-red-50"
                      title="Eliminar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      {/* PESTAÑA EDITOR DE PLANEACIÓN */}
      {mainTab === 'EDITOR' && (
        <div className="space-y-5">
          <FormTabs
            activeTab={editorSubTab}
            onChange={(id) => setEditorSubTab(id as typeof editorSubTab)}
            tabs={[
              { id: 'PEDAGOGY', label: '1. Identificación y Norma MEN', icon: BookOpenCheck },
              {
                id: 'PERFORMANCES',
                label: '2. Desempeños / DBA',
                icon: Sparkles,
                badgeCount: perfsDraft.length,
              },
              {
                id: 'ACTIVITIES',
                label: '3. Actividades Evaluativas',
                icon: Layers,
                badgeCount: actsDraft.length,
              },
            ]}
          />

          {editorSubTab === 'PEDAGOGY' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Carga Docente (Grupo y Asignatura)" required>
                <SearchableSelect
                  value={selectedAssignmentId}
                  onChange={(e) => setSelectedAssignmentId(e.target.value)}
                  className={fieldInputClass(false)}
                >
                  {workspace.assignments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.academicGroup.gradeLevel.name} {a.academicGroup.code} · {a.subject.name} (
                      {a.teacherName})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Periodo Académico" required>
                <SearchableSelect
                  value={formPeriodId}
                  onChange={(e) => setFormPeriodId(e.target.value)}
                  className={fieldInputClass(false)}
                >
                  {visiblePeriods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.status})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Alcance al Publicar en Planilla">
                <SearchableSelect
                  value={targetScope}
                  onChange={(e) => setTargetScope(e.target.value as LessonPlanTargetScopeCode)}
                  className={fieldInputClass(false)}
                >
                  {LESSON_PLAN_TARGET_SCOPES.map((sc) => (
                    <option key={sc} value={sc}>
                      {LESSON_PLAN_TARGET_SCOPE_LABELS[sc]}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Semanas estimadas">
                <input
                  type="number"
                  min={1}
                  max={40}
                  value={estimatedWeeks}
                  onChange={(e) => setEstimatedWeeks(e.target.value)}
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Título de la Planeación / Unidad" required className="sm:col-span-2">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej. Unidad 1 — Pensamiento Numérico y Sistemas de Numeración"
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Estándares Básicos de Competencias (EBC) y DBA MEN">
                <textarea
                  rows={3}
                  value={standardsDba}
                  onChange={(e) => setStandardsDba(e.target.value)}
                  placeholder="Derechos Básicos de Aprendizaje y estándares MEN que aborda este periodo..."
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Objetivos de Aprendizaje">
                <textarea
                  rows={3}
                  value={learningObjectives}
                  onChange={(e) => setLearningObjectives(e.target.value)}
                  placeholder="Qué sabrán y sabrán hacer los estudiantes al finalizar el periodo..."
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Ejes Temáticos y Contenidos">
                <textarea
                  rows={3}
                  value={thematicUnits}
                  onChange={(e) => setThematicUnits(e.target.value)}
                  placeholder="Temas y subtemas semana a semana..."
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Metodología y Estrategias Didácticas">
                <textarea
                  rows={3}
                  value={methodology}
                  onChange={(e) => setMethodology(e.target.value)}
                  placeholder="Aprendizaje basado en problemas, talleres guiados, laboratorios..."
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Recursos y Materiales">
                <textarea
                  rows={2}
                  value={resources}
                  onChange={(e) => setResources(e.target.value)}
                  placeholder="Guías impresas, textos, recursos digitales, material manipulativo..."
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Ajustes Razonables DUA / PIAR (Decreto 1421)">
                <textarea
                  rows={2}
                  value={piarStrategies}
                  onChange={(e) => setPiarStrategies(e.target.value)}
                  placeholder="Estrategias de flexibilización y apoyos pedagógicos previstos..."
                  className={fieldInputClass(false)}
                />
              </FormField>
            </div>
          )}

          {editorSubTab === 'PERFORMANCES' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-600">
                  Define los desempeños de aprendizaje que se crearán automáticamente en el banco del
                  periodo al publicar esta planeación.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setPerfsDraft((prev) => [
                      ...prev,
                      {
                        tempKey: `perf_${Date.now()}_${prev.length}`,
                        code: `DES-${String(prev.length + 1).padStart(2, '0')}`,
                        title: '',
                        description: '',
                        dimension: 'COGNITIVO',
                        weightPct: '',
                        isPiarAdapted: false,
                        piarNotes: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar Desempeño
                </button>
              </div>

              {perfsDraft.map((p, idx) => (
                <div
                  key={p.tempKey}
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-blue-800">
                      Desempeño #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPerfsDraft((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-lg p-1 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <FormField label="Código">
                      <input
                        value={p.code}
                        onChange={(e) => {
                          const next = [...perfsDraft];
                          next[idx] = { ...next[idx], code: e.target.value.toUpperCase() };
                          setPerfsDraft(next);
                        }}
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <FormField label="Dimensión">
                      <SearchableSelect
                        value={p.dimension}
                        onChange={(e) => {
                          const next = [...perfsDraft];
                          next[idx] = {
                            ...next[idx],
                            dimension: e.target.value as PerformanceDimensionCode,
                          };
                          setPerfsDraft(next);
                        }}
                        className={fieldInputClass(false)}
                      >
                        {PERFORMANCE_DIMENSIONS.map((d) => (
                          <option key={d} value={d}>
                            {PERFORMANCE_DIMENSION_LABELS[d]}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                    <FormField label="Título corto" className="sm:col-span-2">
                      <input
                        value={p.title}
                        onChange={(e) => {
                          const next = [...perfsDraft];
                          next[idx] = { ...next[idx], title: e.target.value };
                          setPerfsDraft(next);
                        }}
                        placeholder="Ej. Resolución de problemas con fracciones"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                  <FormField label="Descripción pedagógica del desempeño">
                    <textarea
                      rows={2}
                      value={p.description}
                      onChange={(e) => {
                        const next = [...perfsDraft];
                        next[idx] = { ...next[idx], description: e.target.value };
                        setPerfsDraft(next);
                      }}
                      placeholder="Redacción observable que aparecerá en el boletín escolar..."
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                </div>
              ))}
            </div>
          )}

          {editorSubTab === 'ACTIVITIES' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  Planifica las actividades evaluativas (vinculadas a los componentes SIEE y a los
                  desempeños definidos en el paso anterior).
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setActsDraft((prev) => [
                      ...prev,
                      {
                        componentCode: effectiveComps[0]?.code ?? 'COGNITIVO',
                        activityCategory: 'TAREA',
                        deliveryMode: 'PRESENCIAL_FISICA',
                        isPeriodExam: false,
                        title: '',
                        description: '',
                        evaluationCriteria: '',
                        weightPct: '100',
                        plannedDueDate: '',
                        linkedPerformanceKeys: perfsDraft[0] ? [perfsDraft[0].tempKey] : [],
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar Actividad Planificada
                </button>
              </div>

              {actsDraft.map((act, idx) => (
                <div
                  key={idx}
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-violet-800">
                      Actividad #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActsDraft((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-lg p-1 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <FormField label="Título de la actividad" className="sm:col-span-2">
                      <input
                        value={act.title}
                        onChange={(e) => {
                          const next = [...actsDraft];
                          next[idx] = { ...next[idx], title: e.target.value };
                          setActsDraft(next);
                        }}
                        placeholder="Ej. Taller aplicado de fracciones o Evaluación Bimestral"
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField label="Componente SIEE">
                      <SearchableSelect
                        value={act.componentCode}
                        onChange={(e) => {
                          const code = e.target.value;
                          const matched = effectiveComps.find((c) => c.code === code);
                          const next = [...actsDraft];
                          next[idx] = {
                            ...next[idx],
                            componentCode: code,
                            isPeriodExam: Boolean(matched?.isPeriodExam),
                          };
                          setActsDraft(next);
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Sin componente específico</option>
                        {effectiveComps.map((c) => (
                          <option key={c.id} value={c.code}>
                            {c.name} ({c.weightPct}%) {c.isPeriodExam ? '★' : ''}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Tipo de Actividad (MEN)">
                      <SearchableSelect
                        value={act.activityCategory}
                        onChange={(e) => {
                          const next = [...actsDraft];
                          next[idx] = {
                            ...next[idx],
                            activityCategory: e.target.value as ActivityCategoryCode,
                          };
                          setActsDraft(next);
                        }}
                        className={fieldInputClass(false)}
                      >
                        {ACTIVITY_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {ACTIVITY_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Modalidad de Entrega">
                      <SearchableSelect
                        value={act.deliveryMode}
                        onChange={(e) => {
                          const next = [...actsDraft];
                          next[idx] = {
                            ...next[idx],
                            deliveryMode: e.target.value as ActivityDeliveryModeCode,
                          };
                          setActsDraft(next);
                        }}
                        className={fieldInputClass(false)}
                      >
                        {ACTIVITY_DELIVERY_MODES.map((dm) => (
                          <option key={dm} value={dm}>
                            {ACTIVITY_DELIVERY_MODE_LABELS[dm].label}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Fecha tentativa">
                      <input
                        type="date"
                        value={act.plannedDueDate}
                        onChange={(e) => {
                          const next = [...actsDraft];
                          next[idx] = { ...next[idx], plannedDueDate: e.target.value };
                          setActsDraft(next);
                        }}
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>

                  <FormField label="Descripción / Consigna para el estudiante">
                    <textarea
                      rows={2}
                      value={act.description}
                      onChange={(e) => {
                        const next = [...actsDraft];
                        next[idx] = { ...next[idx], description: e.target.value };
                        setActsDraft(next);
                      }}
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  {perfsDraft.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold text-slate-700">
                        Vínculo Dual — Desempeños que evalúa esta actividad:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {perfsDraft.map((p) => {
                          const checked = act.linkedPerformanceKeys.includes(p.tempKey);
                          return (
                            <label
                              key={p.tempKey}
                              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                                checked
                                  ? 'border-blue-500 bg-blue-50 text-blue-900'
                                  : 'border-slate-200 bg-white text-slate-600'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = [...actsDraft];
                                  const curr = next[idx].linkedPerformanceKeys;
                                  next[idx] = {
                                    ...next[idx],
                                    linkedPerformanceKeys: e.target.checked
                                      ? [...curr, p.tempKey]
                                      : curr.filter((k) => k !== p.tempKey),
                                  };
                                  setActsDraft(next);
                                }}
                                className="h-3.5 w-3.5"
                              />
                              {p.code}: {p.title || 'Sin título'}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Barra inferior de guardado / envío */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setMainTab('LIST')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Volver al listado
            </button>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePlan(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                Guardar Borrador
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePlan(true)}
                className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Send className="h-4 w-4" />
                {workspace.lessonPlanApprovalMode === 'AUTO_APPROVE'
                  ? 'Guardar, Aprobar y Publicar'
                  : 'Guardar y Enviar a Coordinación'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE INSPECCIÓN Y REVISIÓN DE COORDINACIÓN */}
      {inspectPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">{inspectPlan.title}</h3>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${STATUS_BADGE[inspectPlan.status]}`}
                  >
                    {LESSON_PLAN_STATUS_LABELS[inspectPlan.status]} · v{inspectPlan.version}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {inspectPlan.subject.name} · {inspectPlan.gradeLevel.name} ·{' '}
                  {inspectPlan.academicPeriod.name} · Docente: {inspectPlan.teacher.fullName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectPlan(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6 text-xs">
              {inspectPlan.reviewNotes && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-950">
                  <p className="font-bold">Observación de Coordinación Académica:</p>
                  <p className="mt-1 whitespace-pre-line">{inspectPlan.reviewNotes}</p>
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                {inspectPlan.standardsDba && (
                  <div className="rounded-xl border border-slate-200 p-3.5">
                    <p className="font-bold text-slate-800">Estándares / DBA MEN</p>
                    <p className="mt-1 whitespace-pre-line text-slate-600">{inspectPlan.standardsDba}</p>
                  </div>
                )}
                {inspectPlan.learningObjectives && (
                  <div className="rounded-xl border border-slate-200 p-3.5">
                    <p className="font-bold text-slate-800">Objetivos de Aprendizaje</p>
                    <p className="mt-1 whitespace-pre-line text-slate-600">
                      {inspectPlan.learningObjectives}
                    </p>
                  </div>
                )}
                {inspectPlan.thematicUnits && (
                  <div className="rounded-xl border border-slate-200 p-3.5">
                    <p className="font-bold text-slate-800">Ejes Temáticos</p>
                    <p className="mt-1 whitespace-pre-line text-slate-600">{inspectPlan.thematicUnits}</p>
                  </div>
                )}
                {inspectPlan.methodology && (
                  <div className="rounded-xl border border-slate-200 p-3.5">
                    <p className="font-bold text-slate-800">Metodología y Recursos</p>
                    <p className="mt-1 whitespace-pre-line text-slate-600">
                      {inspectPlan.methodology}
                      {inspectPlan.resources ? `\n\nRecursos: ${inspectPlan.resources}` : ''}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <h4 className="mb-2 font-bold text-slate-900">
                  Desempeños Planificados ({inspectPlan.performances.length})
                </h4>
                <div className="space-y-2">
                  {inspectPlan.performances.map((p) => (
                    <div key={p.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <span className="font-mono font-bold text-blue-800">{p.code}</span>{' '}
                      <strong className="text-slate-900">{p.title}</strong>
                      <p className="mt-0.5 text-slate-600">{p.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="mb-2 font-bold text-slate-900">
                  Actividades Evaluativas Planificadas ({inspectPlan.activities.length})
                </h4>
                <div className="space-y-2">
                  {inspectPlan.activities.map((a) => (
                    <div key={a.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-slate-900">{a.title}</strong>
                        <div className="flex gap-1.5">
                          {a.componentCode && (
                            <span className="rounded-full bg-blue-100 px-2 py-0.5 font-mono text-[10px] font-bold text-blue-800">
                              {a.componentCode}
                            </span>
                          )}
                          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            {ACTIVITY_DELIVERY_MODE_LABELS[a.deliveryMode].shortLabel}
                          </span>
                        </div>
                      </div>
                      {a.description && <p className="mt-1 text-slate-600">{a.description}</p>}
                    </div>
                  ))}
                </div>
              </div>

              {inspectPlan.reviewLogs.length > 0 && (
                <div>
                  <h4 className="mb-2 flex items-center gap-1.5 font-bold text-slate-900">
                    <History className="h-4 w-4 text-slate-500" />
                    Historial de Revisiones
                  </h4>
                  <div className="space-y-1.5">
                    {inspectPlan.reviewLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px]"
                      >
                        <span>
                          <strong>{log.actorName}</strong> · {log.action} ({log.fromStatus} →{' '}
                          {log.toStatus})
                          {log.notes ? ` — ${log.notes}` : ''}
                        </span>
                        <span className="text-slate-400">
                          {new Date(log.createdAt).toLocaleString('es-CO')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Panel de decisión de Coordinación */}
              {inspectPlan.status === 'SUBMITTED' && workspace.canReview && (
                <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4">
                  <FormField
                    label="Observaciones de Coordinación Académica"
                    hint="Obligatorio (mín. 10 caracteres) al devolver con observaciones; opcional al aprobar."
                  >
                    <textarea
                      rows={3}
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      placeholder="Escribe comentarios pedagógicos o ajustes requeridos..."
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      disabled={reviewing}
                      onClick={() => void handleReviewAction('REQUEST_CHANGES')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Devolver con Observaciones
                    </button>
                    <button
                      type="button"
                      disabled={reviewing}
                      onClick={() => void handleReviewAction('APPROVE')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Solo Aprobar
                    </button>
                    <button
                      type="button"
                      disabled={reviewing}
                      onClick={() => void handleReviewAction('APPROVE_AND_PUBLISH')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-violet-500 disabled:opacity-50"
                    >
                      <Rocket className="h-3.5 w-3.5" />
                      Aprobar y Publicar en Planilla (1 clic)
                    </button>
                  </div>
                </div>
              )}

              {inspectPlan.status === 'APPROVED' && workspace.canPublish && (
                <div className="flex items-center justify-between rounded-xl border border-violet-200 bg-violet-50 p-4">
                  <p className="text-xs font-semibold text-violet-950">
                    Planeación aprobada y lista para publicar en {inspectPlan.eligibleAssignments.length}{' '}
                    grupo(s).
                  </p>
                  <button
                    type="button"
                    disabled={reviewing}
                    onClick={() => void handlePublishApproved(inspectPlan.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                  >
                    <Rocket className="h-4 w-4" />
                    Publicar en Planilla
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {loadingInspect && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/30">
          <Loader2 className="h-8 w-8 animate-spin text-white" />
        </div>
      )}
    </div>
  );
}
