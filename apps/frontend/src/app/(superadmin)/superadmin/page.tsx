'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Blocks,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  Database,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  HardDrive,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Pencil,
  Play,
  PlusCircle,
  Power,
  Save,
  Scale,
  School,
  Server,
  Settings2,
  ShieldCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AccordionSidebarShell,
  type SidebarAccordionGroup,
} from '@/components/layout/accordion-sidebar-shell';
import {
  SUPERADMIN_CATALOG_TOUR_IDS,
  SUPERADMIN_GENERAL_TOUR,
  getSuperAdminSectionTour,
} from '@/components/help-tour/tours/superadmin-tours';
import { TenantManagePanel } from '@/components/superadmin/tenant-manage-panel';
import { GlobalReportsManager } from '@/components/superadmin/global-reports-manager';
import { SuperAdminTemplatesManager } from '@/components/superadmin/superadmin-templates-manager';
import { SmtpConfigManager } from '@/components/settings/smtp-config-manager';
import { buildTenantPortalUrl } from '@/lib/tenant-url';
import {
  PLAN_LABELS,
  PLAN_RANK,
  type GlobalModuleItem,
  type GlobalReportItem,
  type MasterAuditItem,
  type MigrationRunItem,
  type SubscriptionPlanCode,
  type SuperAdminMember,
  type SuperAdminOverview,
  type TemplatePkgItem,
  type TenantItem,
} from '@/components/superadmin/types';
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
import { isSessionExpiring, triggerSessionExpired } from '@/lib/session-expiry';
import { useAuthStore, type SuperAdminSessionUser } from '@/stores/auth.store';
import { SearchableSelect } from '@/components/ui/searchable-select';

type SuperAdminSection =
  | 'OVERVIEW'
  | 'TENANTS'
  | 'PROVISION'
  | 'MODULES'
  | 'REPORTS'
  | 'TEMPLATES'
  | 'SMTP'
  | 'MIGRATIONS'
  | 'AUDIT'
  | 'TEAM';

