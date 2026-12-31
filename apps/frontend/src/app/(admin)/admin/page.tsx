'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Award,
  BookMarked,
  BookOpen,
  Building2,
  Calendar,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Contact,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Globe,
  GraduationCap,
  History,
  Home,
  Image as ImageIcon,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  LayoutList,
  LayoutTemplate,
  Link2,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Newspaper,
  Palette,
  Pencil,
  PenTool,
  Phone,
  Plus,
  Power,
  Save,
  Search,
  Send,
  Settings,
  Shield,
  SlidersHorizontal,
  Star,
  TableProperties,
  Trash2,
  Upload,
  UserCheck,
  UserCircle,
  UserCog,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { CampusesManager, type AdminCampusItem } from '@/components/admin/campuses-manager';
import { EnrollmentRequirementsManager } from '@/components/admin/enrollment-requirements-manager';
import {
  InstitutionalSettingsManager,
  type InstitutionalSettingsTab,
} from '@/components/admin/institutional-settings-manager';
import { ReportWorkspaceView } from '@/components/admin/report-workspace-view';
import { ReportsDirectoryView } from '@/components/admin/reports-directory-view';
import {
  readFavoriteReports,
  saveFavoriteReports,
  toggleFavoriteReportCode,
} from '@/components/admin/reports-directory.utils';
import {
  RoleDashboardDispatcher,
  getDashboardSidebarLabel,
} from '@/components/dashboards/role-dashboard-dispatcher';
import { SchoolConfigurationSummary } from '@/components/admin/school-configuration-summary';
import { SignaturesManager } from '@/components/admin/signatures-manager';
import {
  TenantReportsConfigManager,
  type TenantReportItem,
} from '@/components/admin/tenant-reports-config-manager';
import { CoordinatorsBoard } from '@/components/academic/coordinators-board';
import { AuthenticatedSignatureImage } from '@/components/signatures/signature-image';
import {
  formatAcademicGroupShortLabel,
  type InstitutionalSettings,
} from '@cincod/shared-validation';
import {
  AcademicCurriculumManager,
  type CurriculumTabKey,
} from '@/components/admin/academic/academic-curriculum-manager';
import {
  AcademicStructureManager,
  type StructureTabKey,
} from '@/components/admin/academic/academic-structure-manager';
import {
  EnrollmentsManager,
  type EnrollmentsTabKey,
} from '@/components/admin/academic/enrollments-manager';
import {
  InscriptionsManager,
  type InscriptionsTabKey,
} from '@/components/admin/academic/inscriptions-manager';
import { PromotionManager } from '@/components/admin/academic/promotion-manager';
import { PublicAdmissionsConfigPanel } from '@/components/admin/academic/public-admissions-config-panel';
import { TransferGradesManager } from '@/components/admin/academic/transfer-grades-manager';
import type {
  EnrollmentItem,
  RegistrationReconciliationData,
} from '@/components/admin/academic/types';
import { AttendanceManager } from '@/components/grading/attendance-manager';
import { GradebookManager } from '@/components/grading/gradebook-manager';
import { GradingPeriodsManager } from '@/components/grading/grading-periods-manager';
import { GradingScaleManager } from '@/components/grading/grading-scale-manager';
import { LessonPlansManager } from '@/components/grading/lesson-plans-manager';
import { QuestionBankManager } from '@/components/assessments/question-bank-manager';
import {
  DocumentsPdfManager,
  type DocumentsTabKey,
} from '@/components/documents/documents-pdf-manager';
import type { DocumentTemplateStudioTabKey } from '@/components/documents/document-template-studio';
import { applyBrandCssVariables, useBrand } from '@/components/branding/brand-provider';
import {
  DEFAULT_LOGIN_BG_OVERLAY,
  DEFAULT_LOGIN_CARD_POSITION,
  resolveLoginAppearance,
  type LoginCardPosition,
} from '@/components/auth/auth-background-shell';
import { HeroBannerAdminEditor } from '@/components/landing/hero-banner-admin-editor';
import type { HeroCarouselConfig } from '@/components/landing/hero-carousel';
import {
  extractFooterConfig,
  type FooterConfigData,
  type FooterLinkItem,
} from '@/components/landing/public-shell';
import {
  AccordionSidebarShell,
  type SidebarAccordionGroup,
} from '@/components/layout/accordion-sidebar-shell';
import {
  ADMIN_CATALOG_TOUR_IDS,
  ADMIN_GENERAL_TOUR,
  getAdminSectionTour,
} from '@/components/help-tour/tours/admin-tours';
import type { WorkspaceTabItem } from '@/components/layout/workspace-tab-bar';
import { RoleSwitcherMenu } from '@/components/layout/role-switcher-menu';
import { UserProfileChip } from '@/components/profile/user-profile-menu';
import { UserProfilePanel, type ProfileTabKey } from '@/components/profile/user-profile-panel';
import { SmtpConfigManager } from '@/components/settings/smtp-config-manager';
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
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';
import { SearchableSelect } from '@/components/ui/searchable-select';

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
  rectorUserId: string | null;
  secretaryUserId: string | null;
  rectorName: string | null;
  secretaryName: string | null;
  rectorUser?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  } | null;
  secretaryUser?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  } | null;
  address: string | null;
  cityName: string | null;
  phone: string | null;
  publicEmail: string | null;
  logoFileId: string | null;
  logoUrl?: string | null;
  secondaryLogoFileId?: string | null;
  secondaryLogoUrl?: string | null;
  loginBackgroundFileId?: string | null;
  loginBackgroundUrl?: string | null;
  customCssTokensJson?: Record<string, unknown> | null;
  rectorSignatureId?: string | null;
  rectorSignatureUrl?: string | null;
  secretarySignatureId?: string | null;
  secretarySignatureUrl?: string | null;
  socialLinksJson?: Record<string, unknown> | null;
  institutionalSettings?: InstitutionalSettings;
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
  planReason?: string | null;
  minPlan?: string;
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
  phone?: string | null;
  status: string;
  hasPassword: boolean;
  roles: Array<{ code: string; name: string }>;
}

interface RegistrationItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  documentType?: string | null;
  documentNumber?: string | null;
  requestedRoleCode: string;
  status: string;
  createdAt: string;
  reconciliation?: RegistrationReconciliationData;
}

interface PostItem {
  id: string;
  postType: string;
  title: string;
  summary: string | null;
  bodyHtml?: string;
  isPublished: boolean;
}

interface MemoryItem {
  id: string;
  year: number;
  category: string;
  title: string;
  promotionLabel: string | null;
  description?: string | null;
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

interface InstitutionalDocItem {
  id: string;
  category: string;
  title: string;
  description: string | null;
  versionCode: string | null;
  validYear: number | null;
  fileId: string;
}

type AdminSection =
  | 'DASHBOARD'
  | 'CONFIG_SUMMARY'
  | 'INSTITUTION'
  | 'GLOBAL_SETTINGS'
  | 'CONFIG_SMTP'
  | 'CAMPUSES'
  | 'ACADEMIC_YEARS'
  | 'ACADEMIC_SHIFTS'
  | 'ACADEMIC_GRADES'
  | 'ACADEMIC_GROUP_CATALOG'
  | 'ACADEMIC_GROUPS'
  | 'ACADEMIC_PUBLIC_ADMISSIONS'
  | 'ENROLLMENT_REQUIREMENTS'
  | 'CONFIG_SIGNATURES'
  | 'CONFIG_REPORTS'
  | 'MY_PROFILE'
  | 'MY_SIGNATURE'
  | 'ENROLLMENT_INSCRIPTIONS'
  | 'ENROLLMENT_STUDENTS'
  | 'ENROLLMENT_GUARDIANS'
  | 'ENROLLMENT_MATRICULAS'
  | 'ENROLLMENT_TRANSFERS'
  | 'ENROLLMENT_PROMOTION'
  | 'ENROLLMENT_CAUSES'
  | 'ACADEMIC_AREAS'
  | 'ACADEMIC_SUBJECTS'
  | 'ACADEMIC_CURRICULUM'
  | 'ACADEMIC_TEACHERS'
  | 'ACADEMIC_ASSIGNMENTS'
  | 'ACADEMIC_COORDINATORS'
  | 'GRADING_SCALE'
  | 'GRADING_PERIODS'
  | 'GRADING_GRADEBOOK'
  | 'LESSON_PLANS'
  | 'QUESTION_BANK'
  | 'ATTENDANCE_CONTROL'
  | 'REPORT_DETAIL'
  | 'REPORTS_HISTORY'
  | 'REPORTS_TEMPLATES'
  | 'REPORTS_CATALOG'
  | 'DOCUMENTS_PDF'
  | 'WEB_DESIGN'
  | 'LANDING_HERO'
  | 'LANDING_POSTS'
  | 'LANDING_MEMORIES'
  | 'LANDING_DOCS'
  | 'LANDING_PQRS'
  | 'MODULES'
  | 'ACCESS'
  | 'USERS';

const MAX_ADMIN_WORKSPACE_TABS = 10;

export default function SchoolAdminDashboardPage() {
  const router = useRouter();
  const toast = useToast();
  const { bootstrap, refreshBootstrap } = useBrand();
  const { tenantToken, tenantUser, rolePreview, setTenantSession, clearTenantSession } =
    useAuthStore();

  const [section, setSection] = useState<AdminSection>('DASHBOARD');
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [mountedTabIds, setMountedTabIds] = useState<string[]>(['DASHBOARD']);
  const hydratedTabKeyRef = useRef<string | null>(null);
  const skipNextTabPersistRef = useRef(false);
  const [profileInitialTab, setProfileInitialTab] = useState<ProfileTabKey>('PROFILE');
  const [profileTabVersion, setProfileTabVersion] = useState(0);
  const [documentsTab, setDocumentsTab] = useState<DocumentsTabKey>('REPORT_CARDS');
  const [templatesStudioTab, setTemplatesStudioTab] =
    useState<DocumentTemplateStudioTabKey>('FORMATS');
  const [templatesCertCode, setTemplatesCertCode] = useState<string | null>(null);
  const [inscriptionsTab, setInscriptionsTab] = useState<InscriptionsTabKey>('WIZARD');
  const [institutionTab, setInstitutionTab] = useState<'GENERAL' | 'GOVERNANCE' | 'LOGO'>('GENERAL');
  const [webDesignTab, setWebDesignTab] = useState<'COLORS' | 'FOOTER' | 'LOGIN_BG'>('COLORS');
  const [loginBgOverlay, setLoginBgOverlay] = useState<number>(DEFAULT_LOGIN_BG_OVERLAY);
  const [loginCardPosition, setLoginCardPosition] = useState<LoginCardPosition>(
    DEFAULT_LOGIN_CARD_POSITION,
  );
  const [loginBgTitle, setLoginBgTitle] = useState('');
  const [loginBgSubtitle, setLoginBgSubtitle] = useState('');
  const [uploadingLoginBg, setUploadingLoginBg] = useState(false);
  const [footerConfig, setFooterConfig] = useState<Required<FooterConfigData>>(() =>
    extractFooterConfig(null),
  );
  const [heroTab, setHeroTab] = useState<'CAROUSEL' | 'SECTIONS'>('CAROUSEL');
  const [postsView, setPostsView] = useState<'LIST' | 'FORM'>('LIST');
  const [memoriesView, setMemoriesView] = useState<'LIST' | 'FORM'>('LIST');
  const [docsView, setDocsView] = useState<'LIST' | 'FORM'>('LIST');
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [accessTab, setAccessTab] = useState<'REGISTRATION' | 'AUTH_METHODS'>('REGISTRATION');
  const [usersTab, setUsersTab] = useState<'DIRECTORY' | 'CREATE' | 'REQUESTS'>('DIRECTORY');

  const [loading, setLoading] = useState(true);

  const [schoolConfig, setSchoolConfig] = useState<SchoolConfigModel | null>(null);
  const [campuses, setCampuses] = useState<AdminCampusItem[]>([]);
  const [brandingErrors, setBrandingErrors] = useState<FieldErrors>({});

  const [accessConfig, setAccessConfig] = useState<AccessConfigModel | null>(null);
  const [accessErrors, setAccessErrors] = useState<FieldErrors>({});

  const [modules, setModules] = useState<TenantModuleItem[]>([]);
  const [allowLessonPlans, setAllowLessonPlans] = useState(false);
  const [allowOnlineAssessments, setAllowOnlineAssessments] = useState(true);
  const [tenantReports, setTenantReports] = useState<TenantReportItem[]>([]);
  const [selectedReportCode, setSelectedReportCode] = useState<string | null>(null);
  const [reportSearch, setReportSearch] = useState('');
  const [reportsPage, setReportsPage] = useState(1);
  const [favoriteReportCodes, setFavoriteReportCodes] = useState<string[]>([]);
  const [landingModules, setLandingModules] = useState<LandingModuleItem[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [docs, setDocs] = useState<InstitutionalDocItem[]>([]);
  const [pqrsList, setPqrsList] = useState<PqrsItem[]>([]);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [registrations, setRegistrations] = useState<RegistrationItem[]>([]);
  const [pendingFormalizeEnrollment, setPendingFormalizeEnrollment] =
    useState<EnrollmentItem | null>(null);
  const [recentFormalizedInscriptionId, setRecentFormalizedInscriptionId] = useState<string | null>(
    null,
  );
  const [globalSettingsTab, setGlobalSettingsTab] =
    useState<InstitutionalSettingsTab>('ADMISSIONS');
  const [reviewingRegistration, setReviewingRegistration] = useState<RegistrationItem | null>(null);
  const [approvalOptions, setApprovalOptions] = useState({
    updateExistingGuardianContact: true,
    createInscription: true,
    academicGroupId: '',
  });
  const [approvingRegistration, setApprovingRegistration] = useState(false);

  const [newUser, setNewUser] = useState({
    email: '',
    firstName: '',
    lastName: '',
    phone: '',
    status: 'ACTIVE' as 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'INACTIVE',
    roleCodes: ['TEACHER'] as string[],
    password: '',
  });
  const [userErrors, setUserErrors] = useState<FieldErrors>({});

  const [newPost, setNewPost] = useState({
    postType: 'NEWS',
    title: '',
    summary: '',
    bodyHtml: '',
  });
  const [postErrors, setPostErrors] = useState<FieldErrors>({});

  const [newMemory, setNewMemory] = useState({
    year: new Date().getFullYear(),
    category: 'CULTURAL',
    title: '',
    promotionLabel: '',
    description: '',
  });
  const [memoryErrors, setMemoryErrors] = useState<FieldErrors>({});

  const [newDoc, setNewDoc] = useState({
    category: 'PEI',
    title: '',
    description: '',
    versionCode: '1.0',
    validYear: new Date().getFullYear(),
    fileId: '',
    fileName: '',
  });
  const [docErrors, setDocErrors] = useState<FieldErrors>({});
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const loadAll = useCallback(async (token: string) => {
    const [cfg, campusList, acc, mods, repList, lMods, lPosts, lMems, lDocs, lPqrs, uList, regs] =
      await Promise.all([
        apiFetch<SchoolConfigModel>('/api/admin/school-config', { token }).catch(() => null),
        apiFetch<AdminCampusItem[]>('/api/admin/campuses', { token }).catch(
          (): AdminCampusItem[] => [],
        ),
        apiFetch<AccessConfigModel>('/api/admin/access-config', { token }).catch(() => null),
        apiFetch<TenantModuleItem[]>('/api/admin/modules', { token }).catch(
          (): TenantModuleItem[] => [],
        ),
        apiFetch<TenantReportItem[]>('/api/admin/reports', { token }).catch(
          (): TenantReportItem[] => [],
        ),
        apiFetch<LandingModuleItem[]>('/api/admin/landing/modules', { token }).catch(
          (): LandingModuleItem[] => [],
        ),
        apiFetch<PostItem[]>('/api/admin/landing/posts', { token }).catch((): PostItem[] => []),
        apiFetch<MemoryItem[]>('/api/admin/landing/memories', { token }).catch(
          (): MemoryItem[] => [],
        ),
        apiFetch<InstitutionalDocItem[]>('/api/admin/landing/documents', { token }).catch(
          (): InstitutionalDocItem[] => [],
        ),
        apiFetch<PqrsItem[]>('/api/admin/landing/pqrs', { token }).catch((): PqrsItem[] => []),
        apiFetch<AdminUserItem[]>('/api/admin/users', { token }).catch((): AdminUserItem[] => []),
        apiFetch<RegistrationItem[]>('/api/admin/registrations', { token }).catch(
          (): RegistrationItem[] => [],
        ),
      ]);
    apiFetch<{ capabilities?: { allowLessonPlans?: boolean; allowOnlineAssessments?: boolean } }>(
      '/api/grading/workspace',
      { token },
    )
      .then((ws) => {
        setAllowLessonPlans(Boolean(ws.capabilities?.allowLessonPlans));
        setAllowOnlineAssessments(ws.capabilities?.allowOnlineAssessments !== false);
      })
      .catch(() => {});
    setSchoolConfig(cfg);
    if (cfg) {
      const loginAppearance = resolveLoginAppearance(cfg.customCssTokensJson);
      setLoginBgOverlay(loginAppearance.overlay);
      setLoginCardPosition(loginAppearance.position);
      setLoginBgTitle(loginAppearance.title);
      setLoginBgSubtitle(loginAppearance.subtitle);
      setFooterConfig(
        extractFooterConfig({
          ...cfg,
          id: '',
          normativePresetCode: 'COLOMBIA_MEN',
        }),
      );
    }
    setCampuses(campusList);
    setAccessConfig(acc);
    setModules(mods);
    setTenantReports(repList);
    setLandingModules(lMods);
    setPosts(lPosts);
    setMemories(lMems);
    setDocs(lDocs);
    setPqrsList(lPqrs);
    setUsers(uList);
    setRegistrations(regs);
  }, []);

  const navigateFromTargetUrl = useCallback(
    (targetUrl: string) => {
      try {
        const parsed = new URL(targetUrl, window.location.origin);
        const rawSec = parsed.searchParams.get('section');
        const tab = parsed.searchParams.get('tab');

        // Compatibilidad con enlaces históricos y notificaciones SSE
        let sec: AdminSection | null = null;
        if (rawSec === 'BRANDING') {
          sec =
            tab === 'COLORS' || tab === 'FOOTER' || tab === 'LOGIN_BG'
              ? 'WEB_DESIGN'
              : 'INSTITUTION';
        } else if (rawSec === 'ACADEMIC_STRUCTURE') {
          if (tab === 'SHIFTS') sec = 'ACADEMIC_SHIFTS';
          else if (tab === 'GRADES') sec = 'ACADEMIC_GRADES';
          else if (tab === 'GROUP_CATALOG') sec = 'ACADEMIC_GROUP_CATALOG';
          else if (tab === 'GROUPS') sec = 'ACADEMIC_GROUPS';
          else sec = 'ACADEMIC_YEARS';
        } else if (rawSec === 'ACADEMIC_CURRICULUM' && tab) {
          if (tab === 'AREAS') sec = 'ACADEMIC_AREAS';
          else if (tab === 'SUBJECTS') sec = 'ACADEMIC_SUBJECTS';
          else if (tab === 'TEACHERS') sec = 'ACADEMIC_TEACHERS';
          else if (tab === 'ASSIGNMENTS') sec = 'ACADEMIC_ASSIGNMENTS';
          else sec = 'ACADEMIC_CURRICULUM';
        } else if (rawSec === 'ACADEMIC_ENROLLMENTS') {
          if (tab === 'STUDENTS') sec = 'ENROLLMENT_STUDENTS';
          else if (tab === 'GUARDIANS') sec = 'ENROLLMENT_GUARDIANS';
          else if (tab === 'CAUSES') sec = 'ENROLLMENT_CAUSES';
          else sec = 'ENROLLMENT_MATRICULAS';
        } else if (rawSec === 'LANDING_CONTENT') {
          if (tab === 'MEMORIES') sec = 'LANDING_MEMORIES';
          else if (tab === 'DOCS') sec = 'LANDING_DOCS';
          else if (tab === 'PQRS') sec = 'LANDING_PQRS';
          else sec = 'LANDING_POSTS';
        } else if (rawSec === 'INSCRIPTIONS') {
          sec = 'ENROLLMENT_INSCRIPTIONS';
        } else if (
          rawSec &&
          [
            'DASHBOARD',
            'CONFIG_SUMMARY',
            'INSTITUTION',
            'GLOBAL_SETTINGS',
            'CONFIG_SMTP',
            'CAMPUSES',
            'ACADEMIC_YEARS',
            'ACADEMIC_SHIFTS',
            'ACADEMIC_GRADES',
            'ACADEMIC_GROUP_CATALOG',
            'ACADEMIC_GROUPS',
            'ACADEMIC_PUBLIC_ADMISSIONS',
            'ENROLLMENT_REQUIREMENTS',
            'CONFIG_SIGNATURES',
            'CONFIG_REPORTS',
            'MY_PROFILE',
            'MY_SIGNATURE',
            'ENROLLMENT_INSCRIPTIONS',
            'ENROLLMENT_STUDENTS',
            'ENROLLMENT_GUARDIANS',
            'ENROLLMENT_MATRICULAS',
            'ENROLLMENT_TRANSFERS',
            'ENROLLMENT_PROMOTION',
            'ENROLLMENT_CAUSES',
            'ACADEMIC_AREAS',
            'ACADEMIC_SUBJECTS',
            'ACADEMIC_CURRICULUM',
            'ACADEMIC_TEACHERS',
            'ACADEMIC_ASSIGNMENTS',
            'ACADEMIC_COORDINATORS',
            'GRADING_SCALE',
            'GRADING_PERIODS',
            'GRADING_GRADEBOOK',
            'LESSON_PLANS',
            'QUESTION_BANK',
            'ATTENDANCE_CONTROL',
            'REPORT_DETAIL',
            'REPORTS_HISTORY',
            'REPORTS_TEMPLATES',
            'REPORTS_CATALOG',
            'DOCUMENTS_PDF',
            'WEB_DESIGN',
            'LANDING_HERO',
            'LANDING_POSTS',
            'LANDING_MEMORIES',
            'LANDING_DOCS',
            'LANDING_PQRS',
            'MODULES',
            'ACCESS',
            'USERS',
          ].includes(rawSec)
        ) {
          sec = rawSec as AdminSection;
        }

        if (sec) {
          if (sec === 'MY_SIGNATURE') {
            setProfileInitialTab('SIGNATURE');
            setProfileTabVersion((v) => v + 1);
            setSection('MY_PROFILE');
          } else {
            if (sec === 'MY_PROFILE') {
              setProfileInitialTab(
                tab === 'SIGNATURE'
                  ? 'SIGNATURE'
                  : tab === 'PASSWORD'
                    ? 'PASSWORD'
                    : 'PROFILE',
              );
              setProfileTabVersion((v) => v + 1);
            }
            setSection(sec);
          }
          setPostsView('LIST');
          setMemoriesView('LIST');
          setDocsView('LIST');
        }
        if (tab) {
          if (sec === 'USERS' && ['DIRECTORY', 'CREATE', 'REQUESTS'].includes(tab)) {
            setUsersTab(tab as 'DIRECTORY' | 'CREATE' | 'REQUESTS');
          } else if (sec === 'INSTITUTION' && ['GENERAL', 'GOVERNANCE', 'LOGO'].includes(tab)) {
            setInstitutionTab(tab as 'GENERAL' | 'GOVERNANCE' | 'LOGO');
          } else if (sec === 'WEB_DESIGN' && ['COLORS', 'FOOTER', 'LOGIN_BG'].includes(tab)) {
            setWebDesignTab(tab as 'COLORS' | 'FOOTER' | 'LOGIN_BG');
          } else if (sec === 'LANDING_HERO' && ['CAROUSEL', 'SECTIONS'].includes(tab)) {
            setHeroTab(tab as 'CAROUSEL' | 'SECTIONS');
          } else if (sec === 'ACCESS' && ['REGISTRATION', 'AUTH_METHODS'].includes(tab)) {
            setAccessTab(tab as 'REGISTRATION' | 'AUTH_METHODS');
          } else if (
            sec === 'DOCUMENTS_PDF' &&
            ['REPORT_CARDS', 'CERTIFICATES', 'ROSTERS', 'HISTORY', 'TEMPLATES'].includes(tab)
          ) {
            setDocumentsTab(tab as DocumentsTabKey);
          } else if (
            sec === 'ENROLLMENT_INSCRIPTIONS' &&
            ['WIZARD', 'LIST', 'WEB_REQUESTS', 'BULK_ENROLL'].includes(tab)
          ) {
            setInscriptionsTab(tab as InscriptionsTabKey);
          }
        } else if (sec === 'ENROLLMENT_INSCRIPTIONS') {
          setInscriptionsTab(rawSec === 'INSCRIPTIONS' ? 'WEB_REQUESTS' : 'WIZARD');
        }
        if (tenantToken) {
          void loadAll(tenantToken);
        }
      } catch {
        // Ignorar si no es URL interna con query
      }
    },
    [tenantToken, loadAll],
  );

  const navigateToSection = useCallback(
    (targetSection: string, targetTab?: string) => {
      const qs = new URLSearchParams({ section: targetSection });
      if (targetTab) qs.set('tab', targetTab);
      navigateFromTargetUrl(`/admin?${qs.toString()}`);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [navigateFromTargetUrl],
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      navigateFromTargetUrl(window.location.href);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    async function init() {
      if (isSessionExpiring()) return;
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
          triggerSessionExpired(
            'TENANT',
            'Tu sesión ha expirado o no está activa. Redirigiendo al inicio de sesión...',
          );
          return;
        }
      }
      try {
        await loadAll(token);
      } catch (err) {
        toast.error(
          'Error cargando panel',
          err instanceof Error ? err.message : 'No fue posible consultar el colegio.',
        );
      } finally {
        setLoading(false);
      }
    }
    void init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantToken, setTenantSession, loadAll, router]);

