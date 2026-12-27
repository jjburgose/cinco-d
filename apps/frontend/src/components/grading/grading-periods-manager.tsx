'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  List,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { DataTable } from '@/components/ui/data-table';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type {
  AcademicPeriodItem,
  AcademicPeriodStatusType,
  GradingScaleItem,
  SimpleAcademicYear,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { PeriodCalendarAlertBanner, formatCountdownEs } from './period-calendar-alert-banner';

interface GradingPeriodsManagerProps {
  token: string;
  schoolName?: string;
  onOpenGlobalSettings?: () => void;
}

function toDateTimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDateTimeLocal(val: string): string {
  return new Date(val).toISOString();
}

export function GradingPeriodsManager({
  token,
  schoolName,
  onOpenGlobalSettings,
}: GradingPeriodsManagerProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [years, setYears] = useState<SimpleAcademicYear[]>([]);
  const [selectedYearId, setSelectedYearId] = useState('');
  const [periods, setPeriods] = useState<AcademicPeriodItem[]>([]);
  const [configuredPeriodsCount, setConfiguredPeriodsCount] = useState<number>(4);
  const [closingAlertDays, setClosingAlertDays] = useState<number>(5);
  const [defaultRecoveryDays, setDefaultRecoveryDays] = useState<number>(7);

  const [view, setView] = useState<'LIST' | 'FORM'>('LIST');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    periodNumber: '1',
    code: 'P1',
    name: '',
    weightPct: '25',
    startsAt: '',
    endsAt: '',
    gradeEntryOpensAt: '',
    gradeEntryClosesAt: '',
    recoveryOpensAt: '',
    recoveryClosesAt: '',
    status: 'UPCOMING' as AcademicPeriodStatusType,
  });
  const [errors, setErrors] = useState<FieldErrors>({});

  const loadData = useCallback(async () => {
    try {
      const [yearsList, periodsList, activeScale, instSettings] = await Promise.all([
        apiFetch<SimpleAcademicYear[]>('/api/academic/years?scope=ACTIVE', { token }),
        apiFetch<AcademicPeriodItem[]>('/api/grading/periods', { token }),
        apiFetch<GradingScaleItem>('/api/grading/scales/active', { token }).catch(() => null),
        apiFetch<{ periodClosingAlertDays?: number; defaultRecoveryWindowDays?: number }>(
          '/api/admin/institutional-settings',
          { token },
        ).catch(() => null),
      ]);
      setYears(yearsList);
      setPeriods(periodsList);
      if (activeScale?.periodsCount && activeScale.periodsCount >= 1) {
        setConfiguredPeriodsCount(activeScale.periodsCount);
      }
      if (instSettings?.periodClosingAlertDays) {
        setClosingAlertDays(instSettings.periodClosingAlertDays);
      }
      if (typeof instSettings?.defaultRecoveryWindowDays === 'number') {
        setDefaultRecoveryDays(instSettings.defaultRecoveryWindowDays);
      }
      if (!selectedYearId && yearsList.length > 0) {
        const current = yearsList.find((y) => y.isCurrent) ?? yearsList[0];
        setSelectedYearId(current.id);
      }
    } catch (err) {
      toast.error('Error cargando periodos académicos', err instanceof Error ? err.message : '');
    } finally {
      setLoading(false);
    }
  }, [token, selectedYearId, toast]);

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const yearPeriods = periods.filter((p) => !selectedYearId || p.academicYearId === selectedYearId);
  const totalWeightPct = Number(
    yearPeriods.reduce((acc, p) => acc + p.weightPct, 0).toFixed(2),
  );
  const isPeriodLimitReached = yearPeriods.length >= configuredPeriodsCount;

  useEffect(() => {
    if (view === 'FORM' && !editingId && isPeriodLimitReached) {
      setView('LIST');
    }
  }, [view, editingId, isPeriodLimitReached]);

  function resetForm() {
    setEditingId(null);
    setErrors({});
    const nextNum =
      yearPeriods.length > 0 ? Math.max(...yearPeriods.map((p) => p.periodNumber)) + 1 : 1;
    const remaining = Math.max(1, Number((100 - totalWeightPct).toFixed(2)));
    const now = new Date();
    const in60Days = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);
    const recClose = new Date(in60Days.getTime() + defaultRecoveryDays * 24 * 60 * 60 * 1000);
    setForm({
      periodNumber: String(nextNum),
      code: `P${nextNum}`,
      name: `Periodo ${nextNum}`,
      weightPct: String(Math.min(100, remaining)),
      startsAt: toDateTimeLocal(now.toISOString()),
      endsAt: toDateTimeLocal(in60Days.toISOString()),
      gradeEntryOpensAt: toDateTimeLocal(now.toISOString()),
      gradeEntryClosesAt: toDateTimeLocal(in60Days.toISOString()),
      recoveryOpensAt: toDateTimeLocal(now.toISOString()),
      recoveryClosesAt: toDateTimeLocal(recClose.toISOString()),
      status: 'UPCOMING',
    });
  }

  function startEdit(p: AcademicPeriodItem) {
    setEditingId(p.id);
    setErrors({});
    setForm({
      periodNumber: String(p.periodNumber),
      code: p.code ?? `P${p.periodNumber}`,
      name: p.name,
      weightPct: String(p.weightPct),
      startsAt: toDateTimeLocal(p.startsAt),
      endsAt: toDateTimeLocal(p.endsAt),
      gradeEntryOpensAt: toDateTimeLocal(p.gradeEntryOpensAt),
      gradeEntryClosesAt: toDateTimeLocal(p.gradeEntryClosesAt),
      recoveryOpensAt: toDateTimeLocal(p.recoveryOpensAt ?? p.gradeEntryOpensAt),
      recoveryClosesAt: toDateTimeLocal(p.recoveryClosesAt ?? p.gradeEntryClosesAt),
      status: p.status,
    });
    setView('FORM');
  }

  async function handleGeneratePeriods() {
    if (!selectedYearId) return;
    setSaving(true);
    try {
      const created = await apiFetch<AcademicPeriodItem[]>('/api/grading/periods/generate', {
        method: 'POST',
        token,
        body: { academicYearId: selectedYearId, openFirstPeriod: true },
      });
      toast.success(
        `${created.length} periodos generados`,
        'El Periodo 1 quedó abierto con ventana ABAC-02 activa para docentes.',
      );
      await loadData();
    } catch (err) {
      toast.error('No se pudieron generar los periodos', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selectedYearId && !editingId) {
      toast.warning('Selecciona un año lectivo primero');
      return;
    }

    const errs: FieldErrors = {};
    if (form.name.trim().length < 2) errs.name = 'Ingresa un nombre válido.';
    if (!form.startsAt) errs.startsAt = 'Obligatorio.';
    if (!form.endsAt) errs.endsAt = 'Obligatorio.';
    if (!form.gradeEntryOpensAt) errs.gradeEntryOpensAt = 'Obligatorio.';
    if (!form.gradeEntryClosesAt) errs.gradeEntryClosesAt = 'Obligatorio.';
    if (form.startsAt && form.endsAt && Date.parse(form.endsAt) <= Date.parse(form.startsAt)) {
      errs.endsAt = 'Debe ser posterior a la fecha de inicio.';
    }
    if (
      form.gradeEntryOpensAt &&
      form.gradeEntryClosesAt &&
      Date.parse(form.gradeEntryClosesAt) <= Date.parse(form.gradeEntryOpensAt)
    ) {
      errs.gradeEntryClosesAt = 'Debe ser posterior a la apertura de digitación.';
    }
    if (
      form.recoveryOpensAt &&
      form.recoveryClosesAt &&
      Date.parse(form.recoveryClosesAt) <= Date.parse(form.recoveryOpensAt)
    ) {
      errs.recoveryClosesAt = 'Debe ser posterior a la apertura de nivelaciones.';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa las fechas y parámetros del periodo');
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const payload = {
        periodNumber: Number(form.periodNumber),
        code: form.code.trim() || `P${form.periodNumber}`,
        name: form.name.trim(),
        weightPct: Number(form.weightPct),
        startsAt: fromDateTimeLocal(form.startsAt),
        endsAt: fromDateTimeLocal(form.endsAt),
        gradeEntryOpensAt: fromDateTimeLocal(form.gradeEntryOpensAt),
        gradeEntryClosesAt: fromDateTimeLocal(form.gradeEntryClosesAt),
        recoveryOpensAt: form.recoveryOpensAt ? fromDateTimeLocal(form.recoveryOpensAt) : null,
        recoveryClosesAt: form.recoveryClosesAt ? fromDateTimeLocal(form.recoveryClosesAt) : null,
        status: form.status,
      };

      if (editingId) {
        await apiFetch(`/api/grading/periods/${editingId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Periodo actualizado', payload.name);
      } else {
        await apiFetch('/api/grading/periods', {
          method: 'POST',
          token,
          body: { academicYearId: selectedYearId, ...payload },
        });
        toast.success('Periodo creado', payload.name);
      }
      resetForm();
      setView('LIST');
      await loadData();
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('Error guardando periodo', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(
    period: AcademicPeriodItem,
    nextStatus: AcademicPeriodStatusType,
  ) {
    setSaving(true);
    try {
      const res = await apiFetch<{
        period: AcademicPeriodItem;
        lockedCount: number;
        recalculatedCount: number;
      }>(`/api/grading/periods/${period.id}/status`, {
        method: 'PATCH',
        token,
        body: { status: nextStatus },
      });
      if (nextStatus === 'CLOSED') {
        toast.warning(
          `${period.name} cerrado (ABAC-03)`,
          `Se bloquearon ${res.lockedCount} notas y se recalcularon ${res.recalculatedCount} definitivas anuales.`,
        );
      } else if (nextStatus === 'OPEN') {
        toast.success(
          `${period.name} abierto`,
          'Ventana de digitación habilitada y docentes notificados en vivo.',
        );
      } else {
        toast.info(`Estado actualizado a ${nextStatus}`);
      }
      await loadData();
    } catch (err) {
      toast.error('Error cambiando estado del periodo', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/api/grading/periods/${id}`, { method: 'DELETE', token });
      toast.info('Periodo eliminado');
      await loadData();
    } catch (err) {
      toast.error('No se pudo eliminar el periodo', err instanceof Error ? err.message : '');
    }
  }

  function renderWindowBadge(p: AcademicPeriodItem) {
    if (p.windowStatus === 'CLOSED') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-800">
          <Lock className="h-3 w-3" />
          Cerrado (ABAC-03)
        </span>
      );
    }
    if (p.windowStatus === 'WINDOW_OPEN') {
      const rem = new Date(p.gradeEntryClosesAt).getTime() - Date.now();
      const cd = rem > 0 ? formatCountdownEs(rem) : null;
      const isSoon = rem > 0 && rem <= closingAlertDays * 24 * 60 * 60 * 1000;
      return (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            isSoon ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'
          }`}
        >
          <CheckCircle2 className="h-3 w-3" />
          Abierta{cd ? ` · Cierra en ${cd.label}` : ''}
        </span>
      );
    }
    if (p.windowStatus === 'WINDOW_EXPIRED' || p.windowStatus === 'WINDOW_UPCOMING') {
      const opensMs = new Date(p.gradeEntryOpensAt).getTime();
      const now = Date.now();
      const cd =
        p.windowStatus === 'WINDOW_UPCOMING' && opensMs > now
          ? formatCountdownEs(opensMs - now)
          : null;
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
          <Clock className="h-3 w-3" />
          {p.windowStatus === 'WINDOW_EXPIRED'
            ? 'Ventana Vencida'
            : cd
              ? `Abre en ${cd.label}`
              : 'Ventana Futura'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
        <Calendar className="h-3 w-3" />
        Próximo
      </span>
    );
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <CalendarClock className="h-5 w-5 text-blue-700" />
            Periodos Académicos y Ventanas ABAC
          </h1>
          <p className="text-xs text-slate-500">
            Administra los periodos del año lectivo (<code>eva_periodos</code>), sus ventanas
            temporales de digitación docente (<strong>ABAC-02</strong>) y el cierre inmutable (
            <strong>ABAC-03</strong>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchableSelect
            value={selectedYearId}
            onChange={(e) => setSelectedYearId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
          >
            {years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.name} ({y.yearCode}) {y.isCurrent ? '★ Vigente' : ''}
              </option>
            ))}
          </SearchableSelect>

          {yearPeriods.length === 0 && selectedYearId && (
            <button
              type="button"
              onClick={handleGeneratePeriods}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Generar {configuredPeriodsCount} Periodos Automáticamente
            </button>
          )}
        </div>
      </div>

      {/* Alerta en vivo del periodo abierto o próximo del año seleccionado */}
      {yearPeriods.length > 0 && (
        <PeriodCalendarAlertBanner
          period={
            yearPeriods.find((p) => p.status === 'OPEN') ??
            yearPeriods.find((p) => p.status === 'UPCOMING') ??
            yearPeriods[yearPeriods.length - 1]
          }
          allYearPeriods={yearPeriods}
          enablePeriodRecovery
          warningDaysThreshold={closingAlertDays}
          contextLabel="GRADEBOOK"
        />
      )}

      {/* Barra de cupo de periodos y ponderación anual */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-800">
              Ponderación y límite de periodos del año seleccionado
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold ${
                isPeriodLimitReached
                  ? 'bg-blue-100 text-blue-900'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {isPeriodLimitReached && <Lock className="h-3 w-3" />}
              Periodos: {yearPeriods.length} / {configuredPeriodsCount}
              {isPeriodLimitReached ? ' (Completo)' : ''}
            </span>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 font-bold ${
              Math.abs(totalWeightPct - 100) < 0.01
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {totalWeightPct.toFixed(2)}% / 100%
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            className={`h-full transition-all ${
              Math.abs(totalWeightPct - 100) < 0.01 ? 'bg-emerald-600' : 'bg-amber-500'
            }`}
            style={{ width: `${Math.min(100, totalWeightPct)}%` }}
          />
        </div>

        {isPeriodLimitReached && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/80 px-3 py-2 text-[11px] text-blue-950">
            <span className="flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 shrink-0 text-blue-700" />
              Ya completaste los <strong>{configuredPeriodsCount} periodo(s)</strong> configurados
              para el colegio; la creación de nuevos periodos está bloqueada. Puedes editar, abrir o
              cerrar los existentes.
            </span>
            {onOpenGlobalSettings && (
              <button
                type="button"
                onClick={onOpenGlobalSettings}
                className="shrink-0 font-bold text-blue-700 hover:underline"
              >
                Cambiar límite en Configuración Global →
              </button>
            )}
          </div>
        )}
      </div>

      <FormTabs
        activeTab={view}
        onChange={(tab) => {
          if (tab === 'FORM' && view === 'LIST') {
            if (isPeriodLimitReached) {
              toast.warning(
                `Límite de ${configuredPeriodsCount} periodos completado`,
                'Ajusta la cantidad de periodos en Configuración Global si necesitas más.',
              );
              return;
            }
            resetForm();
          }
          if (tab === 'LIST') {
            setEditingId(null);
            setErrors({});
          }
          setView(tab as 'LIST' | 'FORM');
        }}
        tabs={[
          {
            id: 'LIST',
            label: 'Listado de Periodos',
            icon: List,
            badgeCount: yearPeriods.length,
          },
          {
            id: 'FORM',
            label: editingId
              ? `Editando: ${form.name}`
              : isPeriodLimitReached
                ? `Límite completo (${yearPeriods.length}/${configuredPeriodsCount})`
                : 'Registrar Periodo',
            icon: editingId ? Pencil : isPeriodLimitReached ? Lock : Plus,
            hasError: Object.keys(errors).length > 0,
            disabled: !editingId && isPeriodLimitReached,
            disabledTitle: `Ya completaste los ${configuredPeriodsCount} periodos configurados en Configuración Global.`,
          },
        ]}
      />

      {view === 'LIST' ? (
        <DataTable
          title="Periodos Académicos y Ventanas ABAC"
          exportFilename="periodos_academicos_5d"
          schoolName={schoolName}
          data={yearPeriods}
          getRowKey={(p) => p.id}
          emptyMessage="No hay periodos configurados para este año lectivo. Usa 'Generar Periodos Automáticamente' o registra uno nuevo."
          columns={[
            {
              key: 'period',
              header: 'Periodo',
              render: (p) => (
                <div>
                  <p className="font-semibold text-slate-900">
                    #{p.periodNumber} · {p.name}{' '}
                    {p.code && (
                      <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {p.code}
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {p.startsAt.slice(0, 10)} → {p.endsAt.slice(0, 10)}
                  </p>
                </div>
              ),
              exportValue: (p) => `#${p.periodNumber} ${p.name} (${p.startsAt.slice(0, 10)} - ${p.endsAt.slice(0, 10)})`,
            },
            {
              key: 'weight',
              header: 'Peso Anual',
              render: (p) => (
                <span className="font-mono font-bold text-blue-800">{p.weightPct.toFixed(2)}%</span>
              ),
              exportValue: (p) => `${p.weightPct}%`,
            },
            {
              key: 'window',
              header: 'Ventanas ABAC (Regular / Nivelación)',
              render: (p) => (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {renderWindowBadge(p)}
                    {p.recoveryWindowStatus === 'WINDOW_OPEN' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                        Nivelación Abierta
                      </span>
                    )}
                    {p.recoveryWindowStatus === 'WINDOW_UPCOMING' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        Nivelación Futura
                      </span>
                    )}
                    {p.recoveryWindowStatus === 'WINDOW_EXPIRED' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        Nivelación Vencida
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    <strong>Reg:</strong> {new Date(p.gradeEntryOpensAt).toLocaleString('es-CO')} —{' '}
                    {new Date(p.gradeEntryClosesAt).toLocaleString('es-CO')}
                  </p>
                  {p.recoveryOpensAt && p.recoveryClosesAt && (
                    <p className="text-[11px] text-indigo-700">
                      <strong>Niv:</strong> {new Date(p.recoveryOpensAt).toLocaleString('es-CO')} —{' '}
                      {new Date(p.recoveryClosesAt).toLocaleString('es-CO')}
                    </p>
                  )}
                </div>
              ),
              exportValue: (p) =>
                `${p.windowStatus} (${p.gradeEntryOpensAt.slice(0, 16)} a ${p.gradeEntryClosesAt.slice(0, 16)})`,
            },
            {
              key: 'counts',
              header: 'Actividad Registrada',
              render: (p) => (
                <div className="text-[11px] text-slate-600">
                  <p>{p.counts?.periodGrades ?? 0} calificaciones</p>
                  <p>
                    {p.counts?.activities ?? 0} activ. · {p.counts?.attendance ?? 0} asist.
                  </p>
                </div>
              ),
              exportValue: (p) =>
                `${p.counts?.periodGrades ?? 0} notas / ${p.counts?.activities ?? 0} actividades`,
            },
            {
              key: 'actions',
              header: 'Control y Acciones',
              excludeFromExport: true,
              render: (p) => (
                <div className="flex flex-wrap items-center gap-1.5">
                  {p.status !== 'OPEN' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleStatusChange(p, 'OPEN')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <LockOpen className="h-3 w-3" />
                      {p.status === 'CLOSED' ? 'Reabrir' : 'Abrir'}
                    </button>
                  )}
                  {p.status !== 'CLOSED' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleStatusChange(p, 'CLOSED')}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Lock className="h-3 w-3" />
                      Cerrar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => startEdit(p)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3 w-3" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      ) : (
        <form noValidate onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Número de Periodo" required error={errors.periodNumber}>
              <input
                type="number"
                min={1}
                max={12}
                value={form.periodNumber}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm({ ...form, periodNumber: val, code: form.code || `P${val}` });
                  setErrors((p) => ({ ...p, periodNumber: '' }));
                }}
                className={fieldInputClass(Boolean(errors.periodNumber))}
              />
            </FormField>

            <FormField label="Código" error={errors.code}>
              <input
                maxLength={24}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                placeholder="P1"
                className={`${fieldInputClass(Boolean(errors.code))} font-mono uppercase`}
              />
            </FormField>

            <FormField label="Nombre del Periodo" required error={errors.name}>
              <input
                value={form.name}
                onChange={(e) => {
                  setForm({ ...form, name: e.target.value });
                  setErrors((p) => ({ ...p, name: '' }));
                }}
                placeholder="Primer Periodo"
                className={fieldInputClass(Boolean(errors.name))}
              />
            </FormField>

            <FormField label="Peso Anual (%)" required error={errors.weightPct}>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max="100"
                value={form.weightPct}
                onChange={(e) => {
                  setForm({ ...form, weightPct: e.target.value });
                  setErrors((p) => ({ ...p, weightPct: '' }));
                }}
                className={fieldInputClass(Boolean(errors.weightPct))}
              />
            </FormField>

            <FormField label="Inicio del Periodo" required error={errors.startsAt} className="sm:col-span-2">
              <input
                type="datetime-local"
                value={form.startsAt}
                onChange={(e) => {
                  setForm({ ...form, startsAt: e.target.value });
                  setErrors((p) => ({ ...p, startsAt: '' }));
                }}
                className={fieldInputClass(Boolean(errors.startsAt))}
              />
            </FormField>

            <FormField label="Fin del Periodo" required error={errors.endsAt} className="sm:col-span-2">
              <input
                type="datetime-local"
                value={form.endsAt}
                onChange={(e) => {
                  setForm({ ...form, endsAt: e.target.value });
                  setErrors((p) => ({ ...p, endsAt: '' }));
                }}
                className={fieldInputClass(Boolean(errors.endsAt))}
              />
            </FormField>

            <FormField
              label="Apertura Ventana Digitación (ABAC-02)"
              required
              icon={LockOpen}
              error={errors.gradeEntryOpensAt}
              className="sm:col-span-2"
            >
              <input
                type="datetime-local"
                value={form.gradeEntryOpensAt}
                onChange={(e) => {
                  setForm({ ...form, gradeEntryOpensAt: e.target.value });
                  setErrors((p) => ({ ...p, gradeEntryOpensAt: '' }));
                }}
                className={fieldInputClass(Boolean(errors.gradeEntryOpensAt))}
              />
            </FormField>

            <FormField
              label="Cierre Ventana Digitación (ABAC-02)"
              required
              icon={Lock}
              error={errors.gradeEntryClosesAt}
              className="sm:col-span-2"
            >
              <input
                type="datetime-local"
                value={form.gradeEntryClosesAt}
                onChange={(e) => {
                  setForm({ ...form, gradeEntryClosesAt: e.target.value });
                  setErrors((p) => ({ ...p, gradeEntryClosesAt: '' }));
                }}
                className={fieldInputClass(Boolean(errors.gradeEntryClosesAt))}
              />
            </FormField>

            <FormField
              label="Apertura Ventana Nivelaciones"
              icon={LockOpen}
              error={errors.recoveryOpensAt}
              hint="Inicio permitido para digitar nivelaciones de reprobados"
              className="sm:col-span-2"
            >
              <input
                type="datetime-local"
                value={form.recoveryOpensAt}
                onChange={(e) => {
                  setForm({ ...form, recoveryOpensAt: e.target.value });
                  setErrors((p) => ({ ...p, recoveryOpensAt: '' }));
                }}
                className={fieldInputClass(Boolean(errors.recoveryOpensAt))}
              />
            </FormField>

            <FormField
              label="Cierre Ventana Nivelaciones"
              icon={Lock}
              error={errors.recoveryClosesAt}
              hint="Cierre permitido para digitar nivelaciones del periodo"
              className="sm:col-span-2"
            >
              <input
                type="datetime-local"
                value={form.recoveryClosesAt}
                onChange={(e) => {
                  setForm({ ...form, recoveryClosesAt: e.target.value });
                  setErrors((p) => ({ ...p, recoveryClosesAt: '' }));
                }}
                className={fieldInputClass(Boolean(errors.recoveryClosesAt))}
              />
            </FormField>

            <FormField label="Estado Operativo">
              <SearchableSelect
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as AcademicPeriodStatusType })
                }
                className={fieldInputClass(false)}
              >
                <option value="UPCOMING">UPCOMING — Próximo</option>
                <option value="OPEN">OPEN — Abierto (según ventana ABAC-02)</option>
                <option value="CLOSED">CLOSED — Cerrado e Inmutable (ABAC-03)</option>
              </SearchableSelect>
            </FormField>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setView('LIST');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Save className="h-4 w-4" />
              {editingId ? 'Actualizar Periodo' : 'Guardar Periodo'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
