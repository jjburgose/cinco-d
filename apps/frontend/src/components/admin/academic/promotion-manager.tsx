'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import { parseSimatNumericOrder } from '@cincod/shared-validation';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type {
  PromotionExecuteBatchResult,
  PromotionTargetGroupOption,
  PromotionWorkspaceCandidate,
  PromotionWorkspaceResponse,
} from './types';

type PromotionDecision = 'PROMOVIDO' | 'REPROBADO' | 'GRADUADO';
type PromotionFilterMode =
  | 'PENDING'
  | 'READY'
  | 'PROMOVIDO'
  | 'REPROBADO'
  | 'NO_GRADES'
  | 'PROCESSED'
  | 'ALL';

const STATUS_BADGE: Record<string, string> = {
  MATRICULADO: 'bg-emerald-100 text-emerald-800',
  INSCRITO: 'bg-blue-100 text-blue-800',
  PROMOVIDO: 'bg-teal-100 text-teal-800',
  REPROBADO: 'bg-rose-100 text-rose-800',
  GRADUADO: 'bg-purple-100 text-purple-800',
};

interface PromotionManagerProps {
  token: string;
  admissionsEnabled?: boolean;
  onGoToYears?: () => void;
  onGoToGroups?: () => void;
  onGoToPromotionSettings?: () => void;
  onGoToGradebook?: () => void;
  onGoToInscriptions?: () => void;
}

