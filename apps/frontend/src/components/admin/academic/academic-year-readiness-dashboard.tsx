'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Filter,
  Globe,
  GraduationCap,
  Info,
  Landmark,
  Layers,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  TableProperties,
  UserCog,
  Users,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { getAcademicYearStatusLabel } from '@cincod/shared-types';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type {
  AcademicYearReadinessCheck,
  AcademicYearReadinessData,
  ReadinessCategoryKey,
  ReadinessItemStatus,
} from './types';

interface AcademicYearReadinessDashboardProps {
  token: string;
  selectedYearId?: string;
  onSelectYearId?: (yearId: string) => void;
  refreshKey?: number;
  onNavigate?: (section: string, tab?: string) => void;
  onOpenNewYear?: () => void;
  onEditYearById?: (yearId: string) => void;
}

type FilterMode = 'ALL' | 'PENDING' | 'READY';

const CHECK_ICONS: Record<string, LucideIcon> = {
  ACADEMIC_YEAR_OPEN: Calendar,
  STRUCTURAL_CATALOGS: Building2,
  INSTITUTION_GOVERNANCE_SIGNATURES: Landmark,
  GROUPS_AND_QUOTAS: Users,
  CURRICULUM_PLAN: TableProperties,
  TEACHING_STAFF_AND_LOAD: ClipboardList,
  COORDINATORS_ASSIGNMENT: UserCog,
  GRADING_SCALE_SIEE: SlidersHorizontal,
  ACADEMIC_PERIODS: CalendarClock,
  ENROLLMENT_REQUIREMENTS_AND_RULES: ClipboardCheck,
  PROMOTION_AND_ENROLLMENTS: GraduationCap,
  PUBLIC_ADMISSIONS_PORTAL: Globe,
  TEMPLATES_AND_SMTP: FileText,
};

const CATEGORY_ICONS: Record<ReadinessCategoryKey, LucideIcon> = {
  INSTITUTION_BASE: Landmark,
  ACADEMIC_OFFER: Layers,
  GRADING_SIEE: SlidersHorizontal,
  ENROLLMENT_OPERATIONS: GraduationCap,
};

const STATUS_STYLE: Record<
  ReadinessItemStatus,
  {
    label: string;
    cardClass: string;
    badgeClass: string;
    iconClass: string;
    barClass: string;
    buttonClass: string;
    Icon: LucideIcon;
  }
> = {
  READY: {
    label: 'Listo',
    cardClass: 'border-emerald-200/80 bg-white hover:border-emerald-300',
    badgeClass: 'bg-emerald-100 text-emerald-800',
    iconClass: 'text-emerald-600',
    barClass: 'bg-emerald-500',
    buttonClass:
      'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50',
    Icon: CheckCircle2,
  },
  WARNING: {
    label: 'Pendiente / Parcial',
    cardClass: 'border-amber-200 bg-amber-50/35 hover:border-amber-300',
    badgeClass: 'bg-amber-100 text-amber-900',
    iconClass: 'text-amber-600',
    barClass: 'bg-amber-500',
    buttonClass:
      'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100',
    Icon: AlertTriangle,
  },
  MISSING: {
    label: 'Faltante',
    cardClass: 'border-rose-200 bg-rose-50/40 hover:border-rose-300',
    badgeClass: 'bg-rose-100 text-rose-800',
    iconClass: 'text-rose-600',
    barClass: 'bg-rose-500',
    buttonClass:
      'border-rose-300 bg-rose-600 text-white hover:bg-rose-700',
    Icon: XCircle,
  },
  OPTIONAL: {
    label: 'Opcional',
    cardClass: 'border-slate-200 bg-slate-50/60 hover:border-slate-300',
    badgeClass: 'bg-slate-200 text-slate-700',
    iconClass: 'text-slate-500',
    barClass: 'bg-slate-400',
    buttonClass:
      'border-slate-200 bg-white text-slate-700 hover:bg-slate-100',
    Icon: Info,
  },
};

