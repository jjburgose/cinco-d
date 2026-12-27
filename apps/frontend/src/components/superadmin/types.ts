export type SubscriptionPlanCode = 'STARTER' | 'STANDARD' | 'PREMIUM' | 'ENTERPRISE';

export const PLAN_RANK: Record<SubscriptionPlanCode, number> = {
  STARTER: 1,
  STANDARD: 2,
  PREMIUM: 3,
  ENTERPRISE: 4,
};

export const PLAN_LABELS: Record<SubscriptionPlanCode, string> = {
  STARTER: 'Starter (Básico)',
  STANDARD: 'Standard (Institucional)',
  PREMIUM: 'Premium (Avanzado)',
  ENTERPRISE: 'Enterprise (Multi-Sede)',
};

export interface GlobalModuleItem {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  category: string;
  minPlan: SubscriptionPlanCode;
  isCore: boolean;
  defaultOn: boolean;
  sortOrder: number;
}

export interface GlobalReportItem {
  id: string;
  code: string;
  name: string;
  category: string;
  categoryLabel: string;
  moduleCode: string | null;
  systemDescription: string;
  documentKind: string | null;
  targetTab: string | null;
  isImplemented: boolean;
  isActive: boolean;
  defaultVisible: boolean;
  sortOrder: number;
  module?: {
    code: string;
    name: string;
    category: string;
    isCore: boolean;
    minPlan: SubscriptionPlanCode;
  } | null;
}

export interface TemplatePkgItem {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  minPlan: SubscriptionPlanCode;
  version?: string;
  isDefault: boolean;
  items: Array<{ id: string; category: string; name: string }>;
}

export interface TenantEntitlementRef {
  id: string;
  isAllowed: boolean;
  reason?: string | null;
  module: {
    id: string;
    code: string;
    name: string;
    category: string;
    isCore: boolean;
    minPlan: SubscriptionPlanCode;
    sortOrder?: number;
  };
}

export interface TenantTemplateRef {
  id: string;
  isAllowed: boolean;
  package: {
    id: string;
    code: string;
    name: string;
    minPlan: SubscriptionPlanCode;
    isDefault: boolean;
  };
}

export interface TenantItem {
  id: string;
  slug: string;
  name: string;
  subdomain: string;
  customDomain?: string | null;
  countryCode: string;
  normativePreset: string;
  calendarType: string;
  currencyCode: string;
  timezone: string;
  locale: string;
  status: 'PROVISIONING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  subscriptionPlan: SubscriptionPlanCode;
  subscriptionStartsAt?: string | null;
  subscriptionEndsAt?: string | null;
  maxStudents: number;
  storageQuotaMb: number;
  dbName: string;
  dbHost: string;
  dbPort: number;
  dbKeyVersion: number;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  notes?: string | null;
  createdAt: string;
  gradingProfile?: 'PARTIAL_SIMPLE' | 'PERFORMANCE_ONLY' | 'INTEGRAL_5D';
  allowAttendance?: boolean;
  allowBehaviorModule?: boolean;
  allowPiarAdjustments?: boolean;
  allowQualitativeLevels?: boolean;
  allowLessonPlans?: boolean;
  allowOnlineAssessments?: boolean;
  moduleEntitlements: TenantEntitlementRef[];
  templateEntitlements: TenantTemplateRef[];
}

