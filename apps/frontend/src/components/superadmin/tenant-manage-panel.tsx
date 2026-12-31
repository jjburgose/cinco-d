'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Award,
  Blocks,
  Calendar,
  CheckCircle2,
  CreditCard,
  Database,
  ExternalLink,
  FileCode2,
  Globe,
  HardDrive,
  Loader2,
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
  type TenantGradingConfigResponse,
  type TenantHealthInfo,
  type TenantItem,
  type TenantModuleEffectiveStatus,
  type TenantModuleLiveStateItem,
  type TenantModulesLiveStateResponse,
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
  const [tab, setTab] = useState<
    'SUBSCRIPTION' | 'MODULES' | 'GRADING' | 'ENROLLMENT' | 'TEMPLATES' | 'HEALTH'
  >('MODULES');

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
  const [modulesLiveState, setModulesLiveState] = useState<TenantModulesLiveStateResponse | null>(
    null,
  );
  const [loadingModulesLive, setLoadingModulesLive] = useState(false);
  const [togglingModuleCode, setTogglingModuleCode] = useState<string | null>(null);
  const [moduleStatusFilter, setModuleStatusFilter] = useState<
    'ALL' | TenantModuleEffectiveStatus
  >('ALL');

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

  interface SuperAdminFormatFamilyItem {
    code: 'BOLETIN_PERIODO' | 'BOLETIN_ANUAL' | 'CERTIFICADOS' | 'FICHA_MATRICULA' | 'PLANILLAS';
    name: string;
    description: string;
    defaultEditable: boolean;
    isEditable: boolean;
    allowedLayoutCodes: string[];
    availableLayouts: Array<{
      code: string;
      name: string;
      description: string;
      isCustom: boolean;
      isExclusive: boolean;
    }>;
  }
  interface CertificateGovernanceLimitsDto {
    allowEditHtml: boolean;
    allowCustomCss: boolean;
    maxCustomCertificates: number | null;
    allowBatchEmission: boolean;
    maxBatchSize: number;
    allowCustomHeaderFooter: boolean;
    allowCustomBankSignatories: boolean;
    maxSignatories: number;
  }
  interface TenantTemplatePolicyResponse {
    tenantId: string;
    subscriptionPlan: SubscriptionPlanCode;
    policy: {
      editableFamilies: SuperAdminFormatFamilyItem['code'][];
      allowedLayoutCodesByFamily: Record<string, string[]>;
      certificateGovernance?: {
        usePlanDefaults: boolean;
        allowEditHtml?: boolean;
        allowCustomCss?: boolean;
        maxCustomCertificates?: number | null;
        allowBatchEmission?: boolean;
        maxBatchSize?: number;
        allowCustomHeaderFooter?: boolean;
        allowCustomBankSignatories?: boolean;
        maxSignatories?: number;
      };
    };
    certificateGovernance: {
      subscriptionPlan: SubscriptionPlanCode;
      isOverridden: boolean;
      familyEditable: boolean;
      planDefaults: CertificateGovernanceLimitsDto;
      effective: CertificateGovernanceLimitsDto;
    };
    families: SuperAdminFormatFamilyItem[];
  }
  const [templatePolicyData, setTemplatePolicyData] =
    useState<TenantTemplatePolicyResponse | null>(null);
  const [loadingTemplatePolicy, setLoadingTemplatePolicy] = useState(false);
  const [savingTemplatePolicy, setSavingTemplatePolicy] = useState(false);
  const [policyEditableDraft, setPolicyEditableDraft] = useState<Record<string, boolean>>({});
  const [policyLayoutsDraft, setPolicyLayoutsDraft] = useState<Record<string, string[]>>({});
  const [certGovUsePlanDefaults, setCertGovUsePlanDefaults] = useState(true);
  const [certGovDraft, setCertGovDraft] = useState<CertificateGovernanceLimitsDto>({
    allowEditHtml: true,
    allowCustomCss: false,
    maxCustomCertificates: 3,
    allowBatchEmission: true,
    maxBatchSize: 50,
    allowCustomHeaderFooter: false,
    allowCustomBankSignatories: true,
    maxSignatories: 3,
  });

  // --- Estado Pestaña: Perfil de Matrícula Interna (BASIC / COMPLETE) ---
  interface TenantEnrollmentConfigResponse {
    tenantId: string;
    subscriptionPlan: SubscriptionPlanCode;
    planIncludesComplete: boolean;
    enrollmentProfile: 'BASIC' | 'COMPLETE';
    policy: {
      enabledSections: string[];
      applyToPublicPortal: false;
      notes?: string | null;
    };
    publicPortalPolicy: 'BASIC_ALWAYS_AGILE';
    catalogs: {
      profiles: Array<{
        code: 'BASIC' | 'COMPLETE';
        name: string;
        shortName: string;
        minPlan: string;
        isDefault: boolean;
        adminFormReady: boolean;
        description: string;
        highlights: string[];
      }>;
      sections: Array<{
        code: string;
        name: string;
        description: string;
        defaultEnabled: boolean;
      }>;
    };
  }
  const [enrollmentConfig, setEnrollmentConfig] =
    useState<TenantEnrollmentConfigResponse | null>(null);
  const [loadingEnrollmentCfg, setLoadingEnrollmentCfg] = useState(false);
  const [savingEnrollmentCfg, setSavingEnrollmentCfg] = useState(false);
  const [enrollmentProfileDraft, setEnrollmentProfileDraft] = useState<'BASIC' | 'COMPLETE'>(
    'BASIC',
  );
  const [enrollmentSectionsDraft, setEnrollmentSectionsDraft] = useState<string[]>([]);
  const [enrollmentNotesDraft, setEnrollmentNotesDraft] = useState('');

  // --- Estado Pestaña 4: Salud Técnica ---
  const [health, setHealth] = useState<TenantHealthInfo | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [refreshingCache, setRefreshingCache] = useState(false);

  // --- Estado Pestaña 5: Evaluación 5D Multi-Modelo (Fase 5A) ---
  const [gradingConfig, setGradingConfig] = useState<TenantGradingConfigResponse | null>(null);
  const [loadingGrading, setLoadingGrading] = useState(false);
  const [savingGrading, setSavingGrading] = useState(false);
  const [gradingDraft, setGradingDraft] = useState<{
    gradingProfile: 'PARTIAL_SIMPLE' | 'PERFORMANCE_ONLY' | 'INTEGRAL_5D';
    allowAttendance: boolean;
    allowBehaviorModule: boolean;
    allowPiarAdjustments: boolean;
    allowQualitativeLevels: boolean;
    allowLessonPlans: boolean;
    allowOnlineAssessments: boolean;
    confirmProfileChangeWithClosedPeriods: boolean;
    reason: string;
  }>({
    gradingProfile: tenant.gradingProfile ?? 'PERFORMANCE_ONLY',
    allowAttendance: tenant.allowAttendance ?? true,
    allowBehaviorModule: tenant.allowBehaviorModule ?? true,
    allowPiarAdjustments: tenant.allowPiarAdjustments ?? true,
    allowQualitativeLevels: tenant.allowQualitativeLevels ?? true,
    allowLessonPlans: tenant.allowLessonPlans ?? false,
    allowOnlineAssessments: tenant.allowOnlineAssessments ?? true,
    confirmProfileChangeWithClosedPeriods: false,
    reason: '',
  });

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

  const loadModulesLiveState = useCallback(async () => {
    setLoadingModulesLive(true);
    try {
      const res = await apiFetch<TenantModulesLiveStateResponse>(
        `/api/superadmin/tenants/${tenant.id}/modules-state`,
        { token },
      );
      setModulesLiveState(res);
    } catch (err) {
      toast.error(
        'No se pudo consultar cfg_modulos del colegio',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoadingModulesLive(false);
    }
  }, [tenant.id, token, toast]);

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

  const loadGradingConfig = useCallback(async () => {
    setLoadingGrading(true);
    try {
      const res = await apiFetch<TenantGradingConfigResponse>(
        `/api/superadmin/tenants/${tenant.id}/grading-config`,
        { token },
      );
      setGradingConfig(res);
      setGradingDraft({
        gradingProfile: res.gradingProfile,
        allowAttendance: res.capabilities.allowAttendance,
        allowBehaviorModule: res.capabilities.allowBehaviorModule,
        allowPiarAdjustments: res.capabilities.allowPiarAdjustments,
        allowQualitativeLevels: res.capabilities.allowQualitativeLevels,
        allowLessonPlans: res.capabilities.allowLessonPlans,
        allowOnlineAssessments: res.capabilities.allowOnlineAssessments ?? true,
        confirmProfileChangeWithClosedPeriods: false,
        reason: '',
      });
    } catch (err) {
      toast.error(
        'No se pudo consultar la configuración de Evaluación 5D',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoadingGrading(false);
    }
  }, [tenant.id, token, toast]);

  async function handleSaveGradingConfig(initializePreset = false) {
    if (!canOperate) return;
    setSavingGrading(true);
    try {
      const updated = await apiFetch<TenantGradingConfigResponse>(
        `/api/superadmin/tenants/${tenant.id}/grading-config`,
        {
          method: 'PATCH',
          token,
          body: {
            gradingProfile: gradingDraft.gradingProfile,
            allowAttendance: gradingDraft.allowAttendance,
            allowBehaviorModule: gradingDraft.allowBehaviorModule,
            allowPiarAdjustments: gradingDraft.allowPiarAdjustments,
            allowQualitativeLevels: gradingDraft.allowQualitativeLevels,
            allowLessonPlans: gradingDraft.allowLessonPlans,
            allowOnlineAssessments: gradingDraft.allowOnlineAssessments,
            initializePreset,
            confirmProfileChangeWithClosedPeriods:
              gradingDraft.confirmProfileChangeWithClosedPeriods,
            reason: gradingDraft.reason.trim() || undefined,
          },
        },
      );
      setGradingConfig(updated);
      setGradingDraft((prev) => ({
        ...prev,
        confirmProfileChangeWithClosedPeriods: false,
        reason: '',
      }));
      await onUpdated();
      toast.success(
        initializePreset ? 'Preset COLOMBIA_MEN inicializado' : 'Perfil de Evaluación 5D guardado',
        updated.warning || `Perfil activo: ${updated.gradingProfile}. Caché del colegio invalidada.`,
      );
    } catch (err) {
      toast.error(
        'No se pudo actualizar la configuración de evaluación',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSavingGrading(false);
    }
  }

  const loadTemplatePolicy = useCallback(async () => {
    setLoadingTemplatePolicy(true);
    try {
      const res = await apiFetch<TenantTemplatePolicyResponse>(
        `/api/superadmin/tenants/${tenant.id}/template-policy`,
        { token },
      );
      setTemplatePolicyData(res);
      const editableMap: Record<string, boolean> = {};
      const layoutsMap: Record<string, string[]> = {};
      for (const fam of res.families) {
        editableMap[fam.code] = fam.isEditable;
        layoutsMap[fam.code] = [...fam.allowedLayoutCodes];
      }
      setPolicyEditableDraft(editableMap);
      setPolicyLayoutsDraft(layoutsMap);
      if (res.certificateGovernance) {
        const useDefaults = !res.certificateGovernance.isOverridden;
        setCertGovUsePlanDefaults(useDefaults);
        setCertGovDraft({
          ...(useDefaults
            ? res.certificateGovernance.planDefaults
            : res.certificateGovernance.effective),
        });
      }
    } catch (err) {
      toast.error(
        'No se pudo consultar la política de formatos PDF',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoadingTemplatePolicy(false);
    }
  }, [tenant.id, token, toast]);

  async function handleSaveTemplatePolicy() {
    if (!canOperate || !templatePolicyData) return;
    setSavingTemplatePolicy(true);
    try {
      const editableFamilies = templatePolicyData.families
        .filter((f) => Boolean(policyEditableDraft[f.code]))
        .map((f) => f.code);
      const allowedLayoutCodesByFamily: Record<string, string[]> = {};
      for (const fam of templatePolicyData.families) {
        const selected = policyLayoutsDraft[fam.code] ?? [];
        if (selected.length > 0 && selected.length < fam.availableLayouts.length) {
          allowedLayoutCodesByFamily[fam.code] = selected;
        }
      }
      const updated = await apiFetch<TenantTemplatePolicyResponse>(
        `/api/superadmin/tenants/${tenant.id}/template-policy`,
        {
          method: 'PATCH',
          token,
          body: {
            editableFamilies,
            allowedLayoutCodesByFamily,
            certificateGovernance: certGovUsePlanDefaults
              ? { usePlanDefaults: true }
              : {
                  usePlanDefaults: false,
                  allowEditHtml: certGovDraft.allowEditHtml,
                  allowCustomCss: certGovDraft.allowEditHtml ? certGovDraft.allowCustomCss : false,
                  maxCustomCertificates: certGovDraft.allowEditHtml
                    ? certGovDraft.maxCustomCertificates
                    : 0,
                  allowBatchEmission: certGovDraft.allowBatchEmission,
                  maxBatchSize: certGovDraft.allowBatchEmission
                    ? Math.max(1, Math.min(500, certGovDraft.maxBatchSize))
                    : 1,
                  allowCustomHeaderFooter: certGovDraft.allowCustomHeaderFooter,
                  allowCustomBankSignatories: certGovDraft.allowCustomBankSignatories,
                  maxSignatories: Math.max(1, Math.min(8, certGovDraft.maxSignatories)),
                },
          },
        },
      );
      setTemplatePolicyData(updated);
      if (updated.certificateGovernance) {
        const useDefaults = !updated.certificateGovernance.isOverridden;
        setCertGovUsePlanDefaults(useDefaults);
        setCertGovDraft({
          ...(useDefaults
            ? updated.certificateGovernance.planDefaults
            : updated.certificateGovernance.effective),
        });
      }
      toast.success(
        'Política de formatos y certificados actualizada',
        'El colegio aplicará de inmediato estos límites y permisos.',
      );
    } catch (err) {
      toast.error('Error guardando política de formatos', err instanceof Error ? err.message : '');
    } finally {
      setSavingTemplatePolicy(false);
    }
  }

  const loadEnrollmentConfig = useCallback(async () => {
    setLoadingEnrollmentCfg(true);
    try {
      const res = await apiFetch<TenantEnrollmentConfigResponse>(
        `/api/superadmin/tenants/${tenant.id}/enrollment-config`,
        { token },
      );
      setEnrollmentConfig(res);
      setEnrollmentProfileDraft(res.enrollmentProfile);
      setEnrollmentSectionsDraft([...res.policy.enabledSections]);
      setEnrollmentNotesDraft(res.policy.notes ?? '');
    } catch (err) {
      toast.error(
        'No se pudo consultar el perfil de Matrícula',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoadingEnrollmentCfg(false);
    }
  }, [tenant.id, token, toast]);

  async function handleSaveEnrollmentConfig() {
    if (!canOperate) return;
    setSavingEnrollmentCfg(true);
    try {
      const updated = await apiFetch<TenantEnrollmentConfigResponse>(
        `/api/superadmin/tenants/${tenant.id}/enrollment-config`,
        {
          method: 'PATCH',
          token,
          body: {
            enrollmentProfile: enrollmentProfileDraft,
            enabledSections: enrollmentSectionsDraft,
            notes: enrollmentNotesDraft.trim() || null,
          },
        },
      );
      setEnrollmentConfig(updated);
      setEnrollmentProfileDraft(updated.enrollmentProfile);
      setEnrollmentSectionsDraft([...updated.policy.enabledSections]);
      setEnrollmentNotesDraft(updated.policy.notes ?? '');
      toast.success(
        'Perfil de Matrícula actualizado',
        updated.enrollmentProfile === 'COMPLETE'
          ? `${tenant.name} quedó configurado con Matrícula Completa interna (${updated.policy.enabledSections.length} bloques).`
          : `${tenant.name} quedó configurado con Matrícula Básica predeterminada.`,
      );
    } catch (err) {
      toast.error(
        'Error guardando perfil de Matrícula',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSavingEnrollmentCfg(false);
    }
  }

  useEffect(() => {
    if (tab === 'MODULES') {
      void loadModulesLiveState();
    } else if (tab === 'GRADING') {
      void loadGradingConfig();
    } else if (tab === 'ENROLLMENT') {
      void loadEnrollmentConfig();
    } else if (tab === 'TEMPLATES') {
      void loadTemplatePolicy();
    } else if (tab === 'HEALTH') {
      void loadHealth();
    }
  }, [
    tab,
    loadHealth,
    loadModulesLiveState,
    loadGradingConfig,
    loadEnrollmentConfig,
    loadTemplatePolicy,
  ]);

  const liveModulesByCode = useMemo(() => {
    const map = new Map<string, TenantModuleLiveStateItem>();
    for (const item of modulesLiveState?.modules ?? []) {
      map.set(item.moduleCode, item);
    }
    return map;
  }, [modulesLiveState]);

  const modulesByCategory = useMemo(() => {
    const groups = new Map<string, GlobalModuleItem[]>();
    for (const mod of globalModules) {
      if (moduleStatusFilter !== 'ALL') {
        const live = liveModulesByCode.get(mod.code);
        if (!live || live.effectiveStatus !== moduleStatusFilter) continue;
      }
      const cat = mod.category || 'GENERAL';
      const arr = groups.get(cat) ?? [];
      arr.push(mod);
      groups.set(cat, arr);
    }
    return Array.from(groups.entries());
  }, [globalModules, liveModulesByCode, moduleStatusFilter]);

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
      const savedEntByCode = new Map(tenant.moduleEntitlements.map((e) => [e.module.code, e]));
      const payload = globalModules.map((mod) => {
        const entry = moduleDraft[mod.code] ?? { isAllowed: true, reason: '' };
        const effectiveAllowed = mod.isCore ? true : entry.isAllowed;
        const wasAllowed = mod.isCore ? true : (savedEntByCode.get(mod.code)?.isAllowed ?? true);
        const liveItem = liveModulesByCode.get(mod.code);
        const isMissingInTenant = liveItem ? !liveItem.tenantRowExists : false;
        const newlyAllowedOrMissing = effectiveAllowed && (!wasAllowed || isMissingInTenant);
        return {
          moduleCode: mod.code,
          isAllowed: effectiveAllowed,
          reason: entry.reason.trim() || null,
          enableInTenant: autoEnableInTenant && newlyAllowedOrMissing,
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
      await loadModulesLiveState();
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

  async function handleToggleTenantModuleState(mod: GlobalModuleItem, nextEnabled: boolean) {
    if (!canOperate) return;
    setTogglingModuleCode(mod.code);
    try {
      const updated = await apiFetch<TenantModulesLiveStateResponse>(
        `/api/superadmin/tenants/${tenant.id}/modules/${mod.code}/tenant-state`,
        {
          method: 'PATCH',
          token,
          body: { isEnabled: nextEnabled },
        },
      );
      setModulesLiveState(updated);
      toast.success(
        nextEnabled ? 'Módulo encendido en el colegio' : 'Módulo apagado en el colegio',
        `${mod.name} (${mod.code}) ahora está ${nextEnabled ? 'activo' : 'apagado'} en ${tenant.dbName}.cfg_modulos.`,
      );
    } catch (err) {
      toast.error(
        'No se pudo cambiar el estado en el colegio',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setTogglingModuleCode(null);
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
              id: 'GRADING',
              label: 'Evaluación 5D',
              icon: Award,
            },
            {
              id: 'ENROLLMENT',
              label: 'Perfil de Matrícula',
              icon: Users,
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
                  Control SaaS de Módulos (Doble Candado: Plan Maestro → Interruptor del Colegio)
                </p>
                <p className="text-blue-200/80">
                  Compara en vivo el permiso del plan (<code>ten_modulos_habilitados</code>) con el interruptor
                  real de <code className="text-cyan-300">{tenant.dbName}.cfg_modulos</code>. Un módulo
                  permitido aquí puede estar apagado internamente por el colegio.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loadingModulesLive}
                  onClick={() => void loadModulesLiveState()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingModulesLive ? 'animate-spin' : ''}`} />
                  Estado en vivo
                </button>
                {canOperate && (
                  <>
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
                  </>
                )}
              </div>
            </div>

            {/* Resumen en vivo de doble candado + filtros rápidos */}
            {modulesLiveState && (
              <div className="space-y-3">
                {!modulesLiveState.reachable ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-800/70 bg-amber-950/30 p-3.5 text-xs text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <p className="font-semibold">
                        No fue posible leer <code>{modulesLiveState.dbName}.cfg_modulos</code> en vivo.
                      </p>
                      <p className="mt-0.5 text-amber-300/80">
                        {modulesLiveState.error ?? 'Verifica la conexión a MariaDB o el estado del colegio.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setModuleStatusFilter('ALL')}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        moduleStatusFilter === 'ALL'
                          ? 'border-blue-500 bg-blue-900/60 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      Todos ({modulesLiveState.summary.total})
                    </button>
                    <button
                      type="button"
                      onClick={() => setModuleStatusFilter('ACTIVE_IN_TENANT')}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        moduleStatusFilter === 'ACTIVE_IN_TENANT'
                          ? 'border-emerald-500 bg-emerald-900/60 text-emerald-100'
                          : 'border-emerald-900/70 bg-emerald-950/30 text-emerald-300 hover:border-emerald-700'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      Activos en colegio ({modulesLiveState.summary.activeInTenant})
                    </button>
                    <button
                      type="button"
                      onClick={() => setModuleStatusFilter('ALLOWED_BUT_OFF_IN_TENANT')}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        moduleStatusFilter === 'ALLOWED_BUT_OFF_IN_TENANT'
                          ? 'border-amber-500 bg-amber-900/60 text-amber-100'
                          : 'border-amber-900/70 bg-amber-950/30 text-amber-300 hover:border-amber-700'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full bg-amber-400" />
                      Permitidos · Apagados en colegio ({modulesLiveState.summary.allowedButOffInTenant})
                    </button>
                    {modulesLiveState.summary.missingInTenantDb > 0 && (
                      <button
                        type="button"
                        onClick={() => setModuleStatusFilter('MISSING_IN_TENANT_DB')}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                          moduleStatusFilter === 'MISSING_IN_TENANT_DB'
                            ? 'border-orange-500 bg-orange-900/60 text-orange-100'
                            : 'border-orange-900/70 bg-orange-950/30 text-orange-300 hover:border-orange-700'
                        }`}
                      >
                        <span className="h-2 w-2 rounded-full bg-orange-400" />
                        Sin fila en BD colegio ({modulesLiveState.summary.missingInTenantDb})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setModuleStatusFilter('BLOCKED_BY_PLAN')}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        moduleStatusFilter === 'BLOCKED_BY_PLAN'
                          ? 'border-red-500 bg-red-900/60 text-red-100'
                          : 'border-red-900/70 bg-red-950/30 text-red-300 hover:border-red-700'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full bg-red-400" />
                      Bloqueados por plan ({modulesLiveState.summary.blockedByPlan})
                    </button>
                  </div>
                )}

                {modulesLiveState.reachable && modulesLiveState.summary.driftCount > 0 && (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-800/70 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      Hay <strong>{modulesLiveState.summary.driftCount}</strong> módulo(s) bloqueado(s) por plan que
                      siguen encendidos en <code>cfg_modulos</code>. Pulsa{' '}
                      <strong>Guardar Módulos y Sincronizar BD</strong> para alinearlos.
                    </span>
                  </div>
                )}
              </div>
            )}

            {canOperate && (
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={autoEnableInTenant}
                  onChange={(e) => setAutoEnableInTenant(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950"
                />
                <span>
                  Al habilitar un módulo bloqueado (o sin fila en BD), encenderlo automáticamente en{' '}
                  <code>cfg_modulos</code> del colegio (sin sobrescribir los que el colegio apagó manualmente).
                </span>
              </label>
            )}

            {modulesByCategory.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/50 py-10 text-center text-xs text-slate-400">
                No hay módulos que coincidan con el filtro seleccionado.
              </div>
            ) : (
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
                      const live = liveModulesByCode.get(mod.code);
                      const isToggling = togglingModuleCode === mod.code;
                      const hasUnsavedPlanChange =
                        live !== undefined && entry.isAllowed !== live.isAllowedByPlan;

                      const liveBadge = !live
                        ? loadingModulesLive
                          ? {
                              cls: 'border-slate-700 bg-slate-900 text-slate-400',
                              dot: 'bg-slate-500',
                              label: 'Consultando BD colegio...',
                            }
                          : null
                        : live.effectiveStatus === 'ACTIVE_IN_TENANT'
                          ? {
                              cls: 'border-emerald-800/80 bg-emerald-950/50 text-emerald-300',
                              dot: 'bg-emerald-400',
                              label: 'Activo en el colegio',
                            }
                          : live.effectiveStatus === 'ALLOWED_BUT_OFF_IN_TENANT'
                            ? {
                                cls: 'border-amber-800/80 bg-amber-950/50 text-amber-200',
                                dot: 'bg-amber-400',
                                label: 'Permitido por plan · Apagado en el colegio',
                              }
                            : live.effectiveStatus === 'MISSING_IN_TENANT_DB'
                              ? {
                                  cls: 'border-orange-800/80 bg-orange-950/50 text-orange-200',
                                  dot: 'bg-orange-400',
                                  label: 'Permitido por plan · Sin fila en cfg_modulos',
                                }
                              : live.effectiveStatus === 'BLOCKED_BY_PLAN'
                                ? {
                                    cls: live.hasDrift
                                      ? 'border-amber-700 bg-amber-950/50 text-amber-200'
                                      : 'border-red-900/70 bg-red-950/40 text-red-300',
                                    dot: live.hasDrift ? 'bg-amber-400' : 'bg-red-400',
                                    label: live.hasDrift
                                      ? 'Bloqueado por plan · Aún encendido en BD'
                                      : 'Bloqueado por plan · Apagado en colegio',
                                  }
                                : {
                                    cls: 'border-slate-700 bg-slate-900 text-slate-400',
                                    dot: 'bg-slate-500',
                                    label: 'BD del colegio no accesible',
                                  };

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
                                {hasUnsavedPlanChange && (
                                  <span className="rounded bg-blue-900/80 px-1.5 py-0.5 text-[10px] font-bold text-blue-200">
                                    Cambio sin guardar
                                  </span>
                                )}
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

                          {/* Estado real en cfg_modulos de la BD del colegio */}
                          {liveBadge && (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${liveBadge.cls}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${liveBadge.dot}`} />
                                {liveBadge.label}
                              </span>

                              {canOperate &&
                                modulesLiveState?.reachable &&
                                live &&
                                live.isAllowedByPlan &&
                                entry.isAllowed &&
                                !lockedByCore && (
                                  <button
                                    type="button"
                                    disabled={isToggling}
                                    onClick={() =>
                                      void handleToggleTenantModuleState(mod, live.tenantIsEnabled !== true)
                                    }
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition disabled:opacity-50 ${
                                      live.tenantIsEnabled === true
                                        ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-amber-600 hover:text-amber-200'
                                        : 'border-emerald-700/80 bg-emerald-950/60 text-emerald-200 hover:bg-emerald-900/70'
                                    }`}
                                  >
                                    {isToggling ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Power className="h-3 w-3" />
                                    )}
                                    {live.tenantIsEnabled === true
                                      ? 'Apagar en colegio'
                                      : 'Encender en colegio'}
                                  </button>
                                )}
                            </div>
                          )}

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
            )}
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

        {/* PESTAÑA: PERFIL DE MATRÍCULA INTERNA (BASIC / COMPLETE) */}
        {tab === 'ENROLLMENT' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-900/60 bg-cyan-950/30 p-4">
              <div className="space-y-1 text-xs text-cyan-100">
                <p className="font-semibold">
                  Perfil de Inscripción y Matrícula Interna (Secretaría / Admin)
                </p>
                <p className="text-cyan-200/80">
                  La <strong>Matrícula Básica</strong> viene activa por defecto para todos los
                  colegios. La <strong>Matrícula Completa (Ficha Integral)</strong> está pensada
                  para planes superiores (<code>PREMIUM</code> / <code>ENTERPRISE</code>) y se
                  diligencia únicamente de forma interna al matricular — el portal público{' '}
                  <code>/inscripciones</code> permanece siempre ágil para el acudiente.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loadingEnrollmentCfg}
                  onClick={() => void loadEnrollmentConfig()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loadingEnrollmentCfg ? 'animate-spin' : ''}`}
                  />
                  Recargar
                </button>
                {canOperate && (
                  <button
                    type="button"
                    disabled={savingEnrollmentCfg || !enrollmentConfig}
                    onClick={() => void handleSaveEnrollmentConfig()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingEnrollmentCfg ? 'Guardando...' : 'Guardar Perfil de Matrícula'}
                  </button>
                )}
              </div>
            </div>

            {loadingEnrollmentCfg && !enrollmentConfig ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Cargando configuración de matrícula del colegio...
              </p>
            ) : (
              <>
                {/* Tarjetas de Perfil: BASIC vs COMPLETE */}
                <div className="grid gap-4 md:grid-cols-2">
                  {(enrollmentConfig?.catalogs.profiles ?? []).map((prof) => {
                    const selected = enrollmentProfileDraft === prof.code;
                    const planMismatch =
                      prof.code === 'COMPLETE' && !enrollmentConfig?.planIncludesComplete;
                    return (
                      <button
                        key={prof.code}
                        type="button"
                        disabled={!canOperate}
                        onClick={() => setEnrollmentProfileDraft(prof.code)}
                        className={`flex flex-col justify-between rounded-xl border p-4 text-left transition disabled:opacity-60 ${
                          selected
                            ? prof.code === 'COMPLETE'
                              ? 'border-cyan-500 bg-cyan-950/40 ring-1 ring-cyan-500/40'
                              : 'border-emerald-500 bg-emerald-950/35 ring-1 ring-emerald-500/40'
                            : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-bold text-cyan-400">
                              {prof.code}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                                Plan mín: {prof.minPlan}
                              </span>
                              {prof.isDefault && (
                                <span className="rounded-full bg-emerald-900/70 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                                  PREDETERMINADA
                                </span>
                              )}
                              {!prof.adminFormReady && (
                                <span className="rounded-full bg-amber-900/70 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                                  FORMULARIO /admin PENDIENTE (FASE 7B)
                                </span>
                              )}
                            </div>
                          </div>

                          <h3 className="text-sm font-bold text-white">{prof.name}</h3>
                          <p className="text-xs leading-relaxed text-slate-300">
                            {prof.description}
                          </p>

                          <ul className="space-y-1 pt-1 text-[11px] text-slate-400">
                            {prof.highlights.map((h, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                <span>{h}</span>
                              </li>
                            ))}
                          </ul>

                          {selected && planMismatch && (
                            <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-800/70 bg-amber-950/50 p-2.5 text-[11px] text-amber-200">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                              <span>
                                Este colegio tiene plan{' '}
                                <strong>{enrollmentConfig?.subscriptionPlan}</strong>. Como
                                SuperAdmin puedes habilitarle Matrícula Completa manualmente como
                                excepción o beneficio adicional.
                              </span>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Bloques internos habilitados para Matrícula Completa */}
                {enrollmentProfileDraft === 'COMPLETE' && (
                  <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-white">
                          Bloques de Datos Habilitados en Matrícula Completa (Uso Interno /admin)
                        </h4>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          Estos bloques quedarán activos automáticamente cuando se despliegue el
                          asistente completo en Secretaría (Fase 7B). El portal público{' '}
                          <code>/inscripciones</code> siempre seguirá en modo ágil.
                        </p>
                      </div>
                      <span className="rounded-full bg-cyan-900/60 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200">
                        {enrollmentSectionsDraft.length} /{' '}
                        {enrollmentConfig?.catalogs.sections.length ?? 0} bloques
                      </span>
                    </div>

                    <div className="grid gap-2.5 md:grid-cols-2">
                      {(enrollmentConfig?.catalogs.sections ?? []).map((sec) => {
                        const checked = enrollmentSectionsDraft.includes(sec.code);
                        return (
                          <label
                            key={sec.code}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs transition ${
                              checked
                                ? 'border-cyan-800/70 bg-cyan-950/30 text-slate-100'
                                : 'border-slate-800 bg-slate-900/40 text-slate-400'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={!canOperate}
                              checked={checked}
                              onChange={(e) => {
                                const on = e.target.checked;
                                setEnrollmentSectionsDraft((prev) =>
                                  on
                                    ? Array.from(new Set([...prev, sec.code]))
                                    : prev.filter((c) => c !== sec.code),
                                );
                              }}
                              className="mt-0.5 h-4 w-4 rounded accent-cyan-500"
                            />
                            <div>
                              <p className="font-semibold text-white">{sec.name}</p>
                              <p className="mt-0.5 text-[11px] text-slate-400">{sec.description}</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Nota interna de política */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                  <FormField
                    dark
                    label="Observaciones internas de habilitación (opcional)"
                    hint="Visible únicamente en SuperAdmin (ej. motivo de habilitación especial por convenio o plan)."
                  >
                    <input
                      type="text"
                      disabled={!canOperate}
                      value={enrollmentNotesDraft}
                      onChange={(e) => setEnrollmentNotesDraft(e.target.value)}
                      placeholder="Ej. Habilitada Matrícula Completa incluida en Plan Premium 2027"
                      className={fieldInputClass(false, true)}
                    />
                  </FormField>
                </div>
              </>
            )}
          </div>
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

            {/* Gobierno de Formatos Editables y Plantillas Autorizadas por Familia */}
            <div className="mt-6 space-y-4 rounded-xl border border-slate-800 bg-slate-950/60 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Gobierno de Formatos Editables y Catálogo por Familia
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Controla en qué formatos el administrador del colegio puede cambiar de plantilla
                    (y opcionalmente limita la lista exacta de plantillas visibles por formato).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={loadingTemplatePolicy}
                    onClick={() => void loadTemplatePolicy()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${loadingTemplatePolicy ? 'animate-spin' : ''}`}
                    />
                    Recargar
                  </button>
                  {canOperate && (
                    <button
                      type="button"
                      disabled={savingTemplatePolicy || !templatePolicyData}
                      onClick={() => void handleSaveTemplatePolicy()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingTemplatePolicy ? 'Guardando...' : 'Guardar Política de Formatos'}
                    </button>
                  )}
                </div>
              </div>

              {loadingTemplatePolicy && !templatePolicyData ? (
                <p className="py-4 text-center text-xs text-slate-400">
                  Cargando política de formatos...
                </p>
              ) : (
                <div className="space-y-3">
                  {(templatePolicyData?.families ?? []).map((fam) => {
                    const isEditable = Boolean(policyEditableDraft[fam.code]);
                    const selectedCodes = policyLayoutsDraft[fam.code] ?? [];
                    const allAllowed = selectedCodes.length === 0;

                    return (
                      <div
                        key={fam.code}
                        className={`rounded-xl border p-4 transition ${
                          isEditable
                            ? 'border-emerald-800/60 bg-slate-900/80'
                            : 'border-slate-800 bg-slate-900/40'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="text-xs font-bold text-white">{fam.name}</h4>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  isEditable
                                    ? 'bg-emerald-900/70 text-emerald-200'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {isEditable ? 'EDITABLE POR COLEGIO' : 'FIJO POR PLATAFORMA'}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-400">{fam.description}</p>
                          </div>

                          <button
                            type="button"
                            disabled={!canOperate}
                            onClick={() =>
                              setPolicyEditableDraft((prev) => ({
                                ...prev,
                                [fam.code]: !isEditable,
                              }))
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${
                              isEditable
                                ? 'border-emerald-700 bg-emerald-950/80 text-emerald-200 hover:bg-emerald-900/70'
                                : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {isEditable ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Cambio Habilitado
                              </>
                            ) : (
                              <>
                                <Lock className="h-3.5 w-3.5" />
                                Cambio Bloqueado
                              </>
                            )}
                          </button>
                        </div>

                        {isEditable && fam.code !== 'CERTIFICADOS' && fam.availableLayouts.length > 0 && (
                          <div className="mt-3 border-t border-slate-800 pt-3">
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-slate-300">
                                Plantillas habilitadas en el selector ({allAllowed ? `Todas (${fam.availableLayouts.length})` : `${selectedCodes.length} de ${fam.availableLayouts.length}`}):
                              </span>
                              {!allAllowed && canOperate && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPolicyLayoutsDraft((prev) => ({ ...prev, [fam.code]: [] }))
                                  }
                                  className="text-cyan-400 hover:underline"
                                >
                                  Habilitar todas
                                </button>
                              )}
                            </div>

                            <div className="grid gap-2 sm:grid-cols-2">
                              {fam.availableLayouts.map((lay) => {
                                const checked = allAllowed || selectedCodes.includes(lay.code);
                                return (
                                  <label
                                    key={lay.code}
                                    className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-[11px] transition ${
                                      checked
                                        ? 'border-blue-800/70 bg-blue-950/30 text-slate-100'
                                        : 'border-slate-800 bg-slate-950/50 text-slate-500'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={!canOperate}
                                      checked={checked}
                                      onChange={(e) => {
                                        const isOn = e.target.checked;
                                        setPolicyLayoutsDraft((prev) => {
                                          const baseList =
                                            (prev[fam.code] ?? []).length === 0
                                              ? fam.availableLayouts.map((l) => l.code)
                                              : [...(prev[fam.code] ?? [])];
                                          let next: string[];
                                          if (isOn) {
                                            next = Array.from(new Set([...baseList, lay.code]));
                                          } else {
                                            next = baseList.filter((c) => c !== lay.code);
                                            // Garantizar al menos 1 plantilla habilitada
                                            if (next.length === 0) return prev;
                                          }
                                          if (next.length >= fam.availableLayouts.length) {
                                            return { ...prev, [fam.code]: [] };
                                          }
                                          return { ...prev, [fam.code]: next };
                                        });
                                      }}
                                      className="mt-0.5 h-3.5 w-3.5 rounded accent-blue-500"
                                    />
                                    <span className="min-w-0">
                                      <strong className="block truncate">{lay.name}</strong>
                                      {lay.isCustom && (
                                        <span className="text-[10px] text-amber-300">
                                          {lay.isExclusive ? 'Exclusiva del colegio' : 'A medida'}
                                        </span>
                                      )}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Gobernanza granular de Certificados por Plan + Excepciones */}
                  {templatePolicyData?.certificateGovernance && (
                    <div className="mt-4 rounded-xl border border-indigo-800/60 bg-slate-900/90 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-xs font-bold text-white">
                              Límites y Permisos de Certificados (Editor HTML y Emisión)
                            </h4>
                            <span className="rounded-full bg-indigo-900/80 px-2 py-0.5 text-[10px] font-bold text-indigo-200">
                              Plan {templatePolicyData.certificateGovernance.subscriptionPlan}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                certGovUsePlanDefaults
                                  ? 'bg-slate-800 text-slate-300'
                                  : 'bg-amber-900/70 text-amber-200'
                              }`}
                            >
                              {certGovUsePlanDefaults
                                ? 'Heredado del Plan'
                                : 'Excepción Personalizada'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            Los 5 certificados oficiales con QR y consecutivo anual están incluidos
                            en todos los planes. Aquí controlas edición HTML/CSS, certificados
                            personalizados, lotes y firmas.
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 rounded-lg bg-slate-950 p-1 text-[11px] font-semibold">
                          <button
                            type="button"
                            disabled={!canOperate}
                            onClick={() => {
                              setCertGovUsePlanDefaults(true);
                              setCertGovDraft({
                                ...templatePolicyData.certificateGovernance.planDefaults,
                              });
                            }}
                            className={`rounded-md px-2.5 py-1 transition ${
                              certGovUsePlanDefaults
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            Predeterminado del plan
                          </button>
                          <button
                            type="button"
                            disabled={!canOperate}
                            onClick={() => setCertGovUsePlanDefaults(false)}
                            className={`rounded-md px-2.5 py-1 transition ${
                              !certGovUsePlanDefaults
                                ? 'bg-amber-600 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            Excepción colegio
                          </button>
                        </div>
                      </div>

                      {!policyEditableDraft.CERTIFICADOS && (
                        <div className="mt-3 rounded-lg border border-amber-800/70 bg-amber-950/40 px-3 py-2 text-[11px] text-amber-200">
                          La familia <strong>Certificados</strong> arriba está en{' '}
                          <strong>Cambio Bloqueado</strong>: la edición HTML/CSS y creación de
                          certificados personalizados permanecerán bloqueadas aunque el plan las
                          incluya (la emisión oficial y límite de lotes siguen vigentes).
                        </div>
                      )}

                      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <label
                          className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                            certGovUsePlanDefaults
                              ? 'border-slate-800 bg-slate-950/40 text-slate-400'
                              : 'cursor-pointer border-slate-700 bg-slate-950/80 text-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!canOperate || certGovUsePlanDefaults}
                            checked={certGovDraft.allowEditHtml}
                            onChange={(e) => {
                              const next = e.target.checked;
                              setCertGovDraft((prev) => ({
                                ...prev,
                                allowEditHtml: next,
                                allowCustomCss: next ? prev.allowCustomCss : false,
                                maxCustomCertificates: next ? prev.maxCustomCertificates : 0,
                              }));
                            }}
                            className="mt-0.5 h-4 w-4 accent-indigo-500"
                          />
                          <span>
                            <strong className="block">Editar código HTML</strong>
                            <span className="text-[10.5px] text-slate-400">
                              Modificar los 5 certificados oficiales (+ restaurar original).
                            </span>
                          </span>
                        </label>

                        <label
                          className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                            certGovUsePlanDefaults || !certGovDraft.allowEditHtml
                              ? 'border-slate-800 bg-slate-950/40 text-slate-400'
                              : 'cursor-pointer border-slate-700 bg-slate-950/80 text-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={
                              !canOperate || certGovUsePlanDefaults || !certGovDraft.allowEditHtml
                            }
                            checked={certGovDraft.allowEditHtml && certGovDraft.allowCustomCss}
                            onChange={(e) =>
                              setCertGovDraft((prev) => ({
                                ...prev,
                                allowCustomCss: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 accent-indigo-500"
                          />
                          <span>
                            <strong className="block">Editor de CSS personalizado</strong>
                            <span className="text-[10.5px] text-slate-400">
                              Modificar hoja de estilos propia por certificado.
                            </span>
                          </span>
                        </label>

                        <label
                          className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                            certGovUsePlanDefaults
                              ? 'border-slate-800 bg-slate-950/40 text-slate-400'
                              : 'cursor-pointer border-slate-700 bg-slate-950/80 text-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!canOperate || certGovUsePlanDefaults}
                            checked={certGovDraft.allowCustomHeaderFooter}
                            onChange={(e) =>
                              setCertGovDraft((prev) => ({
                                ...prev,
                                allowCustomHeaderFooter: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 accent-indigo-500"
                          />
                          <span>
                            <strong className="block">Encabezado / Pie propio</strong>
                            <span className="text-[10.5px] text-slate-400">
                              Elegir preset de encabezado y pie independiente por certificado.
                            </span>
                          </span>
                        </label>

                        <div
                          className={`rounded-lg border p-3 text-xs ${
                            certGovUsePlanDefaults || !certGovDraft.allowEditHtml
                              ? 'border-slate-800 bg-slate-950/40 text-slate-400'
                              : 'border-slate-700 bg-slate-950/80 text-slate-100'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <strong className="text-[11.5px]">Certificados personalizados</strong>
                            <label className="inline-flex items-center gap-1 text-[10.5px] text-indigo-300">
                              <input
                                type="checkbox"
                                disabled={
                                  !canOperate ||
                                  certGovUsePlanDefaults ||
                                  !certGovDraft.allowEditHtml
                                }
                                checked={
                                  certGovDraft.allowEditHtml &&
                                  certGovDraft.maxCustomCertificates === null
                                }
                                onChange={(e) =>
                                  setCertGovDraft((prev) => ({
                                    ...prev,
                                    maxCustomCertificates: e.target.checked ? null : 3,
                                  }))
                                }
                                className="h-3.5 w-3.5 accent-indigo-500"
                              />
                              Ilimitados
                            </label>
                          </div>
                          {certGovDraft.maxCustomCertificates === null &&
                          certGovDraft.allowEditHtml ? (
                            <div className="mt-2 rounded bg-indigo-950/60 px-2.5 py-1.5 text-[11px] font-bold text-indigo-200">
                              Sin límite (Ilimitados)
                            </div>
                          ) : (
                            <input
                              type="number"
                              min={0}
                              max={500}
                              disabled={
                                !canOperate ||
                                certGovUsePlanDefaults ||
                                !certGovDraft.allowEditHtml
                              }
                              value={
                                certGovDraft.allowEditHtml
                                  ? (certGovDraft.maxCustomCertificates ?? 0)
                                  : 0
                              }
                              onChange={(e) =>
                                setCertGovDraft((prev) => ({
                                  ...prev,
                                  maxCustomCertificates: Math.max(
                                    0,
                                    Math.min(500, Number(e.target.value) || 0),
                                  ),
                                }))
                              }
                              className="mt-1.5 w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white disabled:opacity-50"
                            />
                          )}
                        </div>

                        <div
                          className={`rounded-lg border p-3 text-xs ${
                            certGovUsePlanDefaults
                              ? 'border-slate-800 bg-slate-950/40 text-slate-400'
                              : 'border-slate-700 bg-slate-950/80 text-slate-100'
                          }`}
                        >
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={!canOperate || certGovUsePlanDefaults}
                              checked={certGovDraft.allowBatchEmission}
                              onChange={(e) => {
                                const on = e.target.checked;
                                setCertGovDraft((prev) => ({
                                  ...prev,
                                  allowBatchEmission: on,
                                  maxBatchSize: on ? Math.max(2, prev.maxBatchSize || 50) : 1,
                                }));
                              }}
                              className="h-4 w-4 accent-indigo-500"
                            />
                            <strong>Emisión por lote (grupo)</strong>
                          </label>
                          <div className="mt-1.5 flex items-center gap-2">
                            <span className="text-[10.5px] text-slate-400">Máx. por lote:</span>
                            <input
                              type="number"
                              min={1}
                              max={500}
                              disabled={
                                !canOperate ||
                                certGovUsePlanDefaults ||
                                !certGovDraft.allowBatchEmission
                              }
                              value={
                                certGovDraft.allowBatchEmission ? certGovDraft.maxBatchSize : 1
                              }
                              onChange={(e) =>
                                setCertGovDraft((prev) => ({
                                  ...prev,
                                  maxBatchSize: Math.max(
                                    1,
                                    Math.min(500, Number(e.target.value) || 1),
                                  ),
                                }))
                              }
                              className="w-24 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50"
                            />
                          </div>
                        </div>

                        <div
                          className={`rounded-lg border p-3 text-xs ${
                            certGovUsePlanDefaults
                              ? 'border-slate-800 bg-slate-950/40 text-slate-400'
                              : 'border-slate-700 bg-slate-950/80 text-slate-100'
                          }`}
                        >
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={!canOperate || certGovUsePlanDefaults}
                              checked={certGovDraft.allowCustomBankSignatories}
                              onChange={(e) =>
                                setCertGovDraft((prev) => ({
                                  ...prev,
                                  allowCustomBankSignatories: e.target.checked,
                                }))
                              }
                              className="h-4 w-4 accent-indigo-500"
                            />
                            <strong>Firmantes del banco propio</strong>
                          </label>
                          <div className="mt-1.5 flex items-center gap-2">
                            <span className="text-[10.5px] text-slate-400">Máx. firmantes:</span>
                            <input
                              type="number"
                              min={1}
                              max={8}
                              disabled={!canOperate || certGovUsePlanDefaults}
                              value={certGovDraft.maxSignatories}
                              onChange={(e) =>
                                setCertGovDraft((prev) => ({
                                  ...prev,
                                  maxSignatories: Math.max(
                                    1,
                                    Math.min(8, Number(e.target.value) || 2),
                                  ),
                                }))
                              }
                              className="w-20 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* PESTAÑA: EVALUACIÓN 5D MULTI-MODELO Y CAPACIDADES (FASE 5A) */}
        {tab === 'GRADING' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-900/60 bg-indigo-950/30 p-4">
              <div className="space-y-1 text-xs text-indigo-100">
                <p className="font-semibold">
                  Motor de Calificaciones Multi-Modelo (Perfil SIEE + Capacidades por Colegio)
                </p>
                <p className="text-indigo-200/80">
                  Define el perfil de evaluación institucional de{' '}
                  <code className="text-cyan-300">{tenant.dbName}</code> y controla qué capacidades
                  operativas verá el Administrador del Colegio.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loadingGrading}
                  onClick={() => void loadGradingConfig()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingGrading ? 'animate-spin' : ''}`} />
                  Recargar estado
                </button>
                {canOperate && (
                  <>
                    <button
                      type="button"
                      disabled={savingGrading}
                      onClick={() => void handleSaveGradingConfig(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-900/60 px-3 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Inicializar Preset COLOMBIA_MEN
                    </button>
                    <button
                      type="button"
                      disabled={savingGrading}
                      onClick={() => void handleSaveGradingConfig(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingGrading ? 'Guardando...' : 'Guardar Perfil y Capacidades'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {loadingGrading && !gradingConfig ? (
              <div className="flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950 p-10 text-xs text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Consultando estado SIEE de {tenant.dbName}...
              </div>
            ) : gradingConfig ? (
              <>
                {/* Estado en vivo en la BD del colegio */}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                    <p className="text-[11px] text-slate-400">Escala SIEE en {tenant.dbName}</p>
                    <p className="mt-1 text-sm font-bold text-white">
                      {gradingConfig.tenantInspection.activeScale
                        ? `${gradingConfig.tenantInspection.activeScale.minScore} – ${gradingConfig.tenantInspection.activeScale.maxScore} (Aprueba ${gradingConfig.tenantInspection.activeScale.passingScore})`
                        : 'Sin escala SIEE inicializada'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {gradingConfig.tenantInspection.activeScale
                        ? `${gradingConfig.tenantInspection.activeScale.levelsCount} nivel(es) · Regla: ${gradingConfig.tenantInspection.activeScale.periodRecoveryRule}`
                        : 'Usa "Inicializar Preset COLOMBIA_MEN" para precargarla.'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                    <p className="text-[11px] text-slate-400">Periodos Académicos</p>
                    <p className="mt-1 text-sm font-bold text-white">
                      {gradingConfig.tenantInspection.periodsCount} periodo(s) configurado(s)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {gradingConfig.tenantInspection.closedPeriodsCount} cerrado(s) actualmente
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                    <p className="text-[11px] text-slate-400">Perfil Activo Guardado</p>
                    <p className="mt-1 font-mono text-sm font-bold text-cyan-300">
                      {gradingConfig.gradingProfile}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {gradingConfig.tenantInspection.reachable
                        ? 'BD del colegio accesible en vivo'
                        : gradingConfig.tenantInspection.error || 'BD no accesible'}
                    </p>
                  </div>
                </div>

                {/* Tarjetas de selección de perfil */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    1. Perfil de Evaluación Institucional (grading_profile)
                  </h3>
                  <div className="grid gap-3 lg:grid-cols-3">
                    {gradingConfig.catalog.map((profile) => {
                      const selected = gradingDraft.gradingProfile === profile.code;
                      return (
                        <button
                          key={profile.code}
                          type="button"
                          disabled={!canOperate}
                          onClick={() =>
                            setGradingDraft((prev) => ({
                              ...prev,
                              gradingProfile: profile.code,
                            }))
                          }
                          className={`flex flex-col items-start rounded-xl border p-4 text-left transition ${
                            selected
                              ? 'border-blue-500 bg-blue-950/50 ring-1 ring-blue-500'
                              : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-bold text-cyan-300">
                              {profile.code}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                profile.isReady
                                  ? 'bg-emerald-900/70 text-emerald-200'
                                  : 'bg-amber-900/60 text-amber-200'
                              }`}
                            >
                              {profile.isReady ? `Activo (${profile.phase})` : `Fase ${profile.phase}`}
                            </span>
                          </div>
                          <p className="mt-2 text-sm font-bold text-white">{profile.name}</p>
                          <p className="mt-1 text-xs leading-relaxed text-slate-400">
                            {profile.description}
                          </p>
                          <ul className="mt-3 space-y-1 text-[11px] text-slate-300">
                            {profile.highlights.map((h) => (
                              <li key={h} className="flex items-start gap-1.5">
                                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                <span>{h}</span>
                              </li>
                            ))}
                          </ul>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Advertencia si cambia de perfil con periodos cerrados */}
                {gradingDraft.gradingProfile !== gradingConfig.gradingProfile &&
                  gradingConfig.tenantInspection.closedPeriodsCount > 0 && (
                    <div className="space-y-3 rounded-xl border border-amber-700/80 bg-amber-950/40 p-4 text-xs text-amber-100">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        <div>
                          <p className="font-bold">
                            Advertencia: existen {gradingConfig.tenantInspection.closedPeriodsCount}{' '}
                            periodo(s) cerrado(s) en este colegio
                          </p>
                          <p className="mt-0.5 text-amber-200/90">
                            Cambiar el perfil de evaluación (
                            <code>{gradingConfig.gradingProfile}</code> →{' '}
                            <code>{gradingDraft.gradingProfile}</code>) quedará auditado en{' '}
                            <code>aud_plataforma</code>. Las notas cerradas previas no se borran.
                          </p>
                        </div>
                      </div>
                      <label className="flex items-center gap-2 font-semibold text-amber-50">
                        <input
                          type="checkbox"
                          checked={gradingDraft.confirmProfileChangeWithClosedPeriods}
                          onChange={(e) =>
                            setGradingDraft((prev) => ({
                              ...prev,
                              confirmProfileChangeWithClosedPeriods: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 rounded"
                        />
                        Confirmo el cambio de perfil existiendo periodos cerrados
                      </label>
                      <input
                        type="text"
                        value={gradingDraft.reason}
                        onChange={(e) =>
                          setGradingDraft((prev) => ({ ...prev, reason: e.target.value }))
                        }
                        placeholder="Motivo del cambio de perfil para auditoría (opcional)..."
                        className="w-full rounded-lg border border-amber-700/70 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                      />
                    </div>
                  )}

                {/* Switches de capacidades */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    2. Capacidades Habilitadas por SuperAdmin
                  </h3>
                  <div className="grid gap-3 md:grid-cols-2">
                    {[
                      {
                        key: 'allowAttendance' as const,
                        label: 'Control de Asistencia Integrado (allow_attendance)',
                        desc: 'Habilita el registro de asistencia, conteo de fallas y alertas de inasistencia en planillas y boletines.',
                        phase: 'Fase 5A',
                      },
                      {
                        key: 'allowBehaviorModule' as const,
                        label: 'Valoración de Convivencia / Comportamiento (allow_behavior_module)',
                        desc: 'Permite al colegio activar la calificación opcional de convivencia/comportamiento por periodo.',
                        phase: 'Fase 5A',
                      },
                      {
                        key: 'allowPiarAdjustments' as const,
                        label: 'Ajustes Razonables PIAR en Planilla (allow_piar_adjustments)',
                        desc: 'Capacidad preparada para evaluación diferencial PIAR Decreto 1421 (Fase 5B).',
                        phase: 'Fase 5B',
                      },
                      {
                        key: 'allowQualitativeLevels' as const,
                        label: 'Escalas Cualitativas por Nivel (allow_qualitative_levels)',
                        desc: 'Capacidad preparada para valoración cualitativa en Preescolar / niveles específicos (Fase 5B).',
                        phase: 'Fase 5B',
                      },
                      {
                        key: 'allowLessonPlans' as const,
                        label: 'Planeaciones Docentes Integradas (allow_lesson_plans)',
                        desc: 'Habilita Planeaciones Docentes transversales (todos los perfiles), revisión por Coordinación Académica y publicación automática a planilla.',
                        phase: 'Fase 5C',
                      },
                      {
                        key: 'allowOnlineAssessments' as const,
                        label: 'Evaluaciones en Línea y Banco de Preguntas (allow_online_assessments)',
                        desc: 'Habilita el constructor simplificado de evaluaciones autocalificables, banco de preguntas y presentación en vivo desde el Portal Estudiante.',
                        phase: 'Fase 5C',
                      },
                    ].map((cap) => (
                      <label
                        key={cap.key}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs"
                      >
                        <input
                          type="checkbox"
                          disabled={!canOperate}
                          checked={gradingDraft[cap.key]}
                          onChange={(e) =>
                            setGradingDraft((prev) => ({ ...prev, [cap.key]: e.target.checked }))
                          }
                          className="mt-0.5 h-4 w-4 rounded"
                        />
                        <span className="flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <strong className="text-slate-100">{cap.label}</strong>
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                              {cap.phase}
                            </span>
                          </span>
                          <span className="mt-1 block text-slate-400">{cap.desc}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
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
