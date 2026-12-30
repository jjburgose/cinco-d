'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardList,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  Search,
  UserCheck,
} from 'lucide-react';
import type {
  LevelEvaluationModeCode,
  PeriodGradeSourceCode,
  QualitativeScaleItem,
  TransferGradesStatusCode,
} from '@cincod/shared-types';
import { TRANSFER_GRADES_STATUS_LABELS } from '@cincod/shared-types';
import type { InstitutionalSettings } from '@cincod/shared-validation';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

interface TransferGradesManagerProps {
  token: string;
  canManage?: boolean;
  isSchoolAdmin?: boolean;
  institutionalSettings?: InstitutionalSettings;
  initialEnrollmentId?: string | null;
  onClearInitialEnrollment?: () => void;
}

interface WorkspaceYearPeriod {
  id: string;
  periodNumber: number;
  code: string | null;
  name: string;
  weightPct: number;
  status: string;
}

interface WorkspaceYear {
  id: string;
  yearCode: number;
  name: string;
  status: string;
  isCurrent: boolean;
  isClosed: boolean;
  periods: WorkspaceYearPeriod[];
}

interface WorkspaceData {
  academicYears: WorkspaceYear[];
  campuses: Array<{ id: string; code: string; name: string; isMain: boolean }>;
  gradeLevels: Array<{ id: string; code: string; name: string; educationLevel: string }>;
  academicGroups: Array<{
    id: string;
    academicYearId: string;
    campusId: string;
    campusName: string;
    shiftId: string;
    shiftName: string;
    gradeLevelId: string;
    gradeName: string;
    code: string;
    name: string | null;
    label: string;
    shortLabel: string;
  }>;
  activeScale: {
    id: string;
    name: string;
    minScore: number;
    maxScore: number;
    passingScore: number;
    decimalPlaces: number;
    roundingMode: string;
    periodsCount: number;
    performanceLevels: Array<{
      id: string;
      nationalLevel: string | null;
      code: string;
      label: string;
      minScore: number;
      maxScore: number;
      isPassing: boolean;
      badgeColorHex: string;
    }>;
  } | null;
}

interface InboxPeriodSummary {
  academicPeriodId: string;
  periodNumber: number;
  code: string;
  name: string;
  isActiveInSchool: boolean;
  gradesCount: number;
  totalSubjects: number;
}

interface TransferInboxItem {
  enrollmentId: string;
  enrollmentCode: string;
  enrollmentStatus: string;
  academicYear: { id: string; yearCode: number; name: string; status: string };
  campusName: string;
  shiftName: string;
  gradeName: string;
  groupLabel: string;
  groupFullLabel: string;
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
  isTransferStudent: boolean;
  entryPeriodNumber: number | null;
  previousInstitution: string | null;
  observations: string | null;
  transferGradesStatus: TransferGradesStatusCode;
  uncheckedPeriodsCount: number;
  expectedExternalCells: number;
  filledExternalCells: number;
  periodsSummary: InboxPeriodSummary[];
}

interface TransferInboxResponse {
  items: TransferInboxItem[];
  summary: {
    total: number;
    pending: number;
    partial: number;
    completed: number;
  };
}

interface SearchEnrollmentItem {
  enrollmentId: string;
  enrollmentCode: string;
  status: string;
  academicYearId: string;
  yearCode: number;
  yearName: string;
  campusName: string;
  shiftName: string;
  gradeName: string;
  groupLabel: string;
  pickerLabel: string;
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
  isTransferStudent: boolean;
  entryPeriodNumber: number | null;
  transferGradesStatus: TransferGradesStatusCode;
  previousInstitution: string | null;
}

interface MatrixPeriodItem {
  id: string;
  periodNumber: number;
  code: string;
  name: string;
  weightPct: number;
  status: string;
  isActiveInSchool: boolean;
  isExternalTransfer: boolean;
  teacherGradesCount: number;
  transferGradesCount: number;
  attendanceCount: number;
  activityScoresCount: number;
  performanceScoresCount: number;
  hasSchoolActivity: boolean;
}

interface MatrixCell {
  academicPeriodId: string;
  numericScore: number | null;
  finalPeriodScore: number | null;
  isQualitative: boolean;
  qualitativeCode: string | null;
  qualitativeLabel: string | null;
  gradeSource: PeriodGradeSourceCode | null;
  transferOriginNote: string | null;
  isRecovered: boolean;
  performanceLevelLabel: string | null;
}

interface MatrixRow {
  index: number;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  areaId: string;
  areaName: string;
  inCurriculum: boolean;
  cells: Record<string, MatrixCell>;
  finalScore: number | null;
  performanceLevel: {
    id: string;
    code: string;
    label: string;
    nationalLevel: string | null;
    isPassing: boolean;
    badgeColorHex: string;
  } | null;
  promotionStatus: string | null;
}

interface MatrixResponse {
  enrollment: {
    id: string;
    enrollmentCode: string;
    status: string;
    academicYearId: string;
    yearCode: number;
    yearName: string;
    campusId: string;
    campusName: string;
    shiftName: string;
    gradeLevelId: string;
    gradeName: string;
    educationLevel: string;
    groupCode: string;
    groupName: string | null;
    groupShortLabel: string;
    groupFullLabel: string;
    isTransferStudent: boolean;
    entryPeriodNumber: number | null;
    transferGradesStatus: TransferGradesStatusCode;
    previousInstitution: string | null;
    observations: string | null;
  };
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
  studentEnrollments: Array<{
    enrollmentId: string;
    enrollmentCode: string;
    status: string;
    yearCode: number;
    label: string;
  }>;
  scale: {
    id: string;
    name: string;
    minScore: number;
    maxScore: number;
    passingScore: number;
    decimalPlaces: number;
    roundingMode: string;
    performanceLevels: Array<{
      id: string;
      nationalLevel: string | null;
      code: string;
      label: string;
      minScore: number;
      maxScore: number;
      isPassing: boolean;
      badgeColorHex: string;
    }>;
  };
  levelEvaluation: {
    evaluationMode: LevelEvaluationModeCode;
    qualitativeScale: QualitativeScaleItem[];
    passingScoreOverride: number | null;
  };
  settings?: {
    allowDirectGradeEditInTransferMatrix: boolean;
    allowEditClosedPeriodGrades: boolean;
  };
  periods: MatrixPeriodItem[];
  rows: MatrixRow[];
}

