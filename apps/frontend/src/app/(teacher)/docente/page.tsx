'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  BookOpenCheck,
  Calendar,
  CalendarCheck,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClipboardList,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FileWarning,
  GraduationCap,
  LayoutDashboard,
  LayoutGrid,
  MapPin,
  Printer,
  Table2,
  UserCircle,
  Users,
} from 'lucide-react';
import { formatAcademicGroupLabel } from '@cincod/shared-validation';
import type {
  AcademicGroupItem,
  TeacherAssignmentItem,
  TeacherProfileItem,
} from '@/components/admin/academic/types';
import { QuestionBankManager } from '@/components/assessments/question-bank-manager';
import { useBrand } from '@/components/branding/brand-provider';
import { DocumentsPdfManager } from '@/components/documents/documents-pdf-manager';
import { AttendanceManager } from '@/components/grading/attendance-manager';
import { GradebookManager } from '@/components/grading/gradebook-manager';
import { LessonPlansManager } from '@/components/grading/lesson-plans-manager';
import { TeacherPeriodsCalendarWidget } from '@/components/grading/period-calendar-alert-banner';
import type { AcademicPeriodItem, GradingWorkspaceResponse } from '@/components/grading/types';
import {
  AccordionSidebarShell,
  type SidebarAccordionGroup,
} from '@/components/layout/accordion-sidebar-shell';
import {
  TEACHER_CATALOG_TOUR_IDS,
  TEACHER_GENERAL_TOUR,
  getTeacherSectionTour,
} from '@/components/help-tour/tours/teacher-tours';
import { RoleSwitcherMenu } from '@/components/layout/role-switcher-menu';
import { UserProfileChip } from '@/components/profile/user-profile-menu';
import { UserProfilePanel, type ProfileTabKey } from '@/components/profile/user-profile-panel';
import { DataTable } from '@/components/ui/data-table';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { isSessionExpiring, triggerSessionExpired } from '@/lib/session-expiry';
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';

interface ActiveYearRef {
  id: string;
  yearCode: number;
  name: string;
  status: string;
  isCurrent: boolean;
}

interface MyTeacherLoadResponse {
  hasProfile: boolean;
  teacher: TeacherProfileItem | null;
  activeYear?: ActiveYearRef | null;
  totalWeeklyHours: number;
  assignments: TeacherAssignmentItem[];
  homeroomGroups: AcademicGroupItem[];
}

