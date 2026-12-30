'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  Globe,
  Landmark,
  Layers,
  Loader2,
  Mail,
  Printer,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

type ConfigBlockStatus = 'READY' | 'WARNING' | 'INFO';

interface ConfigurationSummaryResponse {
  generatedAt: string;
  tenant: {
    slug: string;
    subdomain: string;
    customDomain: string | null;
    subscriptionPlan: string;
    maxStudents: number;
    storageQuotaMb: number;
  };
  overview: {
    overallPercent: number;
    readyBlocksCount: number;
    totalBlocksCount: number;
    totalWarningsCount: number;
  };
  blocks: {
    identity: {
      priority: number;
      status: ConfigBlockStatus;
      warnings: string[];
      officialName: string;
      shortName: string;
      daneCode: string | null;
      nit: string | null;
      approvalResolution: string | null;
      icfesCode: string | null;
      calendarType: string;
      normativePresetCode: string;
      cityName: string | null;
      departmentName: string | null;
      address: string | null;
      phone: string | null;
      publicEmail: string | null;
      rectorName: string | null;
      secretaryName: string | null;
      hasPrimaryLogo: boolean;
      hasSecondaryLogo: boolean;
      activeSignatoriesCount: number;
      signatoriesWithImageCount: number;
    };
    structure: {
      priority: number;
      status: ConfigBlockStatus;
      warnings: string[];
      totalYearsCount: number;
      currentYear: {
        id: string;
        yearCode: number;
        name: string;
        status: string;
        periodsCount: number;
        openPeriodsCount: number;
        closedPeriodsCount: number;
      } | null;
      inscriptionYear: {
        id: string;
        yearCode: number;
        name: string;
      } | null;
      campusesCount: number;
      mainCampusName: string | null;
      shiftsCount: number;
      shiftNames: string[];
      gradesCount: number;
      educationLevels: string[];
      groupCatalogCount: number;
      groupsCountInRefYear: number;
      totalCapacityInRefYear: number;
      totalEnrolledInRefYear: number;
      occupancyPct: number;
    };
    curriculum: {
      priority: number;
      status: ConfigBlockStatus;
      warnings: string[];
      referenceYearCode: number | null;
      areasCount: number;
      mandatoryAreasCount: number;
      subjectsCount: number;
      curriculumItemsCount: number;
      gradesWithCurriculumCount: number;
      totalActiveGradesCount: number;
      activeTeachersCount: number;
      activeTeachingLoadsCount: number;
      activeCoordinatorsCount: number;
    };
    evaluation: {
      priority: number;
      status: ConfigBlockStatus;
      warnings: string[];
      gradingProfileCode: string;
      gradingProfileName: string;
      capabilities: {
        allowAttendance: boolean;
        allowBehaviorModule: boolean;
        allowPiarAdjustments: boolean;
        allowQualitativeLevels: boolean;
        allowLessonPlans: boolean;
        allowOnlineAssessments: boolean;
      };
      activeScale: {
        name: string;
        minScore: number;
        maxScore: number;
        passingScore: number;
        decimalPlaces: number;
        roundingMode: string;
        periodsCount: number;
        performanceLevels: Array<{
          code: string;
          label: string;
          minScore: number;
          maxScore: number;
          badgeColorHex: string;
          isPassing: boolean;
        }>;
        levelModes: Array<{
          educationLevel: string;
          evaluationMode: string;
          evaluationModeLabel: string;
          showNumericScoreOnReport: boolean;
        }>;
      } | null;
      periodsPerYear: number;
      periodClosingAlertDays: number;
      enablePeriodRecovery: boolean;
      periodRecoveryRuleLabel: string;
      enableYearEndRecovery: boolean;
      annualExamModeLabel: string;
      lessonPlanApprovalLabel: string;
      enableBehaviorGrading: boolean;
      allowEditClosedPeriodGrades: boolean;
      allowDirectGradeEditInTransferMatrix: boolean;
      closedPeriodJustificationMinLength: number;
      promotionSummary: string;
      maxAbsencePercent: number;
    };
    admissions: {
      priority: number;
      status: ConfigBlockStatus;
      warnings: string[];
      enrollmentProfileCode: string;
      enrollmentProfileName: string;
      enforceGroupCapacity: boolean;
      defaultGroupCapacity: number;
      requirePrimaryGuardianOnEnrollment: boolean;
      allowDirectEnrollmentWithoutInscription: boolean;
      requireGroupOnInscription: boolean;
      enrollmentCodePrefix: string;
      inscriptionCodePrefix: string;
      activeRequirementsCount: number;
      publicRequirementsCount: number;
      publicAdmissionsWindowStatus: string;
      publicAdmissionsQuotaMode: string;
      showPublicEnrollmentLookup: boolean;
      simatInteroperability: boolean;
      simpadeInteroperability: boolean;
      autoSyncAttendanceToGradebook: boolean;
      attendanceAlertThreshold: number;
      attendanceHighRiskAbsences: number;
      attendanceMinRatePct: number;
    };
    documents: {
      priority: number;
      status: ConfigBlockStatus;
      warnings: string[];
      activePackageCode: string;
      defaultHeaderPreset: string;
      defaultFooterPreset: string;
      hasHeaderBanner: boolean;
      formatsByLevel: {
        preescolar: string;
        primaria: string;
        secundaria: string;
        media: string;
        informeFinal: string;
        certificados: string;
      };
      enabledReportsCount: number;
      totalReportsCount: number;
      reportsPerPage: number;
      allowStaffSelfSignatureManagement: boolean;
    };
    infrastructure: {
      priority: number;
      status: ConfigBlockStatus;
      warnings: string[];
      smtpModeLabel: string;
      usesOwnSmtp: boolean;
      smtpFromEmail: string | null;
      allowPasswordLogin: boolean;
      allowEmailOtpLogin: boolean;
      allowPublicRegistration: boolean;
      registrationApprovalMode: string;
      requireHabeasDataConsent: boolean;
      maxFailedLoginAttempts: number;
      activeModulesCount: number;
      totalModulesCount: number;
      modules: Array<{
        code: string;
        name: string;
        isEnabled: boolean;
        allowedByPlan: boolean;
      }>;
      brandPrimaryHex: string;
      brandSecondaryHex: string;
      brandAccentHex: string;
      hasLoginBackground: boolean;
      enabledLandingSectionsCount: number;
      totalLandingSectionsCount: number;
    };
  };
}

