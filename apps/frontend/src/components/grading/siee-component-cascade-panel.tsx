'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ANNUAL_EXAM_MODE_LABELS,
  COMPONENT_SCOPE_LABELS,
  COMPONENT_SCOPE_TYPES,
  EDUCATION_LEVELS,
  type ComponentScopeTypeCode,
} from '@cincod/shared-types';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { ComponentSchemeSummary } from './types';

interface SchemesWorkspaceResponse {
  scaleConfigId: string;
  allowTeacherComponentOverride: boolean;
  annualExamMode: 'DISABLED' | 'WEIGHTED_ANNUAL' | 'RECOVERY_ONLY';
  annualExamWeightPct: number;
  schemes: ComponentSchemeSummary[];
  catalogs: {
    areas: Array<{ id: string; code: string; name: string }>;
    subjects: Array<{
      id: string;
      code: string;
      name: string;
      areaId: string;
      area: { id: string; name: string };
    }>;
    teachingLoads: Array<{
      id: string;
      label: string;
      subjectId: string;
      educationLevel: string;
    }>;
  };
}

interface ComponentRowDraft {
  id?: string;
  code: string;
  name: string;
  weightPct: string;
  isPeriodExam: boolean;
  colorHex: string;
}

const DEFAULT_ROWS: ComponentRowDraft[] = [
  { code: 'COGNITIVO', name: 'Saber (Cognitivo)', weightPct: '35', isPeriodExam: false, colorHex: '#1D4ED8' },
  { code: 'PROCEDIMENTAL', name: 'Hacer (Procedimental)', weightPct: '35', isPeriodExam: false, colorHex: '#0F766E' },
  { code: 'ACTITUDINAL', name: 'Ser (Actitudinal)', weightPct: '10', isPeriodExam: false, colorHex: '#D97706' },
  { code: 'EVALUACION_PERIODO', name: 'Evaluación de Periodo', weightPct: '20', isPeriodExam: true, colorHex: '#7C3AED' },
];

const LEVEL_LABELS: Record<string, string> = {
  PREESCOLAR: 'Preescolar',
  BASICA_PRIMARIA: 'Básica Primaria',
  BASICA_SECUNDARIA: 'Básica Secundaria',
  MEDIA: 'Educación Media',
  CLEI: 'CLEI (Adultos)',
  OTRO: 'Otro',
};

interface SieeComponentCascadePanelProps {
  token: string;
  scaleConfigId?: string;
  onChanged?: () => Promise<void> | void;
  onOpenGlobalSettings?: (
    tab: 'ADMISSIONS' | 'PROMOTION' | 'ATTENDANCE_SIMPADE' | 'EVALUATION_5D' | 'REPORTS_CODES',
  ) => void;
}

