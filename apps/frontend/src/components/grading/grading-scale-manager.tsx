'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  CheckCircle2,
  Layers,
  List,
  Palette,
  Pencil,
  Percent,
  Plus,
  Save,
  SlidersHorizontal,
  Star,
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
  EvaluationComponentItem,
  GradingModelType,
  GradingScaleItem,
  PerformanceLevelItem,
  RoundingModeType,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { SieeConfigManager } from './siee-config-manager';
import type { SieeConfigResponse } from './types';

interface GradingScaleManagerProps {
  token: string;
  schoolName?: string;
  onOpenGlobalSettings?: (
    tab: 'ADMISSIONS' | 'PROMOTION' | 'ATTENDANCE_SIMPADE' | 'EVALUATION_5D' | 'REPORTS_CODES',
  ) => void;
  onOpenPeriods?: () => void;
}

const MODEL_LABELS: Record<GradingModelType, string> = {
  WEIGHTED_COMPONENTS: 'Componentes Ponderados 5D (Cognitivo / Procedimental / Actitudinal)',
  DIRECT_PERIOD_GRADE: 'Nota Directa por Periodo',
  ACHIEVEMENT_INDICATORS: 'Actividades e Indicadores de Logro',
};

const ROUNDING_LABELS: Record<RoundingModeType, string> = {
  HALF_UP: 'Redondeo estándar (HALF_UP)',
  TRUNCATE: 'Truncar decimales (TRUNCATE)',
  CEIL: 'Redondeo hacia arriba (CEIL)',
  NONE: 'Sin redondeo artificial (NONE)',
};

