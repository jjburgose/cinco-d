'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Globe,
  Layers,
  Lock,
  LogOut,
  Palette,
  Users,
  XCircle,
} from 'lucide-react';
import { applyBrandCssVariables, useBrand } from '@/components/branding/brand-provider';
import { HeroBannerAdminEditor } from '@/components/landing/hero-banner-admin-editor';
import type { HeroCarouselConfig } from '@/components/landing/hero-carousel';
import { apiFetch } from '@/lib/api';
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';

interface SchoolConfigModel {
  officialName: string;
  shortName: string;
  slogan: string | null;
  daneCode: string | null;
  nit: string | null;
  approvalResolution: string | null;
  icfesCode: string | null;
  calendarType: string;
  currencyCode: string;
  timezone: string;
  brandPrimaryHex: string;
  brandSecondaryHex: string;
  brandAccentHex: string;
  brandHeaderBgHex: string;
  brandHeaderTextHex: string;
  rectorName: string | null;
  secretaryName: string | null;
  address: string | null;
  cityName: string | null;
  phone: string | null;
  publicEmail: string | null;
  logoFileId: string | null;
}

interface AccessConfigModel {
  allowPublicRegistration: boolean;
  allowedSelfRegisterRoles: string[];
  approvalMode: 'MANUAL_REVIEW' | 'EMAIL_OTP_AUTO';
  allowPasswordLogin: boolean;
  allowEmailOtpLogin: boolean;
  otpExpiryMinutes: number;
  otpMaxAttempts: number;
  requireHabeasDataConsent: boolean;
}

interface TenantModuleItem {
  id: string;
  moduleCode: string;
  name: string;
  isEnabled: boolean;
  allowedByPlan: boolean;
  category: string;
}

interface LandingModuleItem {
  id: string;
  moduleKey: string;
  title: string;
  subtitle: string | null;
  isEnabled: boolean;
  sortOrder: number;
  configJson: Record<string, unknown>;
}

interface AdminUserItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  hasPassword: boolean;
  roles: Array<{ code: string; name: string }>;
}

interface RegistrationItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  requestedRoleCode: string;
  status: string;
  createdAt: string;
}

interface PostItem {
  id: string;
  postType: string;
  title: string;
  summary: string | null;
  isPublished: boolean;
}

interface MemoryItem {
  id: string;
  year: number;
  category: string;
  title: string;
  promotionLabel: string | null;
}

interface PqrsItem {
  id: string;
  radicado: string;
  pqrsType: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  message: string;
  status: string;
}