export function AcademicYearReadinessDashboard({
  token,
  selectedYearId,
  onSelectYearId,
  refreshKey = 0,
  onNavigate,
  onOpenNewYear,
  onEditYearById,
}: AcademicYearReadinessDashboardProps) {
  const toast = useToast();
  const [data, setData] = useState<AcademicYearReadinessData | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');

  const loadReadiness = useCallback(async () => {
    setLoading(true);
    try {
      const qs = selectedYearId
        ? `?academicYearId=${encodeURIComponent(selectedYearId)}`
        : '';
      const res = await apiFetch<AcademicYearReadinessData>(
        `/api/academic/years/readiness${qs}`,
        { token },
      );
      setData(res);
    } catch (err) {
      toast.error(
        'Error consultando alistamiento del año',
        err instanceof Error ? err.message : 'Verifica tu conexión.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, selectedYearId, toast]);

  useEffect(() => {
    void loadReadiness();
  }, [loadReadiness, refreshKey]);

  const filteredChecks = useMemo(() => {
    if (!data) return [];
    if (filterMode === 'PENDING') {
      return data.checks.filter((c) => c.status === 'MISSING' || c.status === 'WARNING');
    }
    if (filterMode === 'READY') {
      return data.checks.filter((c) => c.status === 'READY' || c.status === 'OPTIONAL');
    }
    return data.checks;
  }, [data, filterMode]);

  function handleCheckAction(check: AcademicYearReadinessCheck) {
    if (check.targetSection === 'ACADEMIC_YEARS') {
      if (check.targetTab === 'FORM') {
        onOpenNewYear?.();
        return;
      }
      if (check.targetTab === 'EDIT_TARGET_YEAR' && data?.targetYear?.id) {
        onEditYearById?.(data.targetYear.id);
        return;
      }
    }
    if (check.targetSection && onNavigate) {
      onNavigate(check.targetSection, check.targetTab);
    }
  }

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-6">
        <div className="flex items-center justify-center gap-3 py-8 text-xs text-slate-500">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-blue-600" />
          Evaluando variables requeridas para iniciar el año lectivo...
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { summary, targetYear, inscriptionYear, currentYear } = data;
  const pendingTotal = summary.missingCount + summary.warningCount;

  const heroTone =
    summary.missingRequiredCount > 0
      ? {
          wrap: 'border-rose-200 bg-gradient-to-br from-rose-50/80 via-white to-white',
          badge: 'bg-rose-100 text-rose-800',
          bar: 'bg-rose-500',
          pctText: 'text-rose-700',
        }
      : summary.warningCount > 0
        ? {
            wrap: 'border-amber-200 bg-gradient-to-br from-amber-50/80 via-white to-white',
            badge: 'bg-amber-100 text-amber-900',
            bar: 'bg-amber-500',
            pctText: 'text-amber-800',
          }
        : {
            wrap: 'border-emerald-200 bg-gradient-to-br from-emerald-50/80 via-white to-white',
            badge: 'bg-emerald-100 text-emerald-800',
            bar: 'bg-emerald-500',
            pctText: 'text-emerald-700',
          };

  const canSwitchActiveYear = Boolean(
    inscriptionYear && currentYear && inscriptionYear.id !== currentYear.id && onSelectYearId,
  );

  return (
    <section className="space-y-4">
      {/* Cabecera ejecutiva y progreso general de alistamiento */}
      <div className={`rounded-2xl border p-5 shadow-sm ${heroTone.wrap}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-slate-800" />
              <h2 className="text-base font-bold text-slate-900">
                Dashboard de Alistamiento para Iniciar Año Lectivo
              </h2>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${heroTone.badge}`}
              >
                {summary.missingRequiredCount > 0 ? (
                  <XCircle className="h-3.5 w-3.5" />
                ) : summary.warningCount > 0 ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {summary.statusLabel}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              {targetYear ? (
                <>
                  Evaluando variables requeridas para{' '}
                  <strong className="text-slate-900">
                    {targetYear.name} ({targetYear.yearCode} ·{' '}
                    {getAcademicYearStatusLabel(targetYear.status)})
                  </strong>{' '}
                  · Perfil SIEE:{' '}
                  <span className="font-semibold text-slate-800">{data.gradingProfileName}</span>
                </>
              ) : (
                'Crea el primer año lectivo para verificar el estado de preparación institucional.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canSwitchActiveYear && inscriptionYear && currentYear && (
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-[11px] shadow-xs">
                <button
                  type="button"
                  onClick={() => onSelectYearId?.(inscriptionYear.id)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    targetYear?.id === inscriptionYear.id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  {inscriptionYear.yearCode} · En Inscripción
                </button>
                <button
                  type="button"
                  onClick={() => onSelectYearId?.(currentYear.id)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    targetYear?.id === currentYear.id
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Star className="h-3.5 w-3.5" />
                  {currentYear.yearCode} · Vigente
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void loadReadiness()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>
        </div>

        {/* Barra de progreso global de variables requeridas */}
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700">
              Avance de variables obligatorias ({summary.requiredChecks} variables clave)
            </span>
            <span className={`font-mono text-sm font-bold ${heroTone.pctText}`}>
              {summary.readinessPct}%
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80">
            <div
              className={`h-full rounded-full transition-all duration-500 ${heroTone.bar}`}
              style={{ width: `${Math.max(0, Math.min(100, summary.readinessPct))}%` }}
            />
          </div>
        </div>

        {/* 4 Tarjetas resumen de estado */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'READY' ? 'ALL' : 'READY')}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
              filterMode === 'READY'
                ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-300'
                : 'border-emerald-200/80 bg-white/90 hover:border-emerald-300'
            }`}
          >
            <div>
              <p className="text-[11px] font-medium text-slate-500">Listos</p>
              <p className="text-lg font-bold text-emerald-700">{summary.readyCount}</p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </button>

          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'PENDING' ? 'ALL' : 'PENDING')}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
              filterMode === 'PENDING'
                ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-300'
                : 'border-amber-200/80 bg-white/90 hover:border-amber-300'
            }`}
          >
            <div>
              <p className="text-[11px] font-medium text-slate-500">Observaciones</p>
              <p className="text-lg font-bold text-amber-700">{summary.warningCount}</p>
            </div>
            <AlertTriangle className="h-5 w-5 text-amber-500" />
          </button>

          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'PENDING' ? 'ALL' : 'PENDING')}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
              summary.missingCount > 0
                ? 'border-rose-200 bg-rose-50/70 hover:border-rose-300'
                : 'border-slate-200 bg-white/90 hover:border-slate-300'
            }`}
          >
            <div>
              <p className="text-[11px] font-medium text-slate-500">Faltantes críticos</p>
              <p
                className={`text-lg font-bold ${
                  summary.missingCount > 0 ? 'text-rose-700' : 'text-slate-700'
                }`}
              >
                {summary.missingCount}
              </p>
            </div>
            <XCircle
              className={`h-5 w-5 ${summary.missingCount > 0 ? 'text-rose-500' : 'text-slate-300'}`}
            />
          </button>

          <button
            type="button"
            onClick={() => setFilterMode('ALL')}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white/90 px-3.5 py-2.5 text-left transition hover:border-slate-300"
          >
            <div>
              <p className="text-[11px] font-medium text-slate-500">Total variables</p>
              <p className="text-lg font-bold text-slate-800">{summary.totalChecks}</p>
            </div>
            <Info className="h-5 w-5 text-slate-400" />
          </button>
        </div>

        {/* Barra de filtros rápidos */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-500">
              <Filter className="h-3.5 w-3.5" />
              Mostrar:
            </span>
            <button
              type="button"
              onClick={() => setFilterMode('ALL')}
              className={`rounded-full px-2.5 py-1 font-semibold transition ${
                filterMode === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              Todas ({summary.totalChecks})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('PENDING')}
              className={`rounded-full px-2.5 py-1 font-semibold transition ${
                filterMode === 'PENDING'
                  ? 'bg-amber-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              Solo pendientes ({pendingTotal})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('READY')}
              className={`rounded-full px-2.5 py-1 font-semibold transition ${
                filterMode === 'READY'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              Listas ({summary.readyCount + summary.optionalCount})
            </button>
          </div>
          <span className="text-[11px] text-slate-500">
            {summary.canStartYear
              ? 'Requisitos estructurales mínimos cumplidos para operar el año.'
              : `Completa ${summary.missingRequiredCount} variable(s) obligatoria(s) faltante(s) antes de iniciar.`}
          </span>
        </div>
      </div>

      {/* Estado vacío cuando el filtro no arroja ítems */}
      {filteredChecks.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50/50 px-6 py-8 text-center">
          <CheckCircle2 className="h-8 w-8 text-emerald-600" />
          <p className="mt-2 text-sm font-bold text-emerald-900">
            ¡No hay pendientes en esta vista!
          </p>
          <p className="mt-0.5 text-xs text-emerald-800">
            Todas las variables evaluadas están listas para operar el año lectivo.
          </p>
        </div>
      ) : (
        /* Bloques por categoría */
        <div className="space-y-4">
          {data.categories.map((cat) => {
            const catChecks = filteredChecks.filter((c) => c.category === cat.key);
            if (catChecks.length === 0) return null;
            const CatIcon = CATEGORY_ICONS[cat.key] ?? Layers;
            const catDone = cat.readyCount + cat.optionalCount;

            return (
              <div
                key={cat.key}
                className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-slate-700 shadow-xs ring-1 ring-slate-200">
                      <CatIcon className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{cat.title}</h3>
                      <p className="text-[11px] text-slate-500">{cat.subtitle}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                    {cat.missingCount > 0 && (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-800">
                        {cat.missingCount} faltante(s)
                      </span>
                    )}
                    {cat.warningCount > 0 && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">
                        {cat.warningCount} pendiente(s)
                      </span>
                    )}
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-slate-700 ring-1 ring-slate-200">
                      {catDone}/{cat.totalCount} OK
                    </span>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  {catChecks.map((check) => {
                    const style = STATUS_STYLE[check.status];
                    const StatusIcon = style.Icon;
                    const VariableIcon = CHECK_ICONS[check.key] ?? ShieldCheck;
                    const canNavigate = Boolean(
                      check.actionLabel &&
                        (check.targetSection === 'ACADEMIC_YEARS'
                          ? (check.targetTab === 'FORM' && onOpenNewYear) ||
                            (check.targetTab === 'EDIT_TARGET_YEAR' && onEditYearById)
                          : check.targetSection && onNavigate),
                    );

                    return (
                      <div
                        key={check.key}
                        className={`flex flex-col justify-between rounded-xl border p-4 shadow-2xs transition ${style.cardClass}`}
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5">
                              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white shadow-2xs ring-1 ring-slate-200/80">
                                <VariableIcon className={`h-4 w-4 ${style.iconClass}`} />
                              </div>
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <h4 className="text-xs font-bold text-slate-900">
                                    {check.title}
                                  </h4>
                                  {check.required ? (
                                    <span className="rounded bg-slate-900/5 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                                      Requerido
                                    </span>
                                  ) : (
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                      Recomendado
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 font-mono text-[11px] font-semibold text-slate-700">
                                  {check.metricLabel}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${style.badgeClass}`}
                            >
                              <StatusIcon className="h-3 w-3" />
                              {style.label}
                            </span>
                          </div>

                          {typeof check.progressPct === 'number' && (
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${style.barClass}`}
                                style={{
                                  width: `${Math.max(0, Math.min(100, check.progressPct))}%`,
                                }}
                              />
                            </div>
                          )}

                          <p className="text-xs leading-relaxed text-slate-600">
                            {check.summary}
                          </p>

                          {check.details.length > 0 && (
                            <ul className="space-y-1 rounded-lg bg-white/80 px-3 py-2 text-[11px] text-slate-700 ring-1 ring-slate-200/70">
                              {check.details.map((detail, idx) => (
                                <li key={idx} className="flex items-start gap-1.5">
                                  <span
                                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${style.barClass}`}
                                  />
                                  <span>{detail}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        {canNavigate && check.actionLabel && (
                          <div className="mt-3 flex justify-end border-t border-slate-200/60 pt-2.5">
                            <button
                              type="button"
                              onClick={() => handleCheckAction(check)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${style.buttonClass}`}
                            >
                              {check.actionLabel}
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
