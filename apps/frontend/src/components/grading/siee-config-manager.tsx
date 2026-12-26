'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Palette,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  NATIONAL_PERFORMANCE_LABELS,
  NATIONAL_PERFORMANCE_LEVELS,
  PERIOD_RECOVERY_RULES,
  PERIOD_RECOVERY_RULE_LABELS,
  type NationalPerformanceLevelCode,
  type PeriodRecoveryRuleCode,
} from '@cincod/shared-types';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { GradingPeriodsManager } from './grading-periods-manager';
import type { RoundingModeType, SieeConfigResponse } from './types';

interface SieeConfigManagerProps {
  token: string;
  schoolName?: string;
}

interface ScaleLevelDraft {
  id?: string;
  nationalLevel: NationalPerformanceLevelCode;
  code: string;
  label: string;
  minScore: string;
  maxScore: string;
  isPassing: boolean;
  badgeColorHex: string;
  sortOrder: number;
}

function validateRangesClient(
  levels: ScaleLevelDraft[],
  scaleMin: number,
  scaleMax: number,
  decimalPlaces: number,
): string[] {
  const errors: string[] = [];
  const parsed = levels.map((l) => ({
    label: l.label || l.nationalLevel,
    min: Number(l.minScore),
    max: Number(l.maxScore),
  }));
  if (parsed.some((p) => Number.isNaN(p.min) || Number.isNaN(p.max))) {
    return ['Todos los rangos deben tener valores numéricos válidos.'];
  }
  const step = Math.pow(10, -Math.max(0, Math.min(2, decimalPlaces)));
  const eps = 1e-6;
  const sorted = [...parsed].sort((a, b) => a.min - b.min || a.max - b.max);

  for (const p of sorted) {
    if (p.min < scaleMin - eps || p.max > scaleMax + eps) {
      errors.push(`"${p.label}" [${p.min}–${p.max}] excede [${scaleMin}–${scaleMax}].`);
    }
    if (p.max < p.min - eps) {
      errors.push(`"${p.label}" tiene nota máxima menor que mínima.`);
    }
  }
  if (sorted.length > 0 && Math.abs(sorted[0].min - scaleMin) > eps) {
    errors.push(`El rango inferior debe iniciar en ${scaleMin.toFixed(decimalPlaces)}.`);
  }
  if (sorted.length > 0 && Math.abs(sorted[sorted.length - 1].max - scaleMax) > eps) {
    errors.push(`El rango superior debe cerrar en ${scaleMax.toFixed(decimalPlaces)}.`);
  }
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.min <= prev.max + eps) {
      errors.push(`"${prev.label}" y "${curr.label}" se solapan.`);
    } else if (curr.min - prev.max > step + 1e-4) {
      errors.push(`Hay un hueco sin cubrir entre ${prev.max} ("${prev.label}") y ${curr.min} ("${curr.label}").`);
    }
  }
  return errors;
}

const DEFAULT_NATIONAL_LEVELS: ScaleLevelDraft[] = [
  {
    nationalLevel: 'SUPERIOR',
    code: 'SUPERIOR',
    label: 'Desempeño Superior',
    minScore: '4.60',
    maxScore: '5.00',
    isPassing: true,
    badgeColorHex: '#15803D',
    sortOrder: 1,
  },
  {
    nationalLevel: 'ALTO',
    code: 'ALTO',
    label: 'Desempeño Alto',
    minScore: '4.00',
    maxScore: '4.59',
    isPassing: true,
    badgeColorHex: '#1D4ED8',
    sortOrder: 2,
  },
  {
    nationalLevel: 'BASICO',
    code: 'BASICO',
    label: 'Desempeño Básico',
    minScore: '3.00',
    maxScore: '3.99',
    isPassing: true,
    badgeColorHex: '#D97706',
    sortOrder: 3,
  },
  {
    nationalLevel: 'BAJO',
    code: 'BAJO',
    label: 'Desempeño Bajo',
    minScore: '1.00',
    maxScore: '2.99',
    isPassing: false,
    badgeColorHex: '#DC2626',
    sortOrder: 4,
  },
];

