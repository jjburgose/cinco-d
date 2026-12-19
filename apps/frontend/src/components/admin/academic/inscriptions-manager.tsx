'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  Search,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  compareSimatGrades,
  compareSimatGroups,
  compareSimatShifts,
  type InstitutionalSettings,
} from '@cincod/shared-validation';
import type { AdminCampusItem } from '@/components/admin/campuses-manager';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import {
  EMPTY_INLINE_GUARDIAN_DRAFT,
  InlineGuardianPicker,
  toInlineGuardianPayload,
  validateInlineGuardianDraft,
  type InlineGuardianDraft,
} from './inline-guardian-picker';
import type {
  AcademicGroupItem,
  AcademicYearItem,
  EnrollmentItem,
  GradeLevelItem,
  GuardianItem,
  ShiftItem,
  StudentItem,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';

const DOC_TYPES = ['RC', 'TI', 'CC', 'CE', 'PPT', 'NES', 'PASAPORTE', 'OTHER'] as const;

interface InscriptionsManagerProps {
  token: string;
  schoolName?: string;
  campuses: AdminCampusItem[];
  institutionalSettings?: InstitutionalSettings;
  onFormalizeInscription: (inscription: EnrollmentItem) => void;
}

export function InscriptionsManager({
  token,
  schoolName,
  campuses,
  institutionalSettings,
  onFormalizeInscription,
}: InscriptionsManagerProps) {
  const toast = useToast();
  const [view, setView] = useState<'LIST' | 'WIZARD'>('LIST');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [years, setYears] = useState<AcademicYearItem[]>([]);
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [grades, setGrades] = useState<GradeLevelItem[]>([]);
  const [groups, setGroups] = useState<AcademicGroupItem[]>([]);
  const [guardians, setGuardians] = useState<GuardianItem[]>([]);
  const [inscriptions, setInscriptions] = useState<EnrollmentItem[]>([]);

  // Filtros en cascada bandeja
  const [yearFilter, setYearFilter] = useState('');
  const [campusFilter, setCampusFilter] = useState('');
  const [shiftFilter, setShiftFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [onlyMissingGuardian, setOnlyMissingGuardian] = useState(false);

  // Asistente 3 pasos (Paso 1: Oferta → Paso 2: Datos básicos estudiante → Paso 3: Acudiente opcional)
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [offerForm, setOfferForm] = useState({
    academicYearId: '',
    campusId: '',
    shiftId: '',
    gradeLevelId: '',
    academicGroupId: '',
    previousInstitution: '',
  });
  const [studentLookupLoading, setStudentLookupLoading] = useState(false);
  const [matchedStudent, setMatchedStudent] = useState<StudentItem | null>(null);
  const [studentForm, setStudentForm] = useState({
    documentType: 'TI' as (typeof DOC_TYPES)[number],
    documentNumber: '',
    firstName: '',
    middleName: '',
    lastName: '',
    secondLastName: '',
    birthDate: '',
    biologicalSex: 'UNSPECIFIED' as 'M' | 'F' | 'INTERSEX' | 'UNSPECIFIED',
    residenceAddress: '',
    residenceZone: 'URBANA' as 'URBANA' | 'RURAL',
  });
  const [guardianDraft, setGuardianDraft] = useState<InlineGuardianDraft>(
    EMPTY_INLINE_GUARDIAN_DRAFT,
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [yList, sList, gList, grpList, grdList, insList] = await Promise.all([
        apiFetch<AcademicYearItem[]>('/api/academic/years', { token }),
        apiFetch<ShiftItem[]>('/api/academic/shifts', { token }),
        apiFetch<GradeLevelItem[]>('/api/academic/grades', { token }),
        apiFetch<AcademicGroupItem[]>('/api/academic/groups', { token }),
        apiFetch<GuardianItem[]>('/api/guardians', { token }),
        apiFetch<EnrollmentItem[]>('/api/admissions/inscriptions', { token }),
      ]);
      setYears(yList);
      setShifts([...sList].sort(compareSimatShifts));
      setGrades([...gList].sort(compareSimatGrades));
      setGroups([...grpList].sort(compareSimatGroups));
      setGuardians(grdList);
      setInscriptions(insList);

      const curYear = yList.find((y) => y.isCurrent && !y.isClosed) ?? yList[0];
      if (curYear) {
        setYearFilter((prev) => prev || curYear.id);
      }
    } catch (err) {
      toast.error(
        'Error cargando inscripciones',
        err instanceof Error ? err.message : 'Verifica si el módulo Inscripciones está habilitado.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function openWizard() {
    const curYear =
      years.find((y) => y.id === yearFilter && !y.isClosed) ??
      years.find((y) => y.isCurrent && !y.isClosed) ??
      years.find((y) => !y.isClosed);
    const activeGroupsForYear = groups.filter(
      (g) => g.isActive && (!curYear || g.academicYearId === curYear.id),
    );
    const firstGrp = activeGroupsForYear[0];
    setOfferForm({
      academicYearId: curYear?.id ?? '',
      campusId: campusFilter || firstGrp?.campusId || campuses[0]?.id || '',
      shiftId: shiftFilter || firstGrp?.shiftId || shifts[0]?.id || '',
      gradeLevelId: gradeFilter || firstGrp?.gradeLevelId || grades[0]?.id || '',
      academicGroupId: '',
      previousInstitution: '',
    });
    setMatchedStudent(null);
    setStudentForm({
      documentType: 'TI',
      documentNumber: '',
      firstName: '',
      middleName: '',
      lastName: '',
      secondLastName: '',
      birthDate: '',
      biologicalSex: 'UNSPECIFIED',
      residenceAddress: '',
      residenceZone: 'URBANA',
    });
    setGuardianDraft(EMPTY_INLINE_GUARDIAN_DRAFT);
    setStep(1);
    setView('WIZARD');
  }

  async function handleLookupStudent() {
    if (studentForm.documentNumber.trim().length < 4) {
      toast.warning('Documento corto', 'Ingresa al menos 4 caracteres para consultar.');
      return;
    }
    setStudentLookupLoading(true);
    try {
      const res = await apiFetch<{ found: boolean; student: StudentItem | null }>(
        `/api/students/lookup?documentType=${encodeURIComponent(studentForm.documentType)}&documentNumber=${encodeURIComponent(studentForm.documentNumber.trim())}`,
        { token },
      );
      if (res.found && res.student) {
        setMatchedStudent(res.student);
        toast.info(
          'Estudiante encontrado en el directorio',
          `Se reutilizará la ficha de ${res.student.fullName} sin crear duplicados.`,
        );
      } else {
        setMatchedStudent(null);
        toast.info(
          'Documento nuevo',
          'No existe un estudiante con este documento. Completa los datos básicos.',
        );
      }
    } catch (err) {
      toast.error('Error buscando documento', err instanceof Error ? err.message : '');
    } finally {
      setStudentLookupLoading(false);
    }
  }

  async function handleCancelInscription(ins: EnrollmentItem) {
    try {
      await apiFetch(`/api/admissions/inscriptions/${ins.id}`, {
        method: 'DELETE',
        token,
      });
      toast.info('Inscripción anulada', `${ins.enrollmentCode} fue eliminada.`);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo anular la inscripción', err instanceof Error ? err.message : '');
    }
  }

  // Opciones en cascada para Paso 1 del Wizard
  const wizardYearGroups = useMemo(
    () =>
      groups.filter(
        (g) => g.isActive && (!offerForm.academicYearId || g.academicYearId === offerForm.academicYearId),
      ),
    [groups, offerForm.academicYearId],
  );

  const wizardMatchingGroups = useMemo(
    () =>
      wizardYearGroups.filter(
        (g) =>
          (!offerForm.campusId || g.campusId === offerForm.campusId) &&
          (!offerForm.shiftId || g.shiftId === offerForm.shiftId) &&
          (!offerForm.gradeLevelId || g.gradeLevelId === offerForm.gradeLevelId),
      ),
    [wizardYearGroups, offerForm.campusId, offerForm.shiftId, offerForm.gradeLevelId],
  );

  function goToStep2() {
    if (
      !offerForm.academicYearId ||
      !offerForm.campusId ||
      !offerForm.shiftId ||
      !offerForm.gradeLevelId
    ) {
      toast.warning(
        'Completa la oferta académica',
        'Selecciona Año Lectivo, Sede, Jornada y Grado.',
      );
      return;
    }
    if (wizardMatchingGroups.length === 0) {
      toast.warning(
        'Sin grupos configurados',
        'No hay grupos activos para esa combinación de Año, Sede, Jornada y Grado. Configúralos en Grupos y Cupos.',
      );
      return;
    }
    if (institutionalSettings?.requireGroupOnInscription && !offerForm.academicGroupId) {
      toast.warning(
        'Grupo obligatorio según Configuración Global',
        'Selecciona un grupo académico antes de continuar al siguiente paso.',
      );
      return;
    }
    setStep(2);
  }

  function goToStep3() {
    if (!matchedStudent) {
      if (studentForm.documentNumber.trim().length < 4) {
        toast.warning('Documento obligatorio', 'Ingresa el número de documento de identidad.');
        return;
      }
      if (studentForm.firstName.trim().length < 2 || studentForm.lastName.trim().length < 2) {
        toast.warning('Nombres obligatorios', 'Ingresa primer nombre y primer apellido.');
        return;
      }
      if (!studentForm.birthDate) {
        toast.warning('Fecha de nacimiento obligatoria', 'Indica la fecha de nacimiento del aspirante.');
        return;
      }
    }
    setStep(3);
  }

  async function submitInscription() {
    const guardianErr = validateInlineGuardianDraft(guardianDraft);
    if (guardianErr) {
      toast.warning('Revisa los datos del acudiente', guardianErr);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        academicYearId: offerForm.academicYearId,
        campusId: offerForm.campusId,
        shiftId: offerForm.shiftId,
        gradeLevelId: offerForm.gradeLevelId,
        academicGroupId: offerForm.academicGroupId || null,
        previousInstitution: offerForm.previousInstitution.trim() || null,
        ...(matchedStudent
          ? { existingStudentId: matchedStudent.id }
          : {
              student: {
                documentType: studentForm.documentType,
                documentNumber: studentForm.documentNumber.trim(),
                firstName: studentForm.firstName.trim(),
                middleName: studentForm.middleName.trim() || null,
                lastName: studentForm.lastName.trim(),
                secondLastName: studentForm.secondLastName.trim() || null,
                birthDate: studentForm.birthDate,
                biologicalSex: studentForm.biologicalSex,
                residenceAddress: studentForm.residenceAddress.trim() || null,
                residenceZone: studentForm.residenceZone || null,
              },
            }),
        guardian: toInlineGuardianPayload(guardianDraft),
      };

      const created = await apiFetch<{ enrollmentCode: string; missingGuardianWarning?: boolean }>(
        '/api/admissions/inscriptions',
        { method: 'POST', token, body: payload },
      );

      toast.success(
        'Inscripción registrada',
        created.missingGuardianWarning
          ? `${created.enrollmentCode} registrada (sin acudiente asignado todavía; podrás agregarlo al formalizar la matrícula).`
          : `${created.enrollmentCode} lista para formalizar matrícula.`,
      );
      await loadAll();
      setView('LIST');
    } catch (err) {
      toast.error('No se pudo registrar la inscripción', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  // Filtrado de bandeja
  const filteredInscriptions = inscriptions.filter((ins) => {
    if (yearFilter && ins.academicYearId !== yearFilter) return false;
    if (campusFilter && ins.academicGroup.campus.id !== campusFilter) return false;
    if (shiftFilter && ins.academicGroup.shift.id !== shiftFilter) return false;
    if (gradeFilter && ins.academicGroup.gradeLevel.id !== gradeFilter) return false;
    if (groupFilter && ins.academicGroupId !== groupFilter) return false;
    if (onlyMissingGuardian && !ins.missingGuardianWarning) return false;
    return true;
  });

  const missingGuardianTotal = filteredInscriptions.filter((i) => i.missingGuardianWarning).length;
  const selectedWizardGroup = useMemo(
    () => groups.find((g) => g.id === offerForm.academicGroupId) ?? null,
    [groups, offerForm.academicGroupId],
  );
  const enforceCapacity = Boolean(institutionalSettings?.enforceGroupCapacity);
  const requireGroupOnInscription = Boolean(institutionalSettings?.requireGroupOnInscription);

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Inscripciones y Admisiones</h1>
        <p className="text-xs text-slate-500">
          Registra aspirantes en 3 pasos (Oferta Académica → Datos básicos del estudiante → Acudiente
          opcional). Los inscritos no descuentan cupo definitivo hasta formalizar su matrícula.
        </p>
      </div>

      <FormTabs
        activeTab={view}
        onChange={(id) => {
          const next = id as 'LIST' | 'WIZARD';
          if (next === 'WIZARD') openWizard();
          else setView('LIST');
        }}
        tabs={[
          {
            id: 'LIST',
            label: 'Bandeja de Inscritos',
            icon: ClipboardList,
            badgeCount: filteredInscriptions.length,
          },
          {
            id: 'WIZARD',
            label: 'Nueva Inscripción (3 Pasos)',
            icon: UserPlus,
          },
        ]}
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : view === 'LIST' ? (
        <div className="space-y-4">
          {/* Filtros en cascada: Año → Sede → Jornada → Grado | Grupo separado */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Año Lectivo">
                <SearchableSelect
                  value={yearFilter}
                  onChange={(e) => {
                    setYearFilter(e.target.value);
                    setGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos los años</option>
                  {years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.yearCode} — {y.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Sede">
                <SearchableSelect
                  value={campusFilter}
                  onChange={(e) => {
                    setCampusFilter(e.target.value);
                    setGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todas las sedes</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Jornada">
                <SearchableSelect
                  value={shiftFilter}
                  onChange={(e) => {
                    setShiftFilter(e.target.value);
                    setGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todas las jornadas</option>
                  {shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Grado">
                <SearchableSelect
                  value={gradeFilter}
                  onChange={(e) => {
                    setGradeFilter(e.target.value);
                    setGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos los grados</option>
                  {grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-200/80 pt-3">
              <FormField label="Grupo Académico" className="min-w-[240px] flex-1 sm:max-w-sm">
                <SearchableSelect
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos los grupos</option>
                  {groups
                    .filter(
                      (g) =>
                        (!yearFilter || g.academicYearId === yearFilter) &&
                        (!campusFilter || g.campusId === campusFilter) &&
                        (!shiftFilter || g.shiftId === shiftFilter) &&
                        (!gradeFilter || g.gradeLevelId === gradeFilter),
                    )
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.code}) — {g.enrolledCount}/{g.maxCapacity}
                      </option>
                    ))}
                </SearchableSelect>
              </FormField>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-semibold text-amber-900">
                <input
                  type="checkbox"
                  checked={onlyMissingGuardian}
                  onChange={(e) => setOnlyMissingGuardian(e.target.checked)}
                />
                Solo sin acudiente ({missingGuardianTotal})
              </label>
            </div>
          </div>

          <DataTable
            title="Aspirantes Inscritos Pendientes de Matrícula"
            exportFilename="inscripciones_aspirantes"
            schoolName={schoolName}
            data={filteredInscriptions}
            getRowKey={(r) => r.id}
            searchPlaceholder="Buscar por código, aspirante, documento, grado o sede..."
            emptyMessage="No hay inscripciones pendientes para los filtros actuales."
            columns={[
              {
                key: 'code',
                header: 'Inscripción / Año',
                render: (r) => (
                  <div>
                    <p className="font-mono font-bold text-indigo-900">{r.enrollmentCode}</p>
                    <p className="text-[11px] text-slate-500">
                      {r.academicYear.yearCode} · {r.enrolledAt.slice(0, 10)}
                    </p>
                  </div>
                ),
                exportValue: (r) => `${r.enrollmentCode} (${r.academicYear.yearCode})`,
              },
              {
                key: 'student',
                header: 'Estudiante / Aspirante',
                render: (r) => (
                  <div>
                    <p className="font-semibold text-slate-900">{r.student.fullName}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {r.student.documentType} {r.student.documentNumber}
                    </p>
                  </div>
                ),
                exportValue: (r) =>
                  `${r.student.fullName} (${r.student.documentType} ${r.student.documentNumber})`,
              },
              {
                key: 'offer',
                header: 'Oferta (Sede / Jornada / Grado / Grupo)',
                render: (r) => (
                  <div>
                    <p className="font-medium text-slate-900">
                      {r.academicGroup.gradeLevel.name} · {r.academicGroup.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {r.academicGroup.campus.name} · {r.academicGroup.shift.name}
                    </p>
                  </div>
                ),
                exportValue: (r) =>
                  `${r.academicGroup.campus.name} / ${r.academicGroup.shift.name} / ${r.academicGroup.gradeLevel.name} / ${r.academicGroup.name}`,
              },
              {
                key: 'guardian',
                header: 'Acudiente Principal',
                render: (r) =>
                  r.primaryGuardian ? (
                    <div>
                      <p className="flex items-center gap-1 font-medium text-slate-900">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                        {r.primaryGuardian.fullName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {r.primaryGuardian.relationship} · {r.primaryGuardian.phone || 'Sin tel'}
                      </p>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                      <AlertTriangle className="h-3 w-3" />
                      Sin acudiente
                    </span>
                  ),
                exportValue: (r) =>
                  r.primaryGuardian
                    ? `${r.primaryGuardian.fullName} (${r.primaryGuardian.phone || ''})`
                    : 'Sin acudiente',
              },
              {
                key: 'actions',
                header: 'Acciones',
                excludeFromExport: true,
                render: (r) => (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => onFormalizeInscription(r)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      <FileCheck2 className="h-3 w-3" />
                      Formalizar Matrícula
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCancelInscription(r)}
                      title="Anular inscripción pendiente"
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ),
              },
            ]}
          />
        </div>
      ) : (
        /* ASISTENTE DE INSCRIPCIÓN EN 3 PASOS */
        <div className="space-y-6">
          {/* Indicador de pasos */}
          <div className="grid gap-2 sm:grid-cols-3">
            {[
              { num: 1 as const, title: 'Paso 1: Oferta Académica', desc: 'Año, Sede, Jornada, Grado y Grupo' },
              { num: 2 as const, title: 'Paso 2: Datos del Estudiante', desc: 'Tarjeta de identidad / datos básicos' },
              { num: 3 as const, title: 'Paso 3: Acudiente (Opcional)', desc: 'Reutilizar, crear u omitir' },
            ].map((s) => (
              <div
                key={s.num}
                className={`rounded-xl border px-4 py-3 text-xs transition ${
                  step === s.num
                    ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                    : step > s.num
                      ? 'border-emerald-200 bg-emerald-50/50'
                      : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                      step === s.num
                        ? 'bg-blue-600 text-white'
                        : step > s.num
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {step > s.num ? '✓' : s.num}
                  </span>
                  <strong className="text-slate-900">{s.title}</strong>
                </div>
                <p className="mt-1 pl-7 text-[11px] text-slate-600">{s.desc}</p>
              </div>
            ))}
          </div>

          {/* PASO 1: OFERTA ACADÉMICA */}
          {step === 1 && (
            <div className="space-y-5 rounded-xl border border-slate-200 p-5">
              {/* Fila 1: Año Lectivo, Sede, Jornada y Grado */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField label="Año Lectivo" required>
                  <SearchableSelect
                    value={offerForm.academicYearId}
                    onChange={(e) =>
                      setOfferForm({
                        ...offerForm,
                        academicYearId: e.target.value,
                        academicGroupId: '',
                      })
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="">Selecciona año abierto...</option>
                    {years
                      .filter((y) => !y.isClosed)
                      .map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.yearCode} — {y.name} {y.isCurrent ? '(Vigente)' : ''}
                        </option>
                      ))}
                  </SearchableSelect>
                </FormField>

                <FormField label="Sede Educativa" required>
                  <SearchableSelect
                    value={offerForm.campusId}
                    onChange={(e) =>
                      setOfferForm({ ...offerForm, campusId: e.target.value, academicGroupId: '' })
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="">Selecciona sede...</option>
                    {campuses
                      .filter((c) => c.isActive)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                  </SearchableSelect>
                </FormField>

                <FormField label="Jornada" required>
                  <SearchableSelect
                    value={offerForm.shiftId}
                    onChange={(e) =>
                      setOfferForm({ ...offerForm, shiftId: e.target.value, academicGroupId: '' })
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="">Selecciona jornada...</option>
                    {shifts
                      .filter((s) => s.isActive)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                  </SearchableSelect>
                </FormField>

                <FormField label="Grado / CLEI" required>
                  <SearchableSelect
                    value={offerForm.gradeLevelId}
                    onChange={(e) =>
                      setOfferForm({
                        ...offerForm,
                        gradeLevelId: e.target.value,
                        academicGroupId: '',
                      })
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="">Selecciona grado...</option>
                    {grades
                      .filter((g) => g.isActive)
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.code})
                        </option>
                      ))}
                  </SearchableSelect>
                </FormField>
              </div>

              {/* Fila 2: Select separado de Grupo + Institución de procedencia */}
              <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2">
                <FormField
                  label={
                    requireGroupOnInscription
                      ? 'Grupo Académico (obligatorio)'
                      : 'Grupo Académico (opcional — también puedes elegirlo abajo)'
                  }
                  required={requireGroupOnInscription}
                  hint={
                    requireGroupOnInscription
                      ? 'La Configuración Global exige elegir un grupo desde la inscripción.'
                      : 'Puedes seleccionar un grupo aquí, hacer clic en una tarjeta abajo o dejarlo automático.'
                  }
                >
                  <SearchableSelect
                    value={offerForm.academicGroupId}
                    onChange={(e) => {
                      const gid = e.target.value;
                      const grp = groups.find((g) => g.id === gid);
                      setOfferForm((prev) => ({
                        ...prev,
                        academicGroupId: gid,
                        ...(grp
                          ? {
                              campusId: grp.campusId,
                              shiftId: grp.shiftId,
                              gradeLevelId: grp.gradeLevelId,
                            }
                          : {}),
                      }));
                    }}
                    className={fieldInputClass(false)}
                  >
                    <option value="">
                      {requireGroupOnInscription
                        ? 'Selecciona un grupo...'
                        : 'Automático (definir al formalizar matrícula)'}
                    </option>
                    {wizardMatchingGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.code}) — {g.enrolledCount}/{g.maxCapacity} mat. ·{' '}
                        {g.inscribedCount ?? 0} ins.
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>

                <FormField label="Institución de Procedencia (opcional)">
                  <input
                    value={offerForm.previousInstitution}
                    onChange={(e) =>
                      setOfferForm({ ...offerForm, previousInstitution: e.target.value })
                    }
                    placeholder="Colegio anterior"
                    className={fieldInputClass(false)}
                  />
                </FormField>
              </div>

              {/* Advertencia no bloqueante si el grupo seleccionado tiene cupo lleno */}
              {selectedWizardGroup &&
                selectedWizardGroup.enrolledCount >= selectedWizardGroup.maxCapacity && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <p className="font-bold">
                        Advertencia: el grupo {selectedWizardGroup.name} alcanzó su cupo máximo (
                        {selectedWizardGroup.enrolledCount}/{selectedWizardGroup.maxCapacity})
                      </p>
                      <p className="mt-0.5 text-amber-800">
                        {enforceCapacity
                          ? 'La inscripción puede registrarse, pero Configuración Global tiene activo el bloqueo estricto de cupos al formalizar matrícula.'
                          : 'El cupo es informativo según Configuración Global: puedes continuar con la inscripción y matricular en sobrecupo si lo autoriza la institución.'}
                      </p>
                    </div>
                  </div>
                )}

              {/* Parte inferior: Grupos y cupos para el grado seleccionado (clicables para seleccionar) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-slate-900">
                    Grupos y cupos disponibles
                    {offerForm.gradeLevelId
                      ? ` — ${grades.find((g) => g.id === offerForm.gradeLevelId)?.name ?? ''} (${wizardMatchingGroups.length})`
                      : ''}
                  </p>
                  {offerForm.academicGroupId && !requireGroupOnInscription && (
                    <button
                      type="button"
                      onClick={() => setOfferForm((p) => ({ ...p, academicGroupId: '' }))}
                      className="text-[11px] font-semibold text-blue-700 hover:underline"
                    >
                      Limpiar selección de grupo
                    </button>
                  )}
                </div>

                {!offerForm.gradeLevelId ? (
                  <p className="mt-2 text-slate-500">
                    Selecciona un <strong>Grado</strong> arriba para listar todos sus grupos y
                    cupos disponibles. Haz clic en cualquier grupo para seleccionarlo.
                  </p>
                ) : wizardMatchingGroups.length === 0 ? (
                  <p className="mt-2 text-amber-800">
                    No hay grupos activos configurados para esta combinación. Configúralos primero en{' '}
                    <strong>Configuración → Grupos y Cupos</strong>.
                  </p>
                ) : (
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {wizardMatchingGroups.map((g) => {
                      const isSelected = offerForm.academicGroupId === g.id;
                      const isFull = g.enrolledCount >= g.maxCapacity;
                      const pct =
                        g.maxCapacity > 0
                          ? Math.min(100, Math.round((g.enrolledCount / g.maxCapacity) * 100))
                          : 0;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() =>
                            setOfferForm((prev) => ({
                              ...prev,
                              campusId: g.campusId,
                              shiftId: g.shiftId,
                              gradeLevelId: g.gradeLevelId,
                              academicGroupId:
                                prev.academicGroupId === g.id && !requireGroupOnInscription
                                  ? ''
                                  : g.id,
                            }))
                          }
                          className={`rounded-xl border p-3 text-left transition ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50/90 ring-2 ring-blue-500/40'
                              : isFull
                                ? 'border-amber-300 bg-amber-50/40 hover:border-amber-400'
                                : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-900">
                                {g.name}{' '}
                                <span className="font-mono text-[11px] font-normal text-slate-500">
                                  ({g.code})
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {g.campus.name} · {g.shift.name}
                              </p>
                            </div>
                            {isSelected ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                <CheckCircle2 className="h-3 w-3" />
                                Elegido
                              </span>
                            ) : isFull ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                <AlertTriangle className="h-3 w-3" />
                                Cupo lleno
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                {g.availableSeats} disp.
                              </span>
                            )}
                          </div>

                          <div className="mt-2 flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-slate-800">
                              Matriculados: {g.enrolledCount}/{g.maxCapacity}
                            </span>
                            <span className="font-medium text-indigo-700">
                              Inscritos: {g.inscribedCount ?? 0}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${
                                isFull
                                  ? 'bg-amber-500'
                                  : pct >= 85
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-600'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setView('LIST')}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={goToStep2}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  Siguiente: Datos del Estudiante
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* PASO 2: DATOS BÁSICOS DEL ESTUDIANTE */}
          {step === 2 && (
            <div className="space-y-4 rounded-xl border border-slate-200 p-5">
              {/* Buscador por documento para evitar duplicados */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4">
                <p className="text-xs font-bold text-blue-950">
                  Consulta por documento de identidad (evita duplicados)
                </p>
                <div className="mt-2.5 grid gap-3 sm:grid-cols-4">
                  <FormField label="Tipo de Documento" required>
                    <SearchableSelect
                      value={studentForm.documentType}
                      onChange={(e) => {
                        setMatchedStudent(null);
                        setStudentForm({
                          ...studentForm,
                          documentType: e.target.value as (typeof DOC_TYPES)[number],
                        });
                      }}
                      className={fieldInputClass(false)}
                    >
                      {DOC_TYPES.map((dt) => (
                        <option key={dt} value={dt}>
                          {dt}
                        </option>
                      ))}
                    </SearchableSelect>
                  </FormField>

                  <FormField label="Número de Documento" required className="sm:col-span-2">
                    <input
                      value={studentForm.documentNumber}
                      onChange={(e) => {
                        setMatchedStudent(null);
                        setStudentForm({ ...studentForm, documentNumber: e.target.value });
                      }}
                      placeholder="Número de Tarjeta de Identidad / Registro Civil"
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  <div className="flex items-end">
                    <button
                      type="button"
                      disabled={studentLookupLoading}
                      onClick={handleLookupStudent}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50"
                    >
                      <Search className="h-3.5 w-3.5" />
                      {studentLookupLoading ? 'Buscando...' : 'Verificar Documento'}
                    </button>
                  </div>
                </div>
              </div>

              {matchedStudent ? (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <UserCheck className="h-4 w-4 text-emerald-700" />
                      <strong className="text-sm">{matchedStudent.fullName}</strong>
                      <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] font-semibold">
                        {matchedStudent.studentCode}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMatchedStudent(null)}
                      className="text-[11px] font-semibold text-emerald-800 underline"
                    >
                      Usar otro documento
                    </button>
                  </div>
                  <p className="mt-1.5 text-emerald-800">
                    Documento: {matchedStudent.documentType} {matchedStudent.documentNumber} ·
                    Acudientes vinculados: <strong>{matchedStudent.guardians?.length ?? 0}</strong>
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField label="Primer Nombre" required>
                    <input
                      value={studentForm.firstName}
                      onChange={(e) => setStudentForm({ ...studentForm, firstName: e.target.value })}
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Segundo Nombre">
                    <input
                      value={studentForm.middleName}
                      onChange={(e) => setStudentForm({ ...studentForm, middleName: e.target.value })}
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Primer Apellido" required>
                    <input
                      value={studentForm.lastName}
                      onChange={(e) => setStudentForm({ ...studentForm, lastName: e.target.value })}
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Segundo Apellido">
                    <input
                      value={studentForm.secondLastName}
                      onChange={(e) =>
                        setStudentForm({ ...studentForm, secondLastName: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Fecha de Nacimiento" required>
                    <input
                      type="date"
                      value={studentForm.birthDate}
                      onChange={(e) => setStudentForm({ ...studentForm, birthDate: e.target.value })}
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Sexo Biológico">
                    <SearchableSelect
                      value={studentForm.biologicalSex}
                      onChange={(e) =>
                        setStudentForm({
                          ...studentForm,
                          biologicalSex: e.target.value as typeof studentForm.biologicalSex,
                        })
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="UNSPECIFIED">Sin especificar</option>
                      <option value="F">Femenino (F)</option>
                      <option value="M">Masculino (M)</option>
                      <option value="INTERSEX">Intersexual</option>
                    </SearchableSelect>
                  </FormField>
                  <FormField label="Dirección de Residencia (opcional)" className="sm:col-span-2">
                    <input
                      value={studentForm.residenceAddress}
                      onChange={(e) =>
                        setStudentForm({ ...studentForm, residenceAddress: e.target.value })
                      }
                      placeholder="Dirección / Barrio / Vereda"
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                  <FormField label="Zona de Residencia">
                    <SearchableSelect
                      value={studentForm.residenceZone}
                      onChange={(e) =>
                        setStudentForm({
                          ...studentForm,
                          residenceZone: e.target.value as 'URBANA' | 'RURAL',
                        })
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="URBANA">URBANA</option>
                      <option value="RURAL">RURAL</option>
                    </SearchableSelect>
                  </FormField>
                </div>
              )}

              <div className="flex justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Anterior
                </button>
                <button
                  type="button"
                  onClick={goToStep3}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  Siguiente: Acudiente (Opcional)
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* PASO 3: ACUDIENTE OPCIONAL Y CONFIRMACIÓN */}
          {step === 3 && (
            <div className="space-y-4 rounded-xl border border-slate-200 p-5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <p className="font-bold text-slate-900">Resumen de Inscripción</p>
                <p className="mt-1 text-slate-700">
                  <strong>Aspirante:</strong>{' '}
                  {matchedStudent
                    ? `${matchedStudent.fullName} (${matchedStudent.documentType} ${matchedStudent.documentNumber})`
                    : `${studentForm.firstName} ${studentForm.lastName} (${studentForm.documentType} ${studentForm.documentNumber})`}
                </p>
                <p className="mt-0.5 text-slate-600">
                  <strong>Oferta:</strong>{' '}
                  {years.find((y) => y.id === offerForm.academicYearId)?.name} ·{' '}
                  {campuses.find((c) => c.id === offerForm.campusId)?.name} ·{' '}
                  {shifts.find((s) => s.id === offerForm.shiftId)?.name} ·{' '}
                  {grades.find((g) => g.id === offerForm.gradeLevelId)?.name}
                </p>
              </div>

              <InlineGuardianPicker
                token={token}
                guardians={guardians}
                draft={guardianDraft}
                onChange={setGuardianDraft}
                existingStudentId={matchedStudent?.id}
                existingStudentGuardians={matchedStudent?.guardians ?? []}
                onStudentGuardiansChanged={async () => {
                  await loadAll();
                  if (matchedStudent) {
                    const refreshed = await apiFetch<{ found: boolean; student: StudentItem | null }>(
                      `/api/students/lookup?documentType=${encodeURIComponent(matchedStudent.documentType)}&documentNumber=${encodeURIComponent(matchedStudent.documentNumber)}`,
                      { token },
                    );
                    if (refreshed.found && refreshed.student) setMatchedStudent(refreshed.student);
                  }
                }}
                allowSkip
                skipLabel="El acudiente es opcional en la inscripción; podrás asignarlo después al matricular."
              />

              <div className="flex justify-between gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={submitInscription}
                  className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {saving ? 'Registrando...' : 'Confirmar Inscripción'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
