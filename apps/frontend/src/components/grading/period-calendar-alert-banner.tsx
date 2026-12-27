'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Hourglass,
  Lock,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { AcademicPeriodItem, AcademicPeriodStatusType } from './types';

export interface CalendarAlertPeriodLike {
  id: string;
  periodNumber: number;
  code?: string | null;
  name: string;
  weightPct?: number | string | null;
  status: AcademicPeriodStatusType;
  startsAt: string;
  endsAt: string;
  gradeEntryOpensAt?: string | null;
  gradeEntryClosesAt?: string | null;
  recoveryOpensAt?: string | null;
  recoveryClosesAt?: string | null;
  closedAt?: string | null;
  windowStatus?: 'CLOSED' | 'UPCOMING' | 'WINDOW_OPEN' | 'WINDOW_UPCOMING' | 'WINDOW_EXPIRED';
  recoveryWindowStatus?: 'CLOSED' | 'UPCOMING' | 'WINDOW_OPEN' | 'WINDOW_UPCOMING' | 'WINDOW_EXPIRED';
}

type DerivedWindowState =
  | 'CLOSED'
  | 'UPCOMING'
  | 'WINDOW_OPEN'
  | 'WINDOW_UPCOMING'
  | 'WINDOW_EXPIRED'
  | 'NOT_CONFIGURED';

function parseMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function formatDateTimeEs(iso?: string | null): string {
  const ms = parseMs(iso);
  if (ms === null) return 'Sin fecha';
  return new Date(ms).toLocaleString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateShortEs(iso?: string | null): string {
  const ms = parseMs(iso);
  if (ms === null) return '—';
  return new Date(ms).toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Formatea una duración en milisegundos en texto humano claro (días, horas, minutos).
 */
export function formatCountdownEs(diffMs: number): {
  label: string;
  days: number;
  hours: number;
  minutes: number;
} {
  const abs = Math.max(0, diffMs);
  const totalMinutes = Math.floor(abs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days >= 2) {
    return {
      label: hours > 0 ? `${days} días y ${hours} h` : `${days} días`,
      days,
      hours,
      minutes,
    };
  }
  if (days === 1) {
    return {
      label: hours > 0 ? `1 día y ${hours} h` : '1 día',
      days,
      hours,
      minutes,
    };
  }
  if (hours >= 1) {
    return {
      label: minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`,
      days,
      hours,
      minutes,
    };
  }
  if (minutes >= 1) {
    return {
      label: `${minutes} min`,
      days,
      hours,
      minutes,
    };
  }
  return { label: 'menos de 1 min', days: 0, hours: 0, minutes: 0 };
}

function deriveWindowState(
  status: AcademicPeriodStatusType,
  opensIso: string | null | undefined,
  closesIso: string | null | undefined,
  nowMs: number,
): {
  state: DerivedWindowState;
  opensMs: number | null;
  closesMs: number | null;
  remainingMs: number | null;
  elapsedPct: number | null;
} {
  const opensMs = parseMs(opensIso);
  const closesMs = parseMs(closesIso);

  if (status === 'CLOSED') {
    return { state: 'CLOSED', opensMs, closesMs, remainingMs: 0, elapsedPct: 100 };
  }
  if (opensMs === null || closesMs === null) {
    return { state: 'NOT_CONFIGURED', opensMs, closesMs, remainingMs: null, elapsedPct: null };
  }
  if (nowMs < opensMs) {
    return {
      state: status === 'UPCOMING' ? 'UPCOMING' : 'WINDOW_UPCOMING',
      opensMs,
      closesMs,
      remainingMs: opensMs - nowMs,
      elapsedPct: 0,
    };
  }
  if (nowMs > closesMs) {
    return {
      state: 'WINDOW_EXPIRED',
      opensMs,
      closesMs,
      remainingMs: nowMs - closesMs,
      elapsedPct: 100,
    };
  }
  if (status === 'UPCOMING') {
    return {
      state: 'UPCOMING',
      opensMs,
      closesMs,
      remainingMs: Math.max(0, closesMs - nowMs),
      elapsedPct: 0,
    };
  }
  const total = Math.max(1, closesMs - opensMs);
  const pct = Math.min(100, Math.max(0, Math.round(((nowMs - opensMs) / total) * 100)));
  return {
    state: 'WINDOW_OPEN',
    opensMs,
    closesMs,
    remainingMs: closesMs - nowMs,
    elapsedPct: pct,
  };
}

function useLiveNowMs(intervalMs = 60_000): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return nowMs;
}

interface PeriodCalendarAlertBannerProps {
  period: CalendarAlertPeriodLike | null | undefined;
  allYearPeriods?: CalendarAlertPeriodLike[];
  enablePeriodRecovery?: boolean;
  canModifyClosed?: boolean;
  teacherLabel?: string | null;
  contextLabel?: 'GRADEBOOK' | 'ATTENDANCE';
  warningDaysThreshold?: number;
  extraRightBadges?: React.ReactNode;
}

/**
 * Banner informativo de calendario académico y cuenta regresiva de apertura/cierre
 * de la plataforma (ventanas ABAC regular y nivelaciones) para planillas y asistencia.
 */
export function PeriodCalendarAlertBanner({
  period,
  allYearPeriods,
  enablePeriodRecovery = true,
  canModifyClosed = false,
  teacherLabel,
  contextLabel = 'GRADEBOOK',
  warningDaysThreshold = 5,
  extraRightBadges,
}: PeriodCalendarAlertBannerProps) {
  const nowMs = useLiveNowMs(60_000);

  const regular = useMemo(() => {
    if (!period) return null;
    const opensIso = period.gradeEntryOpensAt ?? period.startsAt;
    const closesIso = period.gradeEntryClosesAt ?? period.endsAt;
    return deriveWindowState(period.status, opensIso, closesIso, nowMs);
  }, [period, nowMs]);

  const recovery = useMemo(() => {
    if (!period || !enablePeriodRecovery) return null;
    if (!period.recoveryOpensAt && !period.recoveryClosesAt) return null;
    return deriveWindowState(
      period.status,
      period.recoveryOpensAt,
      period.recoveryClosesAt,
      nowMs,
    );
  }, [period, enablePeriodRecovery, nowMs]);

  const nextUpcomingPeriod = useMemo(() => {
    if (!period || !allYearPeriods || allYearPeriods.length <= 1) return null;
    const sorted = [...allYearPeriods].sort((a, b) => a.periodNumber - b.periodNumber);
    return (
      sorted.find((p) => {
        if (p.id === period.id) return false;
        const opens = parseMs(p.gradeEntryOpensAt ?? p.startsAt);
        return p.periodNumber > period.periodNumber && (p.status === 'UPCOMING' || (opens !== null && opens > nowMs));
      }) ?? null
    );
  }, [period, allYearPeriods, nowMs]);

  if (!period || !regular) return null;

  const opensIso = period.gradeEntryOpensAt ?? period.startsAt;
  const closesIso = period.gradeEntryClosesAt ?? period.endsAt;
  const countdown = regular.remainingMs !== null ? formatCountdownEs(regular.remainingMs) : null;

  // Semáforo de urgencia visual
  const safeWarningDays = Math.max(1, Math.min(30, warningDaysThreshold));
  const isCriticalClosing =
    regular.state === 'WINDOW_OPEN' && regular.remainingMs !== null && regular.remainingMs <= 24 * 60 * 60 * 1000;
  const isWarningClosing =
    regular.state === 'WINDOW_OPEN' &&
    !isCriticalClosing &&
    regular.remainingMs !== null &&
    regular.remainingMs <= safeWarningDays * 24 * 60 * 60 * 1000;

  let containerClass = 'border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-emerald-50/40 text-emerald-950';
  let badgeClass = 'bg-emerald-600 text-white';
  let progressBarClass = 'bg-emerald-500';
  let iconNode = <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />;
  let headline =
    contextLabel === 'ATTENDANCE'
      ? `Calendario abierto para registro de asistencia · ${period.name}`
      : `Plataforma abierta para digitación · ${period.name}`;
  let badgeText = countdown ? `Cierra en ${countdown.label}` : 'Ventana abierta';

  if (regular.state === 'CLOSED') {
    containerClass = canModifyClosed
      ? 'border-amber-300 bg-gradient-to-r from-amber-50 via-white to-amber-50/40 text-amber-950'
      : 'border-red-200 bg-gradient-to-r from-red-50 via-white to-red-50/40 text-red-950';
    badgeClass = canModifyClosed ? 'bg-amber-600 text-white' : 'bg-red-600 text-white';
    progressBarClass = canModifyClosed ? 'bg-amber-500' : 'bg-red-500';
    iconNode = canModifyClosed ? (
      <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
    ) : (
      <Lock className="h-5 w-5 shrink-0 text-red-600" />
    );
    headline = canModifyClosed
      ? `${period.name} cerrado (ABAC-03) — Edición auditada disponible`
      : `${period.name} cerrado definitivamente — Plataforma bloqueada`;
    badgeText = period.closedAt ? `Cerró el ${formatDateShortEs(period.closedAt)}` : 'Periodo cerrado';
  } else if (regular.state === 'WINDOW_EXPIRED') {
    containerClass = 'border-rose-300 bg-gradient-to-r from-rose-50 via-white to-orange-50/40 text-rose-950';
    badgeClass = 'bg-rose-600 text-white';
    progressBarClass = 'bg-rose-500';
    iconNode = <Lock className="h-5 w-5 shrink-0 text-rose-600" />;
    headline = `Tiempo de digitación vencido · ${period.name}`;
    badgeText = countdown ? `Cerró hace ${countdown.label}` : 'Ventana vencida';
  } else if (regular.state === 'UPCOMING' || regular.state === 'WINDOW_UPCOMING') {
    containerClass = 'border-blue-200 bg-gradient-to-r from-blue-50 via-white to-indigo-50/40 text-blue-950';
    badgeClass = 'bg-blue-700 text-white';
    progressBarClass = 'bg-blue-500';
    iconNode = <CalendarClock className="h-5 w-5 shrink-0 text-blue-700" />;
    headline =
      period.status === 'UPCOMING' && regular.opensMs !== null && nowMs >= regular.opensMs
        ? `${period.name} pendiente de apertura por Coordinación/Admin`
        : `Próxima apertura de plataforma · ${period.name}`;
    badgeText =
      regular.opensMs !== null && nowMs < regular.opensMs && countdown
        ? `Abre en ${countdown.label}`
        : 'Pendiente de apertura';
  } else if (isCriticalClosing) {
    containerClass = 'border-red-300 bg-gradient-to-r from-red-50 via-rose-50/70 to-amber-50/50 text-red-950';
    badgeClass = 'bg-red-600 text-white animate-pulse';
    progressBarClass = 'bg-red-600';
    iconNode = <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />;
    headline = `¡Últimas horas antes del cierre de plataforma! · ${period.name}`;
    badgeText = countdown ? `Cierra en ${countdown.label}` : 'Cierra hoy';
  } else if (isWarningClosing) {
    containerClass = 'border-amber-300 bg-gradient-to-r from-amber-50 via-yellow-50/60 to-white text-amber-950';
    badgeClass = 'bg-amber-600 text-white';
    progressBarClass = 'bg-amber-500';
    iconNode = <Hourglass className="h-5 w-5 shrink-0 text-amber-600" />;
    headline = `¡Cierre de plataforma próximo! · ${period.name}`;
    badgeText = countdown ? `Faltan ${countdown.label}` : 'Próximo a cerrar';
  }

  // Cálculo del sub-bloque de nivelaciones
  const recoveryCountdown =
    recovery && recovery.remainingMs !== null ? formatCountdownEs(recovery.remainingMs) : null;

  return (
    <div className={`rounded-xl border p-4 shadow-xs transition-colors ${containerClass}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-lg bg-white/90 p-2 shadow-2xs ring-1 ring-black/5">
            {iconNode}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold leading-snug">{headline}</p>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-2xs ${badgeClass}`}
              >
                <Clock className="h-3 w-3" />
                {badgeText}
              </span>
              {period.weightPct !== undefined && period.weightPct !== null && (
                <span className="rounded-full bg-white/85 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700 ring-1 ring-black/10">
                  Peso: {Number(period.weightPct).toFixed(0)}%
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] opacity-90">
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5 opacity-75" />
                <strong>Periodo:</strong> {formatDateShortEs(period.startsAt)} →{' '}
                {formatDateShortEs(period.endsAt)}
              </span>
              <span>
                <strong>Apertura plataforma:</strong> {formatDateTimeEs(opensIso)}
              </span>
              <span>
                <strong>Cierre plataforma:</strong> {formatDateTimeEs(closesIso)}
              </span>
              {teacherLabel && (
                <span>
                  <strong>Docente:</strong> {teacherLabel}
                </span>
              )}
            </div>
          </div>
        </div>

        {extraRightBadges && <div className="flex flex-wrap items-center gap-2">{extraRightBadges}</div>}
      </div>

      {/* Barra de avance temporal de la ventana de digitación */}
      {regular.elapsedPct !== null && regular.state === 'WINDOW_OPEN' && (
        <div className="mt-3 space-y-1">
          <div className="flex items-center justify-between text-[10px] font-semibold opacity-80">
            <span>Tiempo transcurrido de la ventana de digitación</span>
            <span>{regular.elapsedPct}% transcurrido</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10">
            <div
              className={`h-full rounded-full transition-all ${progressBarClass}`}
              style={{ width: `${regular.elapsedPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Franja secundaria: Nivelaciones + Siguiente Periodo */}
      {(recovery || nextUpcomingPeriod) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/10 pt-2.5 text-[11px]">
          {recovery && (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold ${
                  recovery.state === 'WINDOW_OPEN'
                    ? 'bg-indigo-600 text-white'
                    : recovery.state === 'WINDOW_UPCOMING' || recovery.state === 'UPCOMING'
                      ? 'bg-indigo-100 text-indigo-900'
                      : 'bg-slate-200 text-slate-700'
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                {recovery.state === 'WINDOW_OPEN' && recoveryCountdown
                  ? `Nivelaciones abiertas · Faltan ${recoveryCountdown.label}`
                  : (recovery.state === 'WINDOW_UPCOMING' || recovery.state === 'UPCOMING') &&
                      recoveryCountdown
                    ? `Nivelaciones abren en ${recoveryCountdown.label}`
                    : recovery.state === 'CLOSED'
                      ? 'Nivelaciones cerradas (periodo cerrado)'
                      : 'Ventana de nivelaciones cerrada'}
              </span>
              <span className="opacity-85">
                {formatDateTimeEs(period.recoveryOpensAt)} → {formatDateTimeEs(period.recoveryClosesAt)}
              </span>
            </div>
          )}

          {nextUpcomingPeriod && (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-black/10">
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              <span>
                Siguiente: <strong>{nextUpcomingPeriod.name}</strong> (abre el{' '}
                {formatDateShortEs(nextUpcomingPeriod.gradeEntryOpensAt ?? nextUpcomingPeriod.startsAt)})
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface TeacherPeriodsCalendarWidgetProps {
  periods: AcademicPeriodItem[];
  academicYearLabel?: string;
  enablePeriodRecovery?: boolean;
  warningDaysThreshold?: number;
  onOpenGradebook?: () => void;
}

/**
 * Widget panorámico de Calendario Académico y Cierre de Plataforma para el inicio del Portal Docente.
 * Muestra el periodo activo con cuenta regresiva en vivo y la línea de tiempo de todos los periodos del año.
 */
export function TeacherPeriodsCalendarWidget({
  periods,
  academicYearLabel,
  enablePeriodRecovery = true,
  warningDaysThreshold = 5,
  onOpenGradebook,
}: TeacherPeriodsCalendarWidgetProps) {
  const nowMs = useLiveNowMs(60_000);

  const sorted = useMemo(
    () => [...periods].sort((a, b) => a.periodNumber - b.periodNumber),
    [periods],
  );

  const featuredPeriod = useMemo(() => {
    if (sorted.length === 0) return null;
    // Prioridad 1: periodo OPEN con ventana abierta
    const openNow = sorted.find(
      (p) =>
        p.status === 'OPEN' &&
        deriveWindowState(p.status, p.gradeEntryOpensAt, p.gradeEntryClosesAt, nowMs).state ===
          'WINDOW_OPEN',
    );
    if (openNow) return openNow;
    // Prioridad 2: cualquier periodo OPEN
    const anyOpen = sorted.find((p) => p.status === 'OPEN');
    if (anyOpen) return anyOpen;
    // Prioridad 3: próximo periodo UPCOMING
    const upcoming = sorted.find((p) => p.status === 'UPCOMING');
    if (upcoming) return upcoming;
    return sorted[sorted.length - 1];
  }, [sorted, nowMs]);

  if (sorted.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CalendarClock className="h-4 w-4 text-blue-700" />
            Calendario Académico y Cierre de Plataforma
            {academicYearLabel && (
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                {academicYearLabel}
              </span>
            )}
          </h2>
          <p className="text-[11px] text-slate-500">
            Consulta en tiempo real las fechas de apertura, tiempo restante para cierre de notas y
            ventanas de nivelación de cada periodo.
          </p>
        </div>

        {onOpenGradebook && (
          <button
            type="button"
            onClick={onOpenGradebook}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-600"
          >
            Ir a Planillas 5D
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Alerta destacada del periodo vigente/próximo */}
      {featuredPeriod && (
        <PeriodCalendarAlertBanner
          period={featuredPeriod}
          allYearPeriods={sorted}
          enablePeriodRecovery={enablePeriodRecovery}
          warningDaysThreshold={warningDaysThreshold}
          contextLabel="GRADEBOOK"
        />
      )}

      {/* Tira cronológica de todos los periodos del año */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {sorted.map((p) => {
          const reg = deriveWindowState(p.status, p.gradeEntryOpensAt, p.gradeEntryClosesAt, nowMs);
          const rec =
            enablePeriodRecovery && (p.recoveryOpensAt || p.recoveryClosesAt)
              ? deriveWindowState(p.status, p.recoveryOpensAt, p.recoveryClosesAt, nowMs)
              : null;
          const cd = reg.remainingMs !== null ? formatCountdownEs(reg.remainingMs) : null;
          const isUrgent =
            reg.state === 'WINDOW_OPEN' &&
            reg.remainingMs !== null &&
            reg.remainingMs <= Math.max(1, warningDaysThreshold) * 24 * 60 * 60 * 1000;

          let cardClass = 'border-slate-200 bg-slate-50/70';
          let pillClass = 'bg-slate-200 text-slate-700';
          let pillText = 'Próximo';

          if (reg.state === 'WINDOW_OPEN') {
            cardClass = isUrgent
              ? 'border-amber-300 bg-amber-50/60 ring-1 ring-amber-200'
              : 'border-emerald-300 bg-emerald-50/60 ring-1 ring-emerald-200';
            pillClass = isUrgent ? 'bg-amber-600 text-white' : 'bg-emerald-600 text-white';
            pillText = cd ? `Cierra en ${cd.label}` : 'Abierto';
          } else if (reg.state === 'CLOSED') {
            cardClass = 'border-slate-200 bg-slate-50 opacity-85';
            pillClass = 'bg-slate-700 text-white';
            pillText = 'Cerrado';
          } else if (reg.state === 'WINDOW_EXPIRED') {
            cardClass = 'border-rose-200 bg-rose-50/50';
            pillClass = 'bg-rose-600 text-white';
            pillText = 'Vencido';
          } else if (reg.state === 'UPCOMING' || reg.state === 'WINDOW_UPCOMING') {
            cardClass = 'border-blue-200 bg-blue-50/40';
            pillClass = 'bg-blue-100 text-blue-800';
            pillText =
              reg.opensMs !== null && nowMs < reg.opensMs && cd
                ? `Abre en ${cd.label}`
                : 'Próximo';
          }

          return (
            <div key={p.id} className={`rounded-xl border p-3 text-xs transition-all ${cardClass}`}>
              <div className="flex items-center justify-between gap-1.5">
                <span className="font-bold text-slate-900">
                  {p.code ? `${p.code} · ` : `#${p.periodNumber} · `}
                  {p.name}
                </span>
                <span className="font-mono text-[10px] font-bold text-slate-500">
                  {p.weightPct}%
                </span>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${pillClass}`}>
                  {reg.state === 'CLOSED' ? (
                    <Lock className="h-2.5 w-2.5" />
                  ) : (
                    <Clock className="h-2.5 w-2.5" />
                  )}
                  {pillText}
                </span>
                {rec && rec.state === 'WINDOW_OPEN' && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    <RotateCcw className="h-2.5 w-2.5" />
                    Niv. abierta
                  </span>
                )}
              </div>

              <div className="mt-2 space-y-0.5 text-[10px] text-slate-600">
                <p>
                  <strong>Abre:</strong> {formatDateTimeEs(p.gradeEntryOpensAt)}
                </p>
                <p>
                  <strong>Cierra:</strong> {formatDateTimeEs(p.gradeEntryClosesAt)}
                </p>
                {p.recoveryOpensAt && p.recoveryClosesAt && (
                  <p className="text-indigo-700">
                    <strong>Nivelación:</strong> {formatDateShortEs(p.recoveryOpensAt)} →{' '}
                    {formatDateShortEs(p.recoveryClosesAt)}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
