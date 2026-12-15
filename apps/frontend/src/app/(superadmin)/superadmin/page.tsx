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

          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="px-4 py-3">Colegio</th>
                  <th className="px-4 py-3">Subdominio / BD</th>
                  <th className="px-4 py-3">Preset</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {tenants.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-white">{t.name}</p>
                      <p className="text-slate-400">{t.contactEmail}</p>
                    </td>
                    <td className="px-4 py-3 font-mono">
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
                    </td>
                    <td className="px-4 py-3">{t.normativePreset}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold ${
                          t.status === 'ACTIVE'
                            ? 'bg-emerald-950 text-emerald-300'
                            : 'bg-amber-950 text-amber-300'
                        }`}
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleStatus(t)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-3 py-1 text-xs font-medium hover:bg-slate-800"
                      >
                        <Power className="h-3.5 w-3.5" />
                        {t.status === 'ACTIVE' ? 'Suspender' : 'Activar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map((m) => (
            <div key={m.id} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-blue-400">{m.code}</span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">{m.minPlan}</span>
              </div>
              <p className="mt-2 font-semibold text-white">{m.name}</p>
              <p className="mt-1 text-xs text-slate-400">
                Categoría: {m.category} {m.isCore ? '· Core' : ''}
              </p>
            </div>
          ))}
        </div>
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
        <div className="space-y-4">
          {migrations.map((run) => (
            <div key={run.id} className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-xs text-blue-400">{run.targetVersion}</p>
                  <p className="text-xs text-slate-400">
                    {new Date(run.startedAt).toLocaleString()} · {run.successCount}/{run.totalTenants} exitosos
                  </p>
                </div>
                <span className="rounded-full bg-emerald-950 px-3 py-1 text-xs font-semibold text-emerald-300">
                  {run.status}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {run.tenantResults.map((r) => (
                  <span key={r.id} className="rounded bg-slate-800 px-2.5 py-1 font-mono text-xs">
                    {r.tenant.dbName}: {r.status} ({r.durationMs ?? 0}ms)
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </AccordionSidebarShell>
  );
}
