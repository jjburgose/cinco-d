'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  ClipboardList,
  Copy,
  Hash,
  Layers,
  LayoutGrid,
  Pencil,
  Plus,
  Save,
  TableProperties,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { getAcademicYearStatusLabel, resolveAcademicYearStatus } from '@cincod/shared-types';
import {
  compareSimatGrades,
  compareSimatGroups,
  formatAcademicGroupLabel,
} from '@cincod/shared-validation';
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
import type {
  AcademicGroupItem,
  AcademicYearItem,
  AreaItem,
  CurriculumPlanItem,
  GradeLevelItem,
  SubjectItem,
  TeacherAssignmentItem,
  TeacherCandidateItem,
  TeacherProfileItem,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { TeacherLoadBoard, type TeacherLoadBatchPatch } from './teacher-load-board';

export type CurriculumTabKey = 'AREAS' | 'SUBJECTS' | 'CURRICULUM' | 'TEACHERS' | 'ASSIGNMENTS';

interface AcademicCurriculumManagerProps {
  token: string;
  schoolName?: string;
  initialTab?: CurriculumTabKey;
  singleView?: boolean;
}

const CURRICULUM_VIEW_META: Record<CurriculumTabKey, { title: string; subtitle: string }> = {
  AREAS: {
    title: 'Áreas Académicas',
    subtitle:
      'Define las áreas fundamentales y optativas del plan de estudios según la Ley 115 de 1994.',
  },
  SUBJECTS: {
    title: 'Asignaturas',
    subtitle:
      'Registra las asignaturas asociadas a cada área académica para conformar la malla curricular.',
  },
  CURRICULUM: {
    title: 'Malla Curricular',
    subtitle:
      'Configura las asignaturas por año lectivo y grado, intensidad horaria semanal, peso porcentual y clonación entre vigencias.',
  },
  TEACHERS: {
    title: 'Planta Docente',
    subtitle:
      'Administra el directorio de docentes vinculados al colegio, su código interno, especialidad y escalafón.',
  },
  ASSIGNMENTS: {
    title: 'Carga Académica Docente',
    subtitle:
      'Asigna cada docente a sus grupos y asignaturas del año lectivo (regla de alcance ABAC-01 para planillas 5D).',
  },
};

export function AcademicCurriculumManager({
  token,
  schoolName,
  initialTab = 'AREAS',
  singleView = false,
}: AcademicCurriculumManagerProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<CurriculumTabKey>(initialTab);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [years, setYears] = useState<AcademicYearItem[]>([]);
  const [grades, setGrades] = useState<GradeLevelItem[]>([]);
  const [groups, setGroups] = useState<AcademicGroupItem[]>([]);
  const [areas, setAreas] = useState<AreaItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [plans, setPlans] = useState<CurriculumPlanItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherProfileItem[]>([]);
  const [candidates, setCandidates] = useState<TeacherCandidateItem[]>([]);
  const [assignments, setAssignments] = useState<TeacherAssignmentItem[]>([]);

  // Vistas LIST / FORM estilo CampusesManager
  const [areaView, setAreaView] = useState<'LIST' | 'FORM'>('LIST');
  const [subjectView, setSubjectView] = useState<'LIST' | 'FORM'>('LIST');
  const [planView, setPlanView] = useState<'LIST' | 'FORM' | 'CLONE'>('LIST');
  const [teacherView, setTeacherView] = useState<'LIST' | 'FORM'>('LIST');
  const [loadView, setLoadView] = useState<'BOARD' | 'LIST' | 'FORM'>('BOARD');

  // Filtros dependientes en cascada (Malla y Carga Académica)
  const [subjectAreaFilter, setSubjectAreaFilter] = useState('');
  const [planYearFilter, setPlanYearFilter] = useState('');
  const [planGradeFilter, setPlanGradeFilter] = useState('');
  const [loadYearFilter, setLoadYearFilter] = useState('');
  const [loadCampusFilter, setLoadCampusFilter] = useState('');
  const [loadShiftFilter, setLoadShiftFilter] = useState('');
  const [loadGradeFilter, setLoadGradeFilter] = useState('');
  const [loadGroupFilter, setLoadGroupFilter] = useState('');
  const [loadTeacherFilter, setLoadTeacherFilter] = useState('');

  // Cascada en formulario de Asignación de Carga Docente (Año => Sede => Jornada => Grado => Grupo)
  const [loadFormYearId, setLoadFormYearId] = useState('');
  const [loadFormCampusId, setLoadFormCampusId] = useState('');
  const [loadFormShiftId, setLoadFormShiftId] = useState('');
  const [loadFormGradeId, setLoadFormGradeId] = useState('');

  // Form Área
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [areaForm, setAreaForm] = useState({ code: '', name: '', isMandatory: true, sortOrder: 0 });
  const [areaErrors, setAreaErrors] = useState<FieldErrors>({});

  // Form Asignatura
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [subjectForm, setSubjectForm] = useState({
    areaId: '',
    code: '',
    name: '',
    description: '',
    isActive: true,
  });
  const [subjectErrors, setSubjectErrors] = useState<FieldErrors>({});

  // Form Malla Curricular + Clonar
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editingPlanLabel, setEditingPlanLabel] = useState('');
  const [planForm, setPlanForm] = useState({
    academicYearId: '',
    gradeLevelId: '',
    subjectId: '',
    weeklyHours: 4,
    areaWeightPct: 100,
    isRequired: true,
  });
  const [planErrors, setPlanErrors] = useState<FieldErrors>({});
  const [cloneForm, setCloneForm] = useState({
    sourceAcademicYearId: '',
    targetAcademicYearId: '',
    gradeLevelId: '',
  });
  const [cloneErrors, setCloneErrors] = useState<FieldErrors>({});

  // Form Docente (aca_docentes)
  const [editingTeacherId, setEditingTeacherId] = useState<string | null>(null);
  const [editingTeacherName, setEditingTeacherName] = useState('');
  const [teacherForm, setTeacherForm] = useState({
    userId: '',
    employeeCode: '',
    specialty: '',
    scalingGrade: '',
    isActive: true,
  });
  const [teacherErrors, setTeacherErrors] = useState<FieldErrors>({});

  // Form Carga Docente (aca_carga_docente)
  const [editingLoadId, setEditingLoadId] = useState<string | null>(null);
  const [editingLoadLabel, setEditingLoadLabel] = useState('');
  const [loadForm, setLoadForm] = useState({
    teacherId: '',
    academicGroupId: '',
    subjectId: '',
    weeklyHours: 4,
    isActive: true,
  });
  const [loadErrors, setLoadErrors] = useState<FieldErrors>({});

  useEffect(() => {
    setActiveTab(initialTab);
    setAreaView('LIST');
    setSubjectView('LIST');
    setPlanView('LIST');
    setTeacherView('LIST');
    setLoadView('BOARD');
  }, [initialTab]);

  const loadAll = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) setLoading(true);
      try {
        const [yList, gList, grpList, aList, subList, pList, tList, candList, asgList] =
          await Promise.all([
            apiFetch<AcademicYearItem[]>('/api/academic/years', { token }),
            apiFetch<GradeLevelItem[]>('/api/academic/grades?onlyActive=true', { token }),
            apiFetch<AcademicGroupItem[]>('/api/academic/groups?onlyActive=true', { token }),
            apiFetch<AreaItem[]>('/api/academic/areas', { token }),
            apiFetch<SubjectItem[]>('/api/academic/subjects', { token }),
            apiFetch<CurriculumPlanItem[]>('/api/academic/curriculum-plans', { token }),
            apiFetch<TeacherProfileItem[]>('/api/academic/teachers', { token }),
            apiFetch<TeacherCandidateItem[]>('/api/academic/teacher-candidates', { token }).catch(
              () => [] as TeacherCandidateItem[],
            ),
            apiFetch<TeacherAssignmentItem[]>('/api/academic/teacher-assignments', { token }),
          ]);

        setYears(yList);
        setGrades([...gList].sort(compareSimatGrades));
        setGroups([...grpList].sort(compareSimatGroups));
        setAreas(aList);
        setSubjects(subList);
        setPlans(pList);
        setTeachers(tList);
        setCandidates(candList);
        setAssignments(asgList);

        const openYears = yList.filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO');
        const curYear =
          openYears.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE') ?? openYears[0] ?? yList[0];
        if (curYear) {
          setPlanYearFilter((prev) => prev || curYear.id);
          setLoadYearFilter((prev) => prev || curYear.id);
        }
      } catch (err) {
        toast.error(
          'Error cargando currículo y carga docente',
          err instanceof Error ? err.message : '',
        );
      } finally {
        if (!options?.silent) setLoading(false);
      }
    },
    [token, toast],
  );

  const applyTeacherLoadBatchPatch = useCallback(
    async (patch?: TeacherLoadBatchPatch) => {
      if (!patch) {
        await loadAll({ silent: true });
        return;
      }

      if (patch.affectedGroupIds.length > 0) {
        const affectedSet = new Set(patch.affectedGroupIds);
        setAssignments((prev) => {
          const kept = prev.filter((a) => !affectedSet.has(a.academicGroupId));
          return [...kept, ...patch.updatedAssignments].sort((a, b) => {
            const groupCmp = compareSimatGroups(a.academicGroup, b.academicGroup);
            if (groupCmp !== 0) return groupCmp;
            return a.subject.name.localeCompare(b.subject.name, 'es', {
              numeric: true,
              sensitivity: 'base',
            });
          });
        });
      }

      if (patch.homeroomUpdates.length > 0) {
        const homeroomMap = new Map(patch.homeroomUpdates.map((h) => [h.academicGroupId, h]));
        setGroups((prev) =>
          prev.map((g) => {
            const upd = homeroomMap.get(g.id);
            if (!upd) return g;
            return {
              ...g,
              homeroomTeacherId: upd.homeroomTeacherId,
              homeroomTeacher: upd.homeroomTeacher,
            };
          }),
        );
      }
    },
    [loadAll],
  );

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function scrollTopSmooth() {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleLoadGroupOrSubjectChange(nextGroupId: string, nextSubjectId: string) {
    const grp = groups.find((g) => g.id === nextGroupId);
    const matchingPlan = grp
      ? plans.find(
          (p) =>
            p.academicYearId === grp.academicYearId &&
            p.gradeLevelId === grp.gradeLevelId &&
            p.subjectId === nextSubjectId,
        )
      : undefined;

    setLoadForm((prev) => ({
      ...prev,
      academicGroupId: nextGroupId,
      subjectId: nextSubjectId,
      weeklyHours: matchingPlan ? matchingPlan.weeklyHours : prev.weeklyHours,
    }));
  }

  // ---------------------------------------------------------------------------
  // ÁREAS
  // ---------------------------------------------------------------------------

  function openNewArea() {
    setEditingAreaId(null);
    setAreaForm({ code: '', name: '', isMandatory: true, sortOrder: areas.length + 1 });
    setAreaErrors({});
    setAreaView('FORM');
    scrollTopSmooth();
  }

  function openEditArea(a: AreaItem) {
    setEditingAreaId(a.id);
    setAreaForm({
      code: a.code,
      name: a.name,
      isMandatory: a.isMandatory,
      sortOrder: a.sortOrder,
    });
    setAreaErrors({});
    setAreaView('FORM');
    scrollTopSmooth();
  }

  async function submitArea(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const code = areaForm.code.trim().toUpperCase();
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) errs.code = 'Usa letras mayúsculas, números o guiones.';
    if (areaForm.name.trim().length < 2) errs.name = 'Mínimo 2 caracteres.';
    if (Object.keys(errs).length > 0) {
      setAreaErrors(errs);
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar el área.');
      return;
    }

    const payload = {
      code,
      name: areaForm.name.trim(),
      isMandatory: areaForm.isMandatory,
      sortOrder: Number(areaForm.sortOrder),
    };

    setAreaErrors({});
    setSaving(true);
    try {
      if (editingAreaId) {
        await apiFetch(`/api/academic/areas/${editingAreaId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Área actualizada', `${payload.name} (${payload.code}) fue guardada.`);
      } else {
        await apiFetch('/api/academic/areas', { method: 'POST', token, body: payload });
        toast.success('Área creada', `${payload.name} (${payload.code}) quedó registrada.`);
      }
      await loadAll();
      setEditingAreaId(null);
      setAreaView('LIST');
    } catch (err) {
      setAreaErrors(extractFieldErrors(err));
      toast.error('Error guardando área', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function deleteArea(a: AreaItem) {
    try {
      await apiFetch(`/api/academic/areas/${a.id}`, { method: 'DELETE', token });
      toast.success('Área archivada', a.name);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo eliminar el área', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // ASIGNATURAS
  // ---------------------------------------------------------------------------

  function openNewSubject() {
    setEditingSubjectId(null);
    setSubjectForm({
      areaId: subjectAreaFilter || areas[0]?.id || '',
      code: '',
      name: '',
      description: '',
      isActive: true,
    });
    setSubjectErrors({});
    setSubjectView('FORM');
    scrollTopSmooth();
  }

  function openEditSubject(s: SubjectItem) {
    setEditingSubjectId(s.id);
    setSubjectForm({
      areaId: s.areaId,
      code: s.code,
      name: s.name,
      description: s.description ?? '',
      isActive: s.isActive,
    });
    setSubjectErrors({});
    setSubjectView('FORM');
    scrollTopSmooth();
  }

  async function submitSubject(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const code = subjectForm.code.trim().toUpperCase();
    if (!subjectForm.areaId) errs.areaId = 'Selecciona un área.';
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) errs.code = 'Usa letras mayúsculas, números o guiones.';
    if (subjectForm.name.trim().length < 2) errs.name = 'Mínimo 2 caracteres.';
    if (Object.keys(errs).length > 0) {
      setSubjectErrors(errs);
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar la asignatura.');
      return;
    }

    const payload = {
      areaId: subjectForm.areaId,
      code,
      name: subjectForm.name.trim(),
      description: subjectForm.description.trim() || null,
      isActive: subjectForm.isActive,
    };

    setSubjectErrors({});
    setSaving(true);
    try {
      if (editingSubjectId) {
        await apiFetch(`/api/academic/subjects/${editingSubjectId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Asignatura actualizada', `${payload.name} (${payload.code}) fue guardada.`);
      } else {
        await apiFetch('/api/academic/subjects', { method: 'POST', token, body: payload });
        toast.success('Asignatura creada', `${payload.name} (${payload.code}) quedó registrada.`);
      }
      await loadAll();
      setEditingSubjectId(null);
      setSubjectView('LIST');
    } catch (err) {
      setSubjectErrors(extractFieldErrors(err));
      toast.error('Error guardando asignatura', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function deleteSubject(s: SubjectItem) {
    try {
      await apiFetch(`/api/academic/subjects/${s.id}`, { method: 'DELETE', token });
      toast.success('Asignatura archivada', s.name);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo eliminar la asignatura', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // MALLA CURRICULAR
  // ---------------------------------------------------------------------------

  function openNewPlan() {
    setEditingPlanId(null);
    setEditingPlanLabel('');
    setPlanForm({
      academicYearId: planYearFilter || years.find((y) => y.isCurrent)?.id || years[0]?.id || '',
      gradeLevelId: planGradeFilter || grades[0]?.id || '',
      subjectId: subjects[0]?.id || '',
      weeklyHours: 4,
      areaWeightPct: 100,
      isRequired: true,
    });
    setPlanErrors({});
    setPlanView('FORM');
    scrollTopSmooth();
  }

  function openEditPlan(p: CurriculumPlanItem) {
    setEditingPlanId(p.id);
    setEditingPlanLabel(`${p.subject.name} · ${p.gradeLevel.name} (${p.academicYear.yearCode})`);
    setPlanForm({
      academicYearId: p.academicYearId,
      gradeLevelId: p.gradeLevelId,
      subjectId: p.subjectId,
      weeklyHours: p.weeklyHours,
      areaWeightPct: p.areaWeightPct,
      isRequired: p.isRequired,
    });
    setPlanErrors({});
    setPlanView('FORM');
    scrollTopSmooth();
  }

  function openClonePlans() {
    setCloneForm({
      sourceAcademicYearId: planYearFilter || years[0]?.id || '',
      targetAcademicYearId: years[1]?.id || '',
      gradeLevelId: planGradeFilter,
    });
    setCloneErrors({});
    setPlanView('CLONE');
    scrollTopSmooth();
  }

  async function submitPlan(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!editingPlanId) {
      if (!planForm.academicYearId) errs.academicYearId = 'Selecciona un año lectivo.';
      if (!planForm.gradeLevelId) errs.gradeLevelId = 'Selecciona un grado.';
      if (!planForm.subjectId) errs.subjectId = 'Selecciona una asignatura.';
    }
    if (planForm.weeklyHours < 1 || planForm.weeklyHours > 40) errs.weeklyHours = 'Entre 1 y 40 horas.';
    if (planForm.areaWeightPct <= 0 || planForm.areaWeightPct > 100) {
      errs.areaWeightPct = 'Entre 0.01% y 100%.';
    }
    if (Object.keys(errs).length > 0) {
      setPlanErrors(errs);
      toast.warning('Revisa los campos marcados');
      return;
    }

    setPlanErrors({});
    setSaving(true);
    try {
      if (editingPlanId) {
        await apiFetch(`/api/academic/curriculum-plans/${editingPlanId}`, {
          method: 'PATCH',
          token,
          body: {
            weeklyHours: Number(planForm.weeklyHours),
            areaWeightPct: Number(planForm.areaWeightPct),
            isRequired: planForm.isRequired,
          },
        });
        toast.success('Malla actualizada', 'Intensidad horaria y peso actualizados.');
      } else {
        await apiFetch('/api/academic/curriculum-plans', {
          method: 'POST',
          token,
          body: {
            academicYearId: planForm.academicYearId,
            gradeLevelId: planForm.gradeLevelId,
            subjectId: planForm.subjectId,
            weeklyHours: Number(planForm.weeklyHours),
            areaWeightPct: Number(planForm.areaWeightPct),
            isRequired: planForm.isRequired,
          },
        });
        toast.success('Asignatura agregada a la malla');
      }
      await loadAll();
      setEditingPlanId(null);
      setPlanView('LIST');
    } catch (err) {
      setPlanErrors(extractFieldErrors(err));
      toast.error('Error guardando malla curricular', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function submitClonePlans(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!cloneForm.sourceAcademicYearId) errs.sourceAcademicYearId = 'Selecciona año origen.';
    if (!cloneForm.targetAcademicYearId) errs.targetAcademicYearId = 'Selecciona año destino.';
    if (
      cloneForm.sourceAcademicYearId &&
      cloneForm.sourceAcademicYearId === cloneForm.targetAcademicYearId
    ) {
      errs.targetAcademicYearId = 'El año destino debe ser diferente al año origen.';
    }
    if (Object.keys(errs).length > 0) {
      setCloneErrors(errs);
      return;
    }

    setCloneErrors({});
    setSaving(true);
    try {
      const res = await apiFetch<{ createdCount: number; skippedCount: number }>(
        '/api/academic/curriculum-plans/clone',
        {
          method: 'POST',
          token,
          body: {
            sourceAcademicYearId: cloneForm.sourceAcademicYearId,
            targetAcademicYearId: cloneForm.targetAcademicYearId,
            ...(cloneForm.gradeLevelId ? { gradeLevelId: cloneForm.gradeLevelId } : {}),
          },
        },
      );
      toast.success(
        'Malla clonada',
        `${res.createdCount} asignaturas copiadas (${res.skippedCount} ya existían).`,
      );
      await loadAll();
      setPlanView('LIST');
    } catch (err) {
      setCloneErrors(extractFieldErrors(err));
      toast.error('No se pudo clonar la malla', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function deletePlan(p: CurriculumPlanItem) {
    try {
      await apiFetch(`/api/academic/curriculum-plans/${p.id}`, { method: 'DELETE', token });
      toast.success('Registro eliminado de la malla', p.subject.name);
      await loadAll();
    } catch (err) {
      toast.error('Error eliminando registro', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // PLANTA DOCENTE Y CARGA ACADÉMICA
  // ---------------------------------------------------------------------------

  function openNewTeacher() {
    setEditingTeacherId(null);
    setEditingTeacherName('');
    setTeacherForm({
      userId: candidates[0]?.id || '',
      employeeCode: '',
      specialty: '',
      scalingGrade: '',
      isActive: true,
    });
    setTeacherErrors({});
    setTeacherView('FORM');
    scrollTopSmooth();
  }

  function openEditTeacher(t: TeacherProfileItem) {
    setEditingTeacherId(t.id);
    setEditingTeacherName(`${t.user.firstName} ${t.user.lastName}`);
    setTeacherForm({
      userId: t.userId,
      employeeCode: t.employeeCode ?? '',
      specialty: t.specialty ?? '',
      scalingGrade: t.scalingGrade ?? '',
      isActive: t.isActive,
    });
    setTeacherErrors({});
    setTeacherView('FORM');
    scrollTopSmooth();
  }

  async function submitTeacher(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!editingTeacherId && !teacherForm.userId) {
      errs.userId = 'Selecciona un usuario registrado.';
    }
    if (Object.keys(errs).length > 0) {
      setTeacherErrors(errs);
      return;
    }

    setTeacherErrors({});
    setSaving(true);
    try {
      if (editingTeacherId) {
        await apiFetch(`/api/academic/teachers/${editingTeacherId}`, {
          method: 'PATCH',
          token,
          body: {
            employeeCode: teacherForm.employeeCode.trim() || null,
            specialty: teacherForm.specialty.trim() || null,
            scalingGrade: teacherForm.scalingGrade.trim() || null,
            isActive: teacherForm.isActive,
          },
        });
        toast.success('Docente actualizado', editingTeacherName);
      } else {
        await apiFetch('/api/academic/teachers', {
          method: 'POST',
          token,
          body: {
            userId: teacherForm.userId,
            employeeCode: teacherForm.employeeCode.trim() || null,
            specialty: teacherForm.specialty.trim() || null,
            scalingGrade: teacherForm.scalingGrade.trim() || null,
            isActive: teacherForm.isActive,
          },
        });
        toast.success('Docente vinculado a la planta académica', 'Se garantizó su rol TEACHER.');
      }
      await loadAll();
      setEditingTeacherId(null);
      setTeacherView('LIST');
    } catch (err) {
      setTeacherErrors(extractFieldErrors(err));
      toast.error('Error guardando docente', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function deleteTeacher(t: TeacherProfileItem) {
    try {
      await apiFetch(`/api/academic/teachers/${t.id}`, { method: 'DELETE', token });
      toast.success('Docente archivado', `${t.user.firstName} ${t.user.lastName}`);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo archivar el docente', err instanceof Error ? err.message : '');
    }
  }

  function openNewLoad() {
    const targetYearId = loadYearFilter || years.find((y) => y.isCurrent)?.id || years[0]?.id || '';
    const cascadeInit = deriveAcademicCascade(
      groups,
      {
        academicYearId: targetYearId,
        campusId: loadCampusFilter,
        shiftId: loadShiftFilter,
        gradeLevelId: loadGradeFilter,
      },
      { onlyActive: true },
    );
    const defaultGrp =
      (loadGroupFilter ? cascadeInit.groups.find((g) => g.id === loadGroupFilter) : null) ??
      cascadeInit.groups[0];
    setEditingLoadId(null);
    setEditingLoadLabel('');
    setLoadFormYearId(targetYearId);
    setLoadFormCampusId(defaultGrp?.campusId ?? loadCampusFilter ?? '');
    setLoadFormShiftId(defaultGrp?.shiftId ?? loadShiftFilter ?? '');
    setLoadFormGradeId(defaultGrp?.gradeLevelId ?? loadGradeFilter ?? '');
    setLoadForm({
      teacherId: loadTeacherFilter || teachers.find((t) => t.isActive)?.id || '',
      academicGroupId: defaultGrp?.id || '',
      subjectId: subjects.find((s) => s.isActive)?.id || '',
      weeklyHours: 4,
      isActive: true,
    });
    setLoadErrors({});
    setLoadView('FORM');
    scrollTopSmooth();
  }

  function openEditLoad(a: TeacherAssignmentItem) {
    setEditingLoadId(a.id);
    setEditingLoadLabel(`${a.subject.name} · ${formatAcademicGroupLabel(a.academicGroup)}`);
    setLoadForm({
      teacherId: a.teacherId,
      academicGroupId: a.academicGroupId,
      subjectId: a.subjectId,
      weeklyHours: a.weeklyHours,
      isActive: a.isActive,
    });
    setLoadErrors({});
    setLoadView('FORM');
    scrollTopSmooth();
  }

  async function submitLoad(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!loadForm.teacherId) errs.teacherId = 'Selecciona un docente.';
    if (!editingLoadId && !loadForm.academicGroupId) errs.academicGroupId = 'Selecciona un grupo.';
    if (!editingLoadId && !loadForm.subjectId) errs.subjectId = 'Selecciona una asignatura.';
    if (loadForm.weeklyHours < 1 || loadForm.weeklyHours > 40) errs.weeklyHours = 'Entre 1 y 40 horas.';
    if (Object.keys(errs).length > 0) {
      setLoadErrors(errs);
      return;
    }

    setLoadErrors({});
    setSaving(true);
    try {
      if (editingLoadId) {
        await apiFetch(`/api/academic/teacher-assignments/${editingLoadId}`, {
          method: 'PATCH',
          token,
          body: {
            teacherId: loadForm.teacherId,
            weeklyHours: Number(loadForm.weeklyHours),
            isActive: loadForm.isActive,
          },
        });
        toast.success('Carga académica actualizada');
      } else {
        await apiFetch('/api/academic/teacher-assignments', {
          method: 'POST',
          token,
          body: {
            teacherId: loadForm.teacherId,
            academicGroupId: loadForm.academicGroupId,
            subjectId: loadForm.subjectId,
            weeklyHours: Number(loadForm.weeklyHours),
            isActive: loadForm.isActive,
          },
        });
        toast.success('Carga académica asignada', 'Se envió notificación SSE en vivo al docente.');
      }
      await loadAll();
      setEditingLoadId(null);
      setLoadView('LIST');
    } catch (err) {
      setLoadErrors(extractFieldErrors(err));
      toast.error('Error guardando carga docente', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function deleteLoad(asg: TeacherAssignmentItem) {
    try {
      await apiFetch(`/api/academic/teacher-assignments/${asg.id}`, { method: 'DELETE', token });
      toast.success('Carga eliminada');
      await loadAll();
    } catch (err) {
      toast.error('Error eliminando asignación', err instanceof Error ? err.message : '');
    }
  }

  const filteredSubjects = subjects.filter((s) => !subjectAreaFilter || s.areaId === subjectAreaFilter);
  const filteredPlans = plans.filter((p) => {
    if (planYearFilter && p.academicYearId !== planYearFilter) return false;
    if (planGradeFilter && p.gradeLevelId !== planGradeFilter) return false;
    return true;
  });

  const areaWeightWarnings = useMemo(() => {
    if (!planYearFilter || !planGradeFilter) return [];
    const byArea = new Map<string, { name: string; total: number }>();
    for (const p of filteredPlans) {
      const prev = byArea.get(p.subject.area.id) ?? { name: p.subject.area.name, total: 0 };
      prev.total += Number(p.areaWeightPct);
      byArea.set(p.subject.area.id, prev);
    }
    return Array.from(byArea.values()).filter((a) => Math.abs(a.total - 100) > 0.01);
  }, [filteredPlans, planYearFilter, planGradeFilter]);

  const loadListCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: loadYearFilter,
          campusId: loadCampusFilter,
          shiftId: loadShiftFilter,
          gradeLevelId: loadGradeFilter,
        },
        { onlyActive: true },
      ),
    [groups, loadYearFilter, loadCampusFilter, loadShiftFilter, loadGradeFilter],
  );

  const loadFormCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: loadFormYearId,
          campusId: loadFormCampusId,
          shiftId: loadFormShiftId,
          gradeLevelId: loadFormGradeId,
        },
        { onlyActive: true },
      ),
    [groups, loadFormYearId, loadFormCampusId, loadFormShiftId, loadFormGradeId],
  );

  const filteredAssignments = assignments.filter((a) => {
    if (loadYearFilter && a.academicGroup.academicYear.id !== loadYearFilter) return false;
    if (loadCampusFilter && a.academicGroup.campus.id !== loadCampusFilter) return false;
    if (loadShiftFilter && a.academicGroup.shift.id !== loadShiftFilter) return false;
    if (loadGradeFilter && a.academicGroup.gradeLevel.id !== loadGradeFilter) return false;
    if (loadGroupFilter && a.academicGroupId !== loadGroupFilter) return false;
    if (loadTeacherFilter && a.teacherId !== loadTeacherFilter) return false;
    return true;
  });

  const totalHoursFilteredPlan = filteredPlans.reduce((acc, p) => acc + p.weeklyHours, 0);

  const activeMeta = CURRICULUM_VIEW_META[activeTab];

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h1 className="text-lg font-bold text-slate-900">
          {singleView ? activeMeta.title : 'Áreas, Malla Curricular y Carga Docente'}
        </h1>
        <p className="text-xs text-slate-500">
          {singleView
            ? activeMeta.subtitle
            : 'Configura áreas fundamentales (Ley 115), asignaturas, intensidad horaria por grado y la carga académica docente que regirá la política ABAC-01 en planillas 5D.'}
        </p>
      </div>

      {!singleView && (
        <FormTabs
          activeTab={activeTab}
          onChange={(id) => setActiveTab(id as CurriculumTabKey)}
          tabs={[
            { id: 'AREAS', label: 'Áreas', icon: Layers, badgeCount: areas.length },
            { id: 'SUBJECTS', label: 'Asignaturas', icon: BookMarked, badgeCount: subjects.length },
            { id: 'CURRICULUM', label: 'Malla Curricular', icon: TableProperties, badgeCount: plans.length },
            { id: 'TEACHERS', label: 'Planta Docente', icon: UserCheck, badgeCount: teachers.length },
            { id: 'ASSIGNMENTS', label: 'Carga Académica', icon: ClipboardList, badgeCount: assignments.length },
          ]}
        />
      )}

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : (
        <>
          {/* TAB 1: ÁREAS */}
          {activeTab === 'AREAS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={areaView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingAreaId) openNewArea();
                    else setAreaView('FORM');
                  } else {
                    setEditingAreaId(null);
                    setAreaView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Directorio de Áreas', icon: Layers, badgeCount: areas.length },
                  {
                    id: 'FORM',
                    label: editingAreaId ? `Editando: ${areaForm.code || 'Área'}` : 'Registrar Nueva Área',
                    icon: editingAreaId ? Pencil : Plus,
                    hasError: Object.values(areaErrors).some(Boolean),
                  },
                ]}
              />

              {areaView === 'LIST' && (
                <DataTable
                  title="Áreas Académicas"
                  exportFilename="areas_academicas"
                  schoolName={schoolName}
                  data={areas}
                  getRowKey={(a) => a.id}
                  columns={[
                    {
                      key: 'order',
                      header: '#',
                      render: (a) => <span className="font-mono text-slate-500">{a.sortOrder}</span>,
                      exportValue: (a) => a.sortOrder,
                    },
                    {
                      key: 'code',
                      header: 'Código',
                      render: (a) => <span className="font-mono font-bold text-slate-900">{a.code}</span>,
                      exportValue: (a) => a.code,
                    },
                    {
                      key: 'name',
                      header: 'Área',
                      render: (a) => <span className="font-medium text-slate-900">{a.name}</span>,
                      exportValue: (a) => a.name,
                    },
                    {
                      key: 'type',
                      header: 'Tipo',
                      render: (a) => (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            a.isMandatory ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {a.isMandatory ? 'Obligatoria' : 'Optativa'}
                        </span>
                      ),
                      exportValue: (a) => (a.isMandatory ? 'Obligatoria' : 'Optativa'),
                    },
                    {
                      key: 'subjects',
                      header: 'Asignaturas',
                      render: (a) => <span>{a._count?.subjects ?? 0}</span>,
                      exportValue: (a) => a._count?.subjects ?? 0,
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (a) => (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditArea(a)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteArea(a)}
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

              {areaView === 'FORM' && (
                <form noValidate onSubmit={submitArea} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Código de Área" required icon={Hash} error={areaErrors.code}>
                      <input
                        value={areaForm.code}
                        onChange={(e) => {
                          setAreaForm({ ...areaForm, code: e.target.value.toUpperCase() });
                          setAreaErrors((p) => ({ ...p, code: '' }));
                        }}
                        placeholder="MAT"
                        className={fieldInputClass(Boolean(areaErrors.code))}
                      />
                    </FormField>

                    <FormField label="Orden en Boletín">
                      <input
                        type="number"
                        value={areaForm.sortOrder}
                        onChange={(e) => setAreaForm({ ...areaForm, sortOrder: Number(e.target.value) })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField
                      label="Nombre del Área Académica"
                      required
                      icon={Layers}
                      error={areaErrors.name}
                      className="sm:col-span-2"
                    >
                      <input
                        value={areaForm.name}
                        onChange={(e) => {
                          setAreaForm({ ...areaForm, name: e.target.value });
                          setAreaErrors((p) => ({ ...p, name: '' }));
                        }}
                        placeholder="Matemáticas"
                        className={fieldInputClass(Boolean(areaErrors.name))}
                      />
                    </FormField>

                    <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={areaForm.isMandatory}
                        onChange={(e) => setAreaForm({ ...areaForm, isMandatory: e.target.checked })}
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        <strong className="block text-slate-900">Área Fundamental y Obligatoria</strong>
                        <span className="mt-0.5 block text-slate-600">
                          Se incluye en el cálculo de áreas obligatorias para promoción anual (Ley 115 / Decreto 1290).
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAreaId(null);
                        setAreaView('LIST');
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
                      {saving ? 'Guardando...' : editingAreaId ? 'Actualizar Área' : 'Guardar Área'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 2: ASIGNATURAS */}
          {activeTab === 'SUBJECTS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={subjectView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingSubjectId) openNewSubject();
                    else setSubjectView('FORM');
                  } else {
                    setEditingSubjectId(null);
                    setSubjectView('LIST');
                  }
                }}
                tabs={[
                  {
                    id: 'LIST',
                    label: 'Directorio de Asignaturas',
                    icon: BookMarked,
                    badgeCount: filteredSubjects.length,
                  },
                  {
                    id: 'FORM',
                    label: editingSubjectId
                      ? `Editando: ${subjectForm.code || 'Asignatura'}`
                      : 'Registrar Nueva Asignatura',
                    icon: editingSubjectId ? Pencil : Plus,
                    hasError: Object.values(subjectErrors).some(Boolean),
                  },
                ]}
              />

              {subjectView === 'LIST' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-3">
                    <FormField label="Filtrar por Área">
                      <SearchableSelect
                        value={subjectAreaFilter}
                        onChange={(e) => setSubjectAreaFilter(e.target.value)}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todas las áreas</option>
                        {areas.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                  </div>

                  <DataTable
                    title="Asignaturas"
                    exportFilename="asignaturas"
                    schoolName={schoolName}
                    data={filteredSubjects}
                    getRowKey={(s) => s.id}
                    emptyMessage="Aún no hay asignaturas registradas. Crea las asignaturas dentro de cada área."
                    columns={[
                      {
                        key: 'code',
                        header: 'Código',
                        render: (s) => <span className="font-mono font-bold text-slate-900">{s.code}</span>,
                        exportValue: (s) => s.code,
                      },
                      {
                        key: 'name',
                        header: 'Asignatura',
                        render: (s) => (
                          <div>
                            <p className="font-semibold text-slate-900">{s.name}</p>
                            {s.description && <p className="text-[11px] text-slate-500">{s.description}</p>}
                          </div>
                        ),
                        exportValue: (s) => s.name,
                      },
                      {
                        key: 'area',
                        header: 'Área',
                        render: (s) => (
                          <span className="text-slate-700">
                            {s.area.name}{' '}
                            <span className="font-mono text-[11px] text-slate-400">({s.area.code})</span>
                          </span>
                        ),
                        exportValue: (s) => `${s.area.name} (${s.area.code})`,
                      },
                      {
                        key: 'usage',
                        header: 'Malla / Cargas',
                        render: (s) => (
                          <span className="text-slate-600">
                            {s._count?.curriculumPlans ?? 0} mallas · {s._count?.teacherAssignments ?? 0} cargas
                          </span>
                        ),
                        exportValue: (s) => `${s._count?.curriculumPlans ?? 0} mallas`,
                      },
                      {
                        key: 'actions',
                        header: 'Acciones',
                        excludeFromExport: true,
                        render: (s) => (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditSubject(s)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" />
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteSubject(s)}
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

              {subjectView === 'FORM' && (
                <form noValidate onSubmit={submitSubject} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Área Académica" required error={subjectErrors.areaId}>
                      <SearchableSelect
                        value={subjectForm.areaId}
                        onChange={(e) => {
                          setSubjectForm({ ...subjectForm, areaId: e.target.value });
                          setSubjectErrors((p) => ({ ...p, areaId: '' }));
                        }}
                        className={fieldInputClass(Boolean(subjectErrors.areaId))}
                      >
                        <option value="">Selecciona área...</option>
                        {areas.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.code})
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Código de Asignatura" required icon={Hash} error={subjectErrors.code}>
                      <input
                        value={subjectForm.code}
                        onChange={(e) => {
                          setSubjectForm({ ...subjectForm, code: e.target.value.toUpperCase() });
                          setSubjectErrors((p) => ({ ...p, code: '' }));
                        }}
                        placeholder="MAT_ALG"
                        className={fieldInputClass(Boolean(subjectErrors.code))}
                      />
                    </FormField>

                    <FormField
                      label="Nombre de la Asignatura"
                      required
                      icon={BookMarked}
                      error={subjectErrors.name}
                      className="sm:col-span-2"
                    >
                      <input
                        value={subjectForm.name}
                        onChange={(e) => {
                          setSubjectForm({ ...subjectForm, name: e.target.value });
                          setSubjectErrors((p) => ({ ...p, name: '' }));
                        }}
                        placeholder="Álgebra y Geometría"
                        className={fieldInputClass(Boolean(subjectErrors.name))}
                      />
                    </FormField>

                    <FormField label="Descripción (opcional)" className="sm:col-span-2">
                      <textarea
                        rows={2}
                        value={subjectForm.description}
                        onChange={(e) => setSubjectForm({ ...subjectForm, description: e.target.value })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={subjectForm.isActive}
                        onChange={(e) => setSubjectForm({ ...subjectForm, isActive: e.target.checked })}
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        <strong className="block text-slate-900">Asignatura Activa</strong>
                        <span className="mt-0.5 block text-slate-600">
                          Disponible para malla curricular, carga docente y planillas 5D.
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSubjectId(null);
                        setSubjectView('LIST');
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
                        : editingSubjectId
                          ? 'Actualizar Asignatura'
                          : 'Guardar Asignatura'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 3: MALLA CURRICULAR */}
          {activeTab === 'CURRICULUM' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={planView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM' | 'CLONE';
                  if (next === 'CLONE') {
                    openClonePlans();
                  } else if (next === 'FORM') {
                    if (!editingPlanId) openNewPlan();
                    else setPlanView('FORM');
                  } else {
                    setEditingPlanId(null);
                    setPlanView('LIST');
                  }
                }}
                tabs={[
                  {
                    id: 'LIST',
                    label: 'Malla Curricular',
                    icon: TableProperties,
                    badgeCount: filteredPlans.length,
                  },
                  {
                    id: 'FORM',
                    label: editingPlanId ? `Editando: ${editingPlanLabel}` : 'Agregar a la Malla',
                    icon: editingPlanId ? Pencil : Plus,
                    hasError: Object.values(planErrors).some(Boolean),
                  },
                  {
                    id: 'CLONE',
                    label: 'Clonar entre Años',
                    icon: Copy,
                    hasError: Object.values(cloneErrors).some(Boolean),
                  },
                ]}
              />

              {planView === 'LIST' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-3">
                    <FormField label="Año Lectivo">
                      <SearchableSelect
                        value={planYearFilter}
                        onChange={(e) => setPlanYearFilter(e.target.value)}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos los años activos</option>
                        {years
                          .filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO')
                          .map((y) => (
                            <option key={y.id} value={y.id}>
                              {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                            </option>
                          ))}
                      </SearchableSelect>
                    </FormField>
                    <FormField label="Grado / CLEI">
                      <SearchableSelect
                        value={planGradeFilter}
                        onChange={(e) => setPlanGradeFilter(e.target.value)}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos los grados</option>
                        {grades.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({g.code})
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                  </div>

                  {planYearFilter && planGradeFilter && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                      <span>
                        Intensidad horaria total del grado seleccionado:{' '}
                        <strong className="text-slate-900">{totalHoursFilteredPlan} horas/semana</strong> (
                        {filteredPlans.length} asignaturas).
                      </span>
                      {areaWeightWarnings.length > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
                          <AlertTriangle className="h-4 w-4 text-amber-600" />
                          Revisa pesos ≠ 100%:{' '}
                          {areaWeightWarnings.map((w) => `${w.name} (${w.total}%)`).join(', ')}
                        </span>
                      ) : filteredPlans.length > 0 ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" />
                          Todas las áreas suman 100%
                        </span>
                      ) : null}
                    </div>
                  )}

                  <DataTable
                    title="Malla Curricular"
                    exportFilename="malla_curricular"
                    schoolName={schoolName}
                    data={filteredPlans}
                    getRowKey={(p) => p.id}
                    emptyMessage="No hay asignaturas en la malla para el filtro seleccionado."
                    columns={[
                      {
                        key: 'yearGrade',
                        header: 'Año / Grado',
                        render: (p) => (
                          <div>
                            <p className="font-semibold text-slate-900">{p.gradeLevel.name}</p>
                            <p className="font-mono text-[11px] text-slate-500">{p.academicYear.yearCode}</p>
                          </div>
                        ),
                        exportValue: (p) => `${p.academicYear.yearCode} - ${p.gradeLevel.name}`,
                      },
                      {
                        key: 'area',
                        header: 'Área',
                        render: (p) => <span className="text-slate-700">{p.subject.area.name}</span>,
                        exportValue: (p) => p.subject.area.name,
                      },
                      {
                        key: 'subject',
                        header: 'Asignatura',
                        render: (p) => (
                          <div>
                            <p className="font-semibold text-slate-900">{p.subject.name}</p>
                            <p className="font-mono text-[11px] text-slate-500">{p.subject.code}</p>
                          </div>
                        ),
                        exportValue: (p) => `${p.subject.name} (${p.subject.code})`,
                      },
                      {
                        key: 'hours',
                        header: 'I.H. Semanal',
                        render: (p) => <span className="font-mono font-bold">{p.weeklyHours} h</span>,
                        exportValue: (p) => p.weeklyHours,
                      },
                      {
                        key: 'weight',
                        header: 'Peso Área',
                        render: (p) => <span className="font-mono">{p.areaWeightPct}%</span>,
                        exportValue: (p) => `${p.areaWeightPct}%`,
                      },
                      {
                        key: 'actions',
                        header: 'Acciones',
                        excludeFromExport: true,
                        render: (p) => (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditPlan(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" />
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => deletePlan(p)}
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

              {planView === 'FORM' && (
                <form noValidate onSubmit={submitPlan} className="space-y-5">
                  {editingPlanId && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs text-blue-950">
                      <strong>Editando registro de malla:</strong> {editingPlanLabel}
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    {!editingPlanId && (
                      <>
                        <FormField label="Año Lectivo" required error={planErrors.academicYearId}>
                          <SearchableSelect
                            value={planForm.academicYearId}
                            onChange={(e) => {
                              setPlanForm({ ...planForm, academicYearId: e.target.value });
                              setPlanErrors((p) => ({ ...p, academicYearId: '' }));
                            }}
                            className={fieldInputClass(Boolean(planErrors.academicYearId))}
                          >
                            <option value="">Selecciona año activo...</option>
                            {years
                              .filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO')
                              .map((y) => (
                                <option key={y.id} value={y.id}>
                                  {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                                </option>
                              ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Grado / CLEI" required error={planErrors.gradeLevelId}>
                          <SearchableSelect
                            value={planForm.gradeLevelId}
                            onChange={(e) => {
                              setPlanForm({ ...planForm, gradeLevelId: e.target.value });
                              setPlanErrors((p) => ({ ...p, gradeLevelId: '' }));
                            }}
                            className={fieldInputClass(Boolean(planErrors.gradeLevelId))}
                          >
                            <option value="">Selecciona grado...</option>
                            {grades.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField
                          label="Asignatura"
                          required
                          error={planErrors.subjectId}
                          className="sm:col-span-2"
                        >
                          <SearchableSelect
                            value={planForm.subjectId}
                            onChange={(e) => {
                              setPlanForm({ ...planForm, subjectId: e.target.value });
                              setPlanErrors((p) => ({ ...p, subjectId: '' }));
                            }}
                            className={fieldInputClass(Boolean(planErrors.subjectId))}
                          >
                            <option value="">Selecciona asignatura...</option>
                            {subjects
                              .filter((s) => s.isActive)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.area.code})
                                </option>
                              ))}
                          </SearchableSelect>
                        </FormField>
                      </>
                    )}

                    <FormField label="Intensidad Horaria Semanal" required error={planErrors.weeklyHours}>
                      <input
                        type="number"
                        min={1}
                        max={40}
                        value={planForm.weeklyHours}
                        onChange={(e) => {
                          setPlanForm({ ...planForm, weeklyHours: Number(e.target.value) });
                          setPlanErrors((p) => ({ ...p, weeklyHours: '' }));
                        }}
                        className={fieldInputClass(Boolean(planErrors.weeklyHours))}
                      />
                    </FormField>

                    <FormField
                      label="Peso Porcentual dentro del Área (%)"
                      required
                      error={planErrors.areaWeightPct}
                      hint="Si el área tiene una sola asignatura, usa 100%."
                    >
                      <input
                        type="number"
                        step="0.01"
                        min={0.01}
                        max={100}
                        value={planForm.areaWeightPct}
                        onChange={(e) => {
                          setPlanForm({ ...planForm, areaWeightPct: Number(e.target.value) });
                          setPlanErrors((p) => ({ ...p, areaWeightPct: '' }));
                        }}
                        className={fieldInputClass(Boolean(planErrors.areaWeightPct))}
                      />
                    </FormField>

                    <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={planForm.isRequired}
                        onChange={(e) => setPlanForm({ ...planForm, isRequired: e.target.checked })}
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        <strong className="block text-slate-900">Asignatura Obligatoria para Promoción</strong>
                        <span className="mt-0.5 block text-slate-600">
                          Computa en la nota consolidada del área y criterios de promoción del año lectivo.
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPlanId(null);
                        setPlanView('LIST');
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
                      {saving ? 'Guardando...' : editingPlanId ? 'Actualizar Malla' : 'Guardar en Malla'}
                    </button>
                  </div>
                </form>
              )}

              {planView === 'CLONE' && (
                <form noValidate onSubmit={submitClonePlans} className="space-y-5">
                  <div className="rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs text-blue-950">
                    Copia automáticamente todas las asignaturas, intensidades horarias y pesos porcentuales desde un año lectivo base hacia un nuevo año sin duplicar registros existentes.
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <FormField label="Año Lectivo Origen" required error={cloneErrors.sourceAcademicYearId}>
                      <SearchableSelect
                        value={cloneForm.sourceAcademicYearId}
                        onChange={(e) => {
                          setCloneForm({ ...cloneForm, sourceAcademicYearId: e.target.value });
                          setCloneErrors((p) => ({ ...p, sourceAcademicYearId: '' }));
                        }}
                        className={fieldInputClass(Boolean(cloneErrors.sourceAcademicYearId))}
                      >
                        <option value="">Selecciona año origen...</option>
                        {years.map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.yearCode} — {y.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Año Lectivo Destino" required error={cloneErrors.targetAcademicYearId}>
                      <SearchableSelect
                        value={cloneForm.targetAcademicYearId}
                        onChange={(e) => {
                          setCloneForm({ ...cloneForm, targetAcademicYearId: e.target.value });
                          setCloneErrors((p) => ({ ...p, targetAcademicYearId: '' }));
                        }}
                        className={fieldInputClass(Boolean(cloneErrors.targetAcademicYearId))}
                      >
                        <option value="">Selecciona año destino activo...</option>
                        {years
                          .filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO')
                          .map((y) => (
                            <option key={y.id} value={y.id}>
                              {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                            </option>
                          ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Grado Específico (opcional)">
                      <SearchableSelect
                        value={cloneForm.gradeLevelId}
                        onChange={(e) => setCloneForm({ ...cloneForm, gradeLevelId: e.target.value })}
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

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => setPlanView('LIST')}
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
                      <Copy className="h-4 w-4" />
                      {saving ? 'Clonando...' : 'Ejecutar Clonación'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 4: PLANTA DOCENTE */}
          {activeTab === 'TEACHERS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={teacherView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingTeacherId) openNewTeacher();
                    else setTeacherView('FORM');
                  } else {
                    setEditingTeacherId(null);
                    setTeacherView('LIST');
                  }
                }}
                tabs={[
                  { id: 'LIST', label: 'Planta Docente', icon: UserCheck, badgeCount: teachers.length },
                  {
                    id: 'FORM',
                    label: editingTeacherId ? `Editando: ${editingTeacherName}` : 'Vincular Docente',
                    icon: editingTeacherId ? Pencil : Plus,
                    hasError: Object.values(teacherErrors).some(Boolean),
                  },
                ]}
              />

              {teacherView === 'LIST' && (
                <DataTable
                  title="Planta Docente"
                  exportFilename="planta_docente"
                  schoolName={schoolName}
                  data={teachers}
                  getRowKey={(t) => t.id}
                  emptyMessage="No hay perfiles docentes registrados aún. Vincula un usuario activo."
                  columns={[
                    {
                      key: 'teacher',
                      header: 'Docente',
                      render: (t) => (
                        <div>
                          <p className="font-semibold text-slate-900">
                            {t.user.firstName} {t.user.lastName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {t.user.email} {t.employeeCode ? `· ${t.employeeCode}` : ''}
                          </p>
                        </div>
                      ),
                      exportValue: (t) => `${t.user.firstName} ${t.user.lastName} (${t.user.email})`,
                    },
                    {
                      key: 'specialty',
                      header: 'Especialidad / Escalafón',
                      render: (t) => (
                        <div>
                          <p className="text-slate-800">{t.specialty || '—'}</p>
                          {t.scalingGrade && (
                            <p className="text-[11px] text-slate-500">Escalafón: {t.scalingGrade}</p>
                          )}
                        </div>
                      ),
                      exportValue: (t) => [t.specialty, t.scalingGrade].filter(Boolean).join(' - '),
                    },
                    {
                      key: 'load',
                      header: 'Carga Total',
                      render: (t) => (
                        <span className="font-semibold text-slate-900">
                          {t.totalWeeklyHours ?? 0} h/sem ({t.activeAssignmentsCount ?? 0} asig.)
                        </span>
                      ),
                      exportValue: (t) => `${t.totalWeeklyHours ?? 0} h/sem`,
                    },
                    {
                      key: 'homeroom',
                      header: 'Dirección de Grupo',
                      render: (t) =>
                        t.homeroomGroups && t.homeroomGroups.length > 0 ? (
                          <span className="text-slate-700">
                            {t.homeroomGroups.map((g) => formatAcademicGroupLabel(g)).join(', ')}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        ),
                      exportValue: (t) =>
                        (t.homeroomGroups ?? []).map((g) => formatAcademicGroupLabel(g)).join(', '),
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (t) => (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditTeacher(t)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteTeacher(t)}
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

              {teacherView === 'FORM' && (
                <form noValidate onSubmit={submitTeacher} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    {!editingTeacherId && (
                      <FormField
                        label="Usuario Registrado del Colegio"
                        required
                        icon={UserCheck}
                        error={teacherErrors.userId}
                        hint="Si aún no tiene el rol TEACHER, se asignará automáticamente."
                        className="sm:col-span-2"
                      >
                        <SearchableSelect
                          value={teacherForm.userId}
                          onChange={(e) => {
                            setTeacherForm({ ...teacherForm, userId: e.target.value });
                            setTeacherErrors((p) => ({ ...p, userId: '' }));
                          }}
                          className={fieldInputClass(Boolean(teacherErrors.userId))}
                        >
                          <option value="">Selecciona usuario activo...</option>
                          {candidates.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.firstName} {u.lastName} ({u.email}) —{' '}
                              {u.roles.map((r) => r.name).join(', ')}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                    )}

                    <FormField label="Código de Empleado (opcional)" icon={Hash} error={teacherErrors.employeeCode}>
                      <input
                        value={teacherForm.employeeCode}
                        onChange={(e) => {
                          setTeacherForm({ ...teacherForm, employeeCode: e.target.value });
                          setTeacherErrors((p) => ({ ...p, employeeCode: '' }));
                        }}
                        placeholder="DOC-001"
                        className={fieldInputClass(Boolean(teacherErrors.employeeCode))}
                      />
                    </FormField>

                    <FormField label="Escalafón Docente (opcional)">
                      <input
                        value={teacherForm.scalingGrade}
                        onChange={(e) => setTeacherForm({ ...teacherForm, scalingGrade: e.target.value })}
                        placeholder="2A / Decreto 1278"
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField label="Especialidad / Título Académico" className="sm:col-span-2">
                      <input
                        value={teacherForm.specialty}
                        onChange={(e) => setTeacherForm({ ...teacherForm, specialty: e.target.value })}
                        placeholder="Licenciado en Matemáticas y Física"
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={teacherForm.isActive}
                        onChange={(e) => setTeacherForm({ ...teacherForm, isActive: e.target.checked })}
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        <strong className="block text-slate-900">Docente Activo en Planta</strong>
                        <span className="mt-0.5 block text-slate-600">
                          Disponible para dirección de grupo y asignación de carga académica.
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTeacherId(null);
                        setTeacherView('LIST');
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
                      {saving ? 'Guardando...' : editingTeacherId ? 'Actualizar Docente' : 'Guardar Docente'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 5: CARGA ACADÉMICA DOCENTE */}
          {activeTab === 'ASSIGNMENTS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={loadView}
                onChange={(id) => {
                  const next = id as 'BOARD' | 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingLoadId) openNewLoad();
                    else setLoadView('FORM');
                  } else {
                    setEditingLoadId(null);
                    setLoadView(next);
                  }
                }}
                tabs={[
                  {
                    id: 'BOARD',
                    label: 'Asignación',
                    icon: LayoutGrid,
                  },
                  {
                    id: 'LIST',
                    label: 'Gestionar Asignación',
                    icon: ClipboardList,
                    badgeCount: filteredAssignments.length,
                  },
                  {
                    id: 'FORM',
                    label: editingLoadId ? `Editando: ${editingLoadLabel}` : 'Asignación Individual',
                    icon: editingLoadId ? Pencil : Plus,
                    hasError: Object.values(loadErrors).some(Boolean),
                  },
                ]}
              />

              {loadView === 'BOARD' && (
                <TeacherLoadBoard
                  token={token}
                  years={years}
                  groups={groups}
                  plans={plans}
                  teachers={teachers}
                  assignments={assignments}
                  onSaved={applyTeacherLoadBatchPatch}
                />
              )}

              {loadView === 'LIST' && (
                <div className="space-y-4">
                  {/* Filtros dependientes en cascada: Año → Sede → Jornada → Grado → Grupo + Docente */}
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <FormField label="Año Lectivo">
                        <SearchableSelect
                          value={loadYearFilter}
                          onChange={(e) => {
                            setLoadYearFilter(e.target.value);
                            setLoadCampusFilter('');
                            setLoadShiftFilter('');
                            setLoadGradeFilter('');
                            setLoadGroupFilter('');
                          }}
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todos los años activos</option>
                          {years
                            .filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO')
                            .map((y) => (
                              <option key={y.id} value={y.id}>
                                {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                              </option>
                            ))}
                        </SearchableSelect>
                      </FormField>
                      <FormField label="Sede Educativa">
                        <SearchableSelect
                          value={loadCampusFilter}
                          onChange={(e) => {
                            setLoadCampusFilter(e.target.value);
                            setLoadShiftFilter('');
                            setLoadGradeFilter('');
                            setLoadGroupFilter('');
                          }}
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todas las sedes ({loadListCascade.campuses.length})</option>
                          {loadListCascade.campuses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.code})
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                      <FormField label="Jornada">
                        <SearchableSelect
                          value={loadShiftFilter}
                          onChange={(e) => {
                            setLoadShiftFilter(e.target.value);
                            setLoadGradeFilter('');
                            setLoadGroupFilter('');
                          }}
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todas las jornadas ({loadListCascade.shifts.length})</option>
                          {loadListCascade.shifts.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                      <FormField label="Grado / CLEI">
                        <SearchableSelect
                          value={loadGradeFilter}
                          onChange={(e) => {
                            setLoadGradeFilter(e.target.value);
                            setLoadGroupFilter('');
                          }}
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todos los grados ({loadListCascade.grades.length})</option>
                          {loadListCascade.grades.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                    </div>
                    <div className="grid gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2">
                      <FormField label="Grupo Académico">
                        <SearchableSelect
                          value={loadGroupFilter}
                          onChange={(e) => setLoadGroupFilter(e.target.value)}
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todos los grupos ({loadListCascade.groups.length})</option>
                          {loadListCascade.groups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {formatAcademicGroupLabel(g)} · {g.campus.code}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                      <FormField label="Docente">
                        <SearchableSelect
                          value={loadTeacherFilter}
                          onChange={(e) => setLoadTeacherFilter(e.target.value)}
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todos los docentes</option>
                          {teachers
                            .filter((t) => t.isActive)
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.user.firstName} {t.user.lastName}
                              </option>
                            ))}
                        </SearchableSelect>
                      </FormField>
                    </div>
                  </div>

                  <DataTable
                    title="Carga Académica Docente"
                    exportFilename="carga_academica_docente"
                    schoolName={schoolName}
                    data={filteredAssignments}
                    getRowKey={(a) => a.id}
                    emptyMessage="No hay asignaciones de carga docente registradas para el filtro."
                    columns={[
                      {
                        key: 'teacher',
                        header: 'Docente',
                        render: (a) => (
                          <div>
                            <p className="font-semibold text-slate-900">
                              {a.teacher.user.firstName} {a.teacher.user.lastName}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">{a.teacher.user.email}</p>
                          </div>
                        ),
                        exportValue: (a) => `${a.teacher.user.firstName} ${a.teacher.user.lastName}`,
                      },
                      {
                        key: 'group',
                        header: 'Grupo / Sede / Jornada',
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
                            <p className="font-medium text-slate-900">{a.subject.name}</p>
                            <p className="text-[11px] text-slate-500">{a.subject.area.name}</p>
                          </div>
                        ),
                        exportValue: (a) => `${a.subject.name} (${a.subject.area.name})`,
                      },
                      {
                        key: 'hours',
                        header: 'Horas',
                        render: (a) => (
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold">{a.weeklyHours} h</span>
                            {!a.isActive && (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                Inactiva
                              </span>
                            )}
                          </div>
                        ),
                        exportValue: (a) => a.weeklyHours,
                      },
                      {
                        key: 'actions',
                        header: 'Acciones',
                        excludeFromExport: true,
                        render: (a) => (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditLoad(a)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" />
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteLoad(a)}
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

              {loadView === 'FORM' && (
                <form noValidate onSubmit={submitLoad} className="space-y-5">
                  {editingLoadId && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs text-blue-950">
                      <strong>Editando carga académica:</strong> {editingLoadLabel}
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Docente" required icon={UserCheck} error={loadErrors.teacherId}>
                      <SearchableSelect
                        value={loadForm.teacherId}
                        onChange={(e) => {
                          setLoadForm({ ...loadForm, teacherId: e.target.value });
                          setLoadErrors((p) => ({ ...p, teacherId: '' }));
                        }}
                        className={fieldInputClass(Boolean(loadErrors.teacherId))}
                      >
                        <option value="">Selecciona docente...</option>
                        {teachers
                          .filter((t) => t.isActive)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.user.firstName} {t.user.lastName} ({t.user.email})
                            </option>
                          ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField
                      label="Horas Semanales"
                      required
                      error={loadErrors.weeklyHours}
                      hint="Se sugiere automáticamente desde la malla curricular."
                    >
                      <input
                        type="number"
                        min={1}
                        max={40}
                        value={loadForm.weeklyHours}
                        onChange={(e) => {
                          setLoadForm({ ...loadForm, weeklyHours: Number(e.target.value) });
                          setLoadErrors((p) => ({ ...p, weeklyHours: '' }));
                        }}
                        className={fieldInputClass(Boolean(loadErrors.weeklyHours))}
                      />
                    </FormField>

                    {!editingLoadId && (
                      <>
                        <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:col-span-2 sm:grid-cols-2 lg:grid-cols-4">
                          <FormField label="Año Lectivo">
                            <SearchableSelect
                              value={loadFormYearId}
                              onChange={(e) => {
                                setLoadFormYearId(e.target.value);
                                setLoadFormCampusId('');
                                setLoadFormShiftId('');
                                setLoadFormGradeId('');
                                handleLoadGroupOrSubjectChange('', loadForm.subjectId);
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Todos los años activos</option>
                              {years
                                .filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO')
                                .map((y) => (
                                  <option key={y.id} value={y.id}>
                                    {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                                  </option>
                                ))}
                            </SearchableSelect>
                          </FormField>

                          <FormField label="Sede Educativa">
                            <SearchableSelect
                              value={loadFormCampusId}
                              onChange={(e) => {
                                setLoadFormCampusId(e.target.value);
                                setLoadFormShiftId('');
                                setLoadFormGradeId('');
                                handleLoadGroupOrSubjectChange('', loadForm.subjectId);
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Todas las sedes ({loadFormCascade.campuses.length})</option>
                              {loadFormCascade.campuses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name} ({c.code})
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>

                          <FormField label="Jornada">
                            <SearchableSelect
                              value={loadFormShiftId}
                              onChange={(e) => {
                                setLoadFormShiftId(e.target.value);
                                setLoadFormGradeId('');
                                handleLoadGroupOrSubjectChange('', loadForm.subjectId);
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Todas las jornadas ({loadFormCascade.shifts.length})</option>
                              {loadFormCascade.shifts.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>

                          <FormField label="Grado / CLEI">
                            <SearchableSelect
                              value={loadFormGradeId}
                              onChange={(e) => {
                                setLoadFormGradeId(e.target.value);
                                handleLoadGroupOrSubjectChange('', loadForm.subjectId);
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Todos los grados ({loadFormCascade.grades.length})</option>
                              {loadFormCascade.grades.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>
                        </div>

                        <FormField label="Grupo Académico" required error={loadErrors.academicGroupId}>
                          <SearchableSelect
                            value={loadForm.academicGroupId}
                            onChange={(e) => {
                              const gid = e.target.value;
                              const grp = groups.find((g) => g.id === gid);
                              if (grp) {
                                setLoadFormYearId(grp.academicYearId);
                                setLoadFormCampusId(grp.campusId);
                                setLoadFormShiftId(grp.shiftId);
                                setLoadFormGradeId(grp.gradeLevelId);
                              }
                              handleLoadGroupOrSubjectChange(gid, loadForm.subjectId);
                              setLoadErrors((p) => ({ ...p, academicGroupId: '' }));
                            }}
                            className={fieldInputClass(Boolean(loadErrors.academicGroupId))}
                          >
                            <option value="">Selecciona grupo...</option>
                            {loadFormCascade.groups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {formatAcademicGroupLabel(g)} ({g.campus.code} · {g.shift.name} ·{' '}
                                {g.academicYear.yearCode})
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Asignatura" required error={loadErrors.subjectId}>
                          <SearchableSelect
                            value={loadForm.subjectId}
                            onChange={(e) => {
                              handleLoadGroupOrSubjectChange(loadForm.academicGroupId, e.target.value);
                              setLoadErrors((p) => ({ ...p, subjectId: '' }));
                            }}
                            className={fieldInputClass(Boolean(loadErrors.subjectId))}
                          >
                            <option value="">Selecciona asignatura...</option>
                            {subjects
                              .filter((s) => s.isActive)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.area.code})
                                </option>
                              ))}
                          </SearchableSelect>
                        </FormField>
                      </>
                    )}

                    <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={loadForm.isActive}
                        onChange={(e) => setLoadForm({ ...loadForm, isActive: e.target.checked })}
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        <strong className="block text-slate-900">Asignación Activa (ABAC-01)</strong>
                        <span className="mt-0.5 block text-slate-600">
                          Autoriza al docente a consultar este grupo, registrar notas 5D y tomar asistencia.
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLoadId(null);
                        setLoadView('LIST');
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
                      {saving ? 'Guardando...' : editingLoadId ? 'Actualizar Carga' : 'Asignar Carga'}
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
