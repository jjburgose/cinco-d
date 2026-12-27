'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarCheck,
  ClipboardList,
  ExternalLink,
  FileSpreadsheet,
  FileWarning,
  LogOut,
  PenTool,
  Printer,
  Users,
} from 'lucide-react';
import { formatAcademicGroupLabel } from '@cincod/shared-validation';
import type {
  AcademicGroupItem,
  TeacherAssignmentItem,
  TeacherProfileItem,
} from '@/components/admin/academic/types';
import { useBrand } from '@/components/branding/brand-provider';
import { DocumentsPdfManager } from '@/components/documents/documents-pdf-manager';
import { AttendanceManager } from '@/components/grading/attendance-manager';
import { GradebookManager } from '@/components/grading/gradebook-manager';
import { TeacherPeriodsCalendarWidget } from '@/components/grading/period-calendar-alert-banner';
import type { AcademicPeriodItem, GradingWorkspaceResponse } from '@/components/grading/types';
import { MySignaturePanel } from '@/components/signatures/my-signature-panel';
import {
  AccordionSidebarShell,
  type SidebarAccordionGroup,
} from '@/components/layout/accordion-sidebar-shell';
import { DataTable } from '@/components/ui/data-table';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';

interface MyTeacherLoadResponse {
  hasProfile: boolean;
  teacher: TeacherProfileItem | null;
  totalWeeklyHours: number;
  assignments: TeacherAssignmentItem[];
  homeroomGroups: AcademicGroupItem[];
}

