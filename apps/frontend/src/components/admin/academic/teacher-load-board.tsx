'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BookOpen,
  Crown,
  Info,
  Layers,
  RotateCcw,
  Save,
  Search,
  Undo2,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  getAcademicYearStatusLabel,
  getEnrollmentRequirementLevelLabel,
  resolveAcademicYearStatus,
} from '@cincod/shared-types';
import {
  compareSimatGrades,
  compareSimatGroups,
  compareSimatShifts,
  formatAcademicGroupLabel,
} from '@cincod/shared-validation';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import {
  SearchableSelect,
  type SearchableSelectOption,
} from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { isGroupEffectivelyActive } from '@/lib/academic-cascade';
import { apiFetch } from '@/lib/api';
import type {
  AcademicGroupItem,
  AcademicYearItem,
  CurriculumPlanItem,
  TeacherAssignmentItem,
  TeacherProfileItem,
} from './types';

export interface TeacherLoadBatchPatch {
  affectedGroupIds: string[];
  updatedAssignments: TeacherAssignmentItem[];
  homeroomUpdates: Array<{
    academicGroupId: string;
    homeroomTeacherId: string | null;
    homeroomTeacher: {
      id: string;
      user: { id: string; email: string; firstName: string; lastName: string };
    } | null;
  }>;
}

interface TeacherLoadBoardProps {
  token: string;
  years: AcademicYearItem[];
  groups: AcademicGroupItem[];
  plans: CurriculumPlanItem[];
  teachers: TeacherProfileItem[];
  assignments: TeacherAssignmentItem[];
  onSaved: (patch?: TeacherLoadBatchPatch) => Promise<void> | void;
}

interface PendingAssignmentChange {
  academicGroupId: string;
  subjectId: string;
  targetTeacherId: string | null; // null => desasignar
  weeklyHours: number;
}

interface BoardSubjectRow {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  areaName: string;
  weeklyHours: number;
  currentAssignment: TeacherAssignmentItem | null;
}

interface BatchSaveResponse {
  assignedCount: number;
  reassignedCount: number;
  unassignedCount: number;
  deactivatedWithGradesCount: number;
  homeroomUpdatedCount: number;
  affectedGroupIds?: string[];
  updatedAssignments?: TeacherAssignmentItem[];
  homeroomUpdates?: TeacherLoadBatchPatch['homeroomUpdates'];
}

type RowDisplayFilter = 'ALL' | 'UNASSIGNED' | 'SELECTED_TEACHER' | 'PENDING';

const LEVEL_SORT_ORDER: Record<string, number> = {
  PREESCOLAR: 1,
  BASICA_PRIMARIA: 2,
  BASICA_SECUNDARIA: 3,
  MEDIA: 4,
  CLEI: 5,
  OTRO: 6,
};

function normalizeEducationLevel(raw: string | null | undefined): string {
  const norm = (raw ?? '').trim().toUpperCase();
  if (!norm) return 'OTRO';
  if (norm === 'PRIMARIA') return 'BASICA_PRIMARIA';
  if (norm === 'SECUNDARIA') return 'BASICA_SECUNDARIA';
  return norm;
}

function getEducationLevelLabel(code: string): string {
  const norm = normalizeEducationLevel(code);
  if (norm === 'OTRO') return 'Otro Nivel';
  return getEnrollmentRequirementLevelLabel(norm);
}

function formatTeacherFullName(
  user: { firstName: string; lastName: string } | null | undefined,
): string {
  if (!user) return 'Sin asignar';
  return `${user.firstName} ${user.lastName}`.trim();
}

function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function resolveDefaultYearId(years: AcademicYearItem[]): string {
  const openYears = years.filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO');
  const current =
    openYears.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE') ?? openYears[0] ?? years[0];
  return current?.id ?? '';
}

