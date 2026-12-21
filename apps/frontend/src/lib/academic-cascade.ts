import {
  compareSimatGrades,
  compareSimatGroups,
  compareSimatShifts,
} from '@cincod/shared-validation';

export interface CascadeCampusRef {
  id: string;
  code: string;
  name: string;
  isMain?: boolean;
  isActive?: boolean;
}

export interface CascadeShiftRef {
  id: string;
  code: string;
  name: string;
  simatCode?: string | null;
  isActive?: boolean;
}

export interface CascadeGradeRef {
  id: string;
  code: string;
  name: string;
  simatGradeCode?: string | null;
  sortOrder?: number | null;
  isActive?: boolean;
}

export interface CascadeGroupLike {
  id: string;
  academicYearId: string;
  code: string;
  name: string | null;
  isActive?: boolean;
  catalogActive?: boolean;
  isEffectivelyActive?: boolean;
  academicYear?: { yearCode?: number | null } | null;
  campus: CascadeCampusRef;
  shift: CascadeShiftRef;
  gradeLevel: CascadeGradeRef;
}

export interface AcademicCascadeSelection {
  academicYearId?: string;
  campusId?: string;
  shiftId?: string;
  gradeLevelId?: string;
}

export interface AcademicCascadeResult<T extends CascadeGroupLike> {
  campuses: CascadeCampusRef[];
  shifts: CascadeShiftRef[];
  grades: CascadeGradeRef[];
  groups: T[];
}

export function isGroupEffectivelyActive(g: CascadeGroupLike): boolean {
  if (g.isEffectivelyActive !== undefined) return g.isEffectivelyActive;
  if (g.isActive === false) return false;
  if (g.catalogActive === false) return false;
  if (g.campus.isActive === false) return false;
  if (g.shift.isActive === false) return false;
  if (g.gradeLevel.isActive === false) return false;
  return true;
}

/**
 * Deriva opciones dependientes en cascada:
 *   Año Lectivo => Sede => Jornada => Grado => Grupo
 *
 * A partir de los grupos configurados (y activos por defecto), restringe cada nivel
 * estrictamente a las combinaciones realmente ofertadas para los niveles padre seleccionados,
 * preservando el ordenamiento canónico SIMAT en jornadas, grados y grupos.
 */
export function deriveAcademicCascade<T extends CascadeGroupLike>(
  allGroups: T[],
  selection: AcademicCascadeSelection,
  options?: { onlyActive?: boolean; excludeGroupId?: string },
): AcademicCascadeResult<T> {
  const onlyActive = options?.onlyActive ?? true;

  let scoped = onlyActive ? allGroups.filter(isGroupEffectivelyActive) : allGroups;
  if (options?.excludeGroupId) {
    scoped = scoped.filter((g) => g.id !== options.excludeGroupId);
  }

  const yearGroups = selection.academicYearId
    ? scoped.filter((g) => g.academicYearId === selection.academicYearId)
    : scoped;

  // 1. Sedes configuradas para el año (solo activas)
  const campusMap = new Map<string, CascadeCampusRef>();
  for (const g of yearGroups) {
    if (g.campus.isActive === false) continue;
    if (!campusMap.has(g.campus.id)) {
      campusMap.set(g.campus.id, g.campus);
    }
  }
  const campuses = Array.from(campusMap.values()).sort((a, b) => {
    const mainDiff = Number(Boolean(b.isMain)) - Number(Boolean(a.isMain));
    if (mainDiff !== 0) return mainDiff;
    return a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' });
  });

  // 2. Jornadas configuradas para (Año, Sede)
  const campusGroups = selection.campusId
    ? yearGroups.filter((g) => g.campus.id === selection.campusId)
    : yearGroups;

  const shiftMap = new Map<string, CascadeShiftRef>();
  for (const g of campusGroups) {
    if (g.shift.isActive === false) continue;
    if (!shiftMap.has(g.shift.id)) {
      shiftMap.set(g.shift.id, g.shift);
    }
  }
  const shifts = Array.from(shiftMap.values()).sort(compareSimatShifts);

  // 3. Grados configurados para (Año, Sede, Jornada)
  const shiftGroups = selection.shiftId
    ? campusGroups.filter((g) => g.shift.id === selection.shiftId)
    : campusGroups;

  const gradeMap = new Map<string, CascadeGradeRef>();
  for (const g of shiftGroups) {
    if (g.gradeLevel.isActive === false) continue;
    if (!gradeMap.has(g.gradeLevel.id)) {
      gradeMap.set(g.gradeLevel.id, g.gradeLevel);
    }
  }
  const grades = Array.from(gradeMap.values()).sort(compareSimatGrades);

  // 4. Grupos configurados para (Año, Sede, Jornada, Grado)
  const matchingGroups = (
    selection.gradeLevelId
      ? shiftGroups.filter((g) => g.gradeLevel.id === selection.gradeLevelId)
      : shiftGroups
  )
    .slice()
    .sort(compareSimatGroups);

  return {
    campuses,
    shifts,
    grades,
    groups: matchingGroups,
  };
}