export interface TenantGradingConfigResponse {
  tenantId: string;
  slug: string;
  name: string;
  dbName: string;
  gradingProfile: 'PARTIAL_SIMPLE' | 'PERFORMANCE_ONLY' | 'INTEGRAL_5D';
  capabilities: {
    allowAttendance: boolean;
    allowBehaviorModule: boolean;
    allowPiarAdjustments: boolean;
    allowQualitativeLevels: boolean;
    allowLessonPlans: boolean;
    allowOnlineAssessments: boolean;
  };
  catalog: Array<{
    code: 'PARTIAL_SIMPLE' | 'PERFORMANCE_ONLY' | 'INTEGRAL_5D';
    name: string;
    shortName: string;
    phase: '5A' | '5B' | '5C';
    isReady: boolean;
    description: string;
    highlights: string[];
  }>;
  tenantInspection: {
    reachable: boolean;
    error?: string;
    hasSieeConfig: boolean;
    closedPeriodsCount: number;
    periodsCount: number;
    activeScale: {
      id: string;
      name: string;
      minScore: number;
      maxScore: number;
      passingScore: number;
      levelsCount: number;
      periodRecoveryRule: string;
      enableBehaviorGrading: boolean;
    } | null;
  };
  warning?: string | null;
}

export interface TenantHealthInfo {
  reachable: boolean;
  latencyMs: number;
  dbName: string;
  dbHost: string;
  dbPort: number;
  dbKeyVersion: number;
  status: string;
  error?: string;
  metrics: {
    usersCount: number;
    campusesCount: number;
    enabledModulesCount: number;
    storedFilesCount: number;
  } | null;
}

export type TenantModuleEffectiveStatus =
  | 'ACTIVE_IN_TENANT'
  | 'ALLOWED_BUT_OFF_IN_TENANT'
  | 'BLOCKED_BY_PLAN'
  | 'MISSING_IN_TENANT_DB'
  | 'UNREACHABLE';

export interface TenantModuleLiveStateItem {
  moduleCode: string;
  name: string;
  category: string;
  isCore: boolean;
  minPlan: SubscriptionPlanCode;
  defaultOn: boolean;
  isAllowedByPlan: boolean;
  hasEntitlementRow: boolean;
  planReason: string | null;
  tenantRowExists: boolean;
  tenantIsEnabled: boolean | null;
  tenantUpdatedAt: string | null;
  effectiveStatus: TenantModuleEffectiveStatus;
  hasDrift: boolean;
}

export interface TenantModulesLiveStateResponse {
  tenantId: string;
  slug: string;
  dbName: string;
  reachable: boolean;
  error?: string;
  syncedAt: string;
  summary: {
    total: number;
    allowedByPlan: number;
    blockedByPlan: number;
    activeInTenant: number;
    allowedButOffInTenant: number;
    missingInTenantDb: number;
    driftCount: number;
  };
  modules: TenantModuleLiveStateItem[];
}

export interface MigrationRunItem {
  id: string;
  targetVersion: string;
  status: string;
  totalTenants: number;
  successCount: number;
  failureCount: number;
  startedAt: string;
  finishedAt?: string | null;
  triggeredBy?: { email: string; fullName: string } | null;
  tenantResults: Array<{
    id: string;
    status: string;
    durationMs?: number | null;
    errorMessage?: string | null;
    tenant: { slug: string; name?: string; dbName: string };
  }>;
}

export interface SuperAdminOverview {
  totalTenants: number;
  statusCounts: Record<string, number>;
  planCounts: Record<string, number>;
  expiringSoon: Array<{
    id: string;
    slug: string;
    name: string;
    subscriptionPlan: string;
    subscriptionEndsAt: string;
    daysRemaining: number;
  }>;
  activePoolSize: number;
  modulesCount: number;
  templatesCount: number;
  superAdminsCount: number;
  latestMigration: {
    id: string;
    targetVersion: string;
    status: string;
    totalTenants: number;
    successCount: number;
    failureCount: number;
    startedAt: string;
  } | null;
}

export interface MasterAuditItem {
  id: string;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  requestId?: string | null;
  createdAt: string;
  actor?: { email: string; fullName: string; role: string } | null;
}

export interface SuperAdminMember {
  id: string;
  email: string;
  fullName: string;
  role: 'ROOT_SUPER_ADMIN' | 'PLATFORM_OPERATOR' | 'SUPPORT_AUDITOR';
  isActive: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
}