export default function SchoolAdminDashboardPage() {
  const router = useRouter();
  const { refreshBootstrap } = useBrand();
  const { tenantToken, tenantUser, setTenantSession, clearTenantSession } = useAuthStore();

  const [tab, setTab] = useState<'BRANDING' | 'MODULES' | 'LANDING' | 'ACCESS' | 'USERS'>('BRANDING');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [schoolConfig, setSchoolConfig] = useState<SchoolConfigModel | null>(null);
  const [accessConfig, setAccessConfig] = useState<AccessConfigModel | null>(null);
  const [modules, setModules] = useState<TenantModuleItem[]>([]);
  const [landingModules, setLandingModules] = useState<LandingModuleItem[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [pqrsList, setPqrsList] = useState<PqrsItem[]>([]);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [registrations, setRegistrations] = useState<RegistrationItem[]>([]);

  const [newUser, setNewUser] = useState({
    email: '',
    firstName: '',
    lastName: '',
    roleCode: 'TEACHER',
    password: '',
  });
  const [newPost, setNewPost] = useState({
    postType: 'NEWS',
    title: '',
    summary: '',
    bodyHtml: '',
  });
  const [newMemory, setNewMemory] = useState({
    year: new Date().getFullYear(),
    category: 'CULTURAL',
    title: '',
    promotionLabel: '',
    description: '',
  });

  const loadAll = useCallback(async (token: string) => {
    const [cfg, acc, mods, lMods, lPosts, lMems, lPqrs, uList, regs] = await Promise.all([
      apiFetch<SchoolConfigModel>('/api/admin/school-config', { token }),
      apiFetch<AccessConfigModel>('/api/admin/access-config', { token }),
      apiFetch<TenantModuleItem[]>('/api/admin/modules', { token }),
      apiFetch<LandingModuleItem[]>('/api/admin/landing/modules', { token }),
      apiFetch<PostItem[]>('/api/admin/landing/posts', { token }),
      apiFetch<MemoryItem[]>('/api/admin/landing/memories', { token }),
      apiFetch<PqrsItem[]>('/api/admin/landing/pqrs', { token }),
      apiFetch<AdminUserItem[]>('/api/admin/users', { token }),
      apiFetch<RegistrationItem[]>('/api/admin/registrations', { token }),
    ]);
    setSchoolConfig(cfg);
    setAccessConfig(acc);
    setModules(mods);
    setLandingModules(lMods);
    setPosts(lPosts);
    setMemories(lMems);
    setPqrsList(lPqrs);
    setUsers(uList);
    setRegistrations(regs);
  }, []);

  useEffect(() => {
    async function init() {
      let token = tenantToken;
      if (!token) {
        try {
          const refreshed = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
            '/api/auth/refresh',
            { method: 'POST' },
          );
          setTenantSession(refreshed.accessToken, refreshed.user);
          token = refreshed.accessToken;
        } catch {
          router.push('/login');
          return;
        }
      }
      try {
        await loadAll(token);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error cargando panel de administración.');
      } finally {
        setLoading(false);
      }
    }
    void init();
  }, [tenantToken, setTenantSession, loadAll, router]);

  function flash(msg: string) {
    setError(null);
    setNotice(msg);
  }

  async function saveSchoolConfig(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken || !schoolConfig) return;
    try {
      const updated = await apiFetch<SchoolConfigModel>('/api/admin/school-config', {
        method: 'PATCH',
        token: tenantToken,
        body: {
          officialName: schoolConfig.officialName,
          shortName: schoolConfig.shortName,
          slogan: schoolConfig.slogan || null,
          daneCode: schoolConfig.daneCode || null,
          nit: schoolConfig.nit || null,
          approvalResolution: schoolConfig.approvalResolution || null,
          icfesCode: schoolConfig.icfesCode || null,
          calendarType: schoolConfig.calendarType,
          currencyCode: schoolConfig.currencyCode,
          timezone: schoolConfig.timezone,
          brandPrimaryHex: schoolConfig.brandPrimaryHex,
          brandSecondaryHex: schoolConfig.brandSecondaryHex,
          brandAccentHex: schoolConfig.brandAccentHex,
          brandHeaderBgHex: schoolConfig.brandHeaderBgHex,
          brandHeaderTextHex: schoolConfig.brandHeaderTextHex,
          rectorName: schoolConfig.rectorName || null,
          secretaryName: schoolConfig.secretaryName || null,
          address: schoolConfig.address || null,
          cityName: schoolConfig.cityName || null,
          phone: schoolConfig.phone || null,
          publicEmail: schoolConfig.publicEmail || null,
        },
      });
      setSchoolConfig(updated);
      applyBrandCssVariables({
        ...updated,
        id: '',
        normativePresetCode: 'COLOMBIA_MEN',
      });
      await refreshBootstrap();
      flash('Identidad White-Label y colores CSS actualizados en vivo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar configuración.');
    }
  }

  async function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !tenantToken) return;
    const formData = new FormData();
    formData.append('file', file);
    try {
      const uploaded = await apiFetch<{ id: string }>('/api/admin/files/upload?category=branding&visibility=PUBLIC', {
        method: 'POST',
        token: tenantToken,
        body: formData,
        isFormData: true,
      });
      await apiFetch('/api/admin/school-config', {
        method: 'PATCH',
        token: tenantToken,
        body: { logoFileId: uploaded.id },
      });
      await refreshBootstrap();
      flash('Escudo institucional cargado (validado con magic bytes) y aplicado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir escudo.');
    }
  }

  async function toggleModuleFlag(mod: TenantModuleItem) {
    if (!tenantToken) return;
    try {
      await apiFetch(`/api/admin/modules/${mod.moduleCode}`, {
        method: 'PATCH',
        token: tenantToken,
        body: { isEnabled: !mod.isEnabled },
      });
      await loadAll(tenantToken);
      await refreshBootstrap();
      flash(`Módulo "${mod.name}" ${!mod.isEnabled ? 'activado' : 'desactivado'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cambiar módulo.');
    }
  }

  async function updateLandingSection(sec: LandingModuleItem, patch: Partial<LandingModuleItem>) {
    if (!tenantToken) return;
    try {
      await apiFetch(`/api/admin/landing/modules/${sec.moduleKey}`, {
        method: 'PATCH',
        token: tenantToken,
        body: patch,
      });
      await loadAll(tenantToken);
      await refreshBootstrap();
      flash(`Sección "${sec.moduleKey}" actualizada en la página inicial.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error actualizando sección.');
    }
  }

  async function createLandingPost(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken) return;
    try {
      await apiFetch('/api/admin/landing/posts', {
        method: 'POST',
        token: tenantToken,
        body: { ...newPost, isPublished: true },
      });
      setNewPost({ postType: 'NEWS', title: '', summary: '', bodyHtml: '' });
      await loadAll(tenantToken);
      await refreshBootstrap();
      flash('Publicación creada y visible en el portal público.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error creando publicación.');
    }
  }

  async function createLandingMemory(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken) return;
    try {
      await apiFetch('/api/admin/landing/memories', {
        method: 'POST',
        token: tenantToken,
        body: { ...newMemory, year: Number(newMemory.year), isPublished: true },
      });
      setNewMemory({
        year: new Date().getFullYear(),
        category: 'CULTURAL',
        title: '',
        promotionLabel: '',
        description: '',
      });
      await loadAll(tenantToken);
      await refreshBootstrap();
      flash('Memoria institucional registrada en el archivo histórico.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error registrando memoria.');
    }
  }

  async function saveAccessConfig(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken || !accessConfig) return;
    try {
      await apiFetch('/api/admin/access-config', {
        method: 'PATCH',
        token: tenantToken,
        body: accessConfig,
      });
      await refreshBootstrap();
      flash('Política de acceso y registro público guardada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error guardando política de acceso.');
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken) return;
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        token: tenantToken,
        body: {
          email: newUser.email,
          firstName: newUser.firstName,
          lastName: newUser.lastName,
          roleCodes: [newUser.roleCode],
          ...(newUser.password ? { password: newUser.password } : {}),
        },
      });
      setNewUser({ email: '', firstName: '', lastName: '', roleCode: 'TEACHER', password: '' });
      await loadAll(tenantToken);
      flash('Usuario creado correctamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error creando usuario.');
    }
  }

  async function handleRegistrationAction(id: string, action: 'approve' | 'reject') {
    if (!tenantToken) return;
    try {
      await apiFetch(`/api/admin/registrations/${id}/${action}`, {
        method: 'POST',
        token: tenantToken,
        body: action === 'reject' ? { reason: 'Rechazada por administración' } : {},
      });
      await loadAll(tenantToken);
      flash(action === 'approve' ? 'Solicitud aprobada y cuenta activada.' : 'Solicitud rechazada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error procesando solicitud.');
    }
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearTenantSession();
    router.push('/login');
  }

  if (loading) {
    return <div className="p-10 text-center text-sm text-slate-500">Cargando panel del colegio...</div>;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header
        className="border-b border-white/10 shadow-sm"
        style={{ backgroundColor: 'var(--brand-header-bg)', color: 'var(--brand-header-text)' }}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div>
            <p className="text-base font-bold">
              {schoolConfig?.officialName ?? 'Panel Administrador'}
            </p>
            <p className="text-xs opacity-80">
              {tenantUser?.email} · Roles: {tenantUser?.roles.join(', ')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="rounded-lg border border-white/30 px-3 py-1.5 text-xs font-medium hover:bg-white/10"
            >
              Ver Portal Público
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25"
            >
              <LogOut className="h-4 w-4" />
              Salir
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-8">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'BRANDING', label: 'White-Label y Colores', icon: Palette },
            { id: 'MODULES', label: 'Módulos (Flags)', icon: Layers },
            { id: 'LANDING', label: 'Página Inicial y PQRS', icon: Globe },
            { id: 'ACCESS', label: 'Registro Público', icon: Lock },
            { id: 'USERS', label: `Usuarios y Solicitudes (${registrations.filter((r) => r.status === 'PENDING').length})`, icon: Users },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id as typeof tab);
                setNotice(null);
                setError(null);
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                tab === item.id
                  ? 'text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
              style={tab === item.id ? { backgroundColor: 'var(--brand-primary)' } : undefined}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </button>
          ))}
        </div>

        {notice && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
            {notice}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        {/* TAB 1: WHITE-LABEL */}
        {tab === 'BRANDING' && schoolConfig && (
          <form onSubmit={saveSchoolConfig} className="mt-6 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold">Identidad Institucional y Colores CSS Dinámicos</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-semibold text-slate-700">
                Nombre Oficial
                <input
                  value={schoolConfig.officialName}
                  onChange={(e) => setSchoolConfig({ ...schoolConfig, officialName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Lema Institucional
                <input
                  value={schoolConfig.slogan ?? ''}
                  onChange={(e) => setSchoolConfig({ ...schoolConfig, slogan: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Código DANE (opcional)
                <input
                  value={schoolConfig.daneCode ?? ''}
                  onChange={(e) => setSchoolConfig({ ...schoolConfig, daneCode: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                NIT / Resolución / Rectoría (opcional)
                <input
                  placeholder="Nombre del Rector(a)"
                  value={schoolConfig.rectorName ?? ''}
                  onChange={(e) => setSchoolConfig({ ...schoolConfig, rectorName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>

            <div>
              <p className="text-xs font-bold uppercase text-slate-500">Variables CSS (--brand-*)</p>
              <div className="mt-3 grid gap-4 sm:grid-cols-5">
                {[
                  { key: 'brandPrimaryHex', label: 'Primario' },
                  { key: 'brandSecondaryHex', label: 'Secundario' },
                  { key: 'brandAccentHex', label: 'Acento' },
                  { key: 'brandHeaderBgHex', label: 'Header Fondo' },
                  { key: 'brandHeaderTextHex', label: 'Header Texto' },
                ].map((c) => (
                  <label key={c.key} className="flex flex-col gap-1 text-xs font-medium text-slate-700">
                    {c.label}
                    <div className="flex items-center gap-2 rounded-lg border border-slate-300 p-1.5">
                      <input
                        type="color"
                        value={String(schoolConfig[c.key as keyof SchoolConfigModel] || '#1E3A8A')}
                        onChange={(e) =>
                          setSchoolConfig({ ...schoolConfig, [c.key]: e.target.value })
                        }
                        className="h-7 w-9 cursor-pointer border-0 bg-transparent"
                      />
                      <span className="font-mono text-xs">
                        {String(schoolConfig[c.key as keyof SchoolConfigModel])}
                      </span>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
              <label className="text-xs font-semibold text-slate-700">
                Subir Escudo / Logo (PNG, JPEG, WEBP — validado por magic bytes):
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLogoUpload}
                  className="mt-1 block text-xs"
                />
              </label>
              <button
                type="submit"
                className="rounded-lg px-5 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                Guardar Identidad White-Label
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: FEATURE FLAGS */}
        {tab === 'MODULES' && (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map((mod) => (
              <div
                key={mod.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div>
                  <p className="font-mono text-xs text-slate-400">{mod.moduleCode}</p>
                  <p className="font-semibold text-slate-900">{mod.name}</p>
                  {!mod.allowedByPlan && (
                    <p className="text-xs text-amber-600">No incluido en el plan actual</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!mod.allowedByPlan}
                  onClick={() => toggleModuleFlag(mod)}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                    mod.isEnabled
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {mod.isEnabled ? 'ACTIVO' : 'INACTIVO'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: LANDING MODULAR + BANNER CARRUSEL + POSTS + MEMORIES + PQRS */}
        {tab === 'LANDING' && (
          <div className="mt-6 space-y-6">
            {tenantToken && (
              <HeroBannerAdminEditor
                token={tenantToken}
                initialConfig={
                  (landingModules.find((m) => m.moduleKey === 'HERO')?.configJson ??
                    {}) as HeroCarouselConfig
                }
                onSaved={async (msg) => {
                  await loadAll(tenantToken);
                  await refreshBootstrap();
                  flash(msg);
                }}
                onError={(msg) => setError(msg)}
              />
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-bold">Secciones de la Página Inicial Pública (web_landing_modulos)</h2>
              <div className="mt-4 space-y-3">
                {landingModules.map((sec) => (
                  <div
                    key={sec.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
                  >
                    <div>
                      <p className="font-mono text-xs text-slate-500">
                        #{sec.sortOrder} · {sec.moduleKey}
                      </p>
                      <p className="font-semibold text-slate-900">{sec.title}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        defaultValue={sec.sortOrder}
                        onBlur={(e) =>
                          updateLandingSection(sec, { sortOrder: Number(e.target.value) })
                        }
                        className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        title="Orden"
                      />
                      <button
                        type="button"
                        onClick={() => updateLandingSection(sec, { isEnabled: !sec.isEnabled })}
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          sec.isEnabled
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {sec.isEnabled ? 'VISIBLE' : 'OCULTA'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <form onSubmit={createLandingPost} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h3 className="font-bold">Publicar Noticia o Evento ({posts.length})</h3>
                <select
                  value={newPost.postType}
                  onChange={(e) => setNewPost({ ...newPost, postType: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="NEWS">Noticia</option>
                  <option value="EVENT">Evento</option>
                  <option value="ANNOUNCEMENT">Comunicado</option>
                </select>
                <input
                  required
                  placeholder="Título"
                  value={newPost.title}
                  onChange={(e) => setNewPost({ ...newPost, title: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  placeholder="Resumen corto"
                  value={newPost.summary}
                  onChange={(e) => setNewPost({ ...newPost, summary: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <textarea
                  required
                  rows={3}
                  placeholder="Contenido de la noticia o evento..."
                  value={newPost.bodyHtml}
                  onChange={(e) => setNewPost({ ...newPost, bodyHtml: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  Publicar
                </button>
              </form>

              <form onSubmit={createLandingMemory} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h3 className="font-bold">Agregar Memoria Institucional ({memories.length})</h3>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    type="number"
                    value={newMemory.year}
                    onChange={(e) => setNewMemory({ ...newMemory, year: Number(e.target.value) })}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    required
                    placeholder="Categoría (CULTURAL, EGRESADOS...)"
                    value={newMemory.category}
                    onChange={(e) => setNewMemory({ ...newMemory, category: e.target.value })}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <input
                  required
                  placeholder="Título de la memoria"
                  value={newMemory.title}
                  onChange={(e) => setNewMemory({ ...newMemory, title: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  placeholder="Promoción (ej. Promoción 2025)"
                  value={newMemory.promotionLabel}
                  onChange={(e) => setNewMemory({ ...newMemory, promotionLabel: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <textarea
                  rows={2}
                  placeholder="Descripción histórica..."
                  value={newMemory.description}
                  onChange={(e) => setNewMemory({ ...newMemory, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-secondary)' }}
                >
                  Guardar Memoria
                </button>
              </form>
            </div>

            {pqrsList.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h3 className="font-bold">Bandeja PQRS ({pqrsList.length})</h3>
                <div className="mt-3 space-y-2">
                  {pqrsList.map((p) => (
                    <div key={p.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span>{p.radicado} · {p.subject}</span>
                        <span className="text-blue-700">{p.status}</span>
                      </div>
                      <p className="mt-1 text-slate-600">
                        {p.senderName} ({p.senderEmail}): {p.message}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: ACCESS CONFIG */}
        {tab === 'ACCESS' && accessConfig && (
          <form onSubmit={saveAccessConfig} className="mt-6 space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold">Política de Acceso y Registro Público (cfg_acceso)</h2>
            <label className="flex items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={accessConfig.allowPublicRegistration}
                onChange={(e) =>
                  setAccessConfig({ ...accessConfig, allowPublicRegistration: e.target.checked })
                }
              />
              Habilitar formulario de registro público en el portal del colegio (también requiere módulo public_registration activo)
            </label>

            <div>
              <p className="text-xs font-bold text-slate-700">Roles permitidos para auto-registro (nunca admin ni docentes)</p>
              <div className="mt-2 flex flex-wrap gap-4 text-xs">
                {(['ASPIRANT', 'STUDENT', 'GUARDIAN'] as const).map((role) => {
                  const checked = accessConfig.allowedSelfRegisterRoles.includes(role);
                  return (
                    <label key={role} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...accessConfig.allowedSelfRegisterRoles, role]
                            : accessConfig.allowedSelfRegisterRoles.filter((r) => r !== role);
                          setAccessConfig({ ...accessConfig, allowedSelfRegisterRoles: next });
                        }}
                      />
                      {role}
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700">Modo de aprobación</label>
              <select
                value={accessConfig.approvalMode}
                onChange={(e) =>
                  setAccessConfig({
                    ...accessConfig,
                    approvalMode: e.target.value as 'MANUAL_REVIEW' | 'EMAIL_OTP_AUTO',
                  })
                }
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="MANUAL_REVIEW">Revisión Manual Administrativa (PENDING_APPROVAL)</option>
                <option value="EMAIL_OTP_AUTO">Activación Automática por Código OTP al Correo</option>
              </select>
            </div>

            <button
              type="submit"
              className="rounded-lg px-5 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              Guardar Política de Acceso
            </button>
          </form>
        )}

        {/* TAB 5: USERS & REGISTRATIONS */}
        {tab === 'USERS' && (
          <div className="mt-6 space-y-6">
            {registrations.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-bold">Solicitudes de Registro Público</h2>
                <div className="mt-3 space-y-2">
                  {registrations.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold">
                          {r.firstName} {r.lastName} · {r.email}
                        </p>
                        <p className="text-slate-500">
                          Rol: {r.requestedRoleCode} · Estado: {r.status}
                        </p>
                      </div>
                      {r.status === 'PENDING' && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleRegistrationAction(r.id, 'approve')}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1 font-semibold text-white"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRegistrationAction(r.id, 'reject')}
                            className="inline-flex items-center gap-1 rounded-md bg-red-600 px-3 py-1 font-semibold text-white"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Rechazar
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleCreateUser} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-bold">Crear Usuario Interno por Correo</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <input
                  required
                  type="email"
                  placeholder="Correo electrónico único"
                  value={newUser.email}
                  onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Nombres"
                  value={newUser.firstName}
                  onChange={(e) => setNewUser({ ...newUser, firstName: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Apellidos"
                  value={newUser.lastName}
                  onChange={(e) => setNewUser({ ...newUser, lastName: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={newUser.roleCode}
                  onChange={(e) => setNewUser({ ...newUser, roleCode: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="SCHOOL_ADMIN">Administrador del Colegio</option>
                  <option value="ACADEMIC_COORDINATOR">Coordinador Académico</option>
                  <option value="DISCIPLINE_COORDINATOR">Coordinador de Convivencia</option>
                  <option value="TEACHER">Docente</option>
                  <option value="SECRETARY">Secretaría Académica</option>
                  <option value="COUNSELOR">Orientación / Psicología (PIAR)</option>
                  <option value="STUDENT">Estudiante</option>
                  <option value="GUARDIAN">Acudiente</option>
                </select>
                <input
                  type="password"
                  placeholder="Contraseña inicial (opcional; puede entrar con OTP)"
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  Crear Usuario
                </button>
              </div>
            </form>

            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Usuario (Correo)</th>
                    <th className="px-4 py-3">Roles</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3">Contraseña</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          {u.firstName} {u.lastName}
                        </p>
                        <p className="font-mono text-slate-500">{u.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        {u.roles.map((r) => (
                          <span
                            key={r.code}
                            className="mr-1 inline-block rounded bg-slate-100 px-2 py-0.5 font-medium"
                          >
                            {r.code}
                          </span>
                        ))}
                      </td>
                      <td className="px-4 py-3 font-semibold">{u.status}</td>
                      <td className="px-4 py-3">{u.hasPassword ? 'Definida' : 'Solo OTP'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