export function TeacherLoadBoard({
  token,
  years,
  groups,
  plans,
  teachers,
  assignments,
  onSaved,
}: TeacherLoadBoardProps) {
  const toast = useToast();

  // Inicialización síncrona del año vigente para evitar renders intermedios sin año
  const [yearId, setYearId] = useState<string>(() => resolveDefaultYearId(years));
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [campusId, setCampusId] = useState<string>('');
  const [campusInitialized, setCampusInitialized] = useState<boolean>(false);
  const [shiftId, setShiftId] = useState<string>('');
  const [levelCode, setLevelCode] = useState<string>('');
  const [gradeId, setGradeId] = useState<string>('');
  const [boardSearch, setBoardSearch] = useState<string>('');
  const [rowFilter, setRowFilter] = useState<RowDisplayFilter>('ALL');

  // Cola de cambios pendientes antes de pulsar "Guardar"
  const [pendingAssignments, setPendingAssignments] = useState<
    Record<string, PendingAssignmentChange>
  >({});
  const [pendingHomerooms, setPendingHomerooms] = useState<Record<string, string | null>>({});
  const [saving, setSaving] = useState(false);

  // Si years llega después del montaje inicial, garantiza año válido seleccionado
  useEffect(() => {
    if (!yearId && years.length > 0) {
      setYearId(resolveDefaultYearId(years));
    }
  }, [years, yearId]);

  const effectiveYearId = yearId || resolveDefaultYearId(years);

  const selectedYear = useMemo(
    () => years.find((y) => y.id === effectiveYearId) ?? null,
    [years, effectiveYearId],
  );
  const isReadOnlyYear = useMemo(() => {
    if (!selectedYear) return false;
    return resolveAcademicYearStatus(selectedYear) === 'FINALIZADO' || selectedYear.isClosed;
  }, [selectedYear]);

  // Docentes activos ordenados alfabéticamente
  const activeTeachers = useMemo(
    () =>
      teachers
        .filter((t) => t.isActive)
        .slice()
        .sort((a, b) =>
          formatTeacherFullName(a.user).localeCompare(formatTeacherFullName(b.user), 'es', {
            sensitivity: 'base',
          }),
        ),
    [teachers],
  );

  const teacherById = useMemo(() => {
    const map = new Map<string, TeacherProfileItem>();
    for (const t of teachers) map.set(t.id, t);
    return map;
  }, [teachers]);

  const selectedTeacher = selectedTeacherId ? teacherById.get(selectedTeacherId) ?? null : null;

  // Asignaciones activas estrictamente del año seleccionado
  const activeAssignmentsForYear = useMemo(() => {
    if (!effectiveYearId) return [];
    return assignments.filter(
      (a) => a.isActive && a.academicGroup.academicYear.id === effectiveYearId,
    );
  }, [assignments, effectiveYearId]);

  const activeAssignmentBySlot = useMemo(() => {
    const map = new Map<string, TeacherAssignmentItem>();
    for (const a of activeAssignmentsForYear) {
      map.set(`${a.academicGroupId}:${a.subjectId}`, a);
    }
    return map;
  }, [activeAssignmentsForYear]);

  // Carga horaria actual por docente en el año seleccionado
  const teacherLoadStatsMap = useMemo(() => {
    const map = new Map<string, { hours: number; count: number; homerooms: number }>();
    for (const a of activeAssignmentsForYear) {
      const cur = map.get(a.teacherId) ?? { hours: 0, count: 0, homerooms: 0 };
      cur.hours += a.weeklyHours;
      cur.count += 1;
      map.set(a.teacherId, cur);
    }
    for (const g of groups) {
      if (!isGroupEffectivelyActive(g)) continue;
      if (effectiveYearId && g.academicYearId !== effectiveYearId) continue;
      if (g.homeroomTeacherId) {
        const cur = map.get(g.homeroomTeacherId) ?? { hours: 0, count: 0, homerooms: 0 };
        cur.homerooms += 1;
        map.set(g.homeroomTeacherId, cur);
      }
    }
    return map;
  }, [activeAssignmentsForYear, groups, effectiveYearId]);

  // Malla curricular indexada estrictamente por `${academicYearId}:${gradeLevelId}` y deduplicada por `subjectId`
  const plansByYearAndGrade = useMemo(() => {
    const map = new Map<string, Map<string, CurriculumPlanItem>>();
    for (const p of plans) {
      const planYearId = p.academicYearId || p.academicYear?.id;
      const planGradeId = p.gradeLevelId || p.gradeLevel?.id;
      const planSubjectId = p.subjectId || p.subject?.id;
      if (!planYearId || !planGradeId || !planSubjectId) continue;

      const key = `${planYearId}:${planGradeId}`;
      let subjectMap = map.get(key);
      if (!subjectMap) {
        subjectMap = new Map<string, CurriculumPlanItem>();
        map.set(key, subjectMap);
      }
      if (!subjectMap.has(planSubjectId)) {
        subjectMap.set(planSubjectId, p);
      }
    }

    const result = new Map<string, CurriculumPlanItem[]>();
    for (const [key, subjectMap] of map) {
      const list = Array.from(subjectMap.values()).sort((a, b) =>
        a.subject.name.localeCompare(b.subject.name, 'es', { numeric: true, sensitivity: 'base' }),
      );
      result.set(key, list);
    }
    return result;
  }, [plans]);

  // Cascada dependiente: Año -> Sede -> Jornada -> Nivel -> Grado -> Grupos
  const yearGroups = useMemo(() => {
    if (!effectiveYearId) return [];
    return groups
      .filter((g) => isGroupEffectivelyActive(g) && g.academicYearId === effectiveYearId)
      .slice()
      .sort(compareSimatGroups);
  }, [groups, effectiveYearId]);

  const campusOptions = useMemo(() => {
    const map = new Map<string, AcademicGroupItem['campus']>();
    for (const g of yearGroups) {
      if (!map.has(g.campus.id)) map.set(g.campus.id, g.campus);
    }
    return Array.from(map.values()).sort((a, b) => {
      const mainDiff = Number(Boolean(b.isMain)) - Number(Boolean(a.isMain));
      if (mainDiff !== 0) return mainDiff;
      return a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' });
    });
  }, [yearGroups]);

  // Preseleccionar sede principal al entrar para no mezclar tarjetas con igual nombre entre sedes
  useEffect(() => {
    if (!campusInitialized && campusOptions.length > 0) {
      const preferred = campusOptions.find((c) => c.isMain) ?? campusOptions[0];
      if (preferred) {
        setCampusId(preferred.id);
      }
      setCampusInitialized(true);
    }
  }, [campusInitialized, campusOptions]);

  const campusGroups = useMemo(
    () => (campusId ? yearGroups.filter((g) => g.campusId === campusId) : yearGroups),
    [yearGroups, campusId],
  );

  const shiftOptions = useMemo(() => {
    const map = new Map<string, AcademicGroupItem['shift']>();
    for (const g of campusGroups) {
      if (!map.has(g.shift.id)) map.set(g.shift.id, g.shift);
    }
    return Array.from(map.values()).sort(compareSimatShifts);
  }, [campusGroups]);

  // Si la sede seleccionada solo tiene una jornada, preseleccionarla limpiamente
  useEffect(() => {
    if (shiftOptions.length === 1 && shiftId !== shiftOptions[0].id) {
      setShiftId(shiftOptions[0].id);
    } else if (shiftId && !shiftOptions.some((s) => s.id === shiftId)) {
      setShiftId('');
    }
  }, [shiftOptions, shiftId]);

  const shiftGroups = useMemo(
    () => (shiftId ? campusGroups.filter((g) => g.shiftId === shiftId) : campusGroups),
    [campusGroups, shiftId],
  );

  const levelOptions = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const g of shiftGroups) {
      const code = normalizeEducationLevel(g.gradeLevel.educationLevel);
      countMap.set(code, (countMap.get(code) ?? 0) + 1);
    }
    return Array.from(countMap.entries())
      .map(([code, count]) => ({
        code,
        label: getEducationLevelLabel(code),
        count,
        order: LEVEL_SORT_ORDER[code] ?? 99,
      }))
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'es'));
  }, [shiftGroups]);

  const levelGroups = useMemo(
    () =>
      levelCode
        ? shiftGroups.filter((g) => normalizeEducationLevel(g.gradeLevel.educationLevel) === levelCode)
        : shiftGroups,
    [shiftGroups, levelCode],
  );

  const gradeOptions = useMemo(() => {
    const map = new Map<string, AcademicGroupItem['gradeLevel']>();
    for (const g of levelGroups) {
      if (!map.has(g.gradeLevel.id)) map.set(g.gradeLevel.id, g.gradeLevel);
    }
    return Array.from(map.values()).sort(compareSimatGrades);
  }, [levelGroups]);

  const baseFilteredGroups = useMemo(
    () => (gradeId ? levelGroups.filter((g) => g.gradeLevelId === gradeId) : levelGroups),
    [levelGroups, gradeId],
  );

  const searchTokens = useMemo(
    () => normalizeSearchText(boardSearch).split(/\s+/).filter(Boolean),
    [boardSearch],
  );

  // Tarjetas y filas filtradas combinando filtros estructurales + búsqueda de texto + filtro de estado
  const displayedCards = useMemo(() => {
    const hasSearch = searchTokens.length > 0;
    const cards: Array<{
      group: AcademicGroupItem;
      allRows: BoardSubjectRow[];
      visibleRows: BoardSubjectRow[];
      homeroomMatchesSearch: boolean;
    }> = [];

    for (const group of baseFilteredGroups) {
      const planKey = `${group.academicYearId}:${group.gradeLevelId}`;
      const gradePlans = plansByYearAndGrade.get(planKey) ?? [];
      const seenSubjects = new Set<string>();
      const allRows: BoardSubjectRow[] = [];

      for (const plan of gradePlans) {
        if (seenSubjects.has(plan.subjectId)) continue;
        seenSubjects.add(plan.subjectId);
        const current = activeAssignmentBySlot.get(`${group.id}:${plan.subjectId}`) ?? null;
        allRows.push({
          subjectId: plan.subjectId,
          subjectName: plan.subject.name,
          subjectCode: plan.subject.code,
          areaName: plan.subject.area.name,
          weeklyHours: current?.weeklyHours ?? plan.weeklyHours,
          currentAssignment: current,
        });
      }

      const groupIdentityHaystack = normalizeSearchText(
        `${formatAcademicGroupLabel(group)} ${group.campus.name} ${group.campus.code} ${group.shift.name}`,
      );
      const groupIdentityMatches =
        hasSearch && searchTokens.every((tok) => groupIdentityHaystack.includes(tok));

      const hasPendingHomeroom = Object.prototype.hasOwnProperty.call(pendingHomerooms, group.id);
      const pendingHomeroomId = pendingHomerooms[group.id];
      const pendingHomeroomUser =
        hasPendingHomeroom && pendingHomeroomId
          ? teacherById.get(pendingHomeroomId)?.user ?? null
          : null;
      const homeroomHaystack = normalizeSearchText(
        `${group.homeroomTeacher ? formatTeacherFullName(group.homeroomTeacher.user) : ''} ${
          pendingHomeroomUser ? formatTeacherFullName(pendingHomeroomUser) : ''
        }`,
      );
      const homeroomMatchesSearch =
        hasSearch &&
        homeroomHaystack.length > 0 &&
        searchTokens.every((tok) => homeroomHaystack.includes(tok));

      const visibleRows = allRows.filter((row) => {
        const slotKey = `${group.id}:${row.subjectId}`;
        const pending = pendingAssignments[slotKey];

        // 1. Filtro de estado (Todas / Sin asignar / Del docente / Pendientes)
        if (rowFilter === 'UNASSIGNED') {
          if (row.currentAssignment && pending?.targetTeacherId !== null) return false;
        } else if (rowFilter === 'SELECTED_TEACHER' && selectedTeacherId) {
          const matchesSelected =
            row.currentAssignment?.teacherId === selectedTeacherId ||
            pending?.targetTeacherId === selectedTeacherId;
          if (!matchesSelected) return false;
        } else if (rowFilter === 'PENDING') {
          if (!pending) return false;
        }

        // 2. Búsqueda de texto: si coincide el nombre del grupo se muestran sus materias;
        //    si se busca una asignatura o un docente, se muestran SOLO las materias que coinciden
        if (hasSearch && !groupIdentityMatches) {
          const pendingTeacherUser =
            pending && pending.targetTeacherId
              ? teacherById.get(pending.targetTeacherId)?.user ?? null
              : null;
          const rowHaystack = normalizeSearchText(
            `${row.subjectName} ${row.subjectCode} ${row.areaName} ${
              row.currentAssignment ? formatTeacherFullName(row.currentAssignment.teacher.user) : ''
            } ${pendingTeacherUser ? formatTeacherFullName(pendingTeacherUser) : ''}`,
          );
          if (!searchTokens.every((tok) => rowHaystack.includes(tok))) {
            return false;
          }
        }

        return true;
      });

      const includeCard =
        (!hasSearch && rowFilter === 'ALL') ||
        visibleRows.length > 0 ||
        (hasSearch && groupIdentityMatches && rowFilter === 'ALL') ||
        (hasSearch && homeroomMatchesSearch && rowFilter === 'ALL') ||
        (rowFilter === 'SELECTED_TEACHER' &&
          Boolean(selectedTeacherId) &&
          (group.homeroomTeacherId === selectedTeacherId ||
            pendingHomeroomId === selectedTeacherId) &&
          (!hasSearch || homeroomMatchesSearch || groupIdentityMatches)) ||
        (rowFilter === 'PENDING' &&
          hasPendingHomeroom &&
          (!hasSearch || homeroomMatchesSearch || groupIdentityMatches));

      if (includeCard) {
        cards.push({ group, allRows, visibleRows, homeroomMatchesSearch });
      }
    }

    return cards;
  }, [
    baseFilteredGroups,
    plansByYearAndGrade,
    activeAssignmentBySlot,
    searchTokens,
    pendingAssignments,
    pendingHomerooms,
    teacherById,
    rowFilter,
    selectedTeacherId,
  ]);

  const totalVisibleSubjects = useMemo(
    () => displayedCards.reduce((acc, c) => acc + c.visibleRows.length, 0),
    [displayedCards],
  );

  // Opciones directas tipadas para cada SearchableSelect (evita re-parsear JSX hijos)
  const yearSelectOptions = useMemo<SearchableSelectOption[]>(
    () =>
      years.map((y) => ({
        value: y.id,
        label: `${y.yearCode} — ${y.name} (${getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})`,
      })),
    [years],
  );

  const teacherSelectOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: '', label: 'Selecciona un docente...' },
      ...activeTeachers.map((t) => {
        const load = teacherLoadStatsMap.get(t.id);
        const hoursTxt = load ? `${load.hours} h · ${load.count} asig.` : '0 h';
        return {
          value: t.id,
          label: `${formatTeacherFullName(t.user)} (${hoursTxt})`,
        };
      }),
    ],
    [activeTeachers, teacherLoadStatsMap],
  );

  const campusSelectOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: '', label: `Todas las sedes (${campusOptions.length})` },
      ...campusOptions.map((c) => ({ value: c.id, label: c.name })),
    ],
    [campusOptions],
  );

  const shiftSelectOptions = useMemo<SearchableSelectOption[]>(
    () => [
      ...(shiftOptions.length !== 1
        ? [{ value: '', label: `Todas las jornadas (${shiftOptions.length})` }]
        : []),
      ...shiftOptions.map((s) => ({ value: s.id, label: s.name })),
    ],
    [shiftOptions],
  );

  const levelSelectOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: '', label: `Todos los niveles (${levelOptions.length})` },
      ...levelOptions.map((lvl) => ({
        value: lvl.code,
        label: `${lvl.label} (${lvl.count})`,
      })),
    ],
    [levelOptions],
  );

  const gradeSelectOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: '', label: `Todos los grados (${gradeOptions.length})` },
      ...gradeOptions.map((g) => ({ value: g.id, label: g.name })),
    ],
    [gradeOptions],
  );

  // Resumen en vivo de cambios pendientes + proyección de horas del docente seleccionado
  const pendingSummary = useMemo(() => {
    let assignCount = 0;
    let reassignCount = 0;
    let unassignCount = 0;
    let homeroomCount = 0;

    let selectedHoursDelta = 0;
    let selectedSubjectsDelta = 0;
    let selectedHomeroomsDelta = 0;

    for (const [slotKey, change] of Object.entries(pendingAssignments)) {
      const current = activeAssignmentBySlot.get(slotKey) ?? null;
      const prevTeacherId = current?.teacherId ?? null;
      const nextTeacherId = change.targetTeacherId;

      if (prevTeacherId === nextTeacherId) continue;

      if (nextTeacherId === null) {
        unassignCount += 1;
      } else if (prevTeacherId === null) {
        assignCount += 1;
      } else {
        reassignCount += 1;
      }

      if (selectedTeacherId) {
        if (prevTeacherId === selectedTeacherId && nextTeacherId !== selectedTeacherId) {
          selectedHoursDelta -= current?.weeklyHours ?? change.weeklyHours;
          selectedSubjectsDelta -= 1;
        } else if (prevTeacherId !== selectedTeacherId && nextTeacherId === selectedTeacherId) {
          selectedHoursDelta += change.weeklyHours;
          selectedSubjectsDelta += 1;
        }
      }
    }

    const groupById = new Map(groups.map((g) => [g.id, g]));
    for (const [gid, nextHomeroomId] of Object.entries(pendingHomerooms)) {
      const grp = groupById.get(gid);
      if (!grp) continue;
      const prevHomeroomId = grp.homeroomTeacherId ?? null;
      if (prevHomeroomId === nextHomeroomId) continue;
      homeroomCount += 1;

      if (selectedTeacherId) {
        if (prevHomeroomId === selectedTeacherId && nextHomeroomId !== selectedTeacherId) {
          selectedHomeroomsDelta -= 1;
        } else if (prevHomeroomId !== selectedTeacherId && nextHomeroomId === selectedTeacherId) {
          selectedHomeroomsDelta += 1;
        }
      }
    }

    const total = assignCount + reassignCount + unassignCount + homeroomCount;
    return {
      total,
      assignCount,
      reassignCount,
      unassignCount,
      homeroomCount,
      selectedHoursDelta,
      selectedSubjectsDelta,
      selectedHomeroomsDelta,
    };
  }, [pendingAssignments, pendingHomerooms, activeAssignmentBySlot, groups, selectedTeacherId]);

  const selectedTeacherCurrentLoad = useMemo(() => {
    if (!selectedTeacherId) return { hours: 0, count: 0, homerooms: 0 };
    return teacherLoadStatsMap.get(selectedTeacherId) ?? { hours: 0, count: 0, homerooms: 0 };
  }, [selectedTeacherId, teacherLoadStatsMap]);

  // Si se limpia el docente o no quedan pendientes, volver al filtro 'ALL' automáticamente
  useEffect(() => {
    if (rowFilter === 'SELECTED_TEACHER' && !selectedTeacherId) {
      setRowFilter('ALL');
    } else if (rowFilter === 'PENDING' && pendingSummary.total === 0) {
      setRowFilter('ALL');
    }
  }, [rowFilter, selectedTeacherId, pendingSummary.total]);

  function ensureTeacherSelected(): string | null {
    if (isReadOnlyYear) {
      toast.warning(
        'Año lectivo finalizado',
        'No se pueden modificar asignaciones en un año cerrado.',
      );
      return null;
    }
    if (!selectedTeacherId || !teacherById.has(selectedTeacherId)) {
      toast.warning(
        'Selecciona un docente',
        'Elige primero un docente en el campo "Docente" superior para marcar asignaturas o dirección de grupo.',
      );
      return null;
    }
    return selectedTeacherId;
  }

  function toggleSubjectForSelectedTeacher(groupId: string, row: BoardSubjectRow) {
    const teacherId = ensureTeacherSelected();
    if (!teacherId) return;

    const slotKey = `${groupId}:${row.subjectId}`;
    const currentTeacherId = row.currentAssignment?.teacherId ?? null;

    setPendingAssignments((prev) => {
      const next = { ...prev };
      const existingPending = next[slotKey];

      // 1. Si ya estaba marcada para ESTE docente, desmarcar (volver al estado guardado)
      if (existingPending && existingPending.targetTeacherId === teacherId) {
        delete next[slotKey];
        return next;
      }

      // 2. Si estaba marcada para quitar y el dueño guardado es ESTE docente, restaurar
      if (
        existingPending &&
        existingPending.targetTeacherId === null &&
        currentTeacherId === teacherId
      ) {
        delete next[slotKey];
        return next;
      }

      // 3. Si el docente seleccionado YA es el dueño guardado y no hay cambio pendiente,
      //    desmarcarla encola quitarla (y volver a marcarla la restaura)
      if (!existingPending && currentTeacherId === teacherId) {
        next[slotKey] = {
          academicGroupId: groupId,
          subjectId: row.subjectId,
          targetTeacherId: null,
          weeklyHours: row.weeklyHours,
        };
        return next;
      }

      // 4. Encolar asignación nueva (si estaba libre) o cambio de docente (si era de otro docente)
      next[slotKey] = {
        academicGroupId: groupId,
        subjectId: row.subjectId,
        targetTeacherId: teacherId,
        weeklyHours: row.weeklyHours,
      };
      return next;
    });
  }

  function toggleUnassignSubject(groupId: string, row: BoardSubjectRow) {
    if (isReadOnlyYear) return;
    const slotKey = `${groupId}:${row.subjectId}`;

    setPendingAssignments((prev) => {
      const next = { ...prev };
      if (next[slotKey]) {
        delete next[slotKey];
        return next;
      }
      if (row.currentAssignment) {
        next[slotKey] = {
          academicGroupId: groupId,
          subjectId: row.subjectId,
          targetTeacherId: null,
          weeklyHours: row.weeklyHours,
        };
      }
      return next;
    });
  }

  function toggleGroupAllSubjects(group: AcademicGroupItem, rows: BoardSubjectRow[]) {
    const teacherId = ensureTeacherSelected();
    if (!teacherId) return;

    // Elegibles: materias que aún no pertenecen al docente seleccionado (libres o de otro docente)
    const eligibleRows = rows.filter((r) => {
      const slotKey = `${group.id}:${r.subjectId}`;
      const pending = pendingAssignments[slotKey];
      const currentTid = r.currentAssignment?.teacherId ?? null;
      if (pending && pending.targetTeacherId === teacherId) return true;
      return currentTid !== teacherId;
    });

    if (eligibleRows.length === 0) {
      toast.info(
        'Grupo completo para este docente',
        `${formatTeacherFullName(selectedTeacher?.user)} ya tiene todas las materias de ${formatAcademicGroupLabel(group)}.`,
      );
      return;
    }

    const allChecked = eligibleRows.every(
      (r) => pendingAssignments[`${group.id}:${r.subjectId}`]?.targetTeacherId === teacherId,
    );

    setPendingAssignments((prev) => {
      const next = { ...prev };
      for (const r of eligibleRows) {
        const slotKey = `${group.id}:${r.subjectId}`;
        if (allChecked) {
          if (next[slotKey]?.targetTeacherId === teacherId) {
            delete next[slotKey];
          }
        } else {
          next[slotKey] = {
            academicGroupId: group.id,
            subjectId: r.subjectId,
            targetTeacherId: teacherId,
            weeklyHours: r.weeklyHours,
          };
        }
      }
      return next;
    });
  }

  function toggleHomeroomForSelectedTeacher(group: AcademicGroupItem) {
    const teacherId = ensureTeacherSelected();
    if (!teacherId) return;

    setPendingHomerooms((prev) => {
      const next = { ...prev };
      const hasPending = Object.prototype.hasOwnProperty.call(next, group.id);
      const pendingVal = next[group.id];

      if (hasPending && pendingVal === teacherId) {
        delete next[group.id];
        return next;
      }
      if (hasPending && pendingVal === null && group.homeroomTeacherId === teacherId) {
        delete next[group.id];
        return next;
      }
      if (!hasPending && group.homeroomTeacherId === teacherId) {
        next[group.id] = null;
        return next;
      }

      next[group.id] = teacherId;
      return next;
    });
  }

  function toggleClearHomeroom(group: AcademicGroupItem) {
    if (isReadOnlyYear) return;
    setPendingHomerooms((prev) => {
      const next = { ...prev };
      if (Object.prototype.hasOwnProperty.call(next, group.id)) {
        delete next[group.id];
        return next;
      }
      if (group.homeroomTeacherId) {
        next[group.id] = null;
      }
      return next;
    });
  }

  function handleYearChange(nextYearId: string) {
    if (pendingSummary.total > 0) {
      setPendingAssignments({});
      setPendingHomerooms({});
      toast.info(
        'Cambios pendientes descartados',
        'Al cambiar de año lectivo se limpiaron las marcas sin guardar.',
      );
    }
    setYearId(nextYearId);
    setCampusId('');
    setCampusInitialized(false);
    setShiftId('');
    setLevelCode('');
    setGradeId('');
  }

  function handleDiscardAll() {
    setPendingAssignments({});
    setPendingHomerooms({});
  }

  async function handleSaveBatch() {
    if (!effectiveYearId || pendingSummary.total === 0 || isReadOnlyYear) return;

    const assignmentPayload = Object.entries(pendingAssignments)
      .filter(([slotKey, change]) => {
        const current = activeAssignmentBySlot.get(slotKey) ?? null;
        return (current?.teacherId ?? null) !== change.targetTeacherId;
      })
      .map(([, change]) => ({
        academicGroupId: change.academicGroupId,
        subjectId: change.subjectId,
        teacherId: change.targetTeacherId,
        weeklyHours: change.weeklyHours,
      }));

    const groupById = new Map(groups.map((g) => [g.id, g]));
    const homeroomPayload = Object.entries(pendingHomerooms)
      .filter(([gid, nextTid]) => {
        const grp = groupById.get(gid);
        return grp && (grp.homeroomTeacherId ?? null) !== nextTid;
      })
      .map(([academicGroupId, homeroomTeacherId]) => ({
        academicGroupId,
        homeroomTeacherId,
      }));

    if (assignmentPayload.length === 0 && homeroomPayload.length === 0) {
      handleDiscardAll();
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<BatchSaveResponse>('/api/academic/teacher-assignments/batch', {
        method: 'POST',
        token,
        body: {
          academicYearId: effectiveYearId,
          assignments: assignmentPayload,
          homeroomChanges: homeroomPayload,
        },
      });

      const details: string[] = [];
      if (res.assignedCount > 0) details.push(`${res.assignedCount} nueva(s)`);
      if (res.reassignedCount > 0) details.push(`${res.reassignedCount} cambio(s) de docente`);
      if (res.unassignedCount > 0) details.push(`${res.unassignedCount} desasignada(s)`);
      if (res.homeroomUpdatedCount > 0) details.push(`${res.homeroomUpdatedCount} dirección(es) de grupo`);

      const extraNote =
        res.deactivatedWithGradesCount > 0
          ? ` (${res.deactivatedWithGradesCount} con calificaciones previas se desactivaron preservando sus notas)`
          : '';

      toast.success(
        'Carga académica guardada',
        `${details.join(' · ') || 'Cambios aplicados correctamente.'}${extraNote}`,
      );

      setPendingAssignments({});
      setPendingHomerooms({});
      if (res.affectedGroupIds && res.updatedAssignments && res.homeroomUpdates) {
        await onSaved({
          affectedGroupIds: res.affectedGroupIds,
          updatedAssignments: res.updatedAssignments,
          homeroomUpdates: res.homeroomUpdates,
        });
      } else {
        await onSaved();
      }
    } catch (err) {
      toast.error(
        'Error al guardar la carga académica',
        err instanceof Error ? err.message : 'Verifica los datos e intenta nuevamente.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Cabecera de filtros distribuida cómodamente en 2 filas (sin asignaturas en los filtros) */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 shadow-xs">
        {/* Fila 1: Año Lectivo, Docente y Sede */}
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-3">
            <FormField label="Año Lectivo">
              <SearchableSelect
                value={effectiveYearId}
                options={yearSelectOptions}
                onValueChange={handleYearChange}
                className={fieldInputClass(false)}
                placeholder="Selecciona año lectivo..."
              />
            </FormField>
          </div>

          <div className="md:col-span-5">
            <FormField label="Docente" icon={UserCheck}>
              <SearchableSelect
                value={selectedTeacherId}
                options={teacherSelectOptions}
                onValueChange={(val) => setSelectedTeacherId(val)}
                className={`${fieldInputClass(false)} ${
                  !selectedTeacherId && !isReadOnlyYear ? 'ring-1 ring-blue-300' : ''
                }`}
                placeholder="Selecciona un docente..."
                searchPlaceholder="Buscar docente por nombre..."
              />
            </FormField>
          </div>

          <div className="md:col-span-4">
            <FormField label="Sede">
              <SearchableSelect
                value={campusId}
                options={campusSelectOptions}
                onValueChange={(val) => {
                  setCampusId(val);
                  setCampusInitialized(true);
                  setShiftId('');
                  setLevelCode('');
                  setGradeId('');
                }}
                className={fieldInputClass(false)}
                placeholder="Selecciona sede..."
              />
            </FormField>
          </div>
        </div>

        {/* Fila 2: Jornada, Nivel, Grado y Botón Guardar */}
        <div className="grid items-end gap-3 border-t border-slate-200/70 pt-3 md:grid-cols-12">
          <div className="md:col-span-3">
            <FormField label="Jornada">
              <SearchableSelect
                value={shiftId}
                options={shiftSelectOptions}
                onValueChange={(val) => {
                  setShiftId(val);
                  setLevelCode('');
                  setGradeId('');
                }}
                className={fieldInputClass(false)}
                placeholder="Todas las jornadas"
              />
            </FormField>
          </div>

          <div className="md:col-span-3">
            <FormField label="Nivel">
              <SearchableSelect
                value={levelCode}
                options={levelSelectOptions}
                onValueChange={(val) => {
                  setLevelCode(val);
                  setGradeId('');
                }}
                className={fieldInputClass(false)}
                placeholder="Todos los niveles"
              />
            </FormField>
          </div>

          <div className="md:col-span-3">
            <FormField label="Grado">
              <SearchableSelect
                value={gradeId}
                options={gradeSelectOptions}
                onValueChange={(val) => setGradeId(val)}
                className={fieldInputClass(false)}
                placeholder="Todos los grados"
              />
            </FormField>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 md:col-span-3">
            {pendingSummary.total > 0 && (
              <button
                type="button"
                onClick={handleDiscardAll}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Descartar
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSaveBatch()}
              disabled={saving || pendingSummary.total === 0 || isReadOnlyYear}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-sm transition ${
                pendingSummary.total > 0 && !isReadOnlyYear
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'cursor-not-allowed bg-slate-400/80'
              }`}
            >
              <Save className="h-4 w-4" />
              {saving
                ? 'Guardando...'
                : pendingSummary.total > 0
                  ? `Guardar (${pendingSummary.total})`
                  : 'Guardar'}
            </button>
          </div>
        </div>

        {/* Barra de búsqueda rápida y filtro de estado (Todas / Sin asignar / Del docente / Pendientes) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200/70 pt-3">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={boardSearch}
              onChange={(e) => setBoardSearch(e.target.value)}
              placeholder="Buscar grupo, asignatura o docente..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            {boardSearch && (
              <button
                type="button"
                onClick={() => setBoardSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Limpiar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex flex-wrap items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
            {(
              [
                { id: 'ALL', label: 'Todas' },
                { id: 'UNASSIGNED', label: 'Sin asignar' },
                ...(selectedTeacherId
                  ? [{ id: 'SELECTED_TEACHER' as const, label: 'Del docente' }]
                  : []),
                ...(pendingSummary.total > 0
                  ? [{ id: 'PENDING' as const, label: `Pendientes (${pendingSummary.total})` }]
                  : []),
              ] as Array<{ id: RowDisplayFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRowFilter(opt.id)}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  rowFilter === opt.id
                    ? 'bg-slate-800 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Aviso de año finalizado */}
      {isReadOnlyYear && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            El año lectivo <strong>{selectedYear?.yearCode}</strong> está finalizado. El tablero se
            muestra en modo solo lectura.
          </span>
        </div>
      )}

      {/* Banda informativa del docente seleccionado y resumen de cambios */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {selectedTeacher ? (
            <>
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                <UserCheck className="h-4 w-4 text-blue-600" />
                {formatTeacherFullName(selectedTeacher.user)}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                Actual: {selectedTeacherCurrentLoad.count} asig. ·{' '}
                {selectedTeacherCurrentLoad.hours} h/sem
                {selectedTeacherCurrentLoad.homerooms > 0
                  ? ` · ${selectedTeacherCurrentLoad.homerooms} dir.`
                  : ''}
              </span>
              {(pendingSummary.selectedHoursDelta !== 0 ||
                pendingSummary.selectedSubjectsDelta !== 0 ||
                pendingSummary.selectedHomeroomsDelta !== 0) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                  Proyectada:{' '}
                  {selectedTeacherCurrentLoad.count + pendingSummary.selectedSubjectsDelta} asig. ·{' '}
                  {selectedTeacherCurrentLoad.hours + pendingSummary.selectedHoursDelta} h/sem
                  {pendingSummary.selectedHoursDelta !== 0 && (
                    <span>
                      ({pendingSummary.selectedHoursDelta > 0 ? '+' : ''}
                      {pendingSummary.selectedHoursDelta} h)
                    </span>
                  )}
                </span>
              )}
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <Info className="h-4 w-4 text-blue-600" />
              Selecciona un <strong>Docente</strong> arriba y marca las casillas de una o varias
              asignaturas (libres o asignadas a otro docente) para asignar o cambiar en lote.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {pendingSummary.assignCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              +{pendingSummary.assignCount} nueva(s)
            </span>
          )}
          {pendingSummary.reassignCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
              <ArrowRightLeft className="h-3 w-3" />
              {pendingSummary.reassignCount} cambio(s)
            </span>
          )}
          {pendingSummary.unassignCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
              ×{pendingSummary.unassignCount} quitar
            </span>
          )}
          {pendingSummary.homeroomCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
              <Crown className="h-3 w-3" />
              {pendingSummary.homeroomCount} dir.
            </span>
          )}
          <span className="text-[11px] font-medium text-slate-400">
            {displayedCards.length} grupo(s)
            {(searchTokens.length > 0 || rowFilter !== 'ALL') &&
              ` · ${totalVisibleSubjects} materia(s)`}
          </span>
        </div>
      </div>

      {/* Grilla de tarjetas por grupo */}
      {displayedCards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 py-14 text-center">
          <Users className="mb-3 h-10 w-10 text-slate-300" />
          <p className="text-sm font-semibold text-slate-700">
            {searchTokens.length > 0 || rowFilter !== 'ALL'
              ? 'No hay coincidencias para la búsqueda o filtro aplicado'
              : 'No hay grupos activos para los filtros seleccionados'}
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            {searchTokens.length > 0 || rowFilter !== 'ALL'
              ? 'Prueba con otro término de búsqueda o cambia los filtros superiores.'
              : 'Ajusta el año lectivo, sede, jornada, nivel o grado, o verifica que existan grupos ofertados en Estructura Académica.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {displayedCards.map(({ group, allRows, visibleRows, homeroomMatchesSearch }) => {
            const assignedRowsCount = allRows.filter((r) => Boolean(r.currentAssignment)).length;
            const assignedHours = allRows.reduce(
              (acc, r) => acc + (r.currentAssignment ? r.weeklyHours : 0),
              0,
            );
            const totalPlanHours = allRows.reduce((acc, r) => acc + r.weeklyHours, 0);

            // Estado del director de grupo
            const hasPendingHomeroom = Object.prototype.hasOwnProperty.call(
              pendingHomerooms,
              group.id,
            );
            const pendingHomeroomId = pendingHomerooms[group.id];
            const currentHomeroomId = group.homeroomTeacherId ?? null;
            const currentHomeroomName = group.homeroomTeacher
              ? formatTeacherFullName(group.homeroomTeacher.user)
              : null;
            const isHomeroomOwnedBySelected =
              Boolean(selectedTeacherId) &&
              currentHomeroomId === selectedTeacherId &&
              !hasPendingHomeroom;
            const isHomeroomChecked =
              isHomeroomOwnedBySelected ||
              (Boolean(selectedTeacherId) &&
                hasPendingHomeroom &&
                pendingHomeroomId === selectedTeacherId);
            const pendingHomeroomTeacher =
              hasPendingHomeroom && pendingHomeroomId
                ? teacherById.get(pendingHomeroomId) ?? null
                : null;

            // Estado del checkbox maestro de la tarjeta (actúa SOLO sobre las materias visibles)
            const eligibleRows = visibleRows.filter((r) => {
              const slotKey = `${group.id}:${r.subjectId}`;
              const p = pendingAssignments[slotKey];
              if (selectedTeacherId && p?.targetTeacherId === selectedTeacherId) return true;
              return !selectedTeacherId || r.currentAssignment?.teacherId !== selectedTeacherId;
            });
            const checkedInGroupCount = selectedTeacherId
              ? eligibleRows.filter(
                  (r) =>
                    pendingAssignments[`${group.id}:${r.subjectId}`]?.targetTeacherId ===
                    selectedTeacherId,
                ).length
              : 0;
            const allGroupEligibleChecked =
              Boolean(selectedTeacherId) &&
              eligibleRows.length > 0 &&
              checkedInGroupCount === eligibleRows.length;

            const groupPendingCount =
              allRows.filter((r) => Boolean(pendingAssignments[`${group.id}:${r.subjectId}`]))
                .length + (hasPendingHomeroom ? 1 : 0);

            const groupTitle = formatAcademicGroupLabel(group).toUpperCase();

            return (
              <div
                key={group.id}
                className={`flex flex-col overflow-hidden rounded-xl border bg-white shadow-xs transition ${
                  groupPendingCount > 0
                    ? 'border-amber-300 ring-1 ring-amber-200/80'
                    : 'border-slate-200'
                }`}
              >
                {/* Cabecera oscura del grupo */}
                <div className="flex items-center justify-between gap-2 bg-slate-800 px-3 py-2 text-white">
                  <div className="min-w-0">
                    <h3 className="truncate text-xs font-bold tracking-wide">{groupTitle}</h3>
                    {(!campusId || !shiftId) && (
                      <p className="truncate text-[10px] text-slate-300">
                        {group.campus.name} · {group.shift.name}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {groupPendingCount > 0 && (
                      <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-900">
                        {groupPendingCount} pend.
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        allRows.length > 0 && assignedRowsCount === allRows.length
                          ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40'
                          : 'bg-slate-700 text-slate-200'
                      }`}
                      title="Asignaturas asignadas / total en malla"
                    >
                      {assignedRowsCount}/{allRows.length}
                    </span>
                  </div>
                </div>

                {/* Fila de Director de Grupo */}
                <div
                  className={`flex items-center justify-between gap-2 border-b border-slate-200 px-2.5 py-2 text-[11px] transition ${
                    hasPendingHomeroom
                      ? pendingHomeroomId === null
                        ? 'bg-rose-50/90'
                        : currentHomeroomId
                          ? 'bg-amber-50/90'
                          : 'bg-emerald-50/90'
                      : isHomeroomOwnedBySelected
                        ? 'bg-emerald-50/40'
                        : 'bg-slate-50/90'
                  }`}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isHomeroomChecked}
                      disabled={isReadOnlyYear}
                      onChange={() => toggleHomeroomForSelectedTeacher(group)}
                      className={`h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 disabled:cursor-not-allowed disabled:opacity-50 ${
                        isHomeroomOwnedBySelected
                          ? 'accent-emerald-600'
                          : currentHomeroomId
                            ? 'accent-amber-600'
                            : 'accent-emerald-600'
                      }`}
                      title={
                        isHomeroomOwnedBySelected
                          ? 'El docente seleccionado es el director actual (desmarcar para quitar)'
                          : currentHomeroomId
                            ? 'Marcar para cambiar director de grupo al docente seleccionado'
                            : 'Marcar para asignar director de grupo al docente seleccionado'
                      }
                    />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-bold text-slate-700">DIRECTOR: </span>
                      {hasPendingHomeroom ? (
                        pendingHomeroomId === null ? (
                          <span className="inline-flex flex-wrap items-center gap-1">
                            {currentHomeroomName && (
                              <span className="text-[10px] text-slate-400 line-through">
                                {currentHomeroomName.toUpperCase()}
                              </span>
                            )}
                            <span className="font-bold text-rose-700">Se quitará</span>
                          </span>
                        ) : (
                          <span className="inline-flex flex-wrap items-center gap-1">
                            {currentHomeroomName && (
                              <span className="text-[10px] text-slate-400 line-through">
                                {currentHomeroomName.toUpperCase()}
                              </span>
                            )}
                            <span
                              className={`font-bold ${
                                currentHomeroomId ? 'text-amber-800' : 'text-emerald-800'
                              }`}
                            >
                              {currentHomeroomId ? '⇄ ' : '+ '}
                              {formatTeacherFullName(pendingHomeroomTeacher?.user).toUpperCase()}
                            </span>
                          </span>
                        )
                      ) : currentHomeroomName ? (
                        <span
                          className={`font-semibold ${
                            isHomeroomOwnedBySelected ? 'text-emerald-800' : 'text-slate-800'
                          }`}
                          title={currentHomeroomName}
                        >
                          {currentHomeroomName.toUpperCase()}
                        </span>
                      ) : (
                        <span className="italic text-slate-400">Sin asignar</span>
                      )}
                    </span>
                  </label>

                  {!isReadOnlyYear && (hasPendingHomeroom || currentHomeroomId) && (
                    <button
                      type="button"
                      onClick={() => toggleClearHomeroom(group)}
                      title={
                        hasPendingHomeroom
                          ? 'Deshacer cambio de director'
                          : 'Quitar director de grupo'
                      }
                      className={`shrink-0 rounded p-1 transition ${
                        hasPendingHomeroom
                          ? 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
                          : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600'
                      }`}
                    >
                      {hasPendingHomeroom ? (
                        <Undo2 className="h-3.5 w-3.5" />
                      ) : (
                        <UserMinus className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {/* Tabla de asignaturas estrictamente desde la Malla Curricular */}
                {allRows.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center px-4 py-8 text-center">
                    <BookOpen className="mb-2 h-6 w-6 text-slate-300" />
                    <p className="text-xs font-semibold text-slate-600">
                      Sin malla curricular para {group.gradeLevel.name} ({selectedYear?.yearCode})
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Configura las asignaturas de este grado en Malla Curricular para asignarlas
                      aquí.
                    </p>
                  </div>
                ) : visibleRows.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center px-3 py-5 text-center text-[11px] text-slate-400">
                    {homeroomMatchesSearch
                      ? 'Coincide el director de grupo; sin asignaturas para esta búsqueda.'
                      : 'Sin asignaturas que coincidan con el filtro seleccionado.'}
                  </div>
                ) : (
                  <div className="flex-1 overflow-x-auto">
                    <table className="w-full border-collapse text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          <th className="w-6 py-1.5 pl-2 pr-1 text-center">#</th>
                          <th className="w-7 px-1 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={allGroupEligibleChecked}
                              disabled={isReadOnlyYear || eligibleRows.length === 0}
                              onChange={() => toggleGroupAllSubjects(group, visibleRows)}
                              title={
                                selectedTeacher
                                  ? `Marcar o desmarcar las asignaturas visibles de ${groupTitle} para ${formatTeacherFullName(selectedTeacher.user)}`
                                  : 'Selecciona un docente arriba para marcar las asignaturas visibles'
                              }
                              className="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
                            />
                          </th>
                          <th className="px-1.5 py-1.5 text-left">Asignatura</th>
                          <th className="px-1.5 py-1.5 text-left">Asignación</th>
                          <th className="w-6 py-1.5 pl-0.5 pr-1.5 text-right" aria-label="Acción" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleRows.map((row, idx) => {
                          const slotKey = `${group.id}:${row.subjectId}`;
                          const pending = pendingAssignments[slotKey];
                          const currentTid = row.currentAssignment?.teacherId ?? null;
                          const currentTeacherName = row.currentAssignment
                            ? formatTeacherFullName(row.currentAssignment.teacher.user)
                            : null;

                          const isOwnedBySelected =
                            Boolean(selectedTeacherId) &&
                            currentTid === selectedTeacherId &&
                            !pending;
                          const isCheckedForSelected =
                            isOwnedBySelected ||
                            (Boolean(selectedTeacherId) &&
                              pending?.targetTeacherId === selectedTeacherId);
                          const isPendingUnassign = Boolean(pending && pending.targetTeacherId === null);
                          const isPendingReassign = Boolean(
                            pending && pending.targetTeacherId !== null && currentTid !== null,
                          );
                          const isPendingNewAssign = Boolean(
                            pending && pending.targetTeacherId !== null && currentTid === null,
                          );

                          const pendingTeacherObj =
                            pending && pending.targetTeacherId
                              ? teacherById.get(pending.targetTeacherId) ?? null
                              : null;

                          const rowBgClass = isPendingUnassign
                            ? 'bg-rose-50/85'
                            : isPendingReassign
                              ? 'bg-amber-50/90'
                              : isPendingNewAssign
                                ? 'bg-emerald-50/85'
                                : isOwnedBySelected
                                  ? 'bg-emerald-50/35'
                                  : 'hover:bg-slate-50/90';

                          return (
                            <tr key={row.subjectId} className={`transition-colors ${rowBgClass}`}>
                              <td className="py-1.5 pl-2 pr-1 text-center font-mono text-[10px] text-slate-400">
                                {idx + 1}
                              </td>

                              <td className="px-1 py-1.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={isCheckedForSelected}
                                  disabled={isReadOnlyYear}
                                  onChange={() => toggleSubjectForSelectedTeacher(group.id, row)}
                                  title={
                                    isOwnedBySelected
                                      ? 'Asignada al docente seleccionado (desmarcar para quitar)'
                                      : currentTeacherName
                                        ? `Marcar para cambiar docente (actual: ${currentTeacherName})`
                                        : 'Marcar para asignar al docente seleccionado'
                                  }
                                  className={`h-3.5 w-3.5 cursor-pointer rounded border-slate-300 disabled:cursor-not-allowed disabled:opacity-40 ${
                                    isOwnedBySelected
                                      ? 'accent-emerald-600'
                                      : currentTeacherName
                                        ? 'accent-amber-600'
                                        : 'accent-emerald-600'
                                  }`}
                                />
                              </td>

                              <td
                                className="max-w-[140px] cursor-pointer px-1.5 py-1.5"
                                onClick={() => {
                                  if (!isReadOnlyYear) {
                                    toggleSubjectForSelectedTeacher(group.id, row);
                                  }
                                }}
                                title={`${row.subjectName} · ${row.areaName} (${row.weeklyHours} h/sem)`}
                              >
                                <div className="flex items-center gap-1">
                                  <span className="truncate font-semibold uppercase text-slate-800">
                                    {row.subjectName}
                                  </span>
                                  <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 font-mono text-[9px] font-semibold text-slate-500">
                                    {row.weeklyHours}h
                                  </span>
                                </div>
                              </td>

                              <td className="max-w-[145px] px-1.5 py-1.5">
                                {isPendingUnassign ? (
                                  <div className="leading-tight">
                                    {currentTeacherName && (
                                      <p className="truncate text-[10px] uppercase text-slate-400 line-through">
                                        {currentTeacherName}
                                      </p>
                                    )}
                                    <p className="font-bold text-rose-700">Se quitará</p>
                                  </div>
                                ) : isPendingReassign ? (
                                  <div className="leading-tight">
                                    {currentTeacherName && (
                                      <p
                                        className="truncate text-[10px] uppercase text-slate-400 line-through"
                                        title={`Antes: ${currentTeacherName}`}
                                      >
                                        {currentTeacherName}
                                      </p>
                                    )}
                                    <p
                                      className="truncate font-bold uppercase text-amber-800"
                                      title={`Nuevo: ${formatTeacherFullName(pendingTeacherObj?.user)}`}
                                    >
                                      ⇄ {formatTeacherFullName(pendingTeacherObj?.user)}
                                    </p>
                                  </div>
                                ) : isPendingNewAssign ? (
                                  <p
                                    className="truncate font-bold uppercase text-emerald-700"
                                    title={`Asignar a: ${formatTeacherFullName(pendingTeacherObj?.user)}`}
                                  >
                                    + {formatTeacherFullName(pendingTeacherObj?.user)}
                                  </p>
                                ) : currentTeacherName ? (
                                  <p
                                    className={`truncate uppercase ${
                                      isOwnedBySelected
                                        ? 'font-bold text-emerald-800'
                                        : 'font-medium text-slate-700'
                                    }`}
                                    title={currentTeacherName}
                                  >
                                    {currentTeacherName}
                                  </p>
                                ) : (
                                  <p className="italic text-slate-400">Sin asignar</p>
                                )}
                              </td>

                              <td className="py-1.5 pl-0.5 pr-1.5 text-right">
                                {!isReadOnlyYear && (pending || row.currentAssignment) && (
                                  <button
                                    type="button"
                                    onClick={() => toggleUnassignSubject(group.id, row)}
                                    title={
                                      pending
                                        ? 'Deshacer cambio en esta asignatura'
                                        : 'Quitar docente de esta asignatura'
                                    }
                                    className={`inline-flex rounded p-0.5 transition ${
                                      pending
                                        ? 'text-slate-600 hover:bg-white hover:text-slate-900'
                                        : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600'
                                    }`}
                                  >
                                    {pending ? (
                                      <Undo2 className="h-3.5 w-3.5" />
                                    ) : (
                                      <X className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Pie de tarjeta */}
                <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/70 px-3 py-1.5 text-[10px] font-semibold text-slate-500">
                  <span className="flex items-center gap-1">
                    <Layers className="h-3 w-3 text-slate-400" />
                    {groupTitle}
                  </span>
                  <span className="font-mono">
                    {assignedHours}/{totalPlanHours} h/sem
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
