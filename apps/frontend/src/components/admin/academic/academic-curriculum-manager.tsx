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
  Pencil,
  Plus,
  Save,
  TableProperties,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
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
  AreaItem,
  CurriculumPlanItem,
  GradeLevelItem,
  SubjectItem,
  TeacherAssignmentItem,
  TeacherCandidateItem,
  TeacherProfileItem,
} from './types';

export type CurriculumTabKey = 'AREAS' | 'SUBJECTS' | 'CURRICULUM' | 'TEACHERS' | 'ASSIGNMENTS';

interface AcademicCurriculumManagerProps {
  token: string;
  schoolName?: string;
  initialTab?: CurriculumTabKey;
}

export function AcademicCurriculumManager({
  token,
  schoolName,
  initialTab = 'AREAS',
}: AcademicCurriculumManagerProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<CurriculumTabKey>(initialTab);
  const [loading, setLoading] = useState(true);

  const [years, setYears] = useState<AcademicYearItem[]>([]);
  const [grades, setGrades] = useState<GradeLevelItem[]>([]);
  const [groups, setGroups] = useState<AcademicGroupItem[]>([]);
  const [areas, setAreas] = useState<AreaItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [plans, setPlans] = useState<CurriculumPlanItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherProfileItem[]>([]);
  const [candidates, setCandidates] = useState<TeacherCandidateItem[]>([]);
  const [assignments, setAssignments] = useState<TeacherAssignmentItem[]>([]);

  // Filtros
  const [subjectAreaFilter, setSubjectAreaFilter] = useState('');
  const [planYearFilter, setPlanYearFilter] = useState('');
  const [planGradeFilter, setPlanGradeFilter] = useState('');
  const [loadYearFilter, setLoadYearFilter] = useState('');
  const [loadTeacherFilter, setLoadTeacherFilter] = useState('');

  // Form Área
  const [showAreaForm, setShowAreaForm] = useState(false);
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [areaForm, setAreaForm] = useState({ code: '', name: '', isMandatory: true, sortOrder: 0 });
  const [areaErrors, setAreaErrors] = useState<FieldErrors>({});

  // Form Asignatura
  const [showSubjectForm, setShowSubjectForm] = useState(false);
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
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planForm, setPlanForm] = useState({
    academicYearId: '',
    gradeLevelId: '',
    subjectId: '',
    weeklyHours: 4,
    areaWeightPct: 100,
    isRequired: true,
  });
  const [planErrors, setPlanErrors] = useState<FieldErrors>({});
  const [showCloneForm, setShowCloneForm] = useState(false);
  const [cloneForm, setCloneForm] = useState({
    sourceAcademicYearId: '',
    targetAcademicYearId: '',
    gradeLevelId: '',
  });

  // Form Docente (aca_docentes)
  const [showTeacherForm, setShowTeacherForm] = useState(false);
  const [editingTeacherId, setEditingTeacherId] = useState<string | null>(null);
  const [teacherForm, setTeacherForm] = useState({
    userId: '',
    employeeCode: '',
    specialty: '',
    scalingGrade: '',
    isActive: true,
  });
  const [teacherErrors, setTeacherErrors] = useState<FieldErrors>({});

  // Form Carga Docente (aca_carga_docente)
  const [showLoadForm, setShowLoadForm] = useState(false);
  const [editingLoadId, setEditingLoadId] = useState<string | null>(null);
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
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [yList, gList, grpList, aList, subList, pList, tList, candList, asgList] =
        await Promise.all([
          apiFetch<AcademicYearItem[]>('/api/academic/years', { token }),
          apiFetch<GradeLevelItem[]>('/api/academic/grades', { token }),
          apiFetch<AcademicGroupItem[]>('/api/academic/groups', { token }),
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
      setGrades(gList);
      setGroups(grpList);
      setAreas(aList);
      setSubjects(subList);
      setPlans(pList);
      setTeachers(tList);
      setCandidates(candList);
      setAssignments(asgList);

      const curYear = yList.find((y) => y.isCurrent) ?? yList[0];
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
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Auto-sugerir horas semanales desde la malla al seleccionar grupo y asignatura en carga docente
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

  async function submitArea(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const code = areaForm.code.trim().toUpperCase();
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) errs.code = 'Usa letras mayúsculas, números o guiones.';
    if (areaForm.name.trim().length < 2) errs.name = 'Mínimo 2 caracteres.';
    if (Object.keys(errs).length > 0) {
      setAreaErrors(errs);
      return;
    }

    const payload = {
      code,
      name: areaForm.name.trim(),
      isMandatory: areaForm.isMandatory,
      sortOrder: Number(areaForm.sortOrder),
    };

    try {
      if (editingAreaId) {
        await apiFetch(`/api/academic/areas/${editingAreaId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Área actualizada', payload.name);
      } else {
        await apiFetch('/api/academic/areas', { method: 'POST', token, body: payload });
        toast.success('Área creada', payload.name);
      }
      setShowAreaForm(false);
      await loadAll();
    } catch (err) {
      setAreaErrors(extractFieldErrors(err));
      toast.error('Error guardando área', err instanceof Error ? err.message : '');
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

  async function submitSubject(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    const code = subjectForm.code.trim().toUpperCase();
    if (!subjectForm.areaId) errs.areaId = 'Selecciona un área.';
    if (!code || !/^[A-Z0-9_-]+$/.test(code)) errs.code = 'Usa letras mayúsculas, números o guiones.';
    if (subjectForm.name.trim().length < 2) errs.name = 'Mínimo 2 caracteres.';
    if (Object.keys(errs).length > 0) {
      setSubjectErrors(errs);
      return;
    }

    const payload = {
      areaId: subjectForm.areaId,
      code,
      name: subjectForm.name.trim(),
      description: subjectForm.description.trim() || null,
      isActive: subjectForm.isActive,
    };

    try {
      if (editingSubjectId) {
        await apiFetch(`/api/academic/subjects/${editingSubjectId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Asignatura actualizada', payload.name);
      } else {
        await apiFetch('/api/academic/subjects', { method: 'POST', token, body: payload });
        toast.success('Asignatura creada', payload.name);
      }
      setShowSubjectForm(false);
      await loadAll();
    } catch (err) {
      setSubjectErrors(extractFieldErrors(err));
      toast.error('Error guardando asignatura', err instanceof Error ? err.message : '');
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
      return;
    }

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
      setShowPlanForm(false);
      await loadAll();
    } catch (err) {
      setPlanErrors(extractFieldErrors(err));
      toast.error('Error guardando malla curricular', err instanceof Error ? err.message : '');
    }
  }

  async function submitClonePlans(e: FormEvent) {
    e.preventDefault();
    if (!cloneForm.sourceAcademicYearId || !cloneForm.targetAcademicYearId) {
      toast.warning('Selecciona ambos años', 'Debes indicar año origen y año destino.');
      return;
    }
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
      setShowCloneForm(false);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo clonar la malla', err instanceof Error ? err.message : '');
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
        toast.success('Docente actualizado');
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
      setShowTeacherForm(false);
      await loadAll();
    } catch (err) {
      setTeacherErrors(extractFieldErrors(err));
      toast.error('Error guardando docente', err instanceof Error ? err.message : '');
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
      setShowLoadForm(false);
      await loadAll();
    } catch (err) {
      setLoadErrors(extractFieldErrors(err));
      toast.error('Error guardando carga docente', err instanceof Error ? err.message : '');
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

  // Verificación de sumatoria de porcentajes por área cuando hay año y grado filtrados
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

  const filteredAssignments = assignments.filter((a) => {
    if (loadYearFilter && a.academicGroup.academicYear.id !== loadYearFilter) return false;
    if (loadTeacherFilter && a.teacherId !== loadTeacherFilter) return false;
    return true;
  });

  const totalHoursFilteredPlan = filteredPlans.reduce((acc, p) => acc + p.weeklyHours, 0);

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Áreas, Malla Curricular y Carga Docente</h1>
        <p className="text-xs text-slate-500">
          Configura las áreas fundamentales (Ley 115), asignaturas, intensidad horaria por grado y la carga académica docente que regirá la política ABAC-01 en planillas 5D.
        </p>
      </div>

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

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : (
        <>
          {/* TAB 1: ÁREAS */}
          {activeTab === 'AREAS' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setEditingAreaId(null);
                    setAreaForm({ code: '', name: '', isMandatory: true, sortOrder: areas.length + 1 });
                    setAreaErrors({});
                    setShowAreaForm(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Nueva Área
                </button>
              </div>

              {showAreaForm && (
                <form
                  noValidate
                  onSubmit={submitArea}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <FormField label="Código" required icon={Hash} error={areaErrors.code}>
                      <input
                        value={areaForm.code}
                        onChange={(e) => setAreaForm({ ...areaForm, code: e.target.value.toUpperCase() })}
                        placeholder="MAT"
                        className={fieldInputClass(Boolean(areaErrors.code))}
                      />
                    </FormField>
                    <FormField label="Nombre del Área" required icon={Layers} error={areaErrors.name} className="lg:col-span-2">
                      <input
                        value={areaForm.name}
                        onChange={(e) => setAreaForm({ ...areaForm, name: e.target.value })}
                        placeholder="Matemáticas"
                        className={fieldInputClass(Boolean(areaErrors.name))}
                      />
                    </FormField>
                    <FormField label="Orden">
                      <input
                        type="number"
                        value={areaForm.sortOrder}
                        onChange={(e) => setAreaForm({ ...areaForm, sortOrder: Number(e.target.value) })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={areaForm.isMandatory}
                        onChange={(e) => setAreaForm({ ...areaForm, isMandatory: e.target.checked })}
                      />
                      Área fundamental y obligatoria
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAreaForm(false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        Guardar Área
                      </button>
                    </div>
                  </div>
                </form>
              )}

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
                          onClick={() => {
                            setEditingAreaId(a.id);
                            setAreaForm({
                              code: a.code,
                              name: a.name,
                              isMandatory: a.isMandatory,
                              sortOrder: a.sortOrder,
                            });
                            setAreaErrors({});
                            setShowAreaForm(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteArea(a)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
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

          {/* TAB 2: ASIGNATURAS */}
          {activeTab === 'SUBJECTS' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <FormField label="Filtrar por Área">
                  <select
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
                  </select>
                </FormField>

                <button
                  type="button"
                  onClick={() => {
                    setEditingSubjectId(null);
                    setSubjectForm({
                      areaId: subjectAreaFilter || areas[0]?.id || '',
                      code: '',
                      name: '',
                      description: '',
                      isActive: true,
                    });
                    setSubjectErrors({});
                    setShowSubjectForm(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Nueva Asignatura
                </button>
              </div>

              {showSubjectForm && (
                <form
                  noValidate
                  onSubmit={submitSubject}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Área Académica" required error={subjectErrors.areaId}>
                      <select
                        value={subjectForm.areaId}
                        onChange={(e) => setSubjectForm({ ...subjectForm, areaId: e.target.value })}
                        className={fieldInputClass(Boolean(subjectErrors.areaId))}
                      >
                        <option value="">Selecciona área...</option>
                        {areas.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.code})
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Código" required icon={Hash} error={subjectErrors.code}>
                      <input
                        value={subjectForm.code}
                        onChange={(e) =>
                          setSubjectForm({ ...subjectForm, code: e.target.value.toUpperCase() })
                        }
                        placeholder="MAT_ALG"
                        className={fieldInputClass(Boolean(subjectErrors.code))}
                      />
                    </FormField>
                    <FormField label="Nombre de la Asignatura" required icon={BookMarked} error={subjectErrors.name}>
                      <input
                        value={subjectForm.name}
                        onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                        placeholder="Álgebra y Geometría"
                        className={fieldInputClass(Boolean(subjectErrors.name))}
                      />
                    </FormField>
                    <FormField label="Descripción (opcional)" className="sm:col-span-2 lg:col-span-3">
                      <input
                        value={subjectForm.description}
                        onChange={(e) => setSubjectForm({ ...subjectForm, description: e.target.value })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={subjectForm.isActive}
                        onChange={(e) => setSubjectForm({ ...subjectForm, isActive: e.target.checked })}
                      />
                      Asignatura activa
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSubjectForm(false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        Guardar Asignatura
                      </button>
                    </div>
                  </div>
                </form>
              )}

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
                        {s.area.name} <span className="font-mono text-[11px] text-slate-400">({s.area.code})</span>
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
                          onClick={() => {
                            setEditingSubjectId(s.id);
                            setSubjectForm({
                              areaId: s.areaId,
                              code: s.code,
                              name: s.name,
                              description: s.description ?? '',
                              isActive: s.isActive,
                            });
                            setSubjectErrors({});
                            setShowSubjectForm(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteSubject(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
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

          {/* TAB 3: MALLA CURRICULAR */}
          {activeTab === 'CURRICULUM' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap gap-3">
                  <FormField label="Año Lectivo">
                    <select
                      value={planYearFilter}
                      onChange={(e) => setPlanYearFilter(e.target.value)}
                      className={fieldInputClass(false)}
                    >
                      <option value="">Todos los años</option>
                      {years.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.yearCode} — {y.name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Grado / CLEI">
                    <select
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
                    </select>
                  </FormField>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCloneForm({
                        sourceAcademicYearId: planYearFilter || years[0]?.id || '',
                        targetAcademicYearId: years[1]?.id || '',
                        gradeLevelId: planGradeFilter,
                      });
                      setShowCloneForm((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-4 w-4" />
                    Clonar Malla
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlanId(null);
                      setPlanForm({
                        academicYearId: planYearFilter || years.find((y) => y.isCurrent)?.id || years[0]?.id || '',
                        gradeLevelId: planGradeFilter || grades[0]?.id || '',
                        subjectId: subjects[0]?.id || '',
                        weeklyHours: 4,
                        areaWeightPct: 100,
                        isRequired: true,
                      });
                      setPlanErrors({});
                      setShowPlanForm(true);
                    }}
                    className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Plus className="h-4 w-4" />
                    Agregar a la Malla
                  </button>
                </div>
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

              {showCloneForm && (
                <form
                  onSubmit={submitClonePlans}
                  className="grid gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4 sm:grid-cols-4"
                >
                  <FormField label="Año Origen" required>
                    <select
                      value={cloneForm.sourceAcademicYearId}
                      onChange={(e) =>
                        setCloneForm({ ...cloneForm, sourceAcademicYearId: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="">Selecciona...</option>
                      {years.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.yearCode} — {y.name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Año Destino" required>
                    <select
                      value={cloneForm.targetAcademicYearId}
                      onChange={(e) =>
                        setCloneForm({ ...cloneForm, targetAcademicYearId: e.target.value })
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="">Selecciona...</option>
                      {years.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.yearCode} — {y.name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Grado (opcional: todos)">
                    <select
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
                    </select>
                  </FormField>
                  <div className="flex items-end gap-2">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Ejecutar Clonación
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCloneForm(false)}
                      className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </form>
              )}

              {showPlanForm && (
                <form
                  noValidate
                  onSubmit={submitPlan}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    {!editingPlanId && (
                      <>
                        <FormField label="Año Lectivo" required error={planErrors.academicYearId}>
                          <select
                            value={planForm.academicYearId}
                            onChange={(e) =>
                              setPlanForm({ ...planForm, academicYearId: e.target.value })
                            }
                            className={fieldInputClass(Boolean(planErrors.academicYearId))}
                          >
                            <option value="">Selecciona...</option>
                            {years.map((y) => (
                              <option key={y.id} value={y.id}>
                                {y.yearCode} — {y.name}
                              </option>
                            ))}
                          </select>
                        </FormField>
                        <FormField label="Grado / CLEI" required error={planErrors.gradeLevelId}>
                          <select
                            value={planForm.gradeLevelId}
                            onChange={(e) =>
                              setPlanForm({ ...planForm, gradeLevelId: e.target.value })
                            }
                            className={fieldInputClass(Boolean(planErrors.gradeLevelId))}
                          >
                            <option value="">Selecciona...</option>
                            {grades.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </select>
                        </FormField>
                        <FormField label="Asignatura" required error={planErrors.subjectId}>
                          <select
                            value={planForm.subjectId}
                            onChange={(e) => setPlanForm({ ...planForm, subjectId: e.target.value })}
                            className={fieldInputClass(Boolean(planErrors.subjectId))}
                          >
                            <option value="">Selecciona...</option>
                            {subjects.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.area.code})
                              </option>
                            ))}
                          </select>
                        </FormField>
                      </>
                    )}
                    <FormField label="Horas / Semana" required error={planErrors.weeklyHours}>
                      <input
                        type="number"
                        min={1}
                        max={40}
                        value={planForm.weeklyHours}
                        onChange={(e) =>
                          setPlanForm({ ...planForm, weeklyHours: Number(e.target.value) })
                        }
                        className={fieldInputClass(Boolean(planErrors.weeklyHours))}
                      />
                    </FormField>
                    <FormField label="Peso en el Área (%)" required error={planErrors.areaWeightPct}>
                      <input
                        type="number"
                        step="0.01"
                        min={0.01}
                        max={100}
                        value={planForm.areaWeightPct}
                        onChange={(e) =>
                          setPlanForm({ ...planForm, areaWeightPct: Number(e.target.value) })
                        }
                        className={fieldInputClass(Boolean(planErrors.areaWeightPct))}
                      />
                    </FormField>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={planForm.isRequired}
                        onChange={(e) => setPlanForm({ ...planForm, isRequired: e.target.checked })}
                      />
                      Asignatura obligatoria para promoción
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowPlanForm(false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        Guardar en Malla
                      </button>
                    </div>
                  </div>
                </form>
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
                          onClick={() => {
                            setEditingPlanId(p.id);
                            setPlanForm({
                              academicYearId: p.academicYearId,
                              gradeLevelId: p.gradeLevelId,
                              subjectId: p.subjectId,
                              weeklyHours: p.weeklyHours,
                              areaWeightPct: p.areaWeightPct,
                              isRequired: p.isRequired,
                            });
                            setPlanErrors({});
                            setShowPlanForm(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => deletePlan(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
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

          {/* TAB 4: PLANTA DOCENTE */}
          {activeTab === 'TEACHERS' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setEditingTeacherId(null);
                    setTeacherForm({
                      userId: candidates[0]?.id || '',
                      employeeCode: '',
                      specialty: '',
                      scalingGrade: '',
                      isActive: true,
                    });
                    setTeacherErrors({});
                    setShowTeacherForm(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Vincular Docente
                </button>
              </div>

              {showTeacherForm && (
                <form
                  noValidate
                  onSubmit={submitTeacher}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {!editingTeacherId && (
                      <FormField
                        label="Usuario del Colegio"
                        required
                        icon={UserCheck}
                        error={teacherErrors.userId}
                        className="sm:col-span-2"
                      >
                        <select
                          value={teacherForm.userId}
                          onChange={(e) => setTeacherForm({ ...teacherForm, userId: e.target.value })}
                          className={fieldInputClass(Boolean(teacherErrors.userId))}
                        >
                          <option value="">Selecciona usuario activo...</option>
                          {candidates.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.firstName} {u.lastName} ({u.email}) —{' '}
                              {u.roles.map((r) => r.name).join(', ')}
                            </option>
                          ))}
                        </select>
                      </FormField>
                    )}
                    <FormField label="Código Empleado" error={teacherErrors.employeeCode}>
                      <input
                        value={teacherForm.employeeCode}
                        onChange={(e) =>
                          setTeacherForm({ ...teacherForm, employeeCode: e.target.value })
                        }
                        placeholder="DOC-001"
                        className={fieldInputClass(Boolean(teacherErrors.employeeCode))}
                      />
                    </FormField>
                    <FormField label="Especialidad / Título">
                      <input
                        value={teacherForm.specialty}
                        onChange={(e) => setTeacherForm({ ...teacherForm, specialty: e.target.value })}
                        placeholder="Lic. en Matemáticas"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <FormField label="Escalafón Docente (opcional)">
                      <input
                        value={teacherForm.scalingGrade}
                        onChange={(e) =>
                          setTeacherForm({ ...teacherForm, scalingGrade: e.target.value })
                        }
                        placeholder="2A / 1278"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={teacherForm.isActive}
                        onChange={(e) => setTeacherForm({ ...teacherForm, isActive: e.target.checked })}
                      />
                      Docente activo en planta
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowTeacherForm(false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        Guardar Docente
                      </button>
                    </div>
                  </div>
                </form>
              )}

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
                          {t.homeroomGroups.map((g) => g.name).join(', ')}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      ),
                    exportValue: (t) => (t.homeroomGroups ?? []).map((g) => g.name).join(', '),
                  },
                  {
                    key: 'actions',
                    header: 'Acciones',
                    excludeFromExport: true,
                    render: (t) => (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTeacherId(t.id);
                            setTeacherForm({
                              userId: t.userId,
                              employeeCode: t.employeeCode ?? '',
                              specialty: t.specialty ?? '',
                              scalingGrade: t.scalingGrade ?? '',
                              isActive: t.isActive,
                            });
                            setTeacherErrors({});
                            setShowTeacherForm(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTeacher(t)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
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

          {/* TAB 5: CARGA ACADÉMICA DOCENTE */}
          {activeTab === 'ASSIGNMENTS' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap gap-3">
                  <FormField label="Año Lectivo">
                    <select
                      value={loadYearFilter}
                      onChange={(e) => setLoadYearFilter(e.target.value)}
                      className={fieldInputClass(false)}
                    >
                      <option value="">Todos los años</option>
                      {years.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.yearCode} — {y.name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Docente">
                    <select
                      value={loadTeacherFilter}
                      onChange={(e) => setLoadTeacherFilter(e.target.value)}
                      className={fieldInputClass(false)}
                    >
                      <option value="">Todos los docentes</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.user.firstName} {t.user.lastName}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const defaultGrp = groups.find((g) => !loadYearFilter || g.academicYearId === loadYearFilter);
                    setEditingLoadId(null);
                    setLoadForm({
                      teacherId: loadTeacherFilter || teachers[0]?.id || '',
                      academicGroupId: defaultGrp?.id || '',
                      subjectId: subjects[0]?.id || '',
                      weeklyHours: 4,
                      isActive: true,
                    });
                    setLoadErrors({});
                    setShowLoadForm(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Asignar Carga Docente
                </button>
              </div>

              {showLoadForm && (
                <form
                  noValidate
                  onSubmit={submitLoad}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <FormField label="Docente" required error={loadErrors.teacherId}>
                      <select
                        value={loadForm.teacherId}
                        onChange={(e) => setLoadForm({ ...loadForm, teacherId: e.target.value })}
                        className={fieldInputClass(Boolean(loadErrors.teacherId))}
                      >
                        <option value="">Selecciona docente...</option>
                        {teachers
                          .filter((t) => t.isActive)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.user.firstName} {t.user.lastName}
                            </option>
                          ))}
                      </select>
                    </FormField>

                    {!editingLoadId && (
                      <>
                        <FormField label="Grupo Académico" required error={loadErrors.academicGroupId}>
                          <select
                            value={loadForm.academicGroupId}
                            onChange={(e) =>
                              handleLoadGroupOrSubjectChange(e.target.value, loadForm.subjectId)
                            }
                            className={fieldInputClass(Boolean(loadErrors.academicGroupId))}
                          >
                            <option value="">Selecciona grupo...</option>
                            {groups
                              .filter((g) => g.isActive && (!loadYearFilter || g.academicYearId === loadYearFilter))
                              .map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name} ({g.gradeLevel.name} · {g.campus.code} · {g.academicYear.yearCode})
                                </option>
                              ))}
                          </select>
                        </FormField>

                        <FormField label="Asignatura" required error={loadErrors.subjectId}>
                          <select
                            value={loadForm.subjectId}
                            onChange={(e) =>
                              handleLoadGroupOrSubjectChange(loadForm.academicGroupId, e.target.value)
                            }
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
                          </select>
                        </FormField>
                      </>
                    )}

                    <FormField
                      label="Horas Semanales"
                      required
                      error={loadErrors.weeklyHours}
                      hint="Sugerido automáticamente desde la malla."
                    >
                      <input
                        type="number"
                        min={1}
                        max={40}
                        value={loadForm.weeklyHours}
                        onChange={(e) =>
                          setLoadForm({ ...loadForm, weeklyHours: Number(e.target.value) })
                        }
                        className={fieldInputClass(Boolean(loadErrors.weeklyHours))}
                      />
                    </FormField>
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={loadForm.isActive}
                        onChange={(e) => setLoadForm({ ...loadForm, isActive: e.target.checked })}
                      />
                      Asignación activa (habilita acceso ABAC-01)
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowLoadForm(false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        Guardar Carga
                      </button>
                    </div>
                  </div>
                </form>
              )}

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
                        <p className="font-medium text-slate-900">{a.subject.name}</p>
                        <p className="text-[11px] text-slate-500">{a.subject.area.name}</p>
                      </div>
                    ),
                    exportValue: (a) => `${a.subject.name} (${a.subject.area.name})`,
                  },
                  {
                    key: 'hours',
                    header: 'Horas',
                    render: (a) => <span className="font-mono font-bold">{a.weeklyHours} h</span>,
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
                          onClick={() => {
                            setEditingLoadId(a.id);
                            setLoadForm({
                              teacherId: a.teacherId,
                              academicGroupId: a.academicGroupId,
                              subjectId: a.subjectId,
                              weeklyHours: a.weeklyHours,
                              isActive: a.isActive,
                            });
                            setLoadErrors({});
                            setShowLoadForm(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteLoad(a)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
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