export function PromotionManager({
  token,
  admissionsEnabled = true,
  onGoToYears,
  onGoToGroups,
  onGoToPromotionSettings,
  onGoToGradebook,
  onGoToInscriptions,
}: PromotionManagerProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [workspace, setWorkspace] = useState<PromotionWorkspaceResponse | null>(null);

  // Filtros dependientes en cascada (Año vigente fijo: Sede => Jornada => Grado => Grupo)
  const [campusFilter, setCampusFilter] = useState('');
  const [shiftFilter, setShiftFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [filterMode, setFilterMode] = useState<PromotionFilterMode>('PENDING');

  // Selección y overrides por fila
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [decisionOverrides, setDecisionOverrides] = useState<Record<string, PromotionDecision>>({});
  const [targetGroupOverrides, setTargetGroupOverrides] = useState<Record<string, string>>({});
  const [skipNextYearById, setSkipNextYearById] = useState<Record<string, boolean>>({});
  const [bulkTargetGroupId, setBulkTargetGroupId] = useState('');
  const [lastResult, setLastResult] = useState<PromotionExecuteBatchResult | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (campusFilter) qs.set('campusId', campusFilter);
      if (shiftFilter) qs.set('shiftId', shiftFilter);
      if (gradeFilter) qs.set('gradeLevelId', gradeFilter);
      if (groupFilter) qs.set('academicGroupId', groupFilter);
      qs.set('filterMode', filterMode);

      const res = await apiFetch<PromotionWorkspaceResponse>(
        `/api/enrollments/promotion-workspace?${qs.toString()}`,
        { token },
      );
      setWorkspace(res);

      // Inicializar decisiones y grupos destino sugeridos para cada fila
      const nextDecisions: Record<string, PromotionDecision> = {};
      const nextGroups: Record<string, string> = {};
      for (const c of res.candidates) {
        const initialDec: PromotionDecision =
          c.isAlreadyProcessed &&
          (c.currentStatus === 'PROMOVIDO' ||
            c.currentStatus === 'REPROBADO' ||
            c.currentStatus === 'GRADUADO')
            ? (c.currentStatus as PromotionDecision)
            : (c.suggestedDecision ?? 'PROMOVIDO');
        nextDecisions[c.enrollmentId] = initialDec;

        if (initialDec === 'REPROBADO') {
          const existingSameGrade =
            c.targetEnrollment &&
            c.repeatTargetGrade &&
            c.targetEnrollment.gradeLevelId === c.repeatTargetGrade.id
              ? c.targetEnrollment.academicGroupId
              : null;
          const gid = existingSameGrade ?? c.suggestedRepeatGroupId ?? '';
          if (gid) nextGroups[c.enrollmentId] = gid;
        } else if (!c.isTerminalGrade) {
          const existingNextGrade =
            c.targetEnrollment &&
            c.promotionTargetGrade &&
            c.targetEnrollment.gradeLevelId === c.promotionTargetGrade.id
              ? c.targetEnrollment.academicGroupId
              : null;
          const gid = existingNextGrade ?? c.suggestedPromotionGroupId ?? '';
          if (gid) nextGroups[c.enrollmentId] = gid;
        }
      }
      setDecisionOverrides(nextDecisions);
      setTargetGroupOverrides(nextGroups);
      setSkipNextYearById({});
      setSelectedIds([]);
      setBulkTargetGroupId('');
    } catch (err) {
      toast.error(
        'Error cargando Promoción y Reprobación',
        err instanceof Error ? err.message : 'Verifica la conexión con el servidor.',
      );
      setWorkspace(null);
    } finally {
      setLoading(false);
    }
  }, [token, campusFilter, shiftFilter, gradeFilter, groupFilter, filterMode, toast]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Derivación en cascada de filtros del año VIGENTE (Sede => Jornada => Grado => Grupo)
  const sourceCascade = useMemo(() => {
    const groups = workspace?.sourceGroups ?? [];

    const campusMap = new Map<string, { id: string; code: string; name: string }>();
    for (const g of groups) {
      if (!campusMap.has(g.campusId)) {
        campusMap.set(g.campusId, { id: g.campusId, code: g.campusCode, name: g.campusName });
      }
    }
    const campuses = Array.from(campusMap.values()).sort((a, b) => a.name.localeCompare(b.name));

    const byCampus = campusFilter ? groups.filter((g) => g.campusId === campusFilter) : groups;
    const shiftMap = new Map<
      string,
      { id: string; name: string; simatCode: string | null }
    >();
    for (const g of byCampus) {
      if (!shiftMap.has(g.shiftId)) {
        shiftMap.set(g.shiftId, { id: g.shiftId, name: g.shiftName, simatCode: g.shiftSimatCode });
      }
    }
    const shifts = Array.from(shiftMap.values()).sort(
      (a, b) =>
        parseSimatNumericOrder(a.simatCode, 999) - parseSimatNumericOrder(b.simatCode, 999) ||
        a.name.localeCompare(b.name),
    );

    const byShift = shiftFilter ? byCampus.filter((g) => g.shiftId === shiftFilter) : byCampus;
    const gradeMap = new Map<
      string,
      { id: string; name: string; simatGradeCode: string | null; sortOrder: number }
    >();
    for (const g of byShift) {
      if (!gradeMap.has(g.gradeLevelId)) {
        gradeMap.set(g.gradeLevelId, {
          id: g.gradeLevelId,
          name: g.gradeName,
          simatGradeCode: g.gradeSimatCode,
          sortOrder: g.gradeSortOrder,
        });
      }
    }
    const grades = Array.from(gradeMap.values()).sort(
      (a, b) =>
        parseSimatNumericOrder(a.simatGradeCode, a.sortOrder) -
          parseSimatNumericOrder(b.simatGradeCode, b.sortOrder) || a.name.localeCompare(b.name),
    );

    const matchingGroups = gradeFilter
      ? byShift.filter((g) => g.gradeLevelId === gradeFilter)
      : byShift;

    return { campuses, shifts, grades, groups: matchingGroups };
  }, [workspace?.sourceGroups, campusFilter, shiftFilter, gradeFilter]);

  const getEffectiveDecision = useCallback(
    (c: PromotionWorkspaceCandidate): PromotionDecision =>
      decisionOverrides[c.enrollmentId] ?? c.suggestedDecision ?? 'PROMOVIDO',
    [decisionOverrides],
  );

  const getExpectedTargetGrade = useCallback(
    (c: PromotionWorkspaceCandidate, decision: PromotionDecision) => {
      if (decision === 'REPROBADO') return c.repeatTargetGrade;
      if (c.isTerminalGrade) return null;
      return c.promotionTargetGrade;
    },
    [],
  );

  const isRowReadyToExecute = useCallback(
    (c: PromotionWorkspaceCandidate) => {
      if (!c.canProcess || !c.hasRequiredGrades) return false;
      const dec = getEffectiveDecision(c);
      const skipTarget = Boolean(skipNextYearById[c.enrollmentId]);
      const needsTargetInscription = !skipTarget && !(c.isTerminalGrade && dec !== 'REPROBADO');
      if (!needsTargetInscription) return true;
      const expectedGrade = getExpectedTargetGrade(c, dec);
      if (!expectedGrade) return false;
      return Boolean(targetGroupOverrides[c.enrollmentId]);
    },
    [getEffectiveDecision, getExpectedTargetGrade, skipNextYearById, targetGroupOverrides],
  );

  const candidates = workspace?.candidates ?? [];
  const selectableCandidates = useMemo(
    () => candidates.filter((c) => isRowReadyToExecute(c)),
    [candidates, isRowReadyToExecute],
  );
  const selectableIdSet = useMemo(
    () => new Set(selectableCandidates.map((c) => c.enrollmentId)),
    [selectableCandidates],
  );
  const activeSelectedIds = useMemo(
    () => selectedIds.filter((id) => selectableIdSet.has(id)),
    [selectedIds, selectableIdSet],
  );
  const allSelectableSelected =
    selectableCandidates.length > 0 && activeSelectedIds.length === selectableCandidates.length;

  // Conteo por decisión de los seleccionados
  const selectedBreakdown = useMemo(() => {
    let promoted = 0;
    let failed = 0;
    let graduated = 0;
    let willInscribe = 0;
    for (const c of candidates) {
      if (!activeSelectedIds.includes(c.enrollmentId)) continue;
      const dec = getEffectiveDecision(c);
      if (dec === 'PROMOVIDO') promoted += 1;
      else if (dec === 'REPROBADO') failed += 1;
      else graduated += 1;
      const skip = Boolean(skipNextYearById[c.enrollmentId]);
      if (!skip && !(c.isTerminalGrade && dec !== 'REPROBADO')) {
        willInscribe += 1;
      }
    }
    return { promoted, failed, graduated, willInscribe };
  }, [candidates, activeSelectedIds, getEffectiveDecision, skipNextYearById]);

  // Detectar si los seleccionados con destino comparten 1 único grado destino para asignación masiva en 1 clic
  const selectedTargetGradeInfo = useMemo(() => {
    const selectedItems = candidates.filter((c) => activeSelectedIds.includes(c.enrollmentId));
    const gradeIds = new Set<string>();
    let gradeName = '';
    for (const c of selectedItems) {
      const dec = getEffectiveDecision(c);
      const skip = Boolean(skipNextYearById[c.enrollmentId]);
      if (skip || (c.isTerminalGrade && dec !== 'REPROBADO')) continue;
      const g = getExpectedTargetGrade(c, dec);
      if (g) {
        gradeIds.add(g.id);
        gradeName = g.name;
      }
    }
    if (gradeIds.size !== 1) return null;
    const [gradeId] = Array.from(gradeIds);
    const options: PromotionTargetGroupOption[] = workspace?.targetGroupsByGrade[gradeId] ?? [];
    return { gradeId, gradeName, options };
  }, [
    candidates,
    activeSelectedIds,
    getEffectiveDecision,
    getExpectedTargetGrade,
    skipNextYearById,
    workspace?.targetGroupsByGrade,
  ]);

  function handleChangeRowDecision(c: PromotionWorkspaceCandidate, nextDec: PromotionDecision) {
    setDecisionOverrides((prev) => ({ ...prev, [c.enrollmentId]: nextDec }));
    setTargetGroupOverrides((prev) => {
      const next = { ...prev };
      if (nextDec === 'REPROBADO') {
        if (c.suggestedRepeatGroupId) next[c.enrollmentId] = c.suggestedRepeatGroupId;
        else delete next[c.enrollmentId];
      } else if (!c.isTerminalGrade) {
        if (c.suggestedPromotionGroupId) next[c.enrollmentId] = c.suggestedPromotionGroupId;
        else delete next[c.enrollmentId];
      } else {
        delete next[c.enrollmentId];
      }
      return next;
    });
  }

  async function handleExecutePromotion() {
    if (!workspace?.sourceYear || !workspace?.targetYear || activeSelectedIds.length === 0) return;

    const items = activeSelectedIds
      .map((id) => {
        const c = candidates.find((row) => row.enrollmentId === id);
        if (!c) return null;
        const decision = getEffectiveDecision(c);
        const skipNextYearInscription = Boolean(skipNextYearById[id]);
        const needsTarget = !skipNextYearInscription && !(c.isTerminalGrade && decision !== 'REPROBADO');
        return {
          enrollmentId: id,
          decision,
          targetAcademicGroupId: needsTarget ? (targetGroupOverrides[id] ?? null) : null,
          skipNextYearInscription,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    if (items.length === 0) return;

    setSubmitting(true);
    setLastResult(null);
    try {
      const res = await apiFetch<PromotionExecuteBatchResult>('/api/enrollments/promotion-execute', {
        method: 'POST',
        token,
        body: {
          sourceAcademicYearId: workspace.sourceYear.id,
          targetAcademicYearId: workspace.targetYear.id,
          items,
        },
      });
      setLastResult(res);
      if (res.processedCount > 0) {
        toast.success(
          'Promoción y Reprobación aplicada',
          `${res.processedCount} estudiante(s) procesados (${res.countsByDecision.PROMOVIDO} promovidos · ${res.countsByDecision.REPROBADO} reprobados) · ${res.targetInscriptionsCreated + res.targetInscriptionsUpdated} inscrito(s) (Antiguos) en ${workspace.targetYear.yearCode}.`,
        );
      } else {
        toast.warning(
          'No se procesaron estudiantes',
          res.skipped[0]?.reason ?? 'Revisa las observaciones del lote.',
        );
      }
      await loadWorkspace();
    } catch (err) {
      toast.error(
        'Error ejecutando Promoción y Reprobación',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const preconditions = workspace?.preconditions;
  const ruleConfig = workspace?.ruleConfig;
  const summary = workspace?.summary;

  return (
    <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Encabezado principal */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <GraduationCap className="h-5 w-5 text-indigo-600" />
            Promoción y Reprobación Escolar
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Evalúa el año lectivo <strong>VIGENTE</strong> con la regla institucional configurada, aplica
            <strong> PROMOVIDO / REPROBADO</strong> y registra automáticamente a los estudiantes en el año
            en <strong>INSCRIPCIÓN</strong> como <strong>INSCRITO (Antiguo)</strong> sin descontar cupo.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadWorkspace()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Recargar
        </button>
      </div>

      {/* Tarjeta permanente: Año Origen => Año Destino + Regla de Promoción Configurada */}
      {workspace && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div
            className={`rounded-xl border p-4 text-xs ${
              preconditions?.readyToExecute
                ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                : 'border-amber-300 bg-amber-50/80 text-amber-950'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 font-bold uppercase tracking-wide">
                <Calendar className="h-4 w-4 shrink-0" />
                Flujo de Años Lectivos
              </p>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  preconditions?.readyToExecute
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-600 text-white'
                }`}
              >
                {preconditions?.readyToExecute ? 'Listo para promocionar' : 'Condición inicial pendiente'}
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-sm font-bold">
              <span className="rounded-lg bg-white px-2.5 py-1 text-slate-900 shadow-sm ring-1 ring-slate-200">
                {workspace.sourceYear
                  ? `${workspace.sourceYear.yearCode} — ${workspace.sourceYear.name} (VIGENTE)`
                  : 'Sin año VIGENTE'}
              </span>
              <ArrowRight className="h-4 w-4 text-slate-500" />
              <span className="rounded-lg bg-white px-2.5 py-1 text-indigo-900 shadow-sm ring-1 ring-indigo-200">
                {workspace.targetYear
                  ? `${workspace.targetYear.yearCode} — ${workspace.targetYear.name} (INSCRIPCIÓN)`
                  : 'Sin año en INSCRIPCIÓN'}
              </span>
            </div>

            {preconditions && !preconditions.readyToExecute && (
              <div className="mt-3 space-y-2">
                <ul className="space-y-1 text-[11px] font-medium text-amber-950">
                  {preconditions.missingReasons.map((reason, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2 pt-1">
                  {(!preconditions.hasCurrentYear || !preconditions.hasInscriptionYear) && onGoToYears && (
                    <button
                      type="button"
                      onClick={onGoToYears}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                    >
                      Ir a Años Lectivos
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {preconditions.hasInscriptionYear && !preconditions.hasTargetGroups && onGoToGroups && (
                    <button
                      type="button"
                      onClick={onGoToGroups}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                    >
                      Ir a Grupos y Cupos (Clonar Oferta)
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {preconditions?.readyToExecute && (
              <p className="mt-2 text-[11px] text-emerald-900">
                Al ejecutar el proceso, cada estudiante se registrará en{' '}
                <strong>{workspace.targetYear?.yearCode}</strong> siempre en estado{' '}
                <strong>INSCRITO (Antiguo)</strong> (promovidos al grado siguiente SIMAT y reprobados al
                mismo grado).
              </p>
            )}
          </div>

          {ruleConfig && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 text-xs text-indigo-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 font-bold uppercase tracking-wide">
                  <Info className="h-4 w-4 shrink-0 text-indigo-700" />
                  Condición de Cálculo Configurada
                </p>
                {onGoToPromotionSettings && (
                  <button
                    type="button"
                    onClick={onGoToPromotionSettings}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                  >
                    <Sliders className="h-3 w-3" />
                    Cambiar criterio
                  </button>
                )}
              </div>

              <p className="mt-2 text-sm font-bold text-slate-900">{ruleConfig.ruleLabel}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-indigo-900">
                {ruleConfig.ruleSummaryText}
              </p>

              <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                <span className="rounded bg-white px-2 py-0.5 text-slate-700 ring-1 ring-indigo-200">
                  Escala: {ruleConfig.scaleName} (mín. {ruleConfig.passingScore.toFixed(ruleConfig.decimalPlaces)})
                </span>
                <span className="rounded bg-white px-2 py-0.5 text-slate-700 ring-1 ring-indigo-200">
                  Fuente: {ruleConfig.ruleSource === 'INFORME_FINAL' ? 'Informe Final (con nivelaciones)' : 'Promedio de Periodos'}
                </span>
                <span className="rounded bg-red-100 px-2 py-0.5 text-red-900">
                  Sin notas: bloqueado
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Resumen de contadores */}
      {summary && (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-slate-500">Pendientes por procesar</p>
            <p className="mt-0.5 text-lg font-bold text-slate-900">{summary.pendingCount}</p>
            <p className="text-[10px] text-slate-500">{summary.readyToProcessCount} listos con notas</p>
          </div>
          <div className="rounded-xl border border-teal-200 bg-teal-50/60 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-teal-800">Sugeridos Promovido</p>
            <p className="mt-0.5 text-lg font-bold text-teal-900">
              {summary.suggestedPromotedCount + summary.suggestedGraduatedCount}
            </p>
            <p className="text-[10px] text-teal-700">
              {summary.suggestedGraduatedCount > 0
                ? `Incluye ${summary.suggestedGraduatedCount} graduado(s)`
                : 'Pasan al grado siguiente'}
            </p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/60 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-rose-800">Sugeridos Reprobado</p>
            <p className="mt-0.5 text-lg font-bold text-rose-900">{summary.suggestedFailedCount}</p>
            <p className="text-[10px] text-rose-700">Repiten mismo grado</p>
          </div>
          <div className="rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-red-800">Bloqueados sin notas</p>
            <p className="mt-0.5 text-lg font-bold text-red-900">{summary.blockedNoGradesCount}</p>
            {summary.blockedNoGradesCount > 0 && onGoToGradebook ? (
              <button
                type="button"
                onClick={onGoToGradebook}
                className="text-[10px] font-semibold text-red-700 underline hover:text-red-900"
              >
                Ir a Planillas / Consolidado 5D
              </button>
            ) : (
              <p className="text-[10px] text-red-700">No promovibles sin notas</p>
            )}
          </div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-indigo-800">Ya procesados</p>
            <p className="mt-0.5 text-lg font-bold text-indigo-900">{summary.alreadyProcessedCount}</p>
            <p className="text-[10px] text-indigo-700">Reprocesables si nivelan</p>
          </div>
        </div>
      )}

      {/* Resultado del último lote ejecutado */}
      {lastResult && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold">
                Lote aplicado: {lastResult.processedCount} procesado(s) (
                {lastResult.countsByDecision.PROMOVIDO} promovido(s) ·{' '}
                {lastResult.countsByDecision.REPROBADO} reprobado(s)
                {lastResult.countsByDecision.GRADUADO > 0
                  ? ` · ${lastResult.countsByDecision.GRADUADO} graduado(s)`
                  : ''}
                )
              </p>
              <p className="mt-0.5 text-[11px] text-emerald-900">
                Año en inscripción ({workspace?.targetYear?.yearCode}):{' '}
                <strong>{lastResult.targetInscriptionsCreated}</strong> inscripción(es) nueva(s) creada(s) ·{' '}
                <strong>{lastResult.targetInscriptionsUpdated}</strong> actualizada(s) en estado{' '}
                <strong>INSCRITO (Antiguo)</strong>
                {lastResult.graduatedOrSkippedTargetCount > 0
                  ? ` · ${lastResult.graduatedOrSkippedTargetCount} egreso(s) / sin inscripción siguiente`
                  : ''}
                .
              </p>
            </div>
            <div className="flex items-center gap-2">
              {admissionsEnabled && onGoToInscriptions && (
                <button
                  type="button"
                  onClick={onGoToInscriptions}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  Ver Inscritos en Inscripciones
                </button>
              )}
              <button
                type="button"
                onClick={() => setLastResult(null)}
                className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {lastResult.skipped.length > 0 && (
            <div className="mt-2.5 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-950">
              <p className="font-bold">Omitidos ({lastResult.skippedCount}):</p>
              <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto">
                {lastResult.skipped.map((s) => (
                  <li key={s.enrollmentId}>
                    • <strong>{s.studentName}</strong>: {s.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {lastResult.notes.length > 0 && (
            <div className="mt-2 rounded-lg border border-blue-200 bg-blue-50 p-2.5 text-[11px] text-blue-950">
              <p className="font-bold">Observaciones:</p>
              <ul className="mt-1 max-h-20 space-y-0.5 overflow-y-auto">
                {lastResult.notes.map((n) => (
                  <li key={n.enrollmentId}>
                    • <strong>{n.studentName}</strong>: {n.note}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Filtros en cascada del año VIGENTE */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-5">
        <FormField label="Sede (Año Vigente)">
          <SearchableSelect
            value={campusFilter}
            onChange={(e) => {
              setCampusFilter(e.target.value);
              setShiftFilter('');
              setGradeFilter('');
              setGroupFilter('');
            }}
            className={fieldInputClass(false)}
          >
            <option value="">Todas las sedes ({sourceCascade.campuses.length})</option>
            {sourceCascade.campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.code})
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        <FormField label="Jornada">
          <SearchableSelect
            value={shiftFilter}
            onChange={(e) => {
              setShiftFilter(e.target.value);
              setGradeFilter('');
              setGroupFilter('');
            }}
            className={fieldInputClass(false)}
          >
            <option value="">Todas las jornadas ({sourceCascade.shifts.length})</option>
            {sourceCascade.shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        <FormField label="Grado">
          <SearchableSelect
            value={gradeFilter}
            onChange={(e) => {
              setGradeFilter(e.target.value);
              setGroupFilter('');
            }}
            className={fieldInputClass(false)}
          >
            <option value="">Todos los grados ({sourceCascade.grades.length})</option>
            {sourceCascade.grades.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        <FormField label="Grupo Actual">
          <SearchableSelect
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className={fieldInputClass(false)}
          >
            <option value="">Todos los grupos ({sourceCascade.groups.length})</option>
            {sourceCascade.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        <FormField label="Vista / Estado">
          <SearchableSelect
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as PromotionFilterMode)}
            className={fieldInputClass(false)}
          >
            <option value="PENDING">Pendientes ({summary?.pendingCount ?? 0})</option>
            <option value="READY">Solo listos con notas ({summary?.readyToProcessCount ?? 0})</option>
            <option value="PROMOVIDO">
              Sugeridos Promovido ({summary?.suggestedPromotedCount ?? 0})
            </option>
            <option value="REPROBADO">
              Sugeridos Reprobado ({summary?.suggestedFailedCount ?? 0})
            </option>
            <option value="NO_GRADES">
              Bloqueados sin notas ({summary?.blockedNoGradesCount ?? 0})
            </option>
            <option value="PROCESSED">Ya procesados ({summary?.alreadyProcessedCount ?? 0})</option>
            <option value="ALL">Todos ({summary?.totalStudents ?? 0})</option>
          </SearchableSelect>
        </FormField>
      </div>

      {/* Barra contextual de acción masiva */}
      {activeSelectedIds.length > 0 && (
        <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/80 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-indigo-950">
              <Users className="h-4 w-4 text-indigo-700" />
              <span>
                <strong>{activeSelectedIds.length}</strong> estudiante(s) seleccionados:{' '}
                <strong>{selectedBreakdown.promoted}</strong> Promovido ·{' '}
                <strong>{selectedBreakdown.failed}</strong> Reprobado
                {selectedBreakdown.graduated > 0 ? ` · ${selectedBreakdown.graduated} Graduado` : ''} →{' '}
                <strong>{selectedBreakdown.willInscribe}</strong> quedarán como{' '}
                <strong>INSCRITO (Antiguo)</strong> en {workspace?.targetYear?.yearCode}.
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setSelectedIds([])}
                className="rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                Limpiar selección
              </button>
              <button
                type="button"
                disabled={submitting || !preconditions?.readyToExecute}
                onClick={() => void handleExecutePromotion()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Award className="h-3.5 w-3.5" />
                )}
                {submitting
                  ? 'Aplicando promoción...'
                  : `Aplicar Promoción y Reprobación (${activeSelectedIds.length})`}
              </button>
            </div>
          </div>

          {selectedTargetGradeInfo && selectedTargetGradeInfo.options.length > 0 && (
            <div className="flex flex-wrap items-end gap-2.5 border-t border-indigo-200/70 pt-3">
              <div className="min-w-[260px] flex-1">
                <FormField
                  label={`Asignar mismo Grupo Destino (${selectedTargetGradeInfo.gradeName}) a los seleccionados`}
                >
                  <SearchableSelect
                    value={bulkTargetGroupId}
                    onChange={(e) => setBulkTargetGroupId(e.target.value)}
                    className={fieldInputClass(false)}
                  >
                    <option value="">Selecciona grupo destino en {workspace?.targetYear?.yearCode}...</option>
                    {selectedTargetGradeInfo.options.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label} · {g.campusName} ({g.shiftName}) — {g.enrolledCount}/{g.maxCapacity}
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>
              </div>
              <button
                type="button"
                disabled={!bulkTargetGroupId}
                onClick={() => {
                  if (!bulkTargetGroupId) return;
                  setTargetGroupOverrides((prev) => {
                    const next = { ...prev };
                    for (const id of activeSelectedIds) {
                      const c = candidates.find((row) => row.enrollmentId === id);
                      if (!c) continue;
                      const dec = getEffectiveDecision(c);
                      if (skipNextYearById[id] || (c.isTerminalGrade && dec !== 'REPROBADO')) continue;
                      next[id] = bulkTargetGroupId;
                    }
                    return next;
                  });
                  toast.info(
                    'Grupo destino asignado en lote',
                    `Se aplicó el grupo destino a los estudiantes seleccionados de ${selectedTargetGradeInfo.gradeName}.`,
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-2 text-[11px] font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Aplicar a seleccionados
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tabla principal DataTable */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-indigo-600" />
        </div>
      ) : (
        <DataTable
          title={`Promoción y Reprobación ${workspace?.sourceYear?.yearCode ?? ''} → ${workspace?.targetYear?.yearCode ?? ''}`}
          exportFilename={`promocion_${workspace?.sourceYear?.yearCode ?? 'vigente'}`}
          data={candidates}
          getRowKey={(r) => r.enrollmentId}
          getRowClassName={(r) =>
            activeSelectedIds.includes(r.enrollmentId)
              ? 'bg-indigo-50/70'
              : !r.hasRequiredGrades
                ? 'bg-red-50/30'
                : ''
          }
          emptyMessage="No hay estudiantes que coincidan con los filtros seleccionados."
          columns={[
            {
              key: 'select',
              header: '',
              excludeFromExport: true,
              headerRender: () => (
                <input
                  type="checkbox"
                  checked={allSelectableSelected}
                  disabled={selectableCandidates.length === 0 || !preconditions?.readyToExecute}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIds(selectableCandidates.map((c) => c.enrollmentId));
                    } else {
                      setSelectedIds([]);
                    }
                  }}
                  title={
                    selectableCandidates.length > 0
                      ? `Seleccionar los ${selectableCandidates.length} estudiante(s) listos`
                      : 'No hay estudiantes listos con notas y grupo destino'
                  }
                  className="h-4 w-4 cursor-pointer rounded border-slate-300"
                />
              ),
              render: (r) => {
                const ready = isRowReadyToExecute(r);
                const checked = activeSelectedIds.includes(r.enrollmentId);
                if (!r.hasRequiredGrades) {
                  return (
                    <span
                      title={r.gradeBlockReason ?? 'Sin notas registradas — no se puede promover'}
                      className="inline-flex text-red-500"
                    >
                      <Lock className="h-4 w-4" />
                    </span>
                  );
                }
                return (
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!ready}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds((prev) =>
                          prev.includes(r.enrollmentId) ? prev : [...prev, r.enrollmentId],
                        );
                      } else {
                        setSelectedIds((prev) => prev.filter((id) => id !== r.enrollmentId));
                      }
                    }}
                    title={
                      ready
                        ? 'Seleccionar para aplicar Promoción y Reprobación'
                        : r.processBlockReason ?? 'Asigna primero un grupo destino válido'
                    }
                    className="h-4 w-4 cursor-pointer rounded border-slate-300 disabled:cursor-not-allowed disabled:opacity-40"
                  />
                );
              },
            },
            {
              key: 'student',
              header: 'Estudiante / Grupo Vigente',
              render: (r) => (
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-semibold text-slate-900">{r.student.fullName}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        STATUS_BADGE[r.currentStatus] ?? 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {r.currentStatus}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-500">
                    {r.student.documentType} {r.student.documentNumber} · {r.enrollmentCode}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {r.sourceGroup.label} · {r.sourceGroup.campusName} ({r.sourceGroup.shiftName})
                  </p>
                </div>
              ),
              exportValue: (r) =>
                `${r.student.fullName} (${r.student.documentType} ${r.student.documentNumber}) - ${r.sourceGroup.label}`,
            },
            {
              key: 'grades',
              header: 'Resumen 5D y Cálculo',
              render: (r) => {
                if (!r.hasRequiredGrades) {
                  return (
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[10px] font-bold text-red-800">
                        <Lock className="h-3 w-3" />
                        Sin notas — bloqueado
                      </span>
                      <p className="max-w-xs text-[11px] text-red-700">{r.gradeBlockReason}</p>
                    </div>
                  );
                }
                const decPlaces = ruleConfig?.decimalPlaces ?? 2;
                return (
                  <div className="space-y-1 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-900">
                        Prom. {r.averageScore !== null ? r.averageScore.toFixed(decPlaces) : '—'}
                      </span>
                      <span
                        title={
                          r.failedSubjectNames.length > 0
                            ? `Asignaturas perdidas: ${r.failedSubjectNames.join(', ')}`
                            : 'Ninguna asignatura perdida'
                        }
                        className={`rounded px-2 py-0.5 font-semibold ${
                          r.failedSubjectsCount > 0
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {r.failedSubjectsCount}/{r.evaluatedSubjectsCount} asig. perd.
                      </span>
                      <span
                        title={
                          r.failedAreaNames.length > 0
                            ? `Áreas perdidas: ${r.failedAreaNames.join(', ')}`
                            : 'Ninguna área perdida'
                        }
                        className={`rounded px-2 py-0.5 font-semibold ${
                          r.failedAreasCount > 0
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {r.failedAreasCount}/{r.evaluatedAreasCount} áreas perd.
                      </span>
                    </div>
                    <p className="max-w-xs text-[11px] text-slate-600">{r.calculationReason}</p>
                  </div>
                );
              },
              exportValue: (r) =>
                r.hasRequiredGrades
                  ? `Prom ${r.averageScore ?? '-'} | Asig. perdidas: ${r.failedSubjectsCount}/${r.evaluatedSubjectsCount} | Áreas perdidas: ${r.failedAreasCount}/${r.evaluatedAreasCount} | ${r.calculationReason}`
                  : `BLOQUEADO: ${r.gradeBlockReason ?? 'Sin notas'}`,
            },
            {
              key: 'decision',
              header: `Decisión ${workspace?.sourceYear?.yearCode ?? 'Vigente'}`,
              render: (r) => {
                if (!r.hasRequiredGrades) {
                  return <span className="text-[11px] italic text-slate-400">Requiere notas</span>;
                }
                const dec = getEffectiveDecision(r);
                return (
                  <div className="min-w-[155px] space-y-1">
                    <SearchableSelect
                      value={dec}
                      disabled={!r.canProcess}
                      onChange={(e) =>
                        handleChangeRowDecision(r, e.target.value as PromotionDecision)
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="PROMOVIDO">PROMOVIDO</option>
                      <option value="REPROBADO">REPROBADO</option>
                      {r.isTerminalGrade && workspace?.graduadoActive && (
                        <option value="GRADUADO">GRADUADO</option>
                      )}
                    </SearchableSelect>
                    {r.suggestedDecision && dec !== r.suggestedDecision && (
                      <p className="text-[10px] font-semibold text-amber-700">
                        Ajuste manual (sugerido: {r.suggestedDecision})
                      </p>
                    )}
                  </div>
                );
              },
              exportValue: (r) => (r.hasRequiredGrades ? getEffectiveDecision(r) : 'BLOQUEADO'),
            },
            {
              key: 'target',
              header: `Destino ${workspace?.targetYear?.yearCode ?? 'Inscripción'} (INSCRITO · Antiguo)`,
              render: (r) => {
                if (!r.hasRequiredGrades) {
                  return <span className="text-[11px] text-slate-400">—</span>;
                }
                const dec = getEffectiveDecision(r);
                const isGraduating = r.isTerminalGrade && dec !== 'REPROBADO';
                const skipTarget = Boolean(skipNextYearById[r.enrollmentId]);

                if (isGraduating) {
                  return (
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2.5 py-0.5 text-[10px] font-bold text-purple-800">
                        <GraduationCap className="h-3 w-3" />
                        Egreso / Último grado del ciclo
                      </span>
                      <p className="text-[10px] text-slate-500">
                        Finaliza ciclo; no crea inscripción en {workspace?.targetYear?.yearCode}.
                      </p>
                    </div>
                  );
                }

                const expectedGrade = getExpectedTargetGrade(r, dec);
                const targetOptions = expectedGrade
                  ? workspace?.targetGroupsByGrade[expectedGrade.id] ?? []
                  : [];
                const selectedGroupId = targetGroupOverrides[r.enrollmentId] ?? '';

                return (
                  <div className="min-w-[230px] space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                      <span className="font-semibold text-indigo-900">
                        {expectedGrade ? expectedGrade.name : 'Sin grado destino'} (
                        {dec === 'REPROBADO' ? 'Repitente' : 'Promoción'})
                      </span>
                      {r.targetEnrollment && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            STATUS_BADGE[r.targetEnrollment.status] ?? 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          Ya {r.targetEnrollment.status}
                        </span>
                      )}
                    </div>

                    {!skipTarget ? (
                      targetOptions.length > 0 ? (
                        <SearchableSelect
                          value={selectedGroupId}
                          disabled={r.targetEnrollment?.status === 'MATRICULADO'}
                          onChange={(e) =>
                            setTargetGroupOverrides((prev) => ({
                              ...prev,
                              [r.enrollmentId]: e.target.value,
                            }))
                          }
                          className={fieldInputClass(!selectedGroupId)}
                        >
                          <option value="">Selecciona grupo destino...</option>
                          {targetOptions.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.label} · {g.campusName} ({g.shiftName}) — {g.enrolledCount}/{g.maxCapacity}
                            </option>
                          ))}
                        </SearchableSelect>
                      ) : (
                        <p className="text-[11px] font-semibold text-amber-700">
                          Sin grupos activos para {expectedGrade?.name ?? 'este grado'} en{' '}
                          {workspace?.targetYear?.yearCode}.
                        </p>
                      )
                    ) : (
                      <p className="text-[11px] italic text-slate-500">
                        Solo se actualizará el estado en {workspace?.sourceYear?.yearCode} (no continúa).
                      </p>
                    )}

                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={skipTarget}
                        onChange={(e) =>
                          setSkipNextYearById((prev) => ({
                            ...prev,
                            [r.enrollmentId]: e.target.checked,
                          }))
                        }
                      />
                      No continúa en la institución (no inscribir en {workspace?.targetYear?.yearCode})
                    </label>
                  </div>
                );
              },
              exportValue: (r) => {
                if (!r.hasRequiredGrades) return 'BLOQUEADO';
                const dec = getEffectiveDecision(r);
                if (r.isTerminalGrade && dec !== 'REPROBADO') return 'Egreso de ciclo';
                if (skipNextYearById[r.enrollmentId]) return 'No continúa';
                const expectedGrade = getExpectedTargetGrade(r, dec);
                const opts = expectedGrade ? workspace?.targetGroupsByGrade[expectedGrade.id] ?? [] : [];
                const grp = opts.find((g) => g.id === targetGroupOverrides[r.enrollmentId]);
                return `${expectedGrade?.name ?? '-'} · ${grp?.label ?? 'Sin grupo'}`;
              },
            },
          ]}
        />
      )}
    </div>
  );
}
