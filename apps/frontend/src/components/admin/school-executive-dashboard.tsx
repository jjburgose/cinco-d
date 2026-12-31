'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  BookOpen,
  Building2,
  Bus,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Contact,
  ExternalLink,
  FileCheck2,
  Globe,
  GraduationCap,
  HeartPulse,
  Inbox,
  LayoutDashboard,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Utensils,
} from 'lucide-react';
import {
  getAcademicYearStatusLabel,
  resolveAcademicYearStatus,
  type AcademicYearStatusCode,
} from '@cincod/shared-types';
import { formatAcademicGroupLabel } from '@cincod/shared-validation';
import { DataTable } from '@/components/ui/data-table';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { SearchableSelect } from '@/components/ui/searchable-select';

interface DashboardYearRef {
  id: string;
  yearCode: number;
  name: string;
  status?: AcademicYearStatusCode;
  startsAt: string;
  endsAt: string;
  isCurrent: boolean;
  isClosed: boolean;
}

interface DashboardAdmissionsSummary {
  enabled: boolean;
  publicRegistrationModuleEnabled: boolean;
  allowPublicRegistration: boolean;
  window: {
    isOpen: boolean;
    status: 'OPEN' | 'DISABLED' | 'NOT_OPEN_YET' | 'CLOSED';
    opensAt: string | null;
    closesAt: string | null;
    reasonMessage: string | null;
  };
  allowCurrentYearTransfers: boolean;
  requireEmailOtp: boolean;
  quotaDisplayMode: string;
  targetYear: {
    id: string;
    yearCode: number;
    name: string;
    status: AcademicYearStatusCode;
  } | null;
  hasDedicatedInscriptionYear: boolean;
  pendingWebRequests: number;
  waitlistedWebRequests: number;
  inscritoTotal: number;
  inscritoNew: number;
  inscritoReturning: number;
  matriculadoTotal: number;
  cancelledTotal: number;
  conversionPct: number;
  inscritoWithoutGuardian: number;
  inscritoWithPendingRequirements: number;
  targetYearCapacity: number;
  targetYearEnrolled: number;
  targetYearAvailableSeats: number;
}

interface DashboardCampusRow {
  id: string;
  code: string;
  name: string;
  isMain: boolean;
  isActive: boolean;
  zoneType: string;
  coordinatorName: string | null;
  groupsCount: number;
  maxCapacity: number;
  enrolledCount: number;
  availableSeats: number;
  occupancyPct: number;
  withdrawnCount: number;
  highRiskCount: number;
  teachersAssignedCount: number;
}

export interface ExecutiveDashboardData {
  context: {
    schoolName: string;
    shortName: string;
    normativePresetCode: string;
    calendarType: string;
    selectedYear: DashboardYearRef | null;
    availableYears: DashboardYearRef[];
    availableCampuses: Array<{ id: string; code: string; name: string; isMain: boolean }>;
    selectedCampusId: string | null;
    generatedAt: string;
  };
  kpis: {
    enrolledActive: number;
    enrolledInscrito: number;
    enrolledTotalOccupying: number;
    promotedOrGraduated: number;
    withdrawnCount: number;
    dropoutRatePct: number;
    topWithdrawalCause: {
      simpadeCode: string;
      category: string;
      name: string;
      count: number;
    } | null;
    totalCapacity: number;
    availableSeats: number;
    occupancyPct: number;
    activeGroupsCount: number;
    activeCampusesCount: number;
    totalCampusesCount: number;
    campusesWithGroupsCount: number;
    mainCampus: { id: string; code: string; name: string } | null;
    activeTeachersCount: number;
    teachersWithLoadInScope: number;
    totalTeacherWeeklyHours: number;
    studentTeacherRatio: number;
    totalStudentsDirectory: number;
    piarEnrolledCount: number;
    totalPiarDirectoryCount: number;
    paeBeneficiariesCount: number;
    transportBeneficiariesCount: number;
    simpadeRisk: {
      low: number;
      medium: number;
      high: number;
      critical: number;
      highAndCritical: number;
    };
    pendingOperations: {
      openPqrs: number;
      pendingRegistrations: number;
      totalPending: number;
    };
  };
  charts: {
    byEducationLevel: Array<{
      level: string;
      label: string;
      groupsCount: number;
      capacity: number;
      enrolled: number;
      available: number;
      occupancyPct: number;
    }>;
    withdrawalsByCategory: Array<{
      category: string;
      count: number;
      pct: number;
      causes: Array<{ simpadeCode: string; name: string; count: number }>;
    }>;
    enrollmentsBySex: {
      M: number;
      F: number;
      INTERSEX: number;
      UNSPECIFIED: number;
    };
  };
  health: {
    simatEnabled: boolean;
    avgSimatCompletenessPct: number;
    studentsIncompleteSimatCount: number;
    studentsWithoutGuardianCount: number;
    enrollmentsWithPendingRequirementsCount: number;
    groupsWithoutHomeroomCount: number;
    unassignedCurriculumCount: number;
    groupsNearCapacity: Array<{
      id: string;
      code: string;
      name: string | null;
      gradeName: string;
      campusName: string;
      shiftName: string;
      enrolledCount: number;
      maxCapacity: number;
      availableSeats: number;
      occupancyPct: number;
    }>;
  };
  admissions?: DashboardAdmissionsSummary;
  recentActivity: {
    recentEnrollments: Array<{
      id: string;
      enrollmentCode: string;
      studentName: string;
      groupName: string;
      gradeName: string;
      campusName: string;
      status: string;
      riskLevel: string;
      enrolledAt: string;
      withdrawnAt: string | null;
      withdrawalCauseName: string | null;
    }>;
    highRiskAlerts: Array<{
      id: string;
      enrollmentCode: string;
      studentName: string;
      groupName: string;
      campusName: string;
      riskLevel: string;
      riskScore: number;
    }>;
  };
  campusSummary: DashboardCampusRow[];
}

