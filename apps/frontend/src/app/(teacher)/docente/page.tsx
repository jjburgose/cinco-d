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
  FileWarning,
  LogOut,
  Users,
} from 'lucide-react';
import type {
  AcademicGroupItem,
  TeacherAssignmentItem,
  TeacherProfileItem,
} from '@/components/admin/academic/types';
import { useBrand } from '@/components/branding/brand-provider';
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

  const [active, setActive] = useState('groups');
  const [loading, setLoading] = useState(true);
  const [loadData, setLoadData] = useState<MyTeacherLoadResponse | null>(null);

  const fetchLoad = useCallback(
    async (token: string) => {
      try {
        const res = await apiFetch<MyTeacherLoadResponse>('/api/academic/my-load', { token });
        setLoadData(res);
      } catch (err) {
        toast.error(
          'No se pudo cargar tu carga académica',
          err instanceof Error ? err.message : '',
        );
      }
    },
    [toast],
  );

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
        { id: 'grades', label: 'Planillas 5D por Periodo', icon: Award, disabled: true, disabledLabel: 'Fase 5' },
        { id: 'attendance', label: 'Control de Asistencia', icon: CalendarCheck, disabled: true, disabledLabel: 'Fase 5' },
      ],
    },
    {
      id: 'welfare',
      label: 'Convivencia Escolar',
      icon: ClipboardList,
      defaultOpen: true,
      items: [
        { id: 'observer', label: 'Observador del Estudiante', icon: FileWarning, disabled: true, disabledLabel: 'Fase 7' },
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
      onSelectItem={setActive}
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
      ) : (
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
              Tu usuario aún no ha sido vinculado en la Planta Docente (<code>aca_docentes</code>). Solicita al Administrador o Coordinador Académico vincular tu cuenta.
            </div>
          ) : (
            <>
              {loadData.homeroomGroups.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                  <p className="font-bold text-slate-800">Dirección de Grupo asignada:</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {loadData.homeroomGroups.map((g) => (
                      <span
                        key={g.id}
                        className="rounded-full bg-white px-3 py-1 font-semibold text-slate-800 ring-1 ring-slate-200"
                      >
                        {g.name} ({g.gradeLevel.name} · {g.campus.name} · {g.enrolledCount}/
                        {g.maxCapacity} est.)
                      </span>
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
                          {a.academicGroup.name} ({a.academicGroup.gradeLevel.name})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {a.academicGroup.campus.name} · {a.academicGroup.shift.name} ·{' '}
                          {a.academicGroup.academicYear.yearCode}
                        </p>
                      </div>
                    ),
                    exportValue: (a) =>
                      `${a.academicGroup.name} (${a.academicGroup.gradeLevel.name}) - ${a.academicGroup.campus.name}`,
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
                ]}
              />
            </>
          )}
        </div>
      )}
    </AccordionSidebarShell>
  );
}