export default function TeacherShellPage() {
  const router = useRouter();
  const toast = useToast();
  const { bootstrap } = useBrand();
  const { tenantToken, tenantUser, setTenantSession, clearTenantSession } = useAuthStore();

  const [active, setActive] = useState<'groups' | 'grades' | 'attendance' | 'rosters' | 'signature'>('groups');
  const [selectedGroupId, setSelectedGroupId] = useState<string | undefined>(undefined);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadData, setLoadData] = useState<MyTeacherLoadResponse | null>(null);
  const [calendarPeriods, setCalendarPeriods] = useState<AcademicPeriodItem[]>([]);
  const [calendarYearLabel, setCalendarYearLabel] = useState<string | undefined>(undefined);
  const [enablePeriodRecovery, setEnablePeriodRecovery] = useState(true);
  const [periodClosingAlertDays, setPeriodClosingAlertDays] = useState(5);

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
          setCalendarYearLabel(currentYear ? `${currentYear.name} (${currentYear.yearCode})` : undefined);
          setEnablePeriodRecovery(Boolean(gradingWs.activeScale?.enablePeriodRecovery ?? true));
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
      const sec = parsed.searchParams.get('section');
      if (
        sec === 'grades' ||
        sec === 'attendance' ||
        sec === 'groups' ||
        sec === 'rosters' ||
        sec === 'signature'
      ) {
        setActive(sec);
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

  function openGradebookFor(groupId: string, subjectId: string) {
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

  const groups: SidebarAccordionGroup[] = [
    {
      id: 'load',
      label: 'Mi Carga Académica',
      icon: BookOpen,
      defaultOpen: true,
      items: [
        {
          id: 'groups',
          label: 'Mis Grupos y Asignaturas',
          icon: Users,
          badgeCount: loadData?.assignments.length,
        },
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
        {
          id: 'rosters',
          label: 'Planillas y Listas PDF',
          icon: FileSpreadsheet,
        },
        {
          id: 'signature',
          label: 'Mi Firma Digital',
          icon: PenTool,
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
  ];

  return (
    <AccordionSidebarShell
      brandTitle={bootstrap?.schoolConfig?.officialName ?? 'Workspace Docente 5D'}
      brandSubtitle={`${tenantUser?.email ?? ''} · Docente ABAC-01`}
      brandLogoUrl={bootstrap?.schoolConfig?.logoUrl}
      groups={groups}
      activeItemId={active}
      onSelectItem={(id) =>
        setActive(id as 'groups' | 'grades' | 'attendance' | 'rosters' | 'signature')
      }
      onNotificationNavigate={navigateFromTargetUrl}
      headerActions={
        <>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Portal Público
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Salir
          </button>
        </>
      }
    >
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : active === 'groups' ? (
        <div className="space-y-5">
          {calendarPeriods.length > 0 && (
            <TeacherPeriodsCalendarWidget
              periods={calendarPeriods}
              academicYearLabel={calendarYearLabel}
              enablePeriodRecovery={enablePeriodRecovery}
              warningDaysThreshold={periodClosingAlertDays}
              onOpenGradebook={() => setActive('grades')}
            />
          )}

          <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-bold text-slate-900">Mi Carga Académica (ABAC-01)</h1>
              <p className="text-xs text-slate-500">
                Solo visualizas los grupos y asignaturas activos en tu carga docente (
                <code>aca_carga_docente</code>) y tus direcciones de grupo.
              </p>
            </div>
            {loadData?.hasProfile && (
              <div className="flex gap-3 text-xs">
                <span className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 font-semibold text-blue-900">
                  {loadData.assignments.length} asignaciones
                </span>
                <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-900">
                  {loadData.totalWeeklyHours} h/semana
                </span>
              </div>
            )}
          </div>

          {!loadData?.hasProfile ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              Tu usuario aún no ha sido vinculado en la Planta Docente (<code>aca_docentes</code>).
              Solicita al Administrador o Coordinador Académico vincular tu cuenta.
            </div>
          ) : (
            <>
              {loadData.homeroomGroups.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                  <p className="font-bold text-slate-800">Dirección de Grupo asignada:</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {loadData.homeroomGroups.map((g) => (
                      <div
                        key={g.id}
                        className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 font-semibold text-slate-800 ring-1 ring-slate-200"
                      >
                        <span>
                          {formatAcademicGroupLabel(g)} ({g.campus.name} · {g.enrolledCount}/
                          {g.maxCapacity} est.)
                        </span>
                        <button
                          type="button"
                          onClick={() => openAttendanceFor(g.id)}
                          className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
                        >
                          <CalendarCheck className="h-3 w-3" />
                          Asistencia Diaria
                        </button>
                        <button
                          type="button"
                          onClick={() => openRostersFor(g.id)}
                          className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
                        >
                          <Printer className="h-3 w-3" />
                          Lista PDF
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <DataTable
                title="Mis Grupos y Asignaturas"
                exportFilename="mi_carga_academica"
                schoolName={bootstrap?.schoolConfig?.officialName}
                data={loadData.assignments}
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
                    render: (a) => <span className="font-mono font-bold">{a.weeklyHours} h/sem</span>,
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
            </>
          )}
          </div>
        </div>
      ) : active === 'grades' && tenantToken ? (
        <GradebookManager
          token={tenantToken}
          schoolName={bootstrap?.schoolConfig?.officialName}
          roleMode="TEACHER"
          initialGroupId={selectedGroupId}
          initialSubjectId={selectedSubjectId}
        />
      ) : active === 'attendance' && tenantToken ? (
        <AttendanceManager
          token={tenantToken}
          schoolName={bootstrap?.schoolConfig?.officialName}
          roleMode="TEACHER"
          initialGroupId={selectedGroupId}
          initialSubjectId={selectedSubjectId}
        />
      ) : active === 'rosters' && tenantToken ? (
        <DocumentsPdfManager
          token={tenantToken}
          schoolName={bootstrap?.schoolConfig?.officialName}
          roleMode="TEACHER"
          initialGroupId={selectedGroupId}
          initialSubjectId={selectedSubjectId}
        />
      ) : active === 'signature' && tenantToken ? (
        <MySignaturePanel token={tenantToken} />
      ) : null}
    </AccordionSidebarShell>
  );
}
