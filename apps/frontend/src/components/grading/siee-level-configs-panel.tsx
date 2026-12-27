'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  GraduationCap,
  Lock,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_QUALITATIVE_SCALE_PREESCOLAR,
  EDUCATION_LEVELS,
  LEVEL_EVALUATION_MODE_LABELS,
  NATIONAL_PERFORMANCE_LABELS,
  NATIONAL_PERFORMANCE_LEVELS,
  TEMPLATE_EDUCATION_LEVEL_LABELS,
  type EducationLevelCode,
  type LevelEvaluationModeCode,
  type NationalPerformanceLevelCode,
} from '@cincod/shared-types';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { QualitativeScaleItemDto, SieeLevelConfigItem } from './types';

interface SieeLevelConfigsPanelProps {
  token: string;
  scaleConfigId?: string;
  minScore: number;
  maxScore: number;
  allowQualitativeLevels: boolean;
  levelConfigs: SieeLevelConfigItem[];
  onChanged: () => Promise<void>;
}

interface QualItemDraft {
  nationalLevel: NationalPerformanceLevelCode;
  code: string;
  shortCode: string;
  label: string;
  description: string;
  colorHex: string;
  numericEquivalent: string;
  isPassing: boolean;
  sortOrder: number;
}

function toQualDrafts(items: readonly QualitativeScaleItemDto[]): QualItemDraft[] {
  return items.map((i, idx) => ({
    nationalLevel: i.nationalLevel,
    code: i.code,
    shortCode: i.shortCode,
    label: i.label,
    description: i.description ?? '',
    colorHex: i.colorHex,
    numericEquivalent: String(i.numericEquivalent),
    isPassing: i.isPassing,
    sortOrder: i.sortOrder || idx + 1,
  }));
}