  const activeRoleKey = tenantUser?.roles.join(',') ?? '';
  const prevRoleKeyRef = useRef(activeRoleKey);
  useEffect(() => {
    if (prevRoleKeyRef.current && activeRoleKey && prevRoleKeyRef.current !== activeRoleKey) {
      setSection('DASHBOARD');
    }
    prevRoleKeyRef.current = activeRoleKey;
  }, [activeRoleKey]);

  async function saveSchoolConfig(e: FormEvent, scope: 'INSTITUTION' | 'WEB_DESIGN' = 'INSTITUTION') {
    e.preventDefault();
    if (!tenantToken || !schoolConfig) return;

    const errs: FieldErrors = {};
    if (scope === 'INSTITUTION') {
      if (!schoolConfig.officialName || schoolConfig.officialName.trim().length < 3) {
        errs.officialName = 'El nombre oficial debe tener al menos 3 caracteres.';
      }
      if (!schoolConfig.shortName || schoolConfig.shortName.trim().length < 2) {
        errs.shortName = 'El nombre corto debe tener al menos 2 caracteres.';
      }
    }

    if (Object.keys(errs).length > 0) {
      setBrandingErrors(errs);
      if (errs.officialName || errs.shortName) setInstitutionTab('GENERAL');
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar.');
      return;
    }

    setBrandingErrors({});
    try {
      const payload =
        scope === 'INSTITUTION'
          ? {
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
              rectorUserId: schoolConfig.rectorUserId || null,
              secretaryUserId: schoolConfig.secretaryUserId || null,
            }
          : {
              brandPrimaryHex: schoolConfig.brandPrimaryHex,
              brandSecondaryHex: schoolConfig.brandSecondaryHex,
              brandAccentHex: schoolConfig.brandAccentHex,
              brandHeaderBgHex: schoolConfig.brandHeaderBgHex,
              brandHeaderTextHex: schoolConfig.brandHeaderTextHex,
              socialLinksJson: footerConfig,
              customCssTokensJson: {
                ...(schoolConfig.customCssTokensJson ?? {}),
                loginBackgroundOverlay: loginBgOverlay,
                loginCardPosition,
                loginBackgroundTitle: loginBgTitle.trim(),
                loginBackgroundSubtitle: loginBgSubtitle.trim(),
              },
            };

      const updated = await apiFetch<SchoolConfigModel>('/api/admin/school-config', {
        method: 'PATCH',
        token: tenantToken,
        body: payload,
      });
      setSchoolConfig(updated);
      applyBrandCssVariables({
        ...updated,
        id: '',
        normativePresetCode: 'COLOMBIA_MEN',
      });
      await refreshBootstrap();
      toast.success(
        scope === 'INSTITUTION' ? 'Datos institucionales guardados' : 'Diseño web guardado',
        scope === 'INSTITUTION'
          ? 'La información oficial y los directivos vinculados fueron actualizados.'
          : 'Los colores White-Label y el pie de página se aplicaron en vivo.',
      );
    } catch (err) {
      const serverErrs = extractFieldErrors(err);
      setBrandingErrors(serverErrs);
      toast.error(
        'Error al guardar configuración',
        err instanceof Error ? err.message : 'Verifica los datos ingresados.',
      );
    }
  }

  async function handleBrandAssetUpload(
    e: ChangeEvent<HTMLInputElement>,
    field:
      | 'logoFileId'
      | 'secondaryLogoFileId'
      | 'loginBackgroundFileId'
      | 'rectorSignatureId'
      | 'secretarySignatureId',
    label: string,
  ) {
    const file = e.target.files?.[0];
    if (!file || !tenantToken) return;
    if (field === 'loginBackgroundFileId') setUploadingLoginBg(true);
    const formData = new FormData();
    formData.append('file', file);
    try {
      const uploaded = await apiFetch<{ id: string }>(
        '/api/admin/files/upload?category=branding&visibility=PUBLIC',
        { method: 'POST', token: tenantToken, body: formData, isFormData: true },
      );
      const updated = await apiFetch<SchoolConfigModel>('/api/admin/school-config', {
        method: 'PATCH',
        token: tenantToken,
        body: { [field]: uploaded.id },
      });
      setSchoolConfig(updated);
      await refreshBootstrap();
      toast.success(`${label} actualizado`, 'Archivo validado por magic bytes.');
    } catch (err) {
      toast.error(`Error subiendo ${label.toLowerCase()}`, err instanceof Error ? err.message : 'Archivo inválido.');
    } finally {
      if (field === 'loginBackgroundFileId') setUploadingLoginBg(false);
      e.target.value = '';
    }
  }

  async function handleRemoveSecondaryLogo() {
    if (!tenantToken || !schoolConfig) return;
    try {
      const updated = await apiFetch<SchoolConfigModel>('/api/admin/school-config', {
        method: 'PATCH',
        token: tenantToken,
        body: { secondaryLogoFileId: null },
      });
      setSchoolConfig(updated);
      toast.info(
        'Segundo escudo removido',
        'El cambio se sincronizó automáticamente con Plantillas PDF.',
      );
    } catch (err) {
      toast.error('No se pudo quitar el segundo escudo', err instanceof Error ? err.message : '');
    }
  }

  async function handleRemoveLoginBackground() {
    if (!tenantToken || !schoolConfig) return;
    setUploadingLoginBg(true);
    try {
      const updated = await apiFetch<SchoolConfigModel>('/api/admin/school-config', {
        method: 'PATCH',
        token: tenantToken,
        body: { loginBackgroundFileId: null },
      });
      setSchoolConfig(updated);
      await refreshBootstrap();
      toast.info('Imagen de fondo removida', 'Los accesos volverán al fondo predeterminado.');
    } catch (err) {
      toast.error('No se pudo quitar la imagen de fondo', err instanceof Error ? err.message : '');
    } finally {
      setUploadingLoginBg(false);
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
      toast.success(
        `Módulo ${!mod.isEnabled ? 'activado' : 'desactivado'}`,
        mod.name,
      );
    } catch (err) {
      toast.error('No se pudo actualizar el módulo', err instanceof Error ? err.message : '');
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
      toast.success('Sección actualizada', `${sec.title} (${sec.moduleKey})`);
    } catch (err) {
      toast.error('Error actualizando sección', err instanceof Error ? err.message : '');
    }
  }

  async function togglePublicEnrollmentLookup() {
    if (!tenantToken) return;
    const current = schoolConfig?.institutionalSettings?.showPublicEnrollmentLookup ?? true;
    const next = !current;
    try {
      const updated = await apiFetch<InstitutionalSettings>('/api/admin/institutional-settings', {
        method: 'PATCH',
        token: tenantToken,
        body: { showPublicEnrollmentLookup: next },
      });
      setSchoolConfig((prev) => (prev ? { ...prev, institutionalSettings: updated } : prev));
      await refreshBootstrap();
      toast.success(
        next ? 'Consulta de matrícula visible' : 'Consulta de matrícula oculta',
        next
          ? 'Ya se muestra en la página inicial y en el menú superior.'
          : 'Se ocultó de la página inicial y se deshabilitó la consulta pública.',
      );
    } catch (err) {
      toast.error(
        'No se pudo actualizar la visibilidad',
        err instanceof Error ? err.message : '',
      );
    }
  }

