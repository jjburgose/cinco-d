'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  PenTool,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  SIGNATORY_CATEGORIES,
  SIGNATORY_CATEGORY_LABELS,
  type SignatoryCategoryCode,
} from '@cincod/shared-types';
import { SignatureCaptureModal } from '@/components/signatures/signature-capture-modal';
import { AuthenticatedSignatureImage } from '@/components/signatures/signature-image';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

interface StaffSignatureItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  phone: string | null;
  documentType: string | null;
  documentNumber: string | null;
  roles: Array<{
    code: string;
    name: string;
    campusId: string | null;
    campusName: string;
  }>;
  roleCodes: string[];
  campusIds: string[];
  categories: string[];
  contextBadges: string[];
  isRectorConfig: boolean;
  isSecretaryConfig: boolean;
  isHomeroomTeacher: boolean;
  isAssignedCoordinator: boolean;
  coordinatedGroupsCount: number;
  homeroomLabels: string[];
  hasSignature: boolean;
  signatureFileId: string | null;
  signatureTitle: string | null;
  signatureSubtitle: string | null;
  signatureUpdatedAt: string | null;
}

interface CustomSignatoryItem {
  id: string;
  code: string;
  category: SignatoryCategoryCode;
  fullName: string;
  roleTitle: string;
  subtitle: string | null;
  documentNumber: string | null;
  userId: string | null;
  linkedUserName: string | null;
  hasSignature: boolean;
  signatureFileId: string | null;
  isActive: boolean;
  sortOrder: number;
  updatedAt: string;
}

interface CoverageBucket {
  total: number;
  signed: number;
}

interface SignaturesWorkspaceResponse {
  activeYear: { id: string; yearCode: number; name: string; status: string } | null;
  allowStaffSelfSignatureManagement: boolean;
  campuses: Array<{ id: string; code: string; name: string; isMain: boolean }>;
  staff: StaffSignatureItem[];
  signatories: CustomSignatoryItem[];
  coverage: {
    directives: CoverageBucket;
    coordinators: CoverageBucket;
    homeroomTeachers: CoverageBucket;
    teachers: CoverageBucket;
    welfareAndFinance: CoverageBucket;
    customSignatories: CoverageBucket;
    overall: CoverageBucket;
  };
}

