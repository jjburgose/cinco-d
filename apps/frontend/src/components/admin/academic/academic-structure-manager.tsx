'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  Hash,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Star,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { AdminCampusItem } from '@/components/admin/campuses-manager';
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
import type {
  AcademicGroupItem,
  AcademicYearItem,
  GradeLevelItem,
  ShiftItem,
  TeacherProfileItem,
} from './types';

export type StructureTabKey = 'YEARS' | 'SHIFTS' | 'GRADES' | 'GROUPS';

interface AcademicStructureManagerProps {
  token: string;
  schoolName?: string;
  campuses: AdminCampusItem[];
  initialTab?: StructureTabKey;
}

const EDUCATION_LEVEL_LABELS: Record<string, string> = {
  PREESCOLAR: 'Preescolar',
  BASICA_PRIMARIA: 'Básica Primaria',
  BASICA_SECUNDARIA: 'Básica Secundaria',
  MEDIA: 'Educación Media',
  CLEI: 'CLEI (Adultos)',
  OTRO: 'Otro',
};

const EDUCATION_MODE_LABELS: Record<string, string> = {
  TRADITIONAL: 'Tradicional',
  CLEI: 'CLEI',
  FLEXIBLE_MODEL: 'Modelo Flexible',
  OTHER: 'Otro',
};

const MEDIA_CHAR_LABELS: Record<string, string> = {
  ACADEMIC: 'Académica',
  TECHNICAL: 'Técnica',
  NOT_APPLICABLE: 'No aplica',
};