export default function SuperAdminConsolePage() {
  const router = useRouter();
  const toast = useToast();
  const { superAdminToken, superAdmin, setSuperAdminSession, clearSuperAdminSession } =
    useAuthStore();

  const [section, setSection] = useState<SuperAdminSection>('OVERVIEW');

  useEffect(() => {
    if (typeof window === 'undefined' || !window.location.search) return;
    const sec = new URLSearchParams(window.location.search).get('section');
    if (
      sec &&
      [
        'OVERVIEW',
        'TENANTS',
        'PROVISION',
        'MODULES',
        'REPORTS',
        'TEMPLATES',
        'SMTP',
        'MIGRATIONS',
        'AUDIT',
        'TEAM',
      ].includes(sec)
    ) {
      setSection(sec as SuperAdminSection);
    }
  }, []);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [provTab, setProvTab] = useState<'IDENTITY' | 'NORMATIVE' | 'PLAN' | 'ADMIN'>('IDENTITY');
  const [modulesTab, setModulesTab] = useState<'CATALOG' | 'EDIT'>('CATALOG');
  const [teamTab, setTeamTab] = useState<'LIST' | 'CREATE'>('LIST');

  const [overview, setOverview] = useState<SuperAdminOverview | null>(null);
  const [tenants, setTenants] = useState<TenantItem[]>([]);
  const [modules, setModules] = useState<GlobalModuleItem[]>([]);
  const [reports, setReports] = useState<GlobalReportItem[]>([]);
  const [templates, setTemplates] = useState<TemplatePkgItem[]>([]);
  const [migrations, setMigrations] = useState<MigrationRunItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<MasterAuditItem[]>([]);
  const [admins, setAdmins] = useState<SuperAdminMember[]>([]);
  const [loading, setLoading] = useState(true);

  // Estado Aprovisionar Colegio (con Plan y Módulos iniciales)
  const [newTenant, setNewTenant] = useState({
    slug: '',
    name: '',
    normativePreset: 'COLOMBIA_MEN',
    calendarType: 'CALENDAR_A',
    countryCode: 'CO',
    currencyCode: 'COP',
    timezone: 'America/Bogota',
    subscriptionPlan: 'STANDARD' as SubscriptionPlanCode,
    maxStudents: 1500,
    storageQuotaMb: 10240,
    allowedModuleCodes: [] as string[],
    adminEmail: '',
    adminFirstName: 'Administrador',
    adminLastName: 'Principal',
  });
  const [provErrors, setProvErrors] = useState<FieldErrors>({});
  const [creating, setCreating] = useState(false);

  // Estado Edición de Módulo Global
  const [editingModule, setEditingModule] = useState<GlobalModuleItem | null>(null);
  const [savingModuleEdit, setSavingModuleEdit] = useState(false);

  // Estado Migración en Bucle
  const [runningMigration, setRunningMigration] = useState(false);

  // Estado Nuevo SuperAdmin
  const [newAdmin, setNewAdmin] = useState({
    email: '',
    fullName: '',
    role: 'PLATFORM_OPERATOR' as 'ROOT_SUPER_ADMIN' | 'PLATFORM_OPERATOR' | 'SUPPORT_AUDITOR',
    password: '',
  });
  const [adminErrors, setAdminErrors] = useState<FieldErrors>({});
  const [savingAdmin, setSavingAdmin] = useState(false);

  const canOperate = superAdmin?.role !== 'SUPPORT_AUDITOR';
  const isRoot = superAdmin?.role === 'ROOT_SUPER_ADMIN';

  const loadData = useCallback(async (token: string) => {
    const [ov, t, m, rep, tp, mig, aud, adm] = await Promise.all([
      apiFetch<SuperAdminOverview>('/api/superadmin/overview', { token }),
      apiFetch<TenantItem[]>('/api/superadmin/tenants', { token }),
      apiFetch<GlobalModuleItem[]>('/api/superadmin/modules', { token }),
      apiFetch<GlobalReportItem[]>('/api/superadmin/reports', { token }),
      apiFetch<TemplatePkgItem[]>('/api/superadmin/templates', { token }),
      apiFetch<MigrationRunItem[]>('/api/superadmin/migrations', { token }),
      apiFetch<MasterAuditItem[]>('/api/superadmin/audit', { token }),
      apiFetch<SuperAdminMember[]>('/api/superadmin/admins', { token }),
    ]);
    setOverview(ov);
    setTenants(t);
    setModules(m);
    setReports(rep);
    setTemplates(tp);
    setMigrations(mig);
    setAuditLogs(aud);
    setAdmins(adm);
    setNewTenant((prev) =>
      prev.allowedModuleCodes.length > 0
        ? prev
        : {
            ...prev,
            allowedModuleCodes: m
              .filter((mod) => mod.isCore || (PLAN_RANK[mod.minPlan] ?? 1) <= PLAN_RANK[prev.subscriptionPlan])
              .map((mod) => mod.code),
          },
    );
  }, []);

  useEffect(() => {
    async function init() {
      if (isSessionExpiring()) return;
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
          triggerSessionExpired(
            'SUPER_ADMIN',
            'Tu sesión de SuperAdministrador ha expirado o no está activa. Redirigiendo al inicio de sesión...',
          );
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

  const selectedTenant = useMemo(
    () => tenants.find((t) => t.id === selectedTenantId) ?? null,
    [tenants, selectedTenantId],
  );

  function handlePlanChangeInProvision(plan: SubscriptionPlanCode) {
    const rank = PLAN_RANK[plan] ?? 2;
    const defaultMax = plan === 'STARTER' ? 500 : plan === 'STANDARD' ? 1500 : plan === 'PREMIUM' ? 4000 : 10000;
    const defaultStorage = plan === 'STARTER' ? 5120 : plan === 'STANDARD' ? 10240 : plan === 'PREMIUM' ? 25600 : 102400;
    setNewTenant((prev) => ({
      ...prev,
      subscriptionPlan: plan,
      maxStudents: defaultMax,
      storageQuotaMb: defaultStorage,
      allowedModuleCodes: modules
        .filter((mod) => mod.isCore || (PLAN_RANK[mod.minPlan] ?? 1) <= rank)
        .map((mod) => mod.code),
    }));
  }

  async function handleProvision(e: FormEvent) {
    e.preventDefault();
    if (!superAdminToken || !canOperate) return;

    const errs: FieldErrors = {};
    if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(newTenant.slug.trim().toLowerCase())) {
      errs.slug = 'El slug debe tener 3–50 caracteres alfanuméricos en minúscula o guiones.';
    }
    if (newTenant.name.trim().length < 3) {
      errs.name = 'El nombre del colegio debe tener al menos 3 caracteres.';
    }
    if (newTenant.maxStudents < 50) {
      errs.maxStudents = 'Cupo mínimo: 50 estudiantes.';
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
      else if (errs.maxStudents) setProvTab('PLAN');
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
        `BD aislada db_cincod_${newTenant.slug.replace(/-/g, '_')} creada con Plan ${newTenant.subscriptionPlan}.`,
      );
      setNewTenant((prev) => ({
        ...prev,
        slug: '',
        name: '',
        adminEmail: '',
        adminFirstName: 'Administrador',
        adminLastName: 'Principal',
      }));
      await loadData(superAdminToken);
      setSection('TENANTS');
    } catch (err) {
      setProvErrors(extractFieldErrors(err));
      toast.error(
        'Error aprovisionando colegio',
        err instanceof Error ? err.message : 'Verifica los datos ingresados.',
      );
    } finally {
      setCreating(false);
    }
  }

  async function toggleStatus(tenant: TenantItem) {
    if (!superAdminToken || !canOperate) return;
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

  async function handleSaveGlobalModule(e: FormEvent) {
    e.preventDefault();
    if (!superAdminToken || !editingModule || !canOperate) return;
    setSavingModuleEdit(true);
    try {
      await apiFetch(`/api/superadmin/modules/${editingModule.code}`, {
        method: 'PATCH',
        token: superAdminToken,
        body: {
          name: editingModule.name,
          description: editingModule.description || null,
          category: editingModule.category,
          minPlan: editingModule.minPlan,
          defaultOn: editingModule.defaultOn,
        },
      });
      await loadData(superAdminToken);
      toast.success('Módulo global actualizado', `${editingModule.name} (${editingModule.code}).`);
      setEditingModule(null);
      setModulesTab('CATALOG');
    } catch (err) {
      toast.error('Error actualizando módulo', err instanceof Error ? err.message : '');
    } finally {
      setSavingModuleEdit(false);
    }
  }

  async function handleRunMigrationsAll() {
    if (!superAdminToken || !canOperate) return;
    setRunningMigration(true);
    try {
      const res = await apiFetch<{ latestRun?: { status: string; successCount: number; totalTenants: number } }>(
        '/api/superadmin/migrations/run',
        { method: 'POST', token: superAdminToken },
      );
      await loadData(superAdminToken);
      toast.success(
        'Migraciones en bucle completadas',
        res.latestRun
          ? `Estado ${res.latestRun.status}: ${res.latestRun.successCount}/${res.latestRun.totalTenants} colegio(s).`
          : 'Todas las BDs activas sincronizadas.',
      );
    } catch (err) {
      toast.error('Error ejecutando migraciones', err instanceof Error ? err.message : '');
    } finally {
      setRunningMigration(false);
    }
  }

  async function handleCreateSuperAdmin(e: FormEvent) {
    e.preventDefault();
    if (!superAdminToken || !isRoot) return;
    const errs: FieldErrors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newAdmin.email.trim())) {
      errs.email = 'Ingresa un correo electrónico válido.';
    }
    if (newAdmin.fullName.trim().length < 3) {
      errs.fullName = 'El nombre completo debe tener al menos 3 caracteres.';
    }
    if (newAdmin.password && newAdmin.password.length < 8) {
      errs.password = 'Mínimo 8 caracteres con mayúscula, minúscula y número.';
    }
    if (Object.keys(errs).length > 0) {
      setAdminErrors(errs);
      toast.warning('Revisa los campos marcados');
      return;
    }

    setAdminErrors({});
    setSavingAdmin(true);
    try {
      await apiFetch('/api/superadmin/admins', {
        method: 'POST',
        token: superAdminToken,
        body: {
          email: newAdmin.email.trim().toLowerCase(),
          fullName: newAdmin.fullName.trim(),
          role: newAdmin.role,
          password: newAdmin.password || undefined,
        },
      });
      await loadData(superAdminToken);
      setNewAdmin({ email: '', fullName: '', role: 'PLATFORM_OPERATOR', password: '' });
      setTeamTab('LIST');
      toast.success('SuperAdmin registrado', 'La cuenta ya está habilitada en db_cincod.');
    } catch (err) {
      setAdminErrors(extractFieldErrors(err));
      toast.error('Error creando SuperAdmin', err instanceof Error ? err.message : '');
    } finally {
      setSavingAdmin(false);
    }
  }

  async function toggleSuperAdminActive(member: SuperAdminMember) {
    if (!superAdminToken || !isRoot) return;
    try {
      await apiFetch(`/api/superadmin/admins/${member.id}`, {
        method: 'PATCH',
        token: superAdminToken,
        body: { isActive: !member.isActive },
      });
      await loadData(superAdminToken);
      toast.success(
        member.isActive ? 'Cuenta desactivada' : 'Cuenta activada',
        member.email,
      );
    } catch (err) {
      toast.error('No se pudo actualizar la cuenta', err instanceof Error ? err.message : '');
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
      label: 'Plataforma y Colegios',
      icon: Building2,
      defaultOpen: true,
      items: [
        { id: 'OVERVIEW', label: 'Resumen Ejecutivo', icon: LayoutDashboard },
        { id: 'TENANTS', label: 'Colegios e Instancias', icon: School, badgeCount: tenants.length },
        { id: 'PROVISION', label: 'Aprovisionar Colegio', icon: PlusCircle },
      ],
    },
    {
      id: 'catalogs',
      label: 'Catálogos Globales',
      icon: Layers,
      defaultOpen: false,
      items: [
        { id: 'MODULES', label: 'Módulos de Plataforma', icon: Blocks, badgeCount: modules.length },
        { id: 'REPORTS', label: 'Catálogo de Informes', icon: FileSpreadsheet, badgeCount: reports.length },
        { id: 'TEMPLATES', label: 'Paquetes de Plantillas PDF', icon: FileCode2, badgeCount: templates.length },
      ],
    },
    {
      id: 'ops',
      label: 'Operación y Gobierno',
      icon: Server,
      defaultOpen: false,
      items: [
        { id: 'SMTP', label: 'Correo SMTP Global', icon: Mail },
        { id: 'MIGRATIONS', label: 'Migraciones en Bucle', icon: Database, badgeCount: migrations.length },
        { id: 'AUDIT', label: 'Auditoría Maestra', icon: History, badgeCount: auditLogs.length },
        { id: 'TEAM', label: 'Equipo SuperAdmin', icon: ShieldCheck, badgeCount: admins.length },
      ],
    },
  ];

  return (
    <AccordionSidebarShell
      theme="dark"
      brandTitle="CINCO D — SuperAdmin"
      brandSubtitle={`${superAdmin?.email ?? ''} · ${superAdmin?.role ?? 'SUPER_ADMIN'}`}
      brandBadge="SA"
      groups={sidebarGroups}
      activeItemId={section}
      onSelectItem={(id) => {
        setSelectedTenantId(null);
        setSection(id as SuperAdminSection);
      }}
      helpTour={{
        scopeKey: `superadmin:${superAdmin?.id ?? 'anon'}`,
        primaryTour: getSuperAdminSectionTour(section, Boolean(selectedTenant)),
        secondaryTours: [SUPERADMIN_GENERAL_TOUR],
        catalogTourIds: SUPERADMIN_CATALOG_TOUR_IDS,
        theme: 'dark',
      }}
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
      {/* 1. RESUMEN EJECUTIVO SAAS */}
      {section === 'OVERVIEW' && overview && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-lg font-bold text-white">
                <LayoutDashboard className="h-5 w-5 text-blue-400" />
                Resumen Ejecutivo — Plataforma SaaS CINCO D (5D)
              </h1>
              <p className="text-xs text-slate-400">
                Gobierno global de suscripciones, módulos por colegio, plantillas PDF y salud del motor multi-tenant.
              </p>
            </div>
            {canOperate && (
              <button
                type="button"
                onClick={() => setSection('PROVISION')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                <PlusCircle className="h-4 w-4" />
                Aprovisionar Colegio
              </button>
            )}
          </div>

          {/* Tarjetas KPI */}
          <div data-tour="sa-overview-kpis" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <p className="text-xs text-slate-400">Colegios Activos / Total</p>
              <p className="mt-2 text-2xl font-extrabold text-white">
                {overview.statusCounts.ACTIVE ?? 0}{' '}
                <span className="text-sm font-normal text-slate-400">/ {overview.totalTenants}</span>
              </p>
              <p className="mt-1 text-[11px] text-amber-400">
                Suspendidos: {overview.statusCounts.SUSPENDED ?? 0}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <p className="text-xs text-slate-400">Pools Prisma LRU Activos</p>
              <p className="mt-2 text-2xl font-extrabold text-cyan-400">{overview.activePoolSize}</p>
              <p className="mt-1 text-[11px] text-slate-400">
                Aislamiento 1 BD por colegio (MariaDB 11)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <p className="text-xs text-slate-400">Catálogos Globales</p>
              <p className="mt-2 text-2xl font-extrabold text-white">
                {overview.modulesCount} mód · {overview.templatesCount} tpl
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                {overview.superAdminsCount} SuperAdmin(s) activo(s)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <p className="text-xs text-slate-400">Última Migración Global</p>
              <p className="mt-2 text-lg font-extrabold text-emerald-400">
                {overview.latestMigration ? overview.latestMigration.status : 'Sin ejecuciones'}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                {overview.latestMigration
                  ? `${overview.latestMigration.successCount}/${overview.latestMigration.totalTenants} OK · ${new Date(
                      overview.latestMigration.startedAt,
                    ).toLocaleDateString('es-CO')}`
                  : 'Listo para ejecutar desde Migraciones'}
              </p>
            </div>
          </div>

          {/* Distribución por Planes + Alertas de Vencimiento */}
          <div data-tour="sa-overview-plans" className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                <CreditCard className="h-4 w-4 text-blue-400" />
                Distribución por Plan Comercial
              </h2>
              <div className="mt-4 grid grid-cols-2 gap-3">
                {(['STARTER', 'STANDARD', 'PREMIUM', 'ENTERPRISE'] as SubscriptionPlanCode[]).map(
                  (plan) => (
                    <div
                      key={plan}
                      className="rounded-xl border border-slate-800 bg-slate-950 p-3.5"
                    >
                      <p className="text-[11px] font-semibold text-slate-400">{plan}</p>
                      <p className="mt-1 text-xl font-bold text-white">
                        {overview.planCounts[plan] ?? 0}
                      </p>
                    </div>
                  ),
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                Suscripciones Próximas a Vencer (≤ 30 días)
              </h2>
              {overview.expiringSoon.length === 0 ? (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-900/50 bg-emerald-950/20 p-4 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>No hay colegios con suscripción vencida o próxima a vencer en los próximos 30 días.</span>
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {overview.expiringSoon.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-amber-900/50 bg-amber-950/20 p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-white">{item.name}</p>
                        <p className="text-amber-300">
                          Plan {item.subscriptionPlan} ·{' '}
                          {item.daysRemaining <= 0
                            ? 'Vencida'
                            : `Vence en ${item.daysRemaining} día(s)`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTenantId(item.id);
                          setSection('TENANTS');
                        }}
                        className="rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-500"
                      >
                        Gestionar
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. COLEGIOS E INSTANCIAS (LISTADO O PANEL DE GESTIÓN POR 4 PESTAÑAS) */}
      {section === 'TENANTS' && selectedTenant && superAdminToken ? (
        <TenantManagePanel
          token={superAdminToken}
          tenant={selectedTenant}
          globalModules={modules}
          templatePackages={templates}
          canOperate={canOperate}
          onBack={() => setSelectedTenantId(null)}
          onUpdated={async () => {
            await loadData(superAdminToken);
          }}
          onToggleStatus={toggleStatus}
        />
      ) : (
        section === 'TENANTS' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="flex items-center gap-2 text-lg font-bold text-white">
                  <School className="h-5 w-5 text-blue-400" />
                  Colegios Aprovisionados (db_cincod.ten_colegios)
                </h1>
                <p className="text-xs text-slate-400">
                  Haz clic en <strong>Gestionar</strong> para controlar los módulos permitidos, plan, límites, plantillas PDF y salud técnica de cada colegio.
                </p>
              </div>
              {canOperate && (
                <button
                  type="button"
                  onClick={() => setSection('PROVISION')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  <PlusCircle className="h-4 w-4" />
                  Nuevo Colegio
                </button>
              )}
            </div>

            <DataTable
              dark
              title="Colegios Aprovisionados"
              exportFilename="superadmin_colegios"
              schoolName="CINCO D (5D) — Plataforma SaaS"
              data={tenants}
              getRowKey={(t) => t.id}
              defaultPageSize={10}
              searchPlaceholder="Buscar por nombre, subdominio, BD, plan o estado..."
              emptyMessage="No hay colegios aprovisionados todavía."
              columns={[
                {
                  key: 'name',
                  header: 'Colegio / Subdominio',
                  render: (t) => {
                    const portal = buildTenantPortalUrl(t.subdomain, t.customDomain);
                    return (
                      <div>
                        <p className="font-semibold text-white">{t.name}</p>
                        <a
                          href={portal.href}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs text-blue-400 hover:underline"
                        >
                          {portal.label}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    );
                  },
                  exportValue: (t) => `${t.name} (${t.subdomain})`,
                },
                {
                  key: 'dbName',
                  header: 'BD Aislada',
                  render: (t) => <span className="font-mono text-cyan-300">{t.dbName}</span>,
                  exportValue: (t) => t.dbName,
                },
                {
                  key: 'plan',
                  header: 'Plan / Cupo',
                  render: (t) => (
                    <div>
                      <span className="rounded bg-blue-900/50 px-2 py-0.5 text-[11px] font-bold text-blue-200">
                        {t.subscriptionPlan}
                      </span>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Máx. {t.maxStudents} est · {Math.round(t.storageQuotaMb / 1024)} GB
                      </p>
                    </div>
                  ),
                  exportValue: (t) => `${t.subscriptionPlan} (${t.maxStudents} est)`,
                },
                {
                  key: 'modules',
                  header: 'Módulos Permitidos',
                  render: (t) => {
                    const allowed = t.moduleEntitlements.filter((e) => e.isAllowed).length;
                    const total = modules.length || t.moduleEntitlements.length;
                    return (
                      <span className="font-mono text-xs text-slate-200">
                        {allowed} / {total}
                      </span>
                    );
                  },
                  exportValue: (t) =>
                    `${t.moduleEntitlements.filter((e) => e.isAllowed).length}/${modules.length}`,
                },
                {
                  key: 'status',
                  header: 'Estado',
                  render: (t) => (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        t.status === 'ACTIVE'
                          ? 'bg-emerald-900/60 text-emerald-300'
                          : 'bg-red-900/60 text-red-300'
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
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedTenantId(t.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        Gestionar
                      </button>
                      {canOperate && (
                        <button
                          type="button"
                          onClick={() => void toggleStatus(t)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                        >
                          <Power className="h-3.5 w-3.5" />
                          {t.status === 'ACTIVE' ? 'Suspender' : 'Activar'}
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        )
      )}

      {/* 3. APROVISIONAR NUEVO COLEGIO (4 PESTAÑAS CON PLAN Y MÓDULOS INICIALES) */}
      {section === 'PROVISION' && (
        <form
          noValidate
          onSubmit={handleProvision}
          className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-lg font-bold text-white">
                <PlusCircle className="h-5 w-5 text-blue-400" />
                Aprovisionar Nuevo Colegio (BD Independiente)
              </h1>
              <p className="text-xs text-slate-400">
                Crea <code>db_cincod_{'{slug}'}</code>, aplica el esquema Prisma, configura el plan y los módulos permitidos y siembra el preset normativo.
              </p>
            </div>
            <button
              disabled={creating || !canOperate}
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Database className="h-4 w-4" />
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
                label: 'Identidad y Subdominio',
                icon: Building2,
                hasError: Boolean(provErrors.slug || provErrors.name),
              },
              {
                id: 'NORMATIVE',
                label: 'Preset Normativo',
                icon: Scale,
              },
              {
                id: 'PLAN',
                label: 'Plan y Módulos Iniciales',
                icon: Blocks,
                badgeCount: newTenant.allowedModuleCodes.length,
                hasError: Boolean(provErrors.maxStudents),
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
                label="Slug / Subdominio"
                required
                dark
                error={provErrors.slug}
                hint="Generará la BD db_cincod_{slug} y el subdominio {slug}.cincod.edu.co"
              >
                <input
                  placeholder="san-jose"
                  value={newTenant.slug}
                  onChange={(e) => {
                    setNewTenant({ ...newTenant, slug: e.target.value.toLowerCase() });
                    setProvErrors((p) => ({ ...p, slug: '' }));
                  }}
                  className={fieldInputClass(Boolean(provErrors.slug), true)}
                />
              </FormField>

              <FormField label="Nombre Oficial del Colegio" required dark error={provErrors.name}>
                <input
                  placeholder="Colegio San José"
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
              <FormField label="Preset Normativo Inicial" icon={Scale} dark>
                <SearchableSelect
                  value={newTenant.normativePreset}
                  onChange={(e) => setNewTenant({ ...newTenant, normativePreset: e.target.value })}
                  className={fieldInputClass(false, true)}
                >
                  <option value="COLOMBIA_MEN">Colombia MEN (Decreto 1290 / SIMAT / SIMPADE)</option>
                  <option value="GENERIC_LATAM">Genérico Latinoamérica (Flexible)</option>
                  <option value="CUSTOM">Personalizado (Sin preset)</option>
                </SearchableSelect>
              </FormField>

              <FormField label="Calendario Académico" icon={Calendar} dark>
                <SearchableSelect
                  value={newTenant.calendarType}
                  onChange={(e) => setNewTenant({ ...newTenant, calendarType: e.target.value })}
                  className={fieldInputClass(false, true)}
                >
                  <option value="CALENDAR_A">Calendario A</option>
                  <option value="CALENDAR_B">Calendario B</option>
                  <option value="CUSTOM">Personalizado</option>
                </SearchableSelect>
              </FormField>
            </div>
          )}

          {provTab === 'PLAN' && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <FormField label="Plan Comercial" icon={CreditCard} dark>
                  <SearchableSelect
                    value={newTenant.subscriptionPlan}
                    onChange={(e) =>
                      handlePlanChangeInProvision(e.target.value as SubscriptionPlanCode)
                    }
                    className={fieldInputClass(false, true)}
                  >
                    {(Object.keys(PLAN_LABELS) as SubscriptionPlanCode[]).map((p) => (
                      <option key={p} value={p}>
                        {PLAN_LABELS[p]}
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>

                <FormField
                  label="Cupo Máximo Estudiantes"
                  icon={Users}
                  dark
                  error={provErrors.maxStudents}
                >
                  <input
                    type="number"
                    min={50}
                    max={100000}
                    value={newTenant.maxStudents}
                    onChange={(e) =>
                      setNewTenant({ ...newTenant, maxStudents: Number(e.target.value) })
                    }
                    className={fieldInputClass(Boolean(provErrors.maxStudents), true)}
                  />
                </FormField>

                <FormField label="Cuota Almacenamiento (MB)" icon={HardDrive} dark>
                  <input
                    type="number"
                    min={512}
                    max={1048576}
                    value={newTenant.storageQuotaMb}
                    onChange={(e) =>
                      setNewTenant({ ...newTenant, storageQuotaMb: Number(e.target.value) })
                    }
                    className={fieldInputClass(false, true)}
                  />
                </FormField>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-slate-300">
                  Módulos habilitados al nacer el colegio ({newTenant.allowedModuleCodes.length}/{modules.length})
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {modules.map((mod) => {
                    const checked = mod.isCore || newTenant.allowedModuleCodes.includes(mod.code);
                    return (
                      <label
                        key={mod.id}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs ${
                          checked
                            ? 'border-blue-700/70 bg-blue-950/30 text-white'
                            : 'border-slate-800 bg-slate-950 text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={mod.isCore}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...new Set([...newTenant.allowedModuleCodes, mod.code])]
                              : newTenant.allowedModuleCodes.filter((c) => c !== mod.code);
                            setNewTenant({ ...newTenant, allowedModuleCodes: next });
                          }}
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block">{mod.name}</strong>
                          <span className="font-mono text-[10px] text-slate-400">
                            {mod.code} · Mín {mod.minPlan} {mod.isCore ? '· CORE' : ''}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {provTab === 'ADMIN' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Correo del Administrador Inicial (SCHOOL_ADMIN)"
                required
                icon={Mail}
                dark
                error={provErrors.adminEmail}
                className="sm:col-span-2"
              >
                <input
                  type="email"
                  placeholder="rectoria@colegio.edu.co"
                  value={newTenant.adminEmail}
                  onChange={(e) => {
                    setNewTenant({ ...newTenant, adminEmail: e.target.value });
                    setProvErrors((p) => ({ ...p, adminEmail: '' }));
                  }}
                  className={fieldInputClass(Boolean(provErrors.adminEmail), true)}
                />
              </FormField>

              <FormField label="Nombre del Administrador" required dark error={provErrors.adminFirstName}>
                <input
                  value={newTenant.adminFirstName}
                  onChange={(e) => {
                    setNewTenant({ ...newTenant, adminFirstName: e.target.value });
                    setProvErrors((p) => ({ ...p, adminFirstName: '' }));
                  }}
                  className={fieldInputClass(Boolean(provErrors.adminFirstName), true)}
                />
              </FormField>

              <FormField label="Apellido del Administrador" required dark error={provErrors.adminLastName}>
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

      {/* 4. CATÁLOGO GLOBAL DE MÓDULOS (CON EDITOR DE PLAN MÍNIMO Y DESCRIPCIÓN) */}
      {section === 'MODULES' && (
        <div className="space-y-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-white">
              <Blocks className="h-5 w-5 text-blue-400" />
              Catálogo Global de Módulos (db_cincod.mod_catalogo_global)
            </h1>
            <p className="text-xs text-slate-400">
              Define el plan mínimo, categoría y comportamiento inicial de cada módulo disponible en la plataforma 5D.
            </p>
          </div>

          <FormTabs
            dark
            activeTab={modulesTab}
            onChange={(id) => setModulesTab(id as 'CATALOG' | 'EDIT')}
            tabs={[
              { id: 'CATALOG', label: 'Catálogo Global', icon: Blocks, badgeCount: modules.length },
              ...(editingModule
                ? [{ id: 'EDIT', label: `Editando: ${editingModule.code}`, icon: Pencil }]
                : []),
            ]}
          />

          {modulesTab === 'CATALOG' && (
            <DataTable
              dark
              title="Catálogo Global de Módulos"
              exportFilename="superadmin_modulos_globales"
              schoolName="CINCO D (5D) — Plataforma SaaS"
              data={modules}
              getRowKey={(m) => m.id}
              defaultPageSize={15}
              searchPlaceholder="Buscar por código, nombre, categoría o plan..."
              columns={[
                {
                  key: 'code',
                  header: 'Código',
                  render: (m) => <span className="font-mono text-cyan-400">{m.code}</span>,
                  exportValue: (m) => m.code,
                },
                {
                  key: 'name',
                  header: 'Nombre y Descripción',
                  render: (m) => (
                    <div>
                      <p className="font-semibold text-white">{m.name}</p>
                      {m.description && <p className="text-[11px] text-slate-400">{m.description}</p>}
                    </div>
                  ),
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
                  render: (m) => (
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-200">
                      {m.minPlan}
                    </span>
                  ),
                  exportValue: (m) => m.minPlan,
                },
                {
                  key: 'flags',
                  header: 'Tipo / Default',
                  render: (m) => (
                    <div className="flex flex-wrap gap-1">
                      {m.isCore && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-blue-900/60 px-2 py-0.5 text-[10px] font-bold text-blue-200">
                          <Lock className="h-2.5 w-2.5" />
                          CORE
                        </span>
                      )}
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                        {m.defaultOn ? 'Encendido por defecto' : 'Apagado por defecto'}
                      </span>
                    </div>
                  ),
                  exportValue: (m) => `${m.isCore ? 'CORE' : 'Opcional'} | default=${m.defaultOn}`,
                },
                ...(canOperate
                  ? [
                      {
                        key: 'actions',
                        header: 'Editar',
                        excludeFromExport: true,
                        render: (m: GlobalModuleItem) => (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingModule({ ...m });
                              setModulesTab('EDIT');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          )}

          {modulesTab === 'EDIT' && editingModule && (
            <form
              onSubmit={handleSaveGlobalModule}
              className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Nombre Visible" required dark>
                  <input
                    value={editingModule.name}
                    onChange={(e) => setEditingModule({ ...editingModule, name: e.target.value })}
                    className={fieldInputClass(false, true)}
                  />
                </FormField>

                <FormField label="Plan Mínimo Requerido" icon={CreditCard} dark>
                  <SearchableSelect
                    value={editingModule.minPlan}
                    onChange={(e) =>
                      setEditingModule({
                        ...editingModule,
                        minPlan: e.target.value as SubscriptionPlanCode,
                      })
                    }
                    className={fieldInputClass(false, true)}
                  >
                    {(Object.keys(PLAN_LABELS) as SubscriptionPlanCode[]).map((p) => (
                      <option key={p} value={p}>
                        {PLAN_LABELS[p]}
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>

                <FormField label="Categoría" dark>
                  <input
                    value={editingModule.category}
                    onChange={(e) => setEditingModule({ ...editingModule, category: e.target.value })}
                    className={fieldInputClass(false, true)}
                  />
                </FormField>

                <label className="flex items-center gap-2 self-end rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={editingModule.defaultOn}
                    onChange={(e) =>
                      setEditingModule({ ...editingModule, defaultOn: e.target.checked })
                    }
                    className="h-4 w-4"
                  />
                  <span>Encender por defecto en nuevos colegios cuando el plan lo permita</span>
                </label>

                <FormField label="Descripción comercial / técnica" dark className="sm:col-span-2">
                  <textarea
                    rows={2}
                    value={editingModule.description ?? ''}
                    onChange={(e) =>
                      setEditingModule({ ...editingModule, description: e.target.value })
                    }
                    className={fieldInputClass(false, true)}
                  />
                </FormField>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setEditingModule(null);
                    setModulesTab('CATALOG');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingModuleEdit}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingModuleEdit ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* 4B. CATÁLOGO GLOBAL DE INFORMES */}
      {section === 'REPORTS' && superAdminToken && (
        <GlobalReportsManager
          token={superAdminToken}
          canOperate={canOperate}
          reports={reports}
          modules={modules}
          onReload={() => loadData(superAdminToken)}
        />
      )}

      {/* 5. PAQUETES Y DISEÑOS DE PLANTILLAS PDF (ENTREGA 2 — GLOBALES Y EXCLUSIVOS) */}
      {section === 'TEMPLATES' && superAdminToken && (
        <SuperAdminTemplatesManager
          token={superAdminToken}
          canOperate={canOperate}
          onReloadParent={() => loadData(superAdminToken)}
        />
      )}

      {/* 6. MIGRACIONES EN BUCLE (CON DISPARADOR EN 1 CLIC) */}
      {section === 'MIGRATIONS' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-lg font-bold text-white">
                <Database className="h-5 w-5 text-blue-400" />
                Migraciones Prisma en Bucle (db_cincod.mig_ejecuciones)
              </h1>
              <p className="text-xs text-slate-400">
                Sincroniza el esquema `db_cincod_template` sobre todas las bases de datos activas de colegios.
              </p>
            </div>
            {canOperate && (
              <button
                type="button"
                disabled={runningMigration}
                onClick={() => void handleRunMigrationsAll()}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {runningMigration ? 'Ejecutando migraciones...' : 'Ejecutar Migración en Todos los Colegios'}
              </button>
            )}
          </div>

          <DataTable
            dark
            title="Historial de Migraciones Multi-Tenant"
            exportFilename="superadmin_migraciones"
            schoolName="CINCO D (5D) — Plataforma SaaS"
            data={migrations}
            getRowKey={(run) => run.id}
            defaultPageSize={10}
            searchPlaceholder="Buscar por versión, estado o colegio..."
            emptyMessage="Aún no se han ejecutado migraciones en bucle."
            columns={[
              {
                key: 'version',
                header: 'Versión / Ejecutor',
                render: (run) => (
                  <div>
                    <p className="font-mono font-semibold text-white">{run.targetVersion}</p>
                    <p className="text-[11px] text-slate-400">
                      {run.triggeredBy ? run.triggeredBy.email : 'CLI automático'}
                    </p>
                  </div>
                ),
                exportValue: (run) => `${run.targetVersion} (${run.triggeredBy?.email ?? 'CLI'})`,
              },
              {
                key: 'status',
                header: 'Estado',
                render: (run) => (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      run.status === 'SUCCESS'
                        ? 'bg-emerald-900/60 text-emerald-300'
                        : 'bg-amber-900/60 text-amber-300'
                    }`}
                  >
                    {run.status}
                  </span>
                ),
                exportValue: (run) => run.status,
              },
              {
                key: 'summary',
                header: 'Resultado',
                render: (run) => `${run.successCount}/${run.totalTenants} OK (${run.failureCount} fallos)`,
                exportValue: (run) => `${run.successCount}/${run.totalTenants} OK`,
              },
              {
                key: 'tenants',
                header: 'Colegios Procesados',
                render: (run) => (
                  <div className="flex flex-wrap gap-1.5">
                    {run.tenantResults.map((tr) => (
                      <span
                        key={tr.id}
                        className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-200"
                      >
                        {tr.tenant.dbName}: {tr.status} ({tr.durationMs ?? 0}ms)
                      </span>
                    ))}
                  </div>
                ),
                exportValue: (run) =>
                  run.tenantResults.map((tr) => `${tr.tenant.dbName}:${tr.status}`).join('; '),
              },
              {
                key: 'date',
                header: 'Fecha',
                render: (run) => new Date(run.startedAt).toLocaleString('es-CO'),
                exportValue: (run) => new Date(run.startedAt).toLocaleString('es-CO'),
              },
            ]}
          />
        </div>
      )}

      {/* 7. AUDITORÍA MAESTRA */}
      {section === 'AUDIT' && (
        <div className="space-y-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-white">
              <History className="h-5 w-5 text-blue-400" />
              Auditoría Maestra de Plataforma (db_cincod.aud_master_eventos)
            </h1>
            <p className="text-xs text-slate-400">
              Registro inmutable append-only de aprovisionamientos, cambios de plan, módulos, migraciones y accesos SuperAdmin.
            </p>
          </div>

          <DataTable
            dark
            title="Auditoría Maestra CINCO D"
            exportFilename="superadmin_auditoria_maestra"
            schoolName="CINCO D (5D) — Plataforma SaaS"
            data={auditLogs}
            getRowKey={(a) => a.id}
            defaultPageSize={15}
            searchPlaceholder="Buscar por acción, actor, entidad o IP..."
            emptyMessage="No hay eventos de auditoría registrados."
            columns={[
              {
                key: 'date',
                header: 'Fecha / Hora',
                render: (a) => (
                  <span className="font-mono text-[11px] text-slate-300">
                    {new Date(a.createdAt).toLocaleString('es-CO')}
                  </span>
                ),
                exportValue: (a) => new Date(a.createdAt).toLocaleString('es-CO'),
              },
              {
                key: 'actor',
                header: 'SuperAdmin',
                render: (a) => (
                  <div>
                    <p className="font-semibold text-white">{a.actor?.fullName ?? 'Sistema'}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      {a.actorEmail ?? a.actor?.email ?? 'CLI'}
                    </p>
                  </div>
                ),
                exportValue: (a) => a.actorEmail ?? a.actor?.email ?? 'CLI',
              },
              {
                key: 'action',
                header: 'Acción',
                render: (a) => (
                  <span className="rounded bg-blue-950/70 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-300">
                    {a.action}
                  </span>
                ),
                exportValue: (a) => a.action,
              },
              {
                key: 'entity',
                header: 'Entidad / ID',
                render: (a) => (
                  <span className="font-mono text-[11px] text-slate-300">
                    {a.entityType}
                    {a.entityId ? ` · ${a.entityId.slice(0, 8)}…` : ''}
                  </span>
                ),
                exportValue: (a) => `${a.entityType} ${a.entityId ?? ''}`.trim(),
              },
              {
                key: 'ip',
                header: 'IP',
                render: (a) => <span className="font-mono text-[11px] text-slate-400">{a.ipAddress ?? '—'}</span>,
                exportValue: (a) => a.ipAddress ?? '',
              },
            ]}
          />
        </div>
      )}

      {/* 8. EQUIPO SUPERADMIN (EXCLUSIVO ROOT PARA CREAR/EDITAR) */}
      {section === 'TEAM' && (
        <div className="space-y-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-white">
              <ShieldCheck className="h-5 w-5 text-blue-400" />
              Equipo SuperAdmin de Plataforma (db_cincod.adm_super_admins)
            </h1>
            <p className="text-xs text-slate-400">
              Separación de roles SaaS: <code>ROOT_SUPER_ADMIN</code> (control total), <code>PLATFORM_OPERATOR</code> (operación de colegios) y <code>SUPPORT_AUDITOR</code> (solo lectura y auditoría).
            </p>
          </div>

          <FormTabs
            dark
            activeTab={teamTab}
            onChange={(id) => setTeamTab(id as 'LIST' | 'CREATE')}
            tabs={[
              { id: 'LIST', label: 'Equipo Activo', icon: Users, badgeCount: admins.length },
              ...(isRoot
                ? [
                    {
                      id: 'CREATE',
                      label: 'Nuevo SuperAdmin',
                      icon: UserPlus,
                      hasError: Object.values(adminErrors).some(Boolean),
                    },
                  ]
                : []),
            ]}
          />

          {teamTab === 'LIST' && (
            <DataTable
              dark
              title="Equipo SuperAdmin"
              exportFilename="superadmin_equipo"
              schoolName="CINCO D (5D) — Plataforma SaaS"
              data={admins}
              getRowKey={(m) => m.id}
              defaultPageSize={10}
              searchPlaceholder="Buscar por nombre, correo o rol..."
              columns={[
                {
                  key: 'member',
                  header: 'Integrante',
                  render: (m) => (
                    <div>
                      <p className="font-semibold text-white">{m.fullName}</p>
                      <p className="font-mono text-xs text-slate-400">{m.email}</p>
                    </div>
                  ),
                  exportValue: (m) => `${m.fullName} (${m.email})`,
                },
                {
                  key: 'role',
                  header: 'Rol Plataforma',
                  render: (m) => (
                    <span className="rounded bg-blue-900/50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-200">
                      {m.role}
                    </span>
                  ),
                  exportValue: (m) => m.role,
                },
                {
                  key: 'status',
                  header: 'Estado',
                  render: (m) => (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        m.isActive
                          ? 'bg-emerald-900/60 text-emerald-300'
                          : 'bg-red-900/60 text-red-300'
                      }`}
                    >
                      {m.isActive ? 'ACTIVO' : 'INACTIVO'}
                    </span>
                  ),
                  exportValue: (m) => (m.isActive ? 'ACTIVO' : 'INACTIVO'),
                },
                {
                  key: 'lastLogin',
                  header: 'Último Acceso',
                  render: (m) =>
                    m.lastLoginAt ? new Date(m.lastLoginAt).toLocaleString('es-CO') : 'Sin ingresos',
                  exportValue: (m) =>
                    m.lastLoginAt ? new Date(m.lastLoginAt).toLocaleString('es-CO') : 'Sin ingresos',
                },
                ...(isRoot
                  ? [
                      {
                        key: 'actions',
                        header: 'Acciones',
                        excludeFromExport: true,
                        render: (m: SuperAdminMember) =>
                          m.id === superAdmin?.id ? (
                            <span className="text-xs text-slate-500">Tu cuenta</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void toggleSuperAdminActive(m)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700"
                            >
                              <Power className="h-3.5 w-3.5" />
                              {m.isActive ? 'Desactivar' : 'Activar'}
                            </button>
                          ),
                      },
                    ]
                  : []),
              ]}
            />
          )}

          {teamTab === 'CREATE' && isRoot && (
            <form
              noValidate
              onSubmit={handleCreateSuperAdmin}
              className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Correo Electrónico" required icon={Mail} dark error={adminErrors.email}>
                  <input
                    type="email"
                    placeholder="operador@cincod.edu.co"
                    value={newAdmin.email}
                    onChange={(e) => {
                      setNewAdmin({ ...newAdmin, email: e.target.value });
                      setAdminErrors((p) => ({ ...p, email: '' }));
                    }}
                    className={fieldInputClass(Boolean(adminErrors.email), true)}
                  />
                </FormField>

                <FormField label="Nombre Completo" required dark error={adminErrors.fullName}>
                  <input
                    value={newAdmin.fullName}
                    onChange={(e) => {
                      setNewAdmin({ ...newAdmin, fullName: e.target.value });
                      setAdminErrors((p) => ({ ...p, fullName: '' }));
                    }}
                    className={fieldInputClass(Boolean(adminErrors.fullName), true)}
                  />
                </FormField>

                <FormField label="Rol de Plataforma" icon={ShieldCheck} dark>
                  <SearchableSelect
                    value={newAdmin.role}
                    onChange={(e) =>
                      setNewAdmin({
                        ...newAdmin,
                        role: e.target.value as typeof newAdmin.role,
                      })
                    }
                    className={fieldInputClass(false, true)}
                  >
                    <option value="PLATFORM_OPERATOR">PLATFORM_OPERATOR (Gestión de colegios)</option>
                    <option value="SUPPORT_AUDITOR">SUPPORT_AUDITOR (Solo lectura y auditoría)</option>
                    <option value="ROOT_SUPER_ADMIN">ROOT_SUPER_ADMIN (Control total)</option>
                  </SearchableSelect>
                </FormField>

                <FormField
                  label="Contraseña Inicial (opcional)"
                  icon={KeyRound}
                  dark
                  error={adminErrors.password}
                  hint="Si se omite, el operador puede entrar por código OTP al correo."
                >
                  <input
                    type="password"
                    value={newAdmin.password}
                    onChange={(e) => {
                      setNewAdmin({ ...newAdmin, password: e.target.value });
                      setAdminErrors((p) => ({ ...p, password: '' }));
                    }}
                    className={fieldInputClass(Boolean(adminErrors.password), true)}
                  />
                </FormField>
              </div>

              <div className="flex justify-end border-t border-slate-800 pt-4">
                <button
                  type="submit"
                  disabled={savingAdmin}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  {savingAdmin ? 'Creando...' : 'Registrar SuperAdmin'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* CORREO SMTP GLOBAL DE PLATAFORMA */}
      {section === 'SMTP' && superAdminToken && (
        <SmtpConfigManager
          mode="SUPERADMIN"
          token={superAdminToken}
          defaultTestEmail={superAdmin?.email}
          readOnly={!canOperate}
        />
      )}
    </AccordionSidebarShell>
  );
}
