'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Blocks,
  Building2,
  Calendar,
  Database,
  ExternalLink,
  FileCode2,
  Layers,
  LogOut,
  Mail,
  PlusCircle,
  Power,
  Scale,
  School,
  Server,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import {
  AccordionSidebarShell,
  type SidebarAccordionGroup,
} from '@/components/layout/accordion-sidebar-shell';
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
import { useAuthStore, type SuperAdminSessionUser } from '@/stores/auth.store';

interface TenantItem {
  id: string;
  slug: string;
  name: string;
  subdomain: string;
  dbName: string;
  normativePreset: string;
  calendarType: string;
  status: string;
  subscriptionPlan: string;
  contactEmail?: string | null;
}

interface GlobalModuleItem {
  id: string;
  code: string;
  name: string;
  category: string;
  minPlan: string;
  isCore: boolean;
}

interface TemplatePkgItem {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  minPlan: string;
  isDefault: boolean;
  items: Array<{ id: string; category: string; name: string }>;
}

interface MigrationRunItem {
  id: string;
  targetVersion: string;
  status: string;
  totalTenants: number;
  successCount: number;
  failureCount: number;
  startedAt: string;
  tenantResults: Array<{
    id: string;
    status: string;
    durationMs?: number | null;
    tenant: { slug: string; dbName: string };
  }>;
}

type SuperAdminSection = 'TENANTS' | 'PROVISION' | 'MODULES' | 'TEMPLATES' | 'MIGRATIONS';

