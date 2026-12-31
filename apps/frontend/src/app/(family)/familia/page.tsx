'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Award,
  CalendarCheck,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileText,
  GraduationCap,
  LayoutDashboard,
  ShieldAlert,
  UserCircle,
} from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { RoleDashboardPlaceholder } from '@/components/dashboards/role-dashboard-dispatcher';
import {
  AccordionSidebarShell,
  type SidebarAccordionGroup,
} from '@/components/layout/accordion-sidebar-shell';
import {
  buildFamilyGeneralTour,
  getFamilyCatalogTourIds,
  getFamilySectionTour,
} from '@/components/help-tour/tours/family-tours';
import { RoleSwitcherMenu } from '@/components/layout/role-switcher-menu';
import { UserProfileChip } from '@/components/profile/user-profile-menu';
import { UserProfilePanel, type ProfileTabKey } from '@/components/profile/user-profile-panel';
import { StudentActivitiesPortal } from '@/components/student/student-activities-portal';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { isSessionExpiring, triggerSessionExpired } from '@/lib/session-expiry';
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';

type FamilySection =
  | 'dashboard'
  | 'activities'
  | 'reports'
  | 'grades'
  | 'attendance'
  | 'observer'
  | 'profile';

export default function FamilyShellPage() {
  const router = useRouter();
  const toast = useToast();
  const { bootstrap } = useBrand();
  const { tenantToken, tenantUser, rolePreview, setTenantSession, clearTenantSession } =
    useAuthStore();

  const [active, setActive] = useState<FamilySection>('dashboard');
  const [profileInitialTab, setProfileInitialTab] = useState<ProfileTabKey>('PROFILE');
  const [profileTabVersion, setProfileTabVersion] = useState(0);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const sec = params.get('section');
      const tab = params.get('tab');
      if (sec === 'activities' || sec === 'reports' || sec === 'profile') {
        if (sec === 'profile') {
          setProfileInitialTab(
            tab === 'SIGNATURE' ? 'SIGNATURE' : tab === 'PASSWORD' ? 'PASSWORD' : 'PROFILE',
          );
          setProfileTabVersion((v) => v + 1);
        }
        setActive(sec);
      }
    }
  }, []);

  useEffect(() => {
    async function init() {
      if (isSessionExpiring()) return;
      if (!tenantToken) {
        try {
          const refreshed = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
            '/api/auth/refresh',
            { method: 'POST' },
          );
          setTenantSession(refreshed.accessToken, refreshed.user);
        } catch {
          triggerSessionExpired(
            'TENANT',
            'Tu sesión ha expirado o no está activa. Redirigiendo al inicio de sesión...',
          );
        }
      }
    }
    void init();
  }, [tenantToken, setTenantSession, router]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearTenantSession();
    toast.info('Sesión cerrada', 'Hasta pronto.');
    router.push('/login');
  }

  const isStudentRole =
    rolePreview?.roleCode === 'STUDENT' ||
    (!rolePreview && Boolean(tenantUser?.roles.includes('STUDENT')));

  const portalLabel = isStudentRole ? 'Portal Estudiante' : 'Portal Acudiente / Familias';
  const schoolSlogan = bootstrap?.schoolConfig?.slogan?.trim() || portalLabel;

  const groups: SidebarAccordionGroup[] = [
    {
      id: 'overview',
      label: isStudentRole ? 'Mi Dashboard' : 'Dashboard Familiar',
      icon: LayoutDashboard,
      directItemId: 'dashboard',
      items: [],
    },
    {
      id: 'academic',
      label: isStudentRole ? 'Mi Seguimiento Académico' : 'Seguimiento Académico',
      icon: GraduationCap,
      defaultOpen: true,
      items: [
        { id: 'activities', label: 'Actividades y Evaluaciones', icon: ClipboardCheck },
        { id: 'reports', label: 'Boletines y Certificados QR', icon: FileText },
        {
          id: 'grades',
          label: 'Desempeños 5D Parciales',
          icon: Award,
          disabled: true,
          disabledLabel: 'Fase 8',
        },
        {
          id: 'attendance',
          label: 'Asistencia e Inasistencias',
          icon: CalendarCheck,
          disabled: true,
          disabledLabel: 'Fase 8',
        },
      ],
    },
    {
      id: 'convivencia',
      label: 'Convivencia',
      icon: ShieldAlert,
      defaultOpen: true,
      items: [
        {
          id: 'observer',
          label: 'Observador Autorizado',
          icon: ShieldAlert,
          disabled: true,
          disabledLabel: 'Fase 7',
        },
      ],
    },
    {
      id: 'my-profile',
      label: 'Mi Perfil',
      icon: UserCircle,
      directItemId: 'profile',
      items: [],
    },
  ];

  const userFullName = tenantUser
    ? `${tenantUser.firstName} ${tenantUser.lastName}`.trim() || tenantUser.email
    : undefined;

  return (
    <AccordionSidebarShell
      brandTitle={bootstrap?.schoolConfig?.officialName ?? portalLabel}
      brandSubtitle={schoolSlogan}
      brandLogoUrl={bootstrap?.schoolConfig?.logoUrl}
      groups={groups}
      activeItemId={active}
      onSelectItem={(id) => {
        if (id === 'profile') {
          setProfileInitialTab('PROFILE');
          setProfileTabVersion((v) => v + 1);
        }
        setActive(id as FamilySection);
      }}
      helpTour={{
        scopeKey: `family:${bootstrap?.tenant.slug ?? 'default'}:${tenantUser?.id ?? 'anon'}:${isStudentRole ? 'STUDENT' : 'GUARDIAN'}`,
        primaryTour: getFamilySectionTour(active, isStudentRole),
        secondaryTours: [buildFamilyGeneralTour(isStudentRole)],
        catalogTourIds: getFamilyCatalogTourIds(isStudentRole),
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
            active={active === 'profile'}
            onOpenProfile={() => {
              setProfileInitialTab('PROFILE');
              setProfileTabVersion((v) => v + 1);
              setActive('profile');
            }}
            onOpenChangePassword={() => {
              setProfileInitialTab('PASSWORD');
              setProfileTabVersion((v) => v + 1);
              setActive('profile');
            }}
            onLogout={handleLogout}
          />
        </>
      }
    >
      {active === 'dashboard' ? (
        <RoleDashboardPlaceholder
          roleCode={isStudentRole ? 'STUDENT' : 'GUARDIAN'}
          userFullName={userFullName}
          schoolName={bootstrap?.schoolConfig?.officialName}
          onNavigate={(target) => {
            if (target === 'activities') setActive('activities');
            if (target === 'reports') setActive('reports');
          }}
        />
      ) : active === 'activities' && tenantToken ? (
        <StudentActivitiesPortal key={tenantToken} token={tenantToken} />
      ) : active === 'profile' ? (
        <UserProfilePanel
          key={tenantToken ?? 'profile'}
          initialTab={profileInitialTab}
          tabVersion={profileTabVersion}
        />
      ) : (
        <div
          data-tour="family-reports-card"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <FileText className="h-5 w-5 text-indigo-600" />
              <h1 className="text-base font-bold text-slate-900">
                Boletines y Certificados con Código QR
              </h1>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
              <Clock className="h-3 w-3" />
              Fase 8 · Portal Familias
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            En la fase de Portal Familias y Estudiantes se habilitará aquí la consulta directa de
            boletines de periodo, boletín final anual y certificados firmados digitalmente con
            verificación QR, filtrados estrictamente a los estudiantes vinculados (ABAC Familiar).
          </p>
        </div>
      )}
    </AccordionSidebarShell>
  );
}
