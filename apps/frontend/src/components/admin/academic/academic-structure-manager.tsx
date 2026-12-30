'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  GraduationCap,
  Grid2x2Plus,
  Hash,
  History,
  Layers,
  LayoutList,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Star,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  getAcademicYearStatusLabel,
  resolveAcademicYearStatus,
  type AcademicYearStatusCode,
} from '@cincod/shared-types';
import {
  compareGroupCatalogItems,
  compareSimatGrades,
  compareSimatGroups,
  compareSimatShifts,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
} from '@cincod/shared-validation';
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
import { deriveAcademicCascade } from '@/lib/academic-cascade';
import { apiFetch } from '@/lib/api';
import { AcademicYearReadinessDashboard } from './academic-year-readiness-dashboard';
import type {
  AcademicGroupItem,
  AcademicYearItem,
  GradeLevelItem,
  GroupCatalogItem,
  ShiftItem,
  TeacherProfileItem,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';

export type StructureTabKey = 'YEARS' | 'SHIFTS' | 'GRADES' | 'GROUP_CATALOG' | 'GROUPS';

function IndeterminateCheckbox({
  checked,
  indeterminate,
  disabled,
  title,
  ariaLabel,
  onChange,
}: {
  checked: boolean;
  indeterminate: boolean;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  onChange: (checked: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.checked)}
      className={`h-4 w-4 rounded border-slate-300 accent-red-600 ${
        disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
      }`}
    />
  );
}

interface AcademicStructureManagerProps {
  token: string;
  schoolName?: string;
  campuses: AdminCampusItem[];
  initialTab?: StructureTabKey;
  singleView?: boolean;
  defaultGroupCapacity?: number;
  onNavigate?: (section: string, tab?: string) => void;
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
  GROUP_CATALOG: {
    title: 'Grupos (Catálogo SIMAT)',
    subtitle:
      'Configura los códigos SIMAT de grupo (01, 02, 03...) y el nombre libre que desees mostrar (ej. A, B, Único, Bilingüe) con estado Activo / Inactivo.',
  },
  GROUPS: {
    title: 'Grupos y Cupos (Oferta por Año)',
    subtitle:
      'Crea y administra la oferta anual cruzando Sede, Jornada, Grado y Grupo del catálogo con control transaccional de cupos, estado Activo/Inactivo y director de grupo.',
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
  defaultGroupCapacity = 35,
  onNavigate,
}: AcademicStructureManagerProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<StructureTabKey>(initialTab);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [years, setYears] = useState<AcademicYearItem[]>([]);
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [grades, setGrades] = useState<GradeLevelItem[]>([]);
  const [groupCatalog, setGroupCatalog] = useState<GroupCatalogItem[]>([]);
  const [groups, setGroups] = useState<AcademicGroupItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherProfileItem[]>([]);

  // Vistas LIST / FORM estilo CampusesManager por cada pestaña (Años Lectivos agrega pestaña HISTORY)
  const [yearView, setYearView] = useState<'ACTIVE' | 'HISTORY' | 'FORM'>('ACTIVE');
  const [yearReturnTab, setYearReturnTab] = useState<'ACTIVE' | 'HISTORY'>('ACTIVE');
  const [readinessYearId, setReadinessYearId] = useState<string>('');
  const [readinessRefreshKey, setReadinessRefreshKey] = useState<number>(0);
  const [shiftView, setShiftView] = useState<'LIST' | 'FORM'>('LIST');
  const [gradeView, setGradeView] = useState<'LIST' | 'FORM'>('LIST');
  const [gradeSubTab, setGradeSubTab] = useState<'GENERAL' | 'SIMAT'>('GENERAL');
  const [groupCatalogView, setGroupCatalogView] = useState<'LIST' | 'FORM'>('LIST');
  const [groupView, setGroupView] = useState<'LIST' | 'FORM' | 'BULK_GENERATE' | 'CLONE'>('LIST');
  const [groupSubTab, setGroupSubTab] = useState<'BASE' | 'CAPACITY'>('BASE');

