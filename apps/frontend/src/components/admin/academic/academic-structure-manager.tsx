'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  Hash,
  Layers,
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
  singleView?: boolean;
}

const STRUCTURE_VIEW_META: Record<StructureTabKey, { title: string; subtitle: string }> = {
  YEARS: {
    title: 'Años Lectivos',
    subtitle:
      'Define las vigencias académicas del colegio, fechas de inicio/cierre y el año lectivo vigente para grupos, malla y matrículas.',
  },
  SHIFTS: {
    title: 'Jornadas Escolares',
    subtitle:
      'Configura las jornadas de operación (Mañana, Tarde, Única, Nocturna, Fin de Semana), horarios y equivalencia SIMAT.',
  },
  GRADES: {
    title: 'Grados y CLEI',
    subtitle:
      'Parametriza los grados por nivel educativo (Preescolar, Básica, Media) y ciclos CLEI compatibles con reportes SIMAT.',
  },
  GROUPS: {
    title: 'Grupos y Cupos',
    subtitle:
      'Crea y administra los grupos por Sede, Año Lectivo, Jornada y Grado con control transaccional de cupos y director de grupo.',
  },
};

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
  singleView = false,
}: AcademicStructureManagerProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<StructureTabKey>(initialTab);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [years, setYears] = useState<AcademicYearItem[]>([]);
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [grades, setGrades] = useState<GradeLevelItem[]>([]);
  const [groups, setGroups] = useState<AcademicGroupItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherProfileItem[]>([]);

  // Vistas LIST / FORM estilo CampusesManager por cada pestaña
  const [yearView, setYearView] = useState<'LIST' | 'FORM'>('LIST');
  const [shiftView, setShiftView] = useState<'LIST' | 'FORM'>('LIST');
  const [gradeView, setGradeView] = useState<'LIST' | 'FORM'>('LIST');
  const [gradeSubTab, setGradeSubTab] = useState<'GENERAL' | 'SIMAT'>('GENERAL');
  const [groupView, setGroupView] = useState<'LIST' | 'FORM'>('LIST');
  const [groupSubTab, setGroupSubTab] = useState<'BASE' | 'CAPACITY'>('BASE');

  // Filtros de grupos
  const [groupYearFilter, setGroupYearFilter] = useState('');
  const [groupCampusFilter, setGroupCampusFilter] = useState('');

  // Form Año Lectivo
  const [editingYearId, setEditingYearId] = useState<string | null>(null);
  const [editingYearIsCurrent, setEditingYearIsCurrent] = useState(false);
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
    setYearView('LIST');
    setShiftView('LIST');
    setGradeView('LIST');
    setGroupView('LIST');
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

  function scrollTopSmooth() {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  // ---------------------------------------------------------------------------
  // HANDLERS: AÑOS LECTIVOS
  // ---------------------------------------------------------------------------

  function openNewYear() {
    const nextYear =
      years.length > 0 ? Math.max(...years.map((y) => y.yearCode)) + 1 : new Date().getFullYear();
    setEditingYearId(null);
    setEditingYearIsCurrent(false);
    setYearForm({
      yearCode: nextYear,
      name: `Año Lectivo ${nextYear}`,
      startsAt: `${nextYear}-01-15`,
      endsAt: `${nextYear}-11-30`,
      isCurrent: years.length === 0,
      isClosed: false,
    });
    setYearErrors({});
    setYearView('FORM');
    scrollTopSmooth();
  }

  function openEditYear(y: AcademicYearItem) {
    setEditingYearId(y.id);
    setEditingYearIsCurrent(y.isCurrent);
    setYearForm({
      yearCode: y.yearCode,
      name: y.name,
      startsAt: toDateInput(y.startsAt),
      endsAt: toDateInput(y.endsAt),
      isCurrent: y.isCurrent,
      isClosed: y.isClosed,
    });
    setYearErrors({});
    setYearView('FORM');
    scrollTopSmooth();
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
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar el año lectivo.');
      return;
    }

    setYearErrors({});
    setSaving(true);
    try {
      if (editingYearId) {
        await apiFetch(`/api/academic/years/${editingYearId}`, {
          method: 'PATCH',
          token,
          body: yearForm,
        });
        toast.success('Año lectivo actualizado', `${yearForm.name} fue guardado.`);
      } else {
        await apiFetch('/api/academic/years', {
          method: 'POST',
          token,
          body: yearForm,
        });
        toast.success('Año lectivo creado', `${yearForm.name} quedó registrado.`);
      }
      await loadAll();
      setEditingYearId(null);
      setYearView('LIST');
    } catch (err) {
      setYearErrors(extractFieldErrors(err));
      toast.error('Error guardando año lectivo', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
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
    setShiftView('FORM');
    scrollTopSmooth();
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
    setShiftView('FORM');
    scrollTopSmooth();
  }

  async function submitShift(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const code = shiftForm.code.trim().toUpperCase();
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) errs.code = 'Usa letras mayúsculas, números o guiones.';
    if (shiftForm.name.trim().length < 2) errs.name = 'Mínimo 2 caracteres.';
    if (Object.keys(errs).length > 0) {
      setShiftErrors(errs);
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar la jornada.');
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

    setShiftErrors({});
    setSaving(true);
    try {
      if (editingShiftId) {
        await apiFetch(`/api/academic/shifts/${editingShiftId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Jornada actualizada', `${payload.name} (${payload.code}) fue guardada.`);
      } else {
        await apiFetch('/api/academic/shifts', { method: 'POST', token, body: payload });
        toast.success('Jornada creada', `${payload.name} (${payload.code}) quedó registrada.`);
      }
      await loadAll();
      setEditingShiftId(null);
      setShiftView('LIST');
    } catch (err) {
      setShiftErrors(extractFieldErrors(err));
      toast.error('Error guardando jornada', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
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
    setGradeSubTab('GENERAL');
    setGradeView('FORM');
    scrollTopSmooth();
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
    setGradeSubTab('GENERAL');
    setGradeView('FORM');
    scrollTopSmooth();
  }

  async function submitGrade(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const code = gradeForm.code.trim().toUpperCase();
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) errs.code = 'Usa letras mayúsculas, números o guion bajo.';
    if (gradeForm.name.trim().length < 2) errs.name = 'Nombre mínimo 2 caracteres.';
    if (Object.keys(errs).length > 0) {
      setGradeErrors(errs);
      setGradeSubTab('GENERAL');
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar el grado.');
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

    setGradeErrors({});
    setSaving(true);
    try {
      if (editingGradeId) {
        await apiFetch(`/api/academic/grades/${editingGradeId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Grado actualizado', `${payload.name} (${payload.code}) fue guardado.`);
      } else {
        await apiFetch('/api/academic/grades', { method: 'POST', token, body: payload });
        toast.success('Grado / CLEI creado', `${payload.name} (${payload.code}) quedó registrado.`);
      }
      await loadAll();
      setEditingGradeId(null);
      setGradeView('LIST');
    } catch (err) {
      setGradeErrors(extractFieldErrors(err));
      toast.error('Error guardando grado', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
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
    setGroupSubTab('BASE');
    setGroupView('FORM');
    scrollTopSmooth();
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
    setGroupSubTab('BASE');
    setGroupView('FORM');
    scrollTopSmooth();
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
      if (errs.maxCapacity && !errs.code && !errs.name) setGroupSubTab('CAPACITY');
      else setGroupSubTab('BASE');
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar el grupo.');
      return;
    }

    const payload = {
      ...groupForm,
      code,
      name: groupForm.name.trim(),
      homeroomTeacherId: groupForm.homeroomTeacherId || null,
      maxCapacity: Number(groupForm.maxCapacity),
    };

    setGroupErrors({});
    setSaving(true);
    try {
      if (editingGroupId) {
        await apiFetch(`/api/academic/groups/${editingGroupId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Grupo actualizado', `${payload.name} (${payload.code}) fue guardado.`);
      } else {
        await apiFetch('/api/academic/groups', { method: 'POST', token, body: payload });
        toast.success('Grupo creado', `${payload.name} (${payload.code}) quedó listo para matrículas.`);
      }
      await loadAll();
      setEditingGroupId(null);
      setGroupView('LIST');
    } catch (err) {
      const serverErrs = extractFieldErrors(err);
      setGroupErrors(serverErrs);
      if (serverErrs.maxCapacity) setGroupSubTab('CAPACITY');
      toast.error('Error guardando grupo', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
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

  const activeMeta = STRUCTURE_VIEW_META[activeTab];

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h1 className="text-lg font-bold text-slate-900">
          {singleView ? activeMeta.title : 'Estructura Académica (SIMAT / CLEI)'}
        </h1>
        <p className="text-xs text-slate-500">
          {singleView ? (
            activeMeta.subtitle
          ) : (
            <>
              Administra Años Lectivos, Jornadas, Grados/CLEI y Grupos con control transaccional de cupos (
              <code>SELECT ... FOR UPDATE</code>) vinculados a tus Sedes Educativas.
            </>
          )}
        </p>
      </div>

      {currentYear && (!singleView || activeTab === 'YEARS' || activeTab === 'GROUPS') && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
          <div className="flex items-center gap-2.5">
            <Star className="h-4 w-4 shrink-0 fill-emerald-500 text-emerald-600" />
            <span>
              <strong>Año Lectivo Vigente:</strong> {currentYear.name} ({currentYear.yearCode}) ·{' '}
              {toDateInput(currentYear.startsAt)} a {toDateInput(currentYear.endsAt)}
            </span>
          </div>
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
            Activo para Grupos y Matrículas
          </span>
        </div>
      )}

      {!singleView && (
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
      )}

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : (
        <>
          {/* TAB 1: AÑOS LECTIVOS */}
          {activeTab === 'YEARS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={yearView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingYearId) openNewYear();
                    else setYearView('FORM');
                  } else {
                    setEditingYearId(null);
                    setEditingYearIsCurrent(false);
                    setYearView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Directorio de Años Lectivos', icon: Calendar, badgeCount: years.length },
                  {
                    id: 'FORM',
                    label: editingYearId ? `Editando: ${yearForm.yearCode}` : 'Registrar Año Lectivo',
                    icon: editingYearId ? Pencil : Plus,
                    hasError: Object.values(yearErrors).some(Boolean),
                  },
                ]}
              />

              {yearView === 'LIST' && (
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
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">{y.yearCode}</span>
                          <span className="font-medium text-slate-800">{y.name}</span>
                          {y.isCurrent && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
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
              )}

              {yearView === 'FORM' && (
                <form noValidate onSubmit={submitYear} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      label="Código del Año"
                      required
                      icon={Hash}
                      error={yearErrors.yearCode}
                      hint="Número entero de 4 dígitos (ej. 2026)."
                    >
                      <input
                        type="number"
                        value={yearForm.yearCode}
                        onChange={(e) => {
                          setYearForm({ ...yearForm, yearCode: Number(e.target.value) });
                          setYearErrors((p) => ({ ...p, yearCode: '' }));
                        }}
                        className={fieldInputClass(Boolean(yearErrors.yearCode))}
                      />
                    </FormField>

                    <FormField label="Nombre del Año Lectivo" required icon={Calendar} error={yearErrors.name}>
                      <input
                        value={yearForm.name}
                        onChange={(e) => {
                          setYearForm({ ...yearForm, name: e.target.value });
                          setYearErrors((p) => ({ ...p, name: '' }));
                        }}
                        placeholder="Año Lectivo 2026"
                        className={fieldInputClass(Boolean(yearErrors.name))}
                      />
                    </FormField>

                    <FormField label="Fecha de Inicio" required error={yearErrors.startsAt}>
                      <input
                        type="date"
                        value={yearForm.startsAt}
                        onChange={(e) => {
                          setYearForm({ ...yearForm, startsAt: e.target.value });
                          setYearErrors((p) => ({ ...p, startsAt: '' }));
                        }}
                        className={fieldInputClass(Boolean(yearErrors.startsAt))}
                      />
                    </FormField>

                    <FormField label="Fecha de Finalización" required error={yearErrors.endsAt}>
                      <input
                        type="date"
                        value={yearForm.endsAt}
                        onChange={(e) => {
                          setYearForm({ ...yearForm, endsAt: e.target.value });
                          setYearErrors((p) => ({ ...p, endsAt: '' }));
                        }}
                        className={fieldInputClass(Boolean(yearErrors.endsAt))}
                      />
                    </FormField>

                    <label className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs">
                      <input
                        type="checkbox"
                        checked={yearForm.isCurrent}
                        disabled={editingYearIsCurrent}
                        onChange={(e) =>
                          setYearForm({
                            ...yearForm,
                            isCurrent: e.target.checked,
                            isClosed: e.target.checked ? false : yearForm.isClosed,
                          })
                        }
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        <strong className="flex items-center gap-1 text-slate-900">
                          <Star className="h-3.5 w-3.5 text-emerald-600" />
                          Designar como Año Lectivo Vigente
                        </strong>
                        <span className="mt-0.5 block text-slate-600">
                          {editingYearIsCurrent
                            ? 'Este es el año lectivo vigente actual. Para cambiarlo, marca otro año como vigente.'
                            : 'Al activarlo, reemplazará atómicamente al año vigente anterior.'}
                        </span>
                      </span>
                    </label>

                    <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                      <input
                        type="checkbox"
                        checked={yearForm.isCurrent ? false : yearForm.isClosed}
                        disabled={yearForm.isCurrent}
                        onChange={(e) => setYearForm({ ...yearForm, isClosed: e.target.checked })}
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        <strong className="block text-slate-900">Año Lectivo Cerrado</strong>
                        <span className="mt-0.5 block text-slate-600">
                          Impide crear nuevos grupos o nuevas matrículas sobre este calendario.
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingYearId(null);
                        setYearView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-4 w-4" />
                      {saving
                        ? 'Guardando...'
                        : editingYearId
                          ? 'Actualizar Año Lectivo'
                          : 'Guardar Año Lectivo'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 2: JORNADAS */}
          {activeTab === 'SHIFTS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={shiftView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingShiftId) openNewShift();
                    else setShiftView('FORM');
                  } else {
                    setEditingShiftId(null);
                    setShiftView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Directorio de Jornadas', icon: Clock, badgeCount: shifts.length },
                  {
                    id: 'FORM',
                    label: editingShiftId ? `Editando: ${shiftForm.code || 'Jornada'}` : 'Registrar Nueva Jornada',
                    icon: editingShiftId ? Pencil : Plus,
                    hasError: Object.values(shiftErrors).some(Boolean),
                  },
                ]}
              />

              {shiftView === 'LIST' && (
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
              )}

              {shiftView === 'FORM' && (
                <form noValidate onSubmit={submitShift} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      label="Código de Jornada"
                      required
                      icon={Hash}
                      error={shiftErrors.code}
                      hint="Identificador único en mayúsculas (ej. MANANA, TARDE, NOCTURNA)."
                    >
                      <input
                        value={shiftForm.code}
                        onChange={(e) => {
                          setShiftForm({ ...shiftForm, code: e.target.value.toUpperCase() });
                          setShiftErrors((p) => ({ ...p, code: '' }));
                        }}
                        placeholder="MANANA"
                        className={fieldInputClass(Boolean(shiftErrors.code))}
                      />
                    </FormField>

                    <FormField label="Nombre de la Jornada" required icon={Clock} error={shiftErrors.name}>
                      <input
                        value={shiftForm.name}
                        onChange={(e) => {
                          setShiftForm({ ...shiftForm, name: e.target.value });
                          setShiftErrors((p) => ({ ...p, name: '' }));
                        }}
                        placeholder="Jornada Mañana"
                        className={fieldInputClass(Boolean(shiftErrors.name))}
                      />
                    </FormField>

                    <FormField label="Código SIMAT (opcional)" hint="1=Completa, 2=Mañana, 3=Tarde, 4=Nocturna, 5=Fin de Semana.">
                      <input
                        value={shiftForm.simatCode}
                        onChange={(e) => setShiftForm({ ...shiftForm, simatCode: e.target.value })}
                        placeholder="2"
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <div className="grid grid-cols-2 gap-3">
                      <FormField label="Hora de Inicio">
                        <input
                          type="time"
                          value={shiftForm.startsTime}
                          onChange={(e) => setShiftForm({ ...shiftForm, startsTime: e.target.value })}
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Hora de Salida">
                        <input
                          type="time"
                          value={shiftForm.endsTime}
                          onChange={(e) => setShiftForm({ ...shiftForm, endsTime: e.target.value })}
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>

                    <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={shiftForm.isActive}
                        onChange={(e) => setShiftForm({ ...shiftForm, isActive: e.target.checked })}
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        <strong className="block text-slate-900">Jornada Activa</strong>
                        <span className="mt-0.5 block text-slate-600">
                          Las jornadas activas se muestran disponibles al crear grupos académicos.
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingShiftId(null);
                        setShiftView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-4 w-4" />
                      {saving ? 'Guardando...' : editingShiftId ? 'Actualizar Jornada' : 'Guardar Jornada'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 3: GRADOS / CLEI */}
          {activeTab === 'GRADES' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={gradeView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingGradeId) openNewGrade();
                    else setGradeView('FORM');
                  } else {
                    setEditingGradeId(null);
                    setGradeView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Catálogo de Grados y CLEI', icon: GraduationCap, badgeCount: grades.length },
                  {
                    id: 'FORM',
                    label: editingGradeId ? `Editando: ${gradeForm.code || 'Grado'}` : 'Registrar Grado / CLEI',
                    icon: editingGradeId ? Pencil : Plus,
                    hasError: Object.values(gradeErrors).some(Boolean),
                  },
                ]}
              />

              {gradeView === 'LIST' && (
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
              )}

              {gradeView === 'FORM' && (
                <form noValidate onSubmit={submitGrade} className="space-y-5">
                  <FormTabs
                    activeTab={gradeSubTab}
                    onChange={(id) => setGradeSubTab(id as 'GENERAL' | 'SIMAT')}
                    tabs={[
                      {
                        id: 'GENERAL',
                        label: 'Identificación y Nivel',
                        icon: GraduationCap,
                        hasError: Boolean(gradeErrors.code || gradeErrors.name),
                      },
                      {
                        id: 'SIMAT',
                        label: 'Modalidad, Media y SIMAT',
                        icon: Layers,
                      },
                    ]}
                  />

                  {gradeSubTab === 'GENERAL' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField label="Código del Grado / CLEI" required icon={Hash} error={gradeErrors.code}>
                        <input
                          value={gradeForm.code}
                          onChange={(e) => {
                            setGradeForm({ ...gradeForm, code: e.target.value.toUpperCase() });
                            setGradeErrors((p) => ({ ...p, code: '' }));
                          }}
                          placeholder="GRADO_06 o CLEI_3"
                          className={fieldInputClass(Boolean(gradeErrors.code))}
                        />
                      </FormField>

                      <FormField label="Nombre Visible" required icon={GraduationCap} error={gradeErrors.name}>
                        <input
                          value={gradeForm.name}
                          onChange={(e) => {
                            setGradeForm({ ...gradeForm, name: e.target.value });
                            setGradeErrors((p) => ({ ...p, name: '' }));
                          }}
                          placeholder="Sexto (6°)"
                          className={fieldInputClass(Boolean(gradeErrors.name))}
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

                      <FormField label="Orden de Visualización">
                        <input
                          type="number"
                          value={gradeForm.sortOrder}
                          onChange={(e) => setGradeForm({ ...gradeForm, sortOrder: Number(e.target.value) })}
                          className={fieldInputClass(false)}
                        />
                      </FormField>

                      <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                        <input
                          type="checkbox"
                          checked={gradeForm.isActive}
                          onChange={(e) => setGradeForm({ ...gradeForm, isActive: e.target.checked })}
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block text-slate-900">Grado / Ciclo Activo</strong>
                          <span className="mt-0.5 block text-slate-600">
                            Habilitado para crear grupos, mallas curriculares y matrículas.
                          </span>
                        </span>
                      </label>
                    </div>
                  )}

                  {gradeSubTab === 'SIMAT' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField label="Código de Grado SIMAT (opcional)" hint="0=Transición, 1..11, 21..26=CLEI.">
                        <input
                          value={gradeForm.simatGradeCode}
                          onChange={(e) => setGradeForm({ ...gradeForm, simatGradeCode: e.target.value })}
                          placeholder="0..11 o 21..26"
                          className={fieldInputClass(false)}
                        />
                      </FormField>

                      <FormField label="Modalidad Educativa (SIMAT)">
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

                      <FormField label="Carácter Educación Media">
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

                      <FormField label="Metodología SIMAT" className="sm:col-span-2">
                        <input
                          value={gradeForm.methodologyCode}
                          onChange={(e) => setGradeForm({ ...gradeForm, methodologyCode: e.target.value })}
                          placeholder="TRADICIONAL / ESCUELA_NUEVA / ACELERACION"
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGradeId(null);
                        setGradeView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-4 w-4" />
                      {saving ? 'Guardando...' : editingGradeId ? 'Actualizar Grado' : 'Guardar Grado'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 4: GRUPOS ACADÉMICOS Y CUPOS */}
          {activeTab === 'GROUPS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={groupView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingGroupId) openNewGroup();
                    else setGroupView('FORM');
                  } else {
                    setEditingGroupId(null);
                    setGroupView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Directorio de Grupos y Cupos', icon: Users, badgeCount: filteredGroups.length },
                  {
                    id: 'FORM',
                    label: editingGroupId ? `Editando: ${groupForm.code || 'Grupo'}` : 'Registrar Nuevo Grupo',
                    icon: editingGroupId ? Pencil : Plus,
                    hasError: Object.values(groupErrors).some(Boolean),
                  },
                ]}
              />

              {groupView === 'LIST' && (
                <div className="space-y-5">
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

              {groupView === 'FORM' && (
                <form noValidate onSubmit={submitGroup} className="space-y-5">
                  <FormTabs
                    activeTab={groupSubTab}
                    onChange={(t) => setGroupSubTab(t as 'BASE' | 'CAPACITY')}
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

                  {groupSubTab === 'BASE' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField label="Año Lectivo" required error={groupErrors.academicYearId}>
                        <select
                          value={groupForm.academicYearId}
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, academicYearId: e.target.value });
                            setGroupErrors((p) => ({ ...p, academicYearId: '' }));
                          }}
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
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, campusId: e.target.value });
                            setGroupErrors((p) => ({ ...p, campusId: '' }));
                          }}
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
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, shiftId: e.target.value });
                            setGroupErrors((p) => ({ ...p, shiftId: '' }));
                          }}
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
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, gradeLevelId: e.target.value });
                            setGroupErrors((p) => ({ ...p, gradeLevelId: '' }));
                          }}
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
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, code: e.target.value.toUpperCase() });
                            setGroupErrors((p) => ({ ...p, code: '' }));
                          }}
                          placeholder="601 o 10-A"
                          className={fieldInputClass(Boolean(groupErrors.code))}
                        />
                      </FormField>

                      <FormField label="Nombre del Grupo" required icon={Users} error={groupErrors.name}>
                        <input
                          value={groupForm.name}
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, name: e.target.value });
                            setGroupErrors((p) => ({ ...p, name: '' }));
                          }}
                          placeholder="Sexto 601"
                          className={fieldInputClass(Boolean(groupErrors.name))}
                        />
                      </FormField>
                    </div>
                  )}

                  {groupSubTab === 'CAPACITY' && (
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
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, maxCapacity: Number(e.target.value) });
                            setGroupErrors((p) => ({ ...p, maxCapacity: '' }));
                          }}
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

                      <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                        <input
                          type="checkbox"
                          checked={groupForm.isActive}
                          onChange={(e) => setGroupForm({ ...groupForm, isActive: e.target.checked })}
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block text-slate-900">Grupo Activo</strong>
                          <span className="mt-0.5 block text-slate-600">
                            Los grupos activos están habilitados para recibir matrículas y carga docente.
                          </span>
                        </span>
                      </label>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGroupId(null);
                        setGroupView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-4 w-4" />
                      {saving ? 'Guardando...' : editingGroupId ? 'Actualizar Grupo' : 'Guardar Grupo'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