export function SieeLevelConfigsPanel({
  token,
  scaleConfigId,
  minScore,
  maxScore,
  allowQualitativeLevels,
  levelConfigs,
  onChanged,
}: SieeLevelConfigsPanelProps) {
  const toast = useToast();
  const [seeding, setSeeding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingLevel, setEditingLevel] = useState<EducationLevelCode | null>(null);

  const [form, setForm] = useState({
    evaluationMode: 'NUMERIC' as LevelEvaluationModeCode,
    showNumericScoreOnReport: true,
    allowPerformanceWeights: false,
    passingScoreOverride: '',
    narrativeTemplate: '',
    isActive: true,
  });
  const [qualDrafts, setQualDrafts] = useState<QualItemDraft[]>(
    toQualDrafts(DEFAULT_QUALITATIVE_SCALE_PREESCOLAR),
  );

  const configByLevel = new Map(levelConfigs.map((c) => [c.educationLevel, c]));

  function openEditor(level: EducationLevelCode) {
    const existing = configByLevel.get(level);
    setEditingLevel(level);
    if (existing) {
      setForm({
        evaluationMode: existing.evaluationMode,
        showNumericScoreOnReport: existing.showNumericScoreOnReport,
        allowPerformanceWeights: existing.allowPerformanceWeights,
        passingScoreOverride:
          existing.passingScoreOverride !== null ? String(existing.passingScoreOverride) : '',
        narrativeTemplate: existing.narrativeTemplate ?? '',
        isActive: existing.isActive ?? true,
      });
      setQualDrafts(
        existing.qualitativeScale.length > 0
          ? toQualDrafts(existing.qualitativeScale)
          : toQualDrafts(DEFAULT_QUALITATIVE_SCALE_PREESCOLAR),
      );
    } else {
      const isPre = level === 'PREESCOLAR' && allowQualitativeLevels;
      setForm({
        evaluationMode: isPre ? 'QUALITATIVE' : 'NUMERIC',
        showNumericScoreOnReport: !isPre,
        allowPerformanceWeights: false,
        passingScoreOverride: '',
        narrativeTemplate: isPre
          ? 'Valoración cualitativa de dimensiones del desarrollo infantil (Decreto 2247 de 1997).'
          : '',
        isActive: true,
      });
      setQualDrafts(toQualDrafts(DEFAULT_QUALITATIVE_SCALE_PREESCOLAR));
    }
  }

  async function handleSeedDefaults() {
    setSeeding(true);
    try {
      const res = await apiFetch<{ created: number }>('/api/admin/siee/level-configs/seed-defaults', {
        method: 'POST',
        token,
        body: { scaleConfigId },
      });
      toast.success(
        'Niveles educativos inicializados',
        res.created > 0
          ? `Se precargaron ${res.created} nivel(es) (Preescolar cualitativo + Primaria/Bachillerato numéricos).`
          : 'Todos los niveles base ya se encontraban configurados.',
      );
      await onChanged();
    } catch (err) {
      toast.error('No se pudieron precargar los niveles', err instanceof Error ? err.message : '');
    } finally {
      setSeeding(false);
    }
  }

  async function handleSaveLevel() {
    if (!editingLevel) return;
    setSaving(true);
    try {
      const needsQual = form.evaluationMode === 'QUALITATIVE' || form.evaluationMode === 'MIXED';
      await apiFetch('/api/admin/siee/level-configs', {
        method: 'PUT',
        token,
        body: {
          scaleConfigId,
          educationLevel: editingLevel,
          evaluationMode: form.evaluationMode,
          showNumericScoreOnReport: form.showNumericScoreOnReport,
          allowPerformanceWeights: form.allowPerformanceWeights,
          passingScoreOverride: form.passingScoreOverride.trim()
            ? Number(form.passingScoreOverride)
            : null,
          qualitativeScaleJson: needsQual
            ? qualDrafts.map((q, idx) => ({
                nationalLevel: q.nationalLevel,
                code: q.code.trim().toUpperCase() || q.nationalLevel,
                shortCode: q.shortCode.trim().toUpperCase() || q.nationalLevel.slice(0, 2),
                label: q.label.trim(),
                description: q.description.trim() || null,
                colorHex: q.colorHex,
                numericEquivalent: Number(q.numericEquivalent),
                isPassing: q.isPassing,
                sortOrder: idx + 1,
              }))
            : null,
          narrativeTemplate: form.narrativeTemplate.trim() || null,
          isActive: form.isActive,
        },
      });
      toast.success(
        'Configuración de nivel guardada',
        `${TEMPLATE_EDUCATION_LEVEL_LABELS[editingLevel] ?? editingLevel} actualizado en modo ${LEVEL_EVALUATION_MODE_LABELS[form.evaluationMode].shortLabel}.`,
      );
      setEditingLevel(null);
      await onChanged();
    } catch (err) {
      toast.error('Error guardando nivel educativo', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteConfig(cfg: SieeLevelConfigItem) {
    if (!cfg.id) return;
    if (
      !window.confirm(
        `¿Restablecer ${TEMPLATE_EDUCATION_LEVEL_LABELS[cfg.educationLevel as EducationLevelCode] ?? cfg.educationLevel} a la configuración numérica global por defecto?`,
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/api/admin/siee/level-configs/${cfg.id}`, {
        method: 'DELETE',
        token,
      });
      toast.info('Regla de nivel eliminada', 'Este nivel heredará la escala numérica global.');
      await onChanged();
    } catch (err) {
      toast.error('No se pudo eliminar la configuración', err instanceof Error ? err.message : '');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
        <div className="max-w-2xl">
          <h2 className="flex items-center gap-2 text-sm font-bold text-indigo-950">
            <GraduationCap className="h-4 w-4 text-indigo-700" />
            Configuración Diferencial por Nivel Educativo (Cualitativo / Numérico / Mixto)
          </h2>
          <p className="mt-1 text-xs text-indigo-900">
            Define cómo evalúa cada nivel educativo en las planillas por desempeños y boletines PDF
            (por ejemplo, <strong>Preescolar en modo Cualitativo</strong> conforme al Decreto 2247 y{' '}
            <strong>Primaria/Bachillerato en modo Numérico</strong>).
          </p>
        </div>

        <button
          type="button"
          disabled={seeding}
          onClick={() => void handleSeedDefaults()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {seeding ? 'Aplicando...' : 'Preset Preescolar Cualitativo + Primaria/Media'}
        </button>
      </div>

      {!allowQualitativeLevels && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Lock className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            La capacidad <strong>Niveles Cualitativos</strong> está apagada en la consola
            SuperAdmin. Solo podrás guardar reglas en modo <strong>Numérico</strong> hasta que
            SuperAdmin habilite <code>allowQualitativeLevels</code>.
          </span>
        </div>
      )}

      {/* Tarjetas por nivel educativo */}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {EDUCATION_LEVELS.map((level) => {
          const cfg = configByLevel.get(level);
          const effectiveMode = cfg?.effectiveEvaluationMode ?? cfg?.evaluationMode ?? 'NUMERIC';
          const modeMeta = LEVEL_EVALUATION_MODE_LABELS[effectiveMode];
          return (
            <div
              key={level}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {TEMPLATE_EDUCATION_LEVEL_LABELS[level] ?? level}
                    </h3>
                    <p className="font-mono text-[10px] text-slate-400">{level}</p>
                  </div>
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      effectiveMode === 'QUALITATIVE'
                        ? 'bg-purple-100 text-purple-900'
                        : effectiveMode === 'MIXED'
                          ? 'bg-indigo-100 text-indigo-900'
                          : cfg
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {cfg ? modeMeta.shortLabel : 'Hereda Numérico'}
                  </span>
                </div>

                <div className="space-y-1 text-[11px] text-slate-600">
                  <p>
                    Boletín PDF:{' '}
                    <strong>
                      {cfg
                        ? cfg.showNumericScoreOnReport
                          ? 'Muestra nota numérica y desempeño'
                          : 'Solo desempeño cualitativo (sin número)'
                        : 'Numérico estándar'}
                    </strong>
                  </p>
                  <p>
                    Pesos por desempeño:{' '}
                    <strong>{cfg?.allowPerformanceWeights ? 'Ponderado permitido' : 'Promedio simple'}</strong>
                  </p>
                  {cfg?.passingScoreOverride !== null && cfg?.passingScoreOverride !== undefined && (
                    <p>
                      Mínima aprobatoria diferencial:{' '}
                      <strong className="font-mono">{cfg.passingScoreOverride}</strong>
                    </p>
                  )}
                </div>

                {cfg && cfg.qualitativeScale.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {cfg.qualitativeScale.map((q) => (
                      <span
                        key={q.code}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: q.colorHex }}
                      >
                        {q.shortCode} · {q.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => openEditor(level)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {cfg ? 'Configurar nivel' : 'Personalizar'}
                </button>
                {cfg?.id && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteConfig(cfg)}
                    title="Restablecer a escala global"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal de edición de nivel educativo */}
      {editingLevel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Configurar Nivel: {TEMPLATE_EDUCATION_LEVEL_LABELS[editingLevel] ?? editingLevel}
                </h3>
                <p className="text-xs text-slate-500">
                  Define el modo evaluativo, visualización en boletín PDF y escala cualitativa del
                  nivel.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingLevel(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Modo de evaluación del nivel" required>
                  <SearchableSelect
                    value={form.evaluationMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as LevelEvaluationModeCode;
                      setForm({
                        ...form,
                        evaluationMode: nextMode,
                        showNumericScoreOnReport: nextMode !== 'QUALITATIVE',
                      });
                    }}
                    className={fieldInputClass(false)}
                  >
                    <option value="NUMERIC">Numérico + Escala Nacional</option>
                    <option value="QUALITATIVE" disabled={!allowQualitativeLevels}>
                      Cualitativo (Sin nota numérica — Preescolar)
                    </option>
                    <option value="MIXED" disabled={!allowQualitativeLevels}>
                      Mixto (Numérico + Descriptor Cualitativo)
                    </option>
                  </SearchableSelect>
                </FormField>

                <FormField
                  label="Nota mínima aprobatoria diferencial (opcional)"
                  hint={`Vacío = hereda escala global (${minScore}–${maxScore}).`}
                >
                  <input
                    type="number"
                    step="0.01"
                    min={minScore}
                    max={maxScore}
                    value={form.passingScoreOverride}
                    onChange={(e) => setForm({ ...form, passingScoreOverride: e.target.value })}
                    placeholder="Heredar global"
                    className={fieldInputClass(false)}
                  />
                </FormField>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={form.showNumericScoreOnReport}
                    onChange={(e) =>
                      setForm({ ...form, showNumericScoreOnReport: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>
                    <strong className="block text-slate-900">Mostrar nota numérica en boletín PDF</strong>
                    <span className="text-[11px] text-slate-500">
                      Desactívalo en Preescolar para imprimir únicamente valoraciones descriptivas.
                    </span>
                  </span>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={form.allowPerformanceWeights}
                    onChange={(e) =>
                      setForm({ ...form, allowPerformanceWeights: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>
                    <strong className="block text-slate-900">Permitir pesos (%) por desempeño</strong>
                    <span className="text-[11px] text-slate-500">
                      Si todos los desempeños del periodo suman 100%, se pondera automáticamente.
                    </span>
                  </span>
                </label>
              </div>

              <FormField label="Nota pedagógica / encabezado descriptivo (opcional)">
                <textarea
                  rows={2}
                  value={form.narrativeTemplate}
                  onChange={(e) => setForm({ ...form, narrativeTemplate: e.target.value })}
                  placeholder="Ej. Valoración cualitativa de dimensiones del desarrollo infantil (Decreto 2247)."
                  className={fieldInputClass(false)}
                />
              </FormField>

              {(form.evaluationMode === 'QUALITATIVE' || form.evaluationMode === 'MIXED') && (
                <div className="space-y-3 rounded-xl border border-purple-200 bg-purple-50/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-purple-950">
                        Escala Cualitativa del Nivel ({qualDrafts.length} niveles)
                      </h4>
                      <p className="text-[11px] text-purple-800">
                        El equivalente numérico interno se usa únicamente para consolidar varios
                        desempeños del periodo; nunca obliga a mostrar números en el boletín.
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setQualDrafts(toQualDrafts(DEFAULT_QUALITATIVE_SCALE_PREESCOLAR))
                        }
                        className="rounded-lg border border-purple-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-purple-800 hover:bg-purple-100"
                      >
                        Preset Preescolar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setQualDrafts((prev) => [
                            ...prev,
                            {
                              nationalLevel: 'BASICO',
                              code: `NIV_${prev.length + 1}`,
                              shortCode: `N${prev.length + 1}`,
                              label: 'Nuevo nivel cualitativo',
                              description: '',
                              colorHex: '#2563EB',
                              numericEquivalent: String(minScore),
                              isPassing: true,
                              sortOrder: prev.length + 1,
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-purple-800 hover:bg-purple-100"
                      >
                        <Plus className="h-3 w-3" />
                        Nivel
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-purple-200 text-[10px] font-bold uppercase text-purple-900">
                          <th className="px-2 py-1.5">Escala Nacional</th>
                          <th className="px-2 py-1.5">Sigla</th>
                          <th className="px-2 py-1.5">Etiqueta Cualitativa</th>
                          <th className="px-2 py-1.5">Equiv. Num.</th>
                          <th className="px-2 py-1.5">Color</th>
                          <th className="px-2 py-1.5">Aprueba</th>
                          <th className="px-2 py-1.5"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-purple-100">
                        {qualDrafts.map((q, idx) => (
                          <tr key={`${q.code}-${idx}`}>
                            <td className="px-1.5 py-1.5">
                              <SearchableSelect
                                value={q.nationalLevel}
                                onChange={(e) => {
                                  const next = [...qualDrafts];
                                  next[idx] = {
                                    ...next[idx],
                                    nationalLevel: e.target.value as NationalPerformanceLevelCode,
                                  };
                                  setQualDrafts(next);
                                }}
                                className={fieldInputClass(false)}
                              >
                                {NATIONAL_PERFORMANCE_LEVELS.map((nl) => (
                                  <option key={nl} value={nl}>
                                    {NATIONAL_PERFORMANCE_LABELS[nl]}
                                  </option>
                                ))}
                              </SearchableSelect>
                            </td>
                            <td className="w-20 px-1.5 py-1.5">
                              <input
                                value={q.shortCode}
                                onChange={(e) => {
                                  const next = [...qualDrafts];
                                  next[idx] = { ...next[idx], shortCode: e.target.value.toUpperCase() };
                                  setQualDrafts(next);
                                }}
                                className={fieldInputClass(false)}
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                value={q.label}
                                onChange={(e) => {
                                  const next = [...qualDrafts];
                                  next[idx] = { ...next[idx], label: e.target.value };
                                  setQualDrafts(next);
                                }}
                                className={fieldInputClass(false)}
                              />
                            </td>
                            <td className="w-24 px-1.5 py-1.5">
                              <input
                                type="number"
                                step="0.05"
                                min={minScore}
                                max={maxScore}
                                value={q.numericEquivalent}
                                onChange={(e) => {
                                  const next = [...qualDrafts];
                                  next[idx] = { ...next[idx], numericEquivalent: e.target.value };
                                  setQualDrafts(next);
                                }}
                                className={fieldInputClass(false)}
                              />
                            </td>
                            <td className="w-14 px-1.5 py-1.5">
                              <input
                                type="color"
                                value={q.colorHex}
                                onChange={(e) => {
                                  const next = [...qualDrafts];
                                  next[idx] = { ...next[idx], colorHex: e.target.value };
                                  setQualDrafts(next);
                                }}
                                className="h-8 w-10 cursor-pointer rounded border border-slate-300"
                              />
                            </td>
                            <td className="px-1.5 py-1.5 text-center">
                              <input
                                type="checkbox"
                                checked={q.isPassing}
                                onChange={(e) => {
                                  const next = [...qualDrafts];
                                  next[idx] = { ...next[idx], isPassing: e.target.checked };
                                  setQualDrafts(next);
                                }}
                                className="h-4 w-4"
                              />
                            </td>
                            <td className="px-1.5 py-1.5 text-right">
                              {qualDrafts.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQualDrafts((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setEditingLevel(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveLevel()}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                {saving ? (
                  <CheckCircle2 className="h-3.5 w-3.5 animate-pulse" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {saving ? 'Guardando...' : 'Guardar Nivel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