export default function TeacherShellPage() {
  const router = useRouter();
  const toast = useToast();
  const { bootstrap } = useBrand();
  const { tenantToken, tenantUser, setTenantSession, clearTenantSession } = useAuthStore();

  const [active, setActive] = useState<
    'groups' | 'grades' | 'lesson_plans' | 'question_bank' | 'attendance' | 'rosters' | 'profile'
  >('groups');
  const [allowLessonPlans, setAllowLessonPlans] = useState(false);
  const [allowOnlineAssessments, setAllowOnlineAssessments] = useState(true);
  const [profileInitialTab, setProfileInitialTab] = useState<ProfileTabKey>('PROFILE');
  const [profileTabVersion, setProfileTabVersion] = useState(0);
  const [selectedGroupId, setSelectedGroupId] = useState<string | undefined>(undefined);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadData, setLoadData] = useState<MyTeacherLoadResponse | null>(null);
  const [calendarPeriods, setCalendarPeriods] = useState<AcademicPeriodItem[]>([]);
  const [calendarYearLabel, setCalendarYearLabel] = useState<string | undefined>(undefined);
  const [enablePeriodRecovery, setEnablePeriodRecovery] = useState(true);
  const [periodClosingAlertDays, setPeriodClosingAlertDays] = useState(5);

  // Filtros y vista de carga académica
  const [filterCampusId, setFilterCampusId] = useState<string>('ALL');
  const [filterGroupId, setFilterGroupId] = useState<string>('ALL');
  const [loadViewMode, setLoadViewMode] = useState<'CARDS' | 'TABLE'>('TABLE');
  const [showAllHomerooms, setShowAllHomerooms] = useState(false);

  const fetchLoad = useCallback(
    async (token: string) => {
      try {
        const [res, gradingWs] = await Promise.all([
          apiFetch<MyTeacherLoadResponse>('/api/academic/my-load', { token }),
          apiFetch<GradingWorkspaceResponse>('/api/grading/workspace', { token }).catch(() => null),
        ]);
        setLoadData(res);
        if (gradingWs) {
          const currentYear =
            gradingWs.years.find((y) => y.isCurrent) ?? gradingWs.years[0] ?? null;
          const scopedPeriods = currentYear
            ? gradingWs.periods.filter((p) => p.academicYearId === currentYear.id)
            : gradingWs.periods;
          setCalendarPeriods(scopedPeriods);
          setCalendarYearLabel(
            currentYear ? `${currentYear.name} (${currentYear.yearCode})` : undefined,
          );
          setEnablePeriodRecovery(Boolean(gradingWs.activeScale?.enablePeriodRecovery ?? true));
          setAllowLessonPlans(Boolean(gradingWs.capabilities?.allowLessonPlans));
          setAllowOnlineAssessments(gradingWs.capabilities?.allowOnlineAssessments !== false);
          if (gradingWs.periodClosingAlertDays) {
            setPeriodClosingAlertDays(gradingWs.periodClosingAlertDays);
          }
        }
      } catch (err) {
        toast.error(
          'No se pudo cargar tu carga académica',
          err instanceof Error ? err.message : '',
        );
      }
    },
    [toast],
  );

  const navigateFromTargetUrl = useCallback((targetUrl: string) => {
    try {
      const parsed = new URL(targetUrl, window.location.origin);
      const sec = parsed.searchParams.get('section') || parsed.searchParams.get('tab');
      if (
        sec === 'grades' ||
        sec === 'lesson_plans' ||
        sec === 'question_bank' ||
        sec === 'attendance' ||
        sec === 'groups' ||
        sec === 'rosters'
      ) {
        setActive(sec);
      } else if (sec === 'LESSON_PLANS') {
        setActive('lesson_plans');
      } else if (sec === 'signature') {
        setProfileInitialTab('SIGNATURE');
        setProfileTabVersion((v) => v + 1);
        setActive('profile');
      } else if (sec === 'profile') {
        const tabParam = parsed.searchParams.get('tab');
        setProfileInitialTab(
          tabParam === 'SIGNATURE'
            ? 'SIGNATURE'
            : tabParam === 'PASSWORD'
              ? 'PASSWORD'
              : 'PROFILE',
        );
        setProfileTabVersion((v) => v + 1);
        setActive('profile');
      }
    } catch {
      // Ignorar URL externa
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      navigateFromTargetUrl(window.location.href);
    }
  }, [navigateFromTargetUrl]);

  useEffect(() => {
    async function init() {
      if (isSessionExpiring()) return;
      setLoading(true);
      setSelectedGroupId(undefined);
      setSelectedSubjectId(undefined);
      setFilterCampusId('ALL');
      setFilterGroupId('ALL');
      setShowAllHomerooms(false);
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
      await fetchLoad(token);
      setLoading(false);
    }
    void init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantToken]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearTenantSession();
    toast.info('Sesión cerrada', 'Hasta pronto.');
    router.push('/login');
  }

  function openGradebookFor(groupId: string, subjectId?: string) {
    setSelectedGroupId(groupId);
    setSelectedSubjectId(subjectId);
    setActive('grades');
  }

  function openAttendanceFor(groupId: string, subjectId?: string) {
    setSelectedGroupId(groupId);
    setSelectedSubjectId(subjectId ?? '');
    setActive('attendance');
  }

  function openRostersFor(groupId: string, subjectId?: string) {
    setSelectedGroupId(groupId);
    setSelectedSubjectId(subjectId ?? '');
    setActive('rosters');
  }

  // Opciones de sedes y grupos presentes en la carga del docente
  const campusOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const a of loadData?.assignments ?? []) {
      map.set(a.academicGroup.campus.id, {
        id: a.academicGroup.campus.id,
        name: a.academicGroup.campus.name,
      });
    }
    for (const g of loadData?.homeroomGroups ?? []) {
      map.set(g.campus.id, { id: g.campus.id, name: g.campus.name });
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [loadData]);

  const distinctGroups = useMemo(() => {
    const map = new Map<string, TeacherAssignmentItem['academicGroup']>();
    for (const a of loadData?.assignments ?? []) {
      if (filterCampusId !== 'ALL' && a.academicGroup.campus.id !== filterCampusId) continue;
      if (!map.has(a.academicGroupId)) {
        map.set(a.academicGroupId, a.academicGroup);
      }
    }
    return Array.from(map.values());
  }, [loadData, filterCampusId]);

  const distinctGroupsTotal = useMemo(() => {
    const ids = new Set<string>();
    for (const a of loadData?.assignments ?? []) ids.add(a.academicGroupId);
    for (const g of loadData?.homeroomGroups ?? []) ids.add(g.id);
    return ids.size;
  }, [loadData]);

  const filteredHomerooms = useMemo(() => {
    const list = loadData?.homeroomGroups ?? [];
    if (filterCampusId === 'ALL') return list;
    return list.filter((g) => g.campus.id === filterCampusId);
  }, [loadData, filterCampusId]);

  const visibleHomerooms = useMemo(() => {
    if (showAllHomerooms || filteredHomerooms.length <= 6) return filteredHomerooms;
    return filteredHomerooms.slice(0, 6);
  }, [filteredHomerooms, showAllHomerooms]);

  const filteredAssignments = useMemo(() => {
    return (loadData?.assignments ?? []).filter((a) => {
      if (filterCampusId !== 'ALL' && a.academicGroup.campus.id !== filterCampusId) return false;
      if (filterGroupId !== 'ALL' && a.academicGroupId !== filterGroupId) return false;
      return true;
    });
  }, [loadData, filterCampusId, filterGroupId]);

  const assignmentsByGroup = useMemo(() => {
    const map = new Map<
      string,
      {
        group: TeacherAssignmentItem['academicGroup'];
        items: TeacherAssignmentItem[];
        weeklyHours: number;
      }
    >();
    for (const a of filteredAssignments) {
      const existing = map.get(a.academicGroupId);
      if (existing) {
        existing.items.push(a);
        existing.weeklyHours += a.weeklyHours;
      } else {
        map.set(a.academicGroupId, {
          group: a.academicGroup,
          items: [a],
          weeklyHours: a.weeklyHours,
        });
      }
    }
    return Array.from(map.values());
  }, [filteredAssignments]);

  const teacherDisplayName = tenantUser
    ? `${tenantUser.firstName} ${tenantUser.lastName}`.trim() || tenantUser.email
    : 'Docente';

  const groups: SidebarAccordionGroup[] = [
    {
      id: 'overview',
      label: 'Dashboard Docente',
      icon: LayoutDashboard,
      directItemId: 'groups',
      badgeCountOverride: loadData?.assignments.length,
      items: [],
    },
    {
      id: 'load',
      label: 'Gestión Académica',
      icon: BookOpen,
      defaultOpen: true,
      items: [
        {
          id: 'grades',
          label: 'Planillas 5D por Periodo',
          icon: Award,
        },
        {
          id: 'attendance',
          label: 'Control de Asistencia',
          icon: CalendarCheck,
        },
        ...(allowLessonPlans
          ? [
              {
                id: 'lesson_plans',
                label: 'Planeaciones Docentes',
                icon: ClipboardCheck,
              },
            ]
          : []),
        ...(allowOnlineAssessments
          ? [
              {
                id: 'question_bank',
                label: 'Banco de Preguntas',
                icon: BookOpenCheck,
              },
            ]
          : []),
        {
          id: 'rosters',
          label: 'Planillas y Listas PDF',
          icon: FileSpreadsheet,
        },
      ],
    },
    {
      id: 'welfare',
      label: 'Convivencia Escolar',
      icon: ClipboardList,
      defaultOpen: true,
      items: [
        {
          id: 'observer',
          label: 'Observador del Estudiante',
          icon: FileWarning,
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

  return (
    <AccordionSidebarShell
      brandTitle={bootstrap?.schoolConfig?.officialName ?? 'Portal Docente 5D'}
      brandSubtitle={bootstrap?.schoolConfig?.slogan?.trim() || 'Portal Docente 5D'}
      brandLogoUrl={bootstrap?.schoolConfig?.logoUrl}
      groups={groups}
      activeItemId={active}
      onSelectItem={(id) => {
        if (id === 'profile') {
          setProfileInitialTab('PROFILE');
          setProfileTabVersion((v) => v + 1);
        }
        setActive(
          id as
            | 'groups'
            | 'grades'
            | 'lesson_plans'
            | 'question_bank'
            | 'attendance'
            | 'rosters'
            | 'profile',
        );
      }}
      onNotificationNavigate={navigateFromTargetUrl}
      helpTour={{
        scopeKey: `teacher:${bootstrap?.tenant.slug ?? 'default'}:${tenantUser?.id ?? 'anon'}`,
        primaryTour: getTeacherSectionTour(active),
        secondaryTours: [TEACHER_GENERAL_TOUR],
        catalogTourIds: TEACHER_CATALOG_TOUR_IDS,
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
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : active === 'groups' ? (
        <div className="space-y-6">
          {/* CABECERA EJECUTIVA + KPIs DEL AÑO LECTIVO VIGENTE */}
          <div
            data-tour="teacher-hero-kpis"
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-slate-50 px-6 py-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <BookOpen className="h-3 w-3" />
                      Portal Docente
                    </span>
                    {loadData?.activeYear && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <Calendar className="h-3 w-3" />
                        {loadData.activeYear.name}
                      </span>
                    )}
                  </div>
                  <h1 className="mt-1.5 text-xl font-extrabold tracking-tight text-slate-900">
                    {teacherDisplayName}
                  </h1>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Gestiona tus direcciones de grupo, asignaturas, planillas de evaluación 5D y
                    asistencia del año lectivo vigente.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActive('grades')}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:opacity-90"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Award className="h-3.5 w-3.5" />
                    Ir a Planillas 5D
                  </button>
                  <button
                    type="button"
                    onClick={() => setActive('attendance')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    <CalendarCheck className="h-3.5 w-3.5 text-blue-600" />
                    Asistencia
                  </button>
                </div>
              </div>
            </div>

            {loadData?.hasProfile && (
              <div className="grid grid-cols-2 divide-y divide-slate-100 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
                <div className="flex items-center gap-3 px-5 py-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <Users className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Grupos a Cargo</p>
                    <p className="text-lg font-extrabold text-slate-900">{distinctGroupsTotal}</p>
                    <p className="text-[10px] text-slate-400">
                      {campusOptions.length} {campusOptions.length === 1 ? 'sede' : 'sedes'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 px-5 py-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Asignaturas</p>
                    <p className="text-lg font-extrabold text-slate-900">
                      {loadData.assignments.length}
                    </p>
                    <p className="text-[10px] text-slate-400">Carga vigente</p>
                  </div>
                </div>

                <div className="flex items-center gap-3 px-5 py-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <Clock className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Intensidad Semanal</p>
                    <p className="text-lg font-extrabold text-slate-900">
                      {loadData.totalWeeklyHours}{' '}
                      <span className="text-xs font-semibold text-slate-500">h/sem</span>
                    </p>
                    <p className="text-[10px] text-slate-400">Horas asignadas</p>
                  </div>
                </div>

                <div className="flex items-center gap-3 px-5 py-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                    <GraduationCap className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Direcciones de Grupo</p>
                    <p className="text-lg font-extrabold text-slate-900">
                      {loadData.homeroomGroups.length}
                    </p>
                    <p className="text-[10px] text-slate-400">Titularidad activa</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* CALENDARIO DE PERIODOS Y VENTANAS DE DIGITACIÓN */}
          {calendarPeriods.length > 0 && (
            <div data-tour="teacher-calendar">
              <TeacherPeriodsCalendarWidget
                periods={calendarPeriods}
                academicYearLabel={calendarYearLabel}
                enablePeriodRecovery={enablePeriodRecovery}
                warningDaysThreshold={periodClosingAlertDays}
                onOpenGradebook={() => setActive('grades')}
              />
            </div>
          )}

          {!loadData?.hasProfile ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              <p className="font-bold">Perfil docente pendiente de vinculación</p>
              <p className="mt-1 text-xs text-amber-800">
                Tu usuario aún no ha sido vinculado en la Planta Docente de la institución. Solicita
                al Administrador o Coordinador Académico asociar tu cuenta para ver tus grupos y
                planillas.
              </p>
            </div>
          ) : (
            <>
              {/* SECCIÓN 1: DIRECCIONES DE GRUPO EN GRID MODERNO DE TARJETAS */}
              {filteredHomerooms.length > 0 && (
                <section
                  data-tour="teacher-homerooms"
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                        <GraduationCap className="h-4.5 w-4.5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-sm font-bold text-slate-900">
                            Direcciones de Grupo Asignadas
                          </h2>
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                            {filteredHomerooms.length}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Accesos directos para tomar asistencia diaria y generar listas oficiales de
                          tus grupos a cargo.
                        </p>
                      </div>
                    </div>

                    {filteredHomerooms.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setShowAllHomerooms((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {showAllHomerooms ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            Mostrar menos
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            Ver todos ({filteredHomerooms.length})
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {visibleHomerooms.map((g) => {
                      const pct =
                        g.maxCapacity > 0
                          ? Math.min(100, Math.round((g.enrolledCount / g.maxCapacity) * 100))
                          : 0;
                      return (
                        <div
                          key={g.id}
                          className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-slate-50/40 p-4 transition hover:border-slate-300 hover:bg-white hover:shadow-sm"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-sm font-bold leading-snug text-slate-900">
                                {formatAcademicGroupLabel(g)}
                              </h3>
                              <span className="shrink-0 rounded-md bg-slate-200/70 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                {g.shift.name}
                              </span>
                            </div>

                            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              <span className="truncate" title={g.campus.name}>
                                {g.campus.name}
                              </span>
                            </p>

                            <div className="mt-3">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-medium text-slate-500">Estudiantes</span>
                                <span className="font-mono font-bold text-slate-800">
                                  {g.enrolledCount} / {g.maxCapacity}
                                </span>
                              </div>
                              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                                <div
                                  className="h-full rounded-full transition-all"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor: 'var(--brand-primary)',
                                  }}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-200/70 pt-3">
                            <button
                              type="button"
                              onClick={() => openAttendanceFor(g.id)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-800 transition hover:bg-blue-100"
                            >
                              <CalendarCheck className="h-3.5 w-3.5" />
                              Asistencia
                            </button>
                            <button
                              type="button"
                              onClick={() => openRostersFor(g.id)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Lista PDF
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* SECCIÓN 2: MIS GRUPOS Y ASIGNATURAS (TARJETAS POR GRUPO O TABLA EXPORTABLE) */}
              <section
                data-tour="teacher-load-section"
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Mis Asignaturas y Planillas 5D
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Selecciona cualquier asignatura para abrir directamente su planilla de
                      calificaciones, asistencia o planilla imprimible PDF.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {campusOptions.length > 1 && (
                      <div className="w-56">
                        <SearchableSelect
                          value={filterCampusId}
                          onChange={(e) => {
                            setFilterCampusId(e.target.value);
                            setFilterGroupId('ALL');
                          }}
                          searchPlaceholder="Filtrar sede..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                        >
                          <option value="ALL">Todas las sedes ({campusOptions.length})</option>
                          {campusOptions.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>
                    )}

                    {distinctGroups.length > 1 && (
                      <div className="w-52">
                        <SearchableSelect
                          value={filterGroupId}
                          onChange={(e) => setFilterGroupId(e.target.value)}
                          searchPlaceholder="Filtrar grupo..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                        >
                          <option value="ALL">Todos los grupos ({distinctGroups.length})</option>
                          {distinctGroups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {formatAcademicGroupLabel(g)}
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>
                    )}

                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                      <button
                        type="button"
                        onClick={() => setLoadViewMode('TABLE')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                          loadViewMode === 'TABLE'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Table2 className="h-3.5 w-3.5" />
                        Tabla / Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => setLoadViewMode('CARDS')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                          loadViewMode === 'CARDS'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <LayoutGrid className="h-3.5 w-3.5" />
                        Por Grupo
                      </button>
                    </div>
                  </div>
                </div>

                {loadViewMode === 'CARDS' ? (
                  assignmentsByGroup.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
                      No tienes asignaciones académicas activas para los filtros seleccionados.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      {assignmentsByGroup.map(({ group, items, weeklyHours }) => (
                        <div
                          key={group.id}
                          className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-3">
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-bold text-slate-900">
                                {formatAcademicGroupLabel(group)}
                              </h3>
                              <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                                <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                                <span className="truncate">{group.campus.name}</span>
                                <span>·</span>
                                <span>{group.shift.name}</span>
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                                {items.length} {items.length === 1 ? 'asignatura' : 'asignaturas'}
                              </span>
                              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                                {weeklyHours} h/sem
                              </span>
                            </div>
                          </div>

                          <div className="divide-y divide-slate-100">
                            {items.map((a) => (
                              <div
                                key={a.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 transition hover:bg-slate-50/70"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-bold text-slate-900">
                                    {a.subject.name}
                                  </p>
                                  <p className="truncate text-[10px] text-slate-500">
                                    {a.subject.area.name} ·{' '}
                                    <span className="font-mono font-semibold">
                                      {a.weeklyHours} h/sem
                                    </span>
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openGradebookFor(a.academicGroupId, a.subjectId)}
                                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold text-white transition hover:opacity-90"
                                    style={{ backgroundColor: 'var(--brand-primary)' }}
                                  >
                                    <Award className="h-3 w-3" />
                                    Planilla 5D
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openAttendanceFor(a.academicGroupId, a.subjectId)
                                    }
                                    title="Control de Asistencia"
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    <CalendarCheck className="h-3 w-3 text-blue-600" />
                                    <span className="hidden sm:inline">Asistencia</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openRostersFor(a.academicGroupId, a.subjectId)}
                                    title="Generar Planilla PDF"
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    <Printer className="h-3 w-3 text-slate-500" />
                                    <span className="hidden sm:inline">PDF</span>
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <DataTable
                    title="Mis Grupos y Asignaturas"
                    exportFilename="mi_carga_academica"
                    schoolName={bootstrap?.schoolConfig?.officialName}
                    data={filteredAssignments}
                    getRowKey={(a) => a.id}
                    emptyMessage="No tienes asignaciones académicas activas registradas."
                    columns={[
                      {
                        key: 'group',
                        header: 'Grupo / Grado',
                        render: (a) => (
                          <div>
                            <p className="font-semibold text-slate-900">
                              {formatAcademicGroupLabel(a.academicGroup)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {a.academicGroup.campus.name} · {a.academicGroup.shift.name} ·{' '}
                              {a.academicGroup.academicYear.yearCode}
                            </p>
                          </div>
                        ),
                        exportValue: (a) =>
                          `${formatAcademicGroupLabel(a.academicGroup)} - ${a.academicGroup.campus.name}`,
                      },
                      {
                        key: 'subject',
                        header: 'Asignatura / Área',
                        render: (a) => (
                          <div>
                            <p className="font-semibold text-slate-900">{a.subject.name}</p>
                            <p className="text-[11px] text-slate-500">{a.subject.area.name}</p>
                          </div>
                        ),
                        exportValue: (a) => `${a.subject.name} (${a.subject.area.name})`,
                      },
                      {
                        key: 'hours',
                        header: 'Intensidad',
                        render: (a) => (
                          <span className="font-mono font-bold">{a.weeklyHours} h/sem</span>
                        ),
                        exportValue: (a) => `${a.weeklyHours} h/sem`,
                      },
                      {
                        key: 'actions',
                        header: 'Accesos Directos',
                        excludeFromExport: true,
                        render: (a) => (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openGradebookFor(a.academicGroupId, a.subjectId)}
                              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                              style={{ backgroundColor: 'var(--brand-primary)' }}
                            >
                              <Award className="h-3 w-3" />
                              Planilla 5D
                            </button>
                            <button
                              type="button"
                              onClick={() => openAttendanceFor(a.academicGroupId, a.subjectId)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <CalendarCheck className="h-3 w-3" />
                              Asistencia
                            </button>
                            <button
                              type="button"
                              onClick={() => openRostersFor(a.academicGroupId, a.subjectId)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Printer className="h-3 w-3" />
                              Planilla PDF
                            </button>
                          </div>
                        ),
                      },
                    ]}
                  />
                )}
              </section>
            </>
          )}
        </div>
      ) : active === 'grades' && tenantToken ? (
        <GradebookManager
          key={tenantToken}
          token={tenantToken}
          schoolName={bootstrap?.schoolConfig?.officialName}
          roleMode="TEACHER"
          initialGroupId={selectedGroupId}
          initialSubjectId={selectedSubjectId}
        />
      ) : active === 'lesson_plans' && tenantToken ? (
        <LessonPlansManager key={tenantToken} token={tenantToken} roleMode="TEACHER" />
      ) : active === 'question_bank' && tenantToken ? (
        <QuestionBankManager key={tenantToken} token={tenantToken} roleMode="TEACHER" />
      ) : active === 'attendance' && tenantToken ? (
        <AttendanceManager
          key={tenantToken}
          token={tenantToken}
          schoolName={bootstrap?.schoolConfig?.officialName}
          roleMode="TEACHER"
          initialGroupId={selectedGroupId}
          initialSubjectId={selectedSubjectId}
        />
      ) : active === 'rosters' && tenantToken ? (
        <DocumentsPdfManager
          key={tenantToken}
          token={tenantToken}
          schoolName={bootstrap?.schoolConfig?.officialName}
          roleMode="TEACHER"
          initialGroupId={selectedGroupId}
          initialSubjectId={selectedSubjectId}
        />
      ) : active === 'profile' && tenantToken ? (
        <UserProfilePanel
          key={tenantToken}
          initialTab={profileInitialTab}
          tabVersion={profileTabVersion}
        />
      ) : null}
    </AccordionSidebarShell>
  );
}
