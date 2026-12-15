'use client';

import { useState, type FormEvent } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Hash,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Save,
  Star,
  Trash2,
  UserCheck,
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

export interface CampusUserRef {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  status: string;
}

export interface AdminCampusItem {
  id: string;
  code: string;
  name: string;
  daneCampusCode: string | null;
  simatConsecutive: string | null;
  address: string | null;
  cityName: string | null;
  departmentName: string | null;
  divipolaMunicipality: string | null;
  zoneType: string | null;
  phone: string | null;
  email: string | null;
  scheduleInfo: string | null;
  coordinatorUserId: string | null;
  coordinatorUser: CampusUserRef | null;
  isMain: boolean;
  isActive: boolean;
}

export interface SelectableUserOption {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  roles: Array<{ code: string; name: string }>;
}

interface CampusesManagerProps {
  token: string;
  schoolName?: string;
  campuses: AdminCampusItem[];
  users: SelectableUserOption[];
  onRefresh: () => Promise<void>;
}

interface CampusFormState {
  code: string;
  name: string;
  daneCampusCode: string;
  simatConsecutive: string;
  divipolaMunicipality: string;
  zoneType: 'URBANA' | 'RURAL';
  address: string;
  cityName: string;
  departmentName: string;
  phone: string;
  email: string;
  scheduleInfo: string;
  coordinatorUserId: string;
  isMain: boolean;
  isActive: boolean;
}

const EMPTY_FORM: CampusFormState = {
  code: '',
  name: '',
  daneCampusCode: '',
  simatConsecutive: '',
  divipolaMunicipality: '',
  zoneType: 'URBANA',
  address: '',
  cityName: '',
  departmentName: '',
  phone: '',
  email: '',
  scheduleInfo: '',
  coordinatorUserId: '',
  isMain: false,
  isActive: true,
};