export default function SuperAdminConsolePage() {
  const router = useRouter();
  const toast = useToast();
  const { superAdminToken, superAdmin, setSuperAdminSession, clearSuperAdminSession } =
    useAuthStore();

  const [section, setSection] = useState<SuperAdminSection>('TENANTS');
  const [provTab, setProvTab] = useState<'IDENTITY' | 'NORMATIVE' | 'ADMIN'>('IDENTITY');
  const [tenants, setTenants] = useState<TenantItem[]>([]);
  const [modules, setModules] = useState<GlobalModuleItem[]>([]);
  const [templates, setTemplates] = useState<TemplatePkgItem[]>([]);
  const [migrations, setMigrations] = useState<MigrationRunItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [newTenant, setNewTenant] = useState({
    slug: '',
    name: '',
    normativePreset: 'COLOMBIA_MEN',
    calendarType: 'CALENDAR_A',
    countryCode: 'CO',
    currencyCode: 'COP',
    timezone: 'America/Bogota',
    adminEmail: '',
    adminFirstName: 'Administrador',
    adminLastName: 'Principal',
  });
  const [provErrors, setProvErrors] = useState<FieldErrors>({});
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async (token: string) => {
    const [t, m, tp, mig] = await Promise.all([
      apiFetch<TenantItem[]>('/api/superadmin/tenants', { token }),
      apiFetch<GlobalModuleItem[]>('/api/superadmin/modules', { token }),
      apiFetch<TemplatePkgItem[]>('/api/superadmin/templates', { token }),
      apiFetch<MigrationRunItem[]>('/api/superadmin/migrations', { token }),
    ]);
    setTenants(t);
    setModules(m);
    setTemplates(tp);
    setMigrations(mig);
  }, []);

  useEffect(() => {
    async function init() {
      let token = superAdminToken;
      if (!token) {
        try {
          const refreshed = await apiFetch<{
            accessToken: string;
            superAdmin: SuperAdminSessionUser;
          }>('/api/superadmin/auth/refresh', { method: 'POST' });
          setSuperAdminSession(refreshed.accessToken, refreshed.superAdmin);
          token = refreshed.accessToken;
        } catch {
          router.push('/superadmin-login');
          return;
        }
      }
      try {
        await loadData(token);
      } catch (err) {
        toast.error(
          'Error cargando consola SuperAdmin',
          err instanceof Error ? err.message : '',
        );
      } finally {
        setLoading(false);
      }
    }
    void init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [superAdminToken, setSuperAdminSession, loadData, router]);

  async function handleProvision(e: FormEvent) {
    e.preventDefault();
    if (!superAdminToken) return;

    const errs: FieldErrors = {};
    if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(newTenant.slug.trim().toLowerCase())) {
      errs.slug = 'El slug debe tener 3–50 caracteres alfanuméricos en minúscula o guiones.';
    }
    if (newTenant.name.trim().length < 3) {
      errs.name = 'El nombre del colegio debe tener al menos 3 caracteres.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newTenant.adminEmail.trim())) {
      errs.adminEmail = 'Ingresa un correo electrónico válido para el administrador.';
    }
    if (newTenant.adminFirstName.trim().length < 2) {
      errs.adminFirstName = 'Mínimo 2 caracteres.';
    }
    if (newTenant.adminLastName.trim().length < 2) {
      errs.adminLastName = 'Mínimo 2 caracteres.';
    }

    if (Object.keys(errs).length > 0) {
      setProvErrors(errs);
      if (errs.slug || errs.name) setProvTab('IDENTITY');
      else setProvTab('ADMIN');
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de aprovisionar.');
      return;
    }

    setProvErrors({});
    setCreating(true);
    try {
      await apiFetch('/api/superadmin/tenants', {
        method: 'POST',
        token: superAdminToken,
        body: newTenant,
      });
      toast.success(
        'Colegio aprovisionado',
        `BD aislada db_cincod_${newTenant.slug.replace(/-/g, '_')} creada y activa.`,
      );
      setNewTenant({
        slug: '',
        name: '',
        normativePreset: 'COLOMBIA_MEN',
        calendarType: 'CALENDAR_A',
        countryCode: 'CO',
        currencyCode: 'COP',
        timezone: 'America/Bogota',
        adminEmail: '',
        adminFirstName: 'Administrador',
        adminLastName: 'Principal',
      });
      await loadData(superAdminToken);
      setSection('TENANTS');
    } catch (err) {
      const serverErrs = extractFieldErrors(err);
      setProvErrors(serverErrs);
      toast.error(
        'Error aprovisionando colegio',
        err instanceof Error ? err.message : 'Verifica los datos ingresados.',
      );
    } finally {
      setCreating(false);
    }
  }

  async function toggleStatus(tenant: TenantItem) {
    if (!superAdminToken) return;
    const nextStatus = tenant.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await apiFetch(`/api/superadmin/tenants/${tenant.id}/status`, {
        method: 'PATCH',
        token: superAdminToken,
        body: { status: nextStatus },
      });
      await loadData(superAdminToken);
      toast.success(
        `Colegio ${nextStatus === 'ACTIVE' ? 'activado' : 'suspendido'}`,
        `${tenant.name} (${tenant.dbName})`,
      );
    } catch (err) {
      toast.error('Error actualizando estado', err instanceof Error ? err.message : '');
    }
  }

  async function handleLogout() {
    await apiFetch('/api/superadmin/auth/logout', { method: 'POST' }).catch(() => {});
    clearSuperAdminSession();
    toast.info('Sesión SuperAdmin cerrada');
    router.push('/superadmin-login');
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-800 border-t-blue-500" />
      </div>
    );
  }

  const sidebarGroups: SidebarAccordionGroup[] = [
    {
      id: 'tenancy',
      label: 'Gestión Multi-Tenant',
      icon: Building2,
      defaultOpen: true,
      items: [
        { id: 'TENANTS', label: 'Colegios e Instancias', icon: School, badgeCount: tenants.length },
        { id: 'PROVISION', label: 'Aprovisionar Colegio', icon: PlusCircle },
      ],
    },
    {
      id: 'catalogs',
      label: 'Catálogos Globales',
      icon: Layers,
      defaultOpen: true,
      items: [
        { id: 'MODULES', label: 'Módulos de Plataforma', icon: Blocks, badgeCount: modules.length },
        { id: 'TEMPLATES', label: 'Paquetes de Plantillas PDF', icon: FileCode2, badgeCount: templates.length },
      ],
    },
    {
      id: 'ops',
      label: 'Operación Técnica',
      icon: Server,
      defaultOpen: true,
      items: [
        { id: 'MIGRATIONS', label: 'Historial de Migraciones', icon: Database, badgeCount: migrations.length },
      ],
    },
  ];

  return (
    <AccordionSidebarShell
      theme="dark"
      brandTitle="CINCO D — SuperAdmin"
      brandSubtitle={`${superAdmin?.email ?? ''} · db_cincod`}
      brandBadge="SA"
      groups={sidebarGroups}
      activeItemId={section}
      onSelectItem={(id) => setSection(id as SuperAdminSection)}
      headerActions={
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
        >
          <LogOut className="h-3.5 w-3.5" />
          Salir
        </button>
      }
    >
      {section === 'TENANTS' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-lg font-bold text-white">
                <ShieldCheck className="h-5 w-5 text-blue-400" />
                Colegios e Instancias Independientes
              </h1>
              <p className="text-xs text-slate-400">
                Nivel plataforma SaaS (sin acceso a notas ni operación académica escolar).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSection('PROVISION')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              <PlusCircle className="h-4 w-4" />
              Nuevo Colegio
            </button>
          </div>

          <DataTable
            dark
            title="Colegios e Instancias Multi-Tenant"
            exportFilename="colegios_cincod"
            schoolName="CINCO D SaaS"
            data={tenants}
            getRowKey={(t) => t.id}
            defaultPageSize={10}
            searchPlaceholder="Buscar por colegio, subdominio, BD o preset..."
            emptyMessage="No hay colegios registrados."
            columns={[
              {
                key: 'school',
                header: 'Colegio',
                render: (t) => (
                  <div>
                    <p className="font-semibold text-white">{t.name}</p>
                    <p className="text-slate-400">{t.contactEmail}</p>
                  </div>
                ),
                exportValue: (t) => `${t.name} (${t.contactEmail ?? ''})`,
              },
              {
                key: 'db',
                header: 'Subdominio / BD',
                render: (t) => (
                  <div className="font-mono">
                    <a
                      href={`http://${t.subdomain}.localhost:3100/`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                    >
                      {t.subdomain}.localhost:3100
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <p className="text-slate-500">{t.dbName}</p>
                  </div>
                ),
                exportValue: (t) => `${t.subdomain} | ${t.dbName}`,
              },
              {
                key: 'preset',
                header: 'Preset',
                render: (t) => t.normativePreset,
                exportValue: (t) => t.normativePreset,
              },
              {
                key: 'status',
                header: 'Estado',
                render: (t) => (
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-semibold ${
                      t.status === 'ACTIVE'
                        ? 'bg-emerald-950 text-emerald-300'
                        : 'bg-amber-950 text-amber-300'
                    }`}
                  >
                    {t.status}
                  </span>
                ),
                exportValue: (t) => t.status,
              },
              {
                key: 'actions',
                header: 'Acciones',
                excludeFromExport: true,
                render: (t) => (
                  <button
                    type="button"
                    onClick={() => toggleStatus(t)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-3 py-1 text-xs font-medium hover:bg-slate-800"
                  >
                    <Power className="h-3.5 w-3.5" />
                    {t.status === 'ACTIVE' ? 'Suspender' : 'Activar'}
                  </button>
                ),
              },
            ]}
          />
        </div>
      )}

      {section === 'PROVISION' && (
        <form
          noValidate
          onSubmit={handleProvision}
          className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-bold text-white">Aprovisionar Nuevo Colegio</h1>
              <p className="text-xs text-slate-400">
                Crea automáticamente la BD independiente <code>db_cincod_&#123;slug&#125;</code> y siembra el preset normativo.
              </p>
            </div>
            <button
              disabled={creating}
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <PlusCircle className="h-4 w-4" />
              {creating ? 'Aprovisionando BD...' : 'Crear y Aprovisionar'}
            </button>
          </div>

          <FormTabs
            dark
            activeTab={provTab}
            onChange={(id) => setProvTab(id as typeof provTab)}
            tabs={[
              {
                id: 'IDENTITY',
                label: 'Identificación y Subdominio',
                icon: Building2,
                hasError: Boolean(provErrors.slug || provErrors.name),
              },
              {
                id: 'NORMATIVE',
                label: 'Normativa y Calendario',
                icon: Scale,
              },
              {
                id: 'ADMIN',
                label: 'Administrador Inicial',
                icon: UserCog,
                hasError: Boolean(
                  provErrors.adminEmail || provErrors.adminFirstName || provErrors.adminLastName,
                ),
              },
            ]}
          />

          {provTab === 'IDENTITY' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                dark
                label="Slug / Subdominio"
                required
                error={provErrors.slug}
                hint="Solo minúsculas, números y guiones (ej. sanmartin → db_cincod_sanmartin)."
              >
                <input
                  placeholder="sanmartin"
                  value={newTenant.slug}
                  onChange={(e) => {
                    setNewTenant({ ...newTenant, slug: e.target.value.toLowerCase() });
                    setProvErrors((p) => ({ ...p, slug: '' }));
                  }}
                  className={fieldInputClass(Boolean(provErrors.slug), true)}
                />
              </FormField>

              <FormField dark label="Nombre Oficial del Colegio" required error={provErrors.name}>
                <input
                  placeholder="Colegio San Martín"
                  value={newTenant.name}
                  onChange={(e) => {
                    setNewTenant({ ...newTenant, name: e.target.value });
                    setProvErrors((p) => ({ ...p, name: '' }));
                  }}
                  className={fieldInputClass(Boolean(provErrors.name), true)}
                />
              </FormField>
            </div>
          )}

          {provTab === 'NORMATIVE' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField dark label="Preset Normativo Inicial" icon={Scale}>
                <select
                  value={newTenant.normativePreset}
                  onChange={(e) => setNewTenant({ ...newTenant, normativePreset: e.target.value })}
                  className={fieldInputClass(false, true)}
                >
                  <option value="COLOMBIA_MEN">Colombia MEN (Decreto 1290 / SIMAT / SIMPADE)</option>
                  <option value="GENERIC_LATAM">Genérico LATAM (Escala 0–100)</option>
                  <option value="CUSTOM">Personalizado</option>
                </select>
              </FormField>

              <FormField dark label="Calendario Académico" icon={Calendar}>
                <select
                  value={newTenant.calendarType}
                  onChange={(e) => setNewTenant({ ...newTenant, calendarType: e.target.value })}
                  className={fieldInputClass(false, true)}
                >
                  <option value="CALENDAR_A">Calendario A</option>
                  <option value="CALENDAR_B">Calendario B</option>
                  <option value="CUSTOM">Personalizado</option>
                </select>
              </FormField>

              <FormField dark label="Moneda (ISO 4217)">
                <input
                  value={newTenant.currencyCode}
                  onChange={(e) => setNewTenant({ ...newTenant, currencyCode: e.target.value.toUpperCase() })}
                  className={fieldInputClass(false, true)}
                />
              </FormField>

              <FormField dark label="Zona Horaria">
                <input
                  value={newTenant.timezone}
                  onChange={(e) => setNewTenant({ ...newTenant, timezone: e.target.value })}
                  className={fieldInputClass(false, true)}
                />
              </FormField>
            </div>
          )}

          {provTab === 'ADMIN' && (
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                dark
                label="Correo del SCHOOL_ADMIN"
                required
                icon={Mail}
                error={provErrors.adminEmail}
              >
                <input
                  type="email"
                  placeholder="rector@colegio.edu.co"
                  value={newTenant.adminEmail}
                  onChange={(e) => {
                    setNewTenant({ ...newTenant, adminEmail: e.target.value });
                    setProvErrors((p) => ({ ...p, adminEmail: '' }));
                  }}
                  className={fieldInputClass(Boolean(provErrors.adminEmail), true)}
                />
              </FormField>

              <FormField dark label="Nombres" required error={provErrors.adminFirstName}>
                <input
                  value={newTenant.adminFirstName}
                  onChange={(e) => {
                    setNewTenant({ ...newTenant, adminFirstName: e.target.value });
                    setProvErrors((p) => ({ ...p, adminFirstName: '' }));
                  }}
                  className={fieldInputClass(Boolean(provErrors.adminFirstName), true)}
                />
              </FormField>

              <FormField dark label="Apellidos" required error={provErrors.adminLastName}>
                <input
                  value={newTenant.adminLastName}
                  onChange={(e) => {
                    setNewTenant({ ...newTenant, adminLastName: e.target.value });
                    setProvErrors((p) => ({ ...p, adminLastName: '' }));
                  }}
                  className={fieldInputClass(Boolean(provErrors.adminLastName), true)}
                />
              </FormField>
            </div>
          )}
        </form>
      )}

      {section === 'MODULES' && (
        <DataTable
          dark
          title="Catálogo Global de Módulos"
          exportFilename="modulos_globales"
          schoolName="CINCO D SaaS"
          data={modules}
          getRowKey={(m) => m.id}
          defaultPageSize={10}
          searchPlaceholder="Buscar por código, nombre, categoría o plan..."
          columns={[
            {
              key: 'code',
              header: 'Código',
              render: (m) => <span className="font-mono text-blue-400">{m.code}</span>,
              exportValue: (m) => m.code,
            },
            {
              key: 'name',
              header: 'Nombre',
              render: (m) => <span className="font-semibold text-white">{m.name}</span>,
              exportValue: (m) => m.name,
            },
            {
              key: 'category',
              header: 'Categoría',
              render: (m) => m.category,
              exportValue: (m) => m.category,
            },
            {
              key: 'minPlan',
              header: 'Plan Mínimo',
              render: (m) => <span className="rounded bg-slate-800 px-2 py-0.5">{m.minPlan}</span>,
              exportValue: (m) => m.minPlan,
            },
            {
              key: 'core',
              header: 'Core',
              render: (m) => (m.isCore ? 'Sí' : 'Opcional'),
              exportValue: (m) => (m.isCore ? 'Sí' : 'Opcional'),
            },
          ]}
        />
      )}

      {section === 'TEMPLATES' && (
        <div className="grid gap-4 md:grid-cols-3">
          {templates.map((pkg) => (
            <div key={pkg.id} className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-blue-400">{pkg.code}</span>
                {pkg.isDefault && (
                  <span className="rounded-full bg-emerald-950 px-2 py-0.5 text-xs text-emerald-300">
                    Predeterminado
                  </span>
                )}
              </div>
              <h3 className="mt-2 font-bold text-white">{pkg.name}</h3>
              <p className="mt-1 text-xs text-slate-400">{pkg.description}</p>
              <ul className="mt-3 space-y-1 border-t border-slate-800 pt-3 text-xs text-slate-300">
                {pkg.items.map((it) => (
                  <li key={it.id}>• {it.name}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {section === 'MIGRATIONS' && (
        <DataTable
          dark
          title="Historial de Migraciones Multi-Tenant"
          exportFilename="migraciones_cincod"
          schoolName="CINCO D SaaS"
          data={migrations}
          getRowKey={(r) => r.id}
          defaultPageSize={10}
          searchPlaceholder="Buscar por versión, estado o BD..."
          emptyMessage="No hay ejecuciones de migración registradas."
          columns={[
            {
              key: 'version',
              header: 'Versión',
              render: (r) => <span className="font-mono text-blue-400">{r.targetVersion}</span>,
              exportValue: (r) => r.targetVersion,
            },
            {
              key: 'date',
              header: 'Fecha',
              render: (r) => new Date(r.startedAt).toLocaleString(),
              exportValue: (r) => new Date(r.startedAt).toISOString(),
            },
            {
              key: 'summary',
              header: 'Colegios',
              render: (r) => `${r.successCount}/${r.totalTenants} exitosos`,
              exportValue: (r) => `${r.successCount}/${r.totalTenants}`,
            },
            {
              key: 'status',
              header: 'Estado',
              render: (r) => (
                <span className="rounded-full bg-emerald-950 px-2.5 py-0.5 font-semibold text-emerald-300">
                  {r.status}
                </span>
              ),
              exportValue: (r) => r.status,
            },
            {
              key: 'details',
              header: 'Detalle BDs',
              render: (r) => (
                <div className="flex flex-wrap gap-1.5">
                  {r.tenantResults.map((res) => (
                    <span key={res.id} className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px]">
                      {res.tenant.dbName}: {res.status} ({res.durationMs ?? 0}ms)
                    </span>
                  ))}
                </div>
              ),
              exportValue: (r) =>
                r.tenantResults.map((x) => `${x.tenant.dbName}:${x.status}(${x.durationMs ?? 0}ms)`).join('; '),
            },
          ]}
        />
      )}
    </AccordionSidebarShell>
  );
}