interface SchoolConfigurationSummaryProps {
  token: string;
  onNavigate: (section: string, subTab?: string) => void;
}

function BoolPill({ value, yes = 'Sí', no = 'No' }: { value: boolean; yes?: string; no?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
        value
          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
          : 'border-slate-200 bg-slate-100 text-slate-600'
      }`}
    >
      {value ? yes : no}
    </span>
  );
}

function SummaryItem({
  label,
  value,
  missing = false,
}: {
  label: string;
  value: ReactNode;
  missing?: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <div
        className={`mt-1 text-xs font-semibold ${
          missing ? 'text-amber-700' : 'text-slate-900'
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function PriorityBlockCard({
  priority,
  priorityLabel,
  priorityTone,
  title,
  subtitle,
  icon,
  status,
  warnings,
  actions,
  children,
}: {
  priority: number;
  priorityLabel: string;
  priorityTone: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  subtitle: string;
  icon: ReactNode;
  status: ConfigBlockStatus;
  warnings: string[];
  actions: Array<{ label: string; onClick: () => void }>;
  children: ReactNode;
}) {
  const toneClass =
    priorityTone === 'critical'
      ? 'border-rose-200 bg-rose-50 text-rose-800'
      : priorityTone === 'high'
        ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
        : priorityTone === 'medium'
          ? 'border-sky-200 bg-sky-50 text-sky-800'
          : 'border-slate-200 bg-slate-100 text-slate-700';

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:break-inside-avoid">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${toneClass}`}
            >
              {priority}. {priorityLabel}
            </span>
            {status === 'READY' ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Completo
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5" />
                {warnings.length} pendiente(s)
              </span>
            )}
          </div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            {icon}
            {title}
          </h2>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 print:hidden">
          {actions.map((act) => (
            <button
              key={act.label}
              type="button"
              onClick={act.onClick}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
            >
              {act.label}
              <ArrowRight className="h-3 w-3" />
            </button>
          ))}
        </div>
      </div>

      {warnings.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="font-semibold">Por revisar:</span>
          <span>{warnings.join(' · ')}</span>
        </div>
      )}

      <div className="mt-4">{children}</div>
    </section>
  );
}