interface SignaturesManagerProps {
  token: string;
  schoolName?: string;
  onNavigateToGlobalSettings?: () => void;
  onNavigateToCoordinators?: () => void;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function SignaturesManager({
  token,
  schoolName,
  onNavigateToGlobalSettings,
  onNavigateToCoordinators,
}: SignaturesManagerProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'STAFF' | 'SIGNATORIES'>('STAFF');
  const [loading, setLoading] = useState(true);
  const [workspace, setWorkspace] = useState<SignaturesWorkspaceResponse | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  // Filtros de personal
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [campusFilter, setCampusFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SIGNED' | 'PENDING'>('ALL');
  const [search, setSearch] = useState('');

  // Modal de captura para usuario o firmante adicional
  const [capturingStaff, setCapturingStaff] = useState<StaffSignatureItem | null>(null);
  const [capturingSignatory, setCapturingSignatory] = useState<CustomSignatoryItem | null>(null);

  // Sub-vista CRUD firmantes adicionales
  const [signatoryView, setSignatoryView] = useState<'LIST' | 'FORM'>('LIST');
  const [editingSignatory, setEditingSignatory] = useState<CustomSignatoryItem | null>(null);
  const [sigForm, setSigForm] = useState({
    category: 'ADMINISTRATIVE' as SignatoryCategoryCode,
    fullName: '',
    roleTitle: '',
    subtitle: '',
    documentNumber: '',
    userId: '',
    isActive: true,
    sortOrder: 0,
  });
  const [savingSignatory, setSavingSignatory] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SignaturesWorkspaceResponse>('/api/signatures/workspace', {
        token,
      });
      setWorkspace(res);
    } catch (err) {
      toast.error(
        'No se pudo cargar el panel de firmas',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const filteredStaff = useMemo(() => {
    const list = workspace?.staff ?? [];
    const q = normalizeText(search.trim());
    return list.filter((u) => {
      if (categoryFilter !== 'ALL') {
        if (categoryFilter === 'HOMEROOM_TEACHER' && !u.isHomeroomTeacher) return false;
        if (categoryFilter === 'ASSIGNED_COORDINATOR' && !u.isAssignedCoordinator) return false;
        if (
          categoryFilter !== 'HOMEROOM_TEACHER' &&
          categoryFilter !== 'ASSIGNED_COORDINATOR' &&
          !u.categories.includes(categoryFilter)
        ) {
          return false;
        }
      }
      if (campusFilter && u.campusIds.length > 0 && !u.campusIds.includes(campusFilter)) {
        return false;
      }
      if (statusFilter === 'SIGNED' && !u.hasSignature) return false;
      if (statusFilter === 'PENDING' && u.hasSignature) return false;
      if (q) {
        const hay = normalizeText(
          `${u.fullName} ${u.email} ${u.documentNumber ?? ''} ${u.signatureTitle ?? ''} ${u.contextBadges.join(' ')} ${u.roles.map((r) => r.name).join(' ')}`,
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [workspace, categoryFilter, campusFilter, statusFilter, search]);

  async function handleSaveStaffSignature(payload: {
    file: File | null;
    signatureTitle?: string | null;
    signatureSubtitle?: string | null;
  }) {
    if (!capturingStaff) return;
    if (payload.file) {
      const form = new FormData();
      form.append('file', payload.file);
      if (payload.signatureTitle !== undefined && payload.signatureTitle !== null) {
        form.append('signatureTitle', payload.signatureTitle);
      }
      if (payload.signatureSubtitle !== undefined && payload.signatureSubtitle !== null) {
        form.append('signatureSubtitle', payload.signatureSubtitle);
      }
      await apiFetch(`/api/signatures/users/${capturingStaff.id}`, {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });
    } else {
      await apiFetch(`/api/signatures/users/${capturingStaff.id}/metadata`, {
        method: 'PATCH',
        token,
        body: {
          signatureTitle: payload.signatureTitle ?? null,
          signatureSubtitle: payload.signatureSubtitle ?? null,
        },
      });
    }
    toast.success('Firma guardada', `Se actualizó la firma digital de ${capturingStaff.fullName}.`);
    setRefreshKey((k) => k + 1);
    await loadWorkspace();
  }

  async function handleDeleteStaffSignature(item: StaffSignatureItem) {
    if (!window.confirm(`¿Deseas eliminar la firma digital cargada de ${item.fullName}?`)) return;
    try {
      await apiFetch(`/api/signatures/users/${item.id}`, { method: 'DELETE', token });
      toast.success('Firma eliminada', `Se retiró la firma digital de ${item.fullName}.`);
      setRefreshKey((k) => k + 1);
      await loadWorkspace();
    } catch (err) {
      toast.error('No se pudo eliminar la firma', err instanceof Error ? err.message : '');
    }
  }

  function openNewSignatoryForm() {
    setEditingSignatory(null);
    setSigForm({
      category: 'ADMINISTRATIVE',
      fullName: '',
      roleTitle: '',
      subtitle: '',
      documentNumber: '',
      userId: '',
      isActive: true,
      sortOrder: (workspace?.signatories.length ?? 0) + 1,
    });
    setSignatoryView('FORM');
  }

  function openEditSignatoryForm(item: CustomSignatoryItem) {
    setEditingSignatory(item);
    setSigForm({
      category: item.category,
      fullName: item.fullName,
      roleTitle: item.roleTitle,
      subtitle: item.subtitle ?? '',
      documentNumber: item.documentNumber ?? '',
      userId: item.userId ?? '',
      isActive: item.isActive,
      sortOrder: item.sortOrder,
    });
    setSignatoryView('FORM');
  }

  async function handleSaveSignatory(e: FormEvent) {
    e.preventDefault();
    setSavingSignatory(true);
    try {
      const body = {
        category: sigForm.category,
        fullName: sigForm.fullName.trim(),
        roleTitle: sigForm.roleTitle.trim(),
        subtitle: sigForm.subtitle.trim() || null,
        documentNumber: sigForm.documentNumber.trim() || null,
        userId: sigForm.userId || null,
        isActive: sigForm.isActive,
        sortOrder: Number(sigForm.sortOrder) || 0,
      };
      if (editingSignatory) {
        await apiFetch(`/api/signatures/signatories/${editingSignatory.id}`, {
          method: 'PATCH',
          token,
          body,
        });
        toast.success('Firmante actualizado', sigForm.fullName.trim());
      } else {
        await apiFetch('/api/signatures/signatories', {
          method: 'POST',
          token,
          body,
        });
        toast.success('Firmante registrado', sigForm.fullName.trim());
      }
      setSignatoryView('LIST');
      await loadWorkspace();
    } catch (err) {
      toast.error('No se pudo guardar el firmante', err instanceof Error ? err.message : '');
    } finally {
      setSavingSignatory(false);
    }
  }

  async function handleSaveSignatoryImage(payload: { file: File | null }) {
    if (!capturingSignatory || !payload.file) return;
    const form = new FormData();
    form.append('file', payload.file);
    await apiFetch(`/api/signatures/signatories/${capturingSignatory.id}/image`, {
      method: 'POST',
      token,
      body: form,
      isFormData: true,
    });
    toast.success('Firma cargada', `Se guardó la firma de ${capturingSignatory.fullName}.`);
    setRefreshKey((k) => k + 1);
    await loadWorkspace();
  }

  async function handleDeleteSignatoryImage(item: CustomSignatoryItem) {
    if (!window.confirm(`¿Retirar la imagen de firma de ${item.fullName}?`)) return;
    try {
      await apiFetch(`/api/signatures/signatories/${item.id}/image`, {
        method: 'DELETE',
        token,
      });
      toast.success('Imagen de firma retirada', item.fullName);
      setRefreshKey((k) => k + 1);
      await loadWorkspace();
    } catch (err) {
      toast.error('Error retirando firma', err instanceof Error ? err.message : '');
    }
  }

  async function handleDeleteSignatory(item: CustomSignatoryItem) {
    if (!window.confirm(`¿Eliminar al firmante institucional "${item.fullName}"?`)) return;
    try {
      await apiFetch(`/api/signatures/signatories/${item.id}`, {
        method: 'DELETE',
        token,
      });
      toast.success('Firmante eliminado', item.fullName);
      await loadWorkspace();
    } catch (err) {
      toast.error('Error eliminando firmante', err instanceof Error ? err.message : '');
    }
  }

  if (loading && !workspace) {
    return (
      <div className="flex justify-center rounded-2xl border border-slate-200 bg-white p-12 shadow-sm">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
      </div>
    );
  }

  const cov = workspace?.coverage;

  const kpiCards = cov
    ? [
        {
          label: 'Directivos (Rectoría / Sec.)',
          bucket: cov.directives,
          filter: 'DIRECTIVE',
          accent: 'text-blue-700 bg-blue-50 border-blue-200',
        },
        {
          label: 'Coordinadores',
          bucket: cov.coordinators,
          filter: 'COORDINATOR',
          accent: 'text-indigo-700 bg-indigo-50 border-indigo-200',
        },
        {
          label: 'Directores de Grupo',
          bucket: cov.homeroomTeachers,
          filter: 'HOMEROOM_TEACHER',
          accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
        },
        {
          label: 'Docentes (Planta)',
          bucket: cov.teachers,
          filter: 'TEACHER',
          accent: 'text-slate-700 bg-slate-50 border-slate-200',
        },
        {
          label: 'Orientación y Finanzas',
          bucket: cov.welfareAndFinance,
          filter: 'WELFARE',
          accent: 'text-amber-800 bg-amber-50 border-amber-200',
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <PenTool className="h-5 w-5 text-blue-700" />
              Panel Centralizado de Firmas y Autoridades
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Administra desde un único lugar las firmas digitales PNG de Rectoría, Secretaría,
              Coordinadores, Directores de Grupo, Docentes, Orientación, Finanzas y firmantes
              institucionales adicionales. Año de referencia:{' '}
              <strong>{workspace?.activeYear?.name ?? 'Sin año activo'}</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onNavigateToCoordinators && (
              <button
                type="button"
                onClick={onNavigateToCoordinators}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
              >
                <Users className="h-3.5 w-3.5" />
                Coordinadores por Grupo
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>
        </div>

        {/* Estado de autogestión + seguridad */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs text-slate-700">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              <strong>Almacenamiento privado (Ley 1581):</strong> las firmas nunca se exponen en
              enlaces públicos.{' '}
              <strong>Autogestión docente/coordinador:</strong>{' '}
              {workspace?.allowStaffSelfSignatureManagement ? (
                <span className="font-bold text-emerald-700">Habilitada</span>
              ) : (
                <span className="font-bold text-amber-800">Solo administración</span>
              )}
              .
            </span>
          </div>
          {onNavigateToGlobalSettings && (
            <button
              type="button"
              onClick={onNavigateToGlobalSettings}
              className="text-xs font-bold text-blue-700 hover:underline"
            >
              Cambiar en Configuración Global →
            </button>
          )}
        </div>

        {/* Tarjetas KPI de cobertura */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {kpiCards.map((card) => {
            const pct =
              card.bucket.total > 0
                ? Math.round((card.bucket.signed / card.bucket.total) * 100)
                : 0;
            const isSelected = tab === 'STAFF' && categoryFilter === card.filter;
            return (
              <button
                key={card.label}
                type="button"
                onClick={() => {
                  setTab('STAFF');
                  setCategoryFilter(isSelected ? 'ALL' : card.filter);
                }}
                className={`rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-200'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <p className="text-[11px] font-bold text-slate-600">{card.label}</p>
                <div className="mt-1.5 flex items-baseline justify-between">
                  <span className="text-lg font-extrabold text-slate-900">
                    {card.bucket.signed}
                    <span className="text-xs font-semibold text-slate-400">
                      /{card.bucket.total}
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      pct === 100 && card.bucket.total > 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {pct}%
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: pct === 100 ? '#16a34a' : 'var(--brand-primary)',
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Pestañas principales */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <FormTabs
          tabs={[
            {
              id: 'STAFF',
              label: 'Personal del Colegio',
              icon: Users,
              badgeCount: workspace?.staff.length ?? 0,
            },
            {
              id: 'SIGNATORIES',
              label: 'Firmantes Adicionales (Sin usuario)',
              icon: UserPlus,
              badgeCount: workspace?.signatories.length ?? 0,
            },
          ]}
          activeTab={tab}
          onChange={(id) => setTab(id as 'STAFF' | 'SIGNATORIES')}
        />

        {tab === 'STAFF' ? (
          <div className="mt-4 space-y-4">
            {/* Barra de filtros */}
            <div className="grid gap-3 md:grid-cols-4">
              <FormField label="Categoría / Rol">
                <SearchableSelect
                  value={categoryFilter}
                  onValueChange={setCategoryFilter}
                  options={[
                    { value: 'ALL', label: 'Todo el personal' },
                    { value: 'DIRECTIVE', label: 'Directivos (Rectoría / Secretaría)' },
                    { value: 'COORDINATOR', label: 'Coordinadores (Todos)' },
                    { value: 'ASSIGNED_COORDINATOR', label: 'Coordinadores con grupos asignados' },
                    { value: 'HOMEROOM_TEACHER', label: 'Directores de Grupo (Año vigente)' },
                    { value: 'TEACHER', label: 'Docentes' },
                    { value: 'WELFARE', label: 'Orientación / Psicología (PIAR)' },
                    { value: 'FINANCE', label: 'Gestión Financiera / Tesorería' },
                    { value: 'ADMIN', label: 'Administración del Colegio' },
                  ]}
                />
              </FormField>

              <FormField label="Sede">
                <SearchableSelect
                  value={campusFilter}
                  onValueChange={setCampusFilter}
                  options={[
                    { value: '', label: 'Todas las sedes' },
                    ...(workspace?.campuses ?? []).map((c) => ({
                      value: c.id,
                      label: `${c.name}${c.isMain ? ' (Principal)' : ''}`,
                    })),
                  ]}
                />
              </FormField>

              <FormField label="Estado de Firma">
                <SearchableSelect
                  value={statusFilter}
                  onValueChange={(v) => setStatusFilter(v as 'ALL' | 'SIGNED' | 'PENDING')}
                  options={[
                    { value: 'ALL', label: 'Todos los estados' },
                    { value: 'SIGNED', label: 'Con firma cargada' },
                    { value: 'PENDING', label: 'Pendientes de firma' },
                  ]}
                />
              </FormField>

              <FormField label="Buscar funcionario">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Nombre, correo, grupo o cargo..."
                    className={`${fieldInputClass(false)} pl-8`}
                  />
                </div>
              </FormField>
            </div>

            <DataTable
              title="Directorio de Firmas Digitales del Personal"
              exportFilename="firmas_personal_institucion"
              schoolName={schoolName}
              data={filteredStaff}
              getRowKey={(u) => u.id}
              emptyMessage="No hay funcionarios que coincidan con los filtros seleccionados."
              columns={[
                {
                  key: 'person',
                  header: 'Funcionario',
                  render: (u) => (
                    <div>
                      <p className="font-bold text-slate-900">{u.fullName}</p>
                      <p className="text-[11px] text-slate-500">{u.email}</p>
                      {u.documentNumber && (
                        <p className="font-mono text-[10px] text-slate-400">
                          {u.documentType ?? 'CC'} {u.documentNumber}
                        </p>
                      )}
                    </div>
                  ),
                  exportValue: (u) => `${u.fullName} (${u.email})`,
                },
                {
                  key: 'roles',
                  header: 'Roles y Contexto Año Vigente',
                  render: (u) => (
                    <div className="space-y-1">
                      <div className="flex flex-wrap gap-1">
                        {Array.from(new Set(u.roles.map((r) => r.name))).map((rn) => (
                          <span
                            key={rn}
                            className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                          >
                            {rn}
                          </span>
                        ))}
                      </div>
                      {u.contextBadges.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {u.contextBadges.map((b) => (
                            <span
                              key={b}
                              className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800"
                            >
                              {b}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ),
                  exportValue: (u) =>
                    [...new Set(u.roles.map((r) => r.name)), ...u.contextBadges].join(' | '),
                },
                {
                  key: 'signature',
                  header: 'Firma Digital y Cargo en PDF',
                  render: (u) => (
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-32 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white px-2">
                        {u.hasSignature && u.signatureFileId ? (
                          <AuthenticatedSignatureImage
                            fileId={u.signatureFileId}
                            token={token}
                            refreshKey={refreshKey}
                            alt={`Firma de ${u.fullName}`}
                            className="max-h-10 max-w-[116px] object-contain"
                          />
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700">
                            <AlertTriangle className="h-3 w-3" />
                            Pendiente
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 text-[11px]">
                        <p className="truncate font-semibold text-slate-800">
                          {u.signatureTitle || 'Sin cargo'}
                        </p>
                        {u.signatureSubtitle && (
                          <p className="truncate text-[10px] text-slate-500">
                            {u.signatureSubtitle}
                          </p>
                        )}
                        {u.hasSignature ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            Lista para PDF
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ),
                  exportValue: (u) =>
                    `${u.hasSignature ? 'CARGADA' : 'PENDIENTE'} — ${u.signatureTitle ?? ''}`,
                },
                {
                  key: 'actions',
                  header: 'Acciones',
                  excludeFromExport: true,
                  render: (u) => (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCapturingStaff(u)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white hover:opacity-90"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <PenTool className="h-3 w-3" />
                        {u.hasSignature ? 'Editar / Cambiar' : 'Cargar / Firmar'}
                      </button>
                      {u.hasSignature && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteStaffSignature(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                          title="Eliminar imagen de firma"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600">
                Registra firmantes institucionales que no requieren cuenta de usuario (ej.{' '}
                <strong>Representante Legal</strong>, <strong>Auxiliar de Registro</strong>,{' '}
                <strong>Rector Encargado</strong> o <strong>Tesorería externa</strong>).
              </p>
              {signatoryView === 'LIST' ? (
                <button
                  type="button"
                  onClick={openNewSignatoryForm}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold text-white hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nuevo Firmante Adicional
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSignatoryView('LIST')}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Volver al listado
                </button>
              )}
            </div>

            {signatoryView === 'FORM' ? (
              <form
                onSubmit={handleSaveSignatory}
                className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5"
              >
                <h3 className="text-sm font-bold text-slate-900">
                  {editingSignatory
                    ? `Editar Firmante: ${editingSignatory.fullName}`
                    : 'Registrar Firmante Institucional Adicional'}
                </h3>
                <div className="grid gap-4 md:grid-cols-3">
                  <FormField label="Nombre Completo" required>
                    <input
                      required
                      value={sigForm.fullName}
                      onChange={(e) => setSigForm({ ...sigForm, fullName: e.target.value })}
                      placeholder="Ej. Dra. Claudia Marcela Torres"
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Cargo / Título al firmar" required>
                    <input
                      required
                      value={sigForm.roleTitle}
                      onChange={(e) => setSigForm({ ...sigForm, roleTitle: e.target.value })}
                      placeholder="Ej. Representante Legal"
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Categoría">
                    <SearchableSelect
                      value={sigForm.category}
                      onValueChange={(v) =>
                        setSigForm({ ...sigForm, category: v as SignatoryCategoryCode })
                      }
                      options={SIGNATORY_CATEGORIES.map((c) => ({
                        value: c,
                        label: SIGNATORY_CATEGORY_LABELS[c],
                      }))}
                    />
                  </FormField>
                  <FormField label="Subtítulo / Tarjeta Profesional">
                    <input
                      value={sigForm.subtitle}
                      onChange={(e) => setSigForm({ ...sigForm, subtitle: e.target.value })}
                      placeholder="Ej. T.P. 123456-T"
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Documento de Identidad">
                    <input
                      value={sigForm.documentNumber}
                      onChange={(e) => setSigForm({ ...sigForm, documentNumber: e.target.value })}
                      placeholder="Ej. C.C. 52.123.456"
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Vincular a usuario existente (opcional)">
                    <SearchableSelect
                      value={sigForm.userId}
                      onValueChange={(v) => setSigForm({ ...sigForm, userId: v })}
                      options={[
                        { value: '', label: 'Sin usuario vinculado' },
                        ...(workspace?.staff ?? []).map((u) => ({
                          value: u.id,
                          label: `${u.fullName} (${u.email})`,
                        })),
                      ]}
                    />
                  </FormField>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={sigForm.isActive}
                      onChange={(e) => setSigForm({ ...sigForm, isActive: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    Firmante activo (disponible en plantillas documentales)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSignatoryView('LIST')}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={savingSignatory}
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingSignatory ? 'Guardando...' : 'Guardar Firmante'}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <DataTable
                title="Firmantes Institucionales Adicionales"
                exportFilename="firmantes_adicionales"
                schoolName={schoolName}
                data={workspace?.signatories ?? []}
                getRowKey={(s) => s.id}
                emptyMessage="Aún no has registrado firmantes adicionales. Usa 'Nuevo Firmante Adicional' para crear cargos como Representante Legal o Auxiliar de Registro."
                columns={[
                  {
                    key: 'name',
                    header: 'Firmante y Cargo',
                    render: (s) => (
                      <div>
                        <p className="font-bold text-slate-900">{s.fullName}</p>
                        <p className="text-[11px] font-semibold text-slate-600">{s.roleTitle}</p>
                        {(s.subtitle || s.documentNumber) && (
                          <p className="text-[10px] text-slate-500">
                            {[s.documentNumber, s.subtitle].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                    ),
                    exportValue: (s) => `${s.fullName} - ${s.roleTitle}`,
                  },
                  {
                    key: 'category',
                    header: 'Categoría / Estado',
                    render: (s) => (
                      <div className="space-y-1">
                        <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                          {SIGNATORY_CATEGORY_LABELS[s.category]}
                        </span>
                        <div>
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              s.isActive
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {s.isActive ? 'Activo' : 'Inactivo'}
                          </span>
                        </div>
                      </div>
                    ),
                    exportValue: (s) =>
                      `${SIGNATORY_CATEGORY_LABELS[s.category]} (${s.isActive ? 'Activo' : 'Inactivo'})`,
                  },
                  {
                    key: 'sig',
                    header: 'Firma Digital',
                    render: (s) => (
                      <div className="flex h-12 w-32 items-center justify-center rounded-lg border border-slate-200 bg-white px-2">
                        {s.hasSignature && s.signatureFileId ? (
                          <AuthenticatedSignatureImage
                            fileId={s.signatureFileId}
                            token={token}
                            refreshKey={refreshKey}
                            alt={`Firma de ${s.fullName}`}
                            className="max-h-10 max-w-[116px] object-contain"
                          />
                        ) : (
                          <span className="text-[10px] italic text-slate-400">Sin imagen</span>
                        )}
                      </div>
                    ),
                    exportValue: (s) => (s.hasSignature ? 'CARGADA' : 'PENDIENTE'),
                  },
                  {
                    key: 'actions',
                    header: 'Acciones',
                    excludeFromExport: true,
                    render: (s) => (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCapturingSignatory(s)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white hover:opacity-90"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <PenTool className="h-3 w-3" />
                          {s.hasSignature ? 'Cambiar Firma' : 'Cargar Firma'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditSignatoryForm(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          title="Editar datos"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        {s.hasSignature && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteSignatoryImage(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            title="Retirar imagen de firma"
                          >
                            Quitar PNG
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteSignatory(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                          title="Eliminar firmante"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </div>
        )}
      </div>

      {/* Modal captura firma de usuario */}
      <SignatureCaptureModal
        open={Boolean(capturingStaff)}
        token={token}
        personName={capturingStaff?.fullName ?? ''}
        initialTitle={capturingStaff?.signatureTitle}
        initialSubtitle={capturingStaff?.signatureSubtitle}
        existingFileId={capturingStaff?.signatureFileId}
        modalTitle="Configurar Firma del Funcionario"
        onClose={() => setCapturingStaff(null)}
        onSave={handleSaveStaffSignature}
      />

      {/* Modal captura firma de firmante adicional */}
      <SignatureCaptureModal
        open={Boolean(capturingSignatory)}
        token={token}
        personName={capturingSignatory?.fullName ?? ''}
        initialTitle={capturingSignatory?.roleTitle}
        initialSubtitle={capturingSignatory?.subtitle}
        existingFileId={capturingSignatory?.signatureFileId}
        showMetadataFields={false}
        modalTitle="Cargar Firma del Firmante Adicional"
        onClose={() => setCapturingSignatory(null)}
        onSave={handleSaveSignatoryImage}
      />
    </div>
  );
}