function toDateInput(iso?: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function AcademicStructureManager({
  token,
  schoolName,
  campuses,
  initialTab = 'YEARS',
}: AcademicStructureManagerProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<StructureTabKey>(initialTab);
  const [loading, setLoading] = useState(true);

  const [years, setYears] = useState<AcademicYearItem[]>([]);
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [grades, setGrades] = useState<GradeLevelItem[]>([]);
  const [groups, setGroups] = useState<AcademicGroupItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherProfileItem[]>([]);

  // Filtros de grupos
  const [groupYearFilter, setGroupYearFilter] = useState('');
  const [groupCampusFilter, setGroupCampusFilter] = useState('');

  // Form Año Lectivo
  const [showYearForm, setShowYearForm] = useState(false);
  const [editingYearId, setEditingYearId] = useState<string | null>(null);
  const [yearForm, setYearForm] = useState({
    yearCode: new Date().getFullYear(),
    name: `Año Lectivo ${new Date().getFullYear()}`,
    startsAt: `${new Date().getFullYear()}-01-15`,
    endsAt: `${new Date().getFullYear()}-11-30`,
    isCurrent: true,
    isClosed: false,
  });
  const [yearErrors, setYearErrors] = useState<FieldErrors>({});

  // Form Jornada
  const [showShiftForm, setShowShiftForm] = useState(false);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [shiftForm, setShiftForm] = useState({
    code: '',
    name: '',
    simatCode: '',
    startsTime: '06:30',
    endsTime: '12:30',
    isActive: true,
  });
  const [shiftErrors, setShiftErrors] = useState<FieldErrors>({});

  // Form Grado / CLEI
  const [showGradeForm, setShowGradeForm] = useState(false);
  const [editingGradeId, setEditingGradeId] = useState<string | null>(null);
  const [gradeForm, setGradeForm] = useState({
    code: '',
    name: '',
    simatGradeCode: '',
    educationLevel: 'BASICA_PRIMARIA',
    educationMode: 'TRADITIONAL' as 'TRADITIONAL' | 'CLEI' | 'FLEXIBLE_MODEL' | 'OTHER',
    mediaCharacter: 'NOT_APPLICABLE' as 'ACADEMIC' | 'TECHNICAL' | 'NOT_APPLICABLE',
    specialtyCode: '',
    methodologyCode: '',
    sortOrder: 0,
    isActive: true,
  });
  const [gradeErrors, setGradeErrors] = useState<FieldErrors>({});

  // Form Grupo Académico
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [groupFormSubTab, setGroupFormSubTab] = useState<'BASE' | 'CAPACITY'>('BASE');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupForm, setGroupForm] = useState({
    academicYearId: '',
    campusId: '',
    shiftId: '',
    gradeLevelId: '',
    code: '',
    name: '',
    homeroomTeacherId: '',
    maxCapacity: 35,
    isActive: true,
  });
  const [groupErrors, setGroupErrors] = useState<FieldErrors>({});

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [yList, sList, gList, grpList, tList] = await Promise.all([
        apiFetch<AcademicYearItem[]>('/api/academic/years', { token }),
        apiFetch<ShiftItem[]>('/api/academic/shifts', { token }),
        apiFetch<GradeLevelItem[]>('/api/academic/grades', { token }),
        apiFetch<AcademicGroupItem[]>('/api/academic/groups', { token }),
        apiFetch<TeacherProfileItem[]>('/api/academic/teachers', { token }),
      ]);
      setYears(yList);
      setShifts(sList);
      setGrades(gList);
      setGroups(grpList);
      setTeachers(tList);

      const curYear = yList.find((y) => y.isCurrent) ?? yList[0];
      if (curYear && !groupYearFilter) {
        setGroupYearFilter(curYear.id);
      }
    } catch (err) {
      toast.error(
        'Error cargando estructura académica',
        err instanceof Error ? err.message : 'Verifica tu conexión.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast, groupYearFilter]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // ---------------------------------------------------------------------------
  // HANDLERS: AÑOS LECTIVOS
  // ---------------------------------------------------------------------------

  function openNewYear() {
    const nextYear =
      years.length > 0 ? Math.max(...years.map((y) => y.yearCode)) + 1 : new Date().getFullYear();
    setEditingYearId(null);
    setYearForm({
      yearCode: nextYear,
      name: `Año Lectivo ${nextYear}`,
      startsAt: `${nextYear}-01-15`,
      endsAt: `${nextYear}-11-30`,
      isCurrent: years.length === 0,
      isClosed: false,
    });
    setYearErrors({});
    setShowYearForm(true);
  }

  function openEditYear(y: AcademicYearItem) {
    setEditingYearId(y.id);
    setYearForm({
      yearCode: y.yearCode,
      name: y.name,
      startsAt: toDateInput(y.startsAt),
      endsAt: toDateInput(y.endsAt),
      isCurrent: y.isCurrent,
      isClosed: y.isClosed,
    });
    setYearErrors({});
    setShowYearForm(true);
  }

  async function submitYear(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (yearForm.yearCode < 2000 || yearForm.yearCode > 2100) errs.yearCode = 'Año entre 2000 y 2100.';
    if (yearForm.name.trim().length < 3) errs.name = 'Nombre mínimo 3 caracteres.';
    if (!yearForm.startsAt) errs.startsAt = 'Fecha de inicio obligatoria.';
    if (!yearForm.endsAt) errs.endsAt = 'Fecha de fin obligatoria.';
    if (yearForm.startsAt && yearForm.endsAt && yearForm.endsAt <= yearForm.startsAt) {
      errs.endsAt = 'Debe ser posterior a la fecha de inicio.';
    }
    if (Object.keys(errs).length > 0) {
      setYearErrors(errs);
      toast.warning('Revisa los campos marcados', 'Corrige las fechas o el nombre del año lectivo.');
      return;
    }

    try {
      if (editingYearId) {
        await apiFetch(`/api/academic/years/${editingYearId}`, {
          method: 'PATCH',
          token,
          body: yearForm,
        });
        toast.success('Año lectivo actualizado', `${yearForm.name} guardado correctamente.`);
      } else {
        await apiFetch('/api/academic/years', {
          method: 'POST',
          token,
          body: yearForm,
        });
        toast.success('Año lectivo creado', `${yearForm.name} quedó registrado.`);
      }
      setShowYearForm(false);
      await loadAll();
    } catch (err) {
      setYearErrors(extractFieldErrors(err));
      toast.error('Error guardando año lectivo', err instanceof Error ? err.message : '');
    }
  }

  async function handleSetCurrentYear(y: AcademicYearItem) {
    try {
      await apiFetch(`/api/academic/years/${y.id}/set-current`, { method: 'POST', token });
      toast.success('Año vigente actualizado', `${y.name} es ahora el año lectivo activo.`);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo activar el año', err instanceof Error ? err.message : '');
    }
  }

  async function handleDeleteYear(y: AcademicYearItem) {
    try {
      await apiFetch(`/api/academic/years/${y.id}`, { method: 'DELETE', token });
      toast.success('Año lectivo archivado', `${y.name} fue retirado.`);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo archivar el año', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // HANDLERS: JORNADAS
  // ---------------------------------------------------------------------------

  function openNewShift() {
    setEditingShiftId(null);
    setShiftForm({
      code: '',
      name: '',
      simatCode: '',
      startsTime: '06:30',
      endsTime: '12:30',
      isActive: true,
    });
    setShiftErrors({});
    setShowShiftForm(true);
  }

  function openEditShift(s: ShiftItem) {
    setEditingShiftId(s.id);
    setShiftForm({
      code: s.code,
      name: s.name,
      simatCode: s.simatCode ?? '',
      startsTime: s.startsTime ?? '',
      endsTime: s.endsTime ?? '',
      isActive: s.isActive,
    });
    setShiftErrors({});
    setShowShiftForm(true);
  }

  async function submitShift(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const code = shiftForm.code.trim().toUpperCase();
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) errs.code = 'Usa letras mayúsculas, números o guiones.';
    if (shiftForm.name.trim().length < 2) errs.name = 'Mínimo 2 caracteres.';
    if (Object.keys(errs).length > 0) {
      setShiftErrors(errs);
      toast.warning('Revisa los campos de la jornada');
      return;
    }

    const payload = {
      code,
      name: shiftForm.name.trim(),
      simatCode: shiftForm.simatCode.trim() || null,
      startsTime: shiftForm.startsTime.trim() || null,
      endsTime: shiftForm.endsTime.trim() || null,
      isActive: shiftForm.isActive,
    };

    try {
      if (editingShiftId) {
        await apiFetch(`/api/academic/shifts/${editingShiftId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Jornada actualizada', payload.name);
      } else {
        await apiFetch('/api/academic/shifts', { method: 'POST', token, body: payload });
        toast.success('Jornada creada', payload.name);
      }
      setShowShiftForm(false);
      await loadAll();
    } catch (err) {
      setShiftErrors(extractFieldErrors(err));
      toast.error('Error guardando jornada', err instanceof Error ? err.message : '');
    }
  }

  async function handleDeleteShift(s: ShiftItem) {
    try {
      await apiFetch(`/api/academic/shifts/${s.id}`, { method: 'DELETE', token });
      toast.success('Jornada eliminada', s.name);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo eliminar la jornada', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // HANDLERS: GRADOS / CLEI
  // ---------------------------------------------------------------------------

  function openNewGrade() {
    setEditingGradeId(null);
    setGradeForm({
      code: '',
      name: '',
      simatGradeCode: '',
      educationLevel: 'BASICA_PRIMARIA',
      educationMode: 'TRADITIONAL',
      mediaCharacter: 'NOT_APPLICABLE',
      specialtyCode: '',
      methodologyCode: '',
      sortOrder: grades.length,
      isActive: true,
    });
    setGradeErrors({});
    setShowGradeForm(true);
  }

  function openEditGrade(g: GradeLevelItem) {
    setEditingGradeId(g.id);
    setGradeForm({
      code: g.code,
      name: g.name,
      simatGradeCode: g.simatGradeCode ?? '',
      educationLevel: g.educationLevel,
      educationMode: g.educationMode,
      mediaCharacter: g.mediaCharacter,
      specialtyCode: g.specialtyCode ?? '',
      methodologyCode: g.methodologyCode ?? '',
      sortOrder: g.sortOrder,
      isActive: g.isActive,
    });
    setGradeErrors({});
    setShowGradeForm(true);
  }

  async function submitGrade(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const code = gradeForm.code.trim().toUpperCase();
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) errs.code = 'Usa letras mayúsculas, números o guion bajo.';
    if (gradeForm.name.trim().length < 2) errs.name = 'Nombre mínimo 2 caracteres.';
    if (Object.keys(errs).length > 0) {
      setGradeErrors(errs);
      toast.warning('Revisa los campos del grado');
      return;
    }

    const payload = {
      ...gradeForm,
      code,
      name: gradeForm.name.trim(),
      simatGradeCode: gradeForm.simatGradeCode.trim() || null,
      specialtyCode: gradeForm.specialtyCode.trim() || null,
      methodologyCode: gradeForm.methodologyCode.trim() || null,
    };

    try {
      if (editingGradeId) {
        await apiFetch(`/api/academic/grades/${editingGradeId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Grado actualizado', payload.name);
      } else {
        await apiFetch('/api/academic/grades', { method: 'POST', token, body: payload });
        toast.success('Grado / CLEI creado', payload.name);
      }
      setShowGradeForm(false);
      await loadAll();
    } catch (err) {
      setGradeErrors(extractFieldErrors(err));
      toast.error('Error guardando grado', err instanceof Error ? err.message : '');
    }
  }

  async function handleDeleteGrade(g: GradeLevelItem) {
    try {
      await apiFetch(`/api/academic/grades/${g.id}`, { method: 'DELETE', token });
      toast.success('Grado archivado', g.name);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo archivar el grado', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // HANDLERS: GRUPOS ACADÉMICOS Y CUPOS
  // ---------------------------------------------------------------------------

  function openNewGroup() {
    const curYear = years.find((y) => y.isCurrent) ?? years[0];
    const mainCampus = campuses.find((c) => c.isMain) ?? campuses[0];
    const firstShift = shifts.find((s) => s.isActive) ?? shifts[0];
    const firstGrade = grades.find((g) => g.isActive) ?? grades[0];

    setEditingGroupId(null);
    setGroupForm({
      academicYearId: groupYearFilter || curYear?.id || '',
      campusId: groupCampusFilter || mainCampus?.id || '',
      shiftId: firstShift?.id || '',
      gradeLevelId: firstGrade?.id || '',
      code: '',
      name: '',
      homeroomTeacherId: '',
      maxCapacity: 35,
      isActive: true,
    });
    setGroupErrors({});
    setGroupFormSubTab('BASE');
    setShowGroupForm(true);
  }

  function openEditGroup(grp: AcademicGroupItem) {
    setEditingGroupId(grp.id);
    setGroupForm({
      academicYearId: grp.academicYearId,
      campusId: grp.campusId,
      shiftId: grp.shiftId,
      gradeLevelId: grp.gradeLevelId,
      code: grp.code,
      name: grp.name,
      homeroomTeacherId: grp.homeroomTeacherId ?? '',
      maxCapacity: grp.maxCapacity,
      isActive: grp.isActive,
    });
    setGroupErrors({});
    setGroupFormSubTab('BASE');
    setShowGroupForm(true);
  }

  async function submitGroup(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const code = groupForm.code.trim().toUpperCase();
    if (!groupForm.academicYearId) errs.academicYearId = 'Selecciona un año lectivo.';
    if (!groupForm.campusId) errs.campusId = 'Selecciona una sede educativa.';
    if (!groupForm.shiftId) errs.shiftId = 'Selecciona una jornada.';
    if (!groupForm.gradeLevelId) errs.gradeLevelId = 'Selecciona un grado/CLEI.';
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) errs.code = 'Código alfanumérico (ej. 601, 10-A).';
    if (!groupForm.name.trim()) errs.name = 'Ingresa el nombre visible del grupo.';
    if (groupForm.maxCapacity < 1 || groupForm.maxCapacity > 200) {
      errs.maxCapacity = 'El cupo debe estar entre 1 y 200 estudiantes.';
    }

    if (Object.keys(errs).length > 0) {
      setGroupErrors(errs);
      if (errs.maxCapacity && !errs.code && !errs.name) setGroupFormSubTab('CAPACITY');
      else setGroupFormSubTab('BASE');
      toast.warning('Revisa los campos del grupo');
      return;
    }

    const payload = {
      ...groupForm,
      code,
      name: groupForm.name.trim(),
      homeroomTeacherId: groupForm.homeroomTeacherId || null,
      maxCapacity: Number(groupForm.maxCapacity),
    };

    try {
      if (editingGroupId) {
        await apiFetch(`/api/academic/groups/${editingGroupId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Grupo actualizado', `${payload.name} (${payload.code}) guardado.`);
      } else {
        await apiFetch('/api/academic/groups', { method: 'POST', token, body: payload });
        toast.success('Grupo creado', `${payload.name} (${payload.code}) listo para matrículas.`);
      }
      setShowGroupForm(false);
      await loadAll();
    } catch (err) {
      const serverErrs = extractFieldErrors(err);
      setGroupErrors(serverErrs);
      if (serverErrs.maxCapacity) setGroupFormSubTab('CAPACITY');
      toast.error('Error guardando grupo', err instanceof Error ? err.message : '');
    }
  }

  async function handleRecalculateCapacity(grp: AcademicGroupItem) {
    try {
      await apiFetch(`/api/academic/groups/${grp.id}/recalculate-capacity`, {
        method: 'POST',
        token,
      });
      toast.success('Cupo sincronizado (FOR UPDATE)', `Ocupación de ${grp.name} recalculada desde matrículas.`);
      await loadAll();
    } catch (err) {
      toast.error('Error recalculando cupo', err instanceof Error ? err.message : '');
    }
  }

  async function handleDeleteGroup(grp: AcademicGroupItem) {
    try {
      await apiFetch(`/api/academic/groups/${grp.id}`, { method: 'DELETE', token });
      toast.success('Grupo archivado', `${grp.name} fue retirado.`);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo eliminar el grupo', err instanceof Error ? err.message : '');
    }
  }

  const filteredGroups = groups.filter((g) => {
    if (groupYearFilter && g.academicYearId !== groupYearFilter) return false;
    if (groupCampusFilter && g.campusId !== groupCampusFilter) return false;
    return true;
  });

  const totalCap = filteredGroups.reduce((a, g) => a + g.maxCapacity, 0);
  const totalEnr = filteredGroups.reduce((a, g) => a + g.enrolledCount, 0);
  const totalAvail = Math.max(0, totalCap - totalEnr);
  const currentYear = years.find((y) => y.isCurrent);

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Estructura Académica (SIMAT / CLEI)</h1>
          <p className="text-xs text-slate-500">
            Administra Años Lectivos, Jornadas, Grados/CLEI y Grupos con control transaccional de cupos (
            <code>SELECT ... FOR UPDATE</code>) vinculados a tus Sedes Educativas.
          </p>
        </div>
        {currentYear && (
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            <Star className="h-3.5 w-3.5 fill-emerald-500 text-emerald-600" />
            Año Vigente: {currentYear.name} ({currentYear.yearCode})
          </div>
        )}
      </div>

      <FormTabs
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as StructureTabKey)}
        tabs={[
          { id: 'YEARS', label: 'Años Lectivos', icon: Calendar, badgeCount: years.length },
          { id: 'SHIFTS', label: 'Jornadas', icon: Clock, badgeCount: shifts.length },
          { id: 'GRADES', label: 'Grados y CLEI', icon: GraduationCap, badgeCount: grades.length },
          { id: 'GROUPS', label: 'Grupos y Cupos', icon: Users, badgeCount: groups.length },
        ]}
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : (
        <>
          {/* TAB 1: AÑOS LECTIVOS */}
          {activeTab === 'YEARS' && (
            <div className="space-y-5">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={openNewYear}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Nuevo Año Lectivo
                </button>
              </div>

              {showYearForm && (
                <form
                  noValidate
                  onSubmit={submitYear}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      {editingYearId ? 'Editar Año Lectivo' : 'Crear Año Lectivo'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowYearForm(false)}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <FormField label="Año (Código)" required icon={Hash} error={yearErrors.yearCode}>
                      <input
                        type="number"
                        value={yearForm.yearCode}
                        onChange={(e) => setYearForm({ ...yearForm, yearCode: Number(e.target.value) })}
                        className={fieldInputClass(Boolean(yearErrors.yearCode))}
                      />
                    </FormField>
                    <FormField label="Nombre del Año" required icon={Calendar} error={yearErrors.name}>
                      <input
                        value={yearForm.name}
                        onChange={(e) => setYearForm({ ...yearForm, name: e.target.value })}
                        placeholder="Año Lectivo 2026"
                        className={fieldInputClass(Boolean(yearErrors.name))}
                      />
                    </FormField>
                    <FormField label="Fecha de Inicio" required error={yearErrors.startsAt}>
                      <input
                        type="date"
                        value={yearForm.startsAt}
                        onChange={(e) => setYearForm({ ...yearForm, startsAt: e.target.value })}
                        className={fieldInputClass(Boolean(yearErrors.startsAt))}
                      />
                    </FormField>
                    <FormField label="Fecha de Finalización" required error={yearErrors.endsAt}>
                      <input
                        type="date"
                        value={yearForm.endsAt}
                        onChange={(e) => setYearForm({ ...yearForm, endsAt: e.target.value })}
                        className={fieldInputClass(Boolean(yearErrors.endsAt))}
                      />
                    </FormField>
                  </div>

                  <div className="flex flex-wrap gap-6 text-xs">
                    <label className="inline-flex items-center gap-2 font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={yearForm.isCurrent}
                        onChange={(e) =>
                          setYearForm({
                            ...yearForm,
                            isCurrent: e.target.checked,
                            isClosed: e.target.checked ? false : yearForm.isClosed,
                          })
                        }
                      />
                      Marcar como Año Lectivo Vigente
                    </label>
                    <label className="inline-flex items-center gap-2 font-medium text-slate-800">
                      <input
                        type="checkbox"
                        disabled={yearForm.isCurrent}
                        checked={yearForm.isCurrent ? false : yearForm.isClosed}
                        onChange={(e) => setYearForm({ ...yearForm, isClosed: e.target.checked })}
                      />
                      Año Cerrado (bloquea nuevas matrículas)
                    </label>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowYearForm(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-3.5 w-3.5" />
                      Guardar Año Lectivo
                    </button>
                  </div>
                </form>
              )}

              <DataTable
                title="Años Lectivos"
                exportFilename="anios_lectivos"
                schoolName={schoolName}
                data={years}
                getRowKey={(y) => y.id}
                searchPlaceholder="Buscar por año o nombre..."
                emptyMessage="Aún no hay años lectivos creados. Crea el año vigente para iniciar."
                columns={[
                  {
                    key: 'year',
                    header: 'Año Lectivo',
                    render: (y) => (
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">{y.yearCode}</span>
                        <span className="font-medium text-slate-800">{y.name}</span>
                        {y.isCurrent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <Star className="h-3 w-3 fill-emerald-500" />
                            Vigente
                          </span>
                        )}
                      </div>
                    ),
                    exportValue: (y) => `${y.yearCode} - ${y.name}${y.isCurrent ? ' [VIGENTE]' : ''}`,
                  },
                  {
                    key: 'dates',
                    header: 'Vigencia',
                    render: (y) => (
                      <span className="font-mono text-slate-600">
                        {toDateInput(y.startsAt)} → {toDateInput(y.endsAt)}
                      </span>
                    ),
                    exportValue: (y) => `${toDateInput(y.startsAt)} a ${toDateInput(y.endsAt)}`,
                  },
                  {
                    key: 'counts',
                    header: 'Grupos / Matrículas',
                    render: (y) => (
                      <span className="text-slate-700">
                        <strong>{y._count?.groups ?? 0}</strong> grupos ·{' '}
                        <strong>{y._count?.enrollments ?? 0}</strong> matrículas
                      </span>
                    ),
                    exportValue: (y) =>
                      `${y._count?.groups ?? 0} grupos / ${y._count?.enrollments ?? 0} matrículas`,
                  },
                  {
                    key: 'status',
                    header: 'Estado',
                    render: (y) => (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          y.isClosed
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {y.isClosed ? <Lock className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                        {y.isClosed ? 'Cerrado' : 'Abierto'}
                      </span>
                    ),
                    exportValue: (y) => (y.isClosed ? 'Cerrado' : 'Abierto'),
                  },
                  {
                    key: 'actions',
                    header: 'Acciones',
                    excludeFromExport: true,
                    render: (y) => (
                      <div className="flex flex-wrap gap-1.5">
                        {!y.isCurrent && (
                          <button
                            type="button"
                            onClick={() => handleSetCurrentYear(y)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Star className="h-3 w-3" />
                            Vigente
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditYear(y)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        {!y.isCurrent && (
                          <button
                            type="button"
                            onClick={() => handleDeleteYear(y)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {/* TAB 2: JORNADAS */}
          {activeTab === 'SHIFTS' && (
            <div className="space-y-5">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={openNewShift}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Nueva Jornada
                </button>
              </div>

              {showShiftForm && (
                <form
                  noValidate
                  onSubmit={submitShift}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      {editingShiftId ? 'Editar Jornada' : 'Crear Jornada Escolar'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowShiftForm(false)}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    <FormField label="Código" required icon={Hash} error={shiftErrors.code}>
                      <input
                        value={shiftForm.code}
                        onChange={(e) => setShiftForm({ ...shiftForm, code: e.target.value.toUpperCase() })}
                        placeholder="MANANA"
                        className={fieldInputClass(Boolean(shiftErrors.code))}
                      />
                    </FormField>
                    <FormField label="Nombre" required icon={Clock} error={shiftErrors.name} className="lg:col-span-2">
                      <input
                        value={shiftForm.name}
                        onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })}
                        placeholder="Jornada Mañana"
                        className={fieldInputClass(Boolean(shiftErrors.name))}
                      />
                    </FormField>
                    <FormField label="Código SIMAT">
                      <input
                        value={shiftForm.simatCode}
                        onChange={(e) => setShiftForm({ ...shiftForm, simatCode: e.target.value })}
                        placeholder="2"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <div className="grid grid-cols-2 gap-2">
                      <FormField label="Inicio">
                        <input
                          type="time"
                          value={shiftForm.startsTime}
                          onChange={(e) => setShiftForm({ ...shiftForm, startsTime: e.target.value })}
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Fin">
                        <input
                          type="time"
                          value={shiftForm.endsTime}
                          onChange={(e) => setShiftForm({ ...shiftForm, endsTime: e.target.value })}
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={shiftForm.isActive}
                        onChange={(e) => setShiftForm({ ...shiftForm, isActive: e.target.checked })}
                      />
                      Jornada Activa
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowShiftForm(false)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        Guardar Jornada
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <DataTable
                title="Jornadas Escolares"
                exportFilename="jornadas_escolares"
                schoolName={schoolName}
                data={shifts}
                getRowKey={(s) => s.id}
                searchPlaceholder="Buscar por código, nombre o código SIMAT..."
                columns={[
                  {
                    key: 'code',
                    header: 'Código',
                    render: (s) => <span className="font-mono font-semibold text-slate-900">{s.code}</span>,
                    exportValue: (s) => s.code,
                  },
                  {
                    key: 'name',
                    header: 'Jornada',
                    render: (s) => <span className="font-medium text-slate-800">{s.name}</span>,
                    exportValue: (s) => s.name,
                  },
                  {
                    key: 'simat',
                    header: 'SIMAT',
                    render: (s) => <span className="font-mono text-slate-600">{s.simatCode || '—'}</span>,
                    exportValue: (s) => s.simatCode || '',
                  },
                  {
                    key: 'hours',
                    header: 'Horario',
                    render: (s) => (
                      <span className="font-mono text-slate-600">
                        {s.startsTime && s.endsTime ? `${s.startsTime} – ${s.endsTime}` : '—'}
                      </span>
                    ),
                    exportValue: (s) =>
                      s.startsTime && s.endsTime ? `${s.startsTime} - ${s.endsTime}` : '',
                  },
                  {
                    key: 'groups',
                    header: 'Grupos',
                    render: (s) => <span>{s._count?.groups ?? 0}</span>,
                    exportValue: (s) => s._count?.groups ?? 0,
                  },
                  {
                    key: 'status',
                    header: 'Estado',
                    render: (s) => (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          s.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {s.isActive ? 'Activa' : 'Inactiva'}
                      </span>
                    ),
                    exportValue: (s) => (s.isActive ? 'Activa' : 'Inactiva'),
                  },
                  {
                    key: 'actions',
                    header: 'Acciones',
                    excludeFromExport: true,
                    render: (s) => (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditShift(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteShift(s)}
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
          )}

          {/* TAB 3: GRADOS / CLEI */}
          {activeTab === 'GRADES' && (
            <div className="space-y-5">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={openNewGrade}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Nuevo Grado / CLEI
                </button>
              </div>

              {showGradeForm && (
                <form
                  noValidate
                  onSubmit={submitGrade}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      {editingGradeId ? 'Editar Grado / CLEI' : 'Registrar Grado / CLEI'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowGradeForm(false)}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Código" required icon={Hash} error={gradeErrors.code}>
                      <input
                        value={gradeForm.code}
                        onChange={(e) => setGradeForm({ ...gradeForm, code: e.target.value.toUpperCase() })}
                        placeholder="GRADO_06 o CLEI_3"
                        className={fieldInputClass(Boolean(gradeErrors.code))}
                      />
                    </FormField>
                    <FormField label="Nombre del Grado / Ciclo" required icon={GraduationCap} error={gradeErrors.name}>
                      <input
                        value={gradeForm.name}
                        onChange={(e) => setGradeForm({ ...gradeForm, name: e.target.value })}
                        placeholder="Sexto (6°)"
                        className={fieldInputClass(Boolean(gradeErrors.name))}
                      />
                    </FormField>
                    <FormField label="Código SIMAT (opcional)">
                      <input
                        value={gradeForm.simatGradeCode}
                        onChange={(e) => setGradeForm({ ...gradeForm, simatGradeCode: e.target.value })}
                        placeholder="0..11 o 21..26"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <FormField label="Nivel Educativo">
                      <select
                        value={gradeForm.educationLevel}
                        onChange={(e) => setGradeForm({ ...gradeForm, educationLevel: e.target.value })}
                        className={fieldInputClass(false)}
                      >
                        {Object.entries(EDUCATION_LEVEL_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Modalidad SIMAT">
                      <select
                        value={gradeForm.educationMode}
                        onChange={(e) =>
                          setGradeForm({
                            ...gradeForm,
                            educationMode: e.target.value as typeof gradeForm.educationMode,
                          })
                        }
                        className={fieldInputClass(false)}
                      >
                        {Object.entries(EDUCATION_MODE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Carácter Media">
                      <select
                        value={gradeForm.mediaCharacter}
                        onChange={(e) =>
                          setGradeForm({
                            ...gradeForm,
                            mediaCharacter: e.target.value as typeof gradeForm.mediaCharacter,
                          })
                        }
                        className={fieldInputClass(false)}
                      >
                        {Object.entries(MEDIA_CHAR_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Especialidad (Media Técnica)">
                      <input
                        value={gradeForm.specialtyCode}
                        onChange={(e) => setGradeForm({ ...gradeForm, specialtyCode: e.target.value })}
                        placeholder="SISTEMAS / COMERCIAL"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <FormField label="Metodología (SIMAT)">
                      <input
                        value={gradeForm.methodologyCode}
                        onChange={(e) => setGradeForm({ ...gradeForm, methodologyCode: e.target.value })}
                        placeholder="TRADICIONAL / ESCUELA_NUEVA"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <FormField label="Orden visual">
                      <input
                        type="number"
                        value={gradeForm.sortOrder}
                        onChange={(e) => setGradeForm({ ...gradeForm, sortOrder: Number(e.target.value) })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={gradeForm.isActive}
                        onChange={(e) => setGradeForm({ ...gradeForm, isActive: e.target.checked })}
                      />
                      Grado / Ciclo Activo
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowGradeForm(false)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        Guardar Grado
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <DataTable
                title="Grados y Ciclos CLEI"
                exportFilename="grados_clei"
                schoolName={schoolName}
                data={grades}
                getRowKey={(g) => g.id}
                defaultPageSize={20}
                searchPlaceholder="Buscar por nombre, código, nivel o SIMAT..."
                columns={[
                  {
                    key: 'order',
                    header: '#',
                    render: (g) => <span className="font-mono text-slate-500">{g.sortOrder}</span>,
                    exportValue: (g) => g.sortOrder,
                  },
                  {
                    key: 'name',
                    header: 'Grado / Ciclo',
                    render: (g) => (
                      <div>
                        <p className="font-semibold text-slate-900">{g.name}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {g.code} {g.simatGradeCode ? `· SIMAT ${g.simatGradeCode}` : ''}
                        </p>
                      </div>
                    ),
                    exportValue: (g) => `${g.name} (${g.code})`,
                  },
                  {
                    key: 'level',
                    header: 'Nivel y Modalidad',
                    render: (g) => (
                      <div>
                        <p className="text-slate-800">
                          {EDUCATION_LEVEL_LABELS[g.educationLevel] ?? g.educationLevel}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {EDUCATION_MODE_LABELS[g.educationMode] ?? g.educationMode}
                          {g.mediaCharacter !== 'NOT_APPLICABLE'
                            ? ` · Media ${MEDIA_CHAR_LABELS[g.mediaCharacter]}`
                            : ''}
                        </p>
                      </div>
                    ),
                    exportValue: (g) =>
                      `${EDUCATION_LEVEL_LABELS[g.educationLevel] ?? g.educationLevel} - ${EDUCATION_MODE_LABELS[g.educationMode] ?? g.educationMode}`,
                  },
                  {
                    key: 'counts',
                    header: 'Grupos / Malla',
                    render: (g) => (
                      <span className="text-slate-700">
                        {g._count?.groups ?? 0} grp · {g._count?.curriculumPlans ?? 0} asig
                      </span>
                    ),
                    exportValue: (g) => `${g._count?.groups ?? 0} grupos`,
                  },
                  {
                    key: 'status',
                    header: 'Estado',
                    render: (g) => (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          g.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {g.isActive ? 'Activo' : 'Inactivo'}
                      </span>
                    ),
                    exportValue: (g) => (g.isActive ? 'Activo' : 'Inactivo'),
                  },
                  {
                    key: 'actions',
                    header: 'Acciones',
                    excludeFromExport: true,
                    render: (g) => (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditGrade(g)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGrade(g)}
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
          )}

          {/* TAB 4: GRUPOS ACADÉMICOS Y CUPOS */}
          {activeTab === 'GROUPS' && (
            <div className="space-y-5">
              {/* Filtros y KPI de cupos */}
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Grupos Filtrados</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{filteredGroups.length}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Cupo Total</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{totalCap}</p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase text-blue-700">Matriculados</p>
                  <p className="mt-1 text-xl font-bold text-blue-900">{totalEnr}</p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase text-emerald-700">Cupos Disponibles</p>
                  <p className="mt-1 text-xl font-bold text-emerald-900">{totalAvail}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap gap-3">
                  <FormField label="Filtrar por Año Lectivo">
                    <select
                      value={groupYearFilter}
                      onChange={(e) => setGroupYearFilter(e.target.value)}
                      className={fieldInputClass(false)}
                    >
                      <option value="">Todos los años</option>
                      {years.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.yearCode} — {y.name} {y.isCurrent ? '(Vigente)' : ''}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Filtrar por Sede">
                    <select
                      value={groupCampusFilter}
                      onChange={(e) => setGroupCampusFilter(e.target.value)}
                      className={fieldInputClass(false)}
                    >
                      <option value="">Todas las sedes</option>
                      {campuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>

                <button
                  type="button"
                  onClick={openNewGroup}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Nuevo Grupo Académico
                </button>
              </div>

              {showGroupForm && (
                <form
                  noValidate
                  onSubmit={submitGroup}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      {editingGroupId ? 'Editar Grupo Académico' : 'Crear Grupo Académico'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowGroupForm(false)}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <FormTabs
                    activeTab={groupFormSubTab}
                    onChange={(t) => setGroupFormSubTab(t as 'BASE' | 'CAPACITY')}
                    tabs={[
                      {
                        id: 'BASE',
                        label: 'Ubicación Académica',
                        icon: Building2,
                        hasError: Boolean(
                          groupErrors.academicYearId ||
                            groupErrors.campusId ||
                            groupErrors.shiftId ||
                            groupErrors.gradeLevelId ||
                            groupErrors.code ||
                            groupErrors.name,
                        ),
                      },
                      {
                        id: 'CAPACITY',
                        label: 'Cupos y Dirección de Grupo',
                        icon: UserCheck,
                        hasError: Boolean(groupErrors.maxCapacity),
                      },
                    ]}
                  />

                  {groupFormSubTab === 'BASE' && (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <FormField label="Año Lectivo" required error={groupErrors.academicYearId}>
                        <select
                          value={groupForm.academicYearId}
                          onChange={(e) => setGroupForm({ ...groupForm, academicYearId: e.target.value })}
                          className={fieldInputClass(Boolean(groupErrors.academicYearId))}
                        >
                          <option value="">Selecciona año...</option>
                          {years.map((y) => (
                            <option key={y.id} value={y.id}>
                              {y.yearCode} — {y.name}
                            </option>
                          ))}
                        </select>
                      </FormField>

                      <FormField label="Sede Educativa" required error={groupErrors.campusId}>
                        <select
                          value={groupForm.campusId}
                          onChange={(e) => setGroupForm({ ...groupForm, campusId: e.target.value })}
                          className={fieldInputClass(Boolean(groupErrors.campusId))}
                        >
                          <option value="">Selecciona sede...</option>
                          {campuses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.code}) {c.isMain ? '★ Principal' : ''}
                            </option>
                          ))}
                        </select>
                      </FormField>

                      <FormField label="Jornada" required error={groupErrors.shiftId}>
                        <select
                          value={groupForm.shiftId}
                          onChange={(e) => setGroupForm({ ...groupForm, shiftId: e.target.value })}
                          className={fieldInputClass(Boolean(groupErrors.shiftId))}
                        >
                          <option value="">Selecciona jornada...</option>
                          {shifts.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.code})
                            </option>
                          ))}
                        </select>
                      </FormField>

                      <FormField label="Grado / CLEI" required error={groupErrors.gradeLevelId}>
                        <select
                          value={groupForm.gradeLevelId}
                          onChange={(e) => setGroupForm({ ...groupForm, gradeLevelId: e.target.value })}
                          className={fieldInputClass(Boolean(groupErrors.gradeLevelId))}
                        >
                          <option value="">Selecciona grado...</option>
                          {grades.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} ({g.code})
                            </option>
                          ))}
                        </select>
                      </FormField>

                      <FormField label="Código de Grupo" required icon={Hash} error={groupErrors.code}>
                        <input
                          value={groupForm.code}
                          onChange={(e) =>
                            setGroupForm({ ...groupForm, code: e.target.value.toUpperCase() })
                          }
                          placeholder="601 o 10-A"
                          className={fieldInputClass(Boolean(groupErrors.code))}
                        />
                      </FormField>

                      <FormField label="Nombre del Grupo" required icon={Users} error={groupErrors.name}>
                        <input
                          value={groupForm.name}
                          onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
                          placeholder="Sexto 601"
                          className={fieldInputClass(Boolean(groupErrors.name))}
                        />
                      </FormField>
                    </div>
                  )}

                  {groupFormSubTab === 'CAPACITY' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        label="Cupo Máximo de Estudiantes"
                        required
                        error={groupErrors.maxCapacity}
                        hint="Protegido contra sobreasignación concurrente con SELECT ... FOR UPDATE."
                      >
                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={groupForm.maxCapacity}
                          onChange={(e) =>
                            setGroupForm({ ...groupForm, maxCapacity: Number(e.target.value) })
                          }
                          className={fieldInputClass(Boolean(groupErrors.maxCapacity))}
                        />
                      </FormField>

                      <FormField label="Director(a) de Grupo (opcional)" icon={UserCheck}>
                        <select
                          value={groupForm.homeroomTeacherId}
                          onChange={(e) =>
                            setGroupForm({ ...groupForm, homeroomTeacherId: e.target.value })
                          }
                          className={fieldInputClass(false)}
                        >
                          <option value="">— Sin director asignado —</option>
                          {teachers
                            .filter((t) => t.isActive)
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.user.firstName} {t.user.lastName} ({t.user.email})
                              </option>
                            ))}
                        </select>
                      </FormField>

                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 sm:col-span-2">
                        <input
                          type="checkbox"
                          checked={groupForm.isActive}
                          onChange={(e) => setGroupForm({ ...groupForm, isActive: e.target.checked })}
                        />
                        Grupo activo y habilitado para recibir matrículas
                      </label>
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowGroupForm(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-3.5 w-3.5" />
                      Guardar Grupo
                    </button>
                  </div>
                </form>
              )}

              <DataTable
                title="Grupos Académicos y Control de Cupos"
                exportFilename="grupos_academicos"
                schoolName={schoolName}
                data={filteredGroups}
                getRowKey={(g) => g.id}
                searchPlaceholder="Buscar por grupo, código, grado, sede o director..."
                emptyMessage="No hay grupos registrados para el filtro actual."
                columns={[
                  {
                    key: 'group',
                    header: 'Grupo / Año',
                    render: (g) => (
                      <div>
                        <p className="font-semibold text-slate-900">
                          {g.name} <span className="font-mono text-slate-500">({g.code})</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {g.academicYear.yearCode} · {g.gradeLevel.name}
                        </p>
                      </div>
                    ),
                    exportValue: (g) => `${g.name} (${g.code}) - ${g.gradeLevel.name} [${g.academicYear.yearCode}]`,
                  },
                  {
                    key: 'campus',
                    header: 'Sede y Jornada',
                    render: (g) => (
                      <div>
                        <p className="font-medium text-slate-800">{g.campus.name}</p>
                        <p className="text-[11px] text-slate-500">{g.shift.name}</p>
                      </div>
                    ),
                    exportValue: (g) => `${g.campus.name} - ${g.shift.name}`,
                  },
                  {
                    key: 'homeroom',
                    header: 'Director de Grupo',
                    render: (g) =>
                      g.homeroomTeacher ? (
                        <div>
                          <p className="font-medium text-slate-900">
                            {g.homeroomTeacher.user.firstName} {g.homeroomTeacher.user.lastName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {g.homeroomTeacher.user.email}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-400">Sin asignar</span>
                      ),
                    exportValue: (g) =>
                      g.homeroomTeacher
                        ? `${g.homeroomTeacher.user.firstName} ${g.homeroomTeacher.user.lastName}`
                        : 'Sin asignar',
                  },
                  {
                    key: 'capacity',
                    header: 'Cupos (FOR UPDATE)',
                    render: (g) => (
                      <div className="min-w-[140px]">
                        <div className="flex items-center justify-between text-[11px] font-semibold">
                          <span className={g.availableSeats === 0 ? 'text-red-700' : 'text-slate-800'}>
                            {g.enrolledCount} / {g.maxCapacity}
                          </span>
                          <span className="text-slate-500">{g.availableSeats} disp.</span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full transition-all ${
                              g.occupancyPct >= 100
                                ? 'bg-red-600'
                                : g.occupancyPct >= 85
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-600'
                            }`}
                            style={{ width: `${Math.min(100, g.occupancyPct)}%` }}
                          />
                        </div>
                      </div>
                    ),
                    exportValue: (g) => `${g.enrolledCount}/${g.maxCapacity} (${g.availableSeats} disponibles)`,
                  },
                  {
                    key: 'actions',
                    header: 'Acciones',
                    excludeFromExport: true,
                    render: (g) => (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleRecalculateCapacity(g)}
                          title="Recalcular cupos desde est_matriculas bajo FOR UPDATE"
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <RefreshCw className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditGroup(g)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGroup(g)}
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
          )}
        </>
      )}
    </div>
  );
}
