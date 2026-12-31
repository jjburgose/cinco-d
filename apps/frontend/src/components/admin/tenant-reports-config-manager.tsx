'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Blocks,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Info,
  Pencil,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import { REPORT_CATEGORIES } from '@cincod/shared-types';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

export interface TenantReportItem {
  code: string;
  name: string;
  category: string;
  categoryLabel: string;
  moduleCode: string | null;
  moduleName: string;
  moduleEnabledInTenant: boolean;
  systemDescription: string;
  customDescription: string | null;
  documentKind: string | null;
  targetTab: 'REPORT_CARDS' | 'CERTIFICATES' | 'ROSTERS' | null;
  certificateTemplateCode?: string | null;
  isCustomCertificate?: boolean;
  isImplemented: boolean;
  isEnabled: boolean;
  effectivelyVisible: boolean;
  sortOrder: number;
}

interface TenantReportsConfigManagerProps {
  token: string;
  schoolName?: string;
  reports: TenantReportItem[];
  onUpdated: () => Promise<void>;
}

export function TenantReportsConfigManager({
  token,
  schoolName,
  reports,
  onUpdated,
}: TenantReportsConfigManagerProps) {
  const toast = useToast();
  const [view, setView] = useState<'LIST' | 'EDIT'>('LIST');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [editing, setEditing] = useState<TenantReportItem | null>(null);
  const [editEnabled, setEditEnabled] = useState(true);
  const [editCustomDesc, setEditCustomDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [togglingCode, setTogglingCode] = useState<string | null>(null);

  const distinctModules = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of reports) {
      const key = r.moduleCode ?? '__CORE__';
      if (!map.has(key)) map.set(key, r.moduleName);
    }
    return Array.from(map.entries()).map(([code, name]) => ({ code, name }));
  }, [reports]);

  const filteredReports = useMemo(
    () =>
      reports.filter((r) => {
        if (categoryFilter && r.category !== categoryFilter) return false;
        const modKey = r.moduleCode ?? '__CORE__';
        if (moduleFilter && modKey !== moduleFilter) return false;
        if (statusFilter === 'ACTIVE' && !r.effectivelyVisible) return false;
        if (statusFilter === 'INACTIVE' && r.effectivelyVisible) return false;
        return true;
      }),
    [reports, categoryFilter, moduleFilter, statusFilter],
  );

  const visibleCount = reports.filter((r) => r.effectivelyVisible).length;
  const hiddenBySchoolCount = reports.filter((r) => r.moduleEnabledInTenant && !r.isEnabled).length;
  const blockedByModuleCount = reports.filter((r) => !r.moduleEnabledInTenant).length;

  function openEdit(item: TenantReportItem) {
    setEditing(item);
    setEditEnabled(item.moduleEnabledInTenant ? item.isEnabled : false);
    setEditCustomDesc(item.customDescription ?? '');
    setView('EDIT');
  }

  async function handleQuickToggle(item: TenantReportItem) {
    if (!item.moduleEnabledInTenant) {
      toast.warning(
        'Módulo desactivado',
        `Activa primero el módulo "${item.moduleName}" en Seguridad → Módulos del Sistema.`,
      );
      return;
    }
    setTogglingCode(item.code);
    try {
      await apiFetch(`/api/admin/reports/${item.code}`, {
        method: 'PATCH',
        token,
        body: { isEnabled: !item.isEnabled },
      });
      toast.success(
        !item.isEnabled ? 'Informe activado en menú' : 'Informe ocultado del menú',
        item.name,
      );
      await onUpdated();
    } catch (err) {
      toast.error('No se pudo actualizar el informe', err instanceof Error ? err.message : '');
    } finally {
      setTogglingCode(null);
    }
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/reports/${editing.code}`, {
        method: 'PATCH',
        token,
        body: {
          isEnabled: editing.moduleEnabledInTenant ? editEnabled : false,
          customDescription: editCustomDesc.trim() || null,
        },
      });
      toast.success(
        'Configuración del informe guardada',
        `${editing.name} actualizado correctamente.`,
      );
      setEditing(null);
      setView('LIST');
      await onUpdated();
    } catch (err) {
      toast.error('No se pudo guardar la configuración', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <FileSpreadsheet className="h-5 w-5 text-blue-600" />
            Configuración de Informes
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Administra los informes autorizados para tu institución según los módulos aprobados en
            tu plan. Decide cuáles se muestran en la categoría <strong>Informes</strong> del menú y
            agrega una descripción institucional propia complementaria a la del sistema.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onUpdated()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Recargar catálogo
        </button>
      </div>

      {/* KPIs */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Autorizados por plan
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{reports.length}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
            Visibles en Informes
          </p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-900">{visibleCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Ocultos por el colegio
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-700">{hiddenBySchoolCount}</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
            Módulo apagado
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-900">{blockedByModuleCount}</p>
        </div>
      </div>

      <FormTabs
        activeTab={view}
        onChange={(id) => {
          const next = id as 'LIST' | 'EDIT';
          if (next === 'LIST') {
            setEditing(null);
            setView('LIST');
          } else if (editing) {
            setView('EDIT');
          }
        }}
        tabs={[
          {
            id: 'LIST',
            label: 'Catálogo de Informes Autorizados',
            icon: FileSpreadsheet,
            badgeCount: reports.length,
          },
          ...(editing
            ? [
                {
                  id: 'EDIT',
                  label: `Configurando: ${editing.name}`,
                  icon: Pencil,
                },
              ]
            : []),
        ]}
      />

      {view === 'LIST' ? (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-3">
            <FormField label="Categoría">
              <SearchableSelect
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todas las categorías ({reports.length})</option>
                {REPORT_CATEGORIES.map((c) => {
                  const count = reports.filter((r) => r.category === c.code).length;
                  if (count === 0) return null;
                  return (
                    <option key={c.code} value={c.code}>
                      {c.label} ({count})
                    </option>
                  );
                })}
              </SearchableSelect>
            </FormField>

            <FormField label="Módulo Vinculado" icon={Blocks}>
              <SearchableSelect
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todos los módulos</option>
                {distinctModules.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.name}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Estado en Menú">
              <SearchableSelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
                className={fieldInputClass(false)}
              >
                <option value="ALL">Todos ({reports.length})</option>
                <option value="ACTIVE">Activos / Visibles ({visibleCount})</option>
                <option value="INACTIVE">
                  Inactivos / Ocultos ({reports.length - visibleCount})
                </option>
              </SearchableSelect>
            </FormField>
          </div>

          <DataTable
            title="Informes Disponibles para la Institución"
            exportFilename="configuracion_informes"
            schoolName={schoolName}
            data={filteredReports}
            getRowKey={(r) => r.code}
            searchPlaceholder="Buscar por nombre, módulo, descripción del sistema o propia..."
            emptyMessage="No hay informes autorizados que coincidan con los filtros seleccionados."
            columns={[
              {
                key: 'name',
                header: 'Informe / Módulo',
                render: (r) => (
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      {r.isImplemented ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" />
                          PDF activo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          <Clock className="h-3 w-3" />
                          Próximamente
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                        {r.categoryLabel}
                      </span>
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-800">
                        {r.moduleName}
                      </span>
                      {!r.moduleEnabledInTenant && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                          <AlertTriangle className="h-3 w-3" />
                          Módulo desactivado
                        </span>
                      )}
                    </div>
                  </div>
                ),
                exportValue: (r) => `${r.name} [${r.categoryLabel} · ${r.moduleName}]`,
              },
              {
                key: 'descriptions',
                header: 'Descripción del Sistema y Propia',
                render: (r) => (
                  <div className="max-w-md space-y-1.5 text-xs">
                    <p className="leading-relaxed text-slate-600">
                      <span className="font-semibold text-slate-800">Sistema:</span>{' '}
                      {r.systemDescription}
                    </p>
                    {r.customDescription ? (
                      <p className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-indigo-950">
                        <strong className="text-indigo-800">Descripción del colegio:</strong>{' '}
                        {r.customDescription}
                      </p>
                    ) : (
                      <p className="text-[11px] italic text-slate-400">
                        Sin descripción institucional personalizada.
                      </p>
                    )}
                  </div>
                ),
                exportValue: (r) =>
                  r.customDescription
                    ? `Sistema: ${r.systemDescription} | Colegio: ${r.customDescription}`
                    : r.systemDescription,
              },
              {
                key: 'status',
                header: 'Visible en Informes',
                render: (r) => (
                  <button
                    type="button"
                    disabled={!r.moduleEnabledInTenant || togglingCode === r.code}
                    onClick={() => void handleQuickToggle(r)}
                    title={
                      !r.moduleEnabledInTenant
                        ? `Activa primero el módulo "${r.moduleName}" en Seguridad → Módulos del Sistema`
                        : r.isEnabled
                          ? 'Clic para ocultar este informe del menú Informes'
                          : 'Clic para mostrar este informe en el menú Informes'
                    }
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                      !r.moduleEnabledInTenant
                        ? 'cursor-not-allowed bg-slate-100 text-slate-400 opacity-70'
                        : r.isEnabled
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                    }`}
                  >
                    {r.effectivelyVisible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                    {!r.moduleEnabledInTenant
                      ? 'Módulo apagado'
                      : r.isEnabled
                        ? 'Activo'
                        : 'Inactivo'}
                  </button>
                ),
                exportValue: (r) =>
                  !r.moduleEnabledInTenant
                    ? 'Bloqueado por módulo'
                    : r.isEnabled
                      ? 'Activo'
                      : 'Inactivo',
              },
              {
                key: 'actions',
                header: 'Acciones',
                excludeFromExport: true,
                render: (r) => (
                  <button
                    type="button"
                    onClick={() => openEdit(r)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Pencil className="h-3 w-3" />
                    Descripción / Estado
                  </button>
                ),
              },
            ]}
          />
        </div>
      ) : (
        editing && (
          <form
            onSubmit={handleSaveEdit}
            className="space-y-5 rounded-xl border border-slate-200 bg-slate-50/50 p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[11px] font-bold text-indigo-700">
                  {editing.code} · {editing.categoryLabel} · {editing.moduleName}
                </p>
                <h2 className="mt-0.5 text-base font-bold text-slate-900">{editing.name}</h2>
              </div>
              {editing.isImplemented ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Generador PDF disponible
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">
                  <Clock className="h-3.5 w-3.5" />
                  Informe de ejemplo / Próximamente
                </span>
              )}
            </div>

            {/* Descripción del sistema (solo lectura) */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-xs text-blue-950">
              <p className="flex items-center gap-1.5 font-bold text-blue-900">
                <Info className="h-4 w-4 text-blue-700" />
                Descripción del sistema (definida por plataforma / SuperAdmin)
              </p>
              <p className="mt-1.5 leading-relaxed">{editing.systemDescription}</p>
            </div>

            {!editing.moduleEnabledInTenant && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  El módulo <strong>{editing.moduleName}</strong> está desactivado en{' '}
                  <strong>Seguridad → Módulos del Sistema</strong>. Puedes editar la descripción
                  institucional desde ahora, pero para mostrar el informe en el menú primero debes
                  activar ese módulo.
                </span>
              </div>
            )}

            <FormField
              label="Descripción propia de la institución (opcional)"
              hint="Se mostrará junto con la descripción del sistema en la vista del informe y también servirá para ubicarlo en el buscador."
            >
              <textarea
                rows={3}
                maxLength={2000}
                value={editCustomDesc}
                onChange={(e) => setEditCustomDesc(e.target.value)}
                placeholder="Ej. Utilizar para entregas de cierre de periodo con revisión previa de coordinación académica..."
                className={fieldInputClass(false)}
              />
            </FormField>

            <label
              className={`flex items-start gap-3 rounded-xl border p-4 text-xs ${
                editing.moduleEnabledInTenant
                  ? 'cursor-pointer border-slate-200 bg-white'
                  : 'cursor-not-allowed border-slate-200 bg-slate-100/70 opacity-65'
              }`}
            >
              <input
                type="checkbox"
                disabled={!editing.moduleEnabledInTenant}
                checked={editing.moduleEnabledInTenant && editEnabled}
                onChange={(e) => setEditEnabled(e.target.checked)}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Mostrar este informe en la categoría Informes
                </strong>
                <span className="mt-0.5 block text-slate-600">
                  {editing.moduleEnabledInTenant
                    ? 'Si lo desmarcas, el informe quedará oculto en el menú lateral de Informes sin perder su configuración.'
                    : `Requiere activar el módulo "${editing.moduleName}" para habilitar su visualización.`}
                </span>
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setView('LIST');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X className="h-4 w-4" />
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg px-5 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Save className="h-4 w-4" />
                {saving ? 'Guardando...' : 'Guardar Configuración'}
              </button>
            </div>
          </form>
        )
      )}
    </div>
  );
}