export function SchoolConfigurationSummary({
  token,
  onNavigate,
}: SchoolConfigurationSummaryProps) {
  const toast = useToast();
  const [data, setData] = useState<ConfigurationSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<'ALL' | 'WARNING' | 'READY'>('ALL');

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<ConfigurationSummaryResponse>(
        '/api/admin/configuration-summary',
        { token },
      );
      setData(res);
    } catch (err) {
      toast.error(
        'No se pudo cargar el resumen de configuración',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-12 text-sm text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--brand-primary)]" />
        Consolidando toda la configuración del colegio...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        No fue posible consultar el resumen de configuración. Intenta actualizar nuevamente.
      </div>
    );
  }

  const { blocks, overview, tenant } = data;
  const shouldShow = (status: ConfigBlockStatus) =>
    filterMode === 'ALL' || (filterMode === 'WARNING' ? status === 'WARNING' : status === 'READY');

  const windowStatusLabel: Record<string, string> = {
    OPEN: 'Abierta',
    NOT_OPEN_YET: 'Próxima a abrir',
    CLOSED: 'Cerrada',
    DISABLED: 'Deshabilitada',
  };

  return (
    <div className="space-y-5">
      {/* Encabezado Ejecutivo */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                Plan {tenant.subscriptionPlan}
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                Cupo contratado: {tenant.maxStudents.toLocaleString('es-CO')} estudiantes ·{' '}
                {Math.round(tenant.storageQuotaMb / 1024)} GB almacenamiento
              </span>
            </div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <ClipboardList className="h-5 w-5 text-[var(--brand-primary)]" />
              Resumen General de Configuración del Colegio
            </h1>
            <p className="text-xs text-slate-600">
              Vista consolidada de toda la parametrización de{' '}
              <strong>{blocks.identity.officialName}</strong>, ordenada de lo más crítico a lo
              complementario con accesos directos a cada pantalla.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Imprimir
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadSummary()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>
        </div>

        {/* Barra de estado global + filtros */}
        <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 lg:grid-cols-12 lg:items-center">
          <div className="space-y-1.5 lg:col-span-7">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">
                Estado de configuración: {overview.readyBlocksCount} de {overview.totalBlocksCount}{' '}
                bloques completos
              </span>
              <span className="font-extrabold text-[var(--brand-primary)]">
                {overview.overallPercent}%
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${overview.overallPercent}%`,
                  backgroundColor:
                    overview.overallPercent >= 85
                      ? '#15803D'
                      : overview.overallPercent >= 60
                        ? '#D97706'
                        : 'var(--brand-primary)',
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 lg:col-span-5 print:hidden">
            {(
              [
                { id: 'ALL', label: `Todos (${overview.totalBlocksCount})` },
                {
                  id: 'WARNING',
                  label: `Con pendientes (${overview.totalBlocksCount - overview.readyBlocksCount})`,
                },
                { id: 'READY', label: `Completos (${overview.readyBlocksCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  filterMode === opt.id
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 1. IDENTIDAD INSTITUCIONAL, NORMATIVA Y GOBIERNO DIRECTIVO */}
      {shouldShow(blocks.identity.status) && (
        <PriorityBlockCard
          priority={1}
          priorityLabel="Crítico"
          priorityTone="critical"
          title="Identidad Institucional, Normativa y Gobierno Directivo"
          subtitle="Datos legales que aparecen en todos los boletines, certificados, SIMAT y encabezado del portal."
          icon={<Landmark className="h-4 w-4 text-[var(--brand-primary)]" />}
          status={blocks.identity.status}
          warnings={blocks.identity.warnings}
          actions={[
            { label: 'Datos Institución', onClick: () => onNavigate('INSTITUTION', 'GENERAL') },
            { label: 'Escudos', onClick: () => onNavigate('INSTITUTION', 'LOGO') },
            { label: 'Firmas y Autoridades', onClick: () => onNavigate('CONFIG_SIGNATURES') },
          ]}
        >
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryItem label="Nombre Oficial" value={blocks.identity.officialName} />
            <SummaryItem
              label="Código DANE / NIT"
              value={`${blocks.identity.daneCode || 'Sin DANE'} · ${blocks.identity.nit || 'Sin NIT'}`}
              missing={!blocks.identity.daneCode || !blocks.identity.nit}
            />
            <SummaryItem
              label="Calendario / Normativa"
              value={`${blocks.identity.calendarType === 'CALENDAR_B' ? 'Calendario B' : 'Calendario A'} · ${blocks.identity.normativePresetCode}`}
            />
            <SummaryItem
              label="Ubicación"
              value={
                [blocks.identity.cityName, blocks.identity.departmentName]
                  .filter(Boolean)
                  .join(', ') || 'Sin municipio'
              }
              missing={!blocks.identity.cityName}
            />
            <SummaryItem
              label="Rector(a)"
              value={blocks.identity.rectorName || 'Sin asignar'}
              missing={!blocks.identity.rectorName}
            />
            <SummaryItem
              label="Secretario(a) Académico(a)"
              value={blocks.identity.secretaryName || 'Sin asignar'}
            />
            <SummaryItem
              label="Escudos Institucionales"
              value={
                <div className="flex flex-wrap gap-1.5">
                  <BoolPill
                    value={blocks.identity.hasPrimaryLogo}
                    yes="Principal ✓"
                    no="Sin principal"
                  />
                  <BoolPill
                    value={blocks.identity.hasSecondaryLogo}
                    yes="Segundo ✓"
                    no="Sin 2do escudo"
                  />
                </div>
              }
            />
            <SummaryItem
              label="Firmas Digitales Activas"
              value={`${blocks.identity.signatoriesWithImageCount} con imagen / ${blocks.identity.activeSignatoriesCount} firmantes`}
              missing={blocks.identity.signatoriesWithImageCount === 0}
            />
          </div>
          {blocks.identity.approvalResolution && (
            <p className="mt-2.5 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <strong className="text-slate-800">Resolución de Aprobación:</strong>{' '}
              {blocks.identity.approvalResolution}
            </p>
          )}
        </PriorityBlockCard>
      )}

      {/* 2. AÑOS LECTIVOS Y ESTRUCTURA ACADÉMICA BASE */}
      {shouldShow(blocks.structure.status) && (
        <PriorityBlockCard
          priority={2}
          priorityLabel="Crítico"
          priorityTone="critical"
          title="Años Lectivos y Estructura Académica Base"
          subtitle="Calendario escolar activo, sedes, jornadas, grados/CLEI y oferta de grupos con cupos."
          icon={<Calendar className="h-4 w-4 text-[var(--brand-primary)]" />}
          status={blocks.structure.status}
          warnings={blocks.structure.warnings}
          actions={[
            { label: 'Años Lectivos', onClick: () => onNavigate('ACADEMIC_YEARS') },
            { label: 'Sedes', onClick: () => onNavigate('CAMPUSES') },
            { label: 'Jornadas', onClick: () => onNavigate('ACADEMIC_SHIFTS') },
            { label: 'Grados y CLEI', onClick: () => onNavigate('ACADEMIC_GRADES') },
            { label: 'Grupos y Cupos', onClick: () => onNavigate('ACADEMIC_GROUPS') },
          ]}
        >
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryItem
              label="Año Lectivo Vigente"
              value={
                blocks.structure.currentYear
                  ? `${blocks.structure.currentYear.yearCode} — ${blocks.structure.currentYear.name}`
                  : 'Sin año vigente'
              }
              missing={!blocks.structure.currentYear}
            />
            <SummaryItem
              label="Periodos en Año Vigente"
              value={
                blocks.structure.currentYear
                  ? `${blocks.structure.currentYear.periodsCount} periodos (${blocks.structure.currentYear.openPeriodsCount} abiertos · ${blocks.structure.currentYear.closedPeriodsCount} cerrados)`
                  : '—'
              }
              missing={Boolean(
                blocks.structure.currentYear && blocks.structure.currentYear.periodsCount === 0,
              )}
            />
            <SummaryItem
              label="Año de Inscripción"
              value={
                blocks.structure.inscriptionYear
                  ? `${blocks.structure.inscriptionYear.yearCode} — ${blocks.structure.inscriptionYear.name}`
                  : 'Sin año de inscripción abierto'
              }
            />
            <SummaryItem
              label="Histórico de Años"
              value={`${blocks.structure.totalYearsCount} año(s) registrado(s)`}
            />
            <SummaryItem
              label="Sedes Educativas"
              value={`${blocks.structure.campusesCount} activa(s) · Principal: ${blocks.structure.mainCampusName || '—'}`}
              missing={blocks.structure.campusesCount === 0}
            />
            <SummaryItem
              label="Jornadas Activas"
              value={
                blocks.structure.shiftsCount > 0
                  ? `${blocks.structure.shiftsCount} (${blocks.structure.shiftNames.join(', ')})`
                  : 'Sin jornadas'
              }
              missing={blocks.structure.shiftsCount === 0}
            />
            <SummaryItem
              label="Grados / CLEI y Niveles"
              value={`${blocks.structure.gradesCount} grados · ${blocks.structure.educationLevels.length} nivel(es)`}
              missing={blocks.structure.gradesCount === 0}
            />
            <SummaryItem
              label="Grupos y Cupos (Año Activo)"
              value={`${blocks.structure.groupsCountInRefYear} grupos · ${blocks.structure.totalEnrolledInRefYear}/${blocks.structure.totalCapacityInRefYear} cupos (${blocks.structure.occupancyPct}%)`}
              missing={blocks.structure.groupsCountInRefYear === 0}
            />
          </div>
        </PriorityBlockCard>
      )}

      {/* 3. PLAN DE ESTUDIOS Y PLANTA ACADÉMICA */}
      {shouldShow(blocks.curriculum.status) && (
        <PriorityBlockCard
          priority={3}
          priorityLabel="Muy Importante"
          priorityTone="high"
          title="Plan de Estudios y Planta Académica"
          subtitle={`Áreas, asignaturas, malla curricular y asignación docente/coordinación para ${blocks.curriculum.referenceYearCode ?? 'el año activo'}.`}
          icon={<Layers className="h-4 w-4 text-[var(--brand-primary)]" />}
          status={blocks.curriculum.status}
          warnings={blocks.curriculum.warnings}
          actions={[
            { label: 'Áreas', onClick: () => onNavigate('ACADEMIC_AREAS') },
            { label: 'Asignaturas', onClick: () => onNavigate('ACADEMIC_SUBJECTS') },
            { label: 'Malla Curricular', onClick: () => onNavigate('ACADEMIC_CURRICULUM') },
            { label: 'Docentes', onClick: () => onNavigate('ACADEMIC_TEACHERS') },
            { label: 'Carga Docente', onClick: () => onNavigate('ACADEMIC_ASSIGNMENTS') },
            { label: 'Coordinadores', onClick: () => onNavigate('ACADEMIC_COORDINATORS') },
          ]}
        >
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            <SummaryItem
              label="Áreas Académicas"
              value={`${blocks.curriculum.areasCount} áreas (${blocks.curriculum.mandatoryAreasCount} obligatorias)`}
              missing={blocks.curriculum.areasCount === 0}
            />
            <SummaryItem
              label="Asignaturas Activas"
              value={`${blocks.curriculum.subjectsCount} asignatura(s)`}
              missing={blocks.curriculum.subjectsCount === 0}
            />
            <SummaryItem
              label="Malla Curricular"
              value={`${blocks.curriculum.curriculumItemsCount} ítems · ${blocks.curriculum.gradesWithCurriculumCount}/${blocks.curriculum.totalActiveGradesCount} grados cubiertos`}
              missing={blocks.curriculum.curriculumItemsCount === 0}
            />
            <SummaryItem
              label="Planta Docente Activa"
              value={`${blocks.curriculum.activeTeachersCount} docente(s)`}
              missing={blocks.curriculum.activeTeachersCount === 0}
            />
            <SummaryItem
              label="Cargas Académicas Activas"
              value={`${blocks.curriculum.activeTeachingLoadsCount} asignación(es)`}
              missing={blocks.curriculum.activeTeachingLoadsCount === 0}
            />
            <SummaryItem
              label="Coordinadores Asignados"
              value={`${blocks.curriculum.activeCoordinatorsCount} asignación(es) por grupo`}
            />
          </div>
        </PriorityBlockCard>
      )}

      {/* 4. SISTEMA DE EVALUACIÓN SIEE, ESCALA 5D Y PROMOCIÓN */}
      {shouldShow(blocks.evaluation.status) && (
        <PriorityBlockCard
          priority={4}
          priorityLabel="Muy Importante"
          priorityTone="high"
          title="Sistema de Evaluación SIEE, Escala 5D y Reglas de Promoción"
          subtitle="Modelo de calificación asignado, escala de notas, nivelaciones, permisos de edición y criterio oficial de promoción."
          icon={<Award className="h-4 w-4 text-[var(--brand-primary)]" />}
          status={blocks.evaluation.status}
          warnings={blocks.evaluation.warnings}
          actions={[
            { label: 'Escala y Reglas SIEE', onClick: () => onNavigate('GRADING_SCALE') },
            { label: 'Periodos y Ventanas', onClick: () => onNavigate('GRADING_PERIODS') },
            {
              label: 'Config. Evaluación 5D',
              onClick: () => onNavigate('GLOBAL_SETTINGS', 'EVALUATION_5D'),
            },
            {
              label: 'Regla de Promoción',
              onClick: () => onNavigate('GLOBAL_SETTINGS', 'PROMOTION'),
            },
          ]}
        >
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryItem
              label="Modelo de Evaluación (SuperAdmin)"
              value={blocks.evaluation.gradingProfileName}
            />
            <SummaryItem
              label="Escala SIEE Activa"
              value={
                blocks.evaluation.activeScale
                  ? `${blocks.evaluation.activeScale.minScore} – ${blocks.evaluation.activeScale.maxScore} (Aprueba ${blocks.evaluation.activeScale.passingScore} · ${blocks.evaluation.activeScale.decimalPlaces} dec. · ${blocks.evaluation.activeScale.roundingMode})`
                  : 'Sin escala activa'
              }
              missing={!blocks.evaluation.activeScale}
            />
            <SummaryItem
              label="Periodos / Nivelaciones"
              value={`${blocks.evaluation.periodsPerYear} periodos/año · ${blocks.evaluation.enablePeriodRecovery ? blocks.evaluation.periodRecoveryRuleLabel : 'Nivelaciones desactivadas'}`}
            />
            <SummaryItem
              label="Examen Final / Planeaciones"
              value={`${blocks.evaluation.annualExamModeLabel} · ${blocks.evaluation.lessonPlanApprovalLabel}`}
            />
            <SummaryItem
              label="Editar Periodos Cerrados (Solo Admin)"
              value={
                <div className="flex flex-wrap items-center gap-1.5">
                  <BoolPill
                    value={blocks.evaluation.allowEditClosedPeriodGrades}
                    yes="Habilitado"
                    no="ABAC-03 estricto"
                  />
                  {!blocks.evaluation.allowEditClosedPeriodGrades && (
                    <span className="text-[10px] font-normal text-slate-500">
                      (mín. {blocks.evaluation.closedPeriodJustificationMinLength} car.)
                    </span>
                  )}
                </div>
              }
            />
            <SummaryItem
              label="Editar Activos en Traslados (Solo Admin)"
              value={
                <BoolPill
                  value={blocks.evaluation.allowDirectGradeEditInTransferMatrix}
                  yes="Habilitado"
                  no="Bloqueado con candado"
                />
              }
            />
            <SummaryItem
              label="Inasistencia Máx. Reprobación"
              value={`${blocks.evaluation.maxAbsencePercent}% · Convivencia: ${blocks.evaluation.enableBehaviorGrading ? 'Activa' : 'Oculta'}`}
            />
            <SummaryItem
              label="Capacidades Habilitadas"
              value={
                <div className="flex flex-wrap gap-1">
                  {blocks.evaluation.capabilities.allowQualitativeLevels && (
                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                      Cualitativo
                    </span>
                  )}
                  {blocks.evaluation.capabilities.allowPiarAdjustments && (
                    <span className="rounded bg-fuchsia-50 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-700">
                      PIAR 1421
                    </span>
                  )}
                  {blocks.evaluation.capabilities.allowLessonPlans && (
                    <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                      Planeaciones
                    </span>
                  )}
                  {blocks.evaluation.capabilities.allowOnlineAssessments && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      Eval. Línea
                    </span>
                  )}
                </div>
              }
            />
          </div>

          <div className="mt-3 grid gap-2.5 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Regla Oficial de Promoción y Reprobación
              </p>
              <p className="mt-1 font-semibold text-slate-900">
                {blocks.evaluation.promotionSummary}
              </p>
            </div>

            {blocks.evaluation.activeScale &&
              blocks.evaluation.activeScale.performanceLevels.length > 0 && (
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Niveles de Desempeño Nacional
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {blocks.evaluation.activeScale.performanceLevels.map((lvl) => (
                      <span
                        key={lvl.code}
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold"
                        style={{
                          borderColor: `${lvl.badgeColorHex}40`,
                          backgroundColor: `${lvl.badgeColorHex}12`,
                          color: lvl.badgeColorHex,
                        }}
                      >
                        {lvl.label}: {lvl.minScore}–{lvl.maxScore}
                      </span>
                    ))}
                  </div>
                </div>
              )}
          </div>
        </PriorityBlockCard>
      )}

      {/* 5. INSCRIPCIONES, MATRÍCULAS, ASISTENCIA Y SIMAT/SIMPADE */}
      {shouldShow(blocks.admissions.status) && (
        <PriorityBlockCard
          priority={5}
          priorityLabel="Operativo Clave"
          priorityTone="medium"
          title="Inscripciones, Matrículas, Cupos y Asistencia (SIMAT / SIMPADE)"
          subtitle="Políticas de matrícula, requisitos por nivel, ventana web pública y alertas tempranas de ausentismo."
          icon={<Users className="h-4 w-4 text-[var(--brand-primary)]" />}
          status={blocks.admissions.status}
          warnings={blocks.admissions.warnings}
          actions={[
            {
              label: 'Config. Matrículas',
              onClick: () => onNavigate('GLOBAL_SETTINGS', 'ADMISSIONS'),
            },
            {
              label: 'Config. Asistencia',
              onClick: () => onNavigate('GLOBAL_SETTINGS', 'ATTENDANCE_SIMPADE'),
            },
            { label: 'Requisitos Matrícula', onClick: () => onNavigate('ENROLLMENT_REQUIREMENTS') },
            { label: 'Inscripciones Web', onClick: () => onNavigate('ACADEMIC_PUBLIC_ADMISSIONS') },
          ]}
        >
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryItem
              label="Perfil de Matrícula (SuperAdmin)"
              value={blocks.admissions.enrollmentProfileName}
            />
            <SummaryItem
              label="Control de Cupos"
              value={`${blocks.admissions.enforceGroupCapacity ? 'Bloqueo estricto' : 'Advertencia no bloqueante'} · Base: ${blocks.admissions.defaultGroupCapacity} est.`}
            />
            <SummaryItem
              label="Reglas de Formalización"
              value={`Acudiente obligatorio: ${blocks.admissions.requirePrimaryGuardianOnEnrollment ? 'Sí' : 'No'} · Matrícula directa: ${blocks.admissions.allowDirectEnrollmentWithoutInscription ? 'Sí' : 'No'}`}
            />
            <SummaryItem
              label="Prefijos de Códigos"
              value={`Matrícula: ${blocks.admissions.enrollmentCodePrefix}- · Inscripción: ${blocks.admissions.inscriptionCodePrefix}-`}
            />
            <SummaryItem
              label="Requisitos de Matrícula"
              value={`${blocks.admissions.activeRequirementsCount} activos (${blocks.admissions.publicRequirementsCount} públicos)`}
              missing={blocks.admissions.activeRequirementsCount === 0}
            />
            <SummaryItem
              label="Inscripciones Web Públicas"
              value={`${windowStatusLabel[blocks.admissions.publicAdmissionsWindowStatus] ?? blocks.admissions.publicAdmissionsWindowStatus} · Consulta pública: ${blocks.admissions.showPublicEnrollmentLookup ? 'Activa' : 'Oculta'}`}
            />
            <SummaryItem
              label="Interoperabilidad MEN"
              value={
                <div className="flex flex-wrap gap-1.5">
                  <BoolPill value={blocks.admissions.simatInteroperability} yes="SIMAT ✓" no="SIMAT Off" />
                  <BoolPill value={blocks.admissions.simpadeInteroperability} yes="SIMPADE ✓" no="SIMPADE Off" />
                </div>
              }
            />
            <SummaryItem
              label="Alertas de Asistencia"
              value={`Alerta ≥ ${blocks.admissions.attendanceAlertThreshold} faltas · Crítico ≥ ${blocks.admissions.attendanceHighRiskAbsences} · Mín. ${blocks.admissions.attendanceMinRatePct}%`}
            />
          </div>
        </PriorityBlockCard>
      )}

      {/* 6. FORMATOS DOCUMENTALES PDF E INFORMES */}
      {shouldShow(blocks.documents.status) && (
        <PriorityBlockCard
          priority={6}
          priorityLabel="Documental"
          priorityTone="medium"
          title="Formatos Documentales PDF, Boletines e Informes"
          subtitle="Diseños activos por nivel educativo, formato unificado de certificados QR y catálogo de informes."
          icon={<FileSpreadsheet className="h-4 w-4 text-[var(--brand-primary)]" />}
          status={blocks.documents.status}
          warnings={blocks.documents.warnings}
          actions={[
            { label: 'Formatos y Plantillas', onClick: () => onNavigate('REPORTS_TEMPLATES') },
            { label: 'Informes', onClick: () => onNavigate('CONFIG_REPORTS') },
            {
              label: 'Config. Informes',
              onClick: () => onNavigate('GLOBAL_SETTINGS', 'REPORTS_CODES'),
            },
          ]}
        >
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryItem
              label="Boletín Preescolar / Transición"
              value={blocks.documents.formatsByLevel.preescolar}
            />
            <SummaryItem
              label="Boletín Primaria"
              value={blocks.documents.formatsByLevel.primaria}
            />
            <SummaryItem
              label="Boletín Secundaria / Media"
              value={`${blocks.documents.formatsByLevel.secundaria} / ${blocks.documents.formatsByLevel.media}`}
            />
            <SummaryItem
              label="Informe Final y Certificados"
              value={`${blocks.documents.formatsByLevel.informeFinal} · ${blocks.documents.formatsByLevel.certificados}`}
            />
            <SummaryItem
              label="Paquete Visual Activo"
              value={blocks.documents.activePackageCode}
            />
            <SummaryItem
              label="Encabezado / Pie PDF"
              value={`${blocks.documents.defaultHeaderPreset} · ${blocks.documents.defaultFooterPreset}`}
            />
            <SummaryItem
              label="Informes Habilitados"
              value={`${blocks.documents.enabledReportsCount} de ${blocks.documents.totalReportsCount} (${blocks.documents.reportsPerPage} por página)`}
            />
            <SummaryItem
              label="Autogestión de Firma Personal"
              value={
                <BoolPill
                  value={blocks.documents.allowStaffSelfSignatureManagement}
                  yes="Permitida"
                  no="Solo Administrador"
                />
              }
            />
          </div>
        </PriorityBlockCard>
      )}

      {/* 7. CORREO SMTP, SEGURIDAD, MÓDULOS Y PORTAL WEB (COMPLEMENTARIO) */}
      {shouldShow(blocks.infrastructure.status) && (
        <PriorityBlockCard
          priority={7}
          priorityLabel="Complementario"
          priorityTone="low"
          title="Correo SMTP, Seguridad, Módulos y Portal Web White-Label"
          subtitle="Infraestructura de envío de correos, métodos de acceso, módulos habilitados y apariencia del portal público."
          icon={<ShieldCheck className="h-4 w-4 text-[var(--brand-primary)]" />}
          status={blocks.infrastructure.status}
          warnings={blocks.infrastructure.warnings}
          actions={[
            { label: 'Correo SMTP', onClick: () => onNavigate('CONFIG_SMTP') },
            { label: 'Acceso y Seguridad', onClick: () => onNavigate('ACCESS') },
            { label: 'Módulos', onClick: () => onNavigate('MODULES') },
            { label: 'Diseño Web', onClick: () => onNavigate('WEB_DESIGN') },
          ]}
        >
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryItem
              label="Correo Saliente (SMTP)"
              value={
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  {blocks.infrastructure.smtpModeLabel}
                </span>
              }
            />
            <SummaryItem
              label="Métodos de Ingreso"
              value={`Contraseña: ${blocks.infrastructure.allowPasswordLogin ? 'Sí' : 'No'} · OTP Correo: ${blocks.infrastructure.allowEmailOtpLogin ? 'Sí' : 'No'}`}
            />
            <SummaryItem
              label="Registro Público y Seguridad"
              value={`Registro: ${blocks.infrastructure.allowPublicRegistration ? blocks.infrastructure.registrationApprovalMode : 'Cerrado'} · Máx. intentos: ${blocks.infrastructure.maxFailedLoginAttempts}`}
            />
            <SummaryItem
              label="Portal Web White-Label"
              value={
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-black/15"
                    style={{ backgroundColor: blocks.infrastructure.brandPrimaryHex }}
                    title={`Primario: ${blocks.infrastructure.brandPrimaryHex}`}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-black/15"
                    style={{ backgroundColor: blocks.infrastructure.brandSecondaryHex }}
                    title={`Secundario: ${blocks.infrastructure.brandSecondaryHex}`}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-black/15"
                    style={{ backgroundColor: blocks.infrastructure.brandAccentHex }}
                    title={`Acento: ${blocks.infrastructure.brandAccentHex}`}
                  />
                  <span className="text-[11px] text-slate-600">
                    {blocks.infrastructure.enabledLandingSectionsCount}/
                    {blocks.infrastructure.totalLandingSectionsCount} secciones · Fondo login:{' '}
                    {blocks.infrastructure.hasLoginBackground ? 'Sí' : 'No'}
                  </span>
                </div>
              }
            />
          </div>

          <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <span>
                Módulos Activos ({blocks.infrastructure.activeModulesCount} de{' '}
                {blocks.infrastructure.totalModulesCount})
              </span>
              {tenant.customDomain && (
                <span className="inline-flex items-center gap-1 normal-case text-indigo-700">
                  <Globe className="h-3 w-3" />
                  {tenant.customDomain}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {blocks.infrastructure.modules.map((m) => (
                <span
                  key={m.code}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    m.isEnabled && m.allowedByPlan
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-400 line-through'
                  }`}
                >
                  {m.name}
                </span>
              ))}
            </div>
          </div>
        </PriorityBlockCard>
      )}
    </div>
  );
}
