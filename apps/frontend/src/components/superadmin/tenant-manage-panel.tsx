'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowLeft,
  Blocks,
  Calendar,
  CheckCircle2,
  CreditCard,
  Database,
  ExternalLink,
  FileCode2,
  Globe,
  HardDrive,
  Lock,
  Mail,
  Phone,
  Power,
  RefreshCw,
  Save,
  Shield,
  Sparkles,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { buildTenantPortalUrl } from '@/lib/tenant-url';
import {
  PLAN_LABELS,
  PLAN_RANK,
  type GlobalModuleItem,
  type SubscriptionPlanCode,
  type TemplatePkgItem,
  type TenantHealthInfo,
  type TenantItem,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';

interface TenantManagePanelProps {
  token: string;
  tenant: TenantItem;
  globalModules: GlobalModuleItem[];
  templatePackages: TemplatePkgItem[];
  canOperate: boolean;
  onBack: () => void;
  onUpdated: () => Promise<void>;
  onToggleStatus: (tenant: TenantItem) => Promise<void>;
}

function toDateInput(iso?: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function TenantManagePanel({
  token,
  tenant,
  globalModules,
  templatePackages,
  canOperate,
  onBack,
  onUpdated,
  onToggleStatus,
}: TenantManagePanelProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'SUBSCRIPTION' | 'MODULES' | 'TEMPLATES' | 'HEALTH'>('MODULES');

  // --- Estado Pestaña 1: Suscripción y Límites ---
  const [subForm, setSubForm] = useState({
    name: tenant.name,
    subscriptionPlan: tenant.subscriptionPlan as SubscriptionPlanCode,
    subscriptionStartsAt: toDateInput(tenant.subscriptionStartsAt),
    subscriptionEndsAt: toDateInput(tenant.subscriptionEndsAt),
    maxStudents: tenant.maxStudents,
    storageQuotaMb: tenant.storageQuotaMb,
    customDomain: tenant.customDomain ?? '',
    contactName: tenant.contactName ?? '',
    contactEmail: tenant.contactEmail ?? '',
    contactPhone: tenant.contactPhone ?? '',
    notes: tenant.notes ?? '',
  });
  const [subErrors, setSubErrors] = useState<FieldErrors>({});
  const [savingSub, setSavingSub] = useState(false);

  // --- Estado Pestaña 2: Módulos Permitidos ---
  const buildInitialModuleDraft = useCallback(() => {
    const map: Record<string, { isAllowed: boolean; reason: string }> = {};
    const entByCode = new Map(tenant.moduleEntitlements.map((e) => [e.module.code, e]));
    for (const mod of globalModules) {
      const existing = entByCode.get(mod.code);
      map[mod.code] = {
        isAllowed: mod.isCore ? true : existing ? existing.isAllowed : true,
        reason: existing?.reason ?? '',
      };
    }
    return map;
  }, [tenant.moduleEntitlements, globalModules]);

  const [moduleDraft, setModuleDraft] = useState<Record<string, { isAllowed: boolean; reason: string }>>(
    buildInitialModuleDraft,
  );
  const [autoEnableInTenant, setAutoEnableInTenant] = useState(true);
  const [savingModules, setSavingModules] = useState(false);

  // --- Estado Pestaña 3: Plantillas PDF ---
  const buildInitialTemplateDraft = useCallback(() => {
    const map: Record<string, boolean> = {};
    const entById = new Map(tenant.templateEntitlements.map((t) => [t.package.id, t.isAllowed]));
    for (const pkg of templatePackages) {
      map[pkg.id] = pkg.isDefault ? true : entById.get(pkg.id) ?? false;
    }
    return map;
  }, [tenant.templateEntitlements, templatePackages]);

  const [templateDraft, setTemplateDraft] = useState<Record<string, boolean>>(buildInitialTemplateDraft);
  const [savingTemplates, setSavingTemplates] = useState(false);

  // --- Estado Pestaña 4: Salud Técnica ---
  const [health, setHealth] = useState<TenantHealthInfo | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [refreshingCache, setRefreshingCache] = useState(false);

  useEffect(() => {
    setSubForm({
      name: tenant.name,
      subscriptionPlan: tenant.subscriptionPlan,
      subscriptionStartsAt: toDateInput(tenant.subscriptionStartsAt),
      subscriptionEndsAt: toDateInput(tenant.subscriptionEndsAt),
      maxStudents: tenant.maxStudents,
      storageQuotaMb: tenant.storageQuotaMb,
      customDomain: tenant.customDomain ?? '',
      contactName: tenant.contactName ?? '',
      contactEmail: tenant.contactEmail ?? '',
      contactPhone: tenant.contactPhone ?? '',
      notes: tenant.notes ?? '',
    });
    setModuleDraft(buildInitialModuleDraft());
    setTemplateDraft(buildInitialTemplateDraft());
  }, [tenant, buildInitialModuleDraft, buildInitialTemplateDraft]);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    try {
      const res = await apiFetch<TenantHealthInfo>(`/api/superadmin/tenants/${tenant.id}/health`, {
        token,
      });
      setHealth(res);
    } catch (err) {
      toast.error('Error consultando salud técnica', err instanceof Error ? err.message : '');
    } finally {
      setLoadingHealth(false);
    }
  }, [tenant.id, token, toast]);

  useEffect(() => {
    if (tab === 'HEALTH') {
      void loadHealth();
    }
  }, [tab, loadHealth]);

  const modulesByCategory = useMemo(() => {
    const groups = new Map<string, GlobalModuleItem[]>();
    for (const mod of globalModules) {
      const cat = mod.category || 'GENERAL';
      const arr = groups.get(cat) ?? [];
      arr.push(mod);
      groups.set(cat, arr);
    }
    return Array.from(groups.entries());
  }, [globalModules]);

  const allowedModulesCount = useMemo(
    () => Object.values(moduleDraft).filter((m) => m.isAllowed).length,
    [moduleDraft],
  );

  function applyPlanPresetToModules(plan: SubscriptionPlanCode) {
    const rank = PLAN_RANK[plan] ?? 2;
    const next: Record<string, { isAllowed: boolean; reason: string }> = {};
    for (const mod of globalModules) {
      const included = mod.isCore || (PLAN_RANK[mod.minPlan] ?? 1) <= rank;
      next[mod.code] = {
        isAllowed: included,
        reason: included ? '' : `Requiere plan ${mod.minPlan} o superior`,
      };
    }
    setModuleDraft(next);
    toast.info(
      `Preset del plan ${plan} aplicado en borrador`,
      'Pulsa "Guardar Módulos y Sincronizar BD" para hacerlo efectivo.',
    );
  }

  async function handleSaveSubscription(e: FormEvent) {
    e.preventDefault();
    if (!canOperate) return;

    const errs: FieldErrors = {};
    if (subForm.name.trim().length < 3) errs.name = 'Mínimo 3 caracteres.';
    if (subForm.maxStudents < 50) errs.maxStudents = 'Cupo mínimo: 50 estudiantes.';
    if (subForm.storageQuotaMb < 512) errs.storageQuotaMb = 'Cuota mínima: 512 MB.';
    if (
      subForm.contactEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subForm.contactEmail.trim())
    ) {
      errs.contactEmail = 'Correo electrónico inválido.';
    }
    if (Object.keys(errs).length > 0) {
      setSubErrors(errs);
      toast.warning('Revisa los campos marcados');
      return;
    }

    setSubErrors({});
    setSavingSub(true);
    try {
      await apiFetch(`/api/superadmin/tenants/${tenant.id}/subscription`, {
        method: 'PATCH',
        token,
        body: {
          name: subForm.name.trim(),
          subscriptionPlan: subForm.subscriptionPlan,
          subscriptionStartsAt: subForm.subscriptionStartsAt
            ? new Date(`${subForm.subscriptionStartsAt}T00:00:00.000Z`).toISOString()
            : null,
          subscriptionEndsAt: subForm.subscriptionEndsAt
            ? new Date(`${subForm.subscriptionEndsAt}T23:59:59.000Z`).toISOString()
            : null,
          maxStudents: Number(subForm.maxStudents),
          storageQuotaMb: Number(subForm.storageQuotaMb),
          customDomain: subForm.customDomain.trim() || null,
          contactName: subForm.contactName.trim() || null,
          contactEmail: subForm.contactEmail.trim() ? subForm.contactEmail.trim().toLowerCase() : null,
          contactPhone: subForm.contactPhone.trim() || null,
          notes: subForm.notes.trim() || null,
        },
      });
      await onUpdated();
      toast.success('Suscripción actualizada', `Plan ${subForm.subscriptionPlan} y límites guardados.`);
    } catch (err) {
      setSubErrors(extractFieldErrors(err));
      toast.error('Error guardando suscripción', err instanceof Error ? err.message : '');
    } finally {
      setSavingSub(false);
    }
  }

  async function handleSaveModules() {
    if (!canOperate) return;
    setSavingModules(true);
    try {
      const payload = globalModules.map((mod) => {
        const entry = moduleDraft[mod.code] ?? { isAllowed: true, reason: '' };
        return {
          moduleCode: mod.code,
          isAllowed: mod.isCore ? true : entry.isAllowed,
          reason: entry.reason.trim() || null,
          enableInTenant: entry.isAllowed && autoEnableInTenant,
        };
      });

      const res = await apiFetch<{ syncedToTenantDb: boolean; revokedCount: number }>(
        `/api/superadmin/tenants/${tenant.id}/entitlements`,
        {
          method: 'PUT',
          token,
          body: { entitlements: payload },
        },
      );
      await onUpdated();
      toast.success(
        'Módulos del colegio actualizados',
        res.syncedToTenantDb
          ? `Sincronizado en vivo con ${tenant.dbName}.cfg_modulos (${res.revokedCount} bloqueado(s)).`
          : 'Permisos guardados en db_cincod (BD del colegio no accesible en este momento).',
      );
    } catch (err) {
      toast.error('Error actualizando módulos', err instanceof Error ? err.message : '');
    } finally {
      setSavingModules(false);
    }
  }

  async function handleSaveTemplates() {
    if (!canOperate) return;
    setSavingTemplates(true);
    try {
      const payload = templatePackages.map((pkg) => ({
        packageId: pkg.id,
        isAllowed: pkg.isDefault ? true : Boolean(templateDraft[pkg.id]),
      }));
      await apiFetch(`/api/superadmin/tenants/${tenant.id}/templates`, {
        method: 'PUT',
        token,
        body: { templates: payload },
      });
      await onUpdated();
      toast.success('Paquetes de plantillas actualizados', `Permisos PDF guardados para ${tenant.name}.`);
    } catch (err) {
      toast.error('Error guardando plantillas', err instanceof Error ? err.message : '');
    } finally {
      setSavingTemplates(false);
    }
  }

  async function handleRefreshCache() {
    if (!canOperate) return;
    setRefreshingCache(true);
    try {
      await apiFetch(`/api/superadmin/tenants/${tenant.id}/refresh-cache`, {
        method: 'POST',
        token,
      });
      toast.success('Caché y pool LRU reiniciados', `Conexión refrescada para ${tenant.slug}.`);
      await loadHealth();
    } catch (err) {
      toast.error('Error refrescando caché', err instanceof Error ? err.message : '');
    } finally {
      setRefreshingCache(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabecera de la ficha del colegio */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400 hover:text-blue-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al listado de colegios
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-white">{tenant.name}</h1>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                tenant.status === 'ACTIVE'
                  ? 'bg-emerald-900/60 text-emerald-300'
                  : 'bg-red-900/60 text-red-300'
              }`}
            >
              {tenant.status}
            </span>
            <span className="rounded-full bg-blue-900/60 px-2.5 py-0.5 text-[11px] font-bold text-blue-200">
              Plan {tenant.subscriptionPlan}
            </span>
          </div>
          <p className="font-mono text-xs text-slate-400">
            Subdominio: {tenant.subdomain} · BD Aislada: {tenant.dbName} · Preset: {tenant.normativePreset}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={buildTenantPortalUrl(tenant.subdomain, tenant.customDomain).href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Abrir Portal
          </a>
          {canOperate && (
            <button
              type="button"
              onClick={() => void onToggleStatus(tenant)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${
                tenant.status === 'ACTIVE'
                  ? 'bg-red-900/60 text-red-200 hover:bg-red-900'
                  : 'bg-emerald-700 text-white hover:bg-emerald-600'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              {tenant.status === 'ACTIVE' ? 'Suspender Colegio' : 'Activar Colegio'}
            </button>
          )}
        </div>
      </div>

      {/* Contenedor con 4 pestañas */}
      <div className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <FormTabs
          dark
          activeTab={tab}
          onChange={(id) => setTab(id as typeof tab)}
          tabs={[
            {
              id: 'MODULES',
              label: 'Módulos Permitidos',
              icon: Blocks,
              badgeCount: allowedModulesCount,
            },
            {
              id: 'SUBSCRIPTION',
              label: 'Suscripción y Límites',
              icon: CreditCard,
              hasError: Object.values(subErrors).some(Boolean),
            },
            {
              id: 'TEMPLATES',
              label: 'Plantillas PDF Permitidas',
              icon: FileCode2,
              badgeCount: Object.values(templateDraft).filter(Boolean).length,
            },
            {
              id: 'HEALTH',
              label: 'Salud Técnica BD',
              icon: Activity,
            },
          ]}
        />

        {/* PESTAÑA 1: MÓDULOS PERMITIDOS POR COLEGIO (CON SINCRONIZACIÓN A cfg_modulos) */}
        {tab === 'MODULES' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-900/60 bg-blue-950/30 p-4">
              <div className="space-y-1 text-xs text-blue-100">
                <p className="font-semibold">
                  Control SaaS de Módulos (Doble Candado: SuperAdmin → Colegio)
                </p>
                <p className="text-blue-200/80">
                  Los módulos bloqueados aquí se apagan automáticamente en{' '}
                  <code className="text-cyan-300">{tenant.dbName}.cfg_modulos</code> y el colegio no podrá reactivarlos.
                </p>
              </div>
              {canOperate && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => applyPlanPresetToModules(tenant.subscriptionPlan)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-700 bg-blue-900/60 px-3 py-2 text-xs font-semibold text-blue-100 hover:bg-blue-800"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Aplicar Plan {tenant.subscriptionPlan}
                  </button>
                  <button
                    type="button"
                    disabled={savingModules}
                    onClick={() => void handleSaveModules()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingModules ? 'Sincronizando...' : 'Guardar Módulos y Sincronizar BD'}
                  </button>
                </div>
              )}
            </div>

            {canOperate && (
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={autoEnableInTenant}
                  onChange={(e) => setAutoEnableInTenant(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950"
                />
                <span>
                  Al habilitar un módulo aquí, encenderlo automáticamente también en <code>cfg_modulos</code> del colegio.
                </span>
              </label>
            )}

            <div className="space-y-5">
              {modulesByCategory.map(([category, list]) => (
                <div key={category} className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Categoría: {category}
                  </h3>
                  <div className="grid gap-3 md:grid-cols-2">
                    {list.map((mod) => {
                      const entry = moduleDraft[mod.code] ?? { isAllowed: true, reason: '' };
                      const lockedByCore = mod.isCore;
                      return (
                        <div
                          key={mod.id}
                          className={`rounded-xl border p-4 transition ${
                            entry.isAllowed
                              ? 'border-slate-700 bg-slate-950/70'
                              : 'border-red-900/50 bg-red-950/20'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] text-cyan-400">{mod.code}</span>
                                {lockedByCore && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-blue-900/70 px-1.5 py-0.5 text-[10px] font-bold text-blue-200">
                                    <Lock className="h-2.5 w-2.5" />
                                    CORE
                                  </span>
                                )}
                                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                                  Mín: {mod.minPlan}
                                </span>
                              </div>
                              <p className="mt-1 text-sm font-semibold text-white">{mod.name}</p>
                              {mod.description && (
                                <p className="mt-0.5 text-[11px] text-slate-400">{mod.description}</p>
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={lockedByCore || !canOperate}
                              onClick={() =>
                                setModuleDraft((prev) => ({
                                  ...prev,
                                  [mod.code]: {
                                    ...entry,
                                    isAllowed: !entry.isAllowed,
                                  },
                                }))
                              }
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                                entry.isAllowed
                                  ? 'bg-emerald-900/70 text-emerald-200 hover:bg-emerald-800'
                                  : 'bg-red-900/70 text-red-200 hover:bg-red-800'
                              }`}
                            >
                              {entry.isAllowed ? (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  PERMITIDO
                                </>
                              ) : (
                                <>
                                  <XCircle className="h-3.5 w-3.5" />
                                  BLOQUEADO
                                </>
                              )}
                            </button>
                          </div>

                          {!lockedByCore && canOperate && (
                            <input
                              value={entry.reason}
                              onChange={(e) =>
                                setModuleDraft((prev) => ({
                                  ...prev,
                                  [mod.code]: { ...entry, reason: e.target.value },
                                }))
                              }
                              placeholder="Motivo / nota comercial opcional (ej. Incluido por convenio 2026)"
                              className="mt-3 w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PESTAÑA 2: SUSCRIPCIÓN, VIGENCIAS, LÍMITES Y CONTACTO */}
        {tab === 'SUBSCRIPTION' && (
          <form noValidate onSubmit={handleSaveSubscription} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <FormField label="Nombre Institucional" required dark error={subErrors.name}>
                <input
                  disabled={!canOperate}
                  value={subForm.name}
                  onChange={(e) => setSubForm({ ...subForm, name: e.target.value })}
                  className={fieldInputClass(Boolean(subErrors.name), true)}
                />
              </FormField>

              <FormField label="Plan de Suscripción" icon={CreditCard} dark>
                <SearchableSelect
                  disabled={!canOperate}
                  value={subForm.subscriptionPlan}
                  onChange={(e) =>
                    setSubForm({ ...subForm, subscriptionPlan: e.target.value as SubscriptionPlanCode })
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

              <FormField label="Dominio Personalizado (opcional)" icon={Globe} dark>
                <input
                  disabled={!canOperate}
                  placeholder="campus.colegio.edu.co"
                  value={subForm.customDomain}
                  onChange={(e) => setSubForm({ ...subForm, customDomain: e.target.value })}
                  className={fieldInputClass(false, true)}
                />
              </FormField>

              <FormField label="Inicio de Suscripción" icon={Calendar} dark>
                <input
                  disabled={!canOperate}
                  type="date"
                  value={subForm.subscriptionStartsAt}
                  onChange={(e) => setSubForm({ ...subForm, subscriptionStartsAt: e.target.value })}
                  className={fieldInputClass(false, true)}
                />
              </FormField>

              <FormField label="Fecha de Vencimiento" icon={Calendar} dark>
                <input
                  disabled={!canOperate}
                  type="date"
                  value={subForm.subscriptionEndsAt}
                  onChange={(e) => setSubForm({ ...subForm, subscriptionEndsAt: e.target.value })}
                  className={fieldInputClass(false, true)}
                />
              </FormField>

              <FormField
                label="Cupo Máximo de Estudiantes"
                icon={Users}
                dark
                error={subErrors.maxStudents}
              >
                <input
                  disabled={!canOperate}
                  type="number"
                  min={50}
                  max={100000}
                  value={subForm.maxStudents}
                  onChange={(e) => setSubForm({ ...subForm, maxStudents: Number(e.target.value) })}
                  className={fieldInputClass(Boolean(subErrors.maxStudents), true)}
                />
              </FormField>

              <FormField
                label="Cuota de Almacenamiento (MB)"
                icon={HardDrive}
                dark
                error={subErrors.storageQuotaMb}
              >
                <input
                  disabled={!canOperate}
                  type="number"
                  min={512}
                  max={1048576}
                  value={subForm.storageQuotaMb}
                  onChange={(e) =>
                    setSubForm({ ...subForm, storageQuotaMb: Number(e.target.value) })
                  }
                  className={fieldInputClass(Boolean(subErrors.storageQuotaMb), true)}
                />
              </FormField>

              <FormField label="Nombre Contacto Comercial" icon={User} dark>
                <input
                  disabled={!canOperate}
                  value={subForm.contactName}
                  onChange={(e) => setSubForm({ ...subForm, contactName: e.target.value })}
                  className={fieldInputClass(false, true)}
                />
              </FormField>

              <FormField
                label="Correo Contacto"
                icon={Mail}
                dark
                error={subErrors.contactEmail}
              >
                <input
                  disabled={!canOperate}
                  type="email"
                  value={subForm.contactEmail}
                  onChange={(e) => setSubForm({ ...subForm, contactEmail: e.target.value })}
                  className={fieldInputClass(Boolean(subErrors.contactEmail), true)}
                />
              </FormField>

              <FormField label="Teléfono Contacto" icon={Phone} dark>
                <input
                  disabled={!canOperate}
                  value={subForm.contactPhone}
                  onChange={(e) => setSubForm({ ...subForm, contactPhone: e.target.value })}
                  className={fieldInputClass(false, true)}
                />
              </FormField>

              <FormField label="Notas Internas de Soporte / Contrato" dark className="sm:col-span-2">
                <textarea
                  disabled={!canOperate}
                  rows={2}
                  value={subForm.notes}
                  onChange={(e) => setSubForm({ ...subForm, notes: e.target.value })}
                  className={fieldInputClass(false, true)}
                />
              </FormField>
            </div>

            {canOperate && (
              <div className="flex justify-end border-t border-slate-800 pt-4">
                <button
                  type="submit"
                  disabled={savingSub}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {savingSub ? 'Guardando...' : 'Guardar Suscripción y Límites'}
                </button>
              </div>
            )}
          </form>
        )}

        {/* PESTAÑA 3: PLANTILLAS PDF PERMITIDAS */}
        {tab === 'TEMPLATES' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-400">
                Define qué paquetes de plantillas documentales (Boletines, Certificados con QR y Listas PDF) puede seleccionar este colegio.
              </p>
              {canOperate && (
                <button
                  type="button"
                  disabled={savingTemplates}
                  onClick={() => void handleSaveTemplates()}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingTemplates ? 'Guardando...' : 'Guardar Plantillas Permitidas'}
                </button>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {templatePackages.map((pkg) => {
                const allowed = pkg.isDefault ? true : Boolean(templateDraft[pkg.id]);
                return (
                  <div
                    key={pkg.id}
                    className={`rounded-xl border p-4 ${
                      allowed
                        ? 'border-blue-700/60 bg-slate-950/70'
                        : 'border-slate-800 bg-slate-950/30 opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] text-cyan-400">{pkg.code}</span>
                        <h3 className="text-sm font-bold text-white">{pkg.name}</h3>
                        <p className="text-[11px] text-slate-400">Plan mín: {pkg.minPlan}</p>
                      </div>
                      <button
                        type="button"
                        disabled={pkg.isDefault || !canOperate}
                        onClick={() =>
                          setTemplateDraft((prev) => ({ ...prev, [pkg.id]: !allowed }))
                        }
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold disabled:opacity-60 ${
                          allowed
                            ? 'bg-emerald-900/70 text-emerald-200'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {pkg.isDefault ? 'BASE' : allowed ? 'PERMITIDO' : 'BLOQUEADO'}
                      </button>
                    </div>
                    {pkg.description && (
                      <p className="mt-2 text-xs text-slate-400">{pkg.description}</p>
                    )}
                    <ul className="mt-3 space-y-1 text-[11px] text-slate-300">
                      {pkg.items.map((item) => (
                        <li key={item.id}>
                          • {item.name} ({item.category})
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PESTAÑA 4: SALUD TÉCNICA DE LA BD AISLADA */}
        {tab === 'HEALTH' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Shield className="h-4 w-4 text-emerald-400" />
                <span>
                  Solo telemetría técnica agregada. El SuperAdmin nunca accede a notas ni datos personales de estudiantes.
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={loadingHealth}
                  onClick={() => void loadHealth()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingHealth ? 'animate-spin' : ''}`} />
                  Probar Conexión
                </button>
                {canOperate && (
                  <button
                    type="button"
                    disabled={refreshingCache}
                    onClick={() => void handleRefreshCache()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                  >
                    <Database className="h-3.5 w-3.5" />
                    {refreshingCache ? 'Refrescando...' : 'Refrescar Caché / Pool LRU'}
                  </button>
                )}
              </div>
            </div>

            {health ? (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                    <p className="text-[11px] text-slate-400">Conectividad MariaDB</p>
                    <p
                      className={`mt-1 text-lg font-bold ${
                        health.reachable ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {health.reachable ? 'EN LÍNEA' : 'SIN CONEXIÓN'}
                    </p>
                    <p className="text-[11px] text-slate-500">Latencia: {health.latencyMs} ms</p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                    <p className="text-[11px] text-slate-400">Base de Datos Aislada</p>
                    <p className="mt-1 font-mono text-sm font-bold text-cyan-300">{health.dbName}</p>
                    <p className="text-[11px] text-slate-500">
                      {health.dbHost}:{health.dbPort} · KEK v{health.dbKeyVersion}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                    <p className="text-[11px] text-slate-400">Usuarios / Sedes Activas</p>
                    <p className="mt-1 text-lg font-bold text-white">
                      {health.metrics
                        ? `${health.metrics.usersCount} usr · ${health.metrics.campusesCount} sede(s)`
                        : '—'}
                    </p>
                    <p className="text-[11px] text-slate-500">Conteo técnico agregado</p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                    <p className="text-[11px] text-slate-400">Módulos Activos / Archivos</p>
                    <p className="mt-1 text-lg font-bold text-white">
                      {health.metrics
                        ? `${health.metrics.enabledModulesCount} mód · ${health.metrics.storedFilesCount} arch`
                        : '—'}
                    </p>
                    <p className="text-[11px] text-slate-500">En cfg_modulos y storage</p>
                  </div>
                </div>

                {health.error && (
                  <div className="rounded-xl border border-red-900 bg-red-950/50 p-3 text-xs text-red-200">
                    {health.error}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-6 text-center text-xs text-slate-400">
                Consultando estado técnico de la base de datos aislada...
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