export function SieeConfigManager({ token, schoolName }: SieeConfigManagerProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingScales, setSavingScales] = useState(false);
  const [seedingPreset, setSeedingPreset] = useState(false);

  const [tab, setTab] = useState<'SCALES' | 'PERIODS' | 'RULES'>('SCALES');
  const [data, setData] = useState<SieeConfigResponse | null>(null);
  const [configErrors, setConfigErrors] = useState<FieldErrors>({});

  const [configForm, setConfigForm] = useState({
    name: 'Escala Nacional 5D — Decreto 1290 de 2009',
    minScore: '1.00',
    maxScore: '5.00',
    passingScore: '3.00',
    decimalPlaces: '2',
    roundingMode: 'HALF_UP' as RoundingModeType,
    periodsCount: '4',
    maxAbsencePercent: '25',
    allowPartialWeights: false,
    enableBehaviorGrading: true,
    enablePeriodRecovery: true,
    periodRecoveryRule: 'CAP_AT_MIN_PASSING' as PeriodRecoveryRuleCode,
    showRecoveryBadgeOnReport: true,
    enableYearEndRecovery: true,
    maxFailedAreasToPromote: '2',
  });

  const [levelsDraft, setLevelsDraft] = useState<ScaleLevelDraft[]>(DEFAULT_NATIONAL_LEVELS);

  const hydrateFromResponse = useCallback((res: SieeConfigResponse) => {
    setData(res);
    if (res.scale) {
      setConfigForm({
        name: res.scale.name,
        minScore: String(res.scale.minScore),
        maxScore: String(res.scale.maxScore),
        passingScore: String(res.scale.passingScore),
        decimalPlaces: String(res.scale.decimalPlaces),
        roundingMode: res.scale.roundingMode,
        periodsCount: String(res.scale.periodsCount),
        maxAbsencePercent: String(res.scale.maxAbsencePercent ?? 25),
        allowPartialWeights: Boolean(res.scale.allowPartialWeights),
        enableBehaviorGrading: Boolean(res.scale.enableBehaviorGrading),
        enablePeriodRecovery: Boolean(res.scale.enablePeriodRecovery),
        periodRecoveryRule: res.scale.periodRecoveryRule ?? 'CAP_AT_MIN_PASSING',
        showRecoveryBadgeOnReport: res.scale.showRecoveryBadgeOnReport ?? true,
        enableYearEndRecovery: Boolean(res.scale.enableYearEndRecovery),
        maxFailedAreasToPromote: String(res.scale.maxFailedAreasToPromote ?? 2),
      });

      if (res.scale.performanceLevels.length > 0) {
        setLevelsDraft(
          res.scale.performanceLevels.map((l, idx) => ({
            id: l.id,
            nationalLevel:
              (l.nationalLevel as NationalPerformanceLevelCode | null) ??
              (NATIONAL_PERFORMANCE_LEVELS.includes(l.code as NationalPerformanceLevelCode)
                ? (l.code as NationalPerformanceLevelCode)
                : !l.isPassing
                  ? 'BAJO'
                  : idx === 0
                    ? 'SUPERIOR'
                    : idx === 1
                      ? 'ALTO'
                      : 'BASICO'),
            code: l.code,
            label: l.label,
            minScore: l.minScore.toFixed(res.scale?.decimalPlaces ?? 2),
            maxScore: l.maxScore.toFixed(res.scale?.decimalPlaces ?? 2),
            isPassing: l.isPassing,
            badgeColorHex: l.badgeColorHex,
            sortOrder: l.sortOrder || idx + 1,
          })),
        );
      } else {
        setLevelsDraft(DEFAULT_NATIONAL_LEVELS);
      }
    }
  }, []);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SieeConfigResponse>('/api/admin/siee/config', { token });
      hydrateFromResponse(res);
    } catch (err) {
      toast.error(
        'No se pudo cargar la configuración SIEE',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, hydrateFromResponse, toast]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const liveRangeErrors = useMemo(
    () =>
      validateRangesClient(
        levelsDraft,
        Number(configForm.minScore),
        Number(configForm.maxScore),
        Number(configForm.decimalPlaces),
      ),
    [levelsDraft, configForm.minScore, configForm.maxScore, configForm.decimalPlaces],
  );

  async function handleSaveConfig(e?: FormEvent) {
    if (e) e.preventDefault();
    setSavingConfig(true);
    setConfigErrors({});
    try {
      await apiFetch('/api/admin/siee/config', {
        method: 'PUT',
        token,
        body: {
          academicYearId: data?.academicYear?.id ?? null,
          name: configForm.name.trim() || 'Configuración SIEE Institucional',
          minScore: Number(configForm.minScore),
          maxScore: Number(configForm.maxScore),
          passingScore: Number(configForm.passingScore),
          decimalPlaces: Number(configForm.decimalPlaces),
          roundingMode: configForm.roundingMode,
          periodsCount: Number(configForm.periodsCount),
          maxAbsencePercent: Number(configForm.maxAbsencePercent),
          allowPartialWeights: configForm.allowPartialWeights,
          enableBehaviorGrading: data?.capabilities.allowBehaviorModule
            ? configForm.enableBehaviorGrading
            : false,
          enablePeriodRecovery: configForm.enablePeriodRecovery,
          periodRecoveryRule: configForm.periodRecoveryRule,
          showRecoveryBadgeOnReport: configForm.showRecoveryBadgeOnReport,
          enableYearEndRecovery: configForm.enableYearEndRecovery,
          maxFailedAreasToPromote: Number(configForm.maxFailedAreasToPromote),
        },
      });
      toast.success('Configuración SIEE guardada', 'Las reglas de evaluación quedaron vigentes.');
      await loadConfig();
    } catch (err) {
      setConfigErrors(extractFieldErrors(err));
      toast.error('Error guardando configuración SIEE', err instanceof Error ? err.message : '');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleSaveScales() {
    if (liveRangeErrors.length > 0) {
      toast.warning('Corrige los rangos de la Escala Nacional', liveRangeErrors[0]);
      return;
    }
    setSavingScales(true);
    try {
      // Guardar primero cambios numéricos de escala si los hubo
      await apiFetch('/api/admin/siee/config', {
        method: 'PUT',
        token,
        body: {
          academicYearId: data?.academicYear?.id ?? null,
          name: configForm.name.trim() || 'Configuración SIEE Institucional',
          minScore: Number(configForm.minScore),
          maxScore: Number(configForm.maxScore),
          passingScore: Number(configForm.passingScore),
          decimalPlaces: Number(configForm.decimalPlaces),
          roundingMode: configForm.roundingMode,
          periodsCount: Number(configForm.periodsCount),
          maxAbsencePercent: Number(configForm.maxAbsencePercent),
          allowPartialWeights: configForm.allowPartialWeights,
          enableBehaviorGrading: data?.capabilities.allowBehaviorModule
            ? configForm.enableBehaviorGrading
            : false,
          enablePeriodRecovery: configForm.enablePeriodRecovery,
          periodRecoveryRule: configForm.periodRecoveryRule,
          showRecoveryBadgeOnReport: configForm.showRecoveryBadgeOnReport,
          enableYearEndRecovery: configForm.enableYearEndRecovery,
          maxFailedAreasToPromote: Number(configForm.maxFailedAreasToPromote),
        },
      });

      await apiFetch('/api/admin/siee/scales', {
        method: 'PUT',
        token,
        body: {
          academicYearId: data?.academicYear?.id ?? null,
          scaleConfigId: data?.scale?.id,
          levels: levelsDraft.map((l, idx) => ({
            id: l.id,
            nationalLevel: l.nationalLevel,
            code: l.code.trim().toUpperCase() || l.nationalLevel,
            label: l.label.trim(),
            minScore: Number(l.minScore),
            maxScore: Number(l.maxScore),
            isPassing: l.isPassing,
            badgeColorHex: l.badgeColorHex,
            sortOrder: idx + 1,
          })),
        },
      });
      toast.success(
        'Escala Numérica y Escala Nacional guardadas',
        'Rangos verificados sin solapamientos ni huecos.',
      );
      await loadConfig();
    } catch (err) {
      toast.error('Error guardando Escala Nacional', err instanceof Error ? err.message : '');
    } finally {
      setSavingScales(false);
    }
  }

  async function handleSeedColombiaMen() {
    setSeedingPreset(true);
    try {
      await apiFetch('/api/admin/siee/preset/colombia-men', {
        method: 'POST',
        token,
        body: {
          academicYearId: data?.academicYear?.id,
          resetExistingScale: true,
        },
      });
      toast.success(
        'Preset COLOMBIA_MEN aplicado',
        'Escala 1.00–5.00, 4 desempeños nacionales y reglas Decreto 1290 restablecidos.',
      );
      await loadConfig();
    } catch (err) {
      toast.error('No se pudo inicializar el preset', err instanceof Error ? err.message : '');
    } finally {
      setSeedingPreset(false);
    }
  }

  if (loading || !data) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
      </div>
    );
  }

  const allowBehavior = data.capabilities.allowBehaviorModule;
  const allowAttendance = data.capabilities.allowAttendance;

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <SlidersHorizontal className="h-5 w-5 text-blue-700" />
              Configuración SIEE — Evaluación Institucional
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-blue-900">
              <Award className="h-3.5 w-3.5" />
              {data.gradingProfile === 'PARTIAL_SIMPLE'
                ? 'Módulo 1 · Parciales Ágil'
                : data.gradingProfile}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Vista adaptativa al perfil <strong>{data.gradingProfile}</strong> asignado al colegio.
            Configura escala numérica, equivalencia a la Escala Nacional, periodos con ventanas de
            nivelación y reglas de recuperación, asistencia y convivencia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadConfig()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
          <button
            type="button"
            disabled={seedingPreset}
            onClick={() => void handleSeedColombiaMen()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {seedingPreset ? 'Aplicando...' : 'Preset COLOMBIA_MEN'}
          </button>
        </div>
      </div>

      {/* Pestañas adaptativas exclusivas de PARTIAL_SIMPLE */}
      <FormTabs
        activeTab={tab}
        onChange={(id) => setTab(id as typeof tab)}
        tabs={[
          {
            id: 'SCALES',
            label: 'Escala Numérica y Escala Nacional',
            icon: Award,
            hasError: liveRangeErrors.length > 0 || Object.values(configErrors).some(Boolean),
          },
          {
            id: 'PERIODS',
            label: 'Periodos, Pesos y Ventanas',
            icon: CalendarClock,
            badgeCount: data.periods.length,
          },
          {
            id: 'RULES',
            label: 'Nivelaciones, Asistencia y Convivencia',
            icon: ShieldCheck,
          },
        ]}
      />

      {/* PESTAÑA 1: ESCALA NUMÉRICA Y ESCALA NACIONAL */}
      {tab === 'SCALES' && (
        <div className="space-y-6">
          <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField
              label="Nombre de la configuración SIEE"
              error={configErrors.name}
              className="sm:col-span-2 lg:col-span-4"
            >
              <input
                value={configForm.name}
                onChange={(e) => setConfigForm({ ...configForm, name: e.target.value })}
                className={fieldInputClass(Boolean(configErrors.name))}
              />
            </FormField>

            <FormField label="Nota mínima" required error={configErrors.minScore}>
              <input
                type="number"
                step="0.01"
                value={configForm.minScore}
                onChange={(e) => setConfigForm({ ...configForm, minScore: e.target.value })}
                className={fieldInputClass(Boolean(configErrors.minScore))}
              />
            </FormField>

            <FormField label="Nota máxima" required error={configErrors.maxScore}>
              <input
                type="number"
                step="0.01"
                value={configForm.maxScore}
                onChange={(e) => setConfigForm({ ...configForm, maxScore: e.target.value })}
                className={fieldInputClass(Boolean(configErrors.maxScore))}
              />
            </FormField>

            <FormField label="Mínima aprobatoria" required error={configErrors.passingScore}>
              <input
                type="number"
                step="0.01"
                value={configForm.passingScore}
                onChange={(e) => setConfigForm({ ...configForm, passingScore: e.target.value })}
                className={fieldInputClass(Boolean(configErrors.passingScore))}
              />
            </FormField>

            <FormField label="Decimales (0–2)">
              <SearchableSelect
                value={configForm.decimalPlaces}
                onChange={(e) => setConfigForm({ ...configForm, decimalPlaces: e.target.value })}
                className={fieldInputClass(false)}
              >
                <option value="0">0 decimales (enteros)</option>
                <option value="1">1 decimal (ej. 4.5)</option>
                <option value="2">2 decimales (ej. 4.55)</option>
              </SearchableSelect>
            </FormField>

            <FormField label="Modo de redondeo" className="sm:col-span-2">
              <SearchableSelect
                value={configForm.roundingMode}
                onChange={(e) =>
                  setConfigForm({ ...configForm, roundingMode: e.target.value as RoundingModeType })
                }
                className={fieldInputClass(false)}
              >
                <option value="HALF_UP">Redondeo estándar (HALF_UP)</option>
                <option value="TRUNCATE">Truncar decimales (TRUNCATE)</option>
                <option value="CEIL">Redondeo hacia arriba (CEIL)</option>
                <option value="NONE">Sin redondeo artificial (NONE — 2 dec. exactos)</option>
              </SearchableSelect>
            </FormField>

            <div className="flex items-center sm:col-span-2">
              <label className="flex w-full cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                <input
                  type="checkbox"
                  checked={configForm.allowPartialWeights}
                  onChange={(e) =>
                    setConfigForm({ ...configForm, allowPartialWeights: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  <strong className="block text-slate-900">
                    Permitir pesos porcentuales en notas parciales
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Desactivado: promedio simple equitativo. Activado: el docente puede asignar % a
                    cada parcial (se pondera automáticamente cuando suman 100%).
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* Tabla interactiva de Escala Nacional */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Palette className="h-4 w-4 text-blue-700" />
                  Equivalencia a la Escala Nacional (Decreto 1290)
                </h2>
                <p className="text-xs text-slate-500">
                  Los rangos deben cubrir exactamente desde <strong>{configForm.minScore}</strong>{' '}
                  hasta <strong>{configForm.maxScore}</strong> sin solapamientos ni huecos.
                </p>
              </div>
              {liveRangeErrors.length === 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Rangos válidos y continuos
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {liveRangeErrors.length} inconsistencia(s)
                </span>
              )}
            </div>

            {liveRangeErrors.length > 0 && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
                <ul className="list-disc space-y-1 pl-4">
                  {liveRangeErrors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <th className="px-3 py-2.5">Nivel Nacional</th>
                    <th className="px-3 py-2.5">Etiqueta Institucional</th>
                    <th className="px-3 py-2.5">Desde</th>
                    <th className="px-3 py-2.5">Hasta</th>
                    <th className="px-3 py-2.5">Aprueba</th>
                    <th className="px-3 py-2.5">Color Badge</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {levelsDraft.map((lvl, idx) => (
                    <tr key={`${lvl.nationalLevel}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5">
                        <span
                          className="inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold text-white"
                          style={{ backgroundColor: lvl.badgeColorHex }}
                        >
                          {lvl.nationalLevel}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          value={lvl.label}
                          onChange={(e) => {
                            const next = [...levelsDraft];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setLevelsDraft(next);
                          }}
                          placeholder={NATIONAL_PERFORMANCE_LABELS[lvl.nationalLevel]}
                          className={fieldInputClass(false)}
                        />
                      </td>
                      <td className="w-28 px-3 py-2.5">
                        <input
                          type="number"
                          step="0.01"
                          value={lvl.minScore}
                          onChange={(e) => {
                            const next = [...levelsDraft];
                            next[idx] = { ...next[idx], minScore: e.target.value };
                            setLevelsDraft(next);
                          }}
                          className={fieldInputClass(false)}
                        />
                      </td>
                      <td className="w-28 px-3 py-2.5">
                        <input
                          type="number"
                          step="0.01"
                          value={lvl.maxScore}
                          onChange={(e) => {
                            const next = [...levelsDraft];
                            next[idx] = { ...next[idx], maxScore: e.target.value };
                            setLevelsDraft(next);
                          }}
                          className={fieldInputClass(false)}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                          <input
                            type="checkbox"
                            checked={lvl.isPassing}
                            onChange={(e) => {
                              const next = [...levelsDraft];
                              next[idx] = { ...next[idx], isPassing: e.target.checked };
                              setLevelsDraft(next);
                            }}
                            className="h-4 w-4"
                          />
                          {lvl.isPassing ? 'Sí' : 'No'}
                        </label>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={lvl.badgeColorHex}
                            onChange={(e) => {
                              const next = [...levelsDraft];
                              next[idx] = { ...next[idx], badgeColorHex: e.target.value };
                              setLevelsDraft(next);
                            }}
                            className="h-7 w-9 cursor-pointer rounded border border-slate-200 bg-white"
                          />
                          <span className="font-mono text-[11px] text-slate-500">
                            {lvl.badgeColorHex}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={savingScales || liveRangeErrors.length > 0}
                onClick={() => void handleSaveScales()}
                className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Save className="h-4 w-4" />
                {savingScales ? 'Guardando Escala...' : 'Guardar Escala Numérica y Nacional'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PESTAÑA 2: PERIODOS, PESOS (100%) Y VENTANAS DE DIGITACIÓN / NIVELACIÓN */}
      {tab === 'PERIODS' && (
        <div className="space-y-4">
          <GradingPeriodsManager token={token} schoolName={schoolName} />
        </div>
      )}

      {/* PESTAÑA 3: REGLAS DE NIVELACIÓN, ASISTENCIA Y CONVIVENCIA */}
      {tab === 'RULES' && (
        <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-5">
          {/* Bloque 1: Nivelaciones / Recuperaciones de Periodo */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                1. Nivelaciones / Recuperaciones de Periodo
              </h2>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={configForm.enablePeriodRecovery}
                  onChange={(e) =>
                    setConfigForm({ ...configForm, enablePeriodRecovery: e.target.checked })
                  }
                  className="h-4 w-4"
                />
                Habilitar nivelaciones de periodo
              </label>
            </div>

            {configForm.enablePeriodRecovery && (
              <div className="grid gap-3 md:grid-cols-3">
                {PERIOD_RECOVERY_RULES.map((ruleCode) => {
                  const meta = PERIOD_RECOVERY_RULE_LABELS[ruleCode];
                  const selected = configForm.periodRecoveryRule === ruleCode;
                  return (
                    <button
                      key={ruleCode}
                      type="button"
                      onClick={() =>
                        setConfigForm({ ...configForm, periodRecoveryRule: ruleCode })
                      }
                      className={`rounded-xl border p-3.5 text-left transition ${
                        selected
                          ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <p className="font-mono text-[10px] font-bold text-blue-700">{ruleCode}</p>
                      <p className="mt-1 text-xs font-bold text-slate-900">{meta.label}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
              <input
                type="checkbox"
                checked={configForm.showRecoveryBadgeOnReport}
                onChange={(e) =>
                  setConfigForm({ ...configForm, showRecoveryBadgeOnReport: e.target.checked })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Mostrar distintivo &quot;Nivelado&quot; en boletines y planillas
                </strong>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  Indica visualmente cuando la nota definitiva del periodo proviene de una
                  nivelación/recuperación aprobada.
                </span>
              </span>
            </label>
          </div>

          {/* Bloque 2: Asistencia */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">2. Umbral de Inasistencias</h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  allowAttendance
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {allowAttendance
                  ? 'Capacidad activa (SuperAdmin)'
                  : 'Deshabilitada por SuperAdmin'}
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Porcentaje máximo de inasistencias permitido (%)"
                hint="Si un estudiante supera este % de fallas en el periodo, se activa la alerta de inasistencia en planilla (Decreto 1290 habitual: 25%)."
              >
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={100}
                  disabled={!allowAttendance}
                  value={configForm.maxAbsencePercent}
                  onChange={(e) =>
                    setConfigForm({ ...configForm, maxAbsencePercent: e.target.value })
                  }
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField
                label="Áreas máximas reprobadas para promoción"
                hint="Referencia usada en el consolidado anual para determinar estado de promoción."
              >
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={configForm.maxFailedAreasToPromote}
                  onChange={(e) =>
                    setConfigForm({ ...configForm, maxFailedAreasToPromote: e.target.value })
                  }
                  className={fieldInputClass(false)}
                />
              </FormField>
            </div>
          </div>

          {/* Bloque 3: Convivencia / Comportamiento (visible solo si allowBehaviorModule = true) */}
          {allowBehavior ? (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
              <label className="flex cursor-pointer items-start gap-3 text-xs">
                <input
                  type="checkbox"
                  checked={configForm.enableBehaviorGrading}
                  onChange={(e) =>
                    setConfigForm({ ...configForm, enableBehaviorGrading: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  <strong className="block text-sm text-slate-900">
                    3. Activar Valoración de Convivencia / Comportamiento por Periodo
                  </strong>
                  <span className="mt-1 block text-slate-600">
                    Habilita la pestaña de Convivencia dentro de la planilla docente para registrar
                    nota numérica o nivel de desempeño y observaciones comportamentales por periodo.
                  </span>
                </span>
              </label>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
              La capacidad de <strong>Convivencia / Comportamiento</strong> no está habilitada para
              este colegio en el plano SuperAdmin.
            </div>
          )}

          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Save className="h-4 w-4" />
              {savingConfig ? 'Guardando Reglas...' : 'Guardar Reglas SIEE'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