  async function createLandingPost(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken) return;
    const errs: FieldErrors = {};
    if (newPost.title.trim().length < 3) errs.title = 'El título debe tener al menos 3 caracteres.';
    if (newPost.bodyHtml.trim().length < 5) errs.bodyHtml = 'El contenido debe tener al menos 5 caracteres.';
    if (Object.keys(errs).length > 0) {
      setPostErrors(errs);
      toast.warning('Revisa los campos', 'Completa título y contenido antes de guardar.');
      return;
    }
    setPostErrors({});
    try {
      if (editingPostId) {
        await apiFetch(`/api/admin/landing/posts/${editingPostId}`, {
          method: 'PATCH',
          token: tenantToken,
          body: { ...newPost, isPublished: true },
        });
        toast.success('Publicación actualizada', newPost.title);
      } else {
        await apiFetch('/api/admin/landing/posts', {
          method: 'POST',
          token: tenantToken,
          body: { ...newPost, isPublished: true },
        });
        toast.success('Publicación creada', 'Ya se muestra en la sección de Noticias y Eventos.');
      }
      setEditingPostId(null);
      setNewPost({ postType: 'NEWS', title: '', summary: '', bodyHtml: '' });
      setPostsView('LIST');
      await loadAll(tenantToken);
      await refreshBootstrap();
    } catch (err) {
      setPostErrors(extractFieldErrors(err));
      toast.error('Error guardando noticia', err instanceof Error ? err.message : '');
    }
  }

  async function createLandingMemory(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken) return;
    const errs: FieldErrors = {};
    if (!newMemory.year || newMemory.year < 1900 || newMemory.year > 2100) {
      errs.year = 'Ingresa un año válido (1900–2100).';
    }
    if (newMemory.title.trim().length < 3) {
      errs.title = 'El título debe tener al menos 3 caracteres.';
    }
    if (newMemory.category.trim().length < 2) {
      errs.category = 'Especifica una categoría (ej. CULTURAL, EGRESADOS).';
    }
    if (Object.keys(errs).length > 0) {
      setMemoryErrors(errs);
      toast.warning('Revisa los campos de la memoria', 'Faltan datos obligatorios.');
      return;
    }
    setMemoryErrors({});
    try {
      if (editingMemoryId) {
        await apiFetch(`/api/admin/landing/memories/${editingMemoryId}`, {
          method: 'PATCH',
          token: tenantToken,
          body: { ...newMemory, year: Number(newMemory.year), isPublished: true },
        });
        toast.success('Memoria institucional actualizada', newMemory.title);
      } else {
        await apiFetch('/api/admin/landing/memories', {
          method: 'POST',
          token: tenantToken,
          body: { ...newMemory, year: Number(newMemory.year), isPublished: true },
        });
        toast.success('Memoria institucional guardada', 'Agregada al archivo histórico público.');
      }
      setEditingMemoryId(null);
      setNewMemory({
        year: new Date().getFullYear(),
        category: 'CULTURAL',
        title: '',
        promotionLabel: '',
        description: '',
      });
      setMemoriesView('LIST');
      await loadAll(tenantToken);
      await refreshBootstrap();
    } catch (err) {
      setMemoryErrors(extractFieldErrors(err));
      toast.error('Error guardando memoria', err instanceof Error ? err.message : '');
    }
  }

  async function handleDocFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !tenantToken) return;
    setUploadingDoc(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const uploaded = await apiFetch<{ id: string }>(
        '/api/admin/files/upload?category=documents&visibility=PUBLIC',
        { method: 'POST', token: tenantToken, body: fd, isFormData: true },
      );
      setNewDoc((prev) => ({ ...prev, fileId: uploaded.id, fileName: file.name }));
      setDocErrors((p) => ({ ...p, fileId: '' }));
      toast.success('Archivo PDF cargado', file.name);
      e.target.value = '';
    } catch (err) {
      toast.error('Error subiendo documento', err instanceof Error ? err.message : 'Solo se admiten PDF/imágenes válidas.');
    } finally {
      setUploadingDoc(false);
    }
  }

  async function createInstitutionalDoc(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken) return;
    const errs: FieldErrors = {};
    if (newDoc.title.trim().length < 3) errs.title = 'El título debe tener al menos 3 caracteres.';
    if (!newDoc.fileId) errs.fileId = 'Debes subir un archivo PDF antes de publicar.';
    if (Object.keys(errs).length > 0) {
      setDocErrors(errs);
      toast.warning('Revisa los campos del documento');
      return;
    }
    setDocErrors({});
    try {
      const payload = {
        category: newDoc.category,
        title: newDoc.title,
        description: newDoc.description || null,
        versionCode: newDoc.versionCode || null,
        validYear: Number(newDoc.validYear) || null,
        fileId: newDoc.fileId,
        isPublished: true,
      };
      if (editingDocId) {
        await apiFetch(`/api/admin/landing/documents/${editingDocId}`, {
          method: 'PATCH',
          token: tenantToken,
          body: payload,
        });
        toast.success('Documento actualizado', newDoc.title);
      } else {
        await apiFetch('/api/admin/landing/documents', {
          method: 'POST',
          token: tenantToken,
          body: payload,
        });
        toast.success('Documento publicado', 'Ya está disponible en la página /documentos.');
      }
      setEditingDocId(null);
      setNewDoc({
        category: 'PEI',
        title: '',
        description: '',
        versionCode: '1.0',
        validYear: new Date().getFullYear(),
        fileId: '',
        fileName: '',
      });
      setDocsView('LIST');
      await loadAll(tenantToken);
      await refreshBootstrap();
    } catch (err) {
      setDocErrors(extractFieldErrors(err));
      toast.error('Error guardando documento', err instanceof Error ? err.message : '');
    }
  }

  async function deleteInstitutionalDoc(id: string) {
    if (!tenantToken) return;
    try {
      await apiFetch(`/api/admin/landing/documents/${id}`, { method: 'DELETE', token: tenantToken });
      await loadAll(tenantToken);
      await refreshBootstrap();
      toast.info('Documento retirado del portal público');
    } catch (err) {
      toast.error('Error eliminando documento', err instanceof Error ? err.message : '');
    }
  }

  async function deleteLandingPost(id: string) {
    if (!tenantToken) return;
    try {
      await apiFetch(`/api/admin/landing/posts/${id}`, { method: 'DELETE', token: tenantToken });
      await loadAll(tenantToken);
      await refreshBootstrap();
      toast.info('Publicación eliminada');
    } catch (err) {
      toast.error('Error eliminando publicación', err instanceof Error ? err.message : '');
    }
  }

  async function deleteLandingMemory(id: string) {
    if (!tenantToken) return;
    try {
      await apiFetch(`/api/admin/landing/memories/${id}`, { method: 'DELETE', token: tenantToken });
      await loadAll(tenantToken);
      await refreshBootstrap();
      toast.info('Memoria eliminada');
    } catch (err) {
      toast.error('Error eliminando memoria', err instanceof Error ? err.message : '');
    }
  }

  async function saveAccessConfig(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken || !accessConfig) return;
    const errs: FieldErrors = {};
    if (accessConfig.otpExpiryMinutes < 3 || accessConfig.otpExpiryMinutes > 30) {
      errs.otpExpiryMinutes = 'La vigencia OTP debe estar entre 3 y 30 minutos.';
    }
    if (accessConfig.otpMaxAttempts < 1 || accessConfig.otpMaxAttempts > 5) {
      errs.otpMaxAttempts = 'El máximo de intentos debe estar entre 1 y 5.';
    }
    if (Object.keys(errs).length > 0) {
      setAccessErrors(errs);
      setAccessTab('AUTH_METHODS');
      toast.warning('Revisa los parámetros de seguridad', 'Corrige los campos marcados.');
      return;
    }
    setAccessErrors({});
    try {
      await apiFetch('/api/admin/access-config', {
        method: 'PATCH',
        token: tenantToken,
        body: accessConfig,
      });
      await refreshBootstrap();
      toast.success('Política de acceso actualizada', 'Los cambios ya aplican al portal y login.');
    } catch (err) {
      setAccessErrors(extractFieldErrors(err));
      toast.error('Error guardando política', err instanceof Error ? err.message : '');
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken) return;
    const errs: FieldErrors = {};
    if (!editingUserId && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newUser.email)) {
      errs.email = 'Ingresa un correo electrónico válido.';
    }
    if (newUser.firstName.trim().length < 2) errs.firstName = 'Mínimo 2 caracteres.';
    if (newUser.lastName.trim().length < 2) errs.lastName = 'Mínimo 2 caracteres.';
    if (newUser.roleCodes.length === 0) {
      errs.roleCodes = 'Selecciona al menos un rol institucional.';
    }
    if (!editingUserId && newUser.password && newUser.password.length < 8) {
      errs.password = 'Si defines contraseña inicial, debe tener al menos 8 caracteres, mayúscula, minúscula y número.';
    }
    if (Object.keys(errs).length > 0) {
      setUserErrors(errs);
      toast.warning('Error en datos del usuario', 'Revisa los campos marcados en rojo.');
      return;
    }
    setUserErrors({});
    try {
      if (editingUserId) {
        await apiFetch(`/api/admin/users/${editingUserId}`, {
          method: 'PATCH',
          token: tenantToken,
          body: {
            firstName: newUser.firstName.trim(),
            lastName: newUser.lastName.trim(),
            phone: newUser.phone.trim() || null,
            status: newUser.status,
            roleCodes: newUser.roleCodes,
          },
        });
        toast.success('Usuario actualizado', `${newUser.firstName} ${newUser.lastName} fue guardado.`);
      } else {
        await apiFetch('/api/admin/users', {
          method: 'POST',
          token: tenantToken,
          body: {
            email: newUser.email,
            firstName: newUser.firstName,
            lastName: newUser.lastName,
            phone: newUser.phone.trim() || undefined,
            roleCodes: newUser.roleCodes,
            ...(newUser.password ? { password: newUser.password } : {}),
          },
        });
        toast.success('Usuario creado', 'Ya puede iniciar sesión con su correo electrónico.');
      }
      setEditingUserId(null);
      setNewUser({
        email: '',
        firstName: '',
        lastName: '',
        phone: '',
        status: 'ACTIVE',
        roleCodes: ['TEACHER'],
        password: '',
      });
      await loadAll(tenantToken);
      setUsersTab('DIRECTORY');
    } catch (err) {
      setUserErrors(extractFieldErrors(err));
      toast.error('No se pudo guardar el usuario', err instanceof Error ? err.message : '');
    }
  }

  function openRegistrationReview(reg: RegistrationItem) {
    setReviewingRegistration(reg);
    setApprovalOptions({
      updateExistingGuardianContact:
        schoolConfig?.institutionalSettings?.allowGuardianContactAutoUpdateOnApproval ?? true,
      createInscription: Boolean(reg.reconciliation?.admissionsEnabled),
      academicGroupId: reg.reconciliation?.matchingGroups?.[0]?.id ?? '',
    });
  }

  async function handleRegistrationAction(
    id: string,
    action: 'approve' | 'reject',
    customOptions?: {
      updateExistingGuardianContact?: boolean;
      createInscription?: boolean;
      academicGroupId?: string | null;
    },
  ) {
    if (!tenantToken) return;
    setApprovingRegistration(true);
    try {
      const res = await apiFetch<{
        status: string;
        reconciliation?: {
          studentCreated?: boolean;
          guardianCreated?: boolean;
          guardianContactUpdated?: boolean;
          enrollmentCode?: string | null;
        };
      }>(`/api/admin/registrations/${id}/${action}`, {
        method: 'POST',
        token: tenantToken,
        body:
          action === 'reject'
            ? { reason: 'Rechazada por administración' }
            : {
                updateExistingGuardianContact:
                  customOptions?.updateExistingGuardianContact ?? true,
                createInscription: customOptions?.createInscription ?? true,
                ...(customOptions?.academicGroupId
                  ? { academicGroupId: customOptions.academicGroupId }
                  : {}),
              },
      });
      await loadAll(tenantToken);
      setReviewingRegistration(null);
      if (action === 'approve') {
        const rec = res.reconciliation;
        const notes: string[] = ['Cuenta activada'];
        if (rec?.enrollmentCode) notes.push(`Inscripción ${rec.enrollmentCode} creada`);
        if (rec?.guardianContactUpdated) notes.push('Contacto de acudiente actualizado');
        toast.success('Solicitud aprobada y reconciliada', notes.join(' · '));
      } else {
        toast.success('Solicitud rechazada', 'El acceso fue denegado.');
      }
    } catch (err) {
      toast.error('Error procesando solicitud', err instanceof Error ? err.message : '');
    } finally {
      setApprovingRegistration(false);
    }
  }

  const effectiveActiveTabId =
    section === 'REPORT_DETAIL' && selectedReportCode
      ? `REPORT:${selectedReportCode}`
      : section === 'MY_SIGNATURE'
        ? 'MY_PROFILE'
        : section;

  const tenantRolesKey = tenantUser ? [...tenantUser.roles].sort().join(',') : '';
  const favoriteReportsScopeKey = `${bootstrap?.tenant?.slug ?? 'tenant'}:${tenantUser?.id ?? 'anon'}`;
  const tabStorageKey = tenantUser
    ? `cincod_admin_tabs:${bootstrap?.tenant?.slug ?? 'tenant'}:${tenantUser.id}:${rolePreview?.roleCode ?? 'SELF'}:${tenantRolesKey}`
    : null;

  useEffect(() => {
    setFavoriteReportCodes(readFavoriteReports(favoriteReportsScopeKey));
  }, [favoriteReportsScopeKey]);

  const handleToggleFavoriteReport = useCallback(
    (report: TenantReportItem) => {
      const wasFavorite = favoriteReportCodes.includes(report.code);
      const next = toggleFavoriteReportCode(favoriteReportCodes, report.code);
      setFavoriteReportCodes(next);
      saveFavoriteReports(favoriteReportsScopeKey, next);
      if (wasFavorite) {
        toast.info('Quitado de favoritos', report.name);
      } else {
        toast.success(
          'Agregado a favoritos',
          `${report.name} ahora aparece en Todos los Informes → Favoritos.`,
        );
      }
    },
    [favoriteReportCodes, favoriteReportsScopeKey, toast],
  );

  useEffect(() => {
    if (!tabStorageKey) {
      hydratedTabKeyRef.current = null;
      setOpenTabIds([]);
      setMountedTabIds(['DASHBOARD']);
      return;
    }
    const isContextSwitch =
      hydratedTabKeyRef.current !== null && hydratedTabKeyRef.current !== tabStorageKey;
    hydratedTabKeyRef.current = tabStorageKey;
    skipNextTabPersistRef.current = true;

    let restored: string[] = [];
    if (typeof window !== 'undefined') {
      try {
        const raw = window.sessionStorage.getItem(tabStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const seen = new Set<string>();
            for (const item of parsed) {
              if (typeof item === 'string' && item && item !== 'DASHBOARD' && !seen.has(item)) {
                seen.add(item);
                restored.push(item);
              }
            }
            restored = restored.slice(-MAX_ADMIN_WORKSPACE_TABS);
          }
        }
      } catch {
        restored = [];
      }
    }

    if (isContextSwitch) {
      setSection('DASHBOARD');
      setSelectedReportCode(null);
      setMountedTabIds(['DASHBOARD']);
    }
    setOpenTabIds(restored);
  }, [tabStorageKey]);

  useEffect(() => {
    if (!tabStorageKey || hydratedTabKeyRef.current !== tabStorageKey) return;
    if (!effectiveActiveTabId) return;
    setMountedTabIds((prev) =>
      prev.includes(effectiveActiveTabId) ? prev : [...prev, effectiveActiveTabId],
    );
    if (effectiveActiveTabId === 'DASHBOARD') return;
    setOpenTabIds((prev) => {
      if (prev.includes(effectiveActiveTabId)) return prev;
      const next = [...prev, effectiveActiveTabId];
      return next.length > MAX_ADMIN_WORKSPACE_TABS
        ? next.slice(next.length - MAX_ADMIN_WORKSPACE_TABS)
        : next;
    });
  }, [effectiveActiveTabId, tabStorageKey]);

  // Desmontar limpiamente cualquier pestaña que ya no esté abierta en la barra
  useEffect(() => {
    const allowed = new Set<string>(['DASHBOARD', ...openTabIds]);
    if (effectiveActiveTabId) allowed.add(effectiveActiveTabId);
    setMountedTabIds((prev) => {
      const filtered = prev.filter((id) => allowed.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [openTabIds, effectiveActiveTabId]);

  useEffect(() => {
    if (!tabStorageKey || hydratedTabKeyRef.current !== tabStorageKey) return;
    if (skipNextTabPersistRef.current) {
      skipNextTabPersistRef.current = false;
      return;
    }
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(tabStorageKey, JSON.stringify(openTabIds));
    } catch {
      // Ignorar errores de cuota de sessionStorage
    }
  }, [openTabIds, tabStorageKey]);

  function activateWorkspaceTab(tabId: string, options?: { fromSidebar?: boolean }) {
    const isAlreadyOpen = tabId === 'DASHBOARD' || openTabIds.includes(tabId);
    if (tabId === 'DASHBOARD') {
      setSection('DASHBOARD');
    } else if (tabId.startsWith('REPORT:')) {
      setSelectedReportCode(tabId.slice(7));
      setSection('REPORT_DETAIL');
    } else {
      if (tabId === 'MY_PROFILE' && options?.fromSidebar && !isAlreadyOpen) {
        setProfileInitialTab('PROFILE');
        setProfileTabVersion((v) => v + 1);
      }
      setSection(tabId as AdminSection);
      if (tabId === 'ENROLLMENT_INSCRIPTIONS' && options?.fromSidebar && !isAlreadyOpen) {
        setInscriptionsTab('WIZARD');
      }
      if (options?.fromSidebar && !isAlreadyOpen) {
        setPostsView('LIST');
        setMemoriesView('LIST');
        setDocsView('LIST');
      }
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleCloseWorkspaceTab(tabId: string) {
    if (tabId === 'DASHBOARD') return;
    const idx = openTabIds.indexOf(tabId);
    const next = openTabIds.filter((id) => id !== tabId);
    setOpenTabIds(next);
    setMountedTabIds((prev) => prev.filter((id) => id !== tabId));
    if (tabId === effectiveActiveTabId) {
      const fallbackId = next[idx] ?? next[idx - 1] ?? 'DASHBOARD';
      activateWorkspaceTab(fallbackId);
    }
  }

  function handleCloseOtherTabs(keepTabId: string) {
    if (keepTabId === 'DASHBOARD') {
      setOpenTabIds([]);
      setMountedTabIds(['DASHBOARD']);
      activateWorkspaceTab('DASHBOARD');
      return;
    }
    setOpenTabIds([keepTabId]);
    setMountedTabIds(['DASHBOARD', keepTabId]);
    activateWorkspaceTab(keepTabId);
  }

  function handleCloseAllTabs() {
    setOpenTabIds([]);
    setMountedTabIds(['DASHBOARD']);
    activateWorkspaceTab('DASHBOARD');
  }

  async function handleLogout() {
    if (tabStorageKey && typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(tabStorageKey);
      } catch {
        // Ignorar
      }
    }
    setOpenTabIds([]);
    setMountedTabIds(['DASHBOARD']);
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearTenantSession();
    toast.info('Sesión cerrada', 'Hasta pronto.');
    router.push('/login');
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  const pendingRegistrationsCount = registrations.filter((r) => r.status === 'PENDING').length;
  const openPqrsCount = pqrsList.filter((p) => p.status === 'OPEN').length;
  const activeUsers = users.filter((u) => u.status === 'ACTIVE');
  const nonStaffRoleCodes = new Set(['STUDENT', 'GUARDIAN', 'ASPIRANT']);
  const isStaffUser = (u: AdminUserItem) =>
    u.roles.length === 0 || u.roles.some((r) => !nonStaffRoleCodes.has(r.code));
  const directiveCandidateUsers = activeUsers.filter(
    (u) =>
      isStaffUser(u) ||
      u.id === schoolConfig?.rectorUserId ||
      u.id === schoolConfig?.secretaryUserId,
  );
  const selectedRectorUser =
    activeUsers.find((u) => u.id === schoolConfig?.rectorUserId) ?? null;
  const selectedSecretaryUser =
    activeUsers.find((u) => u.id === schoolConfig?.secretaryUserId) ?? null;
  const activeCampuses = campuses.filter((c) => c.isActive);
  const mainCampus = activeCampuses.find((c) => c.isMain) ?? activeCampuses[0] ?? null;
  const admissionsEnabled = Boolean(
    modules.find((m) => m.moduleCode === 'admissions')?.isEnabled,
  );

  const visibleReports = tenantReports.filter((r) => r.effectivelyVisible);
  const normalizedReportSearch = reportSearch.trim().toLowerCase();
  const filteredVisibleReports = normalizedReportSearch
    ? visibleReports.filter((r) =>
        [
          r.name,
          r.code,
          r.categoryLabel,
          r.moduleName,
          r.systemDescription,
          r.customDescription ?? '',
        ]
          .join(' ')
          .toLowerCase()
          .includes(normalizedReportSearch),
      )
    : visibleReports;
  const reportsPageSize = Math.max(
    3,
    Math.min(25, schoolConfig?.institutionalSettings?.reportsPerPage ?? 5),
  );
  const totalReportsPages = Math.max(1, Math.ceil(filteredVisibleReports.length / reportsPageSize));
  const safeReportsPage = Math.min(reportsPage, totalReportsPages);
  const pagedVisibleReports = filteredVisibleReports.slice(
    (safeReportsPage - 1) * reportsPageSize,
    safeReportsPage * reportsPageSize,
  );
  const selectedReport =
    (selectedReportCode
      ? visibleReports.find((r) => r.code === selectedReportCode) ??
        tenantReports.find((r) => r.code === selectedReportCode)
      : null) ??
    visibleReports[0] ??
    null;

  const isFullSchoolAdmin = Boolean(tenantUser?.roles.includes('SCHOOL_ADMIN'));
  const userPermSet = new Set(tenantUser?.permissions ?? []);
  const hasPerm = (...perms: string[]) =>
    isFullSchoolAdmin || perms.some((p) => userPermSet.has(p));

  const rawSidebarGroups: SidebarAccordionGroup[] = [
    {
      id: 'overview',
      label: getDashboardSidebarLabel(tenantUser?.roles ?? []),
      icon: LayoutDashboard,
      directItemId: 'DASHBOARD',
      items: [],
    },
    {
      id: 'configuration',
      label: 'Configuración',
      icon: Settings,
      defaultOpen: false,
      items: [
        ...(hasPerm('school_config:read')
          ? [{ id: 'CONFIG_SUMMARY', label: 'Resumen de Configuración', icon: ClipboardList }]
          : []),
        ...(hasPerm('school_config:read')
          ? [{ id: 'INSTITUTION', label: 'Datos de la Institución', icon: Landmark }]
          : []),
        ...(hasPerm('signatures:manage')
          ? [{ id: 'CONFIG_SIGNATURES', label: 'Firmas y Autoridades', icon: PenTool }]
          : []),
        ...(hasPerm('school_config:read', 'academic:manage')
          ? [
              {
                id: 'CAMPUSES',
                label: 'Sedes Educativas',
                icon: MapPin,
                badgeCount: activeCampuses.length,
              },
            ]
          : []),
        ...(hasPerm('academic:manage')
          ? [
              { id: 'ACADEMIC_SHIFTS', label: 'Jornadas', icon: Clock },
              { id: 'ACADEMIC_GRADES', label: 'Grados y CLEI', icon: BookOpen },
              { id: 'ACADEMIC_GROUP_CATALOG', label: 'Grupos (Catálogo)', icon: LayoutList },
            ]
          : []),
        ...(hasPerm('enrollments:manage')
          ? [
              {
                id: 'ENROLLMENT_REQUIREMENTS',
                label: 'Requisitos de Matrícula',
                icon: ClipboardCheck,
              },
            ]
          : []),
        ...(hasPerm('academic:manage')
          ? [
              { id: 'ACADEMIC_AREAS', label: 'Áreas Académicas', icon: Layers },
              { id: 'ACADEMIC_SUBJECTS', label: 'Asignaturas', icon: BookMarked },
              { id: 'ACADEMIC_CURRICULUM', label: 'Malla Curricular', icon: TableProperties },
            ]
          : []),
        ...(hasPerm('school_config:update', 'templates:select')
          ? [{ id: 'CONFIG_REPORTS', label: 'Informes', icon: FileSpreadsheet }]
          : []),
        ...(hasPerm('grading_config:manage')
          ? [{ id: 'GRADING_SCALE', label: 'Escala y Reglas SIEE', icon: SlidersHorizontal }]
          : []),
        ...(hasPerm('school_config:update')
          ? [
              { id: 'GLOBAL_SETTINGS', label: 'Configuración Global', icon: SlidersHorizontal },
              { id: 'CONFIG_SMTP', label: 'Correo SMTP', icon: Mail },
            ]
          : []),
      ],
    },
    {
      id: 'academic_year',
      label: 'Año Lectivo',
      icon: Calendar,
      defaultOpen: false,
      items: [
        ...(hasPerm('academic:manage')
          ? [
              { id: 'ACADEMIC_YEARS', label: 'Años Lectivos', icon: Calendar },
              { id: 'ACADEMIC_GROUPS', label: 'Grupos y Cupos', icon: Users },
            ]
          : []),
        ...(admissionsEnabled && hasPerm('enrollments:manage')
          ? [{ id: 'ACADEMIC_PUBLIC_ADMISSIONS', label: 'Inscripciones Web', icon: Globe }]
          : []),
        ...(hasPerm('periods:manage')
          ? [{ id: 'GRADING_PERIODS', label: 'Periodos y Ventanas ABAC', icon: CalendarClock }]
          : []),
        ...(hasPerm('teacher_load:manage')
          ? [{ id: 'ACADEMIC_ASSIGNMENTS', label: 'Carga Académica', icon: ClipboardList }]
          : []),
        ...(hasPerm('academic:manage')
          ? [{ id: 'ACADEMIC_COORDINATORS', label: 'Coordinadores por Grupo', icon: UserCog }]
          : []),
      ],
    },
    {
      id: 'enrollment',
      label: 'Inscripción y Matrícula',
      icon: UserPlus,
      defaultOpen: true,
      items: [
        ...(admissionsEnabled && hasPerm('enrollments:manage')
          ? [{ id: 'ENROLLMENT_INSCRIPTIONS', label: 'Inscripciones', icon: ClipboardCheck }]
          : []),
        ...(hasPerm('enrollments:read', 'enrollments:manage')
          ? [{ id: 'ENROLLMENT_MATRICULAS', label: 'Matrículas y Novedades', icon: FileCheck2 }]
          : []),
        ...(hasPerm('enrollments:read', 'enrollments:manage')
          ? [
              {
                id: 'ENROLLMENT_TRANSFERS',
                label: 'Traslados y Notas por Periodo',
                icon: ArrowRightLeft,
              },
            ]
          : []),
        ...(hasPerm('enrollments:manage', 'grades:publish')
          ? [{ id: 'ENROLLMENT_PROMOTION', label: 'Promoción y Reprobación', icon: GraduationCap }]
          : []),
        ...(hasPerm('students:read', 'students:write')
          ? [{ id: 'ENROLLMENT_STUDENTS', label: 'Estudiantes', icon: Contact }]
          : []),
        ...(hasPerm('enrollments:read', 'students:read')
          ? [{ id: 'ENROLLMENT_GUARDIANS', label: 'Acudientes', icon: Users }]
          : []),
        ...(hasPerm('enrollments:withdraw', 'simpade:read')
          ? [{ id: 'ENROLLMENT_CAUSES', label: 'Causales de Retiro', icon: AlertTriangle }]
          : []),
      ],
    },
    {
      id: 'academic_roadmap',
      label: 'Gestión Académica 5D',
      icon: GraduationCap,
      defaultOpen: true,
      items: [
        ...(hasPerm('academic:read')
          ? [{ id: 'ACADEMIC_TEACHERS', label: 'Docentes', icon: UserCheck }]
          : []),
        ...(hasPerm('grades:read', 'grades:write')
          ? [{ id: 'GRADING_GRADEBOOK', label: 'Planillas y Consolidado 5D', icon: Award }]
          : []),
        ...(allowLessonPlans && hasPerm('lesson_plans:read', 'lesson_plans:review')
          ? [{ id: 'LESSON_PLANS', label: 'Planeaciones Docentes', icon: ClipboardCheck }]
          : []),
        ...(allowOnlineAssessments && hasPerm('assessments:read', 'question_bank:manage')
          ? [{ id: 'QUESTION_BANK', label: 'Banco de Preguntas', icon: BookMarked }]
          : []),
        ...(hasPerm('attendance:read', 'attendance:write')
          ? [{ id: 'ATTENDANCE_CONTROL', label: 'Control de Asistencia', icon: CalendarCheck }]
          : []),
      ],
    },
    ...(hasPerm('documents:generate')
      ? [
          {
            id: 'reports',
            label: 'Informes',
            icon: FileSpreadsheet,
            defaultOpen: true,
            isActiveOverride:
              section === 'REPORT_DETAIL' ||
              section === 'REPORTS_HISTORY' ||
              section === 'REPORTS_TEMPLATES' ||
              section === 'REPORTS_CATALOG',
            activeItemLabelOverride:
              section === 'REPORT_DETAIL' && selectedReport ? selectedReport.name : undefined,
            badgeCountOverride: visibleReports.length,
            headerContent: (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={reportSearch}
                  onChange={(e) => {
                    setReportSearch(e.target.value);
                    setReportsPage(1);
                  }}
                  placeholder="Buscar informe..."
                  aria-label="Buscar informe"
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                {reportSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setReportSearch('');
                      setReportsPage(1);
                    }}
                    aria-label="Limpiar búsqueda de informes"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ),
            items: pagedVisibleReports.map((rep) => {
              const isFav = favoriteReportCodes.includes(rep.code);
              return {
                id: `REPORT:${rep.code}`,
                label: rep.name,
                icon: rep.isImplemented ? FileText : Clock,
                trailingAction: {
                  icon: Star,
                  active: isFav,
                  title: isFav ? 'Quitar de favoritos' : 'Marcar como favorito',
                  ariaLabel: isFav
                    ? `Quitar ${rep.name} de favoritos`
                    : `Marcar ${rep.name} como favorito`,
                  onClick: () => handleToggleFavoriteReport(rep),
                },
              };
            }),
            middleContent:
              filteredVisibleReports.length === 0 ? (
                <p className="px-3 py-1.5 text-[11px] italic text-slate-400">
                  {normalizedReportSearch
                    ? 'No se encontraron informes.'
                    : 'Sin informes activos en Configuración.'}
                </p>
              ) : totalReportsPages > 1 ? (
                <div className="flex items-center justify-between gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600">
                  <button
                    type="button"
                    disabled={safeReportsPage <= 1}
                    onClick={() => setReportsPage((p) => Math.max(1, p - 1))}
                    aria-label="Página anterior de informes"
                    className="rounded p-0.5 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span>
                    {safeReportsPage} / {totalReportsPages}{' '}
                    <span className="font-normal text-slate-400">
                      ({filteredVisibleReports.length})
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={safeReportsPage >= totalReportsPages}
                    onClick={() => setReportsPage((p) => Math.min(totalReportsPages, p + 1))}
                    aria-label="Página siguiente de informes"
                    className="rounded p-0.5 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <p className="px-3 pt-0.5 text-[10px] text-slate-400">
                  {filteredVisibleReports.length} informe(s) disponible(s)
                </p>
              ),
            subSectionLabel: 'Historial y Plantillas',
            subItems: [
              { id: 'REPORTS_HISTORY', label: 'Historial de Emitidos', icon: History },
              ...(hasPerm('templates:select')
                ? [{ id: 'REPORTS_TEMPLATES', label: 'Plantillas PDF', icon: Palette }]
                : []),
              {
                id: 'REPORTS_CATALOG',
                label: 'Todos los Informes',
                icon: LayoutGrid,
                badgeCount: visibleReports.length,
              },
            ],
          },
        ]
      : []),
    {
      id: 'portal',
      label: 'Portal Público Web',
      icon: Globe,
      defaultOpen: false,
      items: [
        ...(hasPerm('school_config:update')
          ? [{ id: 'WEB_DESIGN', label: 'Diseño Web y Pie de Página', icon: Palette }]
          : []),
        ...(hasPerm('landing:manage')
          ? [
              { id: 'LANDING_HERO', label: 'Banner y Secciones', icon: LayoutTemplate },
              { id: 'LANDING_POSTS', label: 'Noticias y Comunicados', icon: Newspaper },
              { id: 'LANDING_MEMORIES', label: 'Memorias y Galería', icon: History },
              { id: 'LANDING_DOCS', label: 'Documentos Públicos', icon: FileText },
            ]
          : []),
        ...(hasPerm('pqrs:read', 'pqrs:respond')
          ? [
              {
                id: 'LANDING_PQRS',
                label: 'Buzón PQRS',
                icon: MessageSquare,
                badgeCount: openPqrsCount,
              },
            ]
          : []),
      ],
    },
    {
      id: 'security',
      label: 'Seguridad y Sistema',
      icon: Shield,
      defaultOpen: false,
      items: [
        ...(hasPerm('modules:toggle')
          ? [{ id: 'MODULES', label: 'Módulos del Sistema', icon: Layers }]
          : []),
        ...(hasPerm('access_policy:update')
          ? [{ id: 'ACCESS', label: 'Política de Acceso', icon: Lock }]
          : []),
        ...(hasPerm('users:read', 'users:approve_registration')
          ? [
              {
                id: 'USERS',
                label: 'Usuarios y Solicitudes',
                icon: Users,
                badgeCount: pendingRegistrationsCount,
              },
            ]
          : []),
      ],
    },
    {
      id: 'my-profile',
      label: 'Mi Perfil',
      icon: UserCircle,
      directItemId: 'MY_PROFILE',
      items: [],
    },
  ];

  const sidebarGroups: SidebarAccordionGroup[] = rawSidebarGroups.filter(
    (g) => Boolean(g.directItemId) || g.items.length > 0 || Boolean(g.subItems?.length),
  );

  const sidebarItemLookup = new Map<
    string,
    { label: string; icon: typeof Home; badgeCount?: number }
  >();
  for (const g of sidebarGroups) {
    if (g.directItemId) {
      sidebarItemLookup.set(g.directItemId, {
        label: g.label,
        icon: g.icon,
        badgeCount: g.badgeCountOverride,
      });
    }
    for (const item of g.items) {
      sidebarItemLookup.set(item.id, {
        label: item.label,
        icon: item.icon,
        badgeCount: item.badgeCount,
      });
    }
    if (g.subItems) {
      for (const sub of g.subItems) {
        sidebarItemLookup.set(sub.id, {
          label: sub.label,
          icon: sub.icon,
          badgeCount: sub.badgeCount,
        });
      }
    }
  }

  const dashboardRoleLabel = getDashboardSidebarLabel(tenantUser?.roles ?? []);
  const workspaceTabItems: WorkspaceTabItem[] = [
    {
      id: 'DASHBOARD',
      label: 'Inicio',
      tooltip: dashboardRoleLabel,
      icon: Home,
      pinned: true,
    },
  ];
  for (const tabId of openTabIds) {
    if (tabId === 'DASHBOARD') continue;
    const navMeta = sidebarItemLookup.get(tabId);
    if (navMeta) {
      workspaceTabItems.push({
        id: tabId,
        label: navMeta.label,
        icon: navMeta.icon,
        badgeCount: navMeta.badgeCount,
      });
      continue;
    }
    if (tabId.startsWith('REPORT:')) {
      const rep = tenantReports.find((r) => `REPORT:${r.code}` === tabId && r.isEnabled);
      if (rep) {
        workspaceTabItems.push({
          id: tabId,
          label: rep.name,
          icon: rep.isImplemented ? FileText : Clock,
        });
      }
      continue;
    }
    if (tabId === 'DOCUMENTS_PDF') {
      workspaceTabItems.push({
        id: 'DOCUMENTS_PDF',
        label: 'Documentos PDF',
        icon: FileSpreadsheet,
      });
    }
  }

  const isTabMounted = (tabId: string) =>
    effectiveActiveTabId === tabId || mountedTabIds.includes(tabId);
  const isTabVisible = (tabId: string) => effectiveActiveTabId === tabId;

  const mountedReportTabs = mountedTabIds
    .filter((id) => id.startsWith('REPORT:'))
    .map((tabId) => {
      const code = tabId.slice(7);
      const rep = tenantReports.find((r) => r.code === code && r.isEnabled);
      return rep ? { tabId, report: rep } : null;
    })
    .filter((item): item is { tabId: string; report: TenantReportItem } => item !== null);
  if (
    section === 'REPORT_DETAIL' &&
    selectedReport &&
    !mountedReportTabs.some((t) => t.tabId === `REPORT:${selectedReport.code}`)
  ) {
    mountedReportTabs.push({ tabId: `REPORT:${selectedReport.code}`, report: selectedReport });
  }

  const STRUCTURE_TAB_SLOTS: ReadonlyArray<{ tabId: AdminSection; tab: StructureTabKey }> = [
    { tabId: 'ACADEMIC_YEARS', tab: 'YEARS' },
    { tabId: 'ACADEMIC_SHIFTS', tab: 'SHIFTS' },
    { tabId: 'ACADEMIC_GRADES', tab: 'GRADES' },
    { tabId: 'ACADEMIC_GROUP_CATALOG', tab: 'GROUP_CATALOG' },
    { tabId: 'ACADEMIC_GROUPS', tab: 'GROUPS' },
  ];

  const CURRICULUM_TAB_SLOTS: ReadonlyArray<{ tabId: AdminSection; tab: CurriculumTabKey }> = [
    { tabId: 'ACADEMIC_AREAS', tab: 'AREAS' },
    { tabId: 'ACADEMIC_SUBJECTS', tab: 'SUBJECTS' },
    { tabId: 'ACADEMIC_CURRICULUM', tab: 'CURRICULUM' },
    { tabId: 'ACADEMIC_TEACHERS', tab: 'TEACHERS' },
    { tabId: 'ACADEMIC_ASSIGNMENTS', tab: 'ASSIGNMENTS' },
  ];

  const ENROLLMENT_TAB_SLOTS: ReadonlyArray<{ tabId: AdminSection; tab: EnrollmentsTabKey }> = [
    { tabId: 'ENROLLMENT_MATRICULAS', tab: 'ENROLLMENTS' },
    { tabId: 'ENROLLMENT_STUDENTS', tab: 'STUDENTS' },
    { tabId: 'ENROLLMENT_GUARDIANS', tab: 'GUARDIANS' },
    { tabId: 'ENROLLMENT_CAUSES', tab: 'CAUSES' },
  ];

  const landingContentMeta: Record<
    'LANDING_POSTS' | 'LANDING_MEMORIES' | 'LANDING_DOCS' | 'LANDING_PQRS',
    { title: string; subtitle: string }
  > = {
    LANDING_POSTS: {
      title: 'Noticias y Comunicados',
      subtitle: 'Publica noticias, circulares y eventos institucionales en el portal público web.',
    },
    LANDING_MEMORIES: {
      title: 'Memorias y Galería Institucional',
      subtitle: 'Conserva la memoria histórica, eventos culturales, deportivos y promociones del colegio.',
    },
    LANDING_DOCS: {
      title: 'Documentos Públicos y Transparencia',
      subtitle: 'Publica el PEI, Manual de Convivencia, SIEE, resoluciones y documentos PDF descargables.',
    },
    LANDING_PQRS: {
      title: 'Buzón de Solicitudes PQRS',
      subtitle: 'Gestiona peticiones, quejas, reclamos y sugerencias radicadas desde el portal público.',
    },
  };

  return (
    <AccordionSidebarShell
      brandTitle={schoolConfig?.officialName ?? bootstrap?.schoolConfig?.officialName ?? 'Panel Institucional'}
      brandSubtitle={
        schoolConfig?.slogan?.trim() ||
        bootstrap?.schoolConfig?.slogan?.trim() ||
        'Plataforma Educativa 5D'
      }
      brandLogoUrl={bootstrap?.schoolConfig?.logoUrl}
      groups={sidebarGroups}
      activeItemId={
        section === 'REPORT_DETAIL' && selectedReport
          ? `REPORT:${selectedReport.code}`
          : section === 'MY_SIGNATURE'
            ? 'MY_PROFILE'
            : section
      }
      onSelectItem={(id) => activateWorkspaceTab(id, { fromSidebar: true })}
      workspaceTabs={{
        tabs: workspaceTabItems,
        activeTabId: effectiveActiveTabId,
        onSelectTab: (tabId) => activateWorkspaceTab(tabId),
        onCloseTab: handleCloseWorkspaceTab,
        onCloseOtherTabs: handleCloseOtherTabs,
        onCloseAllTabs: handleCloseAllTabs,
      }}
      onNotificationNavigate={navigateFromTargetUrl}
      helpTour={{
        scopeKey: `admin:${bootstrap?.tenant.slug ?? 'default'}:${tenantUser?.id ?? 'anon'}:${tenantUser?.roles[0] ?? 'ADMIN'}`,
        primaryTour: getAdminSectionTour(section, {
          selectedReportName: selectedReport?.name ?? null,
        }),
        secondaryTours: [ADMIN_GENERAL_TOUR],
        catalogTourIds: ADMIN_CATALOG_TOUR_IDS,
        theme: 'brand',
      }}
      headerActions={
        <>
          <RoleSwitcherMenu />
          <Link
            href="/"
            title="Ir al Portal Público"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Portal Público</span>
          </Link>
          <span aria-hidden="true" className="hidden h-5 w-px bg-slate-200 sm:inline-block" />
          <UserProfileChip
            active={section === 'MY_PROFILE' || section === 'MY_SIGNATURE'}
            onOpenProfile={() => {
              setProfileInitialTab('PROFILE');
              setProfileTabVersion((v) => v + 1);
              setSection('MY_PROFILE');
            }}
            onOpenChangePassword={() => {
              setProfileInitialTab('PASSWORD');
              setProfileTabVersion((v) => v + 1);
              setSection('MY_PROFILE');
            }}
            onLogout={handleLogout}
          />
        </>
      }
    >
      {/* SECCIÓN 0: DASHBOARD INICIAL POR ROL (DISPATCHER — KEEP-ALIVE) */}
      {isTabMounted('DASHBOARD') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('DASHBOARD') ? 'true' : undefined}
          className={isTabVisible('DASHBOARD') ? '' : 'hidden'}
        >
          <RoleDashboardDispatcher
            key={`${tenantToken}:${tenantUser?.roles.join(',') ?? ''}`}
            token={tenantToken}
            roles={tenantUser?.roles ?? []}
            userFullName={
              tenantUser ? `${tenantUser.firstName} ${tenantUser.lastName}`.trim() : undefined
            }
            schoolName={schoolConfig?.officialName ?? bootstrap?.schoolConfig?.officialName}
            onNavigate={navigateToSection}
          />
        </div>
      )}

      {/* SECCIÓN 1A: DATOS DE LA INSTITUCIÓN (GOBIERNO, NORMATIVA Y ESCUDO) */}
      {section === 'INSTITUTION' && schoolConfig && (
        <form
          noValidate
          data-tour-active-panel="true"
          onSubmit={(e) => saveSchoolConfig(e, 'INSTITUTION')}
          className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-bold text-slate-900">Datos de la Institución</h1>
              <p className="text-xs text-slate-500">
                Fuente oficial de información legal, calendario, Rector(a) vinculado y escudo para toda la plataforma, boletines PDF y SIMAT.
              </p>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Save className="h-4 w-4" />
              Guardar Institución
            </button>
          </div>

          <FormTabs
            activeTab={institutionTab}
            onChange={(id) => setInstitutionTab(id as typeof institutionTab)}
            tabs={[
              {
                id: 'GENERAL',
                label: 'Datos Generales y Normativa',
                icon: Landmark,
                hasError: Boolean(brandingErrors.officialName || brandingErrors.shortName),
              },
              {
                id: 'GOVERNANCE',
                label: 'Gobierno Directivo',
                icon: UserCheck,
              },
              {
                id: 'LOGO',
                label: 'Escudos Institucionales',
                icon: Upload,
              },
            ]}
          />

          {institutionTab === 'GENERAL' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Nombre Oficial del Colegio"
                required
                icon={Building2}
                error={brandingErrors.officialName}
              >
                <input
                  value={schoolConfig.officialName}
                  onChange={(e) => {
                    setSchoolConfig({ ...schoolConfig, officialName: e.target.value });
                    setBrandingErrors((p) => ({ ...p, officialName: '' }));
                  }}
                  className={fieldInputClass(Boolean(brandingErrors.officialName))}
                />
              </FormField>

              <FormField label="Nombre Corto" required error={brandingErrors.shortName}>
                <input
                  value={schoolConfig.shortName}
                  onChange={(e) => {
                    setSchoolConfig({ ...schoolConfig, shortName: e.target.value });
                    setBrandingErrors((p) => ({ ...p, shortName: '' }));
                  }}
                  className={fieldInputClass(Boolean(brandingErrors.shortName))}
                />
              </FormField>

              <FormField label="Lema Institucional" className="sm:col-span-2">
                <input
                  value={schoolConfig.slogan ?? ''}
                  onChange={(e) => setSchoolConfig({ ...schoolConfig, slogan: e.target.value })}
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Código DANE Institucional (opcional)">
                <input
                  value={schoolConfig.daneCode ?? ''}
                  onChange={(e) => setSchoolConfig({ ...schoolConfig, daneCode: e.target.value })}
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="NIT (opcional)">
                <input
                  value={schoolConfig.nit ?? ''}
                  onChange={(e) => setSchoolConfig({ ...schoolConfig, nit: e.target.value })}
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Resolución de Aprobación (opcional)">
                <input
                  value={schoolConfig.approvalResolution ?? ''}
                  onChange={(e) =>
                    setSchoolConfig({ ...schoolConfig, approvalResolution: e.target.value })
                  }
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Código ICFES (opcional)">
                <input
                  value={schoolConfig.icfesCode ?? ''}
                  onChange={(e) => setSchoolConfig({ ...schoolConfig, icfesCode: e.target.value })}
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField label="Calendario Académico">
                <SearchableSelect
                  value={schoolConfig.calendarType}
                  onChange={(e) => setSchoolConfig({ ...schoolConfig, calendarType: e.target.value })}
                  className={fieldInputClass(false)}
                >
                  <option value="CALENDAR_A">Calendario A</option>
                  <option value="CALENDAR_B">Calendario B</option>
                  <option value="CUSTOM">Personalizado</option>
                </SearchableSelect>
              </FormField>

              <FormField label="Moneda / Zona Horaria">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={schoolConfig.currencyCode}
                    onChange={(e) =>
                      setSchoolConfig({ ...schoolConfig, currencyCode: e.target.value.toUpperCase() })
                    }
                    maxLength={3}
                    placeholder="COP"
                    className={fieldInputClass(false)}
                  />
                  <input
                    value={schoolConfig.timezone}
                    onChange={(e) => setSchoolConfig({ ...schoolConfig, timezone: e.target.value })}
                    placeholder="America/Bogota"
                    className={fieldInputClass(false)}
                  />
                </div>
              </FormField>
            </div>
          )}

          {institutionTab === 'GOVERNANCE' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-xs text-blue-950">
                <span>
                  El <strong>Rector(a)</strong> y la <strong>Secretaría Académica</strong> se vinculan directamente con usuarios registrados en la institución.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingUserId(null);
                    setNewUser((prev) => ({ ...prev, roleCodes: ['RECTOR'] }));
                    setUsersTab('CREATE');
                    setSection('USERS');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 font-semibold text-blue-800 shadow-sm ring-1 ring-blue-200 hover:bg-blue-50"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Registrar nuevo usuario Rector(a)
                </button>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                {/* Tarjeta Rector(a) */}
                <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                    <UserCheck className="h-4 w-4 text-blue-700" />
                    Rector(a) de la Institución
                  </h3>

                  <FormField
                    label="Usuario vinculado como Rector(a)"
                    hint="Solo muestra personal institucional activo (directivos, administrativos y docentes)."
                  >
                    <SearchableSelect
                      value={schoolConfig.rectorUserId ?? ''}
                      onChange={(e) => {
                        const selectedId = e.target.value || null;
                        const found = activeUsers.find((u) => u.id === selectedId);
                        setSchoolConfig({
                          ...schoolConfig,
                          rectorUserId: selectedId,
                          rectorName: found ? `${found.firstName} ${found.lastName}`.trim() : null,
                        });
                      }}
                      className={fieldInputClass(false)}
                    >
                      <option value="">— Seleccionar Rector(a) desde personal —</option>
                      {directiveCandidateUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.firstName} {u.lastName} ({u.email}) —{' '}
                          {u.roles.map((r) => r.name).join(', ')}
                        </option>
                      ))}
                    </SearchableSelect>
                  </FormField>

                  {selectedRectorUser && !isStaffUser(selectedRectorUser) && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      El usuario vinculado tiene rol externo (Estudiante/Acudiente/Aspirante). Selecciona un funcionario institucional y guarda.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold text-slate-700">
                        Estado de Firma Digital
                      </p>
                      {schoolConfig.rectorSignatureId && tenantToken ? (
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            Cargada
                          </span>
                          <AuthenticatedSignatureImage
                            fileId={schoolConfig.rectorSignatureId}
                            token={tenantToken}
                            alt="Firma del Rector"
                            className="h-9 max-w-[120px] rounded border border-slate-200 bg-white object-contain p-0.5"
                          />
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          <AlertTriangle className="h-3 w-3" />
                          Pendiente por cargar
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSection('CONFIG_SIGNATURES')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                    >
                      <PenTool className="h-3.5 w-3.5" />
                      Gestionar en Panel de Firmas
                    </button>
                  </div>
                </div>

                {/* Tarjeta Secretaría Académica */}
                <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                    <UserCheck className="h-4 w-4 text-teal-700" />
                    Secretaría Académica
                  </h3>

                  <FormField
                    label="Usuario vinculado como Secretario(a) Académico(a)"
                    hint="Aparece en equipo directivo y firmas de certificados académicos (solo personal institucional)."
                  >
                    <SearchableSelect
                      value={schoolConfig.secretaryUserId ?? ''}
                      onChange={(e) => {
                        const selectedId = e.target.value || null;
                        const found = activeUsers.find((u) => u.id === selectedId);
                        setSchoolConfig({
                          ...schoolConfig,
                          secretaryUserId: selectedId,
                          secretaryName: found ? `${found.firstName} ${found.lastName}`.trim() : null,
                        });
                      }}
                      className={fieldInputClass(false)}
                    >
                      <option value="">— Seleccionar Secretario(a) desde personal —</option>
                      {directiveCandidateUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.firstName} {u.lastName} ({u.email}) —{' '}
                          {u.roles.map((r) => r.name).join(', ')}
                        </option>
                      ))}
                    </SearchableSelect>
                  </FormField>

                  {selectedSecretaryUser && !isStaffUser(selectedSecretaryUser) && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      El usuario vinculado tiene rol externo (Estudiante/Acudiente/Aspirante). Selecciona un funcionario institucional y guarda.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold text-slate-700">
                        Estado de Firma Digital
                      </p>
                      {schoolConfig.secretarySignatureId && tenantToken ? (
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            Cargada
                          </span>
                          <AuthenticatedSignatureImage
                            fileId={schoolConfig.secretarySignatureId}
                            token={tenantToken}
                            alt="Firma de Secretaría"
                            className="h-9 max-w-[120px] rounded border border-slate-200 bg-white object-contain p-0.5"
                          />
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          <AlertTriangle className="h-3 w-3" />
                          Pendiente por cargar
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSection('CONFIG_SIGNATURES')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                    >
                      <PenTool className="h-3.5 w-3.5" />
                      Gestionar en Panel de Firmas
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {institutionTab === 'LOGO' && (
            <div className="space-y-4">
              {/* Escudo 1: Escudo / Logo Oficial del Colegio */}
              <div className="flex flex-col items-start gap-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 sm:flex-row sm:items-center">
                {schoolConfig.logoUrl || bootstrap?.schoolConfig?.logoUrl ? (
                  <img
                    src={schoolConfig.logoUrl ?? bootstrap?.schoolConfig?.logoUrl ?? ''}
                    alt={schoolConfig.officialName}
                    className="h-24 w-24 rounded-xl border border-slate-200 bg-white object-contain p-2 shadow-sm"
                  />
                ) : (
                  <div
                    className="flex h-24 w-24 items-center justify-center rounded-xl text-2xl font-extrabold text-white"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    5D
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-slate-900">Escudo / Logo Oficial del Colegio</h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Se almacena fuera del webroot con validación de magic bytes y se muestra
                    automáticamente en el menú de la plataforma, en el portal web y en los encabezados
                    de boletines y certificados PDF.
                  </p>
                  <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100">
                    <Upload className="h-4 w-4 text-blue-600" />
                    Subir Escudo / Logo (PNG, JPEG, WEBP)
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) =>
                        handleBrandAssetUpload(e, 'logoFileId', 'Escudo institucional')
                      }
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Escudo 2: Segundo Escudo / Escudo Nacional (sincronizado con Plantillas PDF) */}
              <div className="flex flex-col items-start gap-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 sm:flex-row sm:items-center">
                {schoolConfig.secondaryLogoUrl ? (
                  <img
                    src={schoolConfig.secondaryLogoUrl}
                    alt="Segundo escudo institucional"
                    className="h-24 w-24 rounded-xl border border-slate-200 bg-white object-contain p-2 shadow-sm"
                  />
                ) : (
                  <div className="flex h-24 w-24 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-slate-400">
                    <Shield className="h-7 w-7" />
                    <span className="mt-1 text-[10px] font-semibold">Opcional</span>
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Segundo Escudo / Escudo Nacional (Informes PDF)
                    </h3>
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                      Sincronizado con Plantillas PDF
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Opcional (ej. Escudo de Colombia, Gobernación, Secretaría de Educación o
                    Municipio). Al cargarlo o retirarlo aquí se refleja automáticamente en{' '}
                    <strong>Informes → Plantillas PDF</strong> (Formatos y Encabezado Doble Escudo).
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100">
                      <Upload className="h-4 w-4 text-blue-600" />
                      {schoolConfig.secondaryLogoUrl
                        ? 'Cambiar Segundo Escudo (PNG, JPEG, WEBP)'
                        : 'Subir Segundo Escudo (PNG, JPEG, WEBP)'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) =>
                          handleBrandAssetUpload(
                            e,
                            'secondaryLogoFileId',
                            'Segundo escudo institucional',
                          )
                        }
                        className="hidden"
                      />
                    </label>
                    {schoolConfig.secondaryLogoUrl && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveSecondaryLogo()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </form>
      )}

      {/* SECCIÓN 1B: SEDES EDUCATIVAS (aca_sedes — KEEP-ALIVE) */}
      {isTabMounted('CAMPUSES') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('CAMPUSES') ? 'true' : undefined}
          className={isTabVisible('CAMPUSES') ? '' : 'hidden'}
        >
          <CampusesManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            campuses={campuses}
            users={users}
            onRefresh={async () => {
              await loadAll(tenantToken);
              await refreshBootstrap();
            }}
          />
        </div>
      )}

      {/* SECCIÓN 2A: DISEÑO WEB WHITE-LABEL Y PIE DE PÁGINA (PORTAL PÚBLICO) */}
      {section === 'WEB_DESIGN' && schoolConfig && (
        <form
          noValidate
          data-tour-active-panel="true"
          onSubmit={(e) => saveSchoolConfig(e, 'WEB_DESIGN')}
          className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-bold text-slate-900">Diseño Web y Pie de Página</h1>
              <p className="text-xs text-slate-500">
                Personaliza la paleta de colores CSS White-Label, las 3 columnas del pie de página y la imagen de fondo de las pantallas de inicio de sesión.
              </p>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Save className="h-4 w-4" />
              Guardar Diseño Web
            </button>
          </div>

          <FormTabs
            activeTab={webDesignTab}
            onChange={(id) => setWebDesignTab(id as typeof webDesignTab)}
            tabs={[
              {
                id: 'COLORS',
                label: 'Colores White-Label (CSS)',
                icon: Palette,
                hasError: Boolean(brandingErrors.brandPrimaryHex),
              },
              {
                id: 'FOOTER',
                label: 'Pie de Página (3 Secciones)',
                icon: Link2,
              },
              {
                id: 'LOGIN_BG',
                label: 'Fondo de Login',
                icon: ImageIcon,
              },
            ]}
          />

          {webDesignTab === 'COLORS' && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {[
                  { key: 'brandPrimaryHex', label: 'Primario' },
                  { key: 'brandSecondaryHex', label: 'Secundario' },
                  { key: 'brandAccentHex', label: 'Acento' },
                  { key: 'brandHeaderBgHex', label: 'Header Fondo' },
                  { key: 'brandHeaderTextHex', label: 'Header Texto' },
                ].map((c) => (
                  <FormField key={c.key} label={c.label} icon={Palette}>
                    <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white p-1.5">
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
                  </FormField>
                ))}
              </div>

              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl p-4 shadow-sm"
                style={{
                  backgroundColor: schoolConfig.brandHeaderBgHex,
                  color: schoolConfig.brandHeaderTextHex,
                }}
              >
                <div className="text-xs font-semibold">
                  Vista previa de encabezado — {schoolConfig.officialName}
                </div>
                <div className="flex gap-2">
                  <span
                    className="rounded-lg px-3 py-1 text-xs font-semibold text-white"
                    style={{ backgroundColor: schoolConfig.brandPrimaryHex }}
                  >
                    Botón Primario
                  </span>
                  <span
                    className="rounded-lg px-3 py-1 text-xs font-semibold text-white"
                    style={{ backgroundColor: schoolConfig.brandSecondaryHex }}
                  >
                    Secundario
                  </span>
                  <span
                    className="rounded-lg px-3 py-1 text-xs font-semibold text-white"
                    style={{ backgroundColor: schoolConfig.brandAccentHex }}
                  >
                    Acento
                  </span>
                </div>
              </div>
            </div>
          )}

          {webDesignTab === 'FOOTER' && (
            <div className="space-y-6">
              {/* Sección 1 del pie de página: Dirección y Contacto heredada de Sede Principal */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <MapPin className="h-4 w-4 text-blue-600" />
                    Sección 1 — Dirección y Contacto (heredada de Sede Principal)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSection('CAMPUSES')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Star className="h-3.5 w-3.5 text-amber-500" />
                    Gestionar Sedes Educativas
                  </button>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <FormField label="Título de la columna">
                    <input
                      value={footerConfig.contactTitle}
                      onChange={(e) =>
                        setFooterConfig({ ...footerConfig, contactTitle: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600">
                    <p className="font-semibold text-slate-800">
                      Sede Principal: {mainCampus ? `${mainCampus.name} (${mainCampus.code})` : 'Sin configurar'}
                    </p>
                    <p className="mt-0.5">
                      {mainCampus?.address || 'Sin dirección'}
                      {mainCampus?.cityName ? ` · ${mainCampus.cityName}` : ''}
                    </p>
                    <p className="mt-0.5">
                      {mainCampus?.phone || 'Sin teléfono'} · {mainCampus?.email || 'Sin correo'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Sección 2 del pie de página: Enlaces de Interés */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <Link2 className="h-4 w-4 text-blue-600" />
                    Sección 2 — Enlaces de Interés
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setFooterConfig({
                        ...footerConfig,
                        quickLinks: [
                          ...footerConfig.quickLinks,
                          { label: 'Nuevo enlace', href: '/acerca' },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar enlace
                  </button>
                </div>

                <div className="mt-3 space-y-3">
                  <FormField label="Título de la columna">
                    <input
                      value={footerConfig.linksTitle}
                      onChange={(e) =>
                        setFooterConfig({ ...footerConfig, linksTitle: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <div className="space-y-2">
                    {footerConfig.quickLinks.map((lnk: FooterLinkItem, idx: number) => (
                      <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                        <input
                          placeholder="Etiqueta (ej. Acerca del Colegio)"
                          value={lnk.label}
                          onChange={(e) => {
                            const next = [...footerConfig.quickLinks];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setFooterConfig({ ...footerConfig, quickLinks: next });
                          }}
                          className={fieldInputClass(false)}
                        />
                        <input
                          placeholder="URL (/acerca, /contacto, https://...)"
                          value={lnk.href}
                          onChange={(e) => {
                            const next = [...footerConfig.quickLinks];
                            next[idx] = { ...next[idx], href: e.target.value };
                            setFooterConfig({ ...footerConfig, quickLinks: next });
                          }}
                          className={fieldInputClass(false)}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setFooterConfig({
                              ...footerConfig,
                              quickLinks: footerConfig.quickLinks.filter((_, i) => i !== idx),
                            })
                          }
                          className="rounded-lg border border-red-200 bg-red-50 px-2.5 text-red-600 hover:bg-red-100"
                          title="Eliminar enlace"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sección 3 del pie de página: Horarios de Atención, Redes y Aviso Legal */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                  <Clock className="h-4 w-4 text-blue-600" />
                  Sección 3 — Horarios de Atención, Redes y Transparencia
                </h3>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <FormField label="Título de la columna">
                    <input
                      value={footerConfig.scheduleTitle}
                      onChange={(e) =>
                        setFooterConfig({ ...footerConfig, scheduleTitle: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <FormField label="WhatsApp institucional (opcional)">
                    <input
                      placeholder="573001234567"
                      value={footerConfig.whatsappNumber}
                      onChange={(e) =>
                        setFooterConfig({ ...footerConfig, whatsappNumber: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <FormField
                    label="Horarios de atención (una línea por horario)"
                    className="sm:col-span-2"
                  >
                    <textarea
                      rows={3}
                      value={footerConfig.scheduleLines.join('\n')}
                      onChange={(e) =>
                        setFooterConfig({
                          ...footerConfig,
                          scheduleLines: e.target.value
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <FormField label="Facebook (URL opcional)">
                    <input
                      placeholder="https://facebook.com/..."
                      value={footerConfig.facebookUrl}
                      onChange={(e) =>
                        setFooterConfig({ ...footerConfig, facebookUrl: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <FormField label="Instagram (URL opcional)">
                    <input
                      placeholder="https://instagram.com/..."
                      value={footerConfig.instagramUrl}
                      onChange={(e) =>
                        setFooterConfig({ ...footerConfig, instagramUrl: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <FormField label="YouTube (URL opcional)">
                    <input
                      placeholder="https://youtube.com/..."
                      value={footerConfig.youtubeUrl}
                      onChange={(e) =>
                        setFooterConfig({ ...footerConfig, youtubeUrl: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <FormField label="Nota legal / Habeas Data">
                    <input
                      value={footerConfig.legalNote}
                      onChange={(e) =>
                        setFooterConfig({ ...footerConfig, legalNote: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                </div>
              </div>
            </div>
          )}

          {webDesignTab === 'LOGIN_BG' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-2xl">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <ImageIcon className="h-4 w-4 text-blue-600" />
                      Imagen de Fondo de Pantalla Completa para Login
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">
                      Se muestra cubriendo toda la ventana (<code>cover</code> centrado) en las
                      pantallas de <strong>Iniciar Sesión</strong> (<code>/login</code>),{' '}
                      <strong>Definir / Restablecer Contraseña</strong> (<code>/setup-password</code>) y
                      el acceso administrativo del subdominio. Se recomienda una foto horizontal de alta
                      resolución (ej. <code>1920×1080</code> en PNG, JPEG o WEBP).
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-sm ring-1 ring-slate-200 transition hover:bg-slate-100">
                      <Upload className="h-4 w-4 text-blue-600" />
                      {uploadingLoginBg
                        ? 'Subiendo imagen...'
                        : schoolConfig.loginBackgroundUrl
                          ? 'Cambiar imagen de fondo'
                          : 'Subir imagen de fondo'}
                      <input
                        type="file"
                        disabled={uploadingLoginBg}
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) =>
                          handleBrandAssetUpload(
                            e,
                            'loginBackgroundFileId',
                            'Imagen de fondo de login',
                          )
                        }
                        className="hidden"
                      />
                    </label>

                    {schoolConfig.loginBackgroundUrl && (
                      <button
                        type="button"
                        disabled={uploadingLoginBg}
                        onClick={() => void handleRemoveLoginBackground()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Quitar fondo
                      </button>
                    )}

                    <a
                      href="/login"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Ver /login
                    </a>
                  </div>
                </div>

                {/* Posición del login + texto sobre la imagen + control de contraste */}
                <div className="mt-5 grid gap-4 lg:grid-cols-2">
                  {/* Posición del formulario de login */}
                  <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Posición del formulario de login (escritorio)
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Ubica la tarjeta de acceso para dar mayor protagonismo a la fotografía de fondo.
                        En móvil siempre se centra automáticamente.
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      {(
                        [
                          {
                            id: 'LEFT',
                            label: 'Izquierda',
                            hint: 'Texto al centro-derecha',
                          },
                          {
                            id: 'CENTER',
                            label: 'Centro',
                            hint: 'Texto abajo a la derecha',
                          },
                          {
                            id: 'RIGHT',
                            label: 'Derecha',
                            hint: 'Texto al centro-izquierda',
                          },
                        ] as const
                      ).map((opt) => {
                        const selected = loginCardPosition === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setLoginCardPosition(opt.id)}
                            className={`flex flex-col items-center gap-2 rounded-xl border p-3 text-center transition ${
                              selected
                                ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                                : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-100/70'
                            }`}
                          >
                            {/* Mini diagrama visual de distribución */}
                            <div
                              className={`relative flex h-11 w-full items-center rounded-md border p-1.5 ${
                                selected
                                  ? 'border-blue-300 bg-slate-800'
                                  : 'border-slate-300 bg-slate-700/80'
                              } ${
                                opt.id === 'LEFT'
                                  ? 'justify-start'
                                  : opt.id === 'RIGHT'
                                    ? 'justify-end'
                                    : 'justify-center'
                              }`}
                            >
                              <div className="h-7 w-7 rounded-sm bg-white shadow-sm" />
                              {opt.id === 'LEFT' && (
                                <div className="ml-2 flex flex-1 flex-col items-center gap-0.5">
                                  <span className="h-1 w-8 rounded bg-white/80" />
                                  <span className="h-0.5 w-6 rounded bg-white/50" />
                                </div>
                              )}
                              {opt.id === 'RIGHT' && (
                                <div className="order-first mr-2 flex flex-1 flex-col items-center gap-0.5">
                                  <span className="h-1 w-8 rounded bg-white/80" />
                                  <span className="h-0.5 w-6 rounded bg-white/50" />
                                </div>
                              )}
                              {opt.id === 'CENTER' && (
                                <div className="absolute bottom-1 right-1 flex flex-col items-end gap-0.5">
                                  <span className="h-0.5 w-5 rounded bg-white/85" />
                                  <span className="h-0.5 w-3.5 rounded bg-white/55" />
                                </div>
                              )}
                            </div>
                            <div>
                              <p
                                className={`text-xs font-bold ${
                                  selected ? 'text-blue-900' : 'text-slate-800'
                                }`}
                              >
                                {opt.label}
                              </p>
                              <p className="text-[10px] leading-tight text-slate-500">{opt.hint}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Control de contraste / oscurecimiento */}
                    <div className="border-t border-slate-100 pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="login-bg-overlay-range"
                          className="text-xs font-semibold text-slate-800"
                        >
                          Oscurecimiento del fondo: <strong>{loginBgOverlay}%</strong>
                        </label>
                      </div>
                      <input
                        id="login-bg-overlay-range"
                        type="range"
                        min={0}
                        max={80}
                        step={5}
                        value={loginBgOverlay}
                        onChange={(e) => setLoginBgOverlay(Number(e.target.value))}
                        className="mt-2 w-full accent-blue-700"
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                        <span>0% (original)</span>
                        <span>45% (recomendado)</span>
                        <span>80% (alto contraste)</span>
                      </div>
                    </div>
                  </div>

                  {/* Texto sobre la imagen de fondo */}
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Texto sobre la imagen de fondo (opcional)
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Si el login está a la izquierda o derecha, el texto se centra en el espacio
                        libre. Si está en el centro, aparece en la esquina inferior derecha.
                      </p>
                    </div>

                    <FormField
                      label="Título principal (opcional)"
                      hint="Máximo 140 caracteres. Déjalo vacío si no deseas texto sobre el fondo."
                    >
                      <input
                        type="text"
                        maxLength={140}
                        value={loginBgTitle}
                        onChange={(e) => setLoginBgTitle(e.target.value)}
                        placeholder="Ej. Bienvenidos a nuestra comunidad educativa"
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField
                      label="Subtítulo o lema institucional (opcional)"
                      hint="Máximo 280 caracteres. Recuerda hacer clic en Guardar Diseño Web para aplicar."
                    >
                      <textarea
                        rows={2}
                        maxLength={280}
                        value={loginBgSubtitle}
                        onChange={(e) => setLoginBgSubtitle(e.target.value)}
                        placeholder="Ej. Formando ciudadanos íntegros con excelencia académica · Plataforma 5D"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                </div>

                {/* Vista previa en vivo del login sobre pantalla completa */}
                <div className="mt-5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-700">
                      Vista previa en vivo de la ventana de login
                    </p>
                    <span className="text-[11px] text-slate-500">
                      Guarda con <strong>Guardar Diseño Web</strong> para aplicar posición, texto y contraste.
                    </span>
                  </div>
                  <div
                    className={`relative flex min-h-[300px] w-full items-center overflow-hidden rounded-2xl border border-slate-300 bg-slate-200 p-6 shadow-inner ${
                      loginCardPosition === 'LEFT'
                        ? 'justify-start'
                        : loginCardPosition === 'RIGHT'
                          ? 'justify-end'
                          : 'justify-center'
                    }`}
                    style={
                      schoolConfig.loginBackgroundUrl
                        ? {
                            backgroundImage: `url("${schoolConfig.loginBackgroundUrl}")`,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center',
                          }
                        : undefined
                    }
                  >
                    {schoolConfig.loginBackgroundUrl && (
                      <div
                        className="absolute inset-0"
                        style={{ backgroundColor: `rgba(15, 23, 42, ${loginBgOverlay / 100})` }}
                      />
                    )}

                    {/* Texto en vista previa cuando login está a la DERECHA */}
                    {loginCardPosition === 'RIGHT' &&
                      (loginBgTitle.trim() || loginBgSubtitle.trim()) && (
                        <div
                          className={`relative z-10 mr-6 flex flex-1 flex-col items-center justify-center px-4 text-center ${
                            schoolConfig.loginBackgroundUrl ? 'text-white' : 'text-slate-800'
                          }`}
                        >
                          <div
                            className="mb-2 h-1 w-10 rounded-full"
                            style={{ backgroundColor: schoolConfig.brandAccentHex }}
                          />
                          {loginBgTitle.trim() && (
                            <p
                              className={`max-w-sm text-base font-extrabold leading-tight ${
                                schoolConfig.loginBackgroundUrl
                                  ? 'drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]'
                                  : ''
                              }`}
                            >
                              {loginBgTitle.trim()}
                            </p>
                          )}
                          {loginBgSubtitle.trim() && (
                            <p
                              className={`mt-1.5 max-w-sm text-[11px] leading-relaxed ${
                                schoolConfig.loginBackgroundUrl
                                  ? 'text-white/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]'
                                  : 'text-slate-600'
                              }`}
                            >
                              {loginBgSubtitle.trim()}
                            </p>
                          )}
                        </div>
                      )}

                    {/* Mini tarjeta de login */}
                    <div className="relative z-10 w-full max-w-[230px] shrink-0 rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-2xl backdrop-blur-md">
                      <div className="flex items-center gap-2">
                        {schoolConfig.logoUrl && (
                          <img
                            src={schoolConfig.logoUrl}
                            alt={schoolConfig.officialName}
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white object-contain p-1"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                            {schoolConfig.officialName}
                          </p>
                          <p className="text-xs font-bold text-slate-900">Iniciar Sesión</p>
                        </div>
                      </div>
                      <div className="mt-3 space-y-1.5">
                        <div className="h-6 rounded-md border border-slate-200 bg-slate-50" />
                        <div className="h-6 rounded-md border border-slate-200 bg-slate-50" />
                        <div
                          className="flex h-7 items-center justify-center rounded-md text-[11px] font-semibold text-white"
                          style={{ backgroundColor: schoolConfig.brandPrimaryHex }}
                        >
                          Ingresar
                        </div>
                      </div>
                    </div>

                    {/* Texto en vista previa cuando login está a la IZQUIERDA */}
                    {loginCardPosition === 'LEFT' &&
                      (loginBgTitle.trim() || loginBgSubtitle.trim()) && (
                        <div
                          className={`relative z-10 ml-6 flex flex-1 flex-col items-center justify-center px-4 text-center ${
                            schoolConfig.loginBackgroundUrl ? 'text-white' : 'text-slate-800'
                          }`}
                        >
                          <div
                            className="mb-2 h-1 w-10 rounded-full"
                            style={{ backgroundColor: schoolConfig.brandAccentHex }}
                          />
                          {loginBgTitle.trim() && (
                            <p
                              className={`max-w-sm text-base font-extrabold leading-tight ${
                                schoolConfig.loginBackgroundUrl
                                  ? 'drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]'
                                  : ''
                              }`}
                            >
                              {loginBgTitle.trim()}
                            </p>
                          )}
                          {loginBgSubtitle.trim() && (
                            <p
                              className={`mt-1.5 max-w-sm text-[11px] leading-relaxed ${
                                schoolConfig.loginBackgroundUrl
                                  ? 'text-white/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]'
                                  : 'text-slate-600'
                              }`}
                            >
                              {loginBgSubtitle.trim()}
                            </p>
                          )}
                        </div>
                      )}

                    {/* Texto en vista previa cuando login está en el CENTRO → esquina inferior derecha */}
                    {loginCardPosition === 'CENTER' &&
                      (loginBgTitle.trim() || loginBgSubtitle.trim()) && (
                        <div
                          className={`absolute bottom-4 right-5 z-10 max-w-[230px] text-right ${
                            schoolConfig.loginBackgroundUrl ? 'text-white' : 'text-slate-800'
                          }`}
                        >
                          <div
                            className="mb-1.5 ml-auto h-0.5 w-8 rounded-full"
                            style={{ backgroundColor: schoolConfig.brandAccentHex }}
                          />
                          {loginBgTitle.trim() && (
                            <p
                              className={`text-xs font-extrabold leading-snug ${
                                schoolConfig.loginBackgroundUrl
                                  ? 'drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)]'
                                  : ''
                              }`}
                            >
                              {loginBgTitle.trim()}
                            </p>
                          )}
                          {loginBgSubtitle.trim() && (
                            <p
                              className={`mt-0.5 text-[10px] leading-snug ${
                                schoolConfig.loginBackgroundUrl
                                  ? 'text-white/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.7)]'
                                  : 'text-slate-600'
                              }`}
                            >
                              {loginBgSubtitle.trim()}
                            </p>
                          )}
                        </div>
                      )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </form>
      )}

      {/* SECCIÓN 2: FEATURE FLAGS */}
      {section === 'MODULES' && (
        <div data-tour-active-panel="true" className="space-y-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Módulos Habilitados (Feature Flags)</h1>
            <p className="text-xs text-slate-500">
              Activa o desactiva módulos en <code>cfg_modulos</code> según el plan contratado.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map((mod) => (
              <div
                key={mod.id}
                className={`flex items-center justify-between gap-3 rounded-xl border p-4 shadow-sm ${
                  mod.allowedByPlan
                    ? 'border-slate-200 bg-white'
                    : 'border-amber-200 bg-amber-50/40'
                }`}
              >
                <div>
                  <p className="font-mono text-[11px] text-slate-400">{mod.moduleCode}</p>
                  <p className="text-sm font-semibold text-slate-900">{mod.name}</p>
                  {!mod.allowedByPlan && (
                    <p className="mt-0.5 text-[11px] font-medium text-amber-700">
                      {mod.planReason ||
                        `Bloqueado por plataforma (Plan mín: ${mod.minPlan ?? 'Superior'})`}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!mod.allowedByPlan}
                  onClick={() => toggleModuleFlag(mod)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    mod.isEnabled
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                  {!mod.allowedByPlan ? 'BLOQUEADO' : mod.isEnabled ? 'ACTIVO' : 'INACTIVO'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECCIÓN 3: BANNER Y SECCIONES LANDING (POR PESTAÑAS) */}
      {section === 'LANDING_HERO' && (
        <div data-tour-active-panel="true" className="space-y-5">
          <FormTabs
            activeTab={heroTab}
            onChange={(id) => setHeroTab(id as typeof heroTab)}
            tabs={[
              { id: 'CAROUSEL', label: 'Banner y Carrusel Multi-Imagen', icon: LayoutTemplate },
              { id: 'SECTIONS', label: 'Secciones Visibles y Orden', icon: LayoutList, badgeCount: landingModules.filter((s) => s.isEnabled).length },
            ]}
          />

          {heroTab === 'CAROUSEL' && tenantToken && (
            <HeroBannerAdminEditor
              token={tenantToken}
              initialConfig={
                (landingModules.find((m) => m.moduleKey === 'HERO')?.configJson ??
                  {}) as HeroCarouselConfig
              }
              onSaved={async () => {
                await loadAll(tenantToken);
                await refreshBootstrap();
              }}
            />
          )}

          {heroTab === 'SECTIONS' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-bold">Secciones del Portal Público (web_landing_modulos)</h2>
              <p className="mt-1 text-xs text-slate-500">
                El menú superior y las secciones del portal se actualizan automáticamente según este orden.
              </p>
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4">
                  <div>
                    <p className="font-mono text-xs text-blue-700">
                      CONSULTA PÚBLICA · /#consulta-matricula
                    </p>
                    <p className="font-semibold text-slate-900">
                      Consulta Rápida de Matrícula (Documento + Fecha de Nacimiento)
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Muestra sede, jornada, grado, grupo y estado de matrícula solo para años
                      vigentes o en inscripción. Sincronizado con{' '}
                      <strong>Configuración Global</strong>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void togglePublicEnrollmentLookup()}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${
                      (schoolConfig?.institutionalSettings?.showPublicEnrollmentLookup ?? true)
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" />
                    {(schoolConfig?.institutionalSettings?.showPublicEnrollmentLookup ?? true)
                      ? 'VISIBLE'
                      : 'OCULTA'}
                  </button>
                </div>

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
                    <div className="flex flex-wrap items-center gap-3">
                      {['NEWS_EVENTS', 'MEMORIES', 'INSTITUTIONAL_DOCS'].includes(sec.moduleKey) && (
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                          <span className="font-medium">Elementos/pág:</span>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            defaultValue={
                              Number((sec.configJson as { pageSize?: number } | undefined)?.pageSize) || 6
                            }
                            onBlur={(e) => {
                              const parsed = Math.max(1, Math.min(50, Number(e.target.value) || 6));
                              void updateLandingSection(sec, {
                                configJson: { ...(sec.configJson ?? {}), pageSize: parsed },
                              });
                            }}
                            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            title="Cantidad de elementos a mostrar por página en el portal público"
                          />
                        </label>
                      )}
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                        <span className="font-medium">Orden:</span>
                        <input
                          type="number"
                          defaultValue={sec.sortOrder}
                          onBlur={(e) =>
                            updateLandingSection(sec, { sortOrder: Number(e.target.value) })
                          }
                          className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                          title="Orden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => updateLandingSection(sec, { isEnabled: !sec.isEnabled })}
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${
                          sec.isEnabled
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        {sec.isEnabled ? 'VISIBLE' : 'OCULTA'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 4: CONTENIDOS DEL PORTAL PÚBLICO Y PQRS (ENTRADAS INDEPENDIENTES) */}
      {(section === 'LANDING_POSTS' ||
        section === 'LANDING_MEMORIES' ||
        section === 'LANDING_DOCS' ||
        section === 'LANDING_PQRS') && (
        <div
          data-tour-active-panel="true"
          className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              {landingContentMeta[section].title}
            </h1>
            <p className="text-xs text-slate-500">{landingContentMeta[section].subtitle}</p>
          </div>

          {section === 'LANDING_POSTS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={postsView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingPostId) {
                      setNewPost({ postType: 'NEWS', title: '', summary: '', bodyHtml: '' });
                      setPostErrors({});
                    }
                    setPostsView('FORM');
                  } else {
                    setEditingPostId(null);
                    setPostsView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Publicaciones', icon: Newspaper, badgeCount: posts.length },
                  {
                    id: 'FORM',
                    label: editingPostId ? `Editando: ${newPost.title || 'Publicación'}` : 'Nueva Publicación',
                    icon: editingPostId ? Pencil : Plus,
                    hasError: Object.values(postErrors).some(Boolean),
                  },
                ]}
              />

              {postsView === 'LIST' && (
                <DataTable
                  title="Noticias y Eventos Publicados"
                  exportFilename="noticias_eventos"
                  schoolName={schoolConfig?.officialName}
                  data={posts}
                  getRowKey={(p) => p.id}
                  defaultPageSize={10}
                  searchPlaceholder="Buscar noticia, tipo o título..."
                  emptyMessage="No hay publicaciones registradas."
                  columns={[
                    {
                      key: 'type',
                      header: 'Tipo',
                      render: (p) => <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold">{p.postType}</span>,
                      exportValue: (p) => p.postType,
                    },
                    {
                      key: 'title',
                      header: 'Título',
                      render: (p) => (
                        <div>
                          <p className="font-semibold text-slate-900">{p.title}</p>
                          {p.summary && <p className="text-slate-500">{p.summary}</p>}
                        </div>
                      ),
                      exportValue: (p) => p.title,
                      searchValue: (p) => `${p.title} ${p.summary ?? ''}`,
                    },
                    {
                      key: 'published',
                      header: 'Estado',
                      render: (p) => (p.isPublished ? 'Publicada' : 'Borrador'),
                      exportValue: (p) => (p.isPublished ? 'Publicada' : 'Borrador'),
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (p) => (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPostId(p.id);
                              setNewPost({
                                postType: p.postType,
                                title: p.title,
                                summary: p.summary ?? '',
                                bodyHtml: p.bodyHtml ?? '',
                              });
                              setPostErrors({});
                              setPostsView('FORM');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteLandingPost(p.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ),
                    },
                  ]}
                />
              )}

              {postsView === 'FORM' && (
                <form noValidate onSubmit={createLandingPost} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Tipo de publicación">
                      <SearchableSelect
                        value={newPost.postType}
                        onChange={(e) => setNewPost({ ...newPost, postType: e.target.value })}
                        className={fieldInputClass(false)}
                      >
                        <option value="NEWS">Noticia</option>
                        <option value="EVENT">Evento</option>
                        <option value="ANNOUNCEMENT">Comunicado</option>
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Título" required error={postErrors.title}>
                      <input
                        placeholder="Ej. Inicio de clases Calendario A"
                        value={newPost.title}
                        onChange={(e) => {
                          setNewPost({ ...newPost, title: e.target.value });
                          setPostErrors((p) => ({ ...p, title: '' }));
                        }}
                        className={fieldInputClass(Boolean(postErrors.title))}
                      />
                    </FormField>
                  </div>

                  <FormField label="Resumen corto (opcional)">
                    <input
                      value={newPost.summary}
                      onChange={(e) => setNewPost({ ...newPost, summary: e.target.value })}
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <FormField label="Contenido" required error={postErrors.bodyHtml}>
                    <textarea
                      rows={5}
                      value={newPost.bodyHtml}
                      onChange={(e) => {
                        setNewPost({ ...newPost, bodyHtml: e.target.value });
                        setPostErrors((p) => ({ ...p, bodyHtml: '' }));
                      }}
                      className={fieldInputClass(Boolean(postErrors.bodyHtml))}
                    />
                  </FormField>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPostId(null);
                        setPostsView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Send className="h-4 w-4" />
                      {editingPostId ? 'Actualizar Publicación' : 'Publicar en Portal'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {section === 'LANDING_MEMORIES' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={memoriesView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingMemoryId) {
                      setNewMemory({
                        year: new Date().getFullYear(),
                        category: 'CULTURAL',
                        title: '',
                        promotionLabel: '',
                        description: '',
                      });
                      setMemoryErrors({});
                    }
                    setMemoriesView('FORM');
                  } else {
                    setEditingMemoryId(null);
                    setMemoriesView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Archivo de Memorias', icon: History, badgeCount: memories.length },
                  {
                    id: 'FORM',
                    label: editingMemoryId ? `Editando: ${newMemory.title || 'Memoria'}` : 'Registrar Memoria',
                    icon: editingMemoryId ? Pencil : Plus,
                    hasError: Object.values(memoryErrors).some(Boolean),
                  },
                ]}
              />

              {memoriesView === 'LIST' && (
                <DataTable
                  title="Memorias Institucionales"
                  exportFilename="memorias_institucionales"
                  schoolName={schoolConfig?.officialName}
                  data={memories}
                  getRowKey={(m) => m.id}
                  defaultPageSize={10}
                  searchPlaceholder="Buscar por año, categoría, promoción o título..."
                  emptyMessage="No hay memorias históricas registradas."
                  columns={[
                    {
                      key: 'year',
                      header: 'Año',
                      render: (m) => <span className="font-mono font-semibold">{m.year}</span>,
                      exportValue: (m) => m.year,
                    },
                    {
                      key: 'category',
                      header: 'Categoría',
                      render: (m) => <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold">{m.category}</span>,
                      exportValue: (m) => m.category,
                    },
                    {
                      key: 'title',
                      header: 'Título y Promoción',
                      render: (m) => (
                        <div>
                          <p className="font-semibold text-slate-900">{m.title}</p>
                          {m.promotionLabel && <p className="text-slate-500">{m.promotionLabel}</p>}
                        </div>
                      ),
                      exportValue: (m) => `${m.title}${m.promotionLabel ? ` (${m.promotionLabel})` : ''}`,
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (m) => (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemoryId(m.id);
                              setNewMemory({
                                year: m.year,
                                category: m.category,
                                title: m.title,
                                promotionLabel: m.promotionLabel ?? '',
                                description: m.description ?? '',
                              });
                              setMemoryErrors({});
                              setMemoriesView('FORM');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteLandingMemory(m.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ),
                    },
                  ]}
                />
              )}

              {memoriesView === 'FORM' && (
                <form noValidate onSubmit={createLandingMemory} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <FormField label="Año" required error={memoryErrors.year}>
                      <input
                        type="number"
                        value={newMemory.year}
                        onChange={(e) => {
                          setNewMemory({ ...newMemory, year: Number(e.target.value) });
                          setMemoryErrors((p) => ({ ...p, year: '' }));
                        }}
                        className={fieldInputClass(Boolean(memoryErrors.year))}
                      />
                    </FormField>

                    <FormField label="Categoría" required error={memoryErrors.category}>
                      <input
                        placeholder="CULTURAL, EGRESADOS, DEPORTES..."
                        value={newMemory.category}
                        onChange={(e) => {
                          setNewMemory({ ...newMemory, category: e.target.value });
                          setMemoryErrors((p) => ({ ...p, category: '' }));
                        }}
                        className={fieldInputClass(Boolean(memoryErrors.category))}
                      />
                    </FormField>

                    <FormField label="Promoción (opcional)">
                      <input
                        placeholder="Promoción 2025"
                        value={newMemory.promotionLabel}
                        onChange={(e) => setNewMemory({ ...newMemory, promotionLabel: e.target.value })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>

                  <FormField label="Título de la memoria" required error={memoryErrors.title}>
                    <input
                      value={newMemory.title}
                      onChange={(e) => {
                        setNewMemory({ ...newMemory, title: e.target.value });
                        setMemoryErrors((p) => ({ ...p, title: '' }));
                      }}
                      className={fieldInputClass(Boolean(memoryErrors.title))}
                    />
                  </FormField>

                  <FormField label="Descripción histórica">
                    <textarea
                      rows={4}
                      value={newMemory.description}
                      onChange={(e) => setNewMemory({ ...newMemory, description: e.target.value })}
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMemoryId(null);
                        setMemoriesView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-4 w-4" />
                      {editingMemoryId ? 'Actualizar Memoria' : 'Guardar Memoria'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {section === 'LANDING_DOCS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={docsView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingDocId) {
                      setNewDoc({
                        category: 'PEI',
                        title: '',
                        description: '',
                        versionCode: '1.0',
                        validYear: new Date().getFullYear(),
                        fileId: '',
                        fileName: '',
                      });
                      setDocErrors({});
                    }
                    setDocsView('FORM');
                  } else {
                    setEditingDocId(null);
                    setDocsView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Documentos Publicados', icon: FileText, badgeCount: docs.length },
                  {
                    id: 'FORM',
                    label: editingDocId ? `Editando: ${newDoc.title || 'Documento'}` : 'Publicar Documento PDF',
                    icon: editingDocId ? Pencil : Plus,
                    hasError: Object.values(docErrors).some(Boolean),
                  },
                ]}
              />

              {docsView === 'LIST' && (
                <DataTable
                  title="Documentos y Transparencia"
                  exportFilename="documentos_institucionales"
                  schoolName={schoolConfig?.officialName}
                  data={docs}
                  getRowKey={(d) => d.id}
                  defaultPageSize={10}
                  searchPlaceholder="Buscar documento por categoría, título o año..."
                  emptyMessage="No hay documentos institucionales publicados."
                  columns={[
                    {
                      key: 'category',
                      header: 'Categoría',
                      render: (d) => <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold">{d.category}</span>,
                      exportValue: (d) => d.category,
                    },
                    {
                      key: 'title',
                      header: 'Título',
                      render: (d) => <span className="font-semibold text-slate-900">{d.title}</span>,
                      exportValue: (d) => d.title,
                    },
                    {
                      key: 'year',
                      header: 'Vigencia / Versión',
                      render: (d) => `${d.validYear ?? '—'} ${d.versionCode ? `· v${d.versionCode}` : ''}`,
                      exportValue: (d) => `${d.validYear ?? ''} ${d.versionCode ?? ''}`.trim(),
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (d) => (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDocId(d.id);
                              setNewDoc({
                                category: d.category,
                                title: d.title,
                                description: d.description ?? '',
                                versionCode: d.versionCode ?? '1.0',
                                validYear: d.validYear ?? new Date().getFullYear(),
                                fileId: d.fileId,
                                fileName: 'Archivo actual conservado (opcional reemplazar)',
                              });
                              setDocErrors({});
                              setDocsView('FORM');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteInstitutionalDoc(d.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ),
                    },
                  ]}
                />
              )}

              {docsView === 'FORM' && (
                <form noValidate onSubmit={createInstitutionalDoc} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <FormField label="Categoría">
                      <SearchableSelect
                        value={newDoc.category}
                        onChange={(e) => setNewDoc({ ...newDoc, category: e.target.value })}
                        className={fieldInputClass(false)}
                      >
                        <option value="PEI">PEI</option>
                        <option value="MANUAL_CONVIVENCIA">Manual de Convivencia</option>
                        <option value="SIEE">SIEE (Decreto 1290)</option>
                        <option value="RESOLUCION">Resolución</option>
                        <option value="OTRO">Otro Documento</option>
                      </SearchableSelect>
                    </FormField>
                    <FormField label="Año de vigencia">
                      <input
                        type="number"
                        value={newDoc.validYear}
                        onChange={(e) => setNewDoc({ ...newDoc, validYear: Number(e.target.value) })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <FormField label="Versión (opcional)">
                      <input
                        value={newDoc.versionCode}
                        onChange={(e) => setNewDoc({ ...newDoc, versionCode: e.target.value })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>

                  <FormField label="Título del documento" required error={docErrors.title}>
                    <input
                      placeholder="Ej. Sistema Institucional de Evaluación SIEE 2026"
                      value={newDoc.title}
                      onChange={(e) => {
                        setNewDoc({ ...newDoc, title: e.target.value });
                        setDocErrors((p) => ({ ...p, title: '' }));
                      }}
                      className={fieldInputClass(Boolean(docErrors.title))}
                    />
                  </FormField>

                  <FormField label="Descripción breve (opcional)">
                    <input
                      value={newDoc.description}
                      onChange={(e) => setNewDoc({ ...newDoc, description: e.target.value })}
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <FormField label="Archivo PDF" required error={docErrors.fileId}>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-400 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                        <Upload className="h-4 w-4 text-blue-600" />
                        {uploadingDoc ? 'Subiendo archivo...' : 'Seleccionar PDF'}
                        <input
                          type="file"
                          accept="application/pdf"
                          disabled={uploadingDoc}
                          onChange={handleDocFileUpload}
                          className="hidden"
                        />
                      </label>
                      {newDoc.fileName && (
                        <span className="text-xs font-medium text-emerald-700">
                          {newDoc.fileName}
                        </span>
                      )}
                    </div>
                  </FormField>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDocId(null);
                        setDocsView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-4 w-4" />
                      {editingDocId ? 'Actualizar Documento' : 'Publicar Documento'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {section === 'LANDING_PQRS' && (
            <DataTable
              title="Bandeja de Solicitudes PQRS"
              exportFilename="bandeja_pqrs"
              schoolName={schoolConfig?.officialName}
              data={pqrsList}
              getRowKey={(p) => p.id}
              defaultPageSize={10}
              searchPlaceholder="Buscar por radicado, remitente, correo o asunto..."
              emptyMessage="No hay solicitudes PQRS radicadas todavía."
              columns={[
                {
                  key: 'radicado',
                  header: 'Radicado',
                  render: (p) => <span className="font-mono font-bold text-slate-900">{p.radicado}</span>,
                  exportValue: (p) => p.radicado,
                },
                {
                  key: 'type',
                  header: 'Tipo',
                  render: (p) => p.pqrsType,
                  exportValue: (p) => p.pqrsType,
                },
                {
                  key: 'sender',
                  header: 'Remitente',
                  render: (p) => (
                    <div>
                      <p className="font-semibold text-slate-900">{p.senderName}</p>
                      <p className="font-mono text-slate-500">{p.senderEmail}</p>
                    </div>
                  ),
                  exportValue: (p) => `${p.senderName} <${p.senderEmail}>`,
                },
                {
                  key: 'subject',
                  header: 'Asunto y Mensaje',
                  render: (p) => (
                    <div>
                      <p className="font-semibold text-slate-900">{p.subject}</p>
                      <p className="line-clamp-2 text-slate-600">{p.message}</p>
                    </div>
                  ),
                  exportValue: (p) => `${p.subject}: ${p.message}`,
                },
                {
                  key: 'status',
                  header: 'Estado',
                  render: (p) => (
                    <span className="rounded-full bg-blue-100 px-2.5 py-0.5 font-semibold text-blue-800">
                      {p.status}
                    </span>
                  ),
                  exportValue: (p) => p.status,
                },
              ]}
            />
          )}
        </div>
      )}

      {/* SECCIÓN 5: POLÍTICA DE ACCESO (POR PESTAÑAS) */}
      {section === 'ACCESS' && accessConfig && (
        <form
          noValidate
          data-tour-active-panel="true"
          onSubmit={saveAccessConfig}
          className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-bold text-slate-900">Política de Acceso y Registro Público</h1>
              <p className="text-xs text-slate-500">Configuración de <code>cfg_acceso</code> por institución.</p>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Save className="h-4 w-4" />
              Guardar Política
            </button>
          </div>

          <FormTabs
            activeTab={accessTab}
            onChange={(id) => setAccessTab(id as typeof accessTab)}
            tabs={[
              { id: 'REGISTRATION', label: 'Registro Público', icon: UserPlus },
              {
                id: 'AUTH_METHODS',
                label: 'Métodos de Login y OTP',
                icon: KeyRound,
                hasError: Object.keys(accessErrors).length > 0,
              },
            ]}
          />

          {accessTab === 'REGISTRATION' && (
            <div className="space-y-5">
              <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={accessConfig.allowPublicRegistration}
                  onChange={(e) =>
                    setAccessConfig({ ...accessConfig, allowPublicRegistration: e.target.checked })
                  }
                />
                Habilitar formulario de registro público (requiere también el módulo <code>public_registration</code> activo)
              </label>

              <div>
                <p className="text-xs font-bold text-slate-700">
                  Roles permitidos para auto-registro (nunca roles administrativos ni docentes)
                </p>
                <div className="mt-2 flex flex-wrap gap-4 text-xs">
                  {(['ASPIRANT', 'STUDENT', 'GUARDIAN'] as const).map((role) => {
                    const checked = accessConfig.allowedSelfRegisterRoles.includes(role);
                    return (
                      <label key={role} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2">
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

              <FormField label="Modo de aprobación">
                <SearchableSelect
                  value={accessConfig.approvalMode}
                  onChange={(e) =>
                    setAccessConfig({
                      ...accessConfig,
                      approvalMode: e.target.value as 'MANUAL_REVIEW' | 'EMAIL_OTP_AUTO',
                    })
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="MANUAL_REVIEW">Revisión Manual Administrativa (PENDING_APPROVAL)</option>
                  <option value="EMAIL_OTP_AUTO">Activación Automática por Código OTP al Correo</option>
                </SearchableSelect>
              </FormField>
            </div>
          )}

          {accessTab === 'AUTH_METHODS' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={accessConfig.allowPasswordLogin}
                  onChange={(e) =>
                    setAccessConfig({ ...accessConfig, allowPasswordLogin: e.target.checked })
                  }
                />
                Permitir inicio de sesión con Correo + Contraseña (Argon2id)
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={accessConfig.allowEmailOtpLogin}
                  onChange={(e) =>
                    setAccessConfig({ ...accessConfig, allowEmailOtpLogin: e.target.checked })
                  }
                />
                Permitir inicio de sesión con Correo + Código OTP
              </label>
              <FormField
                label="Vigencia del código OTP (minutos)"
                error={accessErrors.otpExpiryMinutes}
              >
                <input
                  type="number"
                  value={accessConfig.otpExpiryMinutes}
                  onChange={(e) => {
                    setAccessConfig({ ...accessConfig, otpExpiryMinutes: Number(e.target.value) });
                    setAccessErrors((p) => ({ ...p, otpExpiryMinutes: '' }));
                  }}
                  className={fieldInputClass(Boolean(accessErrors.otpExpiryMinutes))}
                />
              </FormField>
              <FormField
                label="Máximo de intentos por OTP"
                error={accessErrors.otpMaxAttempts}
              >
                <input
                  type="number"
                  value={accessConfig.otpMaxAttempts}
                  onChange={(e) => {
                    setAccessConfig({ ...accessConfig, otpMaxAttempts: Number(e.target.value) });
                    setAccessErrors((p) => ({ ...p, otpMaxAttempts: '' }));
                  }}
                  className={fieldInputClass(Boolean(accessErrors.otpMaxAttempts))}
                />
              </FormField>
            </div>
          )}
        </form>
      )}

      {/* SECCIÓN 6: USUARIOS Y SOLICITUDES (POR PESTAÑAS ESTILO SEDES) */}
      {section === 'USERS' && (
        <div
          data-tour-active-panel="true"
          className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div>
            <h1 className="text-lg font-bold text-slate-900">Usuarios y Solicitudes de Registro</h1>
            <p className="text-xs text-slate-500">
              Administra cuentas institucionales por correo electrónico, roles RBAC y bandeja de aprobación.
            </p>
          </div>

          <FormTabs
            activeTab={usersTab}
            onChange={(id) => {
              const next = id as typeof usersTab;
              if (next === 'CREATE') {
                if (!editingUserId) {
                  setNewUser({
                    email: '',
                    firstName: '',
                    lastName: '',
                    phone: '',
                    status: 'ACTIVE',
                    roleCodes: ['TEACHER'],
                    password: '',
                  });
                  setUserErrors({});
                }
                setUsersTab('CREATE');
              } else {
                setEditingUserId(null);
                setUsersTab(next);
              }
            }}
            tabs={[
              { id: 'DIRECTORY', label: 'Directorio de Usuarios', icon: Users, badgeCount: users.length },
              {
                id: 'CREATE',
                label: editingUserId ? `Editando: ${newUser.email}` : 'Crear Usuario Interno',
                icon: editingUserId ? Pencil : UserPlus,
                hasError: Object.values(userErrors).some(Boolean),
              },
              {
                id: 'REQUESTS',
                label: 'Solicitudes Pendientes',
                icon: ClipboardCheck,
                badgeCount: pendingRegistrationsCount,
              },
            ]}
          />

          {usersTab === 'DIRECTORY' && (
            <DataTable
              title="Directorio de Usuarios del Colegio"
              exportFilename="usuarios_colegio"
              schoolName={schoolConfig?.officialName}
              data={users}
              getRowKey={(u) => u.id}
              defaultPageSize={10}
              searchPlaceholder="Buscar por nombre, correo, rol o estado..."
              emptyMessage="No hay usuarios registrados."
              columns={[
                {
                  key: 'user',
                  header: 'Usuario (Correo)',
                  render: (u) => (
                    <div>
                      <p className="font-semibold text-slate-900">
                        {u.firstName} {u.lastName}
                      </p>
                      <p className="font-mono text-slate-500">{u.email}</p>
                    </div>
                  ),
                  exportValue: (u) => `${u.firstName} ${u.lastName} (${u.email})`,
                },
                {
                  key: 'roles',
                  header: 'Roles',
                  render: (u) => (
                    <div className="flex flex-wrap gap-1">
                      {u.roles.map((r) => (
                        <span
                          key={r.code}
                          title={r.code}
                          className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700"
                        >
                          {r.name || r.code}
                        </span>
                      ))}
                    </div>
                  ),
                  exportValue: (u) => u.roles.map((r) => r.name || r.code).join(', '),
                },
                {
                  key: 'status',
                  header: 'Estado',
                  render: (u) => <span className="font-semibold">{u.status}</span>,
                  exportValue: (u) => u.status,
                },
                {
                  key: 'password',
                  header: 'Contraseña',
                  render: (u) => (u.hasPassword ? 'Definida' : 'Solo OTP'),
                  exportValue: (u) => (u.hasPassword ? 'Definida' : 'Solo OTP'),
                },
                {
                  key: 'actions',
                  header: 'Acciones',
                  excludeFromExport: true,
                  render: (u) => (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUserId(u.id);
                        setNewUser({
                          email: u.email,
                          firstName: u.firstName,
                          lastName: u.lastName,
                          phone: u.phone ?? '',
                          status: u.status as 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'INACTIVE',
                          roleCodes:
                            u.roles.length > 0
                              ? Array.from(new Set(u.roles.map((r) => r.code)))
                              : ['TEACHER'],
                          password: '',
                        });
                        setUserErrors({});
                        setUsersTab('CREATE');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Pencil className="h-3 w-3" />
                      Editar
                    </button>
                  ),
                },
              ]}
            />
          )}

          {usersTab === 'CREATE' && (
            <form noValidate onSubmit={handleCreateUser} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Correo electrónico (usuario único)" required icon={Mail} error={userErrors.email}>
                  <input
                    type="email"
                    disabled={Boolean(editingUserId)}
                    placeholder="docente@colegio.edu.co"
                    value={newUser.email}
                    onChange={(e) => {
                      setNewUser({ ...newUser, email: e.target.value });
                      setUserErrors((p) => ({ ...p, email: '' }));
                    }}
                    className={fieldInputClass(Boolean(userErrors.email))}
                  />
                </FormField>

                <FormField label="Teléfono (opcional)" icon={Phone}>
                  <input
                    value={newUser.phone}
                    onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                    placeholder="3001234567"
                    className={fieldInputClass(false)}
                  />
                </FormField>

                <FormField label="Nombres" required error={userErrors.firstName}>
                  <input
                    value={newUser.firstName}
                    onChange={(e) => {
                      setNewUser({ ...newUser, firstName: e.target.value });
                      setUserErrors((p) => ({ ...p, firstName: '' }));
                    }}
                    className={fieldInputClass(Boolean(userErrors.firstName))}
                  />
                </FormField>

                <FormField label="Apellidos" required error={userErrors.lastName}>
                  <input
                    value={newUser.lastName}
                    onChange={(e) => {
                      setNewUser({ ...newUser, lastName: e.target.value });
                      setUserErrors((p) => ({ ...p, lastName: '' }));
                    }}
                    className={fieldInputClass(Boolean(userErrors.lastName))}
                  />
                </FormField>

                {editingUserId ? (
                  <FormField label="Estado de la Cuenta" className="sm:col-span-2">
                    <SearchableSelect
                      value={newUser.status}
                      onChange={(e) =>
                        setNewUser({
                          ...newUser,
                          status: e.target.value as typeof newUser.status,
                        })
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="ACTIVE">ACTIVO</option>
                      <option value="PENDING_APPROVAL">PENDIENTE APROBACIÓN</option>
                      <option value="SUSPENDED">SUSPENDIDO</option>
                      <option value="INACTIVE">INACTIVO</option>
                    </SearchableSelect>
                  </FormField>
                ) : (
                  <FormField
                    label="Contraseña inicial (opcional)"
                    icon={KeyRound}
                    error={userErrors.password}
                    className="sm:col-span-2"
                    hint="Si la dejas vacía, el usuario podrá ingresar con código OTP al correo o definirla después."
                  >
                    <input
                      type="password"
                      value={newUser.password}
                      onChange={(e) => {
                        setNewUser({ ...newUser, password: e.target.value });
                        setUserErrors((p) => ({ ...p, password: '' }));
                      }}
                      className={fieldInputClass(Boolean(userErrors.password))}
                    />
                  </FormField>
                )}

                <FormField
                  label={`Roles institucionales (${newUser.roleCodes.length} seleccionado${newUser.roleCodes.length === 1 ? '' : 's'})`}
                  required
                  icon={Shield}
                  error={userErrors.roleCodes}
                  className="sm:col-span-2"
                  hint="Puedes marcar uno o varios roles para el mismo usuario (ej. Docente + Coordinador Académico). La Dirección de Grupo y la Coordinación por Grupos se asignan por año lectivo desde Año Lectivo."
                >
                  {(() => {
                    const otherActiveRector = users.find(
                      (u) =>
                        u.id !== editingUserId &&
                        u.status === 'ACTIVE' &&
                        u.roles.some((r) => r.code === 'RECTOR'),
                    );
                    const roleOptions: Array<{
                      code: string;
                      label: string;
                      group: string;
                      note?: string;
                    }> = [
                      { code: 'SCHOOL_ADMIN', label: 'Administrador del Colegio', group: 'Directivo / Admin' },
                      {
                        code: 'RECTOR',
                        label: 'Rector(a)',
                        group: 'Directivo / Admin',
                        note: otherActiveRector
                          ? `Activo: ${otherActiveRector.firstName} ${otherActiveRector.lastName}`
                          : undefined,
                      },
                      { code: 'SECRETARY', label: 'Secretaría Académica', group: 'Directivo / Admin' },
                      { code: 'FINANCE_MANAGER', label: 'Gestión Financiera', group: 'Directivo / Admin' },
                      { code: 'ACADEMIC_COORDINATOR', label: 'Coordinador Académico', group: 'Académico / Bienestar' },
                      { code: 'DISCIPLINE_COORDINATOR', label: 'Coordinador de Convivencia', group: 'Académico / Bienestar' },
                      { code: 'TEACHER', label: 'Docente', group: 'Académico / Bienestar' },
                      { code: 'COUNSELOR', label: 'Orientación / Psicología (PIAR)', group: 'Académico / Bienestar' },
                      { code: 'STUDENT', label: 'Estudiante', group: 'Comunidad' },
                      { code: 'GUARDIAN', label: 'Acudiente / Padre de Familia', group: 'Comunidad' },
                      { code: 'ASPIRANT', label: 'Aspirante', group: 'Comunidad' },
                    ];

                    return (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {roleOptions.map((opt) => {
                          const checked = newUser.roleCodes.includes(opt.code);
                          const rectorLockedByOther =
                            opt.code === 'RECTOR' && Boolean(otherActiveRector) && !checked;
                          return (
                            <label
                              key={opt.code}
                              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition ${
                                checked
                                  ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-200'
                                  : rectorLockedByOther
                                    ? 'border-amber-200 bg-amber-50/40 text-slate-600'
                                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const isOn = e.target.checked;
                                  setNewUser((prev) => ({
                                    ...prev,
                                    roleCodes: isOn
                                      ? Array.from(new Set([...prev.roleCodes, opt.code]))
                                      : prev.roleCodes.filter((c) => c !== opt.code),
                                  }));
                                  setUserErrors((p) => ({ ...p, roleCodes: '' }));
                                }}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                              />
                              <div className="min-w-0 flex-1">
                                <p className={`font-semibold leading-tight ${checked ? 'text-blue-950' : 'text-slate-800'}`}>
                                  {opt.label}
                                </p>
                                <p className="mt-0.5 text-[10px] text-slate-500">
                                  {opt.note ? (
                                    <span className="font-semibold text-amber-800">{opt.note}</span>
                                  ) : (
                                    opt.group
                                  )}
                                </p>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    );
                  })()}
                </FormField>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setEditingUserId(null);
                    setUsersTab('DIRECTORY');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-4 w-4" />
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Save className="h-4 w-4" />
                  {editingUserId ? 'Actualizar Usuario' : 'Crear Usuario'}
                </button>
              </div>
            </form>
          )}

          {usersTab === 'REQUESTS' && (
            <div className="space-y-4">
              <DataTable
                title="Solicitudes de Registro Público (Reconciliación Ley 1581)"
                exportFilename="solicitudes_registro"
                schoolName={schoolConfig?.officialName}
                data={registrations}
                getRowKey={(r) => r.id}
                defaultPageSize={10}
                searchPlaceholder="Buscar por nombre, documento, correo, rol o estado..."
                emptyMessage="No hay solicitudes de registro público."
                columns={[
                  {
                    key: 'applicant',
                    header: 'Solicitante / Documento',
                    render: (r) => (
                      <div>
                        <p className="font-semibold text-slate-900">
                          {r.firstName} {r.lastName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {r.email}
                          {r.documentNumber ? ` · ${r.documentType || 'DOC'} ${r.documentNumber}` : ''}
                        </p>
                      </div>
                    ),
                    exportValue: (r) =>
                      `${r.firstName} ${r.lastName} (${r.documentType || ''} ${r.documentNumber || ''} - ${r.email})`,
                  },
                  {
                    key: 'role',
                    header: 'Perfil / Oferta Solicitada',
                    render: (r) => {
                      const offer = r.reconciliation?.desiredOffer;
                      return (
                        <div>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-800">
                            {r.requestedRoleCode}
                          </span>
                          {offer?.gradeLevelName && (
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {offer.gradeLevelName} · {offer.campusName || 'Sede'} ·{' '}
                              {offer.shiftName || 'Jornada'}
                            </p>
                          )}
                        </div>
                      );
                    },
                    exportValue: (r) => r.requestedRoleCode,
                  },
                  {
                    key: 'reconciliation',
                    header: 'Coincidencias / Reconciliación',
                    render: (r) => {
                      const rec = r.reconciliation;
                      if (!rec) return <span className="text-slate-400">—</span>;
                      return (
                        <div className="flex flex-wrap gap-1">
                          {rec.existingStudent && (
                            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                              Estudiante existente
                            </span>
                          )}
                          {rec.existingGuardian && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                rec.existingGuardian.hasContactChanges
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {rec.existingGuardian.hasContactChanges
                                ? 'Acudiente existente (cambios contacto)'
                                : 'Acudiente existente'}
                            </span>
                          )}
                          {!rec.existingStudent && !rec.existingGuardian && (
                            <span className="text-[11px] text-slate-500">Registro nuevo</span>
                          )}
                        </div>
                      );
                    },
                    exportValue: (r) =>
                      r.reconciliation?.existingGuardian
                        ? 'Acudiente existente'
                        : r.reconciliation?.existingStudent
                          ? 'Estudiante existente'
                          : 'Registro nuevo',
                  },
                  {
                    key: 'status',
                    header: 'Estado',
                    render: (r) => <span className="font-semibold">{r.status}</span>,
                    exportValue: (r) => r.status,
                  },
                  {
                    key: 'actions',
                    header: 'Acciones',
                    excludeFromExport: true,
                    render: (r) =>
                      r.status === 'PENDING' ? (
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => openRegistrationReview(r)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Revisar y Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRegistrationAction(r.id, 'reject')}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Rechazar
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400">Procesada</span>
                      ),
                  },
                ]}
              />

              {/* Modal de revisión y reconciliación previa a aprobación */}
              {reviewingRegistration && (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
                  role="dialog"
                  aria-modal="true"
                >
                  <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
                    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          Revisión y Reconciliación de Solicitud
                        </h3>
                        <p className="text-xs text-slate-500">
                          {reviewingRegistration.firstName} {reviewingRegistration.lastName} ·{' '}
                          {reviewingRegistration.email} ({reviewingRegistration.requestedRoleCode})
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReviewingRegistration(null)}
                        className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-4 space-y-4 text-xs">
                      {/* Datos de Estudiante */}
                      {reviewingRegistration.reconciliation?.studentCandidate && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                          <div className="flex items-center justify-between">
                            <p className="font-bold text-slate-900">Datos del Estudiante</p>
                            {reviewingRegistration.reconciliation.existingStudent ? (
                              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                                Ya existe ({reviewingRegistration.reconciliation.existingStudent.studentCode}) — se reutilizará
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                Se creará ficha básica nueva
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-slate-700">
                            <strong>
                              {reviewingRegistration.reconciliation.studentCandidate.firstName}{' '}
                              {reviewingRegistration.reconciliation.studentCandidate.lastName}
                            </strong>{' '}
                            · {reviewingRegistration.reconciliation.studentCandidate.documentType}{' '}
                            {reviewingRegistration.reconciliation.studentCandidate.documentNumber}
                            {reviewingRegistration.reconciliation.studentCandidate.birthDate
                              ? ` · Nac: ${reviewingRegistration.reconciliation.studentCandidate.birthDate}`
                              : ''}
                          </p>
                        </div>
                      )}

                      {/* Datos de Acudiente + Diff de residencia/contacto */}
                      {reviewingRegistration.reconciliation?.guardianCandidate && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                          <div className="flex items-center justify-between">
                            <p className="font-bold text-slate-900">Datos del Acudiente</p>
                            {reviewingRegistration.reconciliation.existingGuardian ? (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                Acudiente ya existe — sin duplicados
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                Nuevo acudiente
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-slate-700">
                            <strong>
                              {reviewingRegistration.reconciliation.guardianCandidate.firstName}{' '}
                              {reviewingRegistration.reconciliation.guardianCandidate.lastName}
                            </strong>{' '}
                            · {reviewingRegistration.reconciliation.guardianCandidate.documentType}{' '}
                            {reviewingRegistration.reconciliation.guardianCandidate.documentNumber} (
                            {reviewingRegistration.reconciliation.guardianCandidate.relationship})
                          </p>

                          {reviewingRegistration.reconciliation.existingGuardian && (
                            <div className="mt-2.5 space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
                              <p className="font-semibold text-amber-950">
                                Comparación de contacto y residencia:
                              </p>
                              <div className="grid gap-2 sm:grid-cols-2">
                                <div>
                                  <span className="block text-[10px] font-bold uppercase text-slate-500">
                                    Actual en BD
                                  </span>
                                  <p>
                                    Dir:{' '}
                                    {reviewingRegistration.reconciliation.existingGuardian
                                      .currentContact.address || '—'}
                                  </p>
                                  <p>
                                    Tel:{' '}
                                    {reviewingRegistration.reconciliation.existingGuardian
                                      .currentContact.phone || '—'}
                                  </p>
                                  <p>
                                    Email:{' '}
                                    {reviewingRegistration.reconciliation.existingGuardian
                                      .currentContact.email || '—'}
                                  </p>
                                </div>
                                <div>
                                  <span className="block text-[10px] font-bold uppercase text-amber-700">
                                    Enviado en solicitud
                                  </span>
                                  <p>
                                    Dir:{' '}
                                    {reviewingRegistration.reconciliation.existingGuardian
                                      .submittedContact.address || '—'}
                                  </p>
                                  <p>
                                    Tel:{' '}
                                    {reviewingRegistration.reconciliation.existingGuardian
                                      .submittedContact.phone || '—'}
                                  </p>
                                  <p>
                                    Email:{' '}
                                    {reviewingRegistration.reconciliation.existingGuardian
                                      .submittedContact.email || '—'}
                                  </p>
                                </div>
                              </div>
                              <label className="mt-1 inline-flex items-center gap-2 font-semibold text-amber-950">
                                <input
                                  type="checkbox"
                                  checked={approvalOptions.updateExistingGuardianContact}
                                  onChange={(e) =>
                                    setApprovalOptions((p) => ({
                                      ...p,
                                      updateExistingGuardianContact: e.target.checked,
                                    }))
                                  }
                                />
                                Actualizar dirección, teléfono y correo del acudiente existente
                              </label>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Oferta deseada e inscripción */}
                      {reviewingRegistration.reconciliation?.admissionsEnabled &&
                        reviewingRegistration.reconciliation?.studentCandidate && (
                          <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5">
                            <label className="inline-flex items-center gap-2 font-bold text-indigo-950">
                              <input
                                type="checkbox"
                                checked={approvalOptions.createInscription}
                                onChange={(e) =>
                                  setApprovalOptions((p) => ({
                                    ...p,
                                    createInscription: e.target.checked,
                                  }))
                                }
                              />
                              Crear inscripción (estado INSCRITO) al aprobar
                            </label>
                            {reviewingRegistration.reconciliation.desiredOffer.gradeLevelName && (
                              <p className="text-indigo-900">
                                Oferta solicitada:{' '}
                                <strong>
                                  {reviewingRegistration.reconciliation.desiredOffer.academicYearName}{' '}
                                  · {reviewingRegistration.reconciliation.desiredOffer.campusName} ·{' '}
                                  {reviewingRegistration.reconciliation.desiredOffer.shiftName} ·{' '}
                                  {reviewingRegistration.reconciliation.desiredOffer.gradeLevelName}
                                </strong>
                              </p>
                            )}
                            {approvalOptions.createInscription &&
                              reviewingRegistration.reconciliation.matchingGroups.length > 0 && (
                                <FormField label="Grupo inicial para la inscripción">
                                  <SearchableSelect
                                    value={approvalOptions.academicGroupId}
                                    onChange={(e) =>
                                      setApprovalOptions((p) => ({
                                        ...p,
                                        academicGroupId: e.target.value,
                                      }))
                                    }
                                    className={fieldInputClass(false)}
                                  >
                                    {reviewingRegistration.reconciliation.matchingGroups.map((g) => (
                                      <option key={g.id} value={g.id}>
                                        {formatAcademicGroupShortLabel(g)} — {g.enrolledCount}/{g.maxCapacity} mat.
                                      </option>
                                    ))}
                                  </SearchableSelect>
                                </FormField>
                              )}
                          </div>
                        )}
                    </div>

                    <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
                      <button
                        type="button"
                        onClick={() => setReviewingRegistration(null)}
                        className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={approvingRegistration}
                        onClick={() =>
                          handleRegistrationAction(reviewingRegistration.id, 'approve', {
                            updateExistingGuardianContact:
                              approvalOptions.updateExistingGuardianContact,
                            createInscription: approvalOptions.createInscription,
                            academicGroupId: approvalOptions.academicGroupId || null,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {approvingRegistration
                          ? 'Aprobando...'
                          : 'Confirmar Aprobación y Reconciliar'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* CONFIGURACIÓN GLOBAL OPERATIVA DE LA INSTITUCIÓN */}
      {/* RESUMEN CONSOLIDADO DE CONFIGURACIÓN DEL COLEGIO (KEEP-ALIVE) */}
      {isTabMounted('CONFIG_SUMMARY') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('CONFIG_SUMMARY') ? 'true' : undefined}
          className={isTabVisible('CONFIG_SUMMARY') ? '' : 'hidden'}
        >
          <SchoolConfigurationSummary
            token={tenantToken}
            onNavigate={(targetSection, subTab) => {
              if (targetSection === 'INSTITUTION' && subTab) {
                setInstitutionTab(subTab as 'GENERAL' | 'GOVERNANCE' | 'LOGO');
              } else if (targetSection === 'GLOBAL_SETTINGS' && subTab) {
                setGlobalSettingsTab(subTab as InstitutionalSettingsTab);
              }
              setSection(targetSection as AdminSection);
            }}
          />
        </div>
      )}

      {isTabMounted('GLOBAL_SETTINGS') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('GLOBAL_SETTINGS') ? 'true' : undefined}
          className={isTabVisible('GLOBAL_SETTINGS') ? '' : 'hidden'}
        >
          <InstitutionalSettingsManager
            token={tenantToken}
            initialSettings={schoolConfig?.institutionalSettings}
            initialTab={globalSettingsTab}
            onUpdated={(next) => {
              setSchoolConfig((prev) => (prev ? { ...prev, institutionalSettings: next } : prev));
              void refreshBootstrap();
            }}
          />
        </div>
      )}

      {/* CONFIGURACIÓN SMTP DEL COLEGIO (CON RESPALDO GLOBAL DE PLATAFORMA) */}
      {isTabMounted('CONFIG_SMTP') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('CONFIG_SMTP') ? 'true' : undefined}
          className={isTabVisible('CONFIG_SMTP') ? '' : 'hidden'}
        >
          <SmtpConfigManager
            mode="TENANT"
            token={tenantToken}
            defaultTestEmail={tenantUser?.email}
            schoolName={schoolConfig?.officialName}
          />
        </div>
      )}

      {/* CONFIGURACIÓN BASE: AÑOS LECTIVOS, JORNADAS, GRADOS/CLEI Y GRUPOS (KEEP-ALIVE INDEPENDIENTE POR PESTAÑA) */}
      {tenantToken &&
        STRUCTURE_TAB_SLOTS.map(({ tabId, tab }) =>
          isTabMounted(tabId) ? (
            <div
              key={tabId}
              data-tour-active-panel={isTabVisible(tabId) ? 'true' : undefined}
              className={isTabVisible(tabId) ? '' : 'hidden'}
            >
              <AcademicStructureManager
                token={tenantToken}
                schoolName={schoolConfig?.officialName}
                campuses={campuses}
                initialTab={tab}
                singleView
                defaultGroupCapacity={schoolConfig?.institutionalSettings?.defaultGroupCapacity}
                onNavigate={navigateToSection}
              />
            </div>
          ) : null,
        )}

      {/* GESTIÓN ACADÉMICA 5D: ÁREAS, ASIGNATURAS, MALLA, DOCENTES Y CARGA (KEEP-ALIVE INDEPENDIENTE POR PESTAÑA) */}
      {tenantToken &&
        CURRICULUM_TAB_SLOTS.map(({ tabId, tab }) =>
          isTabMounted(tabId) ? (
            <div
              key={tabId}
              data-tour-active-panel={isTabVisible(tabId) ? 'true' : undefined}
              className={isTabVisible(tabId) ? '' : 'hidden'}
            >
              <AcademicCurriculumManager
                token={tenantToken}
                schoolName={schoolConfig?.officialName}
                initialTab={tab}
                singleView
              />
            </div>
          ) : null,
        )}

      {isTabMounted('ENROLLMENT_REQUIREMENTS') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('ENROLLMENT_REQUIREMENTS') ? 'true' : undefined}
          className={isTabVisible('ENROLLMENT_REQUIREMENTS') ? '' : 'hidden'}
        >
          <EnrollmentRequirementsManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
          />
        </div>
      )}

      {isTabMounted('CONFIG_SIGNATURES') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('CONFIG_SIGNATURES') ? 'true' : undefined}
          className={isTabVisible('CONFIG_SIGNATURES') ? '' : 'hidden'}
        >
          <SignaturesManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            onNavigateToGlobalSettings={() => {
              setGlobalSettingsTab('REPORTS_CODES');
              setSection('GLOBAL_SETTINGS');
            }}
            onNavigateToCoordinators={() => setSection('ACADEMIC_COORDINATORS')}
          />
        </div>
      )}

      {isTabMounted('MY_PROFILE') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('MY_PROFILE') ? 'true' : undefined}
          className={isTabVisible('MY_PROFILE') ? '' : 'hidden'}
        >
          <UserProfilePanel
            key={tenantToken}
            initialTab={section === 'MY_SIGNATURE' ? 'SIGNATURE' : profileInitialTab}
            tabVersion={profileTabVersion}
          />
        </div>
      )}

      {isTabMounted('ACADEMIC_COORDINATORS') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('ACADEMIC_COORDINATORS') ? 'true' : undefined}
          className={isTabVisible('ACADEMIC_COORDINATORS') ? '' : 'hidden'}
        >
          <CoordinatorsBoard
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            onNavigateToSignatures={() => setSection('CONFIG_SIGNATURES')}
          />
        </div>
      )}

      {isTabMounted('CONFIG_REPORTS') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('CONFIG_REPORTS') ? 'true' : undefined}
          className={isTabVisible('CONFIG_REPORTS') ? '' : 'hidden'}
        >
          <TenantReportsConfigManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            reports={tenantReports}
            onUpdated={() => loadAll(tenantToken)}
          />
        </div>
      )}

      {isTabMounted('ACADEMIC_PUBLIC_ADMISSIONS') && admissionsEnabled && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('ACADEMIC_PUBLIC_ADMISSIONS') ? 'true' : undefined}
          className={isTabVisible('ACADEMIC_PUBLIC_ADMISSIONS') ? '' : 'hidden'}
        >
          <PublicAdmissionsConfigPanel
            token={tenantToken}
            onSaved={() => {
              void refreshBootstrap();
              void loadAll(tenantToken);
            }}
            onGoToAcademicYears={() => setSection('ACADEMIC_YEARS')}
            onGoToModules={() => setSection('MODULES')}
            onGoToInscriptions={() => {
              setInscriptionsTab('LIST');
              setSection('ENROLLMENT_INSCRIPTIONS');
            }}
          />
        </div>
      )}

      {/* INSCRIPCIÓN Y MATRÍCULA: INSCRIPCIONES (MÓDULO admissions), TRASLADOS, MATRÍCULAS, ESTUDIANTES, ACUDIENTES Y CAUSALES */}
      {isTabMounted('ENROLLMENT_INSCRIPTIONS') && admissionsEnabled && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('ENROLLMENT_INSCRIPTIONS') ? 'true' : undefined}
          className={isTabVisible('ENROLLMENT_INSCRIPTIONS') ? '' : 'hidden'}
        >
          <InscriptionsManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            campuses={activeCampuses}
            institutionalSettings={schoolConfig?.institutionalSettings}
            initialTab={inscriptionsTab}
            onFormalizeInscription={(ins) => {
              setPendingFormalizeEnrollment(ins);
              setSection('ENROLLMENT_MATRICULAS');
            }}
            initialRecentlyFormalizedId={recentFormalizedInscriptionId}
            onClearInitialRecentlyFormalized={() => setRecentFormalizedInscriptionId(null)}
            onGoToGroupsConfig={() => setSection('ACADEMIC_GROUPS')}
            onGoToPublicAdmissionsConfig={() => setSection('ACADEMIC_PUBLIC_ADMISSIONS')}
          />
        </div>
      )}

      {isTabMounted('ENROLLMENT_TRANSFERS') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('ENROLLMENT_TRANSFERS') ? 'true' : undefined}
          className={isTabVisible('ENROLLMENT_TRANSFERS') ? '' : 'hidden'}
        >
          <TransferGradesManager
            token={tenantToken}
            canManage={hasPerm('enrollments:manage')}
            isSchoolAdmin={Boolean(tenantUser?.roles.includes('SCHOOL_ADMIN'))}
            institutionalSettings={schoolConfig?.institutionalSettings}
          />
        </div>
      )}

      {isTabMounted('ENROLLMENT_PROMOTION') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('ENROLLMENT_PROMOTION') ? 'true' : undefined}
          className={isTabVisible('ENROLLMENT_PROMOTION') ? '' : 'hidden'}
        >
          <PromotionManager
            token={tenantToken}
            admissionsEnabled={admissionsEnabled}
            onGoToYears={() => setSection('ACADEMIC_YEARS')}
            onGoToGroups={() => setSection('ACADEMIC_GROUPS')}
            onGoToPromotionSettings={() => {
              setGlobalSettingsTab('PROMOTION');
              setSection('GLOBAL_SETTINGS');
            }}
            onGoToGradebook={() => setSection('GRADING_GRADEBOOK')}
            onGoToInscriptions={
              admissionsEnabled
                ? () => {
                    setInscriptionsTab('LIST');
                    setSection('ENROLLMENT_INSCRIPTIONS');
                  }
                : undefined
            }
          />
        </div>
      )}

      {tenantToken &&
        ENROLLMENT_TAB_SLOTS.map(({ tabId, tab }) =>
          isTabMounted(tabId) ? (
            <div
              key={tabId}
              data-tour-active-panel={isTabVisible(tabId) ? 'true' : undefined}
              className={isTabVisible(tabId) ? '' : 'hidden'}
            >
              <EnrollmentsManager
                token={tenantToken}
                schoolName={schoolConfig?.officialName}
                initialTab={tab}
                singleView
                institutionalSettings={schoolConfig?.institutionalSettings}
                initialFormalizeEnrollment={
                  tab === 'ENROLLMENTS' ? pendingFormalizeEnrollment : null
                }
                onClearFormalizeEnrollment={() => setPendingFormalizeEnrollment(null)}
                onReturnToInscriptions={
                  admissionsEnabled
                    ? (formalizedId?: string) => {
                        if (formalizedId) {
                          setRecentFormalizedInscriptionId(formalizedId);
                        }
                        setInscriptionsTab('LIST');
                        setSection('ENROLLMENT_INSCRIPTIONS');
                      }
                    : undefined
                }
              />
            </div>
          ) : null,
        )}

      {/* FASE 5: MOTOR PARAMETRIZABLE DE CALIFICACIONES 5D Y CONTROL DE ASISTENCIA */}
      {isTabMounted('GRADING_SCALE') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('GRADING_SCALE') ? 'true' : undefined}
          className={isTabVisible('GRADING_SCALE') ? '' : 'hidden'}
        >
          <GradingScaleManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            onOpenGlobalSettings={(targetTab) => {
              setGlobalSettingsTab(targetTab);
              setSection('GLOBAL_SETTINGS');
            }}
            onOpenPeriods={() => setSection('GRADING_PERIODS')}
          />
        </div>
      )}
      {isTabMounted('GRADING_PERIODS') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('GRADING_PERIODS') ? 'true' : undefined}
          className={isTabVisible('GRADING_PERIODS') ? '' : 'hidden'}
        >
          <GradingPeriodsManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            onOpenGlobalSettings={() => {
              setGlobalSettingsTab('EVALUATION_5D');
              setSection('GLOBAL_SETTINGS');
            }}
          />
        </div>
      )}
      {isTabMounted('GRADING_GRADEBOOK') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('GRADING_GRADEBOOK') ? 'true' : undefined}
          className={isTabVisible('GRADING_GRADEBOOK') ? '' : 'hidden'}
        >
          <GradebookManager
            key={tenantToken}
            token={tenantToken}
            schoolName={schoolConfig?.officialName ?? bootstrap?.schoolConfig?.officialName}
            roleMode="ADMIN"
          />
        </div>
      )}
      {isTabMounted('LESSON_PLANS') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('LESSON_PLANS') ? 'true' : undefined}
          className={isTabVisible('LESSON_PLANS') ? '' : 'hidden'}
        >
          <LessonPlansManager key={tenantToken} token={tenantToken} roleMode="ADMIN" />
        </div>
      )}
      {isTabMounted('QUESTION_BANK') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('QUESTION_BANK') ? 'true' : undefined}
          className={isTabVisible('QUESTION_BANK') ? '' : 'hidden'}
        >
          <QuestionBankManager key={tenantToken} token={tenantToken} roleMode="ADMIN" />
        </div>
      )}
      {isTabMounted('ATTENDANCE_CONTROL') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('ATTENDANCE_CONTROL') ? 'true' : undefined}
          className={isTabVisible('ATTENDANCE_CONTROL') ? '' : 'hidden'}
        >
          <AttendanceManager
            key={tenantToken}
            token={tenantToken}
            schoolName={schoolConfig?.officialName ?? bootstrap?.schoolConfig?.officialName}
            roleMode="ADMIN"
          />
        </div>
      )}

      {/* CATEGORÍA INFORMES: INFORME(S) SELECCIONADO(S), HISTORIAL Y PLANTILLAS */}
      {tenantToken &&
        mountedReportTabs.map(({ tabId, report }) => (
          <div
            key={tabId}
            data-tour-active-panel={isTabVisible(tabId) ? 'true' : undefined}
            className={isTabVisible(tabId) ? '' : 'hidden'}
          >
            <ReportWorkspaceView
              token={tenantToken}
              schoolName={schoolConfig?.officialName}
              report={report}
              isFavorite={favoriteReportCodes.includes(report.code)}
              onToggleFavorite={() => handleToggleFavoriteReport(report)}
              onNavigateToInstitution={() => {
                setSection('INSTITUTION');
                setInstitutionTab('LOGO');
              }}
              onNavigateToReportsConfig={() => setSection('CONFIG_REPORTS')}
              onOpenCertificateEditor={(certCode) => {
                setTemplatesStudioTab('CERTIFICATES_EDITOR');
                setTemplatesCertCode(certCode ?? null);
                activateWorkspaceTab('REPORTS_TEMPLATES');
              }}
            />
          </div>
        ))}

      {isTabMounted('REPORTS_HISTORY') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('REPORTS_HISTORY') ? 'true' : undefined}
          className={isTabVisible('REPORTS_HISTORY') ? '' : 'hidden'}
        >
          <DocumentsPdfManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            roleMode="ADMIN"
            singleView
            initialTab="HISTORY"
            onNavigateToInstitution={() => {
              setSection('INSTITUTION');
              setInstitutionTab('LOGO');
            }}
          />
        </div>
      )}

      {isTabMounted('REPORTS_TEMPLATES') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('REPORTS_TEMPLATES') ? 'true' : undefined}
          className={isTabVisible('REPORTS_TEMPLATES') ? '' : 'hidden'}
        >
          <DocumentsPdfManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            roleMode="ADMIN"
            singleView
            initialTab="TEMPLATES"
            initialStudioTab={templatesStudioTab}
            initialCertificateCode={templatesCertCode}
            onCertificatesChanged={() => {
              if (!tenantToken) return;
              apiFetch<TenantReportItem[]>('/api/admin/reports', { token: tenantToken })
                .then((list) => setTenantReports(list))
                .catch(() => {});
            }}
            onNavigateToInstitution={() => {
              setSection('INSTITUTION');
              setInstitutionTab('LOGO');
            }}
            onNavigateToSignatures={() => setSection('CONFIG_SIGNATURES')}
          />
        </div>
      )}

      {isTabMounted('REPORTS_CATALOG') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('REPORTS_CATALOG') ? 'true' : undefined}
          className={isTabVisible('REPORTS_CATALOG') ? '' : 'hidden'}
        >
          <ReportsDirectoryView
            reports={visibleReports}
            favoriteScopeKey={favoriteReportsScopeKey}
            favoriteCodes={favoriteReportCodes}
            onToggleFavorite={handleToggleFavoriteReport}
            openReportCodes={openTabIds
              .filter((id) => id.startsWith('REPORT:'))
              .map((id) => id.slice(7))}
            onOpenReport={(reportCode) => activateWorkspaceTab(`REPORT:${reportCode}`)}
            onNavigateToReportsConfig={
              hasPerm('school_config:update', 'templates:select')
                ? () => activateWorkspaceTab('CONFIG_REPORTS')
                : undefined
            }
          />
        </div>
      )}

      {/* Compatibilidad histórica para enlaces profundos a DOCUMENTS_PDF */}
      {isTabMounted('DOCUMENTS_PDF') && tenantToken && (
        <div
          data-tour-active-panel={isTabVisible('DOCUMENTS_PDF') ? 'true' : undefined}
          className={isTabVisible('DOCUMENTS_PDF') ? '' : 'hidden'}
        >
          <DocumentsPdfManager
            token={tenantToken}
            schoolName={schoolConfig?.officialName}
            roleMode="ADMIN"
            initialTab={documentsTab}
            onNavigateToInstitution={() => {
              setSection('INSTITUTION');
              setInstitutionTab('LOGO');
            }}
            onNavigateToSignatures={() => setSection('CONFIG_SIGNATURES')}
          />
        </div>
      )}
    </AccordionSidebarShell>
  );
}
