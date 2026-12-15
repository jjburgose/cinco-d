'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Building2, Database, FileCode2, Layers, LogOut, Plus, ShieldCheck } from 'lucide-react';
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

export default function SuperAdminConsolePage() {
  const router = useRouter();
  const { superAdminToken, superAdmin, setSuperAdminSession, clearSuperAdminSession } =
    useAuthStore();

  const [tab, setTab] = useState<'TENANTS' | 'MODULES' | 'TEMPLATES' | 'MIGRATIONS'>('TENANTS');
  const [tenants, setTenants] = useState<TenantItem[]>([]);
  const [modules, setModules] = useState<GlobalModuleItem[]>([]);
  const [templates, setTemplates] = useState<TemplatePkgItem[]>([]);
  const [migrations, setMigrations] = useState<MigrationRunItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [newTenant, setNewTenant] = useState({
    slug: '',
    name: '',
    normativePreset: 'COLOMBIA_MEN',
    calendarType: 'CALENDAR_A',
    adminEmail: '',
    adminFirstName: 'Administrador',
    adminLastName: 'Principal',
  });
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
        setErrorMsg(err instanceof Error ? err.message : 'Error cargando consola.');
      } finally {
        setLoading(false);
      }
    }
    void init();
  }, [superAdminToken, setSuperAdminSession, loadData, router]);

  async function handleProvision(e: FormEvent) {
    e.preventDefault();
    if (!superAdminToken) return;
    setCreating(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await apiFetch('/api/superadmin/tenants', {
        method: 'POST',
        token: superAdminToken,
        body: newTenant,
      });
      setStatusMsg(`Colegio "${newTenant.name}" aprovisionado en BD db_cincod_${newTenant.slug}.`);
      setNewTenant({
        slug: '',
        name: '',
        normativePreset: 'COLOMBIA_MEN',
        calendarType: 'CALENDAR_A',
        adminEmail: '',
        adminFirstName: 'Administrador',
        adminLastName: 'Principal',
      });
      await loadData(superAdminToken);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error aprovisionando colegio.');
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
      setStatusMsg(`Estado de ${tenant.slug} actualizado a ${nextStatus}.`);
      await loadData(superAdminToken);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando estado.');
    }
  }

  async function handleLogout() {
    await apiFetch('/api/superadmin/auth/logout', { method: 'POST' }).catch(() => {});
    clearSuperAdminSession();
    router.push('/superadmin-login');
  }

  if (loading) {
    return <div className="p-10 text-center text-sm text-slate-500">Cargando consola SuperAdmin...</div>;
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-6 w-6 text-blue-400" />
            <div>
              <h1 className="text-base font-bold">CINCO D (5D) — Consola SuperAdmin SaaS</h1>
              <p className="text-xs text-slate-400">
                {superAdmin?.email} · BD Maestra: db_cincod (sin acceso a notas escolares)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-800"
          >
            <LogOut className="h-4 w-4" />
            Salir
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-8">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'TENANTS', label: `Colegios (${tenants.length})`, icon: Building2 },
            { id: 'MODULES', label: `Módulos Globales (${modules.length})`, icon: Layers },
            { id: 'TEMPLATES', label: `Paquetes PDF (${templates.length})`, icon: FileCode2 },
            { id: 'MIGRATIONS', label: `Migraciones (${migrations.length})`, icon: Database },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                tab === item.id
                  ? 'bg-blue-600 text-white'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div className="mt-4 rounded-lg border border-emerald-700/50 bg-emerald-950/60 p-3 text-xs text-emerald-200">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="mt-4 rounded-lg border border-red-700/50 bg-red-950/60 p-3 text-xs text-red-200">
            {errorMsg}
          </div>
        )}

        {tab === 'TENANTS' && (
          <div className="mt-6 space-y-6">
            <form
              onSubmit={handleProvision}
              className="rounded-2xl border border-slate-800 bg-slate-900 p-6"
            >
              <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                <Plus className="h-4 w-4 text-blue-400" />
                Aprovisionar Nuevo Colegio (BD Independiente db_cincod_&#123;slug&#125;)
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <input
                  required
                  placeholder="slug (ej. sanmartin)"
                  value={newTenant.slug}
                  onChange={(e) => setNewTenant({ ...newTenant, slug: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Nombre oficial del colegio"
                  value={newTenant.name}
                  onChange={(e) => setNewTenant({ ...newTenant, name: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                />
                <input
                  required
                  type="email"
                  placeholder="Correo del SCHOOL_ADMIN inicial"
                  value={newTenant.adminEmail}
                  onChange={(e) => setNewTenant({ ...newTenant, adminEmail: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                />
                <select
                  value={newTenant.normativePreset}
                  onChange={(e) => setNewTenant({ ...newTenant, normativePreset: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="COLOMBIA_MEN">Preset Colombia MEN (1290 / SIMAT / SIMPADE)</option>
                  <option value="GENERIC_LATAM">Preset Genérico LATAM (0-100)</option>
                  <option value="CUSTOM">Personalizado</option>
                </select>
                <select
                  value={newTenant.calendarType}
                  onChange={(e) => setNewTenant({ ...newTenant, calendarType: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="CALENDAR_A">Calendario A</option>
                  <option value="CALENDAR_B">Calendario B</option>
                  <option value="CUSTOM">Calendario Personalizado</option>
                </select>
                <button
                  disabled={creating}
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {creating ? 'Aprovisionando BD...' : 'Crear y Aprovisionar Colegio'}
                </button>
              </div>
            </form>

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
                          className="text-blue-400 hover:underline"
                        >
                          {t.subdomain}.localhost:3100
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
                          className="rounded-md border border-slate-700 px-3 py-1 text-xs font-medium hover:bg-slate-800"
                        >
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

        {tab === 'MODULES' && (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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

        {tab === 'TEMPLATES' && (
          <div className="mt-6 grid gap-4 md:grid-cols-3">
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

        {tab === 'MIGRATIONS' && (
          <div className="mt-6 space-y-4">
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
      </div>
    </div>
  );
}