export function SieeComponentCascadePanel({
  token,
  scaleConfigId,
  onChanged,
  onOpenGlobalSettings,
}: SieeComponentCascadePanelProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<SchemesWorkspaceResponse | null>(null);

  const [scopeType, setScopeType] = useState<ComponentScopeTypeCode>('GLOBAL');
  const [educationLevel, setEducationLevel] = useState('BASICA_PRIMARIA');
  const [areaId, setAreaId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [teacherAssignmentId, setTeacherAssignmentId] = useState('');
  const [schemeName, setSchemeName] = useState('Esquema Institucional Global 5D');
  const [rows, setRows] = useState<ComponentRowDraft[]>(DEFAULT_ROWS);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = scaleConfigId ? `?scaleConfigId=${encodeURIComponent(scaleConfigId)}` : '';
      const res = await apiFetch<SchemesWorkspaceResponse>(
        `/api/admin/siee/component-schemes${qs}`,
        { token },
      );
      setData(res);
      if (!areaId && res.catalogs.areas.length > 0) setAreaId(res.catalogs.areas[0].id);
      if (!subjectId && res.catalogs.subjects.length > 0) setSubjectId(res.catalogs.subjects[0].id);
      if (!teacherAssignmentId && res.catalogs.teachingLoads.length > 0) {
        setTeacherAssignmentId(res.catalogs.teachingLoads[0].id);
      }
    } catch (err) {
      toast.error(
        'No se pudieron cargar los esquemas de componentes',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, scaleConfigId, toast, areaId, subjectId, teacherAssignmentId]);

  useEffect(() => {
    void loadData();
  }, [token, scaleConfigId]);

  const currentScopeKey = useMemo(() => {
    if (scopeType === 'GLOBAL') return 'GLOBAL';
    if (scopeType === 'LEVEL') return `LEVEL:${educationLevel}`;
    if (scopeType === 'AREA') return `AREA:${areaId}`;
    if (scopeType === 'SUBJECT') return `SUBJECT:${subjectId}`;
    return `TEACHING_LOAD:${teacherAssignmentId}`;
  }, [scopeType, educationLevel, areaId, subjectId, teacherAssignmentId]);

  const existingScheme = useMemo(
    () => data?.schemes.find((s) => s.scopeKey === currentScopeKey) ?? null,
    [data, currentScopeKey],
  );

  const globalScheme = useMemo(
    () => data?.schemes.find((s) => s.scopeKey === 'GLOBAL') ?? null,
    [data],
  );

  useEffect(() => {
    if (!data) return;
    if (existingScheme) {
      setSchemeName(existingScheme.name);
      setRows(
        existingScheme.components.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          weightPct: String(c.weightPct),
          isPeriodExam: Boolean(c.isPeriodExam),
          colorHex: c.colorHex || '#1D4ED8',
        })),
      );
    } else if (globalScheme) {
      const targetLabel =
        scopeType === 'LEVEL'
          ? LEVEL_LABELS[educationLevel] || educationLevel
          : scopeType === 'AREA'
            ? data.catalogs.areas.find((a) => a.id === areaId)?.name || 'Área'
            : scopeType === 'SUBJECT'
              ? data.catalogs.subjects.find((s) => s.id === subjectId)?.name || 'Asignatura'
              : 'Carga Docente';
      setSchemeName(`Componentes · ${targetLabel}`);
      setRows(
        globalScheme.components.map((c) => ({
          code: c.code,
          name: c.name,
          weightPct: String(c.weightPct),
          isPeriodExam: Boolean(c.isPeriodExam),
          colorHex: c.colorHex || '#1D4ED8',
        })),
      );
    }
  }, [data, existingScheme, globalScheme, scopeType, educationLevel, areaId, subjectId]);

  const totalPct = useMemo(
    () => Number(rows.reduce((acc, r) => acc + (Number(r.weightPct) || 0), 0).toFixed(2)),
    [rows],
  );
  const isSumValid = Math.abs(totalPct - 100) <= 0.01;
  const periodExamCount = rows.filter((r) => r.isPeriodExam).length;

  function addRow() {
    const remaining = Math.max(5, Number((100 - totalPct).toFixed(2)));
    setRows((prev) => [
      ...prev,
      {
        code: `COMP_${prev.length + 1}`,
        name: `Componente ${prev.length + 1}`,
        weightPct: String(remaining > 0 ? remaining : 10),
        isPeriodExam: false,
        colorHex: '#0284C7',
      },
    ]);
  }

  function removeRow(idx: number) {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  }

  function applyMenPreset() {
    setRows(DEFAULT_ROWS.map((r) => ({ ...r })));
  }

  async function handleSaveScheme() {
    if (!isSumValid) {
      toast.warning(
        'La suma debe ser exactamente 100%',
        `Actualmente suma ${totalPct.toFixed(2)}%. Ajusta los porcentajes.`,
      );
      return;
    }
    if (periodExamCount > 1) {
      toast.warning('Solo un componente puede marcarse como Evaluación de Periodo');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/api/admin/siee/component-schemes', {
        method: 'PUT',
        token,
        body: {
          scaleConfigId: data?.scaleConfigId,
          scopeType,
          educationLevel: scopeType === 'LEVEL' ? educationLevel : null,
          areaId: scopeType === 'AREA' ? areaId : null,
          subjectId: scopeType === 'SUBJECT' ? subjectId : null,
          teacherAssignmentId: scopeType === 'TEACHING_LOAD' ? teacherAssignmentId : null,
          name: schemeName.trim() || `Esquema ${scopeType}`,
          isActive: true,
          components: rows.map((r, idx) => ({
            id: existingScheme ? r.id : undefined,
            code: r.code.trim().toUpperCase(),
            name: r.name.trim(),
            weightPct: Number(r.weightPct),
            isPeriodExam: r.isPeriodExam,
            colorHex: r.colorHex,
            sortOrder: idx + 1,
          })),
        },
      });
      toast.success(
        'Esquema de componentes guardado',
        `Regla ${COMPONENT_SCOPE_LABELS[scopeType].shortLabel} activa al 100%.`,
      );
      await loadData();
      if (onChanged) await onChanged();
    } catch (err) {
      toast.error('Error guardando esquema', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteScheme(id: string) {
    try {
      await apiFetch(`/api/admin/siee/component-schemes/${id}`, { method: 'DELETE', token });
      toast.info('Excepción eliminada', 'Ahora hereda automáticamente del nivel superior.');
      await loadData();
      if (onChanged) await onChanged();
    } catch (err) {
      toast.error('No se pudo eliminar el esquema', err instanceof Error ? err.message : '');
    }
  }

  if (loading || !data) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Banner explicativo de jerarquía de cascada */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Layers className="h-4 w-4 text-blue-700" />
              Herencia en Cascada de Componentes 5D
            </h2>
            <p className="mt-1 text-slate-600">
              Orden de prioridad: <strong>Global Institucional</strong> →{' '}
              <strong>Nivel Educativo</strong> → <strong>Área</strong> →{' '}
              <strong>Asignatura</strong> →{' '}
              <strong>
                Carga Docente ({data.allowTeacherComponentOverride ? 'Habilitado' : 'Bloqueado'})
              </strong>
              . Si un nivel no define excepción, hereda automáticamente de su padre.
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Evaluación Final de Año:{' '}
              <strong className="text-slate-800">
                {ANNUAL_EXAM_MODE_LABELS[data.annualExamMode].label}
                {data.annualExamMode === 'WEIGHTED_ANNUAL' ? ` (${data.annualExamWeightPct}%)` : ''}
              </strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onOpenGlobalSettings && (
              <button
                type="button"
                onClick={() => onOpenGlobalSettings('EVALUATION_5D')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-white px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-50"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Eval. Final y Permiso Docente
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar
            </button>
          </div>
        </div>
      </div>

      {/* Selector de alcance de la cascada */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <FormField label="Nivel de la cascada a configurar">
            <SearchableSelect
              value={scopeType}
              onChange={(e) => setScopeType(e.target.value as ComponentScopeTypeCode)}
              className={fieldInputClass(false)}
            >
              {COMPONENT_SCOPE_TYPES.map((st) => (
                <option key={st} value={st}>
                  {COMPONENT_SCOPE_LABELS[st].priority}. {COMPONENT_SCOPE_LABELS[st].label}
                </option>
              ))}
            </SearchableSelect>
          </FormField>

          {scopeType === 'LEVEL' && (
            <FormField label="Nivel Educativo">
              <SearchableSelect
                value={educationLevel}
                onChange={(e) => setEducationLevel(e.target.value)}
                className={fieldInputClass(false)}
              >
                {EDUCATION_LEVELS.map((lv) => (
                  <option key={lv} value={lv}>
                    {LEVEL_LABELS[lv] ?? lv}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>
          )}

          {scopeType === 'AREA' && (
            <FormField label="Área Académica">
              <SearchableSelect
                value={areaId}
                onChange={(e) => setAreaId(e.target.value)}
                className={fieldInputClass(false)}
              >
                {data.catalogs.areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.code})
                  </option>
                ))}
              </SearchableSelect>
            </FormField>
          )}

          {scopeType === 'SUBJECT' && (
            <FormField label="Asignatura">
              <SearchableSelect
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className={fieldInputClass(false)}
              >
                {data.catalogs.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.area.name}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>
          )}

          {scopeType === 'TEACHING_LOAD' && (
            <FormField label="Carga Docente (Grupo + Asignatura)">
              <SearchableSelect
                value={teacherAssignmentId}
                onChange={(e) => setTeacherAssignmentId(e.target.value)}
                className={fieldInputClass(false)}
              >
                {data.catalogs.teachingLoads.map((tl) => (
                  <option key={tl.id} value={tl.id}>
                    {tl.label}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>
          )}

          <FormField label="Nombre descriptivo del esquema">
            <input
              value={schemeName}
              onChange={(e) => setSchemeName(e.target.value)}
              className={fieldInputClass(false)}
              placeholder="Ej. Componentes Educación Física"
            />
          </FormField>
        </div>

        {/* Estado actual de herencia y barra 100% */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {existingScheme ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 font-bold text-blue-900">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Esquema propio configurado
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-900">
                <Copy className="h-3.5 w-3.5" />
                Sin excepción (precargado desde Global para editar)
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold ${
                isSumValid
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-red-100 text-red-800'
              }`}
            >
              {isSumValid ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              Total: {totalPct.toFixed(2)}% / 100.00%
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={applyMenPreset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Base MEN (35/35/10/20)
            </button>
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Agregar componente
            </button>
          </div>
        </div>

        {/* Editor de filas de componentes */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <th className="px-3 py-2">Código</th>
                <th className="px-3 py-2">Nombre del Componente (Norma MEN)</th>
                <th className="w-28 px-3 py-2">Peso (%)</th>
                <th className="px-3 py-2">Eval. de Periodo</th>
                <th className="w-24 px-3 py-2">Color</th>
                <th className="w-14 px-3 py-2 text-right">Quitar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2">
                    <input
                      value={row.code}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = { ...next[idx], code: e.target.value.toUpperCase() };
                        setRows(next);
                      }}
                      className={fieldInputClass(false)}
                      placeholder="COGNITIVO"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      value={row.name}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setRows(next);
                      }}
                      className={fieldInputClass(false)}
                      placeholder="Saber (Cognitivo)"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      step="0.5"
                      min="0.01"
                      max="100"
                      value={row.weightPct}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = { ...next[idx], weightPct: e.target.value };
                        setRows(next);
                      }}
                      className={fieldInputClass(!isSumValid)}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={row.isPeriodExam}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setRows((prev) =>
                            prev.map((item, i) => ({
                              ...item,
                              isPeriodExam: i === idx ? checked : checked ? false : item.isPeriodExam,
                            })),
                          );
                        }}
                        className="h-4 w-4 rounded"
                      />
                      {row.isPeriodExam ? (
                        <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-800">
                          Acumulativa / Bimestral
                        </span>
                      ) : (
                        <span className="text-slate-400">Regular</span>
                      )}
                    </label>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="color"
                      value={row.colorHex}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = { ...next[idx], colorHex: e.target.value };
                        setRows(next);
                      }}
                      className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white"
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      disabled={rows.length <= 1}
                      onClick={() => removeRow(idx)}
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-30"
                      title="Quitar componente"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          {existingScheme && existingScheme.scopeType !== 'GLOBAL' ? (
            <button
              type="button"
              onClick={() => void handleDeleteScheme(existingScheme.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Eliminar excepción y restaurar herencia
            </button>
          ) : (
            <span className="text-[11px] text-slate-500">
              El esquema GLOBAL aplica como respaldo en toda la institución.
            </span>
          )}

          <button
            type="button"
            disabled={saving || !isSumValid || rows.length === 0}
            onClick={() => void handleSaveScheme()}
            className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            <Save className="h-4 w-4" />
            {saving ? 'Guardando...' : 'Guardar Esquema al 100%'}
          </button>
        </div>
      </div>

      {/* Tabla consolidada de todos los esquemas configurados */}
      <DataTable<ComponentSchemeSummary>
        title="Esquemas de Componentes Activos en la Cascada"
        exportFilename="esquemas-componentes-5d"
        data={data.schemes}
        getRowKey={(row) => row.id}
        columns={[
          {
            key: 'scopeType',
            header: 'Alcance',
            render: (row) => (
              <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[10px] font-bold text-slate-800">
                {COMPONENT_SCOPE_LABELS[row.scopeType].shortLabel}
              </span>
            ),
          },
          {
            key: 'scopeLabel',
            header: 'Aplica a',
            searchValue: (row) => `${row.scopeLabel} ${row.name}`,
            render: (row) => <span className="font-semibold text-slate-900">{row.scopeLabel}</span>,
          },
          {
            key: 'components',
            header: 'Distribución 100%',
            render: (row) => (
              <div className="flex flex-wrap gap-1.5">
                {row.components.map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                    style={{ backgroundColor: c.colorHex || '#1E3A8A' }}
                  >
                    {c.name}: {c.weightPct}%{c.isPeriodExam ? ' ★' : ''}
                  </span>
                ))}
              </div>
            ),
          },
          {
            key: 'actions',
            header: 'Acciones',
            excludeFromExport: true,
            className: 'text-right',
            render: (row) => (
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setScopeType(row.scopeType);
                    if (row.educationLevel) setEducationLevel(row.educationLevel);
                    if (row.areaId) setAreaId(row.areaId);
                    if (row.subjectId) setSubjectId(row.subjectId);
                    if (row.teacherAssignmentId) setTeacherAssignmentId(row.teacherAssignmentId);
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Editar
                </button>
                {row.scopeType !== 'GLOBAL' && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteScheme(row.id)}
                    className="rounded-lg border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                  >
                    Quitar
                  </button>
                )}
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
