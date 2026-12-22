'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  ENROLLMENT_REQUIREMENT_LEVELS,
  type EnrollmentRequirementLevelCode,
} from '@cincod/shared-types';
import { DataTable } from '@/components/ui/data-table';
import { FormField, extractFieldErrors, fieldInputClass, type FieldErrors } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { EnrollmentRequirementItem } from './academic/types';

interface EnrollmentRequirementsManagerProps {
  token: string;
  schoolName?: string;
}

const LEVEL_BADGE: Record<string, string> = {
  PREESCOLAR: 'bg-pink-100 text-pink-800',
  BASICA_PRIMARIA: 'bg-blue-100 text-blue-800',
  BASICA_SECUNDARIA: 'bg-indigo-100 text-indigo-800',
  MEDIA: 'bg-purple-100 text-purple-800',
  CLEI: 'bg-teal-100 text-teal-800',
  NO_APLICA: 'bg-amber-100 text-amber-900',
  TODOS: 'bg-emerald-100 text-emerald-800',
};

const EMPTY_FORM = {
  educationLevel: 'BASICA_PRIMARIA' as EnrollmentRequirementLevelCode,
  description: '',
  sortOrder: 0,
  isActive: true,
  showOnPublicPortal: true,
};

export function EnrollmentRequirementsManager({
  token,
  schoolName,
}: EnrollmentRequirementsManagerProps) {
  const toast = useToast();
  const [view, setView] = useState<'LIST' | 'FORM'>('LIST');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [items, setItems] = useState<EnrollmentRequirementItem[]>([]);
  const [levelFilter, setLevelFilter] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiFetch<EnrollmentRequirementItem[]>('/api/enrollments/requirements', {
        token,
      });
      setItems(list);
    } catch (err) {
      toast.error(
        'Error cargando requisitos de matrícula',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const countsByLevel = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of items) {
      map[item.educationLevel] = (map[item.educationLevel] ?? 0) + 1;
    }
    return map;
  }, [items]);

  const filteredItems = useMemo(
    () => (levelFilter ? items.filter((i) => i.educationLevel === levelFilter) : items),
    [items, levelFilter],
  );

  function openNewForm() {
    setEditingId(null);
    setErrors({});
    setForm({
      ...EMPTY_FORM,
      educationLevel: (levelFilter || 'BASICA_PRIMARIA') as EnrollmentRequirementLevelCode,
    });
    setView('FORM');
  }

  function openEditForm(item: EnrollmentRequirementItem) {
    setEditingId(item.id);
    setErrors({});
    setForm({
      educationLevel: item.educationLevel as EnrollmentRequirementLevelCode,
      description: item.description,
      sortOrder: item.sortOrder,
      isActive: item.isActive,
      showOnPublicPortal: item.isActive ? item.showOnPublicPortal : false,
    });
    setView('FORM');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (form.description.trim().length < 3) {
      errs.description = 'Ingresa una descripción de al menos 3 caracteres.';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los campos marcados', 'Completa la descripción del requisito.');
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const payload = {
        educationLevel: form.educationLevel,
        description: form.description.trim(),
        sortOrder: Number(form.sortOrder) || 0,
        isActive: form.isActive,
        showOnPublicPortal: form.isActive ? form.showOnPublicPortal : false,
      };
      if (editingId) {
        await apiFetch(`/api/enrollments/requirements/${editingId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Requisito actualizado', 'Los cambios ya se reflejan en matrícula y portal público.');
      } else {
        await apiFetch('/api/enrollments/requirements', {
          method: 'POST',
          token,
          body: payload,
        });
        toast.success('Requisito registrado', 'El requisito quedó agregado al catálogo institucional.');
      }
      setEditingId(null);
      setForm(EMPTY_FORM);
      await loadAll();
      setView('LIST');
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('No se pudo guardar el requisito', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleField(
    item: EnrollmentRequirementItem,
    field: 'isActive' | 'showOnPublicPortal',
  ) {
    if (field === 'showOnPublicPortal' && !item.isActive) {
      toast.warning(
        'Requisito inactivo',
        'Activa primero el requisito para poder mostrarlo en la página principal.',
      );
      return;
    }

    const nextValue = !item[field];
    const body =
      field === 'isActive' && !nextValue
        ? { isActive: false, showOnPublicPortal: false }
        : { [field]: nextValue };

    try {
      await apiFetch(`/api/enrollments/requirements/${item.id}`, {
        method: 'PATCH',
        token,
        body,
      });
      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? {
                ...row,
                ...body,
              }
            : row,
        ),
      );
      toast.success(
        field === 'isActive'
          ? nextValue
            ? 'Requisito activado'
            : 'Requisito desactivado y ocultado del inicio'
          : nextValue
            ? 'Visible en página principal'
            : 'Oculto en página principal',
        item.description.slice(0, 80),
      );
    } catch (err) {
      toast.error('No se pudo actualizar el requisito', err instanceof Error ? err.message : '');
    }
  }

  async function handleDelete(item: EnrollmentRequirementItem) {
    if (!window.confirm(`¿Eliminar el requisito "${item.description}"?`)) return;
    try {
      await apiFetch(`/api/enrollments/requirements/${item.id}`, {
        method: 'DELETE',
        token,
      });
      toast.info('Requisito eliminado', item.description.slice(0, 80));
      await loadAll();
    } catch (err) {
      toast.error('No se pudo eliminar', err instanceof Error ? err.message : '');
    }
  }

  async function handleSeedDefaults() {
    setSeeding(true);
    try {
      const res = await apiFetch<{ createdCount: number; skippedCount: number }>(
        '/api/enrollments/requirements/seed-defaults',
        { method: 'POST', token },
      );
      if (res.createdCount > 0) {
        toast.success(
          'Requisitos base cargados',
          `Se agregaron ${res.createdCount} requisito(s) sugeridos (${res.skippedCount} ya existían).`,
        );
      } else {
        toast.info(
          'Sin cambios',
          'Todos los requisitos base sugeridos ya se encontraban registrados.',
        );
      }
      await loadAll();
    } catch (err) {
      toast.error('No se pudieron cargar los requisitos base', err instanceof Error ? err.message : '');
    } finally {
      setSeeding(false);
    }
  }

  const publicCount = items.filter((i) => i.isActive && i.showOnPublicPortal).length;

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <ClipboardCheck className="h-5 w-5 text-blue-600" />
            Requisitos de Matrícula
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Configura los documentos y requisitos por nivel educativo. Se muestran en la{' '}
            <strong>página principal del colegio</strong> ({publicCount} públicos activos) y se
            verifican con lista de chequeo en <strong>Inscripciones</strong> y{' '}
            <strong>Matrículas</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedDefaults()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
          >
            {seeding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Cargar requisitos base sugeridos
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Recargar
          </button>
        </div>
      </div>

      <FormTabs
        activeTab={view}
        onChange={(id) => {
          const next = id as 'LIST' | 'FORM';
          if (next === 'FORM') openNewForm();
          else {
            setEditingId(null);
            setErrors({});
            setView('LIST');
          }
        }}
        tabs={[
          {
            id: 'LIST',
            label: 'Catálogo de Requisitos',
            icon: ClipboardCheck,
            badgeCount: items.length,
          },
          {
            id: 'FORM',
            label: editingId ? 'Editando Requisito' : 'Registrar Nuevo Requisito',
            icon: editingId ? Pencil : Plus,
            hasError: Object.values(errors).some(Boolean),
          },
        ]}
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : view === 'LIST' ? (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Filtrar por Nivel / Categoría">
              <SearchableSelect
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todos los niveles ({items.length})</option>
                {ENROLLMENT_REQUIREMENT_LEVELS.map((lvl) => (
                  <option key={lvl.code} value={lvl.code}>
                    {lvl.label} ({countsByLevel[lvl.code] ?? 0})
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <div className="flex items-end text-xs text-slate-600 sm:col-span-1 lg:col-span-2">
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-[11px] text-blue-950">
                <Globe className="h-4 w-4 shrink-0 text-blue-700" />
                <span>
                  Todos los requisitos <strong>Activos</strong> con <strong>Portal Público</strong>{' '}
                  encendido aparecen agrupados por nivel en la página principal del colegio.
                </span>
              </div>
            </div>
          </div>

          <DataTable
            title="Requisitos de Matrícula por Nivel"
            exportFilename="requisitos_matricula"
            schoolName={schoolName}
            data={filteredItems}
            getRowKey={(r) => r.id}
            searchPlaceholder="Buscar por descripción o nivel..."
            emptyMessage="Aún no hay requisitos configurados para este filtro. Puedes registrar uno nuevo o cargar los requisitos base sugeridos."
            columns={[
              {
                key: 'level',
                header: 'Nivel / Categoría',
                render: (r) => (
                  <div className="space-y-0.5">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        LEVEL_BADGE[r.educationLevel] ?? 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {r.educationLevelLabel}
                    </span>
                    <p className="text-[10px] text-slate-400">Orden: {r.sortOrder}</p>
                  </div>
                ),
                exportValue: (r) => r.educationLevelLabel,
              },
              {
                key: 'description',
                header: 'Descripción del Requisito',
                render: (r) => (
                  <p className={`text-xs ${r.isActive ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                    {r.description}
                  </p>
                ),
                exportValue: (r) => r.description,
              },
              {
                key: 'status',
                header: 'Estado / Portal',
                render: (r) => (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleField(r, 'isActive')}
                      title="Activar o desactivar este requisito"
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                        r.isActive
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {r.isActive ? 'Activo' : 'Inactivo'}
                    </button>
                    <button
                      type="button"
                      disabled={!r.isActive}
                      onClick={() => void handleToggleField(r, 'showOnPublicPortal')}
                      title={
                        r.isActive
                          ? 'Mostrar u ocultar en la página principal del colegio'
                          : 'Activa primero el requisito para poder mostrarlo en la página principal'
                      }
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                        !r.isActive
                          ? 'cursor-not-allowed bg-slate-100 text-slate-400 opacity-60'
                          : r.showOnPublicPortal
                            ? 'bg-blue-100 text-blue-800 hover:bg-blue-200'
                            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      {r.isActive && r.showOnPublicPortal ? (
                        <Eye className="h-3 w-3" />
                      ) : (
                        <EyeOff className="h-3 w-3" />
                      )}
                      {!r.isActive
                        ? 'Oculto (inactivo)'
                        : r.showOnPublicPortal
                          ? 'Visible inicio'
                          : 'Solo interno'}
                    </button>
                  </div>
                ),
                exportValue: (r) =>
                  `${r.isActive ? 'Activo' : 'Inactivo'} / ${r.isActive && r.showOnPublicPortal ? 'Visible inicio' : 'Solo interno'}`,
              },
              {
                key: 'actions',
                header: 'Acciones',
                excludeFromExport: true,
                render: (r) => (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditForm(r)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Pencil className="h-3 w-3" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(r)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ),
              },
            ]}
          />
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/40 p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              label="Nivel Educativo / Categoría"
              required
              error={errors.educationLevel}
              className="sm:col-span-2"
            >
              <SearchableSelect
                value={form.educationLevel}
                onChange={(e) => {
                  setForm({
                    ...form,
                    educationLevel: e.target.value as EnrollmentRequirementLevelCode,
                  });
                  setErrors((prev) => ({ ...prev, educationLevel: '' }));
                }}
                className={fieldInputClass(Boolean(errors.educationLevel))}
              >
                {ENROLLMENT_REQUIREMENT_LEVELS.map((lvl) => (
                  <option key={lvl.code} value={lvl.code}>
                    {lvl.label}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField
              label="Orden de visualización"
              hint="0 asigna automáticamente al final del nivel."
              error={errors.sortOrder}
            >
              <input
                type="number"
                min={0}
                max={999}
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })}
                className={fieldInputClass(Boolean(errors.sortOrder))}
              />
            </FormField>

            <FormField
              label="Descripción del Requisito"
              required
              error={errors.description}
              className="sm:col-span-3"
              hint="Texto visible en la lista de chequeo de secretaría y en la página principal del colegio."
            >
              <textarea
                rows={3}
                maxLength={500}
                value={form.description}
                onChange={(e) => {
                  setForm({ ...form, description: e.target.value });
                  setErrors((prev) => ({ ...prev, description: '' }));
                }}
                placeholder="Ej. Copia Registro Civil de nacimiento, Certificación de afiliación a una EPS..."
                className={fieldInputClass(Boolean(errors.description))}
              />
            </FormField>

            <div className="grid gap-3 text-xs sm:col-span-3 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setForm({
                      ...form,
                      isActive: checked,
                      showOnPublicPortal: checked ? form.showOnPublicPortal : false,
                    });
                  }}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  <strong className="block text-slate-900">Requisito activo</strong>
                  <span className="text-slate-500">
                    Disponible en la lista de chequeo de Inscripciones y Matrículas.
                  </span>
                </span>
              </label>

              <label
                className={`flex items-start gap-2.5 rounded-xl border p-3.5 transition ${
                  form.isActive
                    ? 'cursor-pointer border-slate-200 bg-white'
                    : 'cursor-not-allowed border-slate-200/80 bg-slate-100/70 opacity-65'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!form.isActive}
                  checked={form.isActive && form.showOnPublicPortal}
                  onChange={(e) => {
                    if (!form.isActive) return;
                    setForm({ ...form, showOnPublicPortal: e.target.checked });
                  }}
                  className="mt-0.5 h-4 w-4 disabled:cursor-not-allowed"
                />
                <span>
                  <strong className="block text-slate-900">Mostrar en página principal</strong>
                  <span className="text-slate-500">
                    {form.isActive
                      ? 'Publicado en el portal informativo para padres y aspirantes (opcional e independiente mientras esté activo).'
                      : 'Activa primero el requisito para poder publicarlo en la página principal.'}
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setErrors({});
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
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? 'Guardando...' : editingId ? 'Actualizar Requisito' : 'Guardar Requisito'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
