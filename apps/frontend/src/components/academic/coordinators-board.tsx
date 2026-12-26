'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Lock,
  PenTool,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import {
  COORDINATOR_TYPES,
  COORDINATOR_TYPE_LABELS,
  EDUCATION_LEVELS,
  getAcademicYearStatusLabel,
  type CoordinatorTypeCode,
} from '@cincod/shared-types';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

interface CoordinatorAssignedSlot {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  hasSignature: boolean;
  signatureTitle: string | null;
  notes: string | null;
}

interface CoordinatorBoardGroup {
  id: string;
  academicYearId: string;
  code: string;
  name: string | null;
  shortLabel: string;
  enrolledCount: number;
  maxCapacity: number;
  campus: {
    id: string;
    code: string;
    name: string;
    isMain: boolean;
    fallbackCoordinator: { id: string; fullName: string; hasSignature: boolean } | null;
  };
  shift: { id: string; code: string; name: string; simatCode: string | null };
  gradeLevel: {
    id: string;
    code: string;
    name: string;
    simatGradeCode: string | null;
    educationLevel: string;
    sortOrder: number;
  };
  homeroomTeacher: {
    teacherId: string;
    userId: string;
    fullName: string;
    hasSignature: boolean;
  } | null;
  coordinators: Record<CoordinatorTypeCode, CoordinatorAssignedSlot | null>;
  hasAnyCoordinator: boolean;
}

interface CoordinatorEligibleUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  phone: string | null;
  roles: string[];
  roleLabels: string[];
  isTeacherOnly: boolean;
  hasSignature: boolean;
  signatureTitle: string | null;
}

interface CoordinatorSummaryRow {
  userId: string;
  fullName: string;
  email: string;
  hasSignature: boolean;
  signatureTitle: string | null;
  roles: string[];
  coordinatorTypes: CoordinatorTypeCode[];
  coordinatorTypeLabels: string[];
  groupsCount: number;
  groupLabels: string[];
  totalStudents: number;
  campuses: string[];
  educationLevels: string[];
}

interface CoordinatorsBoardResponse {
  selectedYear: {
    id: string;
    yearCode: number;
    name: string;
    status: string;
    isCurrent: boolean;
    isClosed: boolean;
  } | null;
  isReadOnly: boolean;
  years: Array<{
    id: string;
    yearCode: number;
    name: string;
    status: string;
    isCurrent: boolean;
    isClosed: boolean;
  }>;
  campuses: Array<{ id: string; code: string; name: string; isMain: boolean }>;
  shifts: Array<{ id: string; code: string; name: string; simatCode: string | null }>;
  grades: Array<{
    id: string;
    code: string;
    name: string;
    simatGradeCode: string | null;
    educationLevel: string;
    sortOrder: number;
  }>;
  eligibleUsers: CoordinatorEligibleUser[];
  groups: CoordinatorBoardGroup[];
  summary: CoordinatorSummaryRow[];
  stats: {
    totalGroups: number;
    groupsWithAcademic: number;
    groupsWithDiscipline: number;
    groupsUnassigned: number;
    activeCoordinatorsCount: number;
    coordinatorsWithSignature: number;
  };
}

interface CoordinatorsBoardProps {
  token: string;
  schoolName?: string;
  onNavigateToSignatures?: () => void;
}