interface SchoolExecutiveDashboardProps {
  token: string;
  onNavigate: (section: string, tab?: string) => void;
}

const DONUT_COLORS = ['#DC2626', '#EA580C', '#D97706', '#2563EB', '#7C3AED', '#0F766E'];

const STATUS_BADGE: Record<string, string> = {
  INSCRITO: 'bg-blue-100 text-blue-800',
  MATRICULADO: 'bg-emerald-100 text-emerald-800',
  PROMOVIDO: 'bg-teal-100 text-teal-800',
  REPROBADO: 'bg-rose-100 text-rose-800',
  RETIRADO: 'bg-red-100 text-red-800',
  GRADUADO: 'bg-purple-100 text-purple-800',
  SANCIONADO: 'bg-orange-100 text-orange-800',
  CANCELADO: 'bg-slate-200 text-slate-700',
};

const RISK_BADGE: Record<string, string> = {
  LOW: 'bg-emerald-100 text-emerald-800',
  MEDIUM: 'bg-amber-100 text-amber-800',
  HIGH: 'bg-orange-100 text-orange-800',
  CRITICAL: 'bg-red-100 text-red-800',
};

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('es-CO', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function SchoolExecutiveDashboard({ token, onNavigate }: SchoolExecutiveDashboardProps) {
  const toast = useToast();
  const [data, setData] = useState<ExecutiveDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedCampusId, setSelectedCampusId] = useState('');

  const loadDashboard = useCallback(
    async (yearId?: string, campusId?: string, showToastOnRefresh = false) => {
      try {
        const params = new URLSearchParams();
        if (yearId) params.set('academicYearId', yearId);
        if (campusId) params.set('campusId', campusId);
        const query = params.toString() ? `?${params.toString()}` : '';
        const res = await apiFetch<ExecutiveDashboardData>(`/api/admin/dashboard${query}`, {
          token,
        });
        setData(res);
        if (!yearId && res.context.selectedYear) {
          setSelectedYearId(res.context.selectedYear.id);
        }
        if (showToastOnRefresh) {
          toast.info('Indicadores actualizados', 'Datos sincronizados en tiempo real.');
        }
      } catch (err) {
        toast.error(
          'Error cargando panel ejecutivo',
          err instanceof Error ? err.message : 'Verifica tu conexión.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, toast],
  );

  useEffect(() => {
    void loadDashboard(selectedYearId || undefined, selectedCampusId || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, selectedYearId, selectedCampusId]);

  if (loading || !data) {
    return (
      <div className="flex min-h-[380px] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-10 shadow-sm">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        <p className="text-xs font-medium text-slate-500">Calculando indicadores institucionales...</p>
      </div>
    );
  }

  const { context, kpis, charts, health, admissions, recentActivity, campusSummary } = data;
  const selectedYearStatus = context.selectedYear
    ? resolveAcademicYearStatus(context.selectedYear)
    : null;
  const admissionsEnabled = Boolean(admissions?.enabled);
  const admissionsPortalBadge = !admissions
    ? null
    : !admissions.allowPublicRegistration || !admissions.publicRegistrationModuleEnabled
      ? {
          cls: 'border-slate-300 bg-slate-100 text-slate-700',
          label: 'Portal web apagado',
        }
      : admissions.window.status === 'OPEN'
        ? {
            cls: 'border-emerald-200 bg-emerald-50 text-emerald-800',
            label: 'Convocatoria ABIERTA',
          }
        : admissions.window.status === 'NOT_OPEN_YET'
          ? {
              cls: 'border-blue-200 bg-blue-50 text-blue-800',
              label: 'Programada',
            }
          : admissions.window.status === 'CLOSED'
            ? {
                cls: 'border-amber-200 bg-amber-50 text-amber-900',
                label: 'Cerrada por fecha',
              }
            : {
                cls: 'border-rose-200 bg-rose-50 text-rose-800',
                label: 'Pausada manualmente',
              };
  const totalRiskEval =
    kpis.simpadeRisk.low +
    kpis.simpadeRisk.medium +
    kpis.simpadeRisk.high +
    kpis.simpadeRisk.critical;

  // Geometría SVG para el gráfico Donut de causas de retiro SIMPADE
  const donutRadius = 46;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let donutOffsetAccumulator = 0;
  const donutSegments = charts.withdrawalsByCategory.map((item, idx) => {
    const length =
      kpis.withdrawnCount > 0 ? (item.count / kpis.withdrawnCount) * donutCircumference : 0;
    const offset = donutOffsetAccumulator;
    donutOffsetAccumulator += length;
    return {
      ...item,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
      strokeDasharray: `${length} ${donutCircumference - length}`,
      strokeDashoffset: -offset,
    };
  });

  const needsInitialSetup =
    context.availableYears.length === 0 || kpis.activeGroupsCount === 0;

  return (
    <div className="space-y-6">
      {/* 1. CABECERA EJECUTIVA + FILTROS GLOBALES + ACCIONES RÁPIDAS */}
      <section
        data-tour="dashboard-header"
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <div
          className="h-1.5 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--brand-primary), var(--brand-secondary), var(--brand-accent))',
          }}
        />
        <div className="flex flex-col gap-4 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                Panel Ejecutivo 5D
              </span>
              {context.selectedYear && selectedYearStatus ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    selectedYearStatus === 'FINALIZADO'
                      ? 'bg-slate-200 text-slate-700'
                      : selectedYearStatus === 'INSCRIPCION'
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  <Calendar className="h-3 w-3" />
                  {context.selectedYear.name} ({getAcademicYearStatusLabel(selectedYearStatus)})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  <AlertTriangle className="h-3 w-3" />
                  Sin Año Lectivo creado
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                {context.normativePresetCode}
              </span>
            </div>
            <h1 className="mt-2 text-xl font-extrabold tracking-tight text-slate-900">
              {context.schoolName}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Visión consolidada en tiempo real de matrícula, cupos, retiros SIMPADE, planta docente y preparación SIMAT.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Año Lectivo
              </label>
              <SearchableSelect
                value={selectedYearId}
                onChange={(e) => setSelectedYearId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                {context.availableYears.length === 0 ? (
                  <option value="">Sin años registrados</option>
                ) : (
                  context.availableYears.map((y) => {
                    const yStatus = resolveAcademicYearStatus(y);
                    return (
                      <option key={y.id} value={y.id}>
                        {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(yStatus)})
                      </option>
                    );
                  })
                )}
              </SearchableSelect>
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Sede Educativa
              </label>
              <SearchableSelect
                value={selectedCampusId}
                onChange={(e) => setSelectedCampusId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                <option value="">Todas las sedes ({context.availableCampuses.length})</option>
                {context.availableCampuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code}) {c.isMain ? '★' : ''}
                  </option>
                ))}
              </SearchableSelect>
            </div>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => {
                setRefreshing(true);
                void loadDashboard(selectedYearId || undefined, selectedCampusId || undefined, true);
              }}
              title="Actualizar indicadores"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Actualizar
            </button>

            {admissionsEnabled && (
              <button
                type="button"
                onClick={() => onNavigate('ENROLLMENT_INSCRIPTIONS')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 shadow-xs transition hover:bg-blue-100"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                Inscripciones
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate('ENROLLMENT_MATRICULAS')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Matricular
            </button>
          </div>
        </div>
      </section>

      {/* BANNER DE PUESTA EN MARCHA (SOLO SI AÚN NO HAY AÑO O GRUPOS) */}
      {needsInitialSetup && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950">
          <div className="flex items-start gap-3">
            <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
            <div>
              <p className="font-bold">Completa la apertura académica del año lectivo</p>
              <p className="mt-0.5 text-blue-900/80">
                {context.availableYears.length === 0
                  ? 'Crea el Año Lectivo vigente y abre los primeros grupos para comenzar a registrar matrículas y ver analíticas completas.'
                  : 'Ya tienes el año lectivo creado. Abre grupos académicos en tus sedes para habilitar matrículas con control de cupos.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {context.availableYears.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigate('ACADEMIC_YEARS')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 font-semibold text-white hover:bg-blue-800"
              >
                <Calendar className="h-3.5 w-3.5" />
                Crear Año Lectivo
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('ACADEMIC_GROUPS')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-1.5 font-semibold text-blue-900 hover:bg-blue-100"
            >
              <Users className="h-3.5 w-3.5" />
              Configurar Grupos
            </button>
          </div>
        </section>
      )}

      {/* 1.5 FRANJA EJECUTIVA DE INSCRIPCIONES Y CONVOCATORIA WEB (SOLO SI EL MÓDULO admissions ESTÁ ACTIVO) */}
      {admissionsEnabled && admissions && (
        <section
          data-tour="dashboard-admissions"
          className="space-y-4 rounded-2xl border border-blue-200/80 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Globe className="h-4 w-4 text-blue-700" />
                  Inscripciones y Convocatoria Web
                </span>
                {admissions.targetYear && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      admissions.targetYear.status === 'INSCRIPCION'
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    <Calendar className="h-3 w-3" />
                    {admissions.targetYear.name} ({getAcademicYearStatusLabel(admissions.targetYear.status)})
                  </span>
                )}
                {admissionsPortalBadge && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${admissionsPortalBadge.cls}`}
                  >
                    {admissionsPortalBadge.label}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {admissions.hasDedicatedInscriptionYear
                  ? 'Seguimiento en tiempo real del proceso de admisiones para el año en inscripción (independiente del año vigente consultado abajo).'
                  : 'Seguimiento del proceso de inscripciones sobre el año activo. Cuando abras el próximo año en estado Inscripción, aparecerá aquí automáticamente.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/inscripciones"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Portal /inscripciones
              </a>
              <button
                type="button"
                onClick={() => onNavigate('ACADEMIC_PUBLIC_ADMISSIONS')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Configurar Web
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {/* Solicitudes Web pendientes */}
            <button
              type="button"
              onClick={() => onNavigate('ENROLLMENT_INSCRIPTIONS', 'WEB_REQUESTS')}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-blue-300 hover:bg-white"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Solicitudes Web
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-slate-900">
                      {admissions.pendingWebRequests}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        admissions.pendingWebRequests > 0
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {admissions.pendingWebRequests > 0 ? 'Por revisar' : 'Al día'}
                    </span>
                  </div>
                </div>
                <Globe className="h-5 w-5 shrink-0 text-blue-600" />
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px]">
                <span className="text-slate-600">
                  {admissions.waitlistedWebRequests > 0
                    ? `${admissions.waitlistedWebRequests} en lista de espera`
                    : 'Radicadas desde el portal'}
                </span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-blue-700 group-hover:underline">
                  Revisar
                  <ArrowUpRight className="h-3 w-3" />
                </span>
              </div>
            </button>

            {/* Inscritos por formalizar */}
            <button
              type="button"
              onClick={() => onNavigate('ENROLLMENT_INSCRIPTIONS', 'LIST')}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-blue-300 hover:bg-white"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Inscritos por Formalizar
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-slate-900">
                      {admissions.inscritoTotal}
                    </span>
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                      {admissions.inscritoNew} nuevos · {admissions.inscritoReturning} ant.
                    </span>
                  </div>
                </div>
                <ClipboardCheck className="h-5 w-5 shrink-0 text-indigo-600" />
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px]">
                <span className="text-slate-600">
                  {admissions.cancelledTotal > 0
                    ? `${admissions.cancelledTotal} cancelada(s) en el año`
                    : 'Listos para matricular en 1 clic'}
                </span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-blue-700 group-hover:underline">
                  Bandeja
                  <ArrowUpRight className="h-3 w-3" />
                </span>
              </div>
            </button>

            {/* Formalizados y conversión */}
            <button
              type="button"
              onClick={() => onNavigate('ENROLLMENT_INSCRIPTIONS', 'BULK_ENROLL')}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-emerald-300 hover:bg-white"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Formalizados ({admissions.targetYear?.yearCode ?? 'Año'})
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-slate-900">
                      {admissions.matriculadoTotal}
                    </span>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                      {admissions.conversionPct}% conversión
                    </span>
                  </div>
                </div>
                <FileCheck2 className="h-5 w-5 shrink-0 text-emerald-600" />
              </div>
              <div className="mt-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-600">
                    {admissions.targetYearAvailableSeats} cupos disp. de {admissions.targetYearCapacity}
                  </span>
                  <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 group-hover:underline">
                    Masiva
                    <ArrowUpRight className="h-3 w-3" />
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all"
                    style={{ width: `${Math.min(100, admissions.conversionPct)}%` }}
                  />
                </div>
              </div>
            </button>

            {/* Pendientes de requisitos / acudiente en inscritos */}
            <button
              type="button"
              onClick={() => onNavigate('ENROLLMENT_INSCRIPTIONS', 'LIST')}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-amber-300 hover:bg-white"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Alertas de Cierre
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-slate-900">
                      {admissions.inscritoWithPendingRequirements}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-600">
                      con requisitos pend.
                    </span>
                  </div>
                </div>
                <AlertTriangle
                  className={`h-5 w-5 shrink-0 ${
                    admissions.inscritoWithPendingRequirements > 0 ||
                    admissions.inscritoWithoutGuardian > 0
                      ? 'text-amber-600'
                      : 'text-emerald-600'
                  }`}
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px]">
                <span className="text-slate-600">
                  <strong>{admissions.inscritoWithoutGuardian}</strong> inscrito(s) sin acudiente
                </span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-amber-800 group-hover:underline">
                  Revisar
                  <ArrowUpRight className="h-3 w-3" />
                </span>
              </div>
            </button>
          </div>
        </section>
      )}

      {/* 2. FILA DE 6 TARJETAS KPI EJECUTIVAS (CLICKABLES A CADA MÓDULO) */}
      <section data-tour="dashboard-kpis" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {/* KPI 1: Matrícula Total Activa */}
        <button
          type="button"
          onClick={() => onNavigate('ENROLLMENT_MATRICULAS')}
          className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Matrícula Total Activa
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900">
                  {kpis.enrolledTotalOccupying}
                </span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                  {kpis.enrolledActive} matric.
                </span>
                {kpis.enrolledInscrito > 0 && (
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                    +{kpis.enrolledInscrito} inscr.
                  </span>
                )}
              </div>
            </div>
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <FileCheck2 className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-600">
                Ocupación: <strong>{kpis.occupancyPct}%</strong> ({kpis.availableSeats} cupos disp.)
              </span>
              <span className="inline-flex items-center gap-0.5 font-semibold text-blue-700 group-hover:underline">
                Ver matrículas
                <ArrowUpRight className="h-3 w-3" />
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, kpis.occupancyPct)}%`,
                  backgroundColor:
                    kpis.occupancyPct >= 95
                      ? '#DC2626'
                      : kpis.occupancyPct >= 85
                        ? '#D97706'
                        : 'var(--brand-primary)',
                }}
              />
            </div>
          </div>
        </button>

        {/* KPI 2: Retiros Estudiantiles (SIMPADE) */}
        <button
          type="button"
          onClick={() => onNavigate('ENROLLMENT_MATRICULAS')}
          className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-red-300 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Retiros Estudiantiles (SIMPADE)
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900">
                  {kpis.withdrawnCount}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    kpis.dropoutRatePct >= 10
                      ? 'bg-red-100 text-red-800'
                      : kpis.dropoutRatePct > 0
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {kpis.dropoutRatePct}% tasa retiro
                </span>
              </div>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white shadow-sm">
              <UserMinus className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between text-[11px]">
            <span className="truncate text-slate-600">
              {kpis.topWithdrawalCause
                ? `Principal: ${kpis.topWithdrawalCause.category} (${kpis.topWithdrawalCause.count})`
                : 'Sin retiros registrados en el periodo'}
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-red-700 group-hover:underline">
              Revisar
              <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
        </button>

        {/* KPI 3: Sedes Activas */}
        <button
          type="button"
          onClick={() => onNavigate('CAMPUSES')}
          className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-teal-300 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Sedes Educativas Activas
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900">
                  {kpis.activeCampusesCount}
                </span>
                <span className="text-xs font-medium text-slate-500">
                  de {kpis.totalCampusesCount} registradas · {kpis.activeGroupsCount} grupos
                </span>
              </div>
            </div>
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
              style={{ backgroundColor: 'var(--brand-secondary)' }}
            >
              <Building2 className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1 truncate text-slate-600">
              <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" />
              {kpis.mainCampus ? kpis.mainCampus.name : 'Sin sede principal'}
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-teal-700 group-hover:underline">
              Sedes
              <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
        </button>

        {/* KPI 4: Planta Docente y Carga */}
        <button
          type="button"
          onClick={() => onNavigate('ACADEMIC_TEACHERS')}
          className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-indigo-300 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Planta Docente Activa
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900">
                  {kpis.activeTeachersCount}
                </span>
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                  {kpis.totalTeacherWeeklyHours} h/sem
                </span>
              </div>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <UserCheck className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between text-[11px]">
            <span className="text-slate-600">
              Relación: <strong>{kpis.studentTeacherRatio}</strong> est./docente ·{' '}
              {kpis.teachersWithLoadInScope} con carga
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-indigo-700 group-hover:underline">
              Carga
              <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
        </button>

        {/* KPI 5: Alertas Preventivas SIMPADE e Inclusión */}
        <button
          type="button"
          onClick={() => onNavigate('ENROLLMENT_MATRICULAS')}
          className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-amber-300 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Alertas SIMPADE e Inclusión
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900">
                  {kpis.simpadeRisk.highAndCritical}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    kpis.simpadeRisk.critical > 0
                      ? 'bg-red-100 text-red-800'
                      : kpis.simpadeRisk.high > 0
                        ? 'bg-orange-100 text-orange-800'
                        : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {kpis.simpadeRisk.critical} crít. / {kpis.simpadeRisk.high} alto
                </span>
              </div>
            </div>
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
              style={{ backgroundColor: 'var(--brand-accent)' }}
            >
              <ShieldAlert className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1 text-slate-600">
              <HeartPulse className="h-3.5 w-3.5 text-purple-600" />
              <strong>{kpis.piarEnrolledCount}</strong> activos con PIAR ({kpis.totalPiarDirectoryCount} dir.)
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-amber-800 group-hover:underline">
              Seguimiento
              <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
        </button>

        {/* KPI 6: Gestión Pendiente (PQRS + Solicitudes) */}
        <button
          type="button"
          onClick={() =>
            kpis.pendingOperations.pendingRegistrations > 0
              ? admissionsEnabled
                ? onNavigate('ENROLLMENT_INSCRIPTIONS', 'WEB_REQUESTS')
                : onNavigate('USERS', 'REQUESTS')
              : onNavigate('LANDING_PQRS')
          }
          className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-slate-400 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Pendientes de Gestión
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900">
                  {kpis.pendingOperations.totalPending}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    kpis.pendingOperations.totalPending > 0
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {kpis.pendingOperations.totalPending > 0 ? 'Requiere atención' : 'Al día'}
                </span>
              </div>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <Inbox className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between text-[11px]">
            <span className="text-slate-600">
              <strong>{kpis.pendingOperations.openPqrs}</strong> PQRS abiertas ·{' '}
              <strong>{kpis.pendingOperations.pendingRegistrations}</strong>{' '}
              {admissionsEnabled ? 'solicitudes web' : 'solicitudes registro'}
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-slate-800 group-hover:underline">
              {kpis.pendingOperations.pendingRegistrations > 0 && admissionsEnabled
                ? 'Solicitudes Web'
                : 'Bandejas'}
              <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
        </button>
      </section>

      {/* 3. FILA ANALÍTICA: OCUPACIÓN POR NIVEL + RETIROS Y SEMÁFORO SIMPADE */}
      <section data-tour="dashboard-charts" className="grid gap-6 lg:grid-cols-12">
        {/* Gráfico A (7 cols): Matrícula vs Cupo por Nivel Educativo */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <GraduationCap className="h-4 w-4 text-blue-700" />
                  Matrícula vs. Capacidad por Nivel Educativo
                </h2>
                <p className="text-xs text-slate-500">
                  Distribución real de estudiantes matriculados frente a cupos habilitados en{' '}
                  {context.selectedYear?.name ?? 'el año seleccionado'}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('ACADEMIC_GROUPS')}
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                Administrar grupos →
              </button>
            </div>

            {charts.byEducationLevel.length === 0 ? (
              <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-10 text-center">
                <Users className="h-8 w-8 text-slate-300" />
                <p className="mt-2 text-xs font-semibold text-slate-600">
                  No hay grupos abiertos para este filtro
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Crea grupos en Estructura y Grupos para visualizar la ocupación por nivel.
                </p>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                {charts.byEducationLevel.map((row) => (
                  <div key={row.level} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{row.label}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {row.groupsCount} grp
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="font-bold text-slate-900">
                          {row.enrolled} / {row.capacity}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-sans text-[10px] font-bold ${
                            row.occupancyPct >= 95
                              ? 'bg-red-100 text-red-800'
                              : row.occupancyPct >= 85
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {row.occupancyPct}%
                        </span>
                      </div>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, row.occupancyPct)}%`,
                          backgroundColor:
                            row.occupancyPct >= 95
                              ? '#DC2626'
                              : row.occupancyPct >= 85
                                ? '#D97706'
                                : 'var(--brand-primary)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Barra demográfica y permanencia (PAE / Transporte / Sexo) */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1 font-semibold ring-1 ring-slate-200">
                <Utensils className="h-3.5 w-3.5 text-emerald-600" />
                PAE: {kpis.paeBeneficiariesCount}
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1 font-semibold ring-1 ring-slate-200">
                <Bus className="h-3.5 w-3.5 text-blue-600" />
                Transporte: {kpis.transportBeneficiariesCount}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono">
              <span>F: {charts.enrollmentsBySex.F}</span>
              <span>·</span>
              <span>M: {charts.enrollmentsBySex.M}</span>
              {charts.enrollmentsBySex.UNSPECIFIED + charts.enrollmentsBySex.INTERSEX > 0 && (
                <>
                  <span>·</span>
                  <span>
                    Otros: {charts.enrollmentsBySex.UNSPECIFIED + charts.enrollmentsBySex.INTERSEX}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Gráfico B (5 cols): Retiros SIMPADE (Donut SVG) + Semáforo de Riesgo */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              Retiros y Riesgo de Deserción (SIMPADE)
            </h2>
            <p className="text-xs text-slate-500">
              Causas oficiales de retiro y distribución preventiva de matrícula activa.
            </p>

            {kpis.withdrawnCount === 0 ? (
              <div className="mt-5 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                <ShieldCheck className="h-9 w-9 shrink-0 text-emerald-600" />
                <div>
                  <p className="font-bold">0% de retiros estudiantiles en este periodo</p>
                  <p className="mt-0.5 text-emerald-800/80">
                    No se han registrado retiros tipificados SIMPADE para el filtro actual.
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-5 flex flex-col items-center gap-4 sm:flex-row">
                <div className="relative h-32 w-32 shrink-0">
                  <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                    <circle
                      cx="60"
                      cy="60"
                      r={donutRadius}
                      fill="none"
                      stroke="#F1F5F9"
                      strokeWidth="16"
                    />
                    {donutSegments.map((seg) => (
                      <circle
                        key={seg.category}
                        cx="60"
                        cy="60"
                        r={donutRadius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="16"
                        strokeDasharray={seg.strokeDasharray}
                        strokeDashoffset={seg.strokeDashoffset}
                      />
                    ))}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-lg font-extrabold text-slate-900">
                      {kpis.withdrawnCount}
                    </span>
                    <span className="text-[10px] font-semibold uppercase text-slate-500">
                      Retiros
                    </span>
                  </div>
                </div>

                <div className="min-w-0 flex-1 space-y-2 text-xs">
                  {donutSegments.map((seg) => (
                    <div key={seg.category} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: seg.color }}
                        />
                        <span className="truncate font-medium text-slate-700">{seg.category}</span>
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {seg.count} ({seg.pct}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Semáforo segmentado de riesgo SIMPADE */}
          <div className="mt-6 space-y-2 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Semáforo de Riesgo (Activos)</span>
              <span className="font-mono text-[11px] text-slate-500">
                {totalRiskEval} evaluados
              </span>
            </div>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
              {totalRiskEval > 0 && (
                <>
                  <div
                    className="bg-emerald-500"
                    style={{ width: `${(kpis.simpadeRisk.low / totalRiskEval) * 100}%` }}
                    title={`Bajo: ${kpis.simpadeRisk.low}`}
                  />
                  <div
                    className="bg-amber-400"
                    style={{ width: `${(kpis.simpadeRisk.medium / totalRiskEval) * 100}%` }}
                    title={`Medio: ${kpis.simpadeRisk.medium}`}
                  />
                  <div
                    className="bg-orange-500"
                    style={{ width: `${(kpis.simpadeRisk.high / totalRiskEval) * 100}%` }}
                    title={`Alto: ${kpis.simpadeRisk.high}`}
                  />
                  <div
                    className="bg-red-600"
                    style={{ width: `${(kpis.simpadeRisk.critical / totalRiskEval) * 100}%` }}
                    title={`Crítico: ${kpis.simpadeRisk.critical}`}
                  />
                </>
              )}
            </div>
            <div className="grid grid-cols-4 gap-1 text-center text-[10px] font-semibold">
              <span className="rounded bg-emerald-50 py-0.5 text-emerald-800">
                Bajo: {kpis.simpadeRisk.low}
              </span>
              <span className="rounded bg-amber-50 py-0.5 text-amber-800">
                Medio: {kpis.simpadeRisk.medium}
              </span>
              <span className="rounded bg-orange-50 py-0.5 text-orange-800">
                Alto: {kpis.simpadeRisk.high}
              </span>
              <span className="rounded bg-red-50 py-0.5 text-red-800">
                Crít.: {kpis.simpadeRisk.critical}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 4. FILA DE SALUD DE DATOS SIMAT + ACTIVIDAD RECIENTE Y ALERTAS */}
      <section data-tour="dashboard-health" className="grid gap-6 lg:grid-cols-12">
        {/* Salud Académica y SIMAT (6 cols) */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Salud Operativa y Preparación SIMAT
              </h2>
              <p className="text-xs text-slate-500">
                Calidad de fichas estudiantiles, dirección de grupo y cobertura de carga docente.
              </p>
            </div>
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-mono text-xs font-extrabold text-emerald-800">
              {health.avgSimatCompletenessPct}% SIMAT
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onNavigate('ENROLLMENT_STUDENTS')}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition hover:border-blue-300"
            >
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <Contact className="h-3.5 w-3.5 text-blue-600" />
                Fichas SIMAT &lt; 80%
              </p>
              <p className="mt-1 text-xl font-extrabold text-slate-900">
                {health.studentsIncompleteSimatCount}
              </p>
              <p className="text-[11px] text-slate-500">
                {health.studentsWithoutGuardianCount} sin acudiente vinculado
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('ENROLLMENT_MATRICULAS')}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition hover:border-amber-300"
            >
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <ClipboardCheck className="h-3.5 w-3.5 text-amber-600" />
                Requisitos Pendientes
              </p>
              <p className="mt-1 text-xl font-extrabold text-slate-900">
                {health.enrollmentsWithPendingRequirementsCount ?? 0}
              </p>
              <p className="text-[11px] text-slate-500">
                en matrículas/inscritos del año
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('ACADEMIC_ASSIGNMENTS')}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition hover:border-blue-300"
            >
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <ClipboardList className="h-3.5 w-3.5 text-indigo-600" />
                Cobertura Académica
              </p>
              <p className="mt-1 text-xl font-extrabold text-slate-900">
                {health.unassignedCurriculumCount}
              </p>
              <p className="text-[11px] text-slate-500">
                sin docente · {health.groupsWithoutHomeroomCount} grp sin director
              </p>
            </button>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold text-slate-700">
              Grupos con mayor ocupación de cupo
            </p>
            {health.groupsNearCapacity.length === 0 ? (
              <p className="text-xs text-slate-400">Aún no hay grupos activos en este año.</p>
            ) : (
              <div className="space-y-2">
                {health.groupsNearCapacity.map((grp) => (
                  <div
                    key={grp.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {formatAcademicGroupLabel({
                          code: grp.code,
                          name: grp.name,
                          gradeName: grp.gradeName,
                        })}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {grp.campusName} · {grp.shiftName}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono font-bold text-slate-900">
                        {grp.enrolledCount}/{grp.maxCapacity}
                      </p>
                      <span
                        className={`text-[10px] font-bold ${
                          grp.occupancyPct >= 95
                            ? 'text-red-700'
                            : grp.occupancyPct >= 85
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {grp.occupancyPct}% ({grp.availableSeats} disp.)
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Alertas Prioritarias y Actividad Reciente (6 cols) */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <BellRing className="h-4 w-4 text-amber-600" />
                Atención Prioritaria y Movimientos Recientes
              </h2>
              <p className="text-xs text-slate-500">
                Casos de riesgo SIMPADE Alto/Crítico y últimas novedades de matrícula.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('ENROLLMENT_MATRICULAS')}
              className="text-xs font-semibold text-blue-700 hover:underline"
            >
              Ver todo →
            </button>
          </div>

          {recentActivity.highRiskAlerts.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-orange-200 bg-orange-50/60 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-orange-900">
                Estudiantes en Riesgo SIMPADE Alto / Crítico
              </p>
              {recentActivity.highRiskAlerts.map((al) => (
                <div
                  key={al.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/90 px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">{al.studentName}</p>
                    <p className="truncate text-[10px] text-slate-500">
                      {al.groupName} · {al.campusName}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      RISK_BADGE[al.riskLevel] ?? 'bg-slate-200'
                    }`}
                  >
                    {al.riskLevel} ({al.riskScore})
                  </span>
                </div>
              ))}
            </div>
          )}

          <div>
            <p className="mb-2 text-xs font-bold text-slate-700">Últimos movimientos de matrícula</p>
            {recentActivity.recentEnrollments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-8 text-center text-xs text-slate-500">
                Aún no hay movimientos de matrícula registrados en este año lectivo.
              </div>
            ) : (
              <div className="space-y-2">
                {recentActivity.recentEnrollments.map((mv) => (
                  <div
                    key={mv.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{mv.studentName}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {mv.enrollmentCode} · {mv.groupName} ({mv.campusName})
                        {mv.withdrawalCauseName ? ` · ${mv.withdrawalCauseName}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          STATUS_BADGE[mv.status] ?? 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {mv.status}
                      </span>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        {formatShortDate(mv.withdrawnAt ?? mv.enrolledAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 5. CONSOLIDADO EJECUTIVO POR SEDE (DATATABLE IMPRIMIBLE + EXCEL XLSX) */}
      <section
        data-tour="dashboard-campuses"
        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Consolidado Ejecutivo por Sede Educativa
            </h2>
            <p className="text-xs text-slate-500">
              Resumen listo para reportes de Rectoría y Consejo Directivo (búsqueda, impresión institucional y exportación a Excel `.xlsx`).
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('CAMPUSES')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Building2 className="h-3.5 w-3.5" />
            Gestionar Sedes
          </button>
        </div>

        <DataTable
          title={`Consolidado Ejecutivo por Sede — ${context.selectedYear?.name ?? 'Institución'}`}
          exportFilename="consolidado_ejecutivo_sedes"
          schoolName={context.schoolName}
          data={campusSummary}
          getRowKey={(c) => c.id}
          defaultPageSize={10}
          searchPlaceholder="Buscar sede, código o coordinador..."
          emptyMessage="No hay sedes educativas registradas."
          columns={[
            {
              key: 'campus',
              header: 'Sede Educativa',
              render: (c) => (
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{c.name}</span>
                    {c.isMain && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        <Star className="h-2.5 w-2.5 fill-amber-500" />
                        Principal
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-slate-500">
                    {c.code} · {c.zoneType}
                    {c.coordinatorName ? ` · Coord: ${c.coordinatorName}` : ''}
                  </p>
                </div>
              ),
              exportValue: (c) => `${c.name} (${c.code})${c.isMain ? ' [PRINCIPAL]' : ''}`,
            },
            {
              key: 'groups',
              header: 'Grupos',
              render: (c) => <span className="font-mono font-semibold">{c.groupsCount}</span>,
              exportValue: (c) => c.groupsCount,
            },
            {
              key: 'capacity',
              header: 'Matrícula / Cupo',
              render: (c) => (
                <div className="min-w-[120px]">
                  <div className="flex items-center justify-between font-mono text-[11px] font-semibold">
                    <span>
                      {c.enrolledCount} / {c.maxCapacity}
                    </span>
                    <span className="text-slate-500">{c.occupancyPct}%</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, c.occupancyPct)}%`,
                        backgroundColor:
                          c.occupancyPct >= 95
                            ? '#DC2626'
                            : c.occupancyPct >= 85
                              ? '#D97706'
                              : 'var(--brand-primary)',
                      }}
                    />
                  </div>
                </div>
              ),
              exportValue: (c) => `${c.enrolledCount}/${c.maxCapacity} (${c.occupancyPct}%)`,
            },
            {
              key: 'available',
              header: 'Disponibles',
              render: (c) => (
                <span className="font-mono font-semibold text-emerald-700">{c.availableSeats}</span>
              ),
              exportValue: (c) => c.availableSeats,
            },
            {
              key: 'withdrawn',
              header: 'Retiros',
              render: (c) => (
                <span
                  className={`font-mono font-bold ${
                    c.withdrawnCount > 0 ? 'text-red-700' : 'text-slate-400'
                  }`}
                >
                  {c.withdrawnCount}
                </span>
              ),
              exportValue: (c) => c.withdrawnCount,
            },
            {
              key: 'risk',
              header: 'Riesgo Alto/Crít.',
              render: (c) => (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    c.highRiskCount > 0
                      ? 'bg-orange-100 text-orange-800'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {c.highRiskCount}
                </span>
              ),
              exportValue: (c) => c.highRiskCount,
            },
            {
              key: 'teachers',
              header: 'Docentes (Carga)',
              render: (c) => <span className="font-mono">{c.teachersAssignedCount}</span>,
              exportValue: (c) => c.teachersAssignedCount,
            },
          ]}
        />
      </section>
    </div>
  );
}
