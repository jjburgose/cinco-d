'use client';

import {
  Award,
  BookOpenCheck,
  CalendarCheck,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Contact,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  HeartHandshake,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { SchoolExecutiveDashboard } from '@/components/admin/school-executive-dashboard';

export type DashboardRoleKey =
  | 'SCHOOL_ADMIN'
  | 'RECTOR'
  | 'ACADEMIC_COORDINATOR'
  | 'DISCIPLINE_COORDINATOR'
  | 'SECRETARY'
  | 'COUNSELOR'
  | 'STUDENT'
  | 'GUARDIAN';

interface RoleQuickAction {
  label: string;
  description: string;
  targetSection: string;
  targetTab?: string;
  icon: LucideIcon;
  accentClass: string;
}

interface RolePlannedWidget {
  title: string;
  description: string;
  sourcePhase: string;
}

interface RoleDashboardSpec {
  roleCode: Exclude<DashboardRoleKey, 'SCHOOL_ADMIN' | 'RECTOR'>;
  badge: string;
  badgeClass: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  quickActions: RoleQuickAction[];
  plannedWidgets: RolePlannedWidget[];
}

export const ROLE_DASHBOARD_SPECS: Record<
  Exclude<DashboardRoleKey, 'SCHOOL_ADMIN' | 'RECTOR'>,
  RoleDashboardSpec
> = {
  ACADEMIC_COORDINATOR: {
    roleCode: 'ACADEMIC_COORDINATOR',
    badge: 'Coordinación Académica',
    badgeClass: 'bg-blue-100 text-blue-800',
    title: 'Dashboard de Coordinación Académica',
    subtitle:
      'Espacio inicial enfocado en el seguimiento de grupos coordinados, avance de planillas 5D, periodos de evaluación, planeaciones docentes y nivelaciones.',
    icon: UserCog,
    quickActions: [
      {
        label: 'Planillas y Consolidado 5D',
        description: 'Supervisa calificaciones, desempeños, nivelaciones y consolidados por grupo.',
        targetSection: 'GRADING_GRADEBOOK',
        icon: Award,
        accentClass: 'bg-indigo-50 text-indigo-700',
      },
      {
        label: 'Planeaciones Docentes',
        description: 'Revisa, solicita ajustes, aprueba y publica las planeaciones de periodo.',
        targetSection: 'LESSON_PLANS',
        icon: ClipboardCheck,
        accentClass: 'bg-teal-50 text-teal-700',
      },
      {
        label: 'Banco de Preguntas',
        description: 'Administra preguntas institucionales reutilizables para evaluaciones en línea.',
        targetSection: 'QUESTION_BANK',
        icon: BookOpenCheck,
        accentClass: 'bg-purple-50 text-purple-700',
      },
      {
        label: 'Periodos y Ventanas ABAC',
        description: 'Controla fechas de apertura, cierre de digitación docente y nivelaciones.',
        targetSection: 'GRADING_PERIODS',
        icon: CalendarClock,
        accentClass: 'bg-blue-50 text-blue-700',
      },
      {
        label: 'Carga Académica',
        description: 'Revisa y asigna docentes, asignaturas y direcciones de grupo.',
        targetSection: 'ACADEMIC_ASSIGNMENTS',
        icon: ClipboardList,
        accentClass: 'bg-emerald-50 text-emerald-700',
      },
      {
        label: 'Coordinadores por Grupo',
        description: 'Consulta la distribución anual de grupos bajo tu coordinación.',
        targetSection: 'ACADEMIC_COORDINATORS',
        icon: UserCog,
        accentClass: 'bg-violet-50 text-violet-700',
      },
      {
        label: 'Control de Asistencia',
        description: 'Monitorea inasistencias por grupo y alertas por porcentaje máximo.',
        targetSection: 'ATTENDANCE_CONTROL',
        icon: CalendarCheck,
        accentClass: 'bg-amber-50 text-amber-700',
      },
      {
        label: 'Historial de Informes PDF',
        description: 'Consulta boletines, certificados y planillas oficiales emitidas.',
        targetSection: 'REPORTS_HISTORY',
        icon: FileSpreadsheet,
        accentClass: 'bg-sky-50 text-sky-700',
      },
    ],
    plannedWidgets: [
      {
        title: 'Avance de Digitación Docente',
        description:
          'Porcentaje de planillas completadas y docentes con notas pendientes antes del cierre del periodo.',
        sourcePhase: 'Fase Final · Dashboards por Rol',
      },
      {
        title: 'Bandeja de Planeaciones Docentes',
        description:
          'Planeaciones pedagógicas enviadas por docentes pendientes de revisión y aprobación académica.',
        sourcePhase: 'Fase 5C · INTEGRAL_5D + Planeaciones',
      },
      {
        title: 'Alertas de Riesgo y Nivelaciones',
        description:
          'Estudiantes con asignaturas reprobadas, nivelaciones pendientes y cumplimiento de ventanas.',
        sourcePhase: 'Fase Final · Dashboards por Rol',
      },
    ],
  },
  DISCIPLINE_COORDINATOR: {
    roleCode: 'DISCIPLINE_COORDINATOR',
    badge: 'Coordinación de Convivencia',
    badgeClass: 'bg-amber-100 text-amber-900',
    title: 'Dashboard de Coordinación de Convivencia',
    subtitle:
      'Espacio inicial enfocado en el seguimiento convivencial, alertas de inasistencia reiterada, prevención de deserción y atención a PQRS.',
    icon: ShieldAlert,
    quickActions: [
      {
        label: 'Control de Asistencia',
        description: 'Identifica ausentismo reiterado y gestiona justificaciones de excusas.',
        targetSection: 'ATTENDANCE_CONTROL',
        icon: CalendarCheck,
        accentClass: 'bg-amber-50 text-amber-700',
      },
      {
        label: 'Directorio de Estudiantes',
        description: 'Consulta fichas estudiantiles y datos de contacto de acudientes.',
        targetSection: 'ENROLLMENT_STUDENTS',
        icon: Contact,
        accentClass: 'bg-blue-50 text-blue-700',
      },
      {
        label: 'Buzón PQRS',
        description: 'Atiende peticiones, quejas y reclamos radicados por familias o comunidad.',
        targetSection: 'LANDING_PQRS',
        icon: MessageSquare,
        accentClass: 'bg-rose-50 text-rose-700',
      },
    ],
    plannedWidgets: [
      {
        title: 'Casos Ley 1620 (Tipo I, II y III)',
        description:
          'Resumen de anotaciones del observador, actas de seguimiento y compromisos convivenciales activos.',
        sourcePhase: 'Fase 7 · Convivencia y Observador',
      },
      {
        title: 'Alertas de Ausentismo y Deserción',
        description:
          'Estudiantes con alto porcentaje de fallas o riesgo SIMPADE en tus grupos asignados.',
        sourcePhase: 'Fase 7 · SIMPADE + Dashboards',
      },
      {
        title: 'PQRS Convivenciales Abiertas',
        description:
          'Tiempos de respuesta y radicados asignados pendientes de gestión.',
        sourcePhase: 'Fase Final · Dashboards por Rol',
      },
    ],
  },
  SECRETARY: {
    roleCode: 'SECRETARY',
    badge: 'Secretaría Académica',
    badgeClass: 'bg-sky-100 text-sky-800',
    title: 'Dashboard de Secretaría Académica',
    subtitle:
      'Espacio inicial enfocado en inscripciones, formalización de matrículas, control de requisitos SIMAT, solicitudes de acceso y expedición de certificados.',
    icon: ClipboardCheck,
    quickActions: [
      {
        label: 'Inscripciones y Solicitudes Web',
        description: 'Revisa aspirantes inscritos, aprueba solicitudes web y formaliza matrículas.',
        targetSection: 'ENROLLMENT_INSCRIPTIONS',
        icon: ClipboardCheck,
        accentClass: 'bg-sky-50 text-sky-700',
      },
      {
        label: 'Matrículas y Novedades',
        description: 'Gestiona estados de matrícula, traslados, requisitos y retiros.',
        targetSection: 'ENROLLMENT_MATRICULAS',
        icon: FileCheck2,
        accentClass: 'bg-emerald-50 text-emerald-700',
      },
      {
        label: 'Estudiantes y Acudientes',
        description: 'Consulta y actualiza información base SIMAT y vínculos familiares.',
        targetSection: 'ENROLLMENT_STUDENTS',
        icon: Users,
        accentClass: 'bg-indigo-50 text-indigo-700',
      },
      {
        label: 'Informes y Certificados PDF',
        description: 'Emite certificados de estudio, notas, fichas de matrícula y boletines.',
        targetSection: 'REPORTS_HISTORY',
        icon: FileText,
        accentClass: 'bg-violet-50 text-violet-700',
      },
      {
        label: 'Usuarios y Solicitudes',
        description: 'Aprueba solicitudes de cuentas de acudientes, docentes o personal.',
        targetSection: 'USERS',
        targetTab: 'REQUESTS',
        icon: UserCheck,
        accentClass: 'bg-amber-50 text-amber-700',
      },
    ],
    plannedWidgets: [
      {
        title: 'Bandeja de Matrícula y Requisitos',
        description:
          'Conteo en vivo de solicitudes web por revisar, documentos pendientes y cupos disponibles.',
        sourcePhase: 'Fase Final · Dashboards por Rol',
      },
      {
        title: 'Calidad de Datos SIMAT / SIMPADE',
        description:
          'Indicadores de completitud de acudientes, requisitos y exportaciones listas para MEN.',
        sourcePhase: 'Fase 7 · SIMAT / SIMPADE',
      },
      {
        title: 'Documentos Oficiales Emitidos',
        description:
          'Volumen reciente de certificados, constancias y boletines firmados con código QR.',
        sourcePhase: 'Fase Final · Dashboards por Rol',
      },
    ],
  },
  COUNSELOR: {
    roleCode: 'COUNSELOR',
    badge: 'Orientación y Psicología (PIAR)',
    badgeClass: 'bg-fuchsia-100 text-fuchsia-800',
    title: 'Dashboard de Orientación Escolar y PIAR',
    subtitle:
      'Espacio inicial enfocado en el acompañamiento psicoeducativo, ajustes razonables PIAR (Decreto 1421) y prevención temprana de deserción escolar.',
    icon: HeartHandshake,
    quickActions: [
      {
        label: 'Estudiantes',
        description: 'Consulta el listado estudiantil para seguimiento individual y PIAR.',
        targetSection: 'ENROLLMENT_STUDENTS',
        icon: Contact,
        accentClass: 'bg-fuchsia-50 text-fuchsia-700',
      },
      {
        label: 'Control de Asistencia',
        description: 'Revisa alertas tempranas de ausentismo escolar por estudiante.',
        targetSection: 'ATTENDANCE_CONTROL',
        icon: CalendarCheck,
        accentClass: 'bg-amber-50 text-amber-700',
      },
    ],
    plannedWidgets: [
      {
        title: 'Estudiantes con PIAR Activo',
        description:
          'Seguimiento por periodo de ajustes razonables Decreto 1421 y articulación con docentes.',
        sourcePhase: 'Fase 7 · Orientación PIAR Cifrada',
      },
      {
        title: 'Semáforo de Riesgo SIMPADE',
        description:
          'Alertas tempranas sociofamiliares y de ausentismo para intervención oportuna.',
        sourcePhase: 'Fase 7 · SIMPADE',
      },
      {
        title: 'Remisiones y Seguimientos Confidenciales',
        description:
          'Casos protegidos bajo cifrado AES-256-GCM con auditoría de acceso sensible.',
        sourcePhase: 'Fase 7 · Convivencia y PIAR',
      },
    ],
  },
  STUDENT: {
    roleCode: 'STUDENT',
    badge: 'Portal Estudiante',
    badgeClass: 'bg-emerald-100 text-emerald-800',
    title: 'Mi Dashboard Estudiantil',
    subtitle:
      'Vista inicial preparada para consolidar tu rendimiento por periodo, desempeños 5D, boletines PDF con código QR, asistencia y observaciones.',
    icon: GraduationCap,
    quickActions: [
      {
        label: 'Actividades y Evaluaciones en Línea',
        description:
          'Consulta tus tareas, guías descargables, entregas digitales y presenta evaluaciones con calificación automática.',
        targetSection: 'activities',
        icon: ClipboardCheck,
        accentClass: 'bg-emerald-50 text-emerald-700',
      },
      {
        label: 'Boletines y Certificados QR',
        description: 'Accede a tus boletines oficiales descargables y verificación QR.',
        targetSection: 'reports',
        icon: FileText,
        accentClass: 'bg-indigo-50 text-indigo-700',
      },
    ],
    plannedWidgets: [
      {
        title: 'Resumen Académico del Periodo',
        description:
          'Promedio acumulado, desempeños logrados y alertas de asignaturas por reforzar.',
        sourcePhase: 'Fase 8 · Portal Familias y Estudiantes',
      },
      {
        title: 'Mi Asistencia e Inasistencias',
        description:
          'Registro actualizado de puntualidad, fallas justificadas y alertas del periodo.',
        sourcePhase: 'Fase 8 · Portal Familias y Estudiantes',
      },
      {
        title: 'Boletines y Observador Escolar',
        description:
          'Descarga directa de boletines oficiales y seguimiento convivencial autorizado.',
        sourcePhase: 'Fase 7–8 · Observador y Portal',
      },
    ],
  },
  GUARDIAN: {
    roleCode: 'GUARDIAN',
    badge: 'Portal Acudiente / Familias',
    badgeClass: 'bg-teal-100 text-teal-800',
    title: 'Dashboard Familiar de Seguimiento',
    subtitle:
      'Vista inicial preparada para acompañar a tus estudiantes a cargo: avance por desempeños 5D, boletines PDF con QR, asistencia y comunicados escolares.',
    icon: Users,
    quickActions: [
      {
        label: 'Actividades y Evaluaciones',
        description:
          'Revisa las actividades, criterios SIEE, entregas y evaluaciones de tus estudiantes a cargo.',
        targetSection: 'activities',
        icon: ClipboardCheck,
        accentClass: 'bg-emerald-50 text-emerald-700',
      },
      {
        label: 'Boletines y Certificados QR',
        description: 'Descarga boletines oficiales y certificados firmados digitalmente.',
        targetSection: 'reports',
        icon: FileText,
        accentClass: 'bg-teal-50 text-teal-700',
      },
    ],
    plannedWidgets: [
      {
        title: 'Estudiantes a Cargo',
        description:
          'Selector rápido por hijo/acudido con resumen de grado, director de grupo y estado.',
        sourcePhase: 'Fase 8 · Portal Familias y Estudiantes',
      },
      {
        title: 'Progreso Académico y Asistencia',
        description:
          'Alertas tempranas de inasistencias, desempeños del periodo y citaciones.',
        sourcePhase: 'Fase 8 · Portal Familias y Estudiantes',
      },
      {
        title: 'Estado de Cartera y Comunicados',
        description:
          'Notificaciones institucionales y seguimiento de obligaciones (cuando finanzas esté activo).',
        sourcePhase: 'Fase 8–9 · Finanzas y Dashboards',
      },
    ],
  },
};

export function resolvePrimaryDashboardRole(roles: string[]): DashboardRoleKey {
  if (roles.includes('SCHOOL_ADMIN')) return 'SCHOOL_ADMIN';
  if (roles.includes('RECTOR')) return 'RECTOR';
  if (roles.includes('ACADEMIC_COORDINATOR')) return 'ACADEMIC_COORDINATOR';
  if (roles.includes('DISCIPLINE_COORDINATOR')) return 'DISCIPLINE_COORDINATOR';
  if (roles.includes('SECRETARY')) return 'SECRETARY';
  if (roles.includes('COUNSELOR')) return 'COUNSELOR';
  if (roles.includes('STUDENT')) return 'STUDENT';
  return 'GUARDIAN';
}

export function getDashboardSidebarLabel(roles: string[]): string {
  const role = resolvePrimaryDashboardRole(roles);
  switch (role) {
    case 'ACADEMIC_COORDINATOR':
      return 'Dashboard Coordinación';
    case 'DISCIPLINE_COORDINATOR':
      return 'Dashboard Convivencia';
    case 'SECRETARY':
      return 'Dashboard Secretaría';
    case 'COUNSELOR':
      return 'Dashboard Orientación';
    case 'STUDENT':
      return 'Mi Dashboard';
    case 'GUARDIAN':
      return 'Dashboard Familiar';
    default:
      return 'Dashboard';
  }
}

interface RoleDashboardPlaceholderProps {
  roleCode: Exclude<DashboardRoleKey, 'SCHOOL_ADMIN' | 'RECTOR'>;
  userFullName?: string;
  schoolName?: string;
  onNavigate?: (targetSection: string, targetTab?: string) => void;
}

export function RoleDashboardPlaceholder({
  roleCode,
  userFullName,
  schoolName,
  onNavigate,
}: RoleDashboardPlaceholderProps) {
  const spec = ROLE_DASHBOARD_SPECS[roleCode];
  const HeaderIcon = spec.icon;

  return (
    <div className="space-y-6">
      {/* Cabecera ejecutiva del rol */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-slate-50 px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <HeaderIcon className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${spec.badgeClass}`}
                  >
                    {spec.badge}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                    <Clock className="h-3 w-3" />
                    KPIs especializados programados al cierre de módulos
                  </span>
                </div>
                <h1 className="mt-1.5 text-xl font-extrabold tracking-tight text-slate-900">
                  {spec.title}
                </h1>
                <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-600">
                  {spec.subtitle}
                </p>
                {(userFullName || schoolName) && (
                  <p className="mt-1.5 text-[11px] font-medium text-slate-400">
                    {[userFullName, schoolName].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Accesos directos operativos ya activos para este rol */}
        {spec.quickActions.length > 0 && (
          <div className="p-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Accesos Directos Disponibles para este Rol
              </h2>
              <span className="text-[11px] font-semibold text-slate-400">
                {spec.quickActions.length}{' '}
                {spec.quickActions.length === 1 ? 'módulo activo' : 'módulos activos'}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {spec.quickActions.map((act) => {
                const ActIcon = act.icon;
                return (
                  <button
                    key={`${act.targetSection}:${act.targetTab ?? ''}`}
                    type="button"
                    onClick={() => onNavigate?.(act.targetSection, act.targetTab)}
                    className="group flex items-start gap-3 rounded-xl border border-slate-200/90 bg-slate-50/40 p-4 text-left transition hover:border-slate-300 hover:bg-white hover:shadow-sm"
                  >
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${act.accentClass}`}
                    >
                      <ActIcon className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 group-hover:text-indigo-700">
                        {act.label}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                        {act.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Tarjeta de arquitectura preparada: indicadores programados para fase final */}
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Indicadores y Tableros Programados para este Dashboard
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
            <BookOpenCheck className="h-3 w-3" />
            Consolidación final de Dashboards por Rol
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          La estructura inicial ya está conectada por rol. Los indicadores en tiempo real se
          implementarán al finalizar los módulos operativos para consolidar datos reales de toda la
          plataforma:
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {spec.plannedWidgets.map((w) => (
            <div
              key={w.title}
              className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4"
            >
              <span className="inline-flex rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                {w.sourcePhase}
              </span>
              <h3 className="mt-2 text-xs font-bold text-slate-900">{w.title}</h3>
              <p className="mt-1 text-[11px] leading-snug text-slate-500">{w.description}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface RoleDashboardDispatcherProps {
  token: string;
  roles: string[];
  userFullName?: string;
  schoolName?: string;
  onNavigate: (targetSection: string, targetTab?: string) => void;
}

/**
 * Despachador central de Dashboard inicial por rol.
 * - SCHOOL_ADMIN y RECTOR utilizan el Panel Ejecutivo Institucional completo.
 * - COORDINADORES, SECRETARÍA y ORIENTACIÓN tienen su propia ranura dedicada lista
 *   para reemplazar por dashboards especializados al concluir los módulos operativos.
 */
export function RoleDashboardDispatcher({
  token,
  roles,
  userFullName,
  schoolName,
  onNavigate,
}: RoleDashboardDispatcherProps) {
  const primaryRole = resolvePrimaryDashboardRole(roles);

  if (primaryRole === 'SCHOOL_ADMIN' || primaryRole === 'RECTOR') {
    return <SchoolExecutiveDashboard token={token} onNavigate={onNavigate} />;
  }

  return (
    <RoleDashboardPlaceholder
      roleCode={primaryRole}
      userFullName={userFullName}
      schoolName={schoolName}
      onNavigate={onNavigate}
    />
  );
}