function roundClientScore(value: number, decimals: number, mode: string): number {
  const factor = Math.pow(10, Math.max(0, Math.min(2, decimals)));
  if (mode === 'TRUNCATE') return Math.trunc(value * factor) / factor;
  if (mode === 'CEIL') return Math.ceil(value * factor - 1e-9) / factor;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function parseNumericInput(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function statusBadgeClasses(status: TransferGradesStatusCode): string {
  if (status === 'COMPLETED') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  }
  if (status === 'PARTIAL') {
    return 'border-amber-200 bg-amber-50 text-amber-800';
  }
  if (status === 'PENDING') {
    return 'border-rose-200 bg-rose-50 text-rose-800';
  }
  return 'border-slate-200 bg-slate-50 text-slate-600';
}

export function TransferGradesManager({
  token,
  canManage = true,
  isSchoolAdmin = false,
  institutionalSettings,
  initialEnrollmentId = null,
  onClearInitialEnrollment,
}: TransferGradesManagerProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<'INBOX' | 'MATRIX'>(
    initialEnrollmentId ? 'MATRIX' : 'INBOX',
  );
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);

  // Filtros de bandeja
  const [filterYearId, setFilterYearId] = useState('');
  const [filterCampusId, setFilterCampusId] = useState('');
  const [filterGradeId, setFilterGradeId] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [inbox, setInbox] = useState<TransferInboxResponse>({
    items: [],
    summary: { total: 0, pending: 0, partial: 0, completed: 0 },
  });
  const [loadingInbox, setLoadingInbox] = useState(false);

  // Buscador libre (permite encontrar estudiantes que se olvidó marcar al inscribir)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchingStudents, setSearchingStudents] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchEnrollmentItem[]>([]);

  // Matriz del estudiante seleccionado
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<string>(
    initialEnrollmentId ?? '',
  );
  const [matrix, setMatrix] = useState<MatrixResponse | null>(null);
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [savingMatrix, setSavingMatrix] = useState(false);

  // Estado editable local de la matriz
  const [periodActiveMap, setPeriodActiveMap] = useState<Record<string, boolean>>({});
  const [previousInstitutionDraft, setPreviousInstitutionDraft] = useState('');
  const [observationsDraft, setObservationsDraft] = useState('');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<Record<string, boolean>>({});
  const [cellDrafts, setCellDrafts] = useState<Record<string, string>>({});
  const [forceDeactivateConfirm, setForceDeactivateConfirm] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoadingWorkspace(true);
    try {
      const ws = await apiFetch<WorkspaceData>('/api/enrollments/transfers/workspace', { token });
      setWorkspace(ws);
      setFilterYearId((prev) => {
        if (prev && ws.academicYears.some((y) => y.id === prev)) return prev;
        const current =
          ws.academicYears.find((y) => y.status === 'VIGENTE') ??
          ws.academicYears.find((y) => y.status === 'INSCRIPCION') ??
          ws.academicYears[0];
        return current?.id ?? '';
      });
    } catch (err) {
      toast.error(
        'No se pudo cargar el módulo de traslados',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, [token, toast]);

  const loadInbox = useCallback(async () => {
    if (!filterYearId) return;
    setLoadingInbox(true);
    try {
      const params = new URLSearchParams();
      params.set('academicYearId', filterYearId);
      if (filterCampusId) params.set('campusId', filterCampusId);
      if (filterGradeId) params.set('gradeLevelId', filterGradeId);
      if (filterStatus && filterStatus !== 'ALL') params.set('transferGradesStatus', filterStatus);
      const data = await apiFetch<TransferInboxResponse>(
        `/api/enrollments/transfers?${params.toString()}`,
        { token },
      );
      setInbox(data);
    } catch (err) {
      toast.error(
        'Error al cargar la bandeja de traslados',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoadingInbox(false);
    }
  }, [token, filterYearId, filterCampusId, filterGradeId, filterStatus, toast]);

  const loadMatrix = useCallback(
    async (enrollmentId: string) => {
      if (!enrollmentId) return;
      setLoadingMatrix(true);
      try {
        const data = await apiFetch<MatrixResponse>(
          `/api/enrollments/transfers/${enrollmentId}/matrix`,
          { token },
        );
        setMatrix(data);
        setSelectedEnrollmentId(data.enrollment.id);

        const nextPeriodActive: Record<string, boolean> = {};
        for (const p of data.periods) {
          nextPeriodActive[p.id] = p.isActiveInSchool;
        }
        setPeriodActiveMap(nextPeriodActive);
        setPreviousInstitutionDraft(data.enrollment.previousInstitution ?? '');
        setObservationsDraft(data.enrollment.observations ?? '');

        const isQual = data.levelEvaluation.evaluationMode === 'QUALITATIVE';
        const drafts: Record<string, string> = {};
        const selectedRows: Record<string, boolean> = {};
        for (const row of data.rows) {
          selectedRows[row.subjectId] = false;
          for (const p of data.periods) {
            const cell = row.cells[p.id];
            const key = `${row.subjectId}::${p.id}`;
            if (isQual) {
              drafts[key] = cell?.qualitativeCode ?? '';
            } else if (cell?.finalPeriodScore !== null && cell?.finalPeriodScore !== undefined) {
              drafts[key] = String(cell.finalPeriodScore);
            } else {
              drafts[key] = '';
            }
          }
        }
        setCellDrafts(drafts);
        setSelectedSubjectIds(selectedRows);
        setForceDeactivateConfirm(false);
      } catch (err) {
        toast.error(
          'No se pudo cargar la matriz de notas del estudiante',
          err instanceof Error ? err.message : '',
        );
      } finally {
        setLoadingMatrix(false);
      }
    },
    [token, toast],
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (filterYearId) {
      void loadInbox();
    }
  }, [filterYearId, loadInbox]);

  useEffect(() => {
    if (initialEnrollmentId) {
      setActiveTab('MATRIX');
      void loadMatrix(initialEnrollmentId);
      onClearInitialEnrollment?.();
    }
  }, [initialEnrollmentId, loadMatrix, onClearInitialEnrollment]);

  async function handleSearchStudents(customQuery?: string) {
    const q = (customQuery ?? searchQuery).trim();
    if (!q) {
      toast.warning('Ingresa un dato para buscar', 'Escribe el documento o nombre del estudiante.');
      return;
    }
    setSearchingStudents(true);
    try {
      const params = new URLSearchParams();
      params.set('search', q);
      if (filterYearId) params.set('academicYearId', filterYearId);
      const list = await apiFetch<SearchEnrollmentItem[]>(
        `/api/enrollments/transfers/search?${params.toString()}`,
        { token },
      );
      setSearchResults(list);
      if (list.length === 0) {
        toast.info('Sin resultados', `No se encontraron matrículas para "${q}".`);
      } else if (list.length === 1) {
        await loadMatrix(list[0].enrollmentId);
      }
    } catch (err) {
      toast.error('Error buscando estudiante', err instanceof Error ? err.message : '');
    } finally {
      setSearchingStudents(false);
    }
  }

  function handleOpenFromInbox(item: TransferInboxItem) {
    setActiveTab('MATRIX');
    setSearchQuery(item.student.documentNumber);
    void loadMatrix(item.enrollmentId);
  }

  function togglePeriodActive(periodId: string, nextChecked: boolean) {
    setPeriodActiveMap((prev) => ({ ...prev, [periodId]: nextChecked }));
    setForceDeactivateConfirm(false);
  }

  function handleCellChange(subjectId: string, periodId: string, value: string) {
    const key = `${subjectId}::${periodId}`;
    setCellDrafts((prev) => ({ ...prev, [key]: value }));
    setSelectedSubjectIds((prev) => ({ ...prev, [subjectId]: true }));
  }

  function toggleAllSubjects(checked: boolean) {
    if (!matrix) return;
    const next: Record<string, boolean> = {};
    for (const r of matrix.rows) {
      next[r.subjectId] = checked;
    }
    setSelectedSubjectIds(next);
  }

  // Periodos que estaban activos en colegio con registros docentes y el usuario está desmarcando
  const deactivationWarnings = useMemo(() => {
    if (!matrix) return [];
    return matrix.periods.filter(
      (p) => p.isActiveInSchool && periodActiveMap[p.id] === false && p.hasSchoolActivity,
    );
  }, [matrix, periodActiveMap]);

  const isQualitativeLevel = matrix?.levelEvaluation.evaluationMode === 'QUALITATIVE';
  const allowDirectEditActive =
    institutionalSettings !== undefined
      ? Boolean(institutionalSettings.allowDirectGradeEditInTransferMatrix && isSchoolAdmin)
      : Boolean(matrix?.settings?.allowDirectGradeEditInTransferMatrix);

  const allSubjectsSelected = useMemo(() => {
    if (!matrix || matrix.rows.length === 0) return false;
    return matrix.rows.every((r) => selectedSubjectIds[r.subjectId]);
  }, [matrix, selectedSubjectIds]);

  const selectedSubjectsCount = useMemo(() => {
    if (!matrix) return 0;
    return matrix.rows.filter((r) => selectedSubjectIds[r.subjectId]).length;
  }, [matrix, selectedSubjectIds]);

  const uncheckedPeriods = useMemo(() => {
    if (!matrix) return [];
    return matrix.periods.filter((p) => periodActiveMap[p.id] === false);
  }, [matrix, periodActiveMap]);

  function computeLiveRowSummary(row: MatrixRow) {
    if (!matrix) return { finalScore: null as number | null, level: null as MatrixRow['performanceLevel'] };
    const weighted: Array<{ score: number; weightPct: number }> = [];
    for (const p of matrix.periods) {
      const isActiveInSchool = periodActiveMap[p.id] !== false;
      const cell = row.cells[p.id];
      const key = `${row.subjectId}::${p.id}`;
      let score: number | null = null;
      if (isActiveInSchool && !allowDirectEditActive) {
        score = cell?.finalPeriodScore ?? null;
      } else if (isQualitativeLevel) {
        const code = (cellDrafts[key] ?? '').trim();
        const found = matrix.levelEvaluation.qualitativeScale.find(
          (q) => q.code.toUpperCase() === code.toUpperCase(),
        );
        score = found ? found.numericEquivalent : null;
      } else {
        score = parseNumericInput(cellDrafts[key] ?? '');
      }
      if (score !== null) {
        weighted.push({ score, weightPct: p.weightPct });
      }
    }
    if (weighted.length === 0) {
      return { finalScore: null, level: null };
    }
    const totalW = weighted.reduce((acc, item) => acc + (item.weightPct > 0 ? item.weightPct : 1), 0);
    const rawAvg =
      totalW > 0
        ? weighted.reduce(
            (acc, item) => acc + item.score * (item.weightPct > 0 ? item.weightPct : 1),
            0,
          ) / totalW
        : weighted.reduce((acc, item) => acc + item.score, 0) / weighted.length;
    const rounded = roundClientScore(rawAvg, matrix.scale.decimalPlaces, matrix.scale.roundingMode);
    const matchedLevel =
      matrix.scale.performanceLevels.find(
        (lvl) => rounded >= lvl.minScore && rounded <= lvl.maxScore,
      ) ?? null;
    return { finalScore: rounded, level: matchedLevel };
  }

  async function handleSaveMatrix() {
    if (!matrix || !canManage) return;
    if (deactivationWarnings.length > 0 && !forceDeactivateConfirm) {
      toast.warning(
        'Confirmación requerida',
        'Uno o más periodos que desmarcaste ya tienen registros docentes. Marca la casilla de confirmación antes de guardar.',
      );
      return;
    }

    const gradesPayload: Array<{
      subjectId: string;
      academicPeriodId: string;
      numericScore?: number | null;
      qualitativeCode?: string | null;
      clearGrade?: boolean;
    }> = [];

    const invalidErrors: string[] = [];

    for (const row of matrix.rows) {
      if (!selectedSubjectIds[row.subjectId]) continue;
      for (const p of matrix.periods) {
        const isActiveInSchool = periodActiveMap[p.id] !== false;
        if (isActiveInSchool && !allowDirectEditActive) continue;

        const key = `${row.subjectId}::${p.id}`;
        const rawVal = (cellDrafts[key] ?? '').trim();
        const prevCell = row.cells[p.id];

        if (!rawVal) {
          if (prevCell?.finalPeriodScore !== null && prevCell?.finalPeriodScore !== undefined) {
            gradesPayload.push({
              subjectId: row.subjectId,
              academicPeriodId: p.id,
              clearGrade: true,
            });
          }
          continue;
        }

        if (isQualitativeLevel) {
          gradesPayload.push({
            subjectId: row.subjectId,
            academicPeriodId: p.id,
            qualitativeCode: rawVal,
          });
        } else {
          const parsed = parseNumericInput(rawVal);
          if (
            parsed === null ||
            parsed < matrix.scale.minScore ||
            parsed > matrix.scale.maxScore
          ) {
            invalidErrors.push(
              `${row.subjectName} (${p.code}): "${rawVal}" fuera de [${matrix.scale.minScore} – ${matrix.scale.maxScore}]`,
            );
            continue;
          }
          gradesPayload.push({
            subjectId: row.subjectId,
            academicPeriodId: p.id,
            numericScore: parsed,
          });
        }
      }
    }

    if (invalidErrors.length > 0) {
      toast.error(
        'Revisa las notas fuera de rango',
        invalidErrors.slice(0, 3).join(' · '),
      );
      return;
    }

    setSavingMatrix(true);
    try {
      const updated = await apiFetch<MatrixResponse>(
        `/api/enrollments/transfers/${matrix.enrollment.id}/matrix`,
        {
          method: 'PUT',
          token,
          body: {
            previousInstitution: previousInstitutionDraft.trim() || null,
            observations: observationsDraft.trim() || null,
            periodParticipations: matrix.periods.map((p) => ({
              academicPeriodId: p.id,
              isActiveInSchool: periodActiveMap[p.id] !== false,
            })),
            forceDeactivateWithTeacherData: forceDeactivateConfirm,
            grades: gradesPayload,
          },
        },
      );
      setMatrix(updated);
      const nextPeriodActive: Record<string, boolean> = {};
      for (const p of updated.periods) nextPeriodActive[p.id] = p.isActiveInSchool;
      setPeriodActiveMap(nextPeriodActive);
      setPreviousInstitutionDraft(updated.enrollment.previousInstitution ?? '');
      setObservationsDraft(updated.enrollment.observations ?? '');
      const isQual = updated.levelEvaluation.evaluationMode === 'QUALITATIVE';
      const nextDrafts: Record<string, string> = {};
      const nextSelected: Record<string, boolean> = {};
      for (const r of updated.rows) {
        nextSelected[r.subjectId] = false;
        for (const p of updated.periods) {
          const c = r.cells[p.id];
          const k = `${r.subjectId}::${p.id}`;
          nextDrafts[k] = isQual
            ? (c?.qualitativeCode ?? '')
            : c?.finalPeriodScore !== null && c?.finalPeriodScore !== undefined
              ? String(c.finalPeriodScore)
              : '';
        }
      }
      setCellDrafts(nextDrafts);
      setSelectedSubjectIds(nextSelected);
      setForceDeactivateConfirm(false);

      toast.success(
        'Periodos y notas actualizados',
        `Se guardó la vigencia por periodo y ${gradesPayload.length} registro(s) de nota homologada para ${updated.student.fullName}.`,
      );
      await loadInbox();
    } catch (err) {
      toast.error('No se pudieron guardar los cambios', err instanceof Error ? err.message : '');
    } finally {
      setSavingMatrix(false);
    }
  }

  const inboxColumns = useMemo<DataTableColumn<TransferInboxItem>[]>(
    () => [
      {
        key: 'student',
        header: 'Estudiante',
        searchValue: (row) => `${row.student.fullName} ${row.student.documentNumber} ${row.enrollmentCode}`,
        exportValue: (row) => `${row.student.fullName} (${row.student.documentType} ${row.student.documentNumber})`,
        render: (row) => (
          <div>
            <p className="font-semibold text-slate-900">{row.student.fullName}</p>
            <p className="text-xs text-slate-500">
              {row.student.documentType} {row.student.documentNumber} · {row.enrollmentCode}
            </p>
          </div>
        ),
      },
      {
        key: 'group',
        header: 'Grado / Grupo',
        searchValue: (row) => `${row.gradeName} ${row.groupLabel} ${row.campusName}`,
        exportValue: (row) => `${row.gradeName} · ${row.groupLabel} (${row.campusName})`,
        render: (row) => (
          <div>
            <p className="font-medium text-slate-800">
              {row.gradeName} · {row.groupLabel}
            </p>
            <p className="text-xs text-slate-500">
              {row.campusName} · {row.shiftName}
            </p>
          </div>
        ),
      },
      {
        key: 'origin',
        header: 'Institución de Procedencia',
        searchValue: (row) => row.previousInstitution ?? '',
        exportValue: (row) => row.previousInstitution ?? 'Sin especificar',
        render: (row) => (
          <div className="max-w-[220px]">
            <p className="truncate text-xs font-medium text-slate-800">
              {row.previousInstitution || 'Sin especificar'}
            </p>
            {row.entryPeriodNumber ? (
              <p className="text-[11px] text-slate-500">
                Ingresa en Periodo {row.entryPeriodNumber}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        key: 'periods',
        header: 'Vigencia por Periodo',
        exportValue: (row) =>
          row.periodsSummary
            .map((p) => `${p.code}:${p.isActiveInSchool ? 'Colegio' : 'Externo'}`)
            .join(' | '),
        render: (row) => (
          <div className="flex flex-wrap gap-1">
            {row.periodsSummary.map((p) => (
              <span
                key={p.academicPeriodId}
                title={
                  p.isActiveInSchool
                    ? `${p.name}: Activo en el colegio (visible en listados)`
                    : `${p.name}: Externo/Traslado (oculto en listados · ${p.gradesCount}/${p.totalSubjects} notas)`
                }
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                  p.isActiveInSchool
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : p.gradesCount > 0
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                {p.code} {p.isActiveInSchool ? '✓' : '✗'}
              </span>
            ))}
          </div>
        ),
      },
      {
        key: 'progress',
        header: 'Homologación',
        exportValue: (row) =>
          `${TRANSFER_GRADES_STATUS_LABELS[row.transferGradesStatus]} (${row.filledExternalCells}/${row.expectedExternalCells})`,
        render: (row) => (
          <div className="space-y-1">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(
                row.transferGradesStatus,
              )}`}
            >
              {TRANSFER_GRADES_STATUS_LABELS[row.transferGradesStatus]}
            </span>
            {row.expectedExternalCells > 0 && (
              <p className="text-[11px] text-slate-500">
                {row.filledExternalCells} / {row.expectedExternalCells} notas cargadas
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'actions',
        header: 'Acción',
        excludeFromExport: true,
        render: (row) => (
          <button
            type="button"
            onClick={() => handleOpenFromInbox(row)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            Gestionar Notas
          </button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  if (loadingWorkspace) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-12 text-sm text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--brand-primary)]" />
        Cargando módulo de traslados y notas por periodo...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <ArrowRightLeft className="h-5 w-5 text-[var(--brand-primary)]" />
            Traslados y Notas por Periodo
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Controla en qué periodos cursa cada estudiante en el colegio y registra las notas
            homologadas de quienes vienen de otra institución. Los estudiantes{' '}
            <strong>sin chequear en un periodo no aparecen</strong> en asistencia, planillas
            docentes ni listados de ese periodo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('MATRIX');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Search className="h-4 w-4" />
            Buscar cualquier estudiante
          </button>
          <button
            type="button"
            onClick={() => {
              void loadInbox();
              if (selectedEnrollmentId) void loadMatrix(selectedEnrollmentId);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
        </div>
      </div>

      {/* Pestañas principales */}
      <FormTabs
        tabs={[
          {
            id: 'INBOX',
            label: 'Bandeja de Traslados',
            icon: ClipboardList,
            badgeCount: inbox.summary.pending + inbox.summary.partial,
          },
          {
            id: 'MATRIX',
            label: 'Periodos y Notas de Transferencia',
            icon: UserCheck,
          },
        ]}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as 'INBOX' | 'MATRIX')}
      />

      {/* PESTAÑA 1: BANDEJA DE TRASLADOS */}
      {activeTab === 'INBOX' && (
        <div className="space-y-4">
          {/* KPIs */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Total en Bandeja
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{inbox.summary.total}</p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                Pendientes de Notas
              </p>
              <p className="mt-1 text-2xl font-bold text-rose-900">{inbox.summary.pending}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                Homologación Parcial
              </p>
              <p className="mt-1 text-2xl font-bold text-amber-900">{inbox.summary.partial}</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                Notas Completas
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-900">{inbox.summary.completed}</p>
            </div>
          </div>

          {/* Filtros */}
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Año Lectivo">
              <SearchableSelect
                value={filterYearId}
                onChange={(e) => setFilterYearId(e.target.value)}
                className={fieldInputClass(false)}
              >
                {(workspace?.academicYears ?? []).map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.yearCode} — {y.name} ({y.status})
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Sede">
              <SearchableSelect
                value={filterCampusId}
                onChange={(e) => setFilterCampusId(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todas las sedes</option>
                {(workspace?.campuses ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Grado">
              <SearchableSelect
                value={filterGradeId}
                onChange={(e) => setFilterGradeId(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="">Todos los grados</option>
                {(workspace?.gradeLevels ?? []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Estado de Homologación">
              <SearchableSelect
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className={fieldInputClass(false)}
              >
                <option value="ALL">Todos</option>
                <option value="PENDING">Pendiente de notas</option>
                <option value="PARTIAL">Homologación parcial</option>
                <option value="COMPLETED">Notas completas</option>
              </SearchableSelect>
            </FormField>
          </div>

          {loadingInbox ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-8 text-xs text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--brand-primary)]" />
              Cargando bandeja de estudiantes trasladados...
            </div>
          ) : (
            <DataTable
              data={inbox.items}
              columns={inboxColumns}
              getRowKey={(r) => r.enrollmentId}
              exportFilename="traslados-notas-periodo"
              title="Estudiantes trasladados o con periodos desmarcados"
              emptyMessage="No hay estudiantes marcados como traslado en el año seleccionado. Puedes marcarlos al inscribir o buscar cualquier estudiante desde la pestaña «Periodos y Notas de Transferencia»."
            />
          )}
        </div>
      )}

      {/* PESTAÑA 2: REGISTRO DE PERIODOS Y NOTAS DE TRANSFERENCIA */}
      {activeTab === 'MATRIX' && (
        <div className="space-y-4">
          {/* Buscador libre + Selector de Matrícula (estilo captura) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <FormField
                  label="Documento o Nombre del Estudiante"
                  hint="Permite buscar cualquier estudiante matriculado, incluso si se olvidó marcarlo como traslado en la inscripción."
                >
                  <div className="flex gap-2">
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSearchStudents();
                        }
                      }}
                      placeholder="Ej. 10642208 o nombre del estudiante..."
                      className={fieldInputClass(false)}
                    />
                    <button
                      type="button"
                      disabled={searchingStudents}
                      onClick={() => void handleSearchStudents()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                    >
                      {searchingStudents ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Search className="h-4 w-4" />
                      )}
                      Buscar
                    </button>
                  </div>
                </FormField>
              </div>

              <div className="lg:col-span-7">
                <FormField label="Matrícula Seleccionada">
                  {matrix && matrix.studentEnrollments.length > 0 && searchResults.length <= 1 ? (
                    <SearchableSelect
                      value={matrix.enrollment.id}
                      onChange={(e) => {
                        if (e.target.value) void loadMatrix(e.target.value);
                      }}
                      className={fieldInputClass(false)}
                    >
                      {matrix.studentEnrollments.map((se) => (
                        <option key={se.enrollmentId} value={se.enrollmentId}>
                          {se.label}
                        </option>
                      ))}
                    </SearchableSelect>
                  ) : (
                    <SearchableSelect
                      value={selectedEnrollmentId}
                      onChange={(e) => {
                        if (e.target.value) void loadMatrix(e.target.value);
                      }}
                      className={fieldInputClass(false)}
                    >
                      <option value="">
                        {searchResults.length > 0
                          ? `Selecciona una matrícula (${searchResults.length} encontradas)...`
                          : 'Busca un estudiante por documento o nombre...'}
                      </option>
                      {searchResults.map((item) => (
                        <option key={item.enrollmentId} value={item.enrollmentId}>
                          {item.student.documentNumber} · {item.student.fullName} —{' '}
                          {item.pickerLabel}
                        </option>
                      ))}
                    </SearchableSelect>
                  )}
                </FormField>
              </div>
            </div>
          </div>

          {loadingMatrix && (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-10 text-sm text-slate-600">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--brand-primary)]" />
              Cargando malla curricular, periodos y calificaciones...
            </div>
          )}

          {!loadingMatrix && !matrix && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-10 text-center">
              <ArrowRightLeft className="mx-auto h-9 w-9 text-slate-400" />
              <p className="mt-2 text-sm font-semibold text-slate-800">
                Selecciona un estudiante desde la Bandeja de Traslados o búscalo arriba
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Podrás ajustar los checkboxes de periodos activos en el colegio y digitar únicamente
                las notas definitivas traídas de la otra institución.
              </p>
            </div>
          )}

          {!loadingMatrix && matrix && (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              {/* Cabecera del expediente (inspirada en tu captura) */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                    {matrix.enrollment.yearCode} · {matrix.enrollment.campusName} ·{' '}
                    {matrix.enrollment.shiftName} · {matrix.enrollment.gradeName} ·{' '}
                    {matrix.enrollment.groupShortLabel}
                  </p>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {matrix.student.documentNumber} — {matrix.student.fullName}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                      {matrix.enrollment.enrollmentCode} · {matrix.enrollment.status}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 font-semibold ${statusBadgeClasses(
                        matrix.enrollment.transferGradesStatus,
                      )}`}
                    >
                      {TRANSFER_GRADES_STATUS_LABELS[matrix.enrollment.transferGradesStatus]}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800">
                    <Info className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                    {isQualitativeLevel
                      ? `MODO CUALITATIVO (${matrix.enrollment.educationLevel})`
                      : `ESCALA: MIN ${matrix.scale.minScore} · MAX ${matrix.scale.maxScore} · APRUEBA ${matrix.scale.passingScore}`}
                  </span>
                  <p className="text-[11px] text-slate-500">
                    {uncheckedPeriods.length > 0
                      ? `Oculto en listados de: ${uncheckedPeriods.map((p) => p.code).join(', ')}`
                      : 'Activo en todos los periodos del colegio'}
                  </p>
                </div>
              </div>

              {/* Institución de procedencia y Observación de matrícula */}
              <div className="grid gap-4 md:grid-cols-12">
                <div className="md:col-span-5">
                  <FormField label="Institución de Procedencia (opcional)">
                    <input
                      value={previousInstitutionDraft}
                      disabled={!canManage}
                      onChange={(e) => setPreviousInstitutionDraft(e.target.value)}
                      placeholder="Nombre del colegio anterior"
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                </div>
                <div className="md:col-span-7">
                  <FormField label="Observación de Matrícula">
                    <input
                      value={observationsDraft}
                      disabled={!canManage}
                      onChange={(e) => setObservationsDraft(e.target.value)}
                      placeholder="Obs. Matrícula: Aquí puede diligenciar alguna observación del traslado o matrícula."
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                </div>
              </div>

              {/* Guía clara del comportamiento de los checkboxes P1..Pn */}
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 text-xs text-indigo-950">
                <Info className="h-4 w-4 shrink-0 text-indigo-600" />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    <strong>Casilla marcada [✓] en P#:</strong> cursa en el colegio (aparece en
                    asistencia, planillas docentes y listados;{' '}
                    {allowDirectEditActive
                      ? 'edición directa habilitada desde Configuración Global'
                      : 'solo lectura aquí — editable si se habilita en Configuración Global → Evaluación 5D'}
                    ).
                  </span>
                  <span>
                    <strong>Casilla desmarcada [ ] en P#:</strong> no cursó aquí (<strong>oculto</strong>{' '}
                    en todos los listados de ese periodo y <strong>habilitado</strong> abajo para
                    digitar nota homologada).
                  </span>
                </div>
              </div>

              {/* Advertencia si se está desmarcando un periodo con datos docentes previos */}
              {deactivationWarnings.length > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="space-y-2">
                      <p className="font-bold">
                        Atención: estás desmarcando periodos que ya tienen registros en el colegio
                      </p>
                      <ul className="list-disc space-y-0.5 pl-4 text-amber-900">
                        {deactivationWarnings.map((p) => (
                          <li key={p.id}>
                            <strong>{p.name}:</strong> {p.teacherGradesCount} nota(s) docente(s),{' '}
                            {p.attendanceCount} registro(s) de asistencia y{' '}
                            {p.activityScoresCount + p.performanceScoresCount} valoración(es)
                            parciales.
                          </li>
                        ))}
                      </ul>
                      <label className="flex items-center gap-2 pt-1 font-semibold text-amber-950">
                        <input
                          type="checkbox"
                          checked={forceDeactivateConfirm}
                          onChange={(e) => setForceDeactivateConfirm(e.target.checked)}
                          className="h-4 w-4"
                        />
                        Confirmo desactivar estos periodos para ocultarlos en asistencia y planillas
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* Grilla de Asignaturas × Periodos */}
              {matrix.periods.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                  El año lectivo {matrix.enrollment.yearCode} aún no tiene periodos académicos
                  generados en <strong>Periodos y Ventanas ABAC</strong>.
                </div>
              ) : matrix.rows.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                  El grado {matrix.enrollment.gradeName} aún no tiene asignaturas asignadas en su{' '}
                  <strong>Malla Curricular</strong> para {matrix.enrollment.yearCode}.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="w-10 px-3 py-3 text-center">
                          <input
                            type="checkbox"
                            title="Seleccionar o deseleccionar todas las asignaturas"
                            checked={allSubjectsSelected}
                            disabled={!canManage}
                            onChange={(e) => toggleAllSubjects(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                        </th>
                        <th className="w-10 px-2 py-3 text-left font-bold text-slate-600">#</th>
                        <th className="px-3 py-3 text-left font-bold text-slate-600">GRADO</th>
                        <th className="min-w-[210px] px-3 py-3 text-left font-bold text-slate-600">
                          ASIGNATURA
                        </th>
                        {matrix.periods.map((p) => {
                          const isChecked = periodActiveMap[p.id] !== false;
                          return (
                            <th
                              key={p.id}
                              className={`min-w-[115px] px-2.5 py-2.5 text-center font-bold ${
                                isChecked
                                  ? 'bg-emerald-50/70 text-emerald-900'
                                  : 'bg-indigo-50/80 text-indigo-900'
                              }`}
                            >
                              <label className="inline-flex cursor-pointer flex-col items-center gap-1">
                                <span className="inline-flex items-center gap-1.5">
                                  <span>{p.code}</span>
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={!canManage}
                                    onChange={(e) => togglePeriodActive(p.id, e.target.checked)}
                                    title={
                                      isChecked
                                        ? `${p.name}: Activo en el colegio. Desmarcar para ocultar en listados y digitar nota de traslado.`
                                        : `${p.name}: Oculto en listados y habilitado para nota homologada. Marcar si cursa en el colegio.`
                                    }
                                    className="h-4 w-4 rounded border-slate-400"
                                  />
                                </span>
                                <span className="text-[10px] font-medium opacity-80">
                                  {isChecked ? 'En colegio' : 'Traslado'}
                                </span>
                              </label>
                            </th>
                          );
                        })}
                        <th className="min-w-[100px] px-3 py-3 text-center font-bold text-slate-600">
                          DEFINITIVA
                        </th>
                        <th className="min-w-[115px] px-3 py-3 text-center font-bold text-slate-600">
                          ESCALA NACIONAL
                        </th>
                        <th className="min-w-[105px] px-3 py-3 text-center font-bold text-slate-600">
                          ESTADO
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {matrix.rows.map((row) => {
                        const rowSelected = Boolean(selectedSubjectIds[row.subjectId]);
                        const live = computeLiveRowSummary(row);
                        const hasTransferCell = matrix.periods.some(
                          (p) => row.cells[p.id]?.gradeSource === 'TRANSFER',
                        );

                        return (
                          <tr
                            key={row.subjectId}
                            className={rowSelected ? 'bg-indigo-50/30' : 'hover:bg-slate-50/60'}
                          >
                            <td className="px-3 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={rowSelected}
                                disabled={!canManage}
                                onChange={(e) =>
                                  setSelectedSubjectIds((prev) => ({
                                    ...prev,
                                    [row.subjectId]: e.target.checked,
                                  }))
                                }
                                className="h-4 w-4 rounded border-slate-300"
                              />
                            </td>
                            <td className="px-2 py-2 font-medium text-slate-500">{row.index}</td>
                            <td className="px-3 py-2 font-medium uppercase text-slate-600">
                              {matrix.enrollment.gradeName}
                            </td>
                            <td className="px-3 py-2">
                              <p className="font-semibold text-slate-900">{row.subjectName}</p>
                              <p className="text-[10px] text-slate-500">{row.areaName}</p>
                            </td>

                            {matrix.periods.map((p) => {
                              const isChecked = periodActiveMap[p.id] !== false;
                              const cell = row.cells[p.id];
                              const key = `${row.subjectId}::${p.id}`;
                              const draftVal = cellDrafts[key] ?? '';
                              const parsed = parseNumericInput(draftVal);
                              const isEditableCell = !isChecked || allowDirectEditActive;
                              const isOutOfRange =
                                isEditableCell &&
                                !isQualitativeLevel &&
                                draftVal.trim().length > 0 &&
                                (parsed === null ||
                                  parsed < matrix.scale.minScore ||
                                  parsed > matrix.scale.maxScore);

                              if (isChecked && !allowDirectEditActive) {
                                return (
                                  <td
                                    key={p.id}
                                    className="bg-slate-50/60 px-2.5 py-2 text-center"
                                    title="Periodo activo en el colegio (se califica en planilla docente; editable aquí solo si activas la opción en Configuración Global → Evaluación 5D)"
                                  >
                                    <div className="inline-flex min-w-[74px] items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-100/90 px-2 py-1.5 text-xs font-semibold text-slate-600">
                                      <Lock className="h-3 w-3 text-slate-400" />
                                      <span>
                                        {isQualitativeLevel
                                          ? (cell?.qualitativeLabel ?? '—')
                                          : cell?.finalPeriodScore !== null &&
                                              cell?.finalPeriodScore !== undefined
                                            ? cell.finalPeriodScore.toFixed(
                                                matrix.scale.decimalPlaces,
                                              )
                                            : '—'}
                                      </span>
                                    </div>
                                  </td>
                                );
                              }

                              return (
                                <td
                                  key={p.id}
                                  className={
                                    isChecked
                                      ? 'bg-emerald-50/25 px-2.5 py-2 text-center'
                                      : 'bg-indigo-50/25 px-2.5 py-2 text-center'
                                  }
                                >
                                  {isQualitativeLevel ? (
                                    <SearchableSelect
                                      value={draftVal}
                                      disabled={!canManage}
                                      onChange={(e) =>
                                        handleCellChange(row.subjectId, p.id, e.target.value)
                                      }
                                      className={`w-full rounded-md border bg-white px-2 py-1.5 text-xs text-slate-900 ${
                                        isChecked ? 'border-emerald-300' : 'border-indigo-300'
                                      }`}
                                    >
                                      <option value="">Sin valoración</option>
                                      {matrix.levelEvaluation.qualitativeScale.map((q) => (
                                        <option key={q.code} value={q.code}>
                                          {q.label}
                                        </option>
                                      ))}
                                    </SearchableSelect>
                                  ) : (
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      disabled={!canManage}
                                      value={draftVal}
                                      onChange={(e) =>
                                        handleCellChange(row.subjectId, p.id, e.target.value)
                                      }
                                      placeholder="—"
                                      className={`w-20 rounded-md border px-2 py-1.5 text-center text-xs font-semibold focus:outline-none focus:ring-2 ${
                                        isOutOfRange
                                          ? 'border-rose-400 bg-rose-50 text-rose-900 focus:ring-rose-200'
                                          : isChecked
                                            ? 'border-emerald-300 bg-white text-slate-900 focus:border-emerald-500 focus:ring-emerald-200'
                                            : 'border-indigo-300 bg-white text-slate-900 focus:border-[var(--brand-primary)] focus:ring-[var(--brand-primary)]/20'
                                      }`}
                                    />
                                  )}
                                </td>
                              );
                            })}

                            {/* Definitiva en vivo */}
                            <td className="px-3 py-2 text-center">
                              <span className="inline-block min-w-[60px] rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-bold text-slate-800">
                                {live.finalScore !== null
                                  ? live.finalScore.toFixed(matrix.scale.decimalPlaces)
                                  : '—'}
                              </span>
                            </td>

                            {/* Escala Nacional en vivo */}
                            <td className="px-3 py-2 text-center">
                              {live.level ? (
                                <span
                                  className="inline-flex rounded-md border px-2.5 py-1 text-[11px] font-bold uppercase"
                                  style={{
                                    borderColor: `${live.level.badgeColorHex}40`,
                                    backgroundColor: `${live.level.badgeColorHex}14`,
                                    color: live.level.badgeColorHex,
                                  }}
                                >
                                  {live.level.label}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            {/* Estado */}
                            <td className="px-3 py-2 text-center">
                              {rowSelected ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                                  Por guardar
                                </span>
                              ) : hasTransferCell ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Homologada
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Barra de acciones inferior */}
              {canManage && matrix.periods.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                  <div className="text-xs text-slate-600">
                    <strong>{selectedSubjectsCount}</strong> asignatura(s) seleccionada(s) para
                    guardar notas ·{' '}
                    <strong>{uncheckedPeriods.length}</strong> periodo(s) desmarcado(s) como
                    traslado/externo.
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingMatrix}
                      onClick={() => void loadMatrix(matrix.enrollment.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Descartar cambios
                    </button>
                    <button
                      type="button"
                      disabled={savingMatrix}
                      onClick={() => void handleSaveMatrix()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
                    >
                      {savingMatrix ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      Guardar Periodos y Notas
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