  // Filtros dependientes en cascada de grupos (Año → Sede → Jornada → Grado + Estado)
  const [groupYearFilter, setGroupYearFilter] = useState('');
  const [groupCampusFilter, setGroupCampusFilter] = useState('');
  const [groupShiftFilter, setGroupShiftFilter] = useState('');
  const [groupGradeFilter, setGroupGradeFilter] = useState('');
  const [groupStatusFilter, setGroupStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  // Modo edición masiva en tabla (cupos, directores y borrado seguro en lote)
  const [bulkEditMode, setBulkEditMode] = useState(false);
  const [bulkEdits, setBulkEdits] = useState<
    Record<string, { maxCapacity: number; homeroomTeacherId: string; isActive: boolean }>
  >({});
  const [selectedEmptyGroupIds, setSelectedEmptyGroupIds] = useState<string[]>([]);
  const [deleteConfirmGroups, setDeleteConfirmGroups] = useState<AcademicGroupItem[] | null>(null);

  // Form Generación Masiva de Matriz (Año × Sedes × Jornadas × Grados × Grupos del Catálogo)
  const [bulkGenForm, setBulkGenForm] = useState({
    academicYearId: '',
    campusIds: [] as string[],
    shiftIds: [] as string[],
    gradeLevelIds: [] as string[],
    groupCodes: [] as string[],
    maxCapacity: 35,
    includeCampusInName: false,
  });

  // Form Clonación entre Años Lectivos
  const [cloneForm, setCloneForm] = useState({
    sourceAcademicYearId: '',
    targetAcademicYearId: '',
    campusIds: [] as string[],
    copyHomeroomTeachers: false,
    copyCoordinators: true,
  });

  // Form Año Lectivo
  const [editingYearId, setEditingYearId] = useState<string | null>(null);
  const [editingYearOriginalStatus, setEditingYearOriginalStatus] =
    useState<AcademicYearStatusCode | null>(null);
  const [finalizeModalYear, setFinalizeModalYear] = useState<AcademicYearItem | null>(null);
  const [finalizingYear, setFinalizingYear] = useState(false);
  const [yearForm, setYearForm] = useState<{
    yearCode: number;
    name: string;
    startsAt: string;
    endsAt: string;
    status: AcademicYearStatusCode;
    cloneGroups: boolean;
    cloneSourceYearId: string;
    copyHomeroomTeachers: boolean;
    copyCoordinators: boolean;
    clonePeriods: boolean;
  }>({
    yearCode: new Date().getFullYear(),
    name: `Año Lectivo ${new Date().getFullYear()}`,
    startsAt: `${new Date().getFullYear()}-01-15`,
    endsAt: `${new Date().getFullYear()}-11-30`,
    status: 'INSCRIPCION',
    cloneGroups: true,
    cloneSourceYearId: '',
    copyHomeroomTeachers: false,
    copyCoordinators: true,
    clonePeriods: true,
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

  // Form Catálogo Maestro de Grupos (aca_catalogo_grupos)
  const [editingGroupCatalogId, setEditingGroupCatalogId] = useState<string | null>(null);
  const [groupCatalogForm, setGroupCatalogForm] = useState({
    code: '',
    name: '',
    sortOrder: 0,
    isActive: true,
    syncGroupNames: true,
  });
  const [groupCatalogErrors, setGroupCatalogErrors] = useState<FieldErrors>({});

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
    setYearView('ACTIVE');
    setShiftView('LIST');
    setGradeView('LIST');
    setGroupCatalogView('LIST');
    setGroupView('LIST');
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [yList, sList, gList, gcList, grpList, tList] = await Promise.all([
        apiFetch<AcademicYearItem[]>('/api/academic/years', { token }),
        apiFetch<ShiftItem[]>('/api/academic/shifts', { token }),
        apiFetch<GradeLevelItem[]>('/api/academic/grades', { token }),
        apiFetch<GroupCatalogItem[]>('/api/academic/group-catalog', { token }),
        apiFetch<AcademicGroupItem[]>('/api/academic/groups', { token }),
        apiFetch<TeacherProfileItem[]>('/api/academic/teachers', { token }),
      ]);
      setYears(yList);
      setShifts([...sList].sort(compareSimatShifts));
      setGrades([...gList].sort(compareSimatGrades));
      setGroupCatalog([...gcList].sort(compareGroupCatalogItems));
      setGroups([...grpList].sort(compareSimatGroups));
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
    const vigente = years.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE');
    const latestWithGroups = vigente ?? years[0] ?? null;
    const maxCode = years.length > 0 ? Math.max(...years.map((y) => y.yearCode)) : new Date().getFullYear() - 1;
    const nextYear = vigente ? Math.max(vigente.yearCode + 1, maxCode + 1) : new Date().getFullYear();
    setEditingYearId(null);
    setEditingYearOriginalStatus(null);
    setYearReturnTab('ACTIVE');
    setYearForm({
      yearCode: nextYear,
      name: `Año Lectivo ${nextYear}`,
      startsAt: `${nextYear}-01-15`,
      endsAt: `${nextYear}-11-30`,
      status: years.length === 0 ? 'VIGENTE' : 'INSCRIPCION',
      cloneGroups: Boolean(latestWithGroups),
      cloneSourceYearId: latestWithGroups?.id ?? '',
      copyHomeroomTeachers: false,
      copyCoordinators: true,
      clonePeriods: Boolean(latestWithGroups),
    });
    setYearErrors({});
    setYearView('FORM');
    scrollTopSmooth();
  }

  function openEditYear(y: AcademicYearItem, returnTo?: 'ACTIVE' | 'HISTORY') {
    const st = resolveAcademicYearStatus(y);
    setEditingYearId(y.id);
    setEditingYearOriginalStatus(st);
    setYearReturnTab(returnTo ?? (st === 'FINALIZADO' ? 'HISTORY' : 'ACTIVE'));
    setYearForm({
      yearCode: y.yearCode,
      name: y.name,
      startsAt: toDateInput(y.startsAt),
      endsAt: toDateInput(y.endsAt),
      status: st,
      cloneGroups: false,
      cloneSourceYearId: '',
      copyHomeroomTeachers: false,
      copyCoordinators: false,
      clonePeriods: false,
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

    const basePayload = {
      yearCode: yearForm.yearCode,
      name: yearForm.name,
      startsAt: yearForm.startsAt,
      endsAt: yearForm.endsAt,
      status: yearForm.status,
      isCurrent: yearForm.status === 'VIGENTE',
      isClosed: yearForm.status === 'FINALIZADO',
    };

    setYearErrors({});
    setSaving(true);
    try {
      if (editingYearId) {
        await apiFetch(`/api/academic/years/${editingYearId}`, {
          method: 'PATCH',
          token,
          body: basePayload,
        });
        toast.success('Año lectivo actualizado', `${yearForm.name} (${getAcademicYearStatusLabel(yearForm.status)}) guardado.`);
      } else {
        const shouldClone = yearForm.status !== 'FINALIZADO' && Boolean(yearForm.cloneSourceYearId);
        const created = await apiFetch<
          AcademicYearItem & { clonedGroupsCount?: number; clonedPeriodsCount?: number }
        >('/api/academic/years', {
          method: 'POST',
          token,
          body: {
            ...basePayload,
            ...(shouldClone && yearForm.cloneGroups
              ? {
                  cloneGroupsFromYearId: yearForm.cloneSourceYearId,
                  copyHomeroomTeachers: yearForm.copyHomeroomTeachers,
                  copyCoordinators: yearForm.copyCoordinators,
                }
              : {}),
            ...(shouldClone && yearForm.clonePeriods
              ? { clonePeriodsFromYearId: yearForm.cloneSourceYearId }
              : {}),
          },
        });
        const extras: string[] = [];
        if (created.clonedGroupsCount && created.clonedGroupsCount > 0) {
          extras.push(`${created.clonedGroupsCount} grupo(s) clonado(s)`);
        }
        if (created.clonedPeriodsCount && created.clonedPeriodsCount > 0) {
          extras.push(`${created.clonedPeriodsCount} periodo(s) clonado(s)`);
        }
        toast.success(
          'Año lectivo aperturado',
          `${yearForm.name} quedó en estado ${getAcademicYearStatusLabel(yearForm.status)}${extras.length > 0 ? ` · ${extras.join(' · ')}` : ''}.`,
        );
      }
      await loadAll();
      setReadinessYearId('');
      setReadinessRefreshKey((k) => k + 1);
      setEditingYearId(null);
      setYearView(yearForm.status === 'FINALIZADO' ? 'HISTORY' : 'ACTIVE');
    } catch (err) {
      setYearErrors(extractFieldErrors(err));
      toast.error('Error guardando año lectivo', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleSetInscriptionYear(y: AcademicYearItem) {
    try {
      const res = await apiFetch<
        AcademicYearItem & { restoredVigente?: { yearCode: number; name: string } | null }
      >(`/api/academic/years/${y.id}/set-inscription`, { method: 'POST', token });
      toast.success(
        'Año habilitado para Inscripciones',
        res.restoredVigente
          ? `${y.name} pasó a EN INSCRIPCIÓN y ${res.restoredVigente.name} (${res.restoredVigente.yearCode}) quedó como Año Vigente.`
          : `${y.name} pasó a estado EN INSCRIPCIÓN sin alterar el año vigente.`,
      );
      await loadAll();
      setReadinessYearId('');
      setReadinessRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error('No se pudo habilitar en inscripción', err instanceof Error ? err.message : '');
    }
  }

  async function handleSetCurrentYear(y: AcademicYearItem) {
    try {
      const res = await apiFetch<
        AcademicYearItem & { movedToInscription?: { yearCode: number; name: string } | null }
      >(`/api/academic/years/${y.id}/set-current`, { method: 'POST', token });
      toast.success(
        'Año vigente actualizado',
        res.movedToInscription
          ? `${y.name} es ahora VIGENTE y ${res.movedToInscription.name} (${res.movedToInscription.yearCode}) pasó a EN INSCRIPCIÓN.`
          : `${y.name} es ahora VIGENTE y el año vigente anterior pasó a FINALIZADO.`,
      );
      await loadAll();
      setReadinessYearId('');
      setReadinessRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error('No se pudo activar el año como vigente', err instanceof Error ? err.message : '');
    }
  }

  async function confirmFinalizeYear() {
    if (!finalizeModalYear) return;
    setFinalizingYear(true);
    try {
      const res = await apiFetch<
        AcademicYearItem & { promotedYear?: { yearCode: number; name: string } }
      >(`/api/academic/years/${finalizeModalYear.id}/finalize`, { method: 'POST', token });
      toast.success(
        'Año lectivo finalizado',
        res.promotedYear
          ? `${finalizeModalYear.name} pasó a FINALIZADO y ${res.promotedYear.name} (${res.promotedYear.yearCode}) ahora es el Año Lectivo VIGENTE.`
          : `${finalizeModalYear.name} pasó a estado FINALIZADO.`,
      );
      setFinalizeModalYear(null);
      await loadAll();
      setReadinessYearId('');
      setReadinessRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error('No se pudo finalizar el año', err instanceof Error ? err.message : '');
    } finally {
      setFinalizingYear(false);
    }
  }

  async function handleDeleteYear(y: AcademicYearItem) {
    try {
      await apiFetch(`/api/academic/years/${y.id}`, { method: 'DELETE', token });
      toast.success('Año lectivo archivado', `${y.name} fue retirado.`);
      await loadAll();
      setReadinessYearId('');
      setReadinessRefreshKey((k) => k + 1);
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
  // HANDLERS: CATÁLOGO MAESTRO DE GRUPOS (aca_catalogo_grupos)
  // ---------------------------------------------------------------------------

  function openNewGroupCatalog() {
    const existingCodes = new Set(groupCatalog.map((gc) => gc.code.trim()));
    const maxNum = groupCatalog.reduce((max, gc) => {
      const m = /^\d+$/.test(gc.code.trim()) ? Number(gc.code.trim()) : 0;
      return Math.max(max, m);
    }, 0);
    let candidateNum = maxNum + 1;
    while (existingCodes.has(String(candidateNum).padStart(2, '0'))) {
      candidateNum += 1;
    }
    const nextCode = String(candidateNum).padStart(2, '0');
    const nextOrder =
      groupCatalog.reduce((max, gc) => Math.max(max, gc.sortOrder ?? 0), 0) + 1;

    setEditingGroupCatalogId(null);
    setGroupCatalogForm({
      code: nextCode,
      name: '',
      sortOrder: nextOrder,
      isActive: true,
      syncGroupNames: false,
    });
    setGroupCatalogErrors({});
    setGroupCatalogView('FORM');
    scrollTopSmooth();
  }

  function openEditGroupCatalog(item: GroupCatalogItem) {
    setEditingGroupCatalogId(item.id);
    setGroupCatalogForm({
      code: item.code,
      name: item.name ?? '',
      sortOrder: item.sortOrder,
      isActive: item.isActive,
      syncGroupNames: true,
    });
    setGroupCatalogErrors({});
    setGroupCatalogView('FORM');
    scrollTopSmooth();
  }

  async function submitGroupCatalog(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const rawCode = groupCatalogForm.code.trim();
    const code = /^\d$/.test(rawCode) ? rawCode.padStart(2, '0') : rawCode.toUpperCase();
    if (!code || !/^\d{2,4}$/.test(code)) {
      errs.code = 'El código SIMAT del grupo debe ser numérico de 2 a 4 dígitos (ej. 01, 02, 03).';
    }
    if (Object.keys(errs).length > 0) {
      setGroupCatalogErrors(errs);
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar el grupo.');
      return;
    }

    const payload = {
      code,
      name: groupCatalogForm.name.trim() || null,
      sortOrder: Number(groupCatalogForm.sortOrder) || 0,
      isActive: groupCatalogForm.isActive,
      ...(editingGroupCatalogId ? { syncGroupNames: groupCatalogForm.syncGroupNames } : {}),
    };

    setGroupCatalogErrors({});
    setSaving(true);
    try {
      if (editingGroupCatalogId) {
        const res = await apiFetch<GroupCatalogItem & { propagatedGroupsCount?: number }>(
          `/api/academic/group-catalog/${editingGroupCatalogId}`,
          {
            method: 'PATCH',
            token,
            body: payload,
          },
        );
        const propMsg =
          res.propagatedGroupsCount && res.propagatedGroupsCount > 0
            ? ` Se actualizaron ${res.propagatedGroupsCount} grupo(s) ofertado(s).`
            : '';
        toast.success(
          'Grupo actualizado en el catálogo',
          `Código SIMAT ${payload.code}${payload.name ? ` (${payload.name})` : ''} guardado.${propMsg}`,
        );
      } else {
        await apiFetch('/api/academic/group-catalog', { method: 'POST', token, body: payload });
        toast.success(
          'Grupo registrado en el catálogo',
          `Código SIMAT ${payload.code}${payload.name ? ` (${payload.name})` : ''} disponible para oferta.`,
        );
      }
      await loadAll();
      setEditingGroupCatalogId(null);
      setGroupCatalogView('LIST');
    } catch (err) {
      setGroupCatalogErrors(extractFieldErrors(err));
      toast.error('Error guardando grupo', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleGroupCatalogStatus(item: GroupCatalogItem) {
    try {
      await apiFetch(`/api/academic/group-catalog/${item.id}`, {
        method: 'PATCH',
        token,
        body: { isActive: !item.isActive },
      });
      toast.success(
        !item.isActive ? 'Grupo activado' : 'Grupo desactivado',
        `Grupo ${item.code} ahora está ${!item.isActive ? 'Activo' : 'Inactivo'}.`,
      );
      await loadAll();
    } catch (err) {
      toast.error('No se pudo cambiar el estado', err instanceof Error ? err.message : '');
    }
  }

  async function handleDeleteGroupCatalog(item: GroupCatalogItem) {
    try {
      await apiFetch(`/api/academic/group-catalog/${item.id}`, { method: 'DELETE', token });
      toast.success('Grupo eliminado del catálogo', item.code);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo eliminar el grupo', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // HANDLERS: GRUPOS ACADÉMICOS Y CUPOS
  // ---------------------------------------------------------------------------

  const activeCampuses = useMemo(() => campuses.filter((c) => c.isActive), [campuses]);
  const activeShifts = useMemo(() => shifts.filter((s) => s.isActive), [shifts]);
  const activeGrades = useMemo(() => grades.filter((g) => g.isActive), [grades]);
  const activeGroupCatalog = useMemo(() => groupCatalog.filter((gc) => gc.isActive), [groupCatalog]);

  function openNewGroup() {
    const curYear = years.find((y) => y.isCurrent) ?? years[0];
    const mainCampus = activeCampuses.find((c) => c.isMain) ?? activeCampuses[0];
    const firstShift = activeShifts[0];
    const firstGrade = activeGrades[0];
    const firstCatalogItem = activeGroupCatalog[0];
    const firstCatalogCode = firstCatalogItem?.code ?? '';

    setEditingGroupId(null);
    setGroupForm({
      academicYearId: groupYearFilter || curYear?.id || '',
      campusId:
        (groupCampusFilter && activeCampuses.some((c) => c.id === groupCampusFilter)
          ? groupCampusFilter
          : mainCampus?.id) || '',
      shiftId:
        (groupShiftFilter && activeShifts.some((s) => s.id === groupShiftFilter)
          ? groupShiftFilter
          : firstShift?.id) || '',
      gradeLevelId:
        (groupGradeFilter && activeGrades.some((g) => g.id === groupGradeFilter)
          ? groupGradeFilter
          : firstGrade?.id) || '',
      code: firstCatalogCode,
      name: firstCatalogItem?.name ?? '',
      homeroomTeacherId: '',
      maxCapacity: defaultGroupCapacity,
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
      name: grp.name ?? '',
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
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) {
      errs.code = 'Selecciona un grupo activo del catálogo SIMAT (ej. 01, 02, 03).';
    }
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
      name: groupForm.name.trim() || null,
      homeroomTeacherId: groupForm.homeroomTeacherId || null,
      maxCapacity: Number(groupForm.maxCapacity),
    };
    const displayLabel = formatAcademicGroupShortLabel({ code: payload.code, name: payload.name });

    setGroupErrors({});
    setSaving(true);
    try {
      if (editingGroupId) {
        await apiFetch(`/api/academic/groups/${editingGroupId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Grupo actualizado', `${displayLabel} fue guardado.`);
      } else {
        await apiFetch('/api/academic/groups', { method: 'POST', token, body: payload });
        toast.success('Grupo creado', `${displayLabel} quedó listo para matrículas.`);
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
      toast.success(
        'Cupo sincronizado (FOR UPDATE)',
        `Ocupación de ${formatAcademicGroupLabel(grp)} recalculada desde matrículas.`,
      );
      await loadAll();
    } catch (err) {
      toast.error('Error recalculando cupo', err instanceof Error ? err.message : '');
    }
  }

  function requestDeleteGroups(targets: AcademicGroupItem[]) {
    if (targets.length === 0) return;
    const allowed = targets.filter((g) => g.canDelete !== false);
    const blocked = targets.filter((g) => g.canDelete === false);

    if (allowed.length === 0) {
      const first = blocked[0];
      toast.warning(
        'Grupo protegido — no se puede eliminar',
        first?.deleteBlockReason ??
          `No puedes eliminar ${formatAcademicGroupLabel(first)} porque tiene registros académicos vinculados.`,
      );
      return;
    }

    if (blocked.length > 0) {
      toast.info(
        `${blocked.length} grupo(s) protegido(s) omitido(s)`,
        'Solo los grupos sin estudiantes, asistencia ni carga docente se incluirán en la eliminación.',
      );
    }

    setDeleteConfirmGroups(allowed);
  }

  async function confirmDeleteGroups() {
    if (!deleteConfirmGroups || deleteConfirmGroups.length === 0) return;
    setSaving(true);
    try {
      if (deleteConfirmGroups.length === 1) {
        const grp = deleteConfirmGroups[0];
        const label = formatAcademicGroupLabel(grp);
        await apiFetch(`/api/academic/groups/${grp.id}`, { method: 'DELETE', token });
        toast.success('Grupo eliminado', `${label} fue eliminado correctamente.`);
        setSelectedEmptyGroupIds((prev) => prev.filter((id) => id !== grp.id));
      } else {
        const ids = deleteConfirmGroups.map((g) => g.id);
        const res = await apiFetch<{
          deletedCount: number;
          blockedCount?: number;
          deletedIds: string[];
          skipped: Array<{ id: string; name: string; reason: string }>;
        }>('/api/academic/groups/bulk-delete', {
          method: 'POST',
          token,
          body: { ids },
        });
        const skippedList = res.skipped ?? [];
        if (res.deletedCount > 0 && skippedList.length === 0) {
          toast.success(
            'Eliminación masiva completada',
            `${res.deletedCount} grupo(s) eliminados correctamente.`,
          );
        } else if (res.deletedCount > 0 && skippedList.length > 0) {
          toast.warning(
            'Eliminación parcial completada',
            `${res.deletedCount} eliminados · ${skippedList.length} omitidos (${skippedList
              .slice(0, 2)
              .map((s) => `${s.name}: ${s.reason}`)
              .join('; ')}).`,
          );
        } else {
          toast.error(
            'No se pudieron eliminar los grupos seleccionados',
            skippedList
              .slice(0, 3)
              .map((s) => `${s.name}: ${s.reason}`)
              .join(' · ') || 'Todos los grupos seleccionados están protegidos.',
          );
        }
        const deletedSet = new Set(res.deletedIds ?? []);
        setSelectedEmptyGroupIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      }
      setDeleteConfirmGroups(null);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo completar la eliminación', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  function openBulkGenerateTab() {
    const curYear = years.find((y) => y.isCurrent && !y.isClosed) ?? years.find((y) => !y.isClosed) ?? years[0];
    setBulkGenForm({
      academicYearId: groupYearFilter || curYear?.id || '',
      campusIds:
        groupCampusFilter && activeCampuses.some((c) => c.id === groupCampusFilter)
          ? [groupCampusFilter]
          : activeCampuses.map((c) => c.id),
      shiftIds:
        groupShiftFilter && activeShifts.some((s) => s.id === groupShiftFilter)
          ? [groupShiftFilter]
          : activeShifts.slice(0, 1).map((s) => s.id),
      gradeLevelIds:
        groupGradeFilter && activeGrades.some((g) => g.id === groupGradeFilter)
          ? [groupGradeFilter]
          : activeGrades.map((g) => g.id),
      groupCodes: activeGroupCatalog.slice(0, 1).map((gc) => gc.code),
      maxCapacity: defaultGroupCapacity,
      includeCampusInName: false,
    });
    setGroupView('BULK_GENERATE');
  }

  function openCloneTab() {
    const sorted = [...years].sort((a, b) => b.yearCode - a.yearCode);
    const target = sorted.find((y) => !y.isClosed) ?? sorted[0];
    const source = sorted.find((y) => y.id !== target?.id) ?? sorted[0];
    setCloneForm({
      sourceAcademicYearId: source?.id ?? '',
      targetAcademicYearId: target?.id ?? '',
      campusIds: [],
      copyHomeroomTeachers: false,
      copyCoordinators: true,
    });
    setGroupView('CLONE');
  }

  function toggleBulkEditMode() {
    if (bulkEditMode) {
      setBulkEditMode(false);
      setBulkEdits({});
      setSelectedEmptyGroupIds([]);
      return;
    }
    const init: Record<string, { maxCapacity: number; homeroomTeacherId: string; isActive: boolean }> = {};
    for (const g of filteredGroups) {
      init[g.id] = {
        maxCapacity: g.maxCapacity,
        homeroomTeacherId: g.homeroomTeacherId ?? '',
        isActive: g.isActive,
      };
    }
    setBulkEdits(init);
    setSelectedEmptyGroupIds([]);
    setBulkEditMode(true);
  }

  async function handleSaveBulkUpdates() {
    const items = filteredGroups
      .filter((g) => {
        const draft = bulkEdits[g.id];
        if (!draft) return false;
        return (
          draft.maxCapacity !== g.maxCapacity ||
          (draft.homeroomTeacherId || null) !== (g.homeroomTeacherId || null) ||
          draft.isActive !== g.isActive
        );
      })
      .map((g) => {
        const draft = bulkEdits[g.id]!;
        return {
          id: g.id,
          maxCapacity: Number(draft.maxCapacity),
          homeroomTeacherId: draft.homeroomTeacherId || null,
          isActive: draft.isActive,
        };
      });

    if (items.length === 0) {
      toast.info('Sin cambios pendientes', 'Modifica algún cupo, director o estado antes de guardar.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ updatedCount: number }>('/api/academic/groups/bulk-update', {
        method: 'PATCH',
        token,
        body: { items },
      });
      toast.success(
        'Lote actualizado (FOR UPDATE)',
        `${res.updatedCount} grupo(s) actualizados con validación atómica de cupos.`,
      );
      setBulkEditMode(false);
      setBulkEdits({});
      await loadAll();
    } catch (err) {
      toast.error('Error guardando lote', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  function handleBulkDeleteEmptyGroups() {
    if (activeSelectedGroups.length === 0) return;
    requestDeleteGroups(activeSelectedGroups);
  }

  async function submitBulkGenerate(e: FormEvent) {
    e.preventDefault();
    const activeCatalogCodes = new Set(activeGroupCatalog.map((gc) => gc.code));
    const codes = Array.from(
      new Set(
        bulkGenForm.groupCodes
          .map((c) => c.trim().toUpperCase())
          .filter((c) => Boolean(c) && activeCatalogCodes.has(c)),
      ),
    );
    if (
      !bulkGenForm.academicYearId ||
      bulkGenForm.campusIds.length === 0 ||
      bulkGenForm.shiftIds.length === 0 ||
      bulkGenForm.gradeLevelIds.length === 0 ||
      codes.length === 0
    ) {
      toast.warning(
        'Completa la matriz de oferta',
        'Selecciona Año, al menos una Sede activa, una Jornada activa, un Grado activo y uno o más Grupos activos del catálogo.',
      );
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{
        createdCount: number;
        reactivatedCount: number;
        skippedCount: number;
        totalRequested: number;
      }>('/api/academic/groups/bulk-generate', {
        method: 'POST',
        token,
        body: {
          academicYearId: bulkGenForm.academicYearId,
          campusIds: bulkGenForm.campusIds,
          shiftIds: bulkGenForm.shiftIds,
          gradeLevelIds: bulkGenForm.gradeLevelIds,
          groupCodes: codes,
          maxCapacity: Number(bulkGenForm.maxCapacity),
          includeCampusInName: bulkGenForm.includeCampusInName,
        },
      });
      toast.success(
        'Oferta académica generada',
        `${res.createdCount} creados, ${res.reactivatedCount} reactivados, ${res.skippedCount} omitidos por ya existir.`,
      );
      setGroupYearFilter(bulkGenForm.academicYearId);
      setGroupView('LIST');
      await loadAll();
    } catch (err) {
      toast.error('Error generando grupos masivos', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function submitCloneYear(e: FormEvent) {
    e.preventDefault();
    if (!cloneForm.sourceAcademicYearId || !cloneForm.targetAcademicYearId) {
      toast.warning('Selecciona los años', 'Indica el año origen y el año destino.');
      return;
    }
    if (cloneForm.sourceAcademicYearId === cloneForm.targetAcademicYearId) {
      toast.warning('Años repetidos', 'El año destino debe ser diferente al año origen.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{
        createdCount: number;
        reactivatedCount: number;
        skippedCount: number;
      }>('/api/academic/groups/clone-year', {
        method: 'POST',
        token,
        body: {
          sourceAcademicYearId: cloneForm.sourceAcademicYearId,
          targetAcademicYearId: cloneForm.targetAcademicYearId,
          ...(cloneForm.campusIds.length > 0 ? { campusIds: cloneForm.campusIds } : {}),
          copyHomeroomTeachers: cloneForm.copyHomeroomTeachers,
          copyCoordinators: cloneForm.copyCoordinators,
        },
      });
      toast.success(
        'Oferta clonada exitosamente',
        `${res.createdCount} creados, ${res.reactivatedCount} reactivados, ${res.skippedCount} omitidos.`,
      );
      setGroupYearFilter(cloneForm.targetAcademicYearId);
      setGroupView('LIST');
      await loadAll();
    } catch (err) {
      toast.error('Error clonando oferta', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  // Cascada dependiente Año => Sede => Jornada => Grado (solo entidades activas configuradas en el año)
  const groupFilterCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: groupYearFilter,
          campusId: groupCampusFilter,
          shiftId: groupShiftFilter,
        },
        { onlyActive: false },
      ),
    [groups, groupYearFilter, groupCampusFilter, groupShiftFilter],
  );

  const filteredGroups = groups.filter((g) => {
    if (groupYearFilter && g.academicYearId !== groupYearFilter) return false;
    if (groupCampusFilter && g.campusId !== groupCampusFilter) return false;
    if (groupShiftFilter && g.shiftId !== groupShiftFilter) return false;
    if (groupGradeFilter && g.gradeLevelId !== groupGradeFilter) return false;
    const effectivelyActive =
      g.isEffectivelyActive !== undefined
        ? g.isEffectivelyActive
        : g.isActive &&
          g.campus.isActive !== false &&
          g.shift.isActive !== false &&
          g.gradeLevel.isActive !== false &&
          g.catalogActive !== false;
    if (groupStatusFilter === 'ACTIVE' && !effectivelyActive) return false;
    if (groupStatusFilter === 'INACTIVE' && effectivelyActive) return false;
    return true;
  });

  const deletableFilteredGroups = filteredGroups.filter((g) => g.canDelete !== false);
  const deletableFilteredIdSet = new Set(deletableFilteredGroups.map((g) => g.id));
  const activeSelectedGroupIds = selectedEmptyGroupIds.filter((id) =>
    deletableFilteredIdSet.has(id),
  );
  const activeSelectedGroups = filteredGroups.filter((g) =>
    activeSelectedGroupIds.includes(g.id),
  );

  const totalCap = filteredGroups.reduce((a, g) => a + g.maxCapacity, 0);
  const totalEnr = filteredGroups.reduce((a, g) => a + g.enrolledCount, 0);
  const totalInscribed = filteredGroups.reduce((a, g) => a + (g.inscribedCount ?? 0), 0);
  const totalAvail = Math.max(0, totalCap - totalEnr);

  const parsedBulkCodes = bulkGenForm.groupCodes;
  const estimatedBulkCombinations =
    bulkGenForm.campusIds.length *
    bulkGenForm.shiftIds.length *
    bulkGenForm.gradeLevelIds.length *
    parsedBulkCodes.length;

  const pendingBulkChangesCount = bulkEditMode
    ? filteredGroups.filter((g) => {
        const draft = bulkEdits[g.id];
        if (!draft) return false;
        return (
          draft.maxCapacity !== g.maxCapacity ||
          (draft.homeroomTeacherId || null) !== (g.homeroomTeacherId || null) ||
          draft.isActive !== g.isActive
        );
      }).length
    : 0;

  const currentYear = years.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE');
  const inscriptionYear = years.find((y) => resolveAcademicYearStatus(y) === 'INSCRIPCION');
  const maxYearCode = useMemo(
    () => (years.length > 0 ? Math.max(...years.map((y) => y.yearCode)) : null),
    [years],
  );
  const openYears = useMemo(
    () => years.filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO'),
    [years],
  );
  const finalizedYears = useMemo(
    () => years.filter((y) => resolveAcademicYearStatus(y) === 'FINALIZADO'),
    [years],
  );
  const effectiveReadinessYearId = useMemo(() => {
    if (readinessYearId && openYears.some((y) => y.id === readinessYearId)) {
      return readinessYearId;
    }
    return inscriptionYear?.id ?? currentYear?.id ?? '';
  }, [readinessYearId, openYears, inscriptionYear, currentYear]);
  const nextSuggestedYearCode = currentYear
    ? Math.max(currentYear.yearCode + 1, (maxYearCode ?? currentYear.yearCode) + 1)
    : new Date().getFullYear();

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

      {(currentYear || inscriptionYear) &&
        !(activeTab === 'YEARS' && yearView === 'ACTIVE') &&
        (!singleView || activeTab === 'YEARS' || activeTab === 'GROUPS') && (
          <div className="grid gap-3 md:grid-cols-2">
            {currentYear && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
                <div className="flex items-center gap-2.5">
                  <Star className="h-4 w-4 shrink-0 fill-emerald-500 text-emerald-600" />
                  <span>
                    <strong>Año Lectivo Vigente:</strong> {currentYear.name} ({currentYear.yearCode}) ·{' '}
                    {toDateInput(currentYear.startsAt)} a {toDateInput(currentYear.endsAt)}
                  </span>
                </div>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                  En Curso
                </span>
              </div>
            )}
            {inscriptionYear && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950">
                <div className="flex items-center gap-2.5">
                  <Calendar className="h-4 w-4 shrink-0 text-indigo-600" />
                  <span>
                    <strong>Año en Inscripción:</strong> {inscriptionYear.name} ({inscriptionYear.yearCode}) ·{' '}
                    {toDateInput(inscriptionYear.startsAt)} a {toDateInput(inscriptionYear.endsAt)}
                  </span>
                </div>
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                  Activo en Inscripciones
                </span>
              </div>
            )}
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
            {
              id: 'GROUP_CATALOG',
              label: 'Grupos (Catálogo)',
              icon: LayoutList,
              badgeCount: groupCatalog.length,
            },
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
                  const next = id as 'ACTIVE' | 'HISTORY' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingYearId) openNewYear();
                    else setYearView('FORM');
                  } else {
                    setEditingYearId(null);
                    setEditingYearOriginalStatus(null);
                    setYearView(next);
                  }
                }}
                tabs={[
                  {
                    id: 'ACTIVE',
                    label: 'Años Activos y Alistamiento',
                    icon: Calendar,
                    badgeCount: openYears.length,
                  },
                  {
                    id: 'HISTORY',
                    label: 'Histórico de Años',
                    icon: History,
                    badgeCount: finalizedYears.length,
                  },
                  {
                    id: 'FORM',
                    label: editingYearId ? `Editando: ${yearForm.yearCode}` : 'Registrar Año Lectivo',
                    icon: editingYearId ? Pencil : Plus,
                    hasError: Object.values(yearErrors).some(Boolean),
                  },
                ]}
              />

              {yearView === 'ACTIVE' && (
                <div className="space-y-6">
                  {/* Tarjetas superiores: Año en Inscripción y Año Lectivo Vigente */}
                  <div className="grid gap-4 lg:grid-cols-2">
                    {/* Tarjeta 1: Año en Inscripción */}
                    {inscriptionYear ? (
                      (() => {
                        const hasDeps =
                          (inscriptionYear._count?.groups ?? 0) > 0 ||
                          (inscriptionYear._count?.enrollments ?? 0) > 0;
                        const isInspected = effectiveReadinessYearId === inscriptionYear.id;
                        return (
                          <div
                            className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
                              isInspected
                                ? 'border-indigo-300 bg-indigo-50/60 shadow-sm ring-1 ring-indigo-200'
                                : 'border-indigo-200 bg-indigo-50/35'
                            }`}
                          >
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                                    <Calendar className="h-5 w-5" />
                                  </div>
                                  <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono text-base font-bold text-indigo-950">
                                        {inscriptionYear.yearCode}
                                      </span>
                                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-indigo-800">
                                        <CheckCircle2 className="h-3 w-3" />
                                        En Inscripción
                                      </span>
                                    </div>
                                    <p className="text-xs font-semibold text-indigo-900">
                                      {inscriptionYear.name}
                                    </p>
                                  </div>
                                </div>
                                <span className="rounded-lg bg-white/90 px-2.5 py-1 font-mono text-[11px] font-medium text-indigo-900 ring-1 ring-indigo-200/80">
                                  {toDateInput(inscriptionYear.startsAt)} →{' '}
                                  {toDateInput(inscriptionYear.endsAt)}
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                                <div className="rounded-xl bg-white/90 px-3 py-2 ring-1 ring-indigo-100">
                                  <p className="text-[10px] text-slate-500">Grupos</p>
                                  <p className="font-mono text-sm font-bold text-slate-900">
                                    {inscriptionYear._count?.groups ?? 0}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-white/90 px-3 py-2 ring-1 ring-indigo-100">
                                  <p className="text-[10px] text-slate-500">Matrículas</p>
                                  <p className="font-mono text-sm font-bold text-slate-900">
                                    {inscriptionYear._count?.enrollments ?? 0}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-white/90 px-3 py-2 ring-1 ring-indigo-100">
                                  <p className="text-[10px] text-slate-500">Malla</p>
                                  <p className="font-mono text-sm font-bold text-slate-900">
                                    {inscriptionYear._count?.curriculumPlans ?? 0}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-white/90 px-3 py-2 ring-1 ring-indigo-100">
                                  <p className="text-[10px] text-slate-500">Periodos</p>
                                  <p className="font-mono text-sm font-bold text-slate-900">
                                    {inscriptionYear._count?.periods ?? 0}
                                  </p>
                                </div>
                              </div>
                            </div>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-indigo-200/70 pt-3">
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleSetCurrentYear(inscriptionYear)}
                                  title="Establecer este año como VIGENTE"
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                                >
                                  <Star className="h-3.5 w-3.5" />
                                  Pasar a Vigente
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditYear(inscriptionYear, 'ACTIVE')}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Editar
                                </button>
                                {!hasDeps && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteYear(inscriptionYear)}
                                    title="Eliminar año lectivo vacío"
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Eliminar
                                  </button>
                                )}
                              </div>
                              {!isInspected && (
                                <button
                                  type="button"
                                  onClick={() => setReadinessYearId(inscriptionYear.id)}
                                  className="text-[11px] font-semibold text-indigo-700 underline-offset-2 hover:underline"
                                >
                                  Ver alistamiento ↓
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <div className="flex flex-col justify-between rounded-2xl border border-dashed border-indigo-300 bg-indigo-50/30 p-5">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 text-indigo-900">
                            <Calendar className="h-5 w-5 text-indigo-600" />
                            <h3 className="text-sm font-bold">Sin Año Lectivo en Inscripción</h3>
                          </div>
                          <p className="text-xs leading-relaxed text-indigo-950/80">
                            Apertura el año <strong>{nextSuggestedYearCode}</strong> en estado{' '}
                            <strong>En Inscripción</strong> para preparar grupos, malla curricular,
                            periodos, promoción e inscripciones sin interrumpir el año vigente.
                          </p>
                        </div>
                        <div className="mt-4 flex justify-end">
                          <button
                            type="button"
                            onClick={openNewYear}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
                          >
                            <Plus className="h-4 w-4" />
                            Aperturar Año {nextSuggestedYearCode}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Tarjeta 2: Año Lectivo Vigente */}
                    {currentYear ? (
                      (() => {
                        const isHighestYear =
                          maxYearCode !== null && currentYear.yearCode === maxYearCode;
                        const hasEarlierYear = years.some(
                          (other) => other.yearCode < currentYear.yearCode,
                        );
                        const canMarkInscription = isHighestYear && hasEarlierYear;
                        const isInspected = effectiveReadinessYearId === currentYear.id;
                        return (
                          <div
                            className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
                              isInspected
                                ? 'border-emerald-300 bg-emerald-50/60 shadow-sm ring-1 ring-emerald-200'
                                : 'border-emerald-200 bg-emerald-50/35'
                            }`}
                          >
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                                    <Star className="h-5 w-5 fill-white" />
                                  </div>
                                  <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono text-base font-bold text-emerald-950">
                                        {currentYear.yearCode}
                                      </span>
                                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                                        <CheckCircle2 className="h-3 w-3" />
                                        Vigente · En Curso
                                      </span>
                                    </div>
                                    <p className="text-xs font-semibold text-emerald-900">
                                      {currentYear.name}
                                    </p>
                                  </div>
                                </div>
                                <span className="rounded-lg bg-white/90 px-2.5 py-1 font-mono text-[11px] font-medium text-emerald-900 ring-1 ring-emerald-200/80">
                                  {toDateInput(currentYear.startsAt)} →{' '}
                                  {toDateInput(currentYear.endsAt)}
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                                <div className="rounded-xl bg-white/90 px-3 py-2 ring-1 ring-emerald-100">
                                  <p className="text-[10px] text-slate-500">Grupos</p>
                                  <p className="font-mono text-sm font-bold text-slate-900">
                                    {currentYear._count?.groups ?? 0}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-white/90 px-3 py-2 ring-1 ring-emerald-100">
                                  <p className="text-[10px] text-slate-500">Matrículas</p>
                                  <p className="font-mono text-sm font-bold text-slate-900">
                                    {currentYear._count?.enrollments ?? 0}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-white/90 px-3 py-2 ring-1 ring-emerald-100">
                                  <p className="text-[10px] text-slate-500">Malla</p>
                                  <p className="font-mono text-sm font-bold text-slate-900">
                                    {currentYear._count?.curriculumPlans ?? 0}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-white/90 px-3 py-2 ring-1 ring-emerald-100">
                                  <p className="text-[10px] text-slate-500">Periodos</p>
                                  <p className="font-mono text-sm font-bold text-slate-900">
                                    {currentYear._count?.periods ?? 0}
                                  </p>
                                </div>
                              </div>
                            </div>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-emerald-200/70 pt-3">
                              <div className="flex flex-wrap gap-1.5">
                                {canMarkInscription && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetInscriptionYear(currentYear)}
                                    title="Devolver el mayor año a EN INSCRIPCIÓN y restaurar el año anterior como VIGENTE"
                                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                                  >
                                    <Calendar className="h-3.5 w-3.5" />
                                    Inscripción
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setFinalizeModalYear(currentYear)}
                                  title="Finalizar año vigente actual (promueve el año EN INSCRIPCIÓN a VIGENTE)"
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                >
                                  <Lock className="h-3.5 w-3.5" />
                                  Finalizar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditYear(currentYear, 'ACTIVE')}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Editar
                                </button>
                              </div>
                              {!isInspected && (
                                <button
                                  type="button"
                                  onClick={() => setReadinessYearId(currentYear.id)}
                                  className="text-[11px] font-semibold text-emerald-700 underline-offset-2 hover:underline"
                                >
                                  Ver alistamiento ↓
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <div className="flex flex-col justify-between rounded-2xl border border-dashed border-amber-300 bg-amber-50/40 p-5">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 text-amber-900">
                            <AlertTriangle className="h-5 w-5 text-amber-600" />
                            <h3 className="text-sm font-bold">Sin Año Lectivo Vigente</h3>
                          </div>
                          <p className="text-xs leading-relaxed text-amber-950/80">
                            No hay un año en estado <strong>Vigente</strong>. Registra el año actual
                            o promueve uno desde Inscripción o el Histórico.
                          </p>
                        </div>
                        <div className="mt-4 flex justify-end">
                          <button
                            type="button"
                            onClick={openNewYear}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                          >
                            <Plus className="h-4 w-4" />
                            Registrar Año Vigente
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Dashboard de Alistamiento de Variables Requeridas para Iniciar un Nuevo Año */}
                  <AcademicYearReadinessDashboard
                    token={token}
                    selectedYearId={effectiveReadinessYearId || undefined}
                    onSelectYearId={(id) => setReadinessYearId(id)}
                    refreshKey={readinessRefreshKey}
                    onNavigate={onNavigate}
                    onOpenNewYear={openNewYear}
                    onEditYearById={(id) => {
                      const target = years.find((y) => y.id === id);
                      if (target) openEditYear(target, 'ACTIVE');
                    }}
                  />
                </div>
              )}

              {yearView === 'HISTORY' && (
                <DataTable
                  title="Histórico de Años Lectivos Finalizados"
                  exportFilename="historico_anios_lectivos"
                  schoolName={schoolName}
                  data={finalizedYears}
                  getRowKey={(y) => y.id}
                  searchPlaceholder="Buscar año histórico por código o nombre..."
                  emptyMessage="Aún no hay años lectivos finalizados en el histórico."
                  columns={[
                    {
                      key: 'year',
                      header: 'Año Lectivo',
                      render: (y) => (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">{y.yearCode}</span>
                          <span className="font-medium text-slate-800">{y.name}</span>
                        </div>
                      ),
                      exportValue: (y) => `${y.yearCode} - ${y.name} [Finalizado]`,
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
                      header: 'Grupos / Matrículas / Malla',
                      render: (y) => (
                        <span className="text-slate-700">
                          <strong>{y._count?.groups ?? 0}</strong> grupos ·{' '}
                          <strong>{y._count?.enrollments ?? 0}</strong> matrículas ·{' '}
                          <strong>{y._count?.curriculumPlans ?? 0}</strong> malla
                          {y._count?.periods !== undefined ? (
                            <>
                              {' '}
                              · <strong>{y._count.periods}</strong> periodos
                            </>
                          ) : null}
                        </span>
                      ),
                      exportValue: (y) =>
                        `${y._count?.groups ?? 0} grupos / ${y._count?.enrollments ?? 0} matrículas / ${y._count?.curriculumPlans ?? 0} malla`,
                    },
                    {
                      key: 'status',
                      header: 'Estado',
                      render: () => (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                          <Lock className="h-3 w-3" />
                          Finalizado
                        </span>
                      ),
                      exportValue: () => 'Finalizado',
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (y) => {
                        const hasDependencies =
                          (y._count?.groups ?? 0) > 0 || (y._count?.enrollments ?? 0) > 0;
                        const isHighestYear = maxYearCode !== null && y.yearCode === maxYearCode;
                        return (
                          <div className="flex flex-wrap gap-1.5">
                            {isHighestYear && (
                              <button
                                type="button"
                                onClick={() => handleSetInscriptionYear(y)}
                                title="Habilitar el mayor año lectivo en estado EN INSCRIPCIÓN"
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                              >
                                <Calendar className="h-3 w-3" />
                                Inscripción
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleSetCurrentYear(y)}
                              title="Reactivar este año histórico como VIGENTE"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                            >
                              <Star className="h-3 w-3" />
                              Pasar a Vigente
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditYear(y, 'HISTORY')}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" />
                              Editar
                            </button>
                            {!hasDependencies && (
                              <button
                                type="button"
                                onClick={() => handleDeleteYear(y)}
                                title="Eliminar año lectivo vacío"
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      },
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

                    <FormField
                      label="Estado del Ciclo de Vida del Año Lectivo"
                      required
                      className="sm:col-span-2"
                      hint={
                        editingYearOriginalStatus === 'VIGENTE'
                          ? 'El estado EN INSCRIPCIÓN aplica solo al mayor año. Para cerrar el año vigente utiliza la acción "Finalizar" en el directorio.'
                          : editingYearOriginalStatus === 'INSCRIPCION'
                            ? 'Un año EN INSCRIPCIÓN solo puede mantenerse en inscripción o pasar a VIGENTE (no puede finalizarse sin haber cursado vigencia).'
                            : 'EN INSCRIPCIÓN solo está permitido para el mayor año lectivo. Puedes reactivar un año anterior como VIGENTE si lo requieres.'
                      }
                    >
                      <SearchableSelect
                        value={yearForm.status}
                        onChange={(e) =>
                          setYearForm({
                            ...yearForm,
                            status: e.target.value as AcademicYearStatusCode,
                          })
                        }
                        className={fieldInputClass(false)}
                      >
                        {(!editingYearId ||
                          maxYearCode === null ||
                          yearForm.yearCode >= maxYearCode) && (
                          <option value="INSCRIPCION">
                            En Inscripción — Solo permitido para el mayor año lectivo
                          </option>
                        )}
                        <option value="VIGENTE">
                          Vigente — Año lectivo en curso
                        </option>
                        {editingYearOriginalStatus !== 'INSCRIPCION' &&
                          editingYearOriginalStatus !== 'VIGENTE' && (
                            <option value="FINALIZADO">
                              Finalizado — Solo consulta histórica (oculto en inscripciones y procesos activos)
                            </option>
                          )}
                      </SearchableSelect>
                    </FormField>

                    {!editingYearId && yearForm.status !== 'FINALIZADO' && years.length > 0 && (
                      <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 text-xs sm:col-span-2">
                        <div>
                          <p className="font-bold text-indigo-950">
                            Apertura rápida de oferta académica (recomendado)
                          </p>
                          <p className="mt-0.5 text-[11px] text-indigo-800">
                            Clona automáticamente los grupos activos (y periodos) desde un año existente para que
                            Inscripciones y Promoción queden listos de inmediato sin tener que crear grupos uno por uno.
                          </p>
                        </div>

                        <FormField label="Año Lectivo Origen para Clonar">
                          <SearchableSelect
                            value={yearForm.cloneSourceYearId}
                            onChange={(e) =>
                              setYearForm({ ...yearForm, cloneSourceYearId: e.target.value })
                            }
                            className={fieldInputClass(false)}
                          >
                            <option value="">No clonar (crear año vacío)</option>
                            {years.map((y) => (
                              <option key={y.id} value={y.id}>
                                {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))}) ·{' '}
                                {y._count?.groups ?? 0} grupos
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        {yearForm.cloneSourceYearId && (
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-indigo-200/80 bg-white p-2.5">
                              <input
                                type="checkbox"
                                checked={yearForm.cloneGroups}
                                onChange={(e) =>
                                  setYearForm({ ...yearForm, cloneGroups: e.target.checked })
                                }
                                className="mt-0.5 h-4 w-4"
                              />
                              <span>
                                <strong className="block text-slate-900">Clonar grupos activos y cupos</strong>
                                <span className="text-[11px] text-slate-600">
                                  Replica únicamente sedes, jornadas, grados y códigos SIMAT activos.
                                </span>
                              </span>
                            </label>

                            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-indigo-200/80 bg-white p-2.5">
                              <input
                                type="checkbox"
                                checked={yearForm.clonePeriods}
                                onChange={(e) =>
                                  setYearForm({ ...yearForm, clonePeriods: e.target.checked })
                                }
                                className="mt-0.5 h-4 w-4"
                              />
                              <span>
                                <strong className="block text-slate-900">Clonar periodos académicos</strong>
                                <span className="text-[11px] text-slate-600">
                                  Ajusta automáticamente las fechas al nuevo año en estado Próximo.
                                </span>
                              </span>
                            </label>

                            {yearForm.cloneGroups && (
                              <>
                                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 sm:col-span-2">
                                  <input
                                    type="checkbox"
                                    checked={yearForm.copyHomeroomTeachers}
                                    onChange={(e) =>
                                      setYearForm({ ...yearForm, copyHomeroomTeachers: e.target.checked })
                                    }
                                    className="h-4 w-4"
                                  />
                                  <span className="text-slate-700">
                                    Copiar también los <strong>directores de grupo</strong> activos del año origen
                                  </span>
                                </label>
                                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 sm:col-span-2">
                                  <input
                                    type="checkbox"
                                    checked={yearForm.copyCoordinators}
                                    onChange={(e) =>
                                      setYearForm({ ...yearForm, copyCoordinators: e.target.checked })
                                    }
                                    className="h-4 w-4"
                                  />
                                  <span className="text-slate-700">
                                    Copiar también la <strong>asignación anual de coordinadores</strong> por grupo
                                  </span>
                                </label>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingYearId(null);
                        setEditingYearOriginalStatus(null);
                        setYearView(yearReturnTab);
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
                        <SearchableSelect
                          value={gradeForm.educationLevel}
                          onChange={(e) => setGradeForm({ ...gradeForm, educationLevel: e.target.value })}
                          className={fieldInputClass(false)}
                        >
                          {Object.entries(EDUCATION_LEVEL_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </SearchableSelect>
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
                        <SearchableSelect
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
                        </SearchableSelect>
                      </FormField>

                      <FormField label="Carácter Educación Media">
                        <SearchableSelect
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
                        </SearchableSelect>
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

          {/* TAB 3.5: CATÁLOGO MAESTRO DE GRUPOS (aca_catalogo_grupos) */}
          {activeTab === 'GROUP_CATALOG' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={groupCatalogView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingGroupCatalogId) openNewGroupCatalog();
                    else setGroupCatalogView('FORM');
                  } else {
                    setEditingGroupCatalogId(null);
                    setGroupCatalogView('LIST');
                  }
                }}
                tabs={[
                  {
                    id: 'LIST',
                    label: 'Catálogo de Grupos',
                    icon: LayoutList,
                    badgeCount: groupCatalog.length,
                  },
                  {
                    id: 'FORM',
                    label: editingGroupCatalogId
                      ? `Editando: ${groupCatalogForm.code || 'Grupo'}`
                      : 'Registrar Nuevo Grupo',
                    icon: editingGroupCatalogId ? Pencil : Plus,
                    hasError: Object.values(groupCatalogErrors).some(Boolean),
                  },
                ]}
              />

              {groupCatalogView === 'LIST' && (
                <DataTable
                  title="Catálogo Maestro de Grupos"
                  exportFilename="catalogo_grupos"
                  schoolName={schoolName}
                  data={groupCatalog}
                  getRowKey={(gc) => gc.id}
                  defaultPageSize={20}
                  searchPlaceholder="Buscar por código o nombre de grupo..."
                  emptyMessage="No hay grupos registrados en el catálogo. Crea códigos SIMAT (ej. 01, 02, 03)."
                  columns={[
                    {
                      key: 'order',
                      header: '#',
                      render: (gc) => <span className="font-mono text-slate-500">{gc.sortOrder}</span>,
                      exportValue: (gc) => gc.sortOrder,
                    },
                    {
                      key: 'code',
                      header: 'Código SIMAT',
                      render: (gc) => (
                        <span className="font-mono text-sm font-bold text-slate-900">{gc.code}</span>
                      ),
                      exportValue: (gc) => gc.code,
                    },
                    {
                      key: 'name',
                      header: 'Nombre del Grupo',
                      render: (gc) =>
                        gc.name ? (
                          <span className="font-medium text-slate-800">{gc.name}</span>
                        ) : (
                          <span className="text-slate-400">Sin nombre adicional</span>
                        ),
                      exportValue: (gc) => gc.name || '',
                    },
                    {
                      key: 'groupsCount',
                      header: 'Grupos Ofertados',
                      render: (gc) => (
                        <span className="font-semibold text-slate-700">
                          {gc._count?.groups ?? 0} grupo(s)
                        </span>
                      ),
                      exportValue: (gc) => gc._count?.groups ?? 0,
                    },
                    {
                      key: 'status',
                      header: 'Estado',
                      render: (gc) => (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            gc.isActive
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {gc.isActive ? 'Activo' : 'Inactivo'}
                        </span>
                      ),
                      exportValue: (gc) => (gc.isActive ? 'Activo' : 'Inactivo'),
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (gc) => (
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleGroupCatalogStatus(gc)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                              gc.isActive
                                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            {gc.isActive ? 'Desactivar' : 'Activar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditGroupCatalog(gc)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGroupCatalog(gc)}
                            title="Eliminar grupo del catálogo (solo si no tiene grupos ofertados)"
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

              {groupCatalogView === 'FORM' && (() => {
                const editingCatalogItem = editingGroupCatalogId
                  ? groupCatalog.find((gc) => gc.id === editingGroupCatalogId) ?? null
                  : null;
                const linkedGroupsCount = editingCatalogItem?._count?.groups ?? 0;
                return (
                <form noValidate onSubmit={submitGroupCatalog} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      label="Código SIMAT del Grupo"
                      required
                      icon={Hash}
                      error={groupCatalogErrors.code}
                      hint="Código numérico SIMAT de 2 dígitos (ej. 01, 02, 03, 04). Al editarlo se actualiza automáticamente en todos los grupos ofertados."
                    >
                      <input
                        inputMode="numeric"
                        maxLength={4}
                        value={groupCatalogForm.code}
                        onChange={(e) => {
                          const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                          setGroupCatalogForm({
                            ...groupCatalogForm,
                            code: digitsOnly,
                          });
                          setGroupCatalogErrors((p) => ({ ...p, code: '' }));
                        }}
                        onBlur={() => {
                          const trimmed = groupCatalogForm.code.trim();
                          if (/^\d$/.test(trimmed)) {
                            setGroupCatalogForm((prev) => ({
                              ...prev,
                              code: trimmed.padStart(2, '0'),
                            }));
                          }
                        }}
                        placeholder="01"
                        className={fieldInputClass(Boolean(groupCatalogErrors.code))}
                      />
                    </FormField>

                    <FormField
                      label="Nombre del Grupo"
                      icon={LayoutList}
                      error={groupCatalogErrors.name}
                      hint="Nombre libre que desees asignarle al grupo (ej. A, B, Único, Bilingüe, 601)."
                    >
                      <input
                        value={groupCatalogForm.name}
                        onChange={(e) => {
                          setGroupCatalogForm({ ...groupCatalogForm, name: e.target.value });
                          setGroupCatalogErrors((p) => ({ ...p, name: '' }));
                        }}
                        placeholder="Ej. A, B, Único, Bilingüe"
                        className={fieldInputClass(Boolean(groupCatalogErrors.name))}
                      />
                    </FormField>

                    <FormField
                      label="Orden de Visualización"
                      hint="Orden numérico ascendente en listas y selectores."
                    >
                      <input
                        type="number"
                        min={0}
                        max={999}
                        value={groupCatalogForm.sortOrder}
                        onChange={(e) =>
                          setGroupCatalogForm({
                            ...groupCatalogForm,
                            sortOrder: Number(e.target.value),
                          })
                        }
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField
                      label="Estado del Grupo"
                      hint="Solo los grupos Activos aparecen en oferta anual, filtros y matrículas."
                    >
                      <SearchableSelect
                        value={groupCatalogForm.isActive ? 'ACTIVE' : 'INACTIVE'}
                        onChange={(e) =>
                          setGroupCatalogForm({
                            ...groupCatalogForm,
                            isActive: e.target.value === 'ACTIVE',
                          })
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="ACTIVE">Activo — Disponible en toda la plataforma</option>
                        <option value="INACTIVE">Inactivo — Oculto en selectores y oferta</option>
                      </SearchableSelect>
                    </FormField>

                    {editingGroupCatalogId && linkedGroupsCount > 0 && (
                      <label className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 text-xs sm:col-span-2">
                        <input
                          type="checkbox"
                          checked={groupCatalogForm.syncGroupNames}
                          onChange={(e) =>
                            setGroupCatalogForm({
                              ...groupCatalogForm,
                              syncGroupNames: e.target.checked,
                            })
                          }
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block text-slate-900">
                            Sincronizar también el nombre en los {linkedGroupsCount} grupo(s) ofertado(s) asociados
                          </strong>
                          <span className="mt-0.5 block text-slate-600">
                            El cambio de código SIMAT siempre se propaga automáticamente. Marca esta casilla si también deseas aplicar este nombre a todos los grupos ofertados de este código.
                          </span>
                        </span>
                      </label>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGroupCatalogId(null);
                        setGroupCatalogView('LIST');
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
                        : editingGroupCatalogId
                          ? 'Actualizar Grupo'
                          : 'Guardar Grupo'}
                    </button>
                  </div>
                </form>
                );
              })()}
            </div>
          )}

          {/* TAB 4: GRUPOS ACADÉMICOS, OFERTA MASIVA Y CUPOS */}
          {activeTab === 'GROUPS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={groupView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM' | 'BULK_GENERATE' | 'CLONE';
                  setBulkEditMode(false);
                  setSelectedEmptyGroupIds([]);
                  if (next === 'FORM') {
                    if (!editingGroupId) openNewGroup();
                    else setGroupView('FORM');
                  } else if (next === 'BULK_GENERATE') {
                    setEditingGroupId(null);
                    openBulkGenerateTab();
                  } else if (next === 'CLONE') {
                    setEditingGroupId(null);
                    openCloneTab();
                  } else {
                    setEditingGroupId(null);
                    setGroupView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Directorio y Edición Masiva', icon: Users, badgeCount: filteredGroups.length },
                  {
                    id: 'FORM',
                    label: editingGroupId ? `Editando: ${groupForm.code || 'Grupo'}` : 'Crear Grupo Individual',
                    icon: editingGroupId ? Pencil : Plus,
                    hasError: Object.values(groupErrors).some(Boolean),
                  },
                  {
                    id: 'BULK_GENERATE',
                    label: 'Generar Matriz Masiva',
                    icon: Grid2x2Plus,
                  },
                  {
                    id: 'CLONE',
                    label: 'Clonar desde Otro Año',
                    icon: Copy,
                  },
                ]}
              />

              {groupView === 'LIST' && (
                <div className="space-y-5">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3">
                      <p className="text-[11px] font-semibold uppercase text-indigo-700">Inscritos (Pend.)</p>
                      <p className="mt-1 text-xl font-bold text-indigo-900">{totalInscribed}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                      <p className="text-[11px] font-semibold uppercase text-emerald-700">Cupos Disponibles</p>
                      <p className="mt-1 text-xl font-bold text-emerald-900">{totalAvail}</p>
                    </div>
                  </div>

                  {/* Filtros dependientes en cascada: Año → Sede → Jornada → Grado + Estado */}
                  <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-5">
                    <FormField label="Año Lectivo">
                      <SearchableSelect
                        value={groupYearFilter}
                        onChange={(e) => {
                          setGroupYearFilter(e.target.value);
                          setGroupCampusFilter('');
                          setGroupShiftFilter('');
                          setGroupGradeFilter('');
                          setBulkEditMode(false);
                          setSelectedEmptyGroupIds([]);
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos los años activos</option>
                        {openYears.map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                    <FormField label="Sede Educativa">
                      <SearchableSelect
                        value={groupCampusFilter}
                        onChange={(e) => {
                          setGroupCampusFilter(e.target.value);
                          setGroupShiftFilter('');
                          setGroupGradeFilter('');
                          setBulkEditMode(false);
                          setSelectedEmptyGroupIds([]);
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todas las sedes activas</option>
                        {groupFilterCascade.campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                    <FormField label="Jornada">
                      <SearchableSelect
                        value={groupShiftFilter}
                        onChange={(e) => {
                          setGroupShiftFilter(e.target.value);
                          setGroupGradeFilter('');
                          setBulkEditMode(false);
                          setSelectedEmptyGroupIds([]);
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todas las jornadas</option>
                        {groupFilterCascade.shifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.code})
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                    <FormField label="Grado / CLEI">
                      <SearchableSelect
                        value={groupGradeFilter}
                        onChange={(e) => {
                          setGroupGradeFilter(e.target.value);
                          setBulkEditMode(false);
                          setSelectedEmptyGroupIds([]);
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos los grados</option>
                        {groupFilterCascade.grades.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({g.code})
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                    <FormField label="Estado">
                      <SearchableSelect
                        value={groupStatusFilter}
                        onChange={(e) => {
                          setGroupStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE');
                          setBulkEditMode(false);
                          setSelectedEmptyGroupIds([]);
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="ALL">Todos (Activos e Inactivos)</option>
                        <option value="ACTIVE">Solo Activos</option>
                        <option value="INACTIVE">Solo Inactivos</option>
                      </SearchableSelect>
                    </FormField>
                  </div>

                  {/* Barra de herramientas: Edición masiva */}
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={toggleBulkEditMode}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        bulkEditMode
                          ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      {bulkEditMode
                        ? 'Salir de Edición Masiva'
                        : 'Edición Masiva (Cupos, Directores y Borrado)'}
                    </button>
                  </div>

                  {bulkEditMode ? (
                    <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/30 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-slate-900">
                            Edición masiva de cupos, directores de grupo y eliminación segura
                          </p>
                          <p className="text-[11px] text-slate-600">
                            Solo se pueden eliminar grupos sin estudiantes, asistencia ni carga docente activa (candado = protegido).
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {activeSelectedGroupIds.length > 0 && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={handleBulkDeleteEmptyGroups}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {activeSelectedGroupIds.length === 1
                                ? 'Eliminar 1 seleccionado'
                                : `Eliminar ${activeSelectedGroupIds.length} seleccionados`}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={saving || pendingBulkChangesCount === 0}
                            onClick={handleSaveBulkUpdates}
                            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
                            style={{ backgroundColor: 'var(--brand-primary)' }}
                          >
                            <Save className="h-3.5 w-3.5" />
                            {saving
                              ? 'Guardando...'
                              : `Guardar cambios en lote (${pendingBulkChangesCount})`}
                          </button>
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                        <table className="min-w-full divide-y divide-slate-200 text-xs">
                          <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                            <tr>
                              <th className="px-3 py-2 text-left">
                                <IndeterminateCheckbox
                                  title="Seleccionar todos los grupos eliminables del filtro actual"
                                  ariaLabel="Seleccionar todos los grupos eliminables"
                                  disabled={deletableFilteredGroups.length === 0}
                                  checked={
                                    deletableFilteredGroups.length > 0 &&
                                    activeSelectedGroupIds.length === deletableFilteredGroups.length
                                  }
                                  indeterminate={
                                    activeSelectedGroupIds.length > 0 &&
                                    activeSelectedGroupIds.length < deletableFilteredGroups.length
                                  }
                                  onChange={(checked) => {
                                    setSelectedEmptyGroupIds(
                                      checked ? deletableFilteredGroups.map((g) => g.id) : [],
                                    );
                                  }}
                                />
                              </th>
                              <th className="px-3 py-2 text-left">Grupo / Grado</th>
                              <th className="px-3 py-2 text-left">Sede / Jornada</th>
                              <th className="px-3 py-2 text-left">Mat. / Insc.</th>
                              <th className="px-3 py-2 text-left">Cupo Máx.</th>
                              <th className="px-3 py-2 text-left">Director de Grupo</th>
                              <th className="px-3 py-2 text-center">Activo</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredGroups.map((g) => {
                              const draft = bulkEdits[g.id] ?? {
                                maxCapacity: g.maxCapacity,
                                homeroomTeacherId: g.homeroomTeacherId ?? '',
                                isActive: g.isActive,
                              };
                              const canDel = g.canDelete !== false;
                              return (
                                <tr key={g.id} className="hover:bg-slate-50/80">
                                  <td className="px-3 py-2">
                                    {canDel ? (
                                      <input
                                        type="checkbox"
                                        checked={selectedEmptyGroupIds.includes(g.id)}
                                        onChange={(e) =>
                                          setSelectedEmptyGroupIds((prev) =>
                                            e.target.checked
                                              ? [...prev, g.id]
                                              : prev.filter((id) => id !== g.id),
                                          )
                                        }
                                      />
                                    ) : (
                                      <span
                                        title={
                                          g.deleteBlockReason ??
                                          `Protegido: ${g.totalEnrollmentsCount ?? g.enrolledCount} estudiante(s) registrados`
                                        }
                                        className="inline-flex text-slate-400"
                                      >
                                        <Lock className="h-3.5 w-3.5" />
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2">
                                    <p className="font-semibold text-slate-900">
                                      {formatAcademicGroupShortLabel(g)}
                                    </p>
                                    <p className="text-[11px] text-slate-500">{g.gradeLevel.name}</p>
                                  </td>
                                  <td className="px-3 py-2">
                                    <p className="text-slate-800">{g.campus.name}</p>
                                    <p className="text-[11px] text-slate-500">{g.shift.name}</p>
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span className="font-semibold text-blue-800">
                                      {g.enrolledCount} mat.
                                    </span>
                                    {(g.inscribedCount ?? 0) > 0 && (
                                      <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                        +{g.inscribedCount} ins.
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2">
                                    <input
                                      type="number"
                                      min={Math.max(1, g.enrolledCount)}
                                      max={200}
                                      value={draft.maxCapacity}
                                      onChange={(e) =>
                                        setBulkEdits((prev) => ({
                                          ...prev,
                                          [g.id]: {
                                            ...draft,
                                            maxCapacity: Number(e.target.value),
                                          },
                                        }))
                                      }
                                      className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-900"
                                    />
                                  </td>
                                  <td className="px-3 py-2">
                                    <SearchableSelect
                                      value={draft.homeroomTeacherId}
                                      onChange={(e) =>
                                        setBulkEdits((prev) => ({
                                          ...prev,
                                          [g.id]: {
                                            ...draft,
                                            homeroomTeacherId: e.target.value,
                                          },
                                        }))
                                      }
                                      className="w-52 rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900"
                                    >
                                      <option value="">— Sin asignar —</option>
                                      {teachers
                                        .filter((t) => t.isActive)
                                        .map((t) => (
                                          <option key={t.id} value={t.id}>
                                            {t.user.firstName} {t.user.lastName}
                                          </option>
                                        ))}
                                    </SearchableSelect>
                                  </td>
                                  <td className="px-3 py-2 text-center">
                                    <input
                                      type="checkbox"
                                      checked={draft.isActive}
                                      onChange={(e) =>
                                        setBulkEdits((prev) => ({
                                          ...prev,
                                          [g.id]: {
                                            ...draft,
                                            isActive: e.target.checked,
                                          },
                                        }))
                                      }
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <DataTable
                      title="Grupos Académicos y Control de Cupos"
                      exportFilename="grupos_academicos"
                      schoolName={schoolName}
                      data={filteredGroups}
                      getRowKey={(g) => g.id}
                      getRowClassName={(g) =>
                        activeSelectedGroupIds.includes(g.id)
                          ? 'bg-red-50/60 hover:bg-red-50/90'
                          : ''
                      }
                      topBanner={({ filteredRows }) => {
                        if (activeSelectedGroupIds.length === 0) return null;
                        const deletableInView = filteredRows.filter((g) => g.canDelete !== false);
                        const protectedInView = filteredRows.length - deletableInView.length;
                        const selectedInViewCount = deletableInView.filter((g) =>
                          activeSelectedGroupIds.includes(g.id),
                        ).length;
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-200 bg-red-50/90 px-4 py-2.5 text-xs">
                            <div className="flex flex-wrap items-center gap-2 text-red-950">
                              <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                                {activeSelectedGroupIds.length} seleccionado(s)
                              </span>
                              {deletableInView.length > selectedInViewCount && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedEmptyGroupIds(deletableInView.map((g) => g.id))
                                  }
                                  className="font-semibold text-red-700 underline decoration-red-400 underline-offset-2 hover:text-red-900"
                                >
                                  Seleccionar los {deletableInView.length} eliminables de este filtro
                                </button>
                              )}
                              {protectedInView > 0 && (
                                <span className="text-[11px] text-slate-600">
                                  ({protectedInView} protegido(s) con estudiantes, asistencia o carga docente)
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedEmptyGroupIds([])}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <X className="h-3 w-3" />
                                Limpiar
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => requestDeleteGroups(activeSelectedGroups)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1 text-[11px] font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {activeSelectedGroupIds.length === 1
                                  ? 'Eliminar grupo seleccionado'
                                  : `Eliminar ${activeSelectedGroupIds.length} seleccionados`}
                              </button>
                            </div>
                          </div>
                        );
                      }}
                      searchPlaceholder="Buscar por grupo, código, grado, sede o director..."
                      emptyMessage="No hay grupos registrados para el filtro actual."
                      columns={[
                        {
                          key: 'select',
                          header: 'Seleccionar',
                          excludeFromExport: true,
                          className: 'w-10 !px-3',
                          headerRender: ({ paginatedRows }) => {
                            const pageDeletable = paginatedRows.filter((g) => g.canDelete !== false);
                            const pageSelected = pageDeletable.filter((g) =>
                              activeSelectedGroupIds.includes(g.id),
                            );
                            const allPageSelected =
                              pageDeletable.length > 0 &&
                              pageSelected.length === pageDeletable.length;
                            const somePageSelected =
                              pageSelected.length > 0 && pageSelected.length < pageDeletable.length;
                            return (
                              <IndeterminateCheckbox
                                checked={allPageSelected}
                                indeterminate={somePageSelected}
                                disabled={pageDeletable.length === 0}
                                ariaLabel="Seleccionar grupos eliminables de esta página"
                                title={
                                  pageDeletable.length === 0
                                    ? 'No hay grupos eliminables en esta página'
                                    : allPageSelected
                                      ? 'Quitar selección de esta página'
                                      : `Seleccionar ${pageDeletable.length} grupo(s) eliminables de esta página`
                                }
                                onChange={(checked) => {
                                  const pageIds = pageDeletable.map((g) => g.id);
                                  const pageSet = new Set(pageIds);
                                  setSelectedEmptyGroupIds((prev) =>
                                    checked
                                      ? Array.from(new Set([...prev, ...pageIds]))
                                      : prev.filter((id) => !pageSet.has(id)),
                                  );
                                }}
                              />
                            );
                          },
                          render: (g) => {
                            const canDel = g.canDelete !== false;
                            if (!canDel) {
                              return (
                                <span
                                  title={
                                    g.deleteBlockReason ??
                                    `Protegido: tiene ${g.totalEnrollmentsCount ?? g.enrolledCount} estudiante(s) registrados`
                                  }
                                  className="inline-flex cursor-not-allowed items-center"
                                >
                                  <input
                                    type="checkbox"
                                    disabled
                                    aria-label={`${formatAcademicGroupLabel(g)} protegido`}
                                    className="h-4 w-4 cursor-not-allowed rounded border-slate-200 opacity-40"
                                  />
                                </span>
                              );
                            }
                            const checked = activeSelectedGroupIds.includes(g.id);
                            return (
                              <input
                                type="checkbox"
                                checked={checked}
                                aria-label={`Seleccionar ${formatAcademicGroupLabel(g)}`}
                                title="Seleccionar grupo para eliminación individual o masiva"
                                onChange={(e) =>
                                  setSelectedEmptyGroupIds((prev) =>
                                    e.target.checked
                                      ? Array.from(new Set([...prev, g.id]))
                                      : prev.filter((id) => id !== g.id),
                                  )
                                }
                                className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-red-600"
                              />
                            );
                          },
                        },
                        {
                          key: 'group',
                          header: 'Grupo / Año',
                          render: (g) => (
                            <div>
                              <p className="font-semibold text-slate-900">
                                {formatAcademicGroupShortLabel(g)}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {g.academicYear.yearCode} · {g.gradeLevel.name}
                              </p>
                            </div>
                          ),
                          exportValue: (g) =>
                            `${formatAcademicGroupLabel(g)} [${g.academicYear.yearCode}]`,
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
                          header: 'Matriculados / Cupo',
                          render: (g) => (
                            <div className="min-w-[155px]">
                              <div className="flex items-center justify-between text-[11px] font-semibold">
                                <span className={g.availableSeats === 0 ? 'text-red-700' : 'text-slate-800'}>
                                  {g.enrolledCount} / {g.maxCapacity}
                                </span>
                                <span className="text-slate-500">{g.availableSeats} disp.</span>
                              </div>
                              {(g.inscribedCount ?? 0) > 0 && (
                                <p className="text-[10px] font-medium text-indigo-700">
                                  +{g.inscribedCount} inscrito(s) pendientes
                                </p>
                              )}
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
                          exportValue: (g) =>
                            `${g.enrolledCount}/${g.maxCapacity} (${g.availableSeats} disponibles, ${g.inscribedCount ?? 0} inscritos)`,
                        },
                        {
                          key: 'status',
                          header: 'Estado',
                          render: (g) => {
                            const inactiveReasons: string[] = [];
                            if (!g.isActive) inactiveReasons.push('Grupo inactivo');
                            if (g.campus.isActive === false) inactiveReasons.push('Sede inactiva');
                            if (g.shift.isActive === false) inactiveReasons.push('Jornada inactiva');
                            if (g.gradeLevel.isActive === false) inactiveReasons.push('Grado inactivo');
                            if (g.catalogActive === false) inactiveReasons.push('Catálogo inactivo');
                            const isEffActive = inactiveReasons.length === 0;
                            return (
                              <div>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                    isEffActive
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-slate-200 text-slate-600'
                                  }`}
                                >
                                  {isEffActive ? 'Activo' : 'Inactivo'}
                                </span>
                                {!isEffActive && inactiveReasons.length > 0 && (
                                  <p className="mt-0.5 text-[10px] text-amber-700">
                                    {inactiveReasons.join(' · ')}
                                  </p>
                                )}
                              </div>
                            );
                          },
                          exportValue: (g) =>
                            g.isEffectivelyActive !== false && g.isActive ? 'Activo' : 'Inactivo',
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
                              {g.canDelete === false ? (
                                <span
                                  title={
                                    g.deleteBlockReason ??
                                    `No eliminable: tiene ${g.totalEnrollmentsCount ?? g.enrolledCount} estudiante(s) registrados`
                                  }
                                  className="inline-flex cursor-not-allowed items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-400"
                                >
                                  <Lock className="h-3 w-3" />
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => requestDeleteGroups([g])}
                                  title="Eliminar grupo vacío (0 estudiantes, 0 asistencias, 0 cargas docentes)"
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
                </div>
              )}

              {groupView === 'BULK_GENERATE' && (
                <form onSubmit={submitBulkGenerate} className="space-y-5">
                  <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-xs text-blue-950">
                    <p className="font-bold">Generador Masivo de Oferta por Año Lectivo</p>
                    <p className="mt-1 text-blue-800">
                      Selecciona las sedes, jornadas, grados y sufijos de grupo que operarán en el año.
                      El sistema creará cada combinación que no exista y omitirá duplicados sin afectar
                      estudiantes previos.
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Año Lectivo Destino" required>
                      <SearchableSelect
                        value={bulkGenForm.academicYearId}
                        onChange={(e) =>
                          setBulkGenForm({ ...bulkGenForm, academicYearId: e.target.value })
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

                    <FormField label="Cupo Máximo Inicial por Grupo" required>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={bulkGenForm.maxCapacity}
                        onChange={(e) =>
                          setBulkGenForm({ ...bulkGenForm, maxCapacity: Number(e.target.value) })
                        }
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                    {/* Multi-select Sedes activas */}
                    <div className="rounded-xl border border-slate-200 p-3.5">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">
                          Sedes Activas ({bulkGenForm.campusIds.length}/{activeCampuses.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const activeIds = activeCampuses.map((c) => c.id);
                            setBulkGenForm({
                              ...bulkGenForm,
                              campusIds:
                                bulkGenForm.campusIds.length === activeIds.length ? [] : activeIds,
                            });
                          }}
                          className="text-[11px] font-semibold text-blue-700 hover:underline"
                        >
                          {bulkGenForm.campusIds.length === activeCampuses.length
                            ? 'Ninguna'
                            : 'Todas'}
                        </button>
                      </div>
                      <div className="max-h-52 space-y-1.5 overflow-y-auto text-xs">
                        {activeCampuses.map((c) => (
                          <label key={c.id} className="flex items-center gap-2 rounded p-1 hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={bulkGenForm.campusIds.includes(c.id)}
                              onChange={(e) =>
                                setBulkGenForm((prev) => ({
                                  ...prev,
                                  campusIds: e.target.checked
                                    ? [...prev.campusIds, c.id]
                                    : prev.campusIds.filter((id) => id !== c.id),
                                }))
                              }
                            />
                            <span className="truncate font-medium text-slate-800">
                              {c.name} <span className="text-slate-400">({c.code})</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Multi-select Jornadas activas */}
                    <div className="rounded-xl border border-slate-200 p-3.5">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">
                          Jornadas Activas ({bulkGenForm.shiftIds.length}/{activeShifts.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const activeIds = activeShifts.map((s) => s.id);
                            setBulkGenForm({
                              ...bulkGenForm,
                              shiftIds:
                                bulkGenForm.shiftIds.length === activeIds.length ? [] : activeIds,
                            });
                          }}
                          className="text-[11px] font-semibold text-blue-700 hover:underline"
                        >
                          {bulkGenForm.shiftIds.length === activeShifts.length
                            ? 'Ninguna'
                            : 'Todas'}
                        </button>
                      </div>
                      <div className="max-h-52 space-y-1.5 overflow-y-auto text-xs">
                        {activeShifts.map((s) => (
                          <label key={s.id} className="flex items-center gap-2 rounded p-1 hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={bulkGenForm.shiftIds.includes(s.id)}
                              onChange={(e) =>
                                setBulkGenForm((prev) => ({
                                  ...prev,
                                  shiftIds: e.target.checked
                                    ? [...prev.shiftIds, s.id]
                                    : prev.shiftIds.filter((id) => id !== s.id),
                                }))
                              }
                            />
                            <span className="truncate font-medium text-slate-800">
                              {s.name} <span className="text-slate-400">({s.code})</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Multi-select Grados activos */}
                    <div className="rounded-xl border border-slate-200 p-3.5">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">
                          Grados Activos ({bulkGenForm.gradeLevelIds.length}/{activeGrades.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const activeIds = activeGrades.map((g) => g.id);
                            setBulkGenForm({
                              ...bulkGenForm,
                              gradeLevelIds:
                                bulkGenForm.gradeLevelIds.length === activeIds.length ? [] : activeIds,
                            });
                          }}
                          className="text-[11px] font-semibold text-blue-700 hover:underline"
                        >
                          {bulkGenForm.gradeLevelIds.length === activeGrades.length
                            ? 'Ninguno'
                            : 'Todos'}
                        </button>
                      </div>
                      <div className="max-h-52 space-y-1.5 overflow-y-auto text-xs">
                        {activeGrades.map((g) => (
                          <label key={g.id} className="flex items-center gap-2 rounded p-1 hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={bulkGenForm.gradeLevelIds.includes(g.id)}
                              onChange={(e) =>
                                setBulkGenForm((prev) => ({
                                  ...prev,
                                  gradeLevelIds: e.target.checked
                                    ? [...prev.gradeLevelIds, g.id]
                                    : prev.gradeLevelIds.filter((id) => id !== g.id),
                                }))
                              }
                            />
                            <span className="truncate font-medium text-slate-800">
                              {g.name} <span className="text-slate-400">({g.code})</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Multi-select Grupos Activos del Catálogo */}
                    <div className="rounded-xl border border-slate-200 p-3.5">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">
                          Grupos Activos ({bulkGenForm.groupCodes.length}/{activeGroupCatalog.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const activeCodes = activeGroupCatalog.map((gc) => gc.code);
                            setBulkGenForm({
                              ...bulkGenForm,
                              groupCodes:
                                bulkGenForm.groupCodes.length === activeCodes.length ? [] : activeCodes,
                            });
                          }}
                          className="text-[11px] font-semibold text-blue-700 hover:underline"
                        >
                          {bulkGenForm.groupCodes.length === activeGroupCatalog.length
                            ? 'Ninguno'
                            : 'Todos'}
                        </button>
                      </div>
                      {activeGroupCatalog.length === 0 ? (
                        <p className="text-[11px] text-amber-800">
                          No hay grupos activos en el catálogo. Créalos en{' '}
                          <strong>Configuración → Grupos (Catálogo)</strong>.
                        </p>
                      ) : (
                        <div className="max-h-52 space-y-1.5 overflow-y-auto text-xs">
                          {activeGroupCatalog.map((gc) => (
                            <label key={gc.id} className="flex items-center gap-2 rounded p-1 hover:bg-slate-50">
                              <input
                                type="checkbox"
                                checked={bulkGenForm.groupCodes.includes(gc.code)}
                                onChange={(e) =>
                                  setBulkGenForm((prev) => ({
                                    ...prev,
                                    groupCodes: e.target.checked
                                      ? [...prev.groupCodes, gc.code]
                                      : prev.groupCodes.filter((c) => c !== gc.code),
                                  }))
                                }
                              />
                              <span className="truncate font-medium text-slate-800">
                                <span className="font-mono font-bold">{gc.code}</span>
                                {gc.name ? <span className="text-slate-500"> · {gc.name}</span> : null}
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <div>
                      <p className="font-bold text-slate-900">
                        Combinaciones a evaluar: {estimatedBulkCombinations} grupo(s)
                      </p>
                      <p className="text-slate-600">
                        {bulkGenForm.campusIds.length} sede(s) × {bulkGenForm.shiftIds.length} jornada(s) ×{' '}
                        {bulkGenForm.gradeLevelIds.length} grado(s) × {parsedBulkCodes.length} código(s)
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setGroupView('LIST')}
                        className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={saving || estimatedBulkCombinations === 0}
                        className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Grid2x2Plus className="h-4 w-4" />
                        {saving ? 'Generando...' : 'Generar Oferta Masiva'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {groupView === 'CLONE' && (
                <form onSubmit={submitCloneYear} className="space-y-5">
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs text-indigo-950">
                    <p className="font-bold">Clonar Oferta de Grupos desde Otro Año Lectivo</p>
                    <p className="mt-1 text-indigo-800">
                      Replica automáticamente Sedes, Jornadas, Grados, Códigos y Cupos máximos de un año
                      anterior hacia el nuevo año lectivo (con 0 estudiantes matriculados inicialmente).
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Año Lectivo Origen" required>
                      <SearchableSelect
                        value={cloneForm.sourceAcademicYearId}
                        onChange={(e) =>
                          setCloneForm({ ...cloneForm, sourceAcademicYearId: e.target.value })
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="">Selecciona año origen...</option>
                        {years.map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.yearCode} — {y.name} ({y._count?.groups ?? 0} grupos)
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Año Lectivo Destino" required>
                      <SearchableSelect
                        value={cloneForm.targetAcademicYearId}
                        onChange={(e) =>
                          setCloneForm({ ...cloneForm, targetAcademicYearId: e.target.value })
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="">Selecciona año destino...</option>
                        {years
                          .filter((y) => !y.isClosed)
                          .map((y) => (
                            <option key={y.id} value={y.id}>
                              {y.yearCode} — {y.name} ({y._count?.groups ?? 0} grupos)
                            </option>
                          ))}
                      </SearchableSelect>
                    </FormField>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3.5">
                    <p className="mb-2 text-xs font-bold text-slate-900">
                      Filtrar sedes activas a clonar (opcional — vacío clona todas las sedes activas)
                    </p>
                    <div className="flex flex-wrap gap-3 text-xs">
                      {activeCampuses.map((c) => (
                        <label
                          key={c.id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                        >
                          <input
                            type="checkbox"
                            checked={cloneForm.campusIds.includes(c.id)}
                            onChange={(e) =>
                              setCloneForm((prev) => ({
                                ...prev,
                                campusIds: e.target.checked
                                  ? [...prev.campusIds, c.id]
                                  : prev.campusIds.filter((id) => id !== c.id),
                              }))
                            }
                          />
                          <span>{c.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <input
                      type="checkbox"
                      checked={cloneForm.copyHomeroomTeachers}
                      onChange={(e) =>
                        setCloneForm({ ...cloneForm, copyHomeroomTeachers: e.target.checked })
                      }
                      className="mt-0.5 h-4 w-4"
                    />
                    <span>
                      <strong className="block text-slate-900">
                        Copiar directores de grupo asignados
                      </strong>
                      <span className="mt-0.5 block text-slate-600">
                        Mantiene el mismo docente director en los grupos clonados (si continúa activo).
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <input
                      type="checkbox"
                      checked={cloneForm.copyCoordinators}
                      onChange={(e) =>
                        setCloneForm({ ...cloneForm, copyCoordinators: e.target.checked })
                      }
                      className="mt-0.5 h-4 w-4"
                    />
                    <span>
                      <strong className="block text-slate-900">
                        Copiar asignación anual de coordinadores por grupo
                      </strong>
                      <span className="mt-0.5 block text-slate-600">
                        Replica los coordinadores académicos, de convivencia y generales asignados al año origen.
                      </span>
                    </span>
                  </label>

                  <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => setGroupView('LIST')}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Copy className="h-4 w-4" />
                      {saving ? 'Clonando...' : 'Clonar Oferta de Grupos'}
                    </button>
                  </div>
                </form>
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
                        <SearchableSelect
                          value={groupForm.academicYearId}
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, academicYearId: e.target.value });
                            setGroupErrors((p) => ({ ...p, academicYearId: '' }));
                          }}
                          className={fieldInputClass(Boolean(groupErrors.academicYearId))}
                        >
                          <option value="">Selecciona año activo...</option>
                          {openYears.map((y) => (
                            <option key={y.id} value={y.id}>
                              {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>

                      <FormField label="Sede Educativa" required error={groupErrors.campusId}>
                        <SearchableSelect
                          value={groupForm.campusId}
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, campusId: e.target.value });
                            setGroupErrors((p) => ({ ...p, campusId: '' }));
                          }}
                          className={fieldInputClass(Boolean(groupErrors.campusId))}
                        >
                          <option value="">Selecciona sede activa...</option>
                          {campuses
                            .filter((c) => c.isActive || (editingGroupId && c.id === groupForm.campusId))
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.code}) {c.isMain ? '★ Principal' : ''}
                                {!c.isActive ? ' [Inactiva]' : ''}
                              </option>
                            ))}
                        </SearchableSelect>
                      </FormField>

                      <FormField label="Jornada" required error={groupErrors.shiftId}>
                        <SearchableSelect
                          value={groupForm.shiftId}
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, shiftId: e.target.value });
                            setGroupErrors((p) => ({ ...p, shiftId: '' }));
                          }}
                          className={fieldInputClass(Boolean(groupErrors.shiftId))}
                        >
                          <option value="">Selecciona jornada activa...</option>
                          {shifts
                            .filter((s) => s.isActive || (editingGroupId && s.id === groupForm.shiftId))
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.code})
                                {!s.isActive ? ' [Inactiva]' : ''}
                              </option>
                            ))}
                        </SearchableSelect>
                      </FormField>

                      <FormField label="Grado / CLEI" required error={groupErrors.gradeLevelId}>
                        <SearchableSelect
                          value={groupForm.gradeLevelId}
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, gradeLevelId: e.target.value });
                            setGroupErrors((p) => ({ ...p, gradeLevelId: '' }));
                          }}
                          className={fieldInputClass(Boolean(groupErrors.gradeLevelId))}
                        >
                          <option value="">Selecciona grado activo...</option>
                          {grades
                            .filter(
                              (g) => g.isActive || (editingGroupId && g.id === groupForm.gradeLevelId),
                            )
                            .map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name} ({g.code})
                                {!g.isActive ? ' [Inactivo]' : ''}
                              </option>
                            ))}
                        </SearchableSelect>
                      </FormField>

                      <FormField
                        label="Grupo (Catálogo SIMAT Activo)"
                        required
                        icon={Hash}
                        error={groupErrors.code}
                        hint="Solo muestra grupos activos configurados en Configuración → Grupos (Catálogo)."
                      >
                        <SearchableSelect
                          value={groupForm.code}
                          onChange={(e) => {
                            const nextCode = e.target.value.toUpperCase();
                            const prevCat = groupCatalog.find(
                              (gc) => gc.code.toUpperCase() === groupForm.code.toUpperCase(),
                            );
                            const nextCat = groupCatalog.find(
                              (gc) => gc.code.toUpperCase() === nextCode,
                            );
                            const shouldAdoptCatalogName =
                              !groupForm.name.trim() ||
                              (prevCat?.name &&
                                groupForm.name.trim() === prevCat.name.trim());
                            setGroupForm({
                              ...groupForm,
                              code: nextCode,
                              name: shouldAdoptCatalogName
                                ? nextCat?.name ?? ''
                                : groupForm.name,
                            });
                            setGroupErrors((p) => ({ ...p, code: '' }));
                          }}
                          className={fieldInputClass(Boolean(groupErrors.code))}
                        >
                          <option value="">Selecciona grupo del catálogo...</option>
                          {groupCatalog
                            .filter(
                              (gc) =>
                                gc.isActive ||
                                (editingGroupId &&
                                  gc.code.toUpperCase() === groupForm.code.toUpperCase()),
                            )
                            .map((gc) => (
                              <option key={gc.id} value={gc.code}>
                                {gc.code}
                                {gc.name ? ` — ${gc.name}` : ''}
                                {!gc.isActive ? ' [Inactivo]' : ''}
                              </option>
                            ))}
                          {editingGroupId &&
                            groupForm.code &&
                            !groupCatalog.some(
                              (gc) => gc.code.toUpperCase() === groupForm.code.toUpperCase(),
                            ) && <option value={groupForm.code}>{groupForm.code}</option>}
                        </SearchableSelect>
                      </FormField>

                      <FormField
                        label="Nombre del Grupo (opcional)"
                        icon={Users}
                        error={groupErrors.name}
                        hint="Opcional. Si se deja vacío, se identificará automáticamente por Grado y Código."
                      >
                        <input
                          value={groupForm.name}
                          onChange={(e) => {
                            setGroupForm({ ...groupForm, name: e.target.value });
                            setGroupErrors((p) => ({ ...p, name: '' }));
                          }}
                          placeholder="Opcional (ej. Bilingüe, Aula Taller)"
                          className={fieldInputClass(Boolean(groupErrors.name))}
                        />
                      </FormField>

                      <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                        <input
                          type="checkbox"
                          checked={groupForm.isActive}
                          onChange={(e) => setGroupForm({ ...groupForm, isActive: e.target.checked })}
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block text-slate-900">Grupo Ofertado Activo</strong>
                          <span className="mt-0.5 block text-slate-600">
                            Solo los grupos activos se listan en inscripciones, matrículas, carga docente, planillas y boletines.
                          </span>
                        </span>
                      </label>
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
                        <SearchableSelect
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
                        </SearchableSelect>
                      </FormField>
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
      {/* Modal de confirmación para Finalizar el Año Lectivo VIGENTE */}
      {finalizeModalYear && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    inscriptionYear && inscriptionYear.yearCode > finalizeModalYear.yearCode
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-indigo-100 text-indigo-800'
                  }`}
                >
                  <Lock className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Finalizar Año Lectivo Vigente ({finalizeModalYear.yearCode})
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {finalizeModalYear.name} · {finalizeModalYear._count?.groups ?? 0} grupos ·{' '}
                    {finalizeModalYear._count?.enrollments ?? 0} matrículas
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={finalizingYear}
                onClick={() => setFinalizeModalYear(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {inscriptionYear && inscriptionYear.yearCode > finalizeModalYear.yearCode ? (
              <>
                <div className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950">
                  <p className="font-bold">Se ejecutará la transición atómica de vigencia:</p>
                  <ul className="list-disc space-y-1 pl-4 text-amber-900">
                    <li>
                      <strong>
                        {finalizeModalYear.name} ({finalizeModalYear.yearCode})
                      </strong>{' '}
                      pasará a estado <strong>FINALIZADO</strong> (solo consulta histórica; quedará oculto en
                      inscripciones, notas y asistencia).
                    </li>
                    <li>
                      <strong>
                        {inscriptionYear.name} ({inscriptionYear.yearCode})
                      </strong>{' '}
                      pasará automáticamente de <strong>En Inscripción</strong> a{' '}
                      <strong>VIGENTE</strong> (nuevo año lectivo en curso).
                    </li>
                  </ul>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3.5">
                  <button
                    type="button"
                    disabled={finalizingYear}
                    onClick={() => setFinalizeModalYear(null)}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={finalizingYear}
                    onClick={confirmFinalizeYear}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    {finalizingYear
                      ? 'Finalizando año...'
                      : `Finalizar ${finalizeModalYear.yearCode} y activar ${inscriptionYear.yearCode}`}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mt-4 space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-indigo-950">
                  <p className="font-bold">
                    Primero debes aperturar el siguiente año lectivo ({finalizeModalYear.yearCode + 1})
                  </p>
                  <p className="text-indigo-900">
                    Para evitar dejar la institución sin un año lectivo vigente activo, apertura primero el año{' '}
                    <strong>{finalizeModalYear.yearCode + 1}</strong> en estado <strong>En Inscripción</strong>{' '}
                    (puedes clonar automáticamente grupos y periodos). Luego podrás finalizar{' '}
                    <strong>{finalizeModalYear.yearCode}</strong> y el nuevo año asumirá como vigente de inmediato.
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3.5">
                  <button
                    type="button"
                    onClick={() => setFinalizeModalYear(null)}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFinalizeModalYear(null);
                      openNewYear();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Aperturar Año {finalizeModalYear.yearCode + 1} Ahora
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {deleteConfirmGroups && deleteConfirmGroups.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-slate-900">
                  {deleteConfirmGroups.length === 1
                    ? 'Confirmar eliminación de grupo'
                    : `Confirmar eliminación masiva (${deleteConfirmGroups.length} grupos)`}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Esta acción eliminará los grupos seleccionados de la oferta académica. Se valida en
                  servidor bajo bloqueo transaccional que cada grupo tenga{' '}
                  <strong>0 estudiantes, 0 asistencias y 0 cargas docentes activas</strong>.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setDeleteConfirmGroups(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Cerrar confirmación"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 text-xs">
              {deleteConfirmGroups.map((g) => (
                <div key={g.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">
                      {formatAcademicGroupLabel(g)}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {g.academicYear.yearCode} · {g.campus.name} · {g.shift.name}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                    0 est. · eliminable
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setDeleteConfirmGroups(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={confirmDeleteGroups}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {saving
                  ? 'Eliminando...'
                  : deleteConfirmGroups.length === 1
                    ? 'Sí, eliminar grupo'
                    : `Sí, eliminar ${deleteConfirmGroups.length} grupos`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