export function CampusesManager({
  token,
  schoolName,
  campuses,
  users,
  onRefresh,
}: CampusesManagerProps) {
  const toast = useToast();
  const [viewTab, setViewTab] = useState<'LIST' | 'FORM'>('LIST');
  const [formSubTab, setFormSubTab] = useState<'IDENTIFICATION' | 'CONTACT'>('IDENTIFICATION');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingIsMain, setEditingIsMain] = useState(false);
  const [form, setForm] = useState<CampusFormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);

  const activeUsers = users.filter((u) => u.status === 'ACTIVE');
  const mainCampus = campuses.find((c) => c.isMain);

  function openCreate() {
    setEditingId(null);
    setEditingIsMain(false);
    setForm({
      ...EMPTY_FORM,
      code: `SEDE-${String(campuses.length + 1).padStart(2, '0')}`,
      isMain: campuses.length === 0,
    });
    setErrors({});
    setFormSubTab('IDENTIFICATION');
    setViewTab('FORM');
  }

  function openEdit(c: AdminCampusItem) {
    setEditingId(c.id);
    setEditingIsMain(c.isMain);
    setForm({
      code: c.code,
      name: c.name,
      daneCampusCode: c.daneCampusCode ?? '',
      simatConsecutive: c.simatConsecutive ?? '',
      divipolaMunicipality: c.divipolaMunicipality ?? '',
      zoneType: c.zoneType === 'RURAL' ? 'RURAL' : 'URBANA',
      address: c.address ?? '',
      cityName: c.cityName ?? '',
      departmentName: c.departmentName ?? '',
      phone: c.phone ?? '',
      email: c.email ?? '',
      scheduleInfo: c.scheduleInfo ?? '',
      coordinatorUserId: c.coordinatorUserId ?? '',
      isMain: c.isMain,
      isActive: c.isActive,
    });
    setErrors({});
    setFormSubTab('IDENTIFICATION');
    setViewTab('FORM');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const normalizedCode = form.code.trim().toUpperCase();
    if (normalizedCode.length < 2 || !/^[A-Z0-9_-]+$/.test(normalizedCode)) {
      errs.code = 'Usa al menos 2 caracteres en mayúscula, números o guiones (ej. SEDE-02).';
    }
    if (form.name.trim().length < 3) {
      errs.name = 'El nombre de la sede debe tener al menos 3 caracteres.';
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errs.email = 'Ingresa un correo electrónico válido para la sede.';
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      if (errs.code || errs.name) setFormSubTab('IDENTIFICATION');
      else if (errs.email) setFormSubTab('CONTACT');
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar la sede.');
      return;
    }

    setErrors({});
    setSaving(true);
    const payload = {
      code: normalizedCode,
      name: form.name.trim(),
      daneCampusCode: form.daneCampusCode.trim() || null,
      simatConsecutive: form.simatConsecutive.trim() || null,
      divipolaMunicipality: form.divipolaMunicipality.trim() || null,
      zoneType: form.zoneType,
      address: form.address.trim() || null,
      cityName: form.cityName.trim() || null,
      departmentName: form.departmentName.trim() || null,
      phone: form.phone.trim() || null,
      email: form.email.trim() ? form.email.trim().toLowerCase() : null,
      scheduleInfo: form.scheduleInfo.trim() || null,
      coordinatorUserId: form.coordinatorUserId || null,
      isMain: form.isMain,
      isActive: form.isMain ? true : form.isActive,
    };

    try {
      if (editingId) {
        await apiFetch(`/api/admin/campuses/${editingId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Sede actualizada', `${payload.name} (${payload.code}) fue guardada.`);
      } else {
        await apiFetch('/api/admin/campuses', {
          method: 'POST',
          token,
          body: payload,
        });
        toast.success('Sede creada', `${payload.name} (${payload.code}) quedó registrada.`);
      }
      await onRefresh();
      setEditingId(null);
      setViewTab('LIST');
    } catch (err) {
      const serverErrs = extractFieldErrors(err);
      setErrors(serverErrs);
      toast.error('Error guardando sede', err instanceof Error ? err.message : 'Verifica los datos.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSetMain(campus: AdminCampusItem) {
    try {
      await apiFetch(`/api/admin/campuses/${campus.id}/set-main`, {
        method: 'POST',
        token,
      });
      await onRefresh();
      toast.success(
        'Sede Principal actualizada',
        `${campus.name} ahora es la Sede Principal y alimenta el contacto del portal público.`,
      );
    } catch (err) {
      toast.error('No se pudo cambiar la sede principal', err instanceof Error ? err.message : '');
    }
  }

  async function handleDelete(campus: AdminCampusItem) {
    if (campus.isMain) {
      toast.warning(
        'No se puede eliminar la Sede Principal',
        'Designa primero otra sede como principal antes de archivar esta.',
      );
      return;
    }
    try {
      await apiFetch(`/api/admin/campuses/${campus.id}`, {
        method: 'DELETE',
        token,
      });
      await onRefresh();
      toast.success('Sede archivada', `${campus.name} fue retirada del directorio activo.`);
    } catch (err) {
      toast.error('No se pudo eliminar la sede', err instanceof Error ? err.message : '');
    }
  }

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Sedes Educativas de la Institución</h1>
          <p className="text-xs text-slate-500">
            Administra todas las sedes físicas y designa cuál es la <strong>Sede Principal</strong> (fuente oficial de dirección y contacto en el portal web y SIMAT).
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        >
          <Plus className="h-4 w-4" />
          Nueva Sede
        </button>
      </div>

      {mainCampus && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-center gap-2.5">
            <Star className="h-4 w-4 shrink-0 fill-amber-500 text-amber-600" />
            <span>
              <strong>Sede Principal actual:</strong> {mainCampus.name} ({mainCampus.code})
              {mainCampus.address ? ` · ${mainCampus.address}` : ''}
              {mainCampus.cityName ? `, ${mainCampus.cityName}` : ''}
            </span>
          </div>
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
            Sincronizada con el Portal Web
          </span>
        </div>
      )}

      <FormTabs
        activeTab={viewTab}
        onChange={(id) => setViewTab(id as 'LIST' | 'FORM')}
        tabs={[
          { id: 'LIST', label: 'Directorio de Sedes', icon: Building2, badgeCount: campuses.length },
          {
            id: 'FORM',
            label: editingId ? `Editando: ${form.code || 'Sede'}` : 'Registrar Nueva Sede',
            icon: editingId ? Pencil : Plus,
            hasError: Object.values(errors).some(Boolean),
          },
        ]}
      />

      {viewTab === 'LIST' && (
        <DataTable
          title="Sedes Educativas"
          exportFilename="sedes_educativas"
          schoolName={schoolName}
          data={campuses}
          getRowKey={(c) => c.id}
          defaultPageSize={10}
          searchPlaceholder="Buscar por código, nombre, DANE, ciudad o encargado..."
          emptyMessage="Aún no hay sedes registradas. Crea la primera sede educativa."
          columns={[
            {
              key: 'campus',
              header: 'Sede / Código',
              render: (c) => (
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{c.name}</span>
                    {c.isMain && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                        <Star className="h-3 w-3 fill-amber-500 text-amber-600" />
                        Principal
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-slate-500">
                    {c.code}
                    {c.daneCampusCode ? ` · DANE ${c.daneCampusCode}` : ''}
                    {c.simatConsecutive ? ` · Cons. ${c.simatConsecutive}` : ''}
                  </p>
                </div>
              ),
              exportValue: (c) =>
                `${c.name} (${c.code})${c.isMain ? ' [PRINCIPAL]' : ''}`,
            },
            {
              key: 'location',
              header: 'Ubicación y Zona',
              render: (c) => (
                <div className="text-slate-700">
                  <p>{c.address || 'Sin dirección'}</p>
                  <p className="text-[11px] text-slate-500">
                    {[c.cityName, c.departmentName, c.zoneType].filter(Boolean).join(' · ') || '—'}
                  </p>
                </div>
              ),
              exportValue: (c) =>
                [c.address, c.cityName, c.departmentName, c.zoneType].filter(Boolean).join(' - '),
            },
            {
              key: 'contact',
              header: 'Contacto y Horario',
              render: (c) => (
                <div className="text-slate-700">
                  <p>{c.phone || '—'}</p>
                  <p className="font-mono text-[11px] text-slate-500">{c.email || '—'}</p>
                  {c.scheduleInfo && (
                    <p className="text-[11px] text-slate-500">{c.scheduleInfo}</p>
                  )}
                </div>
              ),
              exportValue: (c) => [c.phone, c.email, c.scheduleInfo].filter(Boolean).join(' | '),
            },
            {
              key: 'coordinator',
              header: 'Encargado / Coordinador',
              render: (c) =>
                c.coordinatorUser ? (
                  <div>
                    <p className="font-medium text-slate-900">
                      {c.coordinatorUser.firstName} {c.coordinatorUser.lastName}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">{c.coordinatorUser.email}</p>
                  </div>
                ) : (
                  <span className="text-slate-400">Sin asignar</span>
                ),
              exportValue: (c) =>
                c.coordinatorUser
                  ? `${c.coordinatorUser.firstName} ${c.coordinatorUser.lastName} (${c.coordinatorUser.email})`
                  : 'Sin asignar',
            },
            {
              key: 'status',
              header: 'Estado',
              render: (c) => (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    c.isActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {c.isActive ? 'Activa' : 'Inactiva'}
                </span>
              ),
              exportValue: (c) => (c.isActive ? 'Activa' : 'Inactiva'),
            },
            {
              key: 'actions',
              header: 'Acciones',
              excludeFromExport: true,
              render: (c) => (
                <div className="flex flex-wrap items-center gap-1.5">
                  {!c.isMain && (
                    <button
                      type="button"
                      onClick={() => handleSetMain(c)}
                      title="Marcar como Sede Principal"
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <Star className="h-3 w-3" />
                      Principal
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(c)}
                    title="Editar sede"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Pencil className="h-3 w-3" />
                    Editar
                  </button>
                  {!c.isMain && (
                    <button
                      type="button"
                      onClick={() => handleDelete(c)}
                      title="Archivar sede"
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      {viewTab === 'FORM' && (
        <form noValidate onSubmit={handleSubmit} className="space-y-5">
          <FormTabs
            activeTab={formSubTab}
            onChange={(id) => setFormSubTab(id as 'IDENTIFICATION' | 'CONTACT')}
            tabs={[
              {
                id: 'IDENTIFICATION',
                label: 'Identificación y SIMAT',
                icon: Hash,
                hasError: Boolean(errors.code || errors.name),
              },
              {
                id: 'CONTACT',
                label: 'Ubicación, Contacto y Encargado',
                icon: MapPin,
                hasError: Boolean(errors.email),
              },
            ]}
          />

          {formSubTab === 'IDENTIFICATION' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Código de Sede"
                required
                icon={Hash}
                error={errors.code}
                hint="Identificador corto único (ej. SEDE-01, SEDE-NORTE)."
              >
                <input
                  value={form.code}
                  onChange={(e) => {
                    setForm({ ...form, code: e.target.value.toUpperCase() });
                    setErrors((p) => ({ ...p, code: '' }));
                  }}
                  placeholder="SEDE-02"
                  className={fieldInputClass(Boolean(errors.code))}
                />
              </FormField>

              <FormField label="Nombre de la Sede" required icon={Building2} error={errors.name}>
                <input
                  value={form.name}
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    setErrors((p) => ({ ...p, name: '' }));
                  }}
                  placeholder="Sede Campestre / Sede Primaria"
                  className={fieldInputClass(Boolean(errors.name))}
                />
              </FormField>

              <FormField label="Código DANE de Sede (opcional)">
                <input
                  value={form.daneCampusCode}
                  onChange={(e) => setForm({ ...form, daneCampusCode: e.target.value })}
                  placeholder="111001000123"
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Consecutivo Sede SIMAT (opcional)">
                <input
                  value={form.simatConsecutive}
                  onChange={(e) => setForm({ ...form, simatConsecutive: e.target.value })}
                  placeholder="01"
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Municipio DIVIPOLA (opcional)">
                <input
                  value={form.divipolaMunicipality}
                  onChange={(e) => setForm({ ...form, divipolaMunicipality: e.target.value })}
                  placeholder="11001"
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Zona">
                <select
                  value={form.zoneType}
                  onChange={(e) =>
                    setForm({ ...form, zoneType: e.target.value as 'URBANA' | 'RURAL' })
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="URBANA">Urbana</option>
                  <option value="RURAL">Rural</option>
                </select>
              </FormField>

              <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs">
                <input
                  type="checkbox"
                  checked={form.isMain}
                  disabled={editingIsMain}
                  onChange={(e) => setForm({ ...form, isMain: e.target.checked })}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  <strong className="flex items-center gap-1 text-slate-900">
                    <Star className="h-3.5 w-3.5 text-amber-600" />
                    Designar como Sede Principal
                  </strong>
                  <span className="mt-0.5 block text-slate-600">
                    {editingIsMain
                      ? 'Esta es la sede principal actual. Para cambiarla, marca otra sede como principal.'
                      : 'Al activarlo, esta sede reemplazará a la sede principal anterior.'}
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <input
                  type="checkbox"
                  checked={form.isMain ? true : form.isActive}
                  disabled={form.isMain}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  <strong className="block text-slate-900">Sede Activa</strong>
                  <span className="mt-0.5 block text-slate-600">
                    Las sedes activas se muestran en el portal público y se habilitan para grupos y matrículas.
                  </span>
                </span>
              </label>
            </div>
          )}

          {formSubTab === 'CONTACT' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Dirección de la Sede" icon={MapPin} className="sm:col-span-2">
                <input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Calle 10 # 15-20 Barrio Centro"
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Ciudad / Municipio">
                <input
                  value={form.cityName}
                  onChange={(e) => setForm({ ...form, cityName: e.target.value })}
                  placeholder="Bogotá D.C."
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Departamento / Estado">
                <input
                  value={form.departmentName}
                  onChange={(e) => setForm({ ...form, departmentName: e.target.value })}
                  placeholder="Cundinamarca"
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Teléfono de la Sede" icon={Phone}>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="(601) 555-0100"
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Correo de Contacto de la Sede" icon={Mail} error={errors.email}>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => {
                    setForm({ ...form, email: e.target.value });
                    setErrors((p) => ({ ...p, email: '' }));
                  }}
                  placeholder="sede.principal@colegio.edu.co"
                  className={fieldInputClass(Boolean(errors.email))}
                />
              </FormField>

              <FormField
                label="Horario de Atención de la Sede"
                icon={Clock}
                className="sm:col-span-2"
              >
                <input
                  value={form.scheduleInfo}
                  onChange={(e) => setForm({ ...form, scheduleInfo: e.target.value })}
                  placeholder="Lunes a Viernes · 6:30 a.m. - 3:30 p.m."
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField
                label="Coordinador / Encargado de Sede (usuario registrado)"
                icon={UserCheck}
                hint="Opcional. Se selecciona del directorio de usuarios activos de la institución."
                className="sm:col-span-2"
              >
                <select
                  value={form.coordinatorUserId}
                  onChange={(e) => setForm({ ...form, coordinatorUserId: e.target.value })}
                  className={fieldInputClass(false)}
                >
                  <option value="">— Sin coordinador asignado —</option>
                  {activeUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.firstName} {u.lastName} ({u.email}) —{' '}
                      {u.roles.map((r) => r.name).join(', ')}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setViewTab('LIST');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Save className="h-4 w-4" />
              {saving ? 'Guardando...' : editingId ? 'Actualizar Sede' : 'Guardar Sede'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