const EDUCATION_LEVEL_LABELS: Record<string, string> = {
  PREESCOLAR: 'Preescolar',
  BASICA_PRIMARIA: 'Básica Primaria',
  BASICA_SECUNDARIA: 'Básica Secundaria',
  MEDIA: 'Media',
  CLEI: 'CLEI',
  OTRO: 'Otro',
};

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function CoordinatorsBoard({
  token,
  schoolName,
  onNavigateToSignatures,
}: CoordinatorsBoardProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'BOARD' | 'SUMMARY'>('BOARD');
  const [loading, setLoading] = useState(true);
  const [board, setBoard] = useState<CoordinatorsBoardResponse | null>(null);

  // Filtros
  const [academicYearId, setAcademicYearId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [educationLevel, setEducationLevel] = useState('');
  const [gradeLevelId, setGradeLevelId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNASSIGNED' | 'ASSIGNED' | 'PENDING'>(
    'ALL',
  );
  const [search, setSearch] = useState('');
  const [includeTeachers, setIncludeTeachers] = useState(true);

  // Selección y cambios pendientes: clave `${groupId}::${coordinatorType}` -> userId | null
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(new Set());
  const [draftChanges, setDraftChanges] = useState<Record<string, string | null>>({});
  const [bulkType, setBulkType] = useState<CoordinatorTypeCode>('ACADEMIC');
  const [bulkUserId, setBulkUserId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // Modal clonar desde otro año
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [cloneSourceYearId, setCloneSourceYearId] = useState('');
  const [cloneOverwrite, setCloneOverwrite] = useState(false);
  const [cloning, setCloning] = useState(false);

  const loadBoard = useCallback(
    async (yearOverride?: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        const targetYear = yearOverride ?? academicYearId;
        if (targetYear) params.set('academicYearId', targetYear);
        const queryStr = params.toString();
        const res = await apiFetch<CoordinatorsBoardResponse>(
          `/api/academic/coordinators/board${queryStr ? `?${queryStr}` : ''}`,
          { token },
        );
        setBoard(res);
        if (!academicYearId && res.selectedYear) {
          setAcademicYearId(res.selectedYear.id);
        }
        setDraftChanges({});
        setSelectedGroupIds(new Set());
      } catch (err) {
        toast.error(
          'No se pudo cargar el tablero de coordinadores',
          err instanceof Error ? err.message : '',
        );
      } finally {
        setLoading(false);
      }
    },
    [token, academicYearId, toast],
  );

  useEffect(() => {
    void loadBoard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const selectableUsers = useMemo(() => {
    const list = board?.eligibleUsers ?? [];
    return includeTeachers ? list : list.filter((u) => !u.isTeacherOnly);
  }, [board, includeTeachers]);

  const userById = useMemo(
    () => new Map((board?.eligibleUsers ?? []).map((u) => [u.id, u])),
    [board],
  );

  const getEffectiveUserId = useCallback(
    (group: CoordinatorBoardGroup, type: CoordinatorTypeCode): string | null => {
      const key = `${group.id}::${type}`;
      if (Object.prototype.hasOwnProperty.call(draftChanges, key)) {
        return draftChanges[key];
      }
      return group.coordinators[type]?.userId ?? null;
    },
    [draftChanges],
  );

  const setGroupCoordinatorDraft = useCallback(
    (group: CoordinatorBoardGroup, type: CoordinatorTypeCode, nextUserId: string | null) => {
      const key = `${group.id}::${type}`;
      const originalUserId = group.coordinators[type]?.userId ?? null;
      setDraftChanges((prev) => {
        const copy = { ...prev };
        if (nextUserId === originalUserId) {
          delete copy[key];
        } else {
          copy[key] = nextUserId;
        }
        return copy;
      });
    },
    [],
  );

  const visibleGroups = useMemo(() => {
    const groups = board?.groups ?? [];
    const q = normalizeText(search.trim());
    return groups.filter((g) => {
      if (campusId && g.campus.id !== campusId) return false;
      if (shiftId && g.shift.id !== shiftId) return false;
      if (educationLevel && g.gradeLevel.educationLevel !== educationLevel) return false;
      if (gradeLevelId && g.gradeLevel.id !== gradeLevelId) return false;

      const hasPending = COORDINATOR_TYPES.some((t) =>
        Object.prototype.hasOwnProperty.call(draftChanges, `${g.id}::${t}`),
      );
      const effAcad = getEffectiveUserId(g, 'ACADEMIC');
      const effDisc = getEffectiveUserId(g, 'DISCIPLINE');
      const effGen = getEffectiveUserId(g, 'GENERAL');
      const effAny = Boolean(effAcad || effDisc || effGen);

      if (statusFilter === 'UNASSIGNED' && effAny) return false;
      if (statusFilter === 'ASSIGNED' && !effAny) return false;
      if (statusFilter === 'PENDING' && !hasPending) return false;

      if (q) {
        const coordNames = [effAcad, effDisc, effGen]
          .map((id) => (id ? userById.get(id)?.fullName ?? '' : ''))
          .join(' ');
        const hay = normalizeText(
          `${g.gradeLevel.name} ${g.shortLabel} ${g.campus.name} ${g.shift.name} ${g.homeroomTeacher?.fullName ?? ''} ${coordNames}`,
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    board,
    campusId,
    shiftId,
    educationLevel,
    gradeLevelId,
    statusFilter,
    search,
    draftChanges,
    getEffectiveUserId,
    userById,
  ]);

  const pendingCount = Object.keys(draftChanges).length;
  const isReadOnly = Boolean(board?.isReadOnly);

  function toggleGroupSelection(groupId: string) {
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  function selectAllVisible() {
    setSelectedGroupIds(new Set(visibleGroups.map((g) => g.id)));
  }

  function selectUnassignedVisible() {
    setSelectedGroupIds(
      new Set(
        visibleGroups
          .filter(
            (g) =>
              !getEffectiveUserId(g, 'ACADEMIC') &&
              !getEffectiveUserId(g, 'DISCIPLINE') &&
              !getEffectiveUserId(g, 'GENERAL'),
          )
          .map((g) => g.id),
      ),
    );
  }

  function applyBulkToSelected() {
    if (selectedGroupIds.size === 0) {
      toast.warning('Sin grupos seleccionados', 'Marca al menos un grupo para aplicar el lote.');
      return;
    }
    const targetUserId = bulkUserId === '__CLEAR__' ? null : bulkUserId || null;
    if (!bulkUserId) {
      toast.warning(
        'Elige un coordinador',
        'Selecciona el coordinador a asignar o la opción "Quitar asignación".',
      );
      return;
    }
    const groupMap = new Map((board?.groups ?? []).map((g) => [g.id, g]));
    setDraftChanges((prev) => {
      const next = { ...prev };
      for (const gId of selectedGroupIds) {
        const grp = groupMap.get(gId);
        if (!grp) continue;
        const key = `${gId}::${bulkType}`;
        const orig = grp.coordinators[bulkType]?.userId ?? null;
        if (targetUserId === orig) {
          delete next[key];
        } else {
          next[key] = targetUserId;
        }
      }
      return next;
    });
    toast.info(
      'Cambios preparados en lote',
      `Se marcaron ${selectedGroupIds.size} grupo(s). Pulsa "Guardar cambios" para confirmar.`,
    );
  }

  async function handleSaveAll() {
    if (!board?.selectedYear || pendingCount === 0) return;
    setSaving(true);
    try {
      const assignments = Object.entries(draftChanges).map(([key, userId]) => {
        const [academicGroupId, coordinatorType] = key.split('::') as [string, CoordinatorTypeCode];
        return { academicGroupId, coordinatorType, userId };
      });
      const res = await apiFetch<{
        createdCount: number;
        updatedCount: number;
        removedCount: number;
      }>('/api/academic/coordinators/batch', {
        method: 'POST',
        token,
        body: {
          academicYearId: board.selectedYear.id,
          assignments,
          allowTeachersAsCoordinators: includeTeachers,
        },
      });
      toast.success(
        'Coordinadores guardados',
        `${res.createdCount} asignado(s), ${res.updatedCount} cambiado(s), ${res.removedCount} retirado(s).`,
      );
      await loadBoard(board.selectedYear.id);
    } catch (err) {
      toast.error(
        'No se pudieron guardar los coordinadores',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleCloneFromYear() {
    if (!board?.selectedYear || !cloneSourceYearId) {
      toast.warning('Selecciona el año origen');
      return;
    }
    setCloning(true);
    try {
      const res = await apiFetch<{
        copiedCount: number;
        skippedExistingCount: number;
        unmatchedGroupCount: number;
      }>('/api/academic/coordinators/clone-year', {
        method: 'POST',
        token,
        body: {
          sourceAcademicYearId: cloneSourceYearId,
          targetAcademicYearId: board.selectedYear.id,
          overwriteExisting: cloneOverwrite,
        },
      });
      toast.success(
        'Coordinadores copiados',
        `${res.copiedCount} asignación(es) copiada(s), ${res.skippedExistingCount} omitida(s) por existir.`,
      );
      setCloneModalOpen(false);
      await loadBoard(board.selectedYear.id);
    } catch (err) {
      toast.error('No se pudo copiar la asignación', err instanceof Error ? err.message : '');
    } finally {
      setCloning(false);
    }
  }

  const userSelectOptions = useMemo(
    () => [
      { value: '', label: '— Sin asignar —' },
      ...selectableUsers.map((u) => ({
        value: u.id,
        label: `${u.fullName}${u.hasSignature ? ' ✓' : ' (sin firma)'}${u.isTeacherOnly ? ' · Docente' : ''}`,
      })),
    ],
    [selectableUsers],
  );

  const bulkUserSelectOptions = useMemo(
    () => [
      { value: '', label: 'Seleccionar coordinador...' },
      { value: '__CLEAR__', label: '× Quitar asignación en grupos marcados' },
      ...selectableUsers.map((u) => ({
        value: u.id,
        label: `${u.fullName}${u.hasSignature ? ' ✓' : ' (sin firma)'}${u.isTeacherOnly ? ' · Docente' : ''}`,
      })),
    ],
    [selectableUsers],
  );

  if (loading && !board) {
    return (
      <div className="flex justify-center rounded-2xl border border-slate-200 bg-white p-12 shadow-sm">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Cabecera e indicadores */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <UserCog className="h-5 w-5 text-blue-700" />
              Asignación Anual de Coordinadores por Grupo
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Asigna coordinadores <strong>Académicos</strong>, de <strong>Convivencia</strong> o{' '}
              <strong>Generales</strong> por grupo en cada año lectivo. Cuando un coordinador tiene
              grupos asignados activos, su acceso operativo queda filtrado automáticamente a esos
              grupos (<code>ABAC-09</code>).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isReadOnly && (board?.years.length ?? 0) > 1 && (
              <button
                type="button"
                onClick={() => {
                  const other = (board?.years ?? []).find((y) => y.id !== board?.selectedYear?.id);
                  setCloneSourceYearId(other?.id ?? '');
                  setCloneOverwrite(false);
                  setCloneModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar desde otro año
              </button>
            )}
            {onNavigateToSignatures && (
              <button
                type="button"
                onClick={onNavigateToSignatures}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
              >
                <PenTool className="h-3.5 w-3.5" />
                Gestionar Firmas
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadBoard(board?.selectedYear?.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Recargar
            </button>
          </div>
        </div>

        {/* KPIs */}
        {board && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <p className="text-[11px] font-bold text-slate-500">Grupos Activos</p>
              <p className="mt-1 text-xl font-extrabold text-slate-900">
                {board.stats.totalGroups}
              </p>
            </div>
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3">
              <p className="text-[11px] font-bold text-blue-800">Con Coord. Académico</p>
              <p className="mt-1 text-xl font-extrabold text-blue-900">
                {board.stats.groupsWithAcademic}
                <span className="text-xs font-semibold text-blue-600">
                  /{board.stats.totalGroups}
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
              <p className="text-[11px] font-bold text-indigo-800">Con Coord. Convivencia</p>
              <p className="mt-1 text-xl font-extrabold text-indigo-900">
                {board.stats.groupsWithDiscipline}
                <span className="text-xs font-semibold text-indigo-600">
                  /{board.stats.totalGroups}
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
              <p className="text-[11px] font-bold text-amber-800">Sin Coordinador</p>
              <p className="mt-1 text-xl font-extrabold text-amber-900">
                {board.stats.groupsUnassigned}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
              <p className="text-[11px] font-bold text-emerald-800">Coordinadores con Firma</p>
              <p className="mt-1 text-xl font-extrabold text-emerald-900">
                {board.stats.coordinatorsWithSignature}
                <span className="text-xs font-semibold text-emerald-700">
                  /{board.stats.activeCoordinatorsCount}
                </span>
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Contenedor principal con FormTabs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <FormTabs
          tabs={[
            {
              id: 'BOARD',
              label: 'Asignación por Grupos',
              icon: UserCog,
              badgeCount: visibleGroups.length,
            },
            {
              id: 'SUMMARY',
              label: 'Resumen por Coordinador',
              icon: Users,
              badgeCount: board?.summary.length ?? 0,
            },
          ]}
          activeTab={tab}
          onChange={(id) => setTab(id as 'BOARD' | 'SUMMARY')}
        />

        {isReadOnly && board?.selectedYear && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
            <Lock className="h-4 w-4 shrink-0" />
            El año lectivo {board.selectedYear.name} se encuentra FINALIZADO (solo lectura). El
            histórico de coordinadores queda protegido para certificados y auditoría.
          </div>
        )}

        {tab === 'BOARD' ? (
          <div className="mt-4 space-y-4">
            {/* Filtros en 2 filas */}
            <div className="grid gap-3 md:grid-cols-4 lg:grid-cols-6">
              <FormField label="Año Lectivo">
                <SearchableSelect
                  value={board?.selectedYear?.id ?? academicYearId}
                  onValueChange={(val) => {
                    setAcademicYearId(val);
                    void loadBoard(val);
                  }}
                  options={(board?.years ?? []).map((y) => ({
                    value: y.id,
                    label: `${y.name} (${getAcademicYearStatusLabel(y.status)})`,
                  }))}
                />
              </FormField>

              <FormField label="Sede">
                <SearchableSelect
                  value={campusId}
                  onValueChange={setCampusId}
                  options={[
                    { value: '', label: 'Todas las sedes' },
                    ...(board?.campuses ?? []).map((c) => ({
                      value: c.id,
                      label: c.name,
                    })),
                  ]}
                />
              </FormField>

              <FormField label="Jornada">
                <SearchableSelect
                  value={shiftId}
                  onValueChange={setShiftId}
                  options={[
                    { value: '', label: 'Todas las jornadas' },
                    ...(board?.shifts ?? []).map((s) => ({
                      value: s.id,
                      label: s.name,
                    })),
                  ]}
                />
              </FormField>

              <FormField label="Nivel Educativo">
                <SearchableSelect
                  value={educationLevel}
                  onValueChange={(val) => {
                    setEducationLevel(val);
                    setGradeLevelId('');
                  }}
                  options={[
                    { value: '', label: 'Todos los niveles' },
                    ...EDUCATION_LEVELS.map((lvl) => ({
                      value: lvl,
                      label: EDUCATION_LEVEL_LABELS[lvl] ?? lvl,
                    })),
                  ]}
                />
              </FormField>

              <FormField label="Grado">
                <SearchableSelect
                  value={gradeLevelId}
                  onValueChange={setGradeLevelId}
                  options={[
                    { value: '', label: 'Todos los grados' },
                    ...(board?.grades ?? [])
                      .filter((g) => !educationLevel || g.educationLevel === educationLevel)
                      .map((g) => ({
                        value: g.id,
                        label: g.name,
                      })),
                  ]}
                />
              </FormField>

              <FormField label="Estado">
                <SearchableSelect
                  value={statusFilter}
                  onValueChange={(v) =>
                    setStatusFilter(v as 'ALL' | 'UNASSIGNED' | 'ASSIGNED' | 'PENDING')
                  }
                  options={[
                    { value: 'ALL', label: 'Todos los grupos' },
                    { value: 'UNASSIGNED', label: 'Sin coordinador' },
                    { value: 'ASSIGNED', label: 'Con coordinador' },
                    { value: 'PENDING', label: `Con cambios pendientes (${pendingCount})` },
                  ]}
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-[240px] flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por grado, grupo, director o coordinador..."
                  className={`${fieldInputClass(false)} pl-8`}
                />
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={includeTeachers}
                  onChange={(e) => setIncludeTeachers(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Incluir docentes (coordinación encargada)
              </label>

              {!isReadOnly && (
                <div className="flex items-center gap-2">
                  {pendingCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setDraftChanges({})}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Descartar ({pendingCount})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pendingCount === 0 || saving}
                    onClick={() => void handleSaveAll()}
                    className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-xs hover:opacity-90 disabled:opacity-40"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? 'Guardando...' : `Guardar cambios (${pendingCount})`}
                  </button>
                </div>
              )}
            </div>

            {/* Barra de asignación masiva por lote */}
            {!isReadOnly && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-indigo-950">
                      Lote ({selectedGroupIds.size} selec.):
                    </span>
                    <button
                      type="button"
                      onClick={selectAllVisible}
                      className="rounded-md border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      Todos visibles ({visibleGroups.length})
                    </button>
                    <button
                      type="button"
                      onClick={selectUnassignedVisible}
                      className="rounded-md border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      Solo sin asignar
                    </button>
                    {selectedGroupIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedGroupIds(new Set())}
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Limpiar
                      </button>
                    )}
                  </div>

                  <div className="min-w-[180px] flex-1">
                    <SearchableSelect
                      value={bulkType}
                      onValueChange={(v) => setBulkType(v as CoordinatorTypeCode)}
                      options={COORDINATOR_TYPES.map((t) => ({
                        value: t,
                        label: COORDINATOR_TYPE_LABELS[t],
                      }))}
                    />
                  </div>

                  <div className="min-w-[240px] flex-[2]">
                    <SearchableSelect
                      value={bulkUserId}
                      onValueChange={setBulkUserId}
                      options={bulkUserSelectOptions}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={applyBulkToSelected}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-800"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    Aplicar al lote
                  </button>
                </div>
              </div>
            )}

            {/* Grilla de tarjetas por grupo */}
            {visibleGroups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center text-xs text-slate-500">
                No hay grupos activos que coincidan con los filtros seleccionados.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {visibleGroups.map((g) => {
                  const isSelected = selectedGroupIds.has(g.id);
                  const hasPending = COORDINATOR_TYPES.some((t) =>
                    Object.prototype.hasOwnProperty.call(draftChanges, `${g.id}::${t}`),
                  );

                  return (
                    <div
                      key={g.id}
                      className={`rounded-2xl border p-4 transition ${
                        hasPending
                          ? 'border-amber-400 bg-amber-50/30 ring-1 ring-amber-200'
                          : isSelected
                            ? 'border-indigo-500 bg-indigo-50/20 ring-1 ring-indigo-200'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      {/* Cabecera de la tarjeta */}
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <label className="flex cursor-pointer items-start gap-2.5">
                          {!isReadOnly && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleGroupSelection(g.id)}
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                            />
                          )}
                          <div>
                            <p className="text-sm font-extrabold text-slate-900">
                              {g.gradeLevel.name} · {g.shortLabel}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {g.campus.name} · {g.shift.name} ·{' '}
                              {EDUCATION_LEVEL_LABELS[g.gradeLevel.educationLevel] ??
                                g.gradeLevel.educationLevel}
                            </p>
                          </div>
                        </label>
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                          {g.enrolledCount}/{g.maxCapacity} est.
                        </span>
                      </div>

                      {/* Referencia de Director de Grupo */}
                      <div className="mt-2.5 flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]">
                        <span className="text-slate-600">
                          Dir. Grupo:{' '}
                          <strong className="text-slate-800">
                            {g.homeroomTeacher?.fullName ?? 'Sin asignar'}
                          </strong>
                        </span>
                        {g.homeroomTeacher && (
                          <span
                            className={`inline-flex items-center gap-0.5 font-bold ${
                              g.homeroomTeacher.hasSignature
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {g.homeroomTeacher.hasSignature ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" /> Firma
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="h-3 w-3" /> Sin firma
                              </>
                            )}
                          </span>
                        )}
                      </div>

                      {/* Selectores por tipo de coordinación */}
                      <div className="mt-3 space-y-2.5">
                        {COORDINATOR_TYPES.map((type) => {
                          const effId = getEffectiveUserId(g, type);
                          const effUser = effId ? userById.get(effId) : null;
                          const changed = Object.prototype.hasOwnProperty.call(
                            draftChanges,
                            `${g.id}::${type}`,
                          );
                          const shortLabel =
                            type === 'ACADEMIC'
                              ? 'Académico'
                              : type === 'DISCIPLINE'
                                ? 'Convivencia'
                                : 'General / Integral';

                          return (
                            <div key={type} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-bold text-slate-700">
                                  {shortLabel}
                                  {changed && (
                                    <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-900">
                                      Pendiente
                                    </span>
                                  )}
                                </span>
                                {effUser && (
                                  <button
                                    type="button"
                                    onClick={onNavigateToSignatures}
                                    className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${
                                      effUser.hasSignature
                                        ? 'text-emerald-700'
                                        : 'text-amber-700 hover:underline'
                                    }`}
                                    title={
                                      effUser.hasSignature
                                        ? 'Tiene firma digital cargada'
                                        : 'Ir a cargar firma digital'
                                    }
                                  >
                                    {effUser.hasSignature ? (
                                      <>
                                        <CheckCircle2 className="h-3 w-3" /> Firma OK
                                      </>
                                    ) : (
                                      <>
                                        <AlertTriangle className="h-3 w-3" /> Sin firma
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                              <SearchableSelect
                                disabled={isReadOnly}
                                value={effId ?? ''}
                                onValueChange={(val) =>
                                  setGroupCoordinatorDraft(g, type, val || null)
                                }
                                options={userSelectOptions}
                              />
                            </div>
                          );
                        })}
                      </div>

                      {!g.hasAnyCoordinator && g.campus.fallbackCoordinator && (
                        <p className="mt-2.5 text-[10px] text-slate-500">
                          Fallback de sede actual:{' '}
                          <strong>{g.campus.fallbackCoordinator.fullName}</strong>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4">
            <DataTable
              title={`Resumen de Coordinadores — ${board?.selectedYear?.name ?? ''}`}
              exportFilename="resumen_coordinadores_anual"
              schoolName={schoolName}
              data={board?.summary ?? []}
              getRowKey={(s) => s.userId}
              emptyMessage="Aún no hay coordinadores asignados a grupos en el año lectivo seleccionado."
              columns={[
                {
                  key: 'coordinator',
                  header: 'Coordinador',
                  render: (s) => (
                    <div>
                      <p className="font-bold text-slate-900">{s.fullName}</p>
                      <p className="text-[11px] text-slate-500">{s.email}</p>
                    </div>
                  ),
                  exportValue: (s) => `${s.fullName} (${s.email})`,
                },
                {
                  key: 'types',
                  header: 'Tipo de Coordinación',
                  render: (s) => (
                    <div className="flex flex-wrap gap-1">
                      {s.coordinatorTypeLabels.map((lbl) => (
                        <span
                          key={lbl}
                          className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800"
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                  ),
                  exportValue: (s) => s.coordinatorTypeLabels.join(', '),
                },
                {
                  key: 'groups',
                  header: 'Grupos Asignados',
                  render: (s) => (
                    <div>
                      <p className="font-bold text-slate-900">{s.groupsCount} grupo(s)</p>
                      <p className="max-w-xs truncate text-[11px] text-slate-500" title={s.groupLabels.join(', ')}>
                        {s.groupLabels.join(', ')}
                      </p>
                    </div>
                  ),
                  exportValue: (s) => `${s.groupsCount}: ${s.groupLabels.join(', ')}`,
                },
                {
                  key: 'students',
                  header: 'Estudiantes',
                  render: (s) => <span className="font-mono font-bold">{s.totalStudents}</span>,
                  exportValue: (s) => String(s.totalStudents),
                },
                {
                  key: 'scope',
                  header: 'Sedes / Niveles',
                  render: (s) => (
                    <div className="text-[11px] text-slate-600">
                      <p className="font-semibold text-slate-800">{s.campuses.join(', ')}</p>
                      <p>
                        {s.educationLevels
                          .map((l) => EDUCATION_LEVEL_LABELS[l] ?? l)
                          .join(', ')}
                      </p>
                    </div>
                  ),
                  exportValue: (s) => `${s.campuses.join(', ')} | ${s.educationLevels.join(', ')}`,
                },
                {
                  key: 'sig',
                  header: 'Firma Digital',
                  render: (s) =>
                    s.hasSignature ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" />
                        Cargada
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={onNavigateToSignatures}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-200"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        Subir firma
                      </button>
                    ),
                  exportValue: (s) => (s.hasSignature ? 'CARGADA' : 'PENDIENTE'),
                },
              ]}
            />
          </div>
        )}
      </div>

      {/* Modal clonar coordinadores desde otro año */}
      {cloneModalOpen && board?.selectedYear && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Copy className="h-4 w-4 text-blue-700" />
                Copiar Coordinadores hacia {board.selectedYear.name}
              </h3>
              <button
                type="button"
                onClick={() => setCloneModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <FormField
                label="Año lectivo origen"
                hint="Se emparejarán los grupos equivalentes (Sede + Jornada + Grado + Código)."
              >
                <SearchableSelect
                  value={cloneSourceYearId}
                  onValueChange={setCloneSourceYearId}
                  options={board.years
                    .filter((y) => y.id !== board.selectedYear?.id)
                    .map((y) => ({
                      value: y.id,
                      label: `${y.name} (${getAcademicYearStatusLabel(y.status)})`,
                    }))}
                />
              </FormField>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={cloneOverwrite}
                  onChange={(e) => setCloneOverwrite(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  <strong>Sobrescribir asignaciones existentes</strong> en {board.selectedYear.name}{' '}
                  (si se desmarca, solo llena los grupos vacíos).
                </span>
              </label>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCloneModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={cloning || !cloneSourceYearId}
                onClick={() => void handleCloneFromYear()}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <Copy className="h-3.5 w-3.5" />
                {cloning ? 'Copiando...' : 'Copiar Coordinadores'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
