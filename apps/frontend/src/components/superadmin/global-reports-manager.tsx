'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  Blocks,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Pencil,
  Plus,
  Power,
  Save,
  X,
} from 'lucide-react';
import { REPORT_CATEGORIES, type ReportCategoryCode } from '@cincod/shared-types';
import { DataTable } from '@/components/ui/data-table';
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
import type { GlobalModuleItem, GlobalReportItem } from './types';

interface GlobalReportsManagerProps {
  token: string;
  canOperate: boolean;
  reports: GlobalReportItem[];
  modules: GlobalModuleItem[];
  onReload: () => Promise<void>;
}

const EMPTY_FORM = {
  code: '',
  name: '',
  category: 'ACADEMICO' as ReportCategoryCode,
  moduleCode: '',
  systemDescription: '',
  isActive: true,
  defaultVisible: true,
  sortOrder: 0,
};

export function GlobalReportsManager({
  token,
  canOperate,
  reports,
  modules,
  onReload,
}: GlobalReportsManagerProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'CATALOG' | 'FORM'>('CATALOG');
  const [moduleFilter, setModuleFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);

  const filteredReports = useMemo(
    () =>
      reports.filter((r) => {
        if (categoryFilter && r.category !== categoryFilter) return false;
        if (moduleFilter === '__CORE__' && r.moduleCode !== null) return false;
        if (moduleFilter && moduleFilter !== '__CORE__' && r.moduleCode !== moduleFilter) return false;
        return true;
      }),
    [reports, categoryFilter, moduleFilter],
  );

  function openCreate() {
    setEditingCode(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setTab('FORM');
  }

  function openEdit(item: GlobalReportItem) {
    setEditingCode(item.code);
    setForm({
      code: item.code,
      name: item.name,
      category: item.category as ReportCategoryCode,
      moduleCode: item.moduleCode ?? '',
      systemDescription: item.systemDescription,
      isActive: item.isActive,
      defaultVisible: item.defaultVisible,
      sortOrder: item.sortOrder,
    });
    setErrors({});
    setTab('FORM');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canOperate) return;

    const errs: FieldErrors = {};
    if (!editingCode && !/^[A-Z0-9_]{3,64}$/.test(form.code.trim().toUpperCase())) {
      errs.code = 'Usa 3–64 caracteres en MAYÚSCULAS, números o guion bajo.';
    }
    if (form.name.trim().length < 3) errs.name = 'Mínimo 3 caracteres.';
    if (form.systemDescription.trim().length < 5) {
      errs.systemDescription = 'Describe el funcionamiento del informe (mínimo 5 caracteres).';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los campos marcados');
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      if (editingCode) {
        await apiFetch(`/api/superadmin/reports/${editingCode}`, {
          method: 'PATCH',
          token,
          body: {
            name: form.name.trim(),
            category: form.category,
            moduleCode: form.moduleCode || null,
            systemDescription: form.systemDescription.trim(),
            isActive: form.isActive,
            defaultVisible: form.defaultVisible,
            sortOrder: Number(form.sortOrder) || 0,
          },
        });
        toast.success('Informe global actualizado', `${form.name.trim()} (${editingCode})`);
      } else {
        await apiFetch('/api/superadmin/reports', {
          method: 'POST',
          token,
          body: {
            code: form.code.trim().toUpperCase(),
            name: form.name.trim(),
            category: form.category,
            moduleCode: form.moduleCode || null,
            systemDescription: form.systemDescription.trim(),
            isActive: form.isActive,
            defaultVisible: form.defaultVisible,
            sortOrder: Number(form.sortOrder) || 0,
          },
        });
        toast.success('Informe registrado en catálogo global', form.name.trim());
      }
      setEditingCode(null);
      setForm(EMPTY_FORM);
      await onReload();
      setTab('CATALOG');
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('No se pudo guardar el informe', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: GlobalReportItem) {
    if (!canOperate) return;
    try {
      await apiFetch(`/api/superadmin/reports/${item.code}`, {
        method: 'PATCH',
        token,
        body: { isActive: !item.isActive },
      });
      toast.success(
        !item.isActive ? 'Informe activado globalmente' : 'Informe desactivado globalmente',
        item.name,
      );
      await onReload();
    } catch (err) {
      toast.error('No se pudo cambiar el estado', err instanceof Error ? err.message : '');
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-bold text-white">
          <FileSpreadsheet className="h-5 w-5 text-blue-400" />
          Catálogo Global de Informes (db_cincod.mod_catalogo_informes)
        </h1>
        <p className="mt-0.5 text-xs text-slate-400">
          Cada informe está condicionado por un módulo de plataforma. Cuando apruebas un módulo para
          una institución, todos sus informes activos quedan disponibles automáticamente para que el
          administrador del colegio decida mostrarlos y personalizar su descripción.
        </p>
      </div>

      <FormTabs
        dark
        activeTab={tab}
        onChange={(id) => {
          const next = id as 'CATALOG' | 'FORM';
          if (next === 'FORM' && !editingCode) openCreate();
          else {
            if (next === 'CATALOG') setEditingCode(null);
            setTab(next);
          }
        }}
        tabs={[
          {
            id: 'CATALOG',
            label: 'Catálogo de Informes',
            icon: FileSpreadsheet,
            badgeCount: reports.length,
          },
          ...(canOperate
            ? [
                {
                  id: 'FORM',
                  label: editingCode ? `Editando: ${editingCode}` : 'Registrar Informe',
                  icon: editingCode ? Pencil : Plus,
                  hasError: Object.values(errors).some(Boolean),
                },
              ]
            : []),
        ]}
      />

      {tab === 'CATALOG' ? (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-3.5 sm:grid-cols-2">
            <FormField label="Filtrar por Módulo Vinculado" icon={Blocks} dark>
              <SearchableSelect
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value)}
                className={fieldInputClass(false, true)}
              >
                <option value="">Todos los módulos ({reports.length})</option>
                <option value="__CORE__">
                  Núcleo Institucional / Sin restricción de módulo (
                  {reports.filter((r) => !r.moduleCode).length})
                </option>
                {modules.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.name} ({reports.filter((r) => r.moduleCode === m.code).length})
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Filtrar por Categoría" dark>
              <SearchableSelect
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className={fieldInputClass(false, true)}
              >
                <option value="">Todas las categorías</option>
                {REPORT_CATEGORIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label} ({reports.filter((r) => r.category === c.code).length})
                  </option>
                ))}
              </SearchableSelect>
            </FormField>
          </div>

          <DataTable
            dark
            title="Informes de Plataforma Vinculados a Módulos"
            exportFilename="superadmin_catalogo_informes"
            schoolName="CINCO D (5D) — Plataforma SaaS"
            data={filteredReports}
            getRowKey={(r) => r.code}
            defaultPageSize={10}
            searchPlaceholder="Buscar por código, nombre, módulo o descripción..."
            emptyMessage="No hay informes registrados para los filtros seleccionados."
            columns={[
              {
                key: 'name',
                header: 'Informe / Código',
                render: (r) => (
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-white">{r.name}</span>
                      {r.isImplemented ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-900/70 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                          <CheckCircle2 className="h-3 w-3" />
                          Disponible PDF
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-900/60 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                          <Clock className="h-3 w-3" />
                          Ejemplo / Hoja de ruta
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {r.code} · {r.categoryLabel} · Orden {r.sortOrder}
                    </p>
                  </div>
                ),
                exportValue: (r) => `${r.name} (${r.code})`,
              },
              {
                key: 'module',
                header: 'Módulo Condicionante',
                render: (r) =>
                  r.module ? (
                    <div>
                      <span className="rounded-md bg-blue-950 px-2 py-0.5 text-[11px] font-semibold text-blue-200 ring-1 ring-blue-800/70">
                        {r.module.name}
                      </span>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                        {r.module.code} · Plan {r.module.minPlan}
                      </p>
                    </div>
                  ) : (
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                      Núcleo Institucional (Core)
                    </span>
                  ),
                exportValue: (r) => r.module?.name ?? 'Núcleo Institucional',
              },
              {
                key: 'description',
                header: 'Descripción del Sistema',
                render: (r) => (
                  <p className="max-w-md text-xs leading-relaxed text-slate-300">
                    {r.systemDescription}
                  </p>
                ),
                exportValue: (r) => r.systemDescription,
              },
              {
                key: 'status',
                header: 'Estado Global',
                render: (r) => (
                  <div className="space-y-1">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        r.isActive
                          ? 'bg-emerald-900/70 text-emerald-200'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {r.isActive ? 'Activo global' : 'Inactivo global'}
                    </span>
                    <p className="text-[10px] text-slate-400">
                      Por defecto: {r.defaultVisible ? 'Visible' : 'Oculto'}
                    </p>
                  </div>
                ),
                exportValue: (r) => (r.isActive ? 'Activo' : 'Inactivo'),
              },
              ...(canOperate
                ? [
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (r: GlobalReportItem) => (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(r)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(r)}
                            title={r.isActive ? 'Desactivar globalmente' : 'Activar globalmente'}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                              r.isActive
                                ? 'border-amber-800 bg-amber-950/60 text-amber-200 hover:bg-amber-900/60'
                                : 'border-emerald-800 bg-emerald-950/60 text-emerald-200 hover:bg-emerald-900/60'
                            }`}
                          >
                            <Power className="h-3 w-3" />
                            {r.isActive ? 'Desactivar' : 'Activar'}
                          </button>
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Código Único del Informe"
              required
              dark
              error={errors.code}
              hint="En MAYÚSCULAS con guion bajo. Ej.: CONSOLIDADO_NOTAS"
            >
              <input
                disabled={Boolean(editingCode)}
                value={form.code}
                onChange={(e) => {
                  setForm({
                    ...form,
                    code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''),
                  });
                  setErrors((p) => ({ ...p, code: '' }));
                }}
                placeholder="EJEMPLO_INFORME"
                className={fieldInputClass(Boolean(errors.code), true)}
              />
            </FormField>

            <FormField label="Nombre Visible del Informe" required dark error={errors.name}>
              <input
                value={form.name}
                onChange={(e) => {
                  setForm({ ...form, name: e.target.value });
                  setErrors((p) => ({ ...p, name: '' }));
                }}
                placeholder="Ej. Consolidado de Promedios por Grupo"
                className={fieldInputClass(Boolean(errors.name), true)}
              />
            </FormField>

            <FormField label="Categoría" required dark error={errors.category}>
              <SearchableSelect
                value={form.category}
                onChange={(e) =>
                  setForm({ ...form, category: e.target.value as ReportCategoryCode })
                }
                className={fieldInputClass(Boolean(errors.category), true)}
              >
                {REPORT_CATEGORIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField
              label="Módulo que Condiciona este Informe"
              dark
              error={errors.moduleCode}
              hint="Si se vincula a un módulo, solo aparecerá en los colegios que tengan ese módulo aprobado."
            >
              <SearchableSelect
                value={form.moduleCode}
                onChange={(e) => setForm({ ...form, moduleCode: e.target.value })}
                className={fieldInputClass(Boolean(errors.moduleCode), true)}
              >
                <option value="">Núcleo Institucional (disponible para todos los colegios)</option>
                {modules.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.name} ({m.code}) — Plan {m.minPlan}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField
              label="Orden de visualización"
              dark
              hint="0 asigna automáticamente al final del catálogo."
            >
              <input
                type="number"
                min={0}
                max={999}
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })}
                className={fieldInputClass(false, true)}
              />
            </FormField>

            <div className="flex flex-col justify-end gap-2">
              <label className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="h-4 w-4"
                />
                <span>Informe activo en el catálogo global de plataforma</span>
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={form.defaultVisible}
                  onChange={(e) => setForm({ ...form, defaultVisible: e.target.checked })}
                  className="h-4 w-4"
                />
                <span>Visible por defecto al aprobar el módulo al colegio</span>
              </label>
            </div>

            <FormField
              label="Descripción del Sistema (funcionamiento técnico/funcional)"
              required
              dark
              error={errors.systemDescription}
              className="sm:col-span-2"
              hint="Esta descripción base siempre se mostrará al colegio junto con la descripción propia que el admin institucional agregue."
            >
              <textarea
                rows={3}
                maxLength={2000}
                value={form.systemDescription}
                onChange={(e) => {
                  setForm({ ...form, systemDescription: e.target.value });
                  setErrors((p) => ({ ...p, systemDescription: '' }));
                }}
                placeholder="Explica qué información consolida este informe y cómo se genera..."
                className={fieldInputClass(Boolean(errors.systemDescription), true)}
              />
            </FormField>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => {
                setEditingCode(null);
                setTab('CATALOG');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Guardando...' : editingCode ? 'Guardar Cambios' : 'Registrar Informe'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