export function GradingScaleManager({
  token,
  schoolName,
  onOpenGlobalSettings,
  onOpenPeriods,
}: GradingScaleManagerProps) {
  const [resolvedProfile, setResolvedProfile] = useState<'LOADING' | 'SIEE_ADAPTIVE' | 'OTHER'>('LOADING');

  useEffect(() => {
    let active = true;
    apiFetch<SieeConfigResponse>('/api/admin/siee/config', { token })
      .then((res) => {
        if (!active) return;
        setResolvedProfile(
          res.gradingProfile === 'PARTIAL_SIMPLE' ||
            res.gradingProfile === 'PERFORMANCE_ONLY' ||
            res.gradingProfile === 'INTEGRAL_5D'
            ? 'SIEE_ADAPTIVE'
            : 'OTHER',
        );
      })
      .catch(() => {
        if (active) setResolvedProfile('OTHER');
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (resolvedProfile === 'SIEE_ADAPTIVE') {
    return (
      <SieeConfigManager
        token={token}
        schoolName={schoolName}
        onOpenGlobalSettings={onOpenGlobalSettings}
        onOpenPeriods={onOpenPeriods}
      />
    );
  }

  return <LegacyGradingScaleManager token={token} schoolName={schoolName} />;
}

function LegacyGradingScaleManager({ token, schoolName }: GradingScaleManagerProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [scales, setScales] = useState<GradingScaleItem[]>([]);
  const [selectedScaleId, setSelectedScaleId] = useState<string>('');
  const [sectionTab, setSectionTab] = useState<'SCALE' | 'LEVELS' | 'COMPONENTS'>('SCALE');

  // Formulario de escala
  const [isCreatingScale, setIsCreatingScale] = useState(false);
  const [scaleForm, setScaleForm] = useState({
    name: '',
    minScore: '1.00',
    maxScore: '5.00',
    passingScore: '3.00',
    decimalPlaces: '2',
    roundingMode: 'HALF_UP' as RoundingModeType,
    evaluationModel: 'WEIGHTED_COMPONENTS' as GradingModelType,
    periodsCount: '4',
    enablePeriodRecovery: true,
    enableYearEndRecovery: true,
    maxFailedAreasToPromote: '2',
    isActive: true,
  });
  const [scaleErrors, setScaleErrors] = useState<FieldErrors>({});

  // Sub-pestañas LIST / FORM para Desempeños (eva_desempenos_5d)
  const [levelsView, setLevelsView] = useState<'LIST' | 'FORM'>('LIST');
  const [editingLevelId, setEditingLevelId] = useState<string | null>(null);
  const [levelForm, setLevelForm] = useState({
    code: '',
    label: '',
    minScore: '',
    maxScore: '',
    isPassing: true,
    badgeColorHex: '#1D4ED8',
    sortOrder: '1',
  });
  const [levelErrors, setLevelErrors] = useState<FieldErrors>({});

  // Sub-pestañas LIST / FORM para Componentes (eva_componentes_5d)
  const [componentsView, setComponentsView] = useState<'LIST' | 'FORM'>('LIST');
  const [editingComponentId, setEditingComponentId] = useState<string | null>(null);
  const [componentForm, setComponentForm] = useState({
    code: '',
    name: '',
    weightPct: '',
    sortOrder: '1',
  });
  const [componentErrors, setComponentErrors] = useState<FieldErrors>({});

  const selectedScale = scales.find((s) => s.id === selectedScaleId) ?? scales[0] ?? null;

  const hydrateScaleForm = useCallback((scale: GradingScaleItem) => {
    setScaleForm({
      name: scale.name,
      minScore: String(scale.minScore),
      maxScore: String(scale.maxScore),
      passingScore: String(scale.passingScore),
      decimalPlaces: String(scale.decimalPlaces),
      roundingMode: scale.roundingMode,
      evaluationModel: scale.evaluationModel,
      periodsCount: String(scale.periodsCount),
      enablePeriodRecovery: scale.enablePeriodRecovery,
      enableYearEndRecovery: scale.enableYearEndRecovery,
      maxFailedAreasToPromote: String(scale.maxFailedAreasToPromote),
      isActive: scale.isActive,
    });
  }, []);

  const loadScales = useCallback(async () => {
    try {
      const list = await apiFetch<GradingScaleItem[]>('/api/grading/scales', { token });
      setScales(list);
      if (list.length > 0) {
        const current =
          list.find((s) => s.id === selectedScaleId) ??
          list.find((s) => s.isActive) ??
          list[0];
        setSelectedScaleId(current.id);
        if (!isCreatingScale) {
          hydrateScaleForm(current);
        }
      }
    } catch (err) {
      toast.error(
        'No se pudieron cargar las escalas 5D',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, selectedScaleId, isCreatingScale, hydrateScaleForm, toast]);

  useEffect(() => {
    void loadScales();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function handleSelectScale(id: string) {
    setSelectedScaleId(id);
    setIsCreatingScale(false);
    setScaleErrors({});
    const found = scales.find((s) => s.id === id);
    if (found) hydrateScaleForm(found);
  }

  function startNewScale() {
    setIsCreatingScale(true);
    setScaleErrors({});
    setScaleForm({
      name: 'Nueva Escala Institucional 5D',
      minScore: '0',
      maxScore: '100',
      passingScore: '60',
      decimalPlaces: '1',
      roundingMode: 'HALF_UP',
      evaluationModel: 'WEIGHTED_COMPONENTS',
      periodsCount: '4',
      enablePeriodRecovery: true,
      enableYearEndRecovery: true,
      maxFailedAreasToPromote: '2',
      isActive: false,
    });
  }

  async function handleSaveScale(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const min = Number(scaleForm.minScore);
    const max = Number(scaleForm.maxScore);
    const pass = Number(scaleForm.passingScore);
    if (scaleForm.name.trim().length < 3) errs.name = 'Ingresa al menos 3 caracteres.';
    if (Number.isNaN(min) || min < 0) errs.minScore = 'Nota mínima inválida.';
    if (Number.isNaN(max) || max <= min) errs.maxScore = 'Debe ser mayor que la nota mínima.';
    if (Number.isNaN(pass) || pass < min || pass > max) {
      errs.passingScore = 'Debe estar dentro del rango [mínima, máxima].';
    }
    if (Object.keys(errs).length > 0) {
      setScaleErrors(errs);
      toast.warning('Revisa los parámetros de la escala 5D');
      return;
    }

    setSaving(true);
    setScaleErrors({});
    try {
      const payload = {
        name: scaleForm.name.trim(),
        minScore: min,
        maxScore: max,
        passingScore: pass,
        decimalPlaces: Number(scaleForm.decimalPlaces),
        roundingMode: scaleForm.roundingMode,
        evaluationModel: scaleForm.evaluationModel,
        periodsCount: Number(scaleForm.periodsCount),
        enablePeriodRecovery: scaleForm.enablePeriodRecovery,
        enableYearEndRecovery: scaleForm.enableYearEndRecovery,
        maxFailedAreasToPromote: Number(scaleForm.maxFailedAreasToPromote),
        isActive: scaleForm.isActive,
      };

      if (isCreatingScale || !selectedScale) {
        const created = await apiFetch<GradingScaleItem>('/api/grading/scales', {
          method: 'POST',
          token,
          body: payload,
        });
        setIsCreatingScale(false);
        setSelectedScaleId(created.id);
        toast.success('Escala 5D creada', created.name);
      } else {
        await apiFetch<GradingScaleItem>(`/api/grading/scales/${selectedScale.id}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Escala 5D actualizada', payload.name);
      }
      await loadScales();
    } catch (err) {
      setScaleErrors(extractFieldErrors(err));
      toast.error('Error guardando escala 5D', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleActivateScale(id: string) {
    setSaving(true);
    try {
      await apiFetch(`/api/grading/scales/${id}/activate`, { method: 'POST', token });
      toast.success('Escala 5D activada', 'Ahora rige todas las planillas y boletines.');
      await loadScales();
    } catch (err) {
      toast.error('Error activando escala', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  // --- CRUD Niveles de Desempeño ---
  function resetLevelForm() {
    setEditingLevelId(null);
    setLevelErrors({});
    setLevelForm({
      code: '',
      label: '',
      minScore: selectedScale ? String(selectedScale.minScore) : '1.00',
      maxScore: selectedScale ? String(selectedScale.maxScore) : '5.00',
      isPassing: true,
      badgeColorHex: '#1D4ED8',
      sortOrder: String((selectedScale?.performanceLevels.length ?? 0) + 1),
    });
  }

  function startEditLevel(lvl: PerformanceLevelItem) {
    setEditingLevelId(lvl.id);
    setLevelErrors({});
    setLevelForm({
      code: lvl.code,
      label: lvl.label,
      minScore: String(lvl.minScore),
      maxScore: String(lvl.maxScore),
      isPassing: lvl.isPassing,
      badgeColorHex: lvl.badgeColorHex,
      sortOrder: String(lvl.sortOrder),
    });
    setLevelsView('FORM');
  }

  async function handleSaveLevel(e: FormEvent) {
    e.preventDefault();
    if (!selectedScale) return;
    const errs: FieldErrors = {};
    if (levelForm.code.trim().length < 2) errs.code = 'Código obligatorio (ej. SUPERIOR).';
    if (levelForm.label.trim().length < 2) errs.label = 'Etiqueta obligatoria.';
    const min = Number(levelForm.minScore);
    const max = Number(levelForm.maxScore);
    if (Number.isNaN(min) || Number.isNaN(max) || max < min) {
      errs.maxScore = 'La nota máxima debe ser mayor o igual a la mínima.';
    }
    if (Object.keys(errs).length > 0) {
      setLevelErrors(errs);
      toast.warning('Revisa los datos del nivel de desempeño');
      return;
    }

    setSaving(true);
    setLevelErrors({});
    try {
      const payload = {
        code: levelForm.code.trim().toUpperCase(),
        label: levelForm.label.trim(),
        minScore: min,
        maxScore: max,
        isPassing: levelForm.isPassing,
        badgeColorHex: levelForm.badgeColorHex,
        sortOrder: Number(levelForm.sortOrder) || 0,
      };
      if (editingLevelId) {
        await apiFetch(`/api/grading/performance-levels/${editingLevelId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Nivel actualizado', payload.label);
      } else {
        await apiFetch('/api/grading/performance-levels', {
          method: 'POST',
          token,
          body: { scaleConfigId: selectedScale.id, ...payload },
        });
        toast.success('Nivel de desempeño agregado', payload.label);
      }
      resetLevelForm();
      setLevelsView('LIST');
      await loadScales();
    } catch (err) {
      setLevelErrors(extractFieldErrors(err));
      toast.error('Error guardando nivel', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteLevel(id: string) {
    try {
      await apiFetch(`/api/grading/performance-levels/${id}`, { method: 'DELETE', token });
      toast.info('Nivel de desempeño eliminado');
      await loadScales();
    } catch (err) {
      toast.error('No se pudo eliminar el nivel', err instanceof Error ? err.message : '');
    }
  }

  // --- CRUD Componentes 5D ---
  function resetComponentForm() {
    setEditingComponentId(null);
    setComponentErrors({});
    const remaining = Math.max(0, 100 - (selectedScale?.componentsTotalWeightPct ?? 0));
    setComponentForm({
      code: '',
      name: '',
      weightPct: remaining > 0 ? String(Number(remaining.toFixed(2))) : '10',
      sortOrder: String((selectedScale?.evaluationComponents.length ?? 0) + 1),
    });
  }

  function startEditComponent(comp: EvaluationComponentItem) {
    setEditingComponentId(comp.id);
    setComponentErrors({});
    setComponentForm({
      code: comp.code,
      name: comp.name,
      weightPct: String(comp.weightPct),
      sortOrder: String(comp.sortOrder),
    });
    setComponentsView('FORM');
  }

  async function handleSaveComponent(e: FormEvent) {
    e.preventDefault();
    if (!selectedScale) return;
    const errs: FieldErrors = {};
    if (componentForm.code.trim().length < 2) errs.code = 'Código obligatorio (ej. COGNITIVO).';
    if (componentForm.name.trim().length < 2) errs.name = 'Nombre obligatorio.';
    const weight = Number(componentForm.weightPct);
    if (Number.isNaN(weight) || weight <= 0 || weight > 100) {
      errs.weightPct = 'Porcentaje entre 0.01% y 100%.';
    }
    if (Object.keys(errs).length > 0) {
      setComponentErrors(errs);
      toast.warning('Revisa los datos del componente 5D');
      return;
    }

    setSaving(true);
    setComponentErrors({});
    try {
      const payload = {
        code: componentForm.code.trim().toUpperCase(),
        name: componentForm.name.trim(),
        weightPct: weight,
        sortOrder: Number(componentForm.sortOrder) || 0,
      };
      if (editingComponentId) {
        await apiFetch(`/api/grading/components/${editingComponentId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Componente actualizado', payload.name);
      } else {
        await apiFetch('/api/grading/components', {
          method: 'POST',
          token,
          body: { scaleConfigId: selectedScale.id, ...payload },
        });
        toast.success('Componente 5D creado', payload.name);
      }
      resetComponentForm();
      setComponentsView('LIST');
      await loadScales();
    } catch (err) {
      setComponentErrors(extractFieldErrors(err));
      toast.error('Error guardando componente', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteComponent(id: string) {
    try {
      await apiFetch(`/api/grading/components/${id}`, { method: 'DELETE', token });
      toast.info('Componente eliminado');
      await loadScales();
    } catch (err) {
      toast.error('No se pudo eliminar el componente', err instanceof Error ? err.message : '');
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  const totalCompPct = selectedScale?.componentsTotalWeightPct ?? 0;

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <SlidersHorizontal className="h-5 w-5 text-blue-700" />
            Escala y Componentes 5D (SIEE)
          </h1>
          <p className="text-xs text-slate-500">
            Parametriza la escala numérica (<code>eva_escalas_5d</code>), los rangos de desempeño (
            <code>eva_desempenos_5d</code>) y los porcentajes de evaluación (
            <code>eva_componentes_5d</code>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scales.length > 0 && (
            <SearchableSelect
              value={isCreatingScale ? '__NEW__' : selectedScale?.id ?? ''}
              onChange={(e) => {
                if (e.target.value === '__NEW__') {
                  startNewScale();
                } else {
                  handleSelectScale(e.target.value);
                }
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              {scales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.minScore}–{s.maxScore}) {s.isActive ? '★ ACTIVA' : ''}
                </option>
              ))}
              <option value="__NEW__">+ Crear nueva escala 5D...</option>
            </SearchableSelect>
          )}
          {selectedScale && !selectedScale.isActive && !isCreatingScale && (
            <button
              type="button"
              onClick={() => handleActivateScale(selectedScale.id)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Star className="h-3.5 w-3.5" />
              Activar Escala
            </button>
          )}
        </div>
      </div>

      <FormTabs
        activeTab={sectionTab}
        onChange={(id) => {
          setSectionTab(id as typeof sectionTab);
          setLevelsView('LIST');
          setComponentsView('LIST');
        }}
        tabs={[
          {
            id: 'SCALE',
            label: isCreatingScale ? 'Nueva Escala 5D' : 'Parámetros de Escala',
            icon: SlidersHorizontal,
            hasError: Object.keys(scaleErrors).length > 0,
          },
          {
            id: 'LEVELS',
            label: 'Niveles de Desempeño',
            icon: Award,
            badgeCount: selectedScale?.performanceLevels.length,
            hasError: Object.keys(levelErrors).length > 0,
          },
          {
            id: 'COMPONENTS',
            label: 'Componentes Ponderados',
            icon: Percent,
            badgeCount: selectedScale?.evaluationComponents.length,
            hasError: Object.keys(componentErrors).length > 0,
          },
        ]}
      />

      {/* PESTAÑA 1: PARÁMETROS GENERALES DE LA ESCALA */}
      {sectionTab === 'SCALE' && (
        <form noValidate onSubmit={handleSaveScale} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField
              label="Nombre de la Escala Institucional"
              required
              icon={Award}
              error={scaleErrors.name}
              className="sm:col-span-2 lg:col-span-3"
            >
              <input
                value={scaleForm.name}
                onChange={(e) => {
                  setScaleForm({ ...scaleForm, name: e.target.value });
                  setScaleErrors((p) => ({ ...p, name: '' }));
                }}
                placeholder="Ej. Escala Nacional 5D — Decreto 1290 (1.0 a 5.0)"
                className={fieldInputClass(Boolean(scaleErrors.name))}
              />
            </FormField>

            <FormField label="Nota Mínima" required error={scaleErrors.minScore}>
              <input
                type="number"
                step="0.01"
                value={scaleForm.minScore}
                onChange={(e) => {
                  setScaleForm({ ...scaleForm, minScore: e.target.value });
                  setScaleErrors((p) => ({ ...p, minScore: '' }));
                }}
                className={fieldInputClass(Boolean(scaleErrors.minScore))}
              />
            </FormField>

            <FormField label="Nota Máxima" required error={scaleErrors.maxScore}>
              <input
                type="number"
                step="0.01"
                value={scaleForm.maxScore}
                onChange={(e) => {
                  setScaleForm({ ...scaleForm, maxScore: e.target.value });
                  setScaleErrors((p) => ({ ...p, maxScore: '' }));
                }}
                className={fieldInputClass(Boolean(scaleErrors.maxScore))}
              />
            </FormField>

            <FormField label="Nota Mínima Aprobatoria" required error={scaleErrors.passingScore}>
              <input
                type="number"
                step="0.01"
                value={scaleForm.passingScore}
                onChange={(e) => {
                  setScaleForm({ ...scaleForm, passingScore: e.target.value });
                  setScaleErrors((p) => ({ ...p, passingScore: '' }));
                }}
                className={fieldInputClass(Boolean(scaleErrors.passingScore))}
              />
            </FormField>

            <FormField label="Modelo de Evaluación 5D" className="sm:col-span-2">
              <SearchableSelect
                value={scaleForm.evaluationModel}
                onChange={(e) =>
                  setScaleForm({
                    ...scaleForm,
                    evaluationModel: e.target.value as GradingModelType,
                  })
                }
                className={fieldInputClass(false)}
              >
                {(Object.keys(MODEL_LABELS) as GradingModelType[]).map((k) => (
                  <option key={k} value={k}>
                    {MODEL_LABELS[k]}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Modo de Redondeo">
              <SearchableSelect
                value={scaleForm.roundingMode}
                onChange={(e) =>
                  setScaleForm({ ...scaleForm, roundingMode: e.target.value as RoundingModeType })
                }
                className={fieldInputClass(false)}
              >
                {(Object.keys(ROUNDING_LABELS) as RoundingModeType[]).map((k) => (
                  <option key={k} value={k}>
                    {ROUNDING_LABELS[k]}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Cifras Decimales (0 a 2)" error={scaleErrors.decimalPlaces}>
              <SearchableSelect
                value={scaleForm.decimalPlaces}
                onChange={(e) => setScaleForm({ ...scaleForm, decimalPlaces: e.target.value })}
                className={fieldInputClass(Boolean(scaleErrors.decimalPlaces))}
              >
                <option value="0">0 decimales (Enteros, ej. 85)</option>
                <option value="1">1 decimal (ej. 4.5)</option>
                <option value="2">2 decimales (ej. 4.55)</option>
              </SearchableSelect>
            </FormField>

            <FormField label="Cantidad de Periodos por Año" error={scaleErrors.periodsCount}>
              <input
                type="number"
                min={1}
                max={6}
                value={scaleForm.periodsCount}
                onChange={(e) => setScaleForm({ ...scaleForm, periodsCount: e.target.value })}
                className={fieldInputClass(Boolean(scaleErrors.periodsCount))}
              />
            </FormField>

            <FormField
              label="Máx. Áreas Reprobadas para Promoción"
              hint="Criterio SIEE para alertas de promoción anual."
              error={scaleErrors.maxFailedAreasToPromote}
            >
              <input
                type="number"
                min={0}
                max={15}
                value={scaleForm.maxFailedAreasToPromote}
                onChange={(e) =>
                  setScaleForm({ ...scaleForm, maxFailedAreasToPromote: e.target.value })
                }
                className={fieldInputClass(Boolean(scaleErrors.maxFailedAreasToPromote))}
              />
            </FormField>
          </div>

          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={scaleForm.enablePeriodRecovery}
                onChange={(e) =>
                  setScaleForm({ ...scaleForm, enablePeriodRecovery: e.target.checked })
                }
                className="h-4 w-4 rounded border-slate-300"
              />
              Habilitar nivelación por periodo
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={scaleForm.enableYearEndRecovery}
                onChange={(e) =>
                  setScaleForm({ ...scaleForm, enableYearEndRecovery: e.target.checked })
                }
                className="h-4 w-4 rounded border-slate-300"
              />
              Habilitar nivelación final anual
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={scaleForm.isActive}
                onChange={(e) => setScaleForm({ ...scaleForm, isActive: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300"
              />
              Escala activa institucional
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            {isCreatingScale && (
              <button
                type="button"
                onClick={() => {
                  setIsCreatingScale(false);
                  if (selectedScale) hydrateScaleForm(selectedScale);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X className="h-4 w-4" />
                Cancelar
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Save className="h-4 w-4" />
              {isCreatingScale ? 'Crear Escala 5D' : 'Guardar Configuración'}
            </button>
          </div>
        </form>
      )}

      {/* PESTAÑA 2: NIVELES DE DESEMPEÑO (LIST / FORM) */}
      {sectionTab === 'LEVELS' && selectedScale && (
        <div className="space-y-4">
          <FormTabs
            activeTab={levelsView}
            onChange={(tab) => {
              if (tab === 'FORM' && levelsView === 'LIST') {
                resetLevelForm();
              }
              if (tab === 'LIST') {
                setEditingLevelId(null);
                setLevelErrors({});
              }
              setLevelsView(tab as 'LIST' | 'FORM');
            }}
            tabs={[
              {
                id: 'LIST',
                label: 'Listado de Desempeños',
                icon: List,
                badgeCount: selectedScale.performanceLevels.length,
              },
              {
                id: 'FORM',
                label: editingLevelId ? `Editando: ${levelForm.code}` : 'Registrar Nivel',
                icon: editingLevelId ? Pencil : Plus,
                hasError: Object.keys(levelErrors).length > 0,
              },
            ]}
          />

          {levelsView === 'LIST' ? (
            <DataTable
              title={`Niveles de Desempeño — ${selectedScale.name}`}
              exportFilename="niveles_desempeno_5d"
              schoolName={schoolName}
              data={selectedScale.performanceLevels}
              getRowKey={(r) => r.id}
              emptyMessage="Aún no se han definido niveles de desempeño en esta escala."
              columns={[
                {
                  key: 'order',
                  header: 'Orden',
                  render: (r) => <span className="font-mono font-bold text-slate-500">#{r.sortOrder}</span>,
                  exportValue: (r) => r.sortOrder,
                },
                {
                  key: 'level',
                  header: 'Desempeño',
                  render: (r) => (
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                        style={{ backgroundColor: r.badgeColorHex }}
                      >
                        {r.code}
                      </span>
                      <span className="font-semibold text-slate-900">{r.label}</span>
                    </div>
                  ),
                  exportValue: (r) => `${r.code} - ${r.label}`,
                },
                {
                  key: 'range',
                  header: 'Rango Numérico',
                  render: (r) => (
                    <span className="font-mono font-semibold text-slate-800">
                      {r.minScore.toFixed(selectedScale.decimalPlaces)} –{' '}
                      {r.maxScore.toFixed(selectedScale.decimalPlaces)}
                    </span>
                  ),
                  exportValue: (r) => `${r.minScore} - ${r.maxScore}`,
                },
                {
                  key: 'passing',
                  header: 'Estado',
                  render: (r) =>
                    r.isPassing ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" />
                        Aprobatorio
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-semibold text-red-800">
                        Reprobatorio
                      </span>
                    ),
                  exportValue: (r) => (r.isPassing ? 'Aprobatorio' : 'Reprobatorio'),
                },
                {
                  key: 'actions',
                  header: 'Acciones',
                  excludeFromExport: true,
                  render: (r) => (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditLevel(r)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteLevel(r.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3 w-3" />
                        Eliminar
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <form noValidate onSubmit={handleSaveLevel} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField label="Código (Mayúsculas)" required error={levelErrors.code}>
                  <input
                    value={levelForm.code}
                    onChange={(e) => {
                      setLevelForm({ ...levelForm, code: e.target.value.toUpperCase() });
                      setLevelErrors((p) => ({ ...p, code: '' }));
                    }}
                    placeholder="SUPERIOR"
                    className={fieldInputClass(Boolean(levelErrors.code))}
                  />
                </FormField>

                <FormField label="Etiqueta Visible" required error={levelErrors.label}>
                  <input
                    value={levelForm.label}
                    onChange={(e) => {
                      setLevelForm({ ...levelForm, label: e.target.value });
                      setLevelErrors((p) => ({ ...p, label: '' }));
                    }}
                    placeholder="Desempeño Superior"
                    className={fieldInputClass(Boolean(levelErrors.label))}
                  />
                </FormField>

                <FormField label="Orden de Visualización" error={levelErrors.sortOrder}>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={levelForm.sortOrder}
                    onChange={(e) => setLevelForm({ ...levelForm, sortOrder: e.target.value })}
                    className={fieldInputClass(Boolean(levelErrors.sortOrder))}
                  />
                </FormField>

                <FormField label="Nota Mínima del Rango" required error={levelErrors.minScore}>
                  <input
                    type="number"
                    step="0.01"
                    value={levelForm.minScore}
                    onChange={(e) => {
                      setLevelForm({ ...levelForm, minScore: e.target.value });
                      setLevelErrors((p) => ({ ...p, minScore: '' }));
                    }}
                    className={fieldInputClass(Boolean(levelErrors.minScore))}
                  />
                </FormField>

                <FormField label="Nota Máxima del Rango" required error={levelErrors.maxScore}>
                  <input
                    type="number"
                    step="0.01"
                    value={levelForm.maxScore}
                    onChange={(e) => {
                      setLevelForm({ ...levelForm, maxScore: e.target.value });
                      setLevelErrors((p) => ({ ...p, maxScore: '' }));
                    }}
                    className={fieldInputClass(Boolean(levelErrors.maxScore))}
                  />
                </FormField>

                <FormField label="Color de Etiqueta" icon={Palette} error={levelErrors.badgeColorHex}>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={levelForm.badgeColorHex}
                      onChange={(e) =>
                        setLevelForm({ ...levelForm, badgeColorHex: e.target.value })
                      }
                      className="h-9 w-12 cursor-pointer rounded border border-slate-300"
                    />
                    <input
                      value={levelForm.badgeColorHex}
                      onChange={(e) =>
                        setLevelForm({ ...levelForm, badgeColorHex: e.target.value })
                      }
                      className={fieldInputClass(Boolean(levelErrors.badgeColorHex))}
                    />
                  </div>
                </FormField>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={levelForm.isPassing}
                  onChange={(e) => setLevelForm({ ...levelForm, isPassing: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Nivel aprobatorio (supera el mínimo institucional)
              </label>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    resetLevelForm();
                    setLevelsView('LIST');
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
                  {editingLevelId ? 'Actualizar Nivel' : 'Guardar Nivel'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* PESTAÑA 3: COMPONENTES PONDERADOS 5D (LIST / FORM) */}
      {sectionTab === 'COMPONENTS' && selectedScale && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                <Layers className="h-4 w-4 text-blue-700" />
                Distribución porcentual de componentes 5D
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-bold ${
                  Math.abs(totalCompPct - 100) < 0.01
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {totalCompPct.toFixed(2)}% / 100%
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full transition-all ${
                  Math.abs(totalCompPct - 100) < 0.01 ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
                style={{ width: `${Math.min(100, totalCompPct)}%` }}
              />
            </div>
          </div>

          <FormTabs
            activeTab={componentsView}
            onChange={(tab) => {
              if (tab === 'FORM' && componentsView === 'LIST') {
                resetComponentForm();
              }
              if (tab === 'LIST') {
                setEditingComponentId(null);
                setComponentErrors({});
              }
              setComponentsView(tab as 'LIST' | 'FORM');
            }}
            tabs={[
              {
                id: 'LIST',
                label: 'Listado de Componentes',
                icon: List,
                badgeCount: selectedScale.evaluationComponents.length,
              },
              {
                id: 'FORM',
                label: editingComponentId
                  ? `Editando: ${componentForm.code}`
                  : 'Registrar Componente',
                icon: editingComponentId ? Pencil : Plus,
                hasError: Object.keys(componentErrors).length > 0,
              },
            ]}
          />

          {componentsView === 'LIST' ? (
            <DataTable
              title={`Componentes de Evaluación — ${selectedScale.name}`}
              exportFilename="componentes_evaluacion_5d"
              schoolName={schoolName}
              data={selectedScale.evaluationComponents}
              getRowKey={(c) => c.id}
              emptyMessage="No hay componentes configurados en esta escala."
              columns={[
                {
                  key: 'order',
                  header: 'Orden',
                  render: (c) => <span className="font-mono font-bold text-slate-500">#{c.sortOrder}</span>,
                  exportValue: (c) => c.sortOrder,
                },
                {
                  key: 'code',
                  header: 'Código',
                  render: (c) => (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800">
                      {c.code}
                    </span>
                  ),
                  exportValue: (c) => c.code,
                },
                {
                  key: 'name',
                  header: 'Nombre del Componente',
                  render: (c) => <span className="font-semibold text-slate-900">{c.name}</span>,
                  exportValue: (c) => c.name,
                },
                {
                  key: 'weight',
                  header: 'Peso (%)',
                  render: (c) => (
                    <span className="font-mono font-bold text-blue-800">
                      {c.weightPct.toFixed(2)}%
                    </span>
                  ),
                  exportValue: (c) => c.weightPct,
                },
                {
                  key: 'actions',
                  header: 'Acciones',
                  excludeFromExport: true,
                  render: (c) => (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditComponent(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteComponent(c.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3 w-3" />
                        Eliminar
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <form noValidate onSubmit={handleSaveComponent} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField label="Código" required error={componentErrors.code}>
                  <input
                    value={componentForm.code}
                    onChange={(e) => {
                      setComponentForm({ ...componentForm, code: e.target.value.toUpperCase() });
                      setComponentErrors((p) => ({ ...p, code: '' }));
                    }}
                    placeholder="COGNITIVO"
                    className={fieldInputClass(Boolean(componentErrors.code))}
                  />
                </FormField>

                <FormField
                  label="Nombre del Componente"
                  required
                  error={componentErrors.name}
                  className="sm:col-span-2"
                >
                  <input
                    value={componentForm.name}
                    onChange={(e) => {
                      setComponentForm({ ...componentForm, name: e.target.value });
                      setComponentErrors((p) => ({ ...p, name: '' }));
                    }}
                    placeholder="Componente Cognitivo (Evaluaciones)"
                    className={fieldInputClass(Boolean(componentErrors.name))}
                  />
                </FormField>

                <FormField label="Porcentaje (%)" required error={componentErrors.weightPct}>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="100"
                    value={componentForm.weightPct}
                    onChange={(e) => {
                      setComponentForm({ ...componentForm, weightPct: e.target.value });
                      setComponentErrors((p) => ({ ...p, weightPct: '' }));
                    }}
                    className={fieldInputClass(Boolean(componentErrors.weightPct))}
                  />
                </FormField>

                <FormField label="Orden" error={componentErrors.sortOrder}>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={componentForm.sortOrder}
                    onChange={(e) =>
                      setComponentForm({ ...componentForm, sortOrder: e.target.value })
                    }
                    className={fieldInputClass(Boolean(componentErrors.sortOrder))}
                  />
                </FormField>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    resetComponentForm();
                    setComponentsView('LIST');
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
                  {editingComponentId ? 'Actualizar Componente' : 'Guardar Componente'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
