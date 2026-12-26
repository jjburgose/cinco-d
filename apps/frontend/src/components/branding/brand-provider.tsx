'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { ApiClientError, apiFetch } from '@/lib/api';

export interface PublicCampusItem {
  id: string;
  code: string;
  name: string;
  daneCampusCode?: string | null;
  simatConsecutive?: string | null;
  address?: string | null;
  cityName?: string | null;
  departmentName?: string | null;
  divipolaMunicipality?: string | null;
  zoneType?: string | null;
  phone?: string | null;
  email?: string | null;
  scheduleInfo?: string | null;
  isMain: boolean;
  coordinatorName?: string | null;
  coordinatorEmail?: string | null;
}

export interface PublicEnrollmentRequirementGroup {
  educationLevel: string;
  label: string;
  sortOrder: number;
  items: Array<{
    id: string;
    description: string;
    sortOrder: number;
  }>;
}

export interface PublicBootstrapData {
  tenant: {
    id: string;
    slug: string;
    subdomain: string;
    name: string;
  };
  schoolConfig: {
    id: string;
    officialName: string;
    shortName: string;
    slogan?: string | null;
    daneCode?: string | null;
    nit?: string | null;
    approvalResolution?: string | null;
    icfesCode?: string | null;
    normativePresetCode: string;
    calendarType: string;
    currencyCode: string;
    timezone: string;
    brandPrimaryHex: string;
    brandSecondaryHex: string;
    brandAccentHex: string;
    brandHeaderBgHex: string;
    brandHeaderTextHex: string;
    logoUrl?: string | null;
    bannerUrl?: string | null;
    loginBackgroundUrl?: string | null;
    customCssTokensJson?: Record<string, unknown> | null;
    rectorName?: string | null;
    rectorEmail?: string | null;
    secretaryName?: string | null;
    secretaryEmail?: string | null;
    address?: string | null;
    cityName?: string | null;
    departmentName?: string | null;
    phone?: string | null;
    publicEmail?: string | null;
    websiteUrl?: string | null;
    socialLinksJson?: Record<string, unknown> | null;
  } | null;
  mainCampus?: PublicCampusItem | null;
  campuses?: PublicCampusItem[];
  accessConfig: {
    allowPublicRegistration: boolean;
    allowedSelfRegisterRoles: string[];
    approvalMode: 'MANUAL_REVIEW' | 'EMAIL_OTP_AUTO';
    allowPasswordLogin: boolean;
    allowEmailOtpLogin: boolean;
    requireHabeasDataConsent: boolean;
    habeasDataPolicyText?: string | null;
  } | null;
  enabledModules: string[];
  admissionsEnabled?: boolean;
  publicEnrollmentLookupEnabled?: boolean;
  publicEnrollmentLookupYears?: Array<{
    id: string;
    yearCode: number;
    name: string;
    status: 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO';
    statusLabel: string;
  }>;
  admissionsConfig?: {
    enabled: boolean;
    windowStatus: 'OPEN' | 'NOT_OPEN_YET' | 'CLOSED' | 'DISABLED';
    isOpen: boolean;
    opensAt: string | null;
    closesAt: string | null;
    welcomeTitle: string | null;
    welcomeMessage: string | null;
    closedMessage: string | null;
    termsAndConditionsText?: string | null;
    requireEmailOtp: boolean;
    quotaDisplayMode: 'HIDDEN' | 'STATUS_BADGE' | 'WAITLIST_CAP';
  } | null;
  landingModules: Array<{
    id: string;
    moduleKey: string;
    title: string;
    subtitle?: string | null;
    isEnabled: boolean;
    sortOrder: number;
    configJson: Record<string, unknown>;
  }>;
  recentPosts: Array<{
    id: string;
    postType: string;
    slug: string;
    title: string;
    summary?: string | null;
    bodyHtml: string;
    eventStartAt?: string | null;
    eventLocation?: string | null;
    publishedAt?: string | null;
  }>;
  memories: Array<{
    id: string;
    year: number;
    category: string;
    promotionLabel?: string | null;
    title: string;
    description?: string | null;
  }>;
  documents: Array<{
    id: string;
    category: string;
    title: string;
    description?: string | null;
    versionCode?: string | null;
    validYear?: number | null;
    downloadUrl: string;
  }>;
  enrollmentRequirements?: PublicEnrollmentRequirementGroup[];
}

interface BrandContextValue {
  bootstrap: PublicBootstrapData | null;
  isPlatformRoot: boolean;
  isLoading: boolean;
  error: string | null;
  refreshBootstrap: () => Promise<void>;
}

const BrandContext = createContext<BrandContextValue>({
  bootstrap: null,
  isPlatformRoot: false,
  isLoading: true,
  error: null,
  refreshBootstrap: async () => {},
});

export function applyBrandCssVariables(config: PublicBootstrapData['schoolConfig']) {
  if (!config || typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--brand-primary', config.brandPrimaryHex || '#1E3A8A');
  root.style.setProperty('--brand-secondary', config.brandSecondaryHex || '#0F766E');
  root.style.setProperty('--brand-accent', config.brandAccentHex || '#D97706');
  root.style.setProperty('--brand-header-bg', config.brandHeaderBgHex || '#0F172A');
  root.style.setProperty('--brand-header-text', config.brandHeaderTextHex || '#FFFFFF');
}

export function BrandProvider({ children }: { children: ReactNode }) {
  const [bootstrap, setBootstrap] = useState<PublicBootstrapData | null>(null);
  const [isPlatformRoot, setIsPlatformRoot] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBootstrap = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiFetch<PublicBootstrapData>('/api/public/bootstrap');
      setBootstrap(data);
      setIsPlatformRoot(false);
      applyBrandCssVariables(data.schoolConfig);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'TENANT_CONTEXT_REQUIRED') {
        setIsPlatformRoot(true);
        setBootstrap(null);
      } else {
        setError(err instanceof Error ? err.message : 'No fue posible cargar el colegio.');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  return (
    <BrandContext.Provider
      value={{ bootstrap, isPlatformRoot, isLoading, error, refreshBootstrap: loadBootstrap }}
    >
      {children}
    </BrandContext.Provider>
  );
}

export function useBrand() {
  return useContext(BrandContext);
}
