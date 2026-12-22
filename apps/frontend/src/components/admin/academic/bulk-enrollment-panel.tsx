'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  Loader2,
  Lock,
  RefreshCw,
  UserPlus,
  X,
} from 'lucide-react';
import {
  getAcademicYearStatusLabel,
  getEnrollmentOriginLabel,
  getStudentConditionFromOrigin,
  resolveAcademicYearStatus,
} from '@cincod/shared-types';
import {
  formatAcademicGroupLabel,
  type InstitutionalSettings,
} from '@cincod/shared-validation';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { deriveAcademicCascade } from '@/lib/academic-cascade';
import { apiFetch } from '@/lib/api';
import type {
  AcademicGroupItem,
  AcademicYearItem,
  BulkFormalizeResult,
  EnrollmentItem,
} from './types';

interface BulkEnrollmentPanelProps {
  token: string;
  schoolName?: string;
  years: AcademicYearItem[];
  groups: AcademicGroupItem[];
  inscriptions: EnrollmentItem[];
  institutionalSettings?: InstitutionalSettings;
  onOpenQuickGuardian: (item: EnrollmentItem) => void;
  onCompleted: () => Promise<void> | void;
}

export function BulkEnrollmentPanel({
  token,
  schoolName,
  years,
  groups,
  inscriptions,
  institutionalSettings,
  onOpenQuickGuardian,
  onCompleted,
}: BulkEnrollmentPanelProps) {
  const toast = useToast();

  const openInscriptionYear = useMemo(
    () => years.find((y) => resolveAcademicYearStatus(y) === 'INSCRIPCION') ?? null,
    [years],
  );
  const currentActiveYear = useMemo(
    () => years.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE') ?? null,
    [years],
  );
  const activeEnrollmentYears = useMemo(
    () => years.filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO'),
    [years],
  );

  const [bulkOriginYearId, setBulkOriginYearId] = useState('');
  const [bulkOriginCampusId, setBulkOriginCampusId] = useState('');
  const [bulkOriginShiftId, setBulkOriginShiftId] = useState('');
  const [bulkOriginGradeId, setBulkOriginGradeId] = useState('');
  const [bulkOriginGroupId, setBulkOriginGroupId] = useState('');
  const [bulkOriginType, setBulkOriginType] = useState('');
  const [bulkOriginGuardianFilter, setBulkOriginGuardianFilter] = useState<
    'ALL' | 'WITH' | 'WITHOUT'
  >('ALL');
  const [bulkOriginSearch, setBulkOriginSearch] = useState('');

  // Destino (auto-precargado desde Origen; permite cambiar Sede, Jornada y Grupo, NUNCA el Grado)
  const [bulkDestCampusId, setBulkDestCampusId] = useState('');
  const [bulkDestShiftId, setBulkDestShiftId] = useState('');
  const [bulkDestGroupId, setBulkDestGroupId] = useState('');
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkEnrollResult, setBulkEnrollResult] = useState<BulkFormalizeResult | null>(null);

  useEffect(() => {
    const preferred = openInscriptionYear ?? currentActiveYear;
    if (preferred) {
      setBulkOriginYearId((prev) =>
        prev && activeEnrollmentYears.some((y) => y.id === prev) ? prev : preferred.id,
      );
    }
  }, [openInscriptionYear, currentActiveYear, activeEnrollmentYears]);

  // Cascada Origen de Matrícula Masiva Independiente
  const bulkOriginCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: bulkOriginYearId,
          campusId: bulkOriginCampusId,
          shiftId: bulkOriginShiftId,
          gradeLevelId: bulkOriginGradeId,
        },
        { onlyActive: true },
      ),
    [groups, bulkOriginYearId, bulkOriginCampusId, bulkOriginShiftId, bulkOriginGradeId],
  );

  // Grupos activos disponibles en Destino: OBLIGATORIAMENTE mismo Año y mismo Grado que Origen
  const bulkDestGradePool = useMemo(() => {
    if (!bulkOriginYearId || !bulkOriginGradeId) return [];
    return groups.filter(
      (g) => g.academicYearId === bulkOriginYearId && g.gradeLevelId === bulkOriginGradeId,
    );
  }, [groups, bulkOriginYearId, bulkOriginGradeId]);

  const bulkDestCascade = useMemo(
    () =>
      deriveAcademicCascade(
        bulkDestGradePool,
        {
          academicYearId: bulkOriginYearId,
          campusId: bulkDestCampusId,
          shiftId: bulkDestShiftId,
          gradeLevelId: bulkOriginGradeId,
        },
        { onlyActive: true },
      ),
    [bulkDestGradePool, bulkOriginYearId, bulkDestCampusId, bulkDestShiftId, bulkOriginGradeId],
  );

  // Handlers de Origen que precargan automáticamente Destino con exactamente lo mismo
  function handleBulkOriginYearChange(nextYearId: string) {
    setBulkOriginYearId(nextYearId);
    setBulkOriginCampusId('');
    setBulkOriginShiftId('');
    setBulkOriginGradeId('');
    setBulkOriginGroupId('');
    setBulkDestCampusId('');
    setBulkDestShiftId('');
    setBulkDestGroupId('');
    setBulkSelectedIds([]);
  }

  function handleBulkOriginCampusChange(nextCampusId: string) {
    setBulkOriginCampusId(nextCampusId);
    setBulkOriginShiftId('');
    setBulkOriginGradeId('');
    setBulkOriginGroupId('');
    setBulkDestCampusId(nextCampusId);
    setBulkDestShiftId('');
    setBulkDestGroupId('');
    setBulkSelectedIds([]);
  }

  function handleBulkOriginShiftChange(nextShiftId: string) {
    setBulkOriginShiftId(nextShiftId);
    setBulkOriginGradeId('');
    setBulkOriginGroupId('');
    setBulkDestShiftId(nextShiftId);
    setBulkDestGroupId('');
    setBulkSelectedIds([]);
  }

  function handleBulkOriginGradeChange(nextGradeId: string) {
    setBulkOriginGradeId(nextGradeId);
    setBulkOriginGroupId('');
    setBulkDestCampusId(bulkOriginCampusId);
    setBulkDestShiftId(bulkOriginShiftId);
    setBulkDestGroupId('');
    setBulkSelectedIds([]);
  }

  function handleBulkOriginGroupChange(nextGroupId: string) {
    setBulkOriginGroupId(nextGroupId);
    const chosen = groups.find((g) => g.id === nextGroupId);
    if (chosen) {
      setBulkOriginCampusId(chosen.campusId);
      setBulkOriginShiftId(chosen.shiftId);
      setBulkOriginGradeId(chosen.gradeLevelId);
      setBulkDestCampusId(chosen.campusId);
      setBulkDestShiftId(chosen.shiftId);
      setBulkDestGroupId(chosen.id);
    } else {
      setBulkDestGroupId('');
    }
    setBulkSelectedIds([]);
  }

  function syncDestWithOrigin() {
    setBulkDestCampusId(bulkOriginCampusId);
    setBulkDestShiftId(bulkOriginShiftId);
    setBulkDestGroupId(bulkOriginGroupId);
  }

  const bulkCandidateInscriptionsWithoutOrigin = useMemo(() => {
    const q = bulkOriginSearch.trim().toLowerCase();
    return inscriptions.filter((enr) => {
      if (enr.status !== 'INSCRITO') return false;
      if (bulkOriginYearId && enr.academicYearId !== bulkOriginYearId) return false;
      if (bulkOriginCampusId && enr.academicGroup.campus.id !== bulkOriginCampusId) return false;
      if (bulkOriginShiftId && enr.academicGroup.shift.id !== bulkOriginShiftId) return false;
      if (bulkOriginGradeId && enr.academicGroup.gradeLevel.id !== bulkOriginGradeId) return false;
      if (bulkOriginGroupId && enr.academicGroupId !== bulkOriginGroupId) return false;
      if (bulkOriginGuardianFilter === 'WITH' && enr.missingGuardianWarning) return false;
      if (bulkOriginGuardianFilter === 'WITHOUT' && !enr.missingGuardianWarning) return false;
      if (q) {
        const hay =
          `${enr.enrollmentCode} ${enr.student.fullName} ${enr.student.documentNumber} ${enr.student.studentCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    inscriptions,
    bulkOriginYearId,
    bulkOriginCampusId,
    bulkOriginShiftId,
    bulkOriginGradeId,
    bulkOriginGroupId,
    bulkOriginGuardianFilter,
    bulkOriginSearch,
  ]);

  const bulkOriginCounts = useMemo(() => {
    const counts = {
      total: bulkCandidateInscriptionsWithoutOrigin.length,
      NEW_ADMISSION: 0,
      ANTIGUO: 0,
      PROMOTION: 0,
      REPEAT: 0,
      REENTRY: 0,
    };
    for (const enr of bulkCandidateInscriptionsWithoutOrigin) {
      const origin = enr.originType ?? 'NEW_ADMISSION';
      const cond =
        enr.studentCondition ??
        getStudentConditionFromOrigin(enr.originType, Boolean(enr.previousEnrollmentId));
      if (origin === 'NEW_ADMISSION') counts.NEW_ADMISSION += 1;
      if (cond === 'ANTIGUO') counts.ANTIGUO += 1;
      if (origin === 'PROMOTION') counts.PROMOTION += 1;
      if (origin === 'REPEAT') counts.REPEAT += 1;
      if (origin === 'REENTRY') counts.REENTRY += 1;
    }
    return counts;
  }, [bulkCandidateInscriptionsWithoutOrigin]);

  const bulkCandidateInscriptions = useMemo(() => {
    if (!bulkOriginType) return bulkCandidateInscriptionsWithoutOrigin;
    return bulkCandidateInscriptionsWithoutOrigin.filter((enr) => {
      const cond =
        enr.studentCondition ??
        getStudentConditionFromOrigin(enr.originType, Boolean(enr.previousEnrollmentId));
      if (bulkOriginType === 'ANTIGUO') return cond === 'ANTIGUO';
      return (enr.originType ?? 'NEW_ADMISSION') === bulkOriginType;
    });
  }, [bulkCandidateInscriptionsWithoutOrigin, bulkOriginType]);

  const bulkLockedGradeObj = useMemo(
    () =>
      bulkOriginGradeId
        ? bulkOriginCascade.grades.find((g) => g.id === bulkOriginGradeId) ??
          groups.find((g) => g.gradeLevelId === bulkOriginGradeId)?.gradeLevel ??
          null
        : null,
    [bulkOriginGradeId, bulkOriginCascade.grades, groups],
  );

  const bulkSelectedDestGroup = useMemo(
    () => (bulkDestGroupId ? groups.find((g) => g.id === bulkDestGroupId) ?? null : null),
    [groups, bulkDestGroupId],
  );

  const enforceCapacity = Boolean(institutionalSettings?.enforceGroupCapacity);
  const requirePrimaryGuardian = Boolean(
    institutionalSettings?.requirePrimaryGuardianOnEnrollment,
  );

  const bulkReadyCandidates = useMemo(() => {
    return bulkCandidateInscriptions.filter((enr) => {
      if (enr.academicYear.isClosed) return false;
      if (requirePrimaryGuardian && enr.missingGuardianWarning) return false;
      if (bulkSelectedDestGroup) {
        return enr.academicGroup.gradeLevel.id === bulkSelectedDestGroup.gradeLevelId;
      }
      return enr.canFormalize !== false;
    });
  }, [bulkCandidateInscriptions, bulkSelectedDestGroup, requirePrimaryGuardian]);

  const bulkReadyIdSet = new Set(bulkReadyCandidates.map((c) => c.id));
  const activeBulkSelectedIds = bulkSelectedIds.filter((id) => bulkReadyIdSet.has(id));
  const allBulkReadySelected =
    bulkReadyCandidates.length > 0 && activeBulkSelectedIds.length === bulkReadyCandidates.length;

  async function handleExecuteBulkEnrollment() {
    if (activeBulkSelectedIds.length === 0) return;
    if (
      bulkOriginGradeId &&
      !bulkDestGroupId &&
      ((bulkDestCampusId && bulkDestCampusId !== bulkOriginCampusId) ||
        (bulkDestShiftId && bulkDestShiftId !== bulkOriginShiftId))
    ) {
      toast.warning(
        'Selecciona el Grupo Destino',
        'Como modificaste la sede o jornada en Destino, selecciona el grupo destino del mismo grado o iguala Destino a Origen.',
      );
      return;
    }
    setBulkSubmitting(true);
    setBulkEnrollResult(null);
    try {
      const res = await apiFetch<BulkFormalizeResult>('/api/enrollments/bulk-formalize', {
        method: 'POST',
        token,
        body: {
          enrollmentIds: activeBulkSelectedIds,
          ...(bulkSelectedDestGroup ? { targetAcademicGroupId: bulkSelectedDestGroup.id } : {}),
        },
      });
      setBulkEnrollResult(res);
      setBulkSelectedIds([]);
      if (res.formalizedCount > 0 && res.skippedCount === 0) {
        toast.success(
          'Matrícula masiva completada',
          `${res.formalizedCount} estudiante(s) matriculados correctamente.`,
        );
      } else if (res.formalizedCount > 0) {
        toast.warning(
          'Matrícula masiva parcial',
          `${res.formalizedCount} matriculado(s) · ${res.skippedCount} omitido(s). Revisa el detalle.`,
        );
      } else {
        toast.error(
          'No se matriculó ningún registro',
          res.skipped[0]?.reason ?? 'Revisa cupos, requisitos o grado destino.',
        );
      }
      await onCompleted();
    } catch (err) {
      toast.error('Error en matrícula masiva', err instanceof Error ? err.message : '');
    } finally {
      setBulkSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950">
        <p className="font-bold">
          Matrícula Masiva (Origen → Destino con Bloqueo de Grado)
        </p>
        <p className="mt-1 text-blue-800">
          Filtra estudiantes en estado <strong>INSCRITO</strong> (Nuevos o Antiguos promovidos/repitentes).
          Al seleccionar la ubicación en <strong>Origen</strong>, el panel <strong>Destino</strong> se
          precarga automáticamente igual; en Destino puedes reubicar <strong>Sede, Jornada y Grupo</strong>,
          pero el <strong>Grado permanece bloqueado obligatoriamente</strong> para evitar errores de promoción.
        </p>
      </div>

      {bulkEnrollResult && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-950">
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold">
              Resultado Matrícula Masiva: {bulkEnrollResult.formalizedCount} estudiante(s) matriculado(s)
              {bulkEnrollResult.skippedCount > 0
                ? ` · ${bulkEnrollResult.skippedCount} omitido(s)`
                : ''}
            </p>
            <button
              type="button"
              onClick={() => setBulkEnrollResult(null)}
              className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {bulkEnrollResult.skipped.length > 0 && (
            <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-[11px] text-amber-900">
              {bulkEnrollResult.skipped.map((s) => (
                <li key={s.id}>
                  • <strong>{s.studentName}</strong> ({s.enrollmentCode ?? '—'}): {s.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {openInscriptionYear &&
        currentActiveYear &&
        bulkOriginYearId === currentActiveYear.id && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">
                Atención: existe el año {openInscriptionYear.yearCode} ({openInscriptionYear.name}) en estado EN INSCRIPCIÓN
              </p>
              <p className="mt-0.5 text-amber-900">
                Actualmente tienes seleccionado el año <strong>Vigente ({currentActiveYear.yearCode})</strong>.
                Verifica si realmente deseas matricular en {currentActiveYear.yearCode} o cambiar al año en
                inscripción ({openInscriptionYear.yearCode}).
              </p>
            </div>
          </div>
        )}

      {/* Dos columnas: ORIGEN (izquierda) => DESTINO (derecha) */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* PANEL ORIGEN */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-900">
                1. Origen (Inscritos a buscar)
              </p>
              <p className="text-[11px] text-slate-500">
                Cascada activa Año → Sede → Jornada → Grado → Grupo
              </p>
            </div>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
              {bulkCandidateInscriptions.length} inscritos
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Año Lectivo" required>
              <SearchableSelect
                value={bulkOriginYearId}
                onChange={(e) => handleBulkOriginYearChange(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Selecciona año activo...</option>
                {activeEnrollmentYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Sede Origen">
              <SearchableSelect
                value={bulkOriginCampusId}
                onChange={(e) => handleBulkOriginCampusChange(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todas ({bulkOriginCascade.campuses.length})</option>
                {bulkOriginCascade.campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Jornada Origen">
              <SearchableSelect
                value={bulkOriginShiftId}
                onChange={(e) => handleBulkOriginShiftChange(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todas ({bulkOriginCascade.shifts.length})</option>
                {bulkOriginCascade.shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Grado Origen">
              <SearchableSelect
                value={bulkOriginGradeId}
                onChange={(e) => handleBulkOriginGradeChange(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todos los grados ({bulkOriginCascade.grades.length})</option>
                {bulkOriginCascade.grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Grupo Origen" className="sm:col-span-2">
              <SearchableSelect
                value={bulkOriginGroupId}
                onChange={(e) => handleBulkOriginGroupChange(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todos los grupos ({bulkOriginCascade.groups.length})</option>
                {bulkOriginCascade.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {formatAcademicGroupLabel(g)} · {g.campus.name} ({g.enrolledCount}/{g.maxCapacity})
                  </option>
                ))}
              </SearchableSelect>
            </FormField>
          </div>

          {/* Filtros avanzados de búsqueda */}
          <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
            <FormField label="Origen de Inscripción">
              <SearchableSelect
                value={bulkOriginType}
                onChange={(e) => {
                  setBulkOriginType(e.target.value);
                  setBulkSelectedIds([]);
                }}
                className={fieldInputClass(false)}
              >
                <option value="">Todos los orígenes ({bulkOriginCounts.total})</option>
                <option value="NEW_ADMISSION">
                  Nuevo (Admisión) ({bulkOriginCounts.NEW_ADMISSION})
                </option>
                <option value="ANTIGUO">Antiguo · Todos ({bulkOriginCounts.ANTIGUO})</option>
                <option value="PROMOTION">Antiguo · Promovido ({bulkOriginCounts.PROMOTION})</option>
                <option value="REPEAT">Antiguo · Repitente ({bulkOriginCounts.REPEAT})</option>
                <option value="REENTRY">Antiguo · Reingreso ({bulkOriginCounts.REENTRY})</option>
              </SearchableSelect>
            </FormField>

            <FormField label="Acudiente Principal">
              <SearchableSelect
                value={bulkOriginGuardianFilter}
                onChange={(e) => {
                  setBulkOriginGuardianFilter(e.target.value as 'ALL' | 'WITH' | 'WITHOUT');
                  setBulkSelectedIds([]);
                }}
                className={fieldInputClass(false)}
              >
                <option value="ALL">Todos</option>
                <option value="WITH">Solo con acudiente</option>
                <option value="WITHOUT">Solo sin acudiente</option>
              </SearchableSelect>
            </FormField>

            <FormField label="Buscar estudiante / doc." className="sm:col-span-2">
              <input
                value={bulkOriginSearch}
                onChange={(e) => setBulkOriginSearch(e.target.value)}
                placeholder="Nombre, documento o código..."
                className={fieldInputClass(false)}
              />
            </FormField>
          </div>
        </div>

        {/* PANEL DESTINO (SINCRONIZADO + GRADO BLOQUEADO) */}
        <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/35 p-4">
          <div className="flex items-center justify-between border-b border-indigo-200/80 pb-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-indigo-950">
                2. Destino de Matrícula (Grado Bloqueado)
              </p>
              <p className="text-[11px] text-indigo-800">
                Precargado desde Origen · Puedes cambiar Sede, Jornada y Grupo
              </p>
            </div>
            {bulkOriginGradeId && (
              <button
                type="button"
                onClick={syncDestWithOrigin}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                <RefreshCw className="h-3 w-3" />
                Igualar a Origen
              </button>
            )}
          </div>

          {!bulkOriginGradeId ? (
            <div className="space-y-3 rounded-xl border border-indigo-200/80 bg-white p-4 text-xs text-slate-700">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <div>
                  <p className="font-bold text-slate-900">
                    Modo conservar grupo asignado de cada inscrito
                  </p>
                  <p className="mt-1 text-slate-600">
                    Actualmente tienes <strong>Todos los grados</strong> en Origen, por lo que cada
                    estudiante seleccionado se matriculará en su propio grupo inscrito sin cambiar de
                    grado.
                  </p>
                  <p className="mt-1.5 text-indigo-800">
                    Para reubicar <strong>Sede, Jornada o Grupo Destino</strong> en lote, selecciona
                    primero un <strong>Grado Origen</strong> específico (el grado destino quedará
                    bloqueado exactamente en ese mismo grado).
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Grado Destino BLOQUEADO */}
              <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-bold text-amber-950">
                    <Lock className="h-3.5 w-3.5 text-amber-700" />
                    Grado Destino (Bloqueado): {bulkLockedGradeObj?.name ?? '—'}
                  </span>
                  <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                    Obligatorio mismo grado
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-amber-900">
                  El grado no se puede modificar en matrícula masiva para evitar promover o bajar
                  estudiantes por error.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Sede Destino (mismo grado)">
                  <SearchableSelect
                    value={bulkDestCampusId}
                    onChange={(e) => {
                      setBulkDestCampusId(e.target.value);
                      setBulkDestShiftId('');
                      setBulkDestGroupId('');
                    }}
                    className={fieldInputClass(false)}
                  >
                    <option value="">Todas ({bulkDestCascade.campuses.length})</option>
                    {bulkDestCascade.campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>

                <FormField label="Jornada Destino (mismo grado)">
                  <SearchableSelect
                    value={bulkDestShiftId}
                    onChange={(e) => {
                      setBulkDestShiftId(e.target.value);
                      setBulkDestGroupId('');
                    }}
                    className={fieldInputClass(false)}
                  >
                    <option value="">Todas ({bulkDestCascade.shifts.length})</option>
                    {bulkDestCascade.shifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>

                <FormField
                  label="Grupo Destino (opcional — vacío conserva el grupo de cada inscrito)"
                  className="sm:col-span-2"
                >
                  <SearchableSelect
                    value={bulkDestGroupId}
                    onChange={(e) => setBulkDestGroupId(e.target.value)}
                    className={fieldInputClass(false)}
                  >
                    <option value="">
                      Conservar el grupo actual de cada inscrito ({bulkDestCascade.groups.length} disp.)
                    </option>
                    {bulkDestCascade.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {formatAcademicGroupLabel(g)} · {g.campus.name} · {g.shift.name} —{' '}
                        {g.enrolledCount}/{g.maxCapacity} ({g.availableSeats} disp.)
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>
              </div>

              {/* Medidor de cupo en tiempo real para Grupo Destino */}
              {bulkSelectedDestGroup && (
                <div
                  className={`rounded-xl border p-3 text-xs ${
                    bulkSelectedDestGroup.enrolledCount + activeBulkSelectedIds.length >
                    bulkSelectedDestGroup.maxCapacity
                      ? enforceCapacity
                        ? 'border-red-300 bg-red-50 text-red-950'
                        : 'border-amber-300 bg-amber-50 text-amber-950'
                      : 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                  }`}
                >
                  <p className="font-bold">
                    Destino: {formatAcademicGroupLabel(bulkSelectedDestGroup)} ·{' '}
                    {bulkSelectedDestGroup.campus.name} ({bulkSelectedDestGroup.shift.name})
                  </p>
                  <p className="mt-0.5 text-[11px]">
                    Cupo actual:{' '}
                    <strong>
                      {bulkSelectedDestGroup.enrolledCount}/{bulkSelectedDestGroup.maxCapacity}
                    </strong>{' '}
                    · Seleccionados: <strong>{activeBulkSelectedIds.length}</strong> · Proyección:{' '}
                    <strong>
                      {bulkSelectedDestGroup.enrolledCount + activeBulkSelectedIds.length}/
                      {bulkSelectedDestGroup.maxCapacity}
                    </strong>
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Barra de ejecución de Matrícula Masiva */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
        <div className="text-slate-700">
          <strong>{activeBulkSelectedIds.length}</strong> inscrito(s) seleccionado(s) de{' '}
          <strong>{bulkReadyCandidates.length}</strong> listo(s) para matricular
          {bulkSelectedDestGroup
            ? ` en ${formatAcademicGroupLabel(bulkSelectedDestGroup)} (${bulkSelectedDestGroup.campus.name})`
            : ' conservando su grupo asignado'}
          .
        </div>
        <div className="flex items-center gap-2">
          {activeBulkSelectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setBulkSelectedIds([])}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              Limpiar selección
            </button>
          )}
          <button
            type="button"
            disabled={bulkSubmitting || activeBulkSelectedIds.length === 0}
            onClick={handleExecuteBulkEnrollment}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            {bulkSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileCheck2 className="h-4 w-4" />
            )}
            {bulkSubmitting
              ? 'Matriculando lote (FOR UPDATE)...'
              : `Matricular Seleccionados (${activeBulkSelectedIds.length})`}
          </button>
        </div>
      </div>

      <DataTable
        title="Inscritos Seleccionables para Matrícula Masiva"
        exportFilename="matricula_masiva_inscritos"
        schoolName={schoolName}
        data={bulkCandidateInscriptions}
        getRowKey={(r) => r.id}
        searchPlaceholder="Refinar búsqueda rápida en resultados..."
        emptyMessage="No hay estudiantes inscritos que coincidan con los filtros de Origen."
        columns={[
          {
            key: 'select',
            header: 'Sel.',
            headerRender: () => (
              <input
                type="checkbox"
                aria-label="Seleccionar todos los inscritos listos"
                checked={allBulkReadySelected}
                disabled={bulkReadyCandidates.length === 0}
                onChange={(e) => {
                  if (e.target.checked) {
                    setBulkSelectedIds(bulkReadyCandidates.map((c) => c.id));
                  } else {
                    setBulkSelectedIds([]);
                  }
                }}
              />
            ),
            excludeFromExport: true,
            render: (r) => {
              const isReady = bulkReadyIdSet.has(r.id);
              return (
                <input
                  type="checkbox"
                  disabled={!isReady}
                  title={
                    isReady
                      ? 'Seleccionar para matricular en lote'
                      : r.formalizeBlockReason ?? 'Soluciona requisitos antes de matricular'
                  }
                  checked={activeBulkSelectedIds.includes(r.id)}
                  onChange={(e) => {
                    setBulkSelectedIds((prev) =>
                      e.target.checked
                        ? Array.from(new Set([...prev, r.id]))
                        : prev.filter((id) => id !== r.id),
                    );
                  }}
                />
              );
            },
          },
          {
            key: 'condition',
            header: 'Condición / Origen',
            render: (r) => {
              const cond =
                r.studentCondition ??
                getStudentConditionFromOrigin(r.originType, Boolean(r.previousEnrollmentId));
              return (
                <div>
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      cond === 'ANTIGUO'
                        ? 'bg-violet-100 text-violet-800'
                        : 'bg-sky-100 text-sky-800'
                    }`}
                  >
                    {cond}
                  </span>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {getEnrollmentOriginLabel(r.originType)}
                  </p>
                </div>
              );
            },
            exportValue: (r) =>
              `${r.studentCondition ?? 'NUEVO'} - ${getEnrollmentOriginLabel(r.originType)}`,
          },
          {
            key: 'student',
            header: 'Estudiante',
            render: (r) => (
              <div>
                <p className="font-semibold text-slate-900">{r.student.fullName}</p>
                <p className="font-mono text-[11px] text-slate-500">
                  {r.student.documentType} {r.student.documentNumber} · {r.enrollmentCode}
                </p>
              </div>
            ),
            exportValue: (r) => `${r.student.fullName} (${r.student.documentNumber})`,
          },
          {
            key: 'originGroup',
            header: 'Ubicación Actual (Origen)',
            render: (r) => (
              <div>
                <p className="font-medium text-slate-900">
                  {formatAcademicGroupLabel(r.academicGroup)}
                </p>
                <p className="text-[11px] text-slate-500">
                  {r.academicGroup.campus.name} · {r.academicGroup.shift.name}
                </p>
              </div>
            ),
            exportValue: (r) =>
              `${formatAcademicGroupLabel(r.academicGroup)} - ${r.academicGroup.campus.name}`,
          },
          {
            key: 'guardian',
            header: 'Acudiente',
            render: (r) =>
              r.primaryGuardian ? (
                <span className="text-xs text-slate-800">{r.primaryGuardian.fullName}</span>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                    <AlertTriangle className="h-3 w-3" />
                    Sin acudiente
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenQuickGuardian(r)}
                    title="Asignar o crear acudiente principal directamente sin salir de Matrícula Masiva"
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-50"
                  >
                    <UserPlus className="h-3 w-3" />
                    + Acudiente
                  </button>
                </div>
              ),
            exportValue: (r) => r.primaryGuardian?.fullName ?? 'Sin acudiente',
          },
          {
            key: 'readiness',
            header: 'Requisitos',
            render: (r) =>
              bulkReadyIdSet.has(r.id) ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" />
                  Listo
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800">
                  <AlertTriangle className="h-3 w-3" />
                  {r.formalizeBlockReason ?? 'Revisar antes'}
                </span>
              ),
            exportValue: (r) =>
              bulkReadyIdSet.has(r.id) ? 'Listo' : r.formalizeBlockReason ?? 'Bloqueado',
          },
        ]}
      />
    </div>
  );
}
