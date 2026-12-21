'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  FileText,
  GraduationCap,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  Search,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ENROLLMENT_STATUS_CATALOG,
  getAcademicYearStatusLabel,
  getEnrollmentOriginLabel,
  getStudentConditionFromOrigin,
  resolveAcademicYearStatus,
} from '@cincod/shared-types';
import {
  compareSimatGrades,
  compareSimatGroups,
  compareSimatShifts,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  type InstitutionalSettings,
} from '@cincod/shared-validation';
import type { AdminCampusItem } from '@/components/admin/campuses-manager';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { deriveAcademicCascade } from '@/lib/academic-cascade';
import { apiFetch } from '@/lib/api';
import { EnrollmentSheetPreviewModal } from './enrollment-sheet-preview-modal';
import {
  EMPTY_INLINE_GUARDIAN_DRAFT,
  InlineGuardianPicker,
  toInlineGuardianPayload,
  validateInlineGuardianDraft,
  type InlineGuardianDraft,
} from './inline-guardian-picker';
import { QuickGuardianModal } from './quick-guardian-modal';
import type {
  AcademicGroupItem,
  AcademicYearItem,
  BulkFormalizeResult,
  ContinuityBatchResult,
  ContinuityCandidatesResponse,
  EnrollmentItem,
  EnrollmentStatusCatalogItem,
  GradeLevelItem,
  GuardianItem,
  ShiftItem,
  StudentItem,
  YearEndCandidatesResponse,
  YearEndPromotionBatchResult,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';

const DOC_TYPES = ['RC', 'TI', 'CC', 'CE', 'PPT', 'NES', 'PASAPORTE', 'OTHER'] as const;

const ENROLLMENT_STATUS_BADGE: Record<string, string> = {
  INSCRITO: 'bg-blue-100 text-blue-800',
  MATRICULADO: 'bg-emerald-100 text-emerald-800',
  PROMOVIDO: 'bg-teal-100 text-teal-800',
  REPROBADO: 'bg-rose-100 text-rose-800',
  RETIRADO: 'bg-red-100 text-red-800',
  GRADUADO: 'bg-purple-100 text-purple-800',
  SANCIONADO: 'bg-orange-100 text-orange-800',
  CANCELADO: 'bg-slate-200 text-slate-700',
};

interface InscriptionsManagerProps {
  token: string;
  schoolName?: string;
  campuses: AdminCampusItem[];
  institutionalSettings?: InstitutionalSettings;
  onFormalizeInscription: (inscription: EnrollmentItem) => void;
  onGoToGroupsConfig?: () => void;
}

export function InscriptionsManager({
  token,
  schoolName,
  campuses,
  institutionalSettings,
  onFormalizeInscription,
  onGoToGroupsConfig,
}: InscriptionsManagerProps) {
  const toast = useToast();
  const [view, setView] = useState<'LIST' | 'WIZARD' | 'PROMOTION' | 'YEAR_END'>('LIST');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [years, setYears] = useState<AcademicYearItem[]>([]);
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [grades, setGrades] = useState<GradeLevelItem[]>([]);
  const [groups, setGroups] = useState<AcademicGroupItem[]>([]);
  const [guardians, setGuardians] = useState<GuardianItem[]>([]);
  const [inscriptions, setInscriptions] = useState<EnrollmentItem[]>([]);
  const [statusCatalog, setStatusCatalog] = useState<EnrollmentStatusCatalogItem[]>(() =>
    ENROLLMENT_STATUS_CATALOG.map((s) => ({ ...s, estado: s.isActive ? 'Y' : 'N' })),
  );

  // Filtros en cascada bandeja
  const [yearFilter, setYearFilter] = useState('');
  const [campusFilter, setCampusFilter] = useState('');
  const [shiftFilter, setShiftFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('INSCRITO');
  const [conditionFilter, setConditionFilter] = useState<'' | 'NUEVO' | 'ANTIGUO'>('');
  const [originFilter, setOriginFilter] = useState('');
  const [onlyMissingGuardian, setOnlyMissingGuardian] = useState(false);

  // Matrícula directa 1-clic con permanencia en lista + toggle reversible, masiva por checkboxes y corrección rápida de grupo
  const [formalizingRowId, setFormalizingRowId] = useState<string | null>(null);
  const [sessionEnrolledIds, setSessionEnrolledIds] = useState<string[]>([]);
  const [selectedInscriptionIds, setSelectedInscriptionIds] = useState<string[]>([]);
  const [bulkFormalizing, setBulkFormalizing] = useState(false);
  const [lastBulkResult, setLastBulkResult] = useState<BulkFormalizeResult | null>(null);
  const [recentlyFormalized, setRecentlyFormalized] = useState<EnrollmentItem | null>(null);
  const [previewSheetItem, setPreviewSheetItem] = useState<EnrollmentItem | null>(null);
  const [quickGuardianTarget, setQuickGuardianTarget] = useState<EnrollmentItem | null>(null);
  const [fixGroupTarget, setFixGroupTarget] = useState<EnrollmentItem | null>(null);
  const [fixGroupForm, setFixGroupForm] = useState({
    campusId: '',
    shiftId: '',
    gradeLevelId: '',
    academicGroupId: '',
  });
  const [fixAllowGradeChange, setFixAllowGradeChange] = useState(false);
  const [fixingGroup, setFixingGroup] = useState(false);

  // Pestaña Promoción Año Anterior (siempre registra como INSCRITO / Antiguo)
  const [promoSourceYearId, setPromoSourceYearId] = useState('');
  const [promoTargetYearId, setPromoTargetYearId] = useState('');
  const [promoCampusFilter, setPromoCampusFilter] = useState('');
  const [promoShiftFilter, setPromoShiftFilter] = useState('');
  const [promoGradeFilter, setPromoGradeFilter] = useState('');
  const [promoGroupFilter, setPromoGroupFilter] = useState('');
  const [promoStatusFilter, setPromoStatusFilter] = useState<'ALL' | 'PROMOVIDO' | 'REPROBADO' | 'MATRICULADO'>('ALL');
  const [promoIncludeEnrolled, setPromoIncludeEnrolled] = useState(false);
  const [promoSearch, setPromoSearch] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoData, setPromoData] = useState<ContinuityCandidatesResponse | null>(null);
  const [promoSelectedIds, setPromoSelectedIds] = useState<string[]>([]);
  const [promoGroupOverrides, setPromoGroupOverrides] = useState<Record<string, string>>({});
  const [promoBulkTargetGroupId, setPromoBulkTargetGroupId] = useState('');
  const [promoSubmitting, setPromoSubmitting] = useState(false);
  const [lastPromoResult, setLastPromoResult] = useState<ContinuityBatchResult | null>(null);

  // Pestaña Cierre / Promoción Académica Masiva del Año Vigente
  const [yearEndYearId, setYearEndYearId] = useState('');
  const [yearEndCampusFilter, setYearEndCampusFilter] = useState('');
  const [yearEndShiftFilter, setYearEndShiftFilter] = useState('');
  const [yearEndGradeFilter, setYearEndGradeFilter] = useState('');
  const [yearEndGroupFilter, setYearEndGroupFilter] = useState('');
  const [yearEndStatusFilter, setYearEndStatusFilter] = useState<'MATRICULADO' | 'ALL'>('MATRICULADO');
  const [yearEndSearch, setYearEndSearch] = useState('');
  const [yearEndLoading, setYearEndLoading] = useState(false);
  const [yearEndData, setYearEndData] = useState<YearEndCandidatesResponse | null>(null);
  const [yearEndSelectedIds, setYearEndSelectedIds] = useState<string[]>([]);
  const [yearEndStatusOverrides, setYearEndStatusOverrides] = useState<
    Record<string, 'PROMOVIDO' | 'REPROBADO' | 'GRADUADO'>
  >({});
  const [yearEndSubmitting, setYearEndSubmitting] = useState(false);
  const [lastYearEndResult, setLastYearEndResult] = useState<YearEndPromotionBatchResult | null>(null);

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
      const [yList, sList, gList, grpList, grdList, insList, statusList] = await Promise.all([
        apiFetch<AcademicYearItem[]>('/api/academic/years', { token }),
        apiFetch<ShiftItem[]>('/api/academic/shifts?onlyActive=true', { token }),
        apiFetch<GradeLevelItem[]>('/api/academic/grades?onlyActive=true', { token }),
        apiFetch<AcademicGroupItem[]>('/api/academic/groups?onlyActive=true', { token }),
        apiFetch<GuardianItem[]>('/api/guardians', { token }),
        apiFetch<EnrollmentItem[]>('/api/admissions/inscriptions?status=ALL', { token }),
        apiFetch<EnrollmentStatusCatalogItem[]>('/api/enrollments/statuses', { token }).catch(
          (): EnrollmentStatusCatalogItem[] =>
            ENROLLMENT_STATUS_CATALOG.map((s) => ({
              ...s,
              estado: (s.isActive ? 'Y' : 'N') as 'Y' | 'N',
            })),
        ),
      ]);
      setYears(yList);
      setShifts([...sList].sort(compareSimatShifts));
      setGrades([...gList].sort(compareSimatGrades));
      setGroups([...grpList].sort(compareSimatGroups));
      setGuardians(grdList);
      setInscriptions(insList);
      setStatusCatalog(statusList);
      setSessionEnrolledIds([]);

      const inscriptionYear = yList.find((y) => resolveAcademicYearStatus(y) === 'INSCRIPCION') ?? null;
      const currentYear = yList.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE') ?? null;
      const targetInsYear = inscriptionYear ?? currentYear ?? null;
      if (targetInsYear) {
        setYearFilter(targetInsYear.id);
      }
      const sortedYearsDesc = [...yList].sort((a, b) => b.yearCode - a.yearCode);
      const defaultTarget = targetInsYear ?? sortedYearsDesc.find((y) => !y.isClosed) ?? sortedYearsDesc[0];
      const defaultSource =
        (inscriptionYear && currentYear ? currentYear : null) ??
        sortedYearsDesc.find((y) => defaultTarget && y.yearCode < defaultTarget.yearCode) ??
        sortedYearsDesc.find((y) => y.id !== defaultTarget?.id);
      if (defaultTarget) {
        setPromoTargetYearId(defaultTarget.id);
      }
      if (defaultSource) {
        setPromoSourceYearId((prev) =>
          prev && prev !== defaultTarget?.id ? prev : defaultSource.id,
        );
      }
      if (currentYear) {
        setYearEndYearId((prev) => prev || currentYear.id);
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
    const allowedYear =
      years.find((y) => resolveAcademicYearStatus(y) === 'INSCRIPCION') ??
      years.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE');
    const initialYearId = allowedYear?.id ?? '';
    const cascadeInit = deriveAcademicCascade(
      groups,
      { academicYearId: initialYearId },
      { onlyActive: true },
    );
    const validCampusId =
      campusFilter && cascadeInit.campuses.some((c) => c.id === campusFilter)
        ? campusFilter
        : cascadeInit.campuses[0]?.id ?? '';
    const cascadeAfterCampus = deriveAcademicCascade(
      groups,
      { academicYearId: initialYearId, campusId: validCampusId },
      { onlyActive: true },
    );
    const validShiftId =
      shiftFilter && cascadeAfterCampus.shifts.some((s) => s.id === shiftFilter)
        ? shiftFilter
        : cascadeAfterCampus.shifts[0]?.id ?? '';
    const cascadeAfterShift = deriveAcademicCascade(
      groups,
      { academicYearId: initialYearId, campusId: validCampusId, shiftId: validShiftId },
      { onlyActive: true },
    );
    const validGradeId =
      gradeFilter && cascadeAfterShift.grades.some((g) => g.id === gradeFilter)
        ? gradeFilter
        : cascadeAfterShift.grades[0]?.id ?? '';

    setOfferForm({
      academicYearId: initialYearId,
      campusId: validCampusId,
      shiftId: validShiftId,
      gradeLevelId: validGradeId,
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
      setSelectedInscriptionIds((prev) => prev.filter((id) => id !== ins.id));
      await loadAll();
    } catch (err) {
      toast.error('No se pudo anular la inscripción', err instanceof Error ? err.message : '');
    }
  }

  // Limpia la retención temporal de matriculados en 1 clic cuando cambian filtros
  function clearSessionEnrolledFromList() {
    if (sessionEnrolledIds.length === 0) return;
    setSessionEnrolledIds([]);
  }

  // Matrícula directa 1-clic (mantiene al estudiante visible en la lista; volver a dar clic lo devuelve a INSCRITO)
  async function handleToggleEnrollRow(ins: EnrollmentItem) {
    const isAlreadyEnrolled = ins.status === 'MATRICULADO';

    if (!isAlreadyEnrolled && ins.canFormalize === false) {
      toast.warning(
        'Soluciona los requisitos antes de matricular',
        ins.formalizeBlockReason ?? 'Verifica que el inscrito tenga un grupo activo asignado.',
      );
      return;
    }

    setFormalizingRowId(ins.id);
    try {
      if (isAlreadyEnrolled) {
        const reverted = await apiFetch<{ enrollmentCode?: string }>(`/api/enrollments/${ins.id}`, {
          method: 'PATCH',
          token,
          body: { status: 'INSCRITO' },
        });
        const nextCode = reverted?.enrollmentCode || ins.enrollmentCode;
        setInscriptions((prev) =>
          prev.map((item) =>
            item.id === ins.id
              ? {
                  ...item,
                  enrollmentCode: nextCode,
                  status: 'INSCRITO',
                  academicGroup: {
                    ...item.academicGroup,
                    enrolledCount: Math.max(0, item.academicGroup.enrolledCount - 1),
                  },
                }
              : item,
          ),
        );
        setGroups((prev) =>
          prev.map((g) =>
            g.id === ins.academicGroupId
              ? {
                  ...g,
                  enrolledCount: Math.max(0, g.enrolledCount - 1),
                  availableSeats: Math.max(0, g.maxCapacity - Math.max(0, g.enrolledCount - 1)),
                }
              : g,
          ),
        );
        setSessionEnrolledIds((prev) => prev.filter((id) => id !== ins.id));
        setRecentlyFormalized((prev) => (prev?.id === ins.id ? null : prev));
        toast.info(
          'Devuelto a INSCRITO',
          `${ins.student.fullName} regresó a estado INSCRITO (${nextCode}) y se liberó el cupo.`,
        );
      } else {
        const formalized = await apiFetch<{ enrollmentCode?: string }>(
          `/api/enrollments/${ins.id}/formalize`,
          {
            method: 'POST',
            token,
            body: {},
          },
        );
        const nextCode = formalized?.enrollmentCode || ins.enrollmentCode;
        const enrolledSnapshot: EnrollmentItem = {
          ...ins,
          enrollmentCode: nextCode,
          status: 'MATRICULADO',
          enrolledAt: new Date().toISOString(),
          academicGroup: {
            ...ins.academicGroup,
            enrolledCount: ins.academicGroup.enrolledCount + 1,
          },
        };
        setInscriptions((prev) =>
          prev.map((item) => (item.id === ins.id ? enrolledSnapshot : item)),
        );
        setGroups((prev) =>
          prev.map((g) =>
            g.id === ins.academicGroupId
              ? {
                  ...g,
                  enrolledCount: g.enrolledCount + 1,
                  availableSeats: Math.max(0, g.maxCapacity - (g.enrolledCount + 1)),
                }
              : g,
          ),
        );
        setSessionEnrolledIds((prev) => (prev.includes(ins.id) ? prev : [...prev, ins.id]));
        setRecentlyFormalized(enrolledSnapshot);
        setSelectedInscriptionIds((prev) => prev.filter((id) => id !== ins.id));
        toast.success(
          'Estudiante matriculado',
          `${ins.student.fullName} pasó a MATRICULADO (${nextCode}) en ${formatAcademicGroupLabel(ins.academicGroup)}. Puedes dar clic nuevamente para revertirlo a INSCRITO.`,
        );
      }
    } catch (err) {
      toast.error(
        isAlreadyEnrolled ? 'No se pudo devolver a INSCRITO' : 'No se pudo matricular',
        err instanceof Error ? err.message : 'Verifica el grupo asignado y los requisitos.',
      );
    } finally {
      setFormalizingRowId(null);
    }
  }

  async function handleBulkFormalizeSelected() {
    if (activeSelectedIds.length === 0) return;
    setBulkFormalizing(true);
    setLastBulkResult(null);
    try {
      const res = await apiFetch<BulkFormalizeResult>('/api/enrollments/bulk-formalize', {
        method: 'POST',
        token,
        body: { enrollmentIds: activeSelectedIds },
      });
      setLastBulkResult(res);
      setSelectedInscriptionIds([]);
      setSessionEnrolledIds([]);
      if (res.formalizedCount > 0 && res.skippedCount === 0) {
        toast.success(
          'Matrícula masiva completada',
          `${res.formalizedCount} estudiante(s) matriculados automáticamente.`,
        );
      } else if (res.formalizedCount > 0) {
        toast.warning(
          'Matrícula masiva parcial',
          `${res.formalizedCount} matriculado(s) · ${res.skippedCount} omitido(s). Revisa el detalle.`,
        );
      } else {
        toast.error(
          'No se pudo matricular ningún registro',
          res.skipped[0]?.reason ?? 'Verifica cupos, grupos activos y requisitos obligatorios.',
        );
      }
      await loadAll();
    } catch (err) {
      toast.error('Error en matrícula masiva', err instanceof Error ? err.message : '');
    } finally {
      setBulkFormalizing(false);
    }
  }

  function openFixGroupModal(ins: EnrollmentItem) {
    const cascadeInit = deriveAcademicCascade(
      groups,
      { academicYearId: ins.academicYearId },
      { onlyActive: true },
    );
    const campusId = cascadeInit.campuses.some((c) => c.id === ins.academicGroup.campus.id)
      ? ins.academicGroup.campus.id
      : cascadeInit.campuses[0]?.id ?? '';
    const afterCampus = deriveAcademicCascade(
      groups,
      { academicYearId: ins.academicYearId, campusId },
      { onlyActive: true },
    );
    const shiftId = afterCampus.shifts.some((s) => s.id === ins.academicGroup.shift.id)
      ? ins.academicGroup.shift.id
      : afterCampus.shifts[0]?.id ?? '';
    const afterShift = deriveAcademicCascade(
      groups,
      { academicYearId: ins.academicYearId, campusId, shiftId },
      { onlyActive: true },
    );
    const gradeLevelId = afterShift.grades.some((g) => g.id === ins.academicGroup.gradeLevel.id)
      ? ins.academicGroup.gradeLevel.id
      : afterShift.grades[0]?.id ?? '';
    const afterGrade = deriveAcademicCascade(
      groups,
      { academicYearId: ins.academicYearId, campusId, shiftId, gradeLevelId },
      { onlyActive: true },
    );
    const academicGroupId = afterGrade.groups.some((g) => g.id === ins.academicGroupId)
      ? ins.academicGroupId
      : afterGrade.groups[0]?.id ?? '';

    setFixGroupTarget(ins);
    setFixAllowGradeChange(false);
    setFixGroupForm({ campusId, shiftId, gradeLevelId, academicGroupId });
  }

  async function handleSaveFixedGroup() {
    if (!fixGroupTarget || !fixGroupForm.academicGroupId) {
      toast.warning('Selecciona un grupo activo', 'Debes elegir un grupo académico activo para guardar.');
      return;
    }
    setFixingGroup(true);
    try {
      await apiFetch(`/api/admissions/inscriptions/${fixGroupTarget.id}/group`, {
        method: 'PATCH',
        token,
        body: {
          academicGroupId: fixGroupForm.academicGroupId,
          allowGradeChange: fixAllowGradeChange,
        },
      });
      toast.success(
        'Grupo actualizado en la inscripción',
        `${fixGroupTarget.student.fullName} quedó listo para matricular en 1 clic.`,
      );
      setFixGroupTarget(null);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo actualizar el grupo', err instanceof Error ? err.message : '');
    } finally {
      setFixingGroup(false);
    }
  }

  // Cargar candidatos de Promoción Año Anterior (siempre registra como INSCRITO / Antiguo)
  const loadContinuityCandidates = useCallback(async () => {
    if (!promoSourceYearId || !promoTargetYearId || promoSourceYearId === promoTargetYearId) {
      setPromoData(null);
      return;
    }
    setPromoLoading(true);
    try {
      const qs = new URLSearchParams({
        sourceAcademicYearId: promoSourceYearId,
        targetAcademicYearId: promoTargetYearId,
      });
      if (promoCampusFilter) qs.set('campusId', promoCampusFilter);
      if (promoShiftFilter) qs.set('shiftId', promoShiftFilter);
      if (promoGradeFilter) qs.set('gradeLevelId', promoGradeFilter);
      if (promoGroupFilter) qs.set('academicGroupId', promoGroupFilter);
      if (promoStatusFilter !== 'ALL') qs.set('sourceStatus', promoStatusFilter);
      if (promoIncludeEnrolled) qs.set('includeEnrolled', 'true');
      if (promoSearch.trim()) qs.set('search', promoSearch.trim());

      const res = await apiFetch<ContinuityCandidatesResponse>(
        `/api/enrollments/continuity-candidates?${qs.toString()}`,
        { token },
      );
      setPromoData(res);
      const defaults: Record<string, string> = {};
      for (const c of res.candidates) {
        if (c.suggestedTargetGroupId) defaults[c.sourceEnrollmentId] = c.suggestedTargetGroupId;
      }
      setPromoGroupOverrides(defaults);
      setPromoSelectedIds([]);
      setPromoBulkTargetGroupId('');
    } catch (err) {
      toast.error(
        'Error consultando promovidos/repitentes',
        err instanceof Error ? err.message : '',
      );
      setPromoData(null);
    } finally {
      setPromoLoading(false);
    }
  }, [
    token,
    promoSourceYearId,
    promoTargetYearId,
    promoCampusFilter,
    promoShiftFilter,
    promoGradeFilter,
    promoGroupFilter,
    promoStatusFilter,
    promoIncludeEnrolled,
    promoSearch,
    toast,
  ]);

  useEffect(() => {
    if (view === 'PROMOTION') {
      void loadContinuityCandidates();
    }
  }, [view, loadContinuityCandidates]);

  // Cargar candidatos de Cierre / Promoción Académica Masiva del Año Vigente
  const loadYearEndCandidates = useCallback(async () => {
    if (!yearEndYearId) {
      setYearEndData(null);
      return;
    }
    setYearEndLoading(true);
    try {
      const qs = new URLSearchParams({ academicYearId: yearEndYearId });
      if (yearEndCampusFilter) qs.set('campusId', yearEndCampusFilter);
      if (yearEndShiftFilter) qs.set('shiftId', yearEndShiftFilter);
      if (yearEndGradeFilter) qs.set('gradeLevelId', yearEndGradeFilter);
      if (yearEndGroupFilter) qs.set('academicGroupId', yearEndGroupFilter);
      if (yearEndStatusFilter) qs.set('statusFilter', yearEndStatusFilter);
      if (yearEndSearch.trim()) qs.set('search', yearEndSearch.trim());

      const res = await apiFetch<YearEndCandidatesResponse>(
        `/api/enrollments/year-end-candidates?${qs.toString()}`,
        { token },
      );
      setYearEndData(res);
      const defaults: Record<string, 'PROMOVIDO' | 'REPROBADO' | 'GRADUADO'> = {};
      for (const c of res.candidates) {
        defaults[c.enrollmentId] = c.suggestedStatus;
      }
      setYearEndStatusOverrides(defaults);
      setYearEndSelectedIds([]);
    } catch (err) {
      toast.error('Error consultando cierre académico', err instanceof Error ? err.message : '');
      setYearEndData(null);
    } finally {
      setYearEndLoading(false);
    }
  }, [
    token,
    yearEndYearId,
    yearEndCampusFilter,
    yearEndShiftFilter,
    yearEndGradeFilter,
    yearEndGroupFilter,
    yearEndStatusFilter,
    yearEndSearch,
    toast,
  ]);

  useEffect(() => {
    if (view === 'YEAR_END') {
      void loadYearEndCandidates();
    }
  }, [view, loadYearEndCandidates]);

  async function handleSubmitYearEndBatch() {
    if (!yearEndData || yearEndSelectedIds.length === 0) return;
    const items = yearEndSelectedIds
      .map((id) => ({
        enrollmentId: id,
        targetStatus: yearEndStatusOverrides[id] ?? 'PROMOVIDO',
      }))
      .filter((i) => Boolean(i.targetStatus));

    if (items.length === 0) return;
    setYearEndSubmitting(true);
    setLastYearEndResult(null);
    try {
      const res = await apiFetch<YearEndPromotionBatchResult>('/api/enrollments/year-end-promotion', {
        method: 'POST',
        token,
        body: { academicYearId: yearEndYearId, items },
      });
      setLastYearEndResult(res);
      if (res.updatedCount > 0) {
        toast.success(
          'Cierre / Promoción aplicado',
          `${res.updatedCount} estudiante(s) actualizados (${res.countsByStatus.PROMOVIDO} promovidos · ${res.countsByStatus.REPROBADO} reprobados · ${res.countsByStatus.GRADUADO} graduados).`,
        );
      } else {
        toast.warning('Sin cambios aplicados', res.skipped[0]?.reason ?? 'Revisa las observaciones.');
      }
      await Promise.all([loadAll(), loadYearEndCandidates()]);
    } catch (err) {
      toast.error('No se pudo aplicar el cierre masivo', err instanceof Error ? err.message : '');
    } finally {
      setYearEndSubmitting(false);
    }
  }

  async function handleSubmitContinuityBatch() {
    if (!promoData || promoSelectedIds.length === 0) return;
    const items = promoSelectedIds
      .map((srcId) => ({
        sourceEnrollmentId: srcId,
        targetAcademicGroupId: promoGroupOverrides[srcId] ?? '',
      }))
      .filter((i) => Boolean(i.targetAcademicGroupId));

    if (items.length === 0) {
      toast.warning(
        'Sin grupos destino asignados',
        'Verifica que los candidatos seleccionados tengan un grupo destino activo en el año lectivo destino.',
      );
      return;
    }

    setPromoSubmitting(true);
    setLastPromoResult(null);
    try {
      const res = await apiFetch<ContinuityBatchResult>('/api/enrollments/continuity-batch', {
        method: 'POST',
        token,
        body: {
          sourceAcademicYearId: promoSourceYearId,
          targetAcademicYearId: promoTargetYearId,
          allowEnrolledPrePromotion: promoIncludeEnrolled,
          items,
        },
      });
      setLastPromoResult(res);
      if (res.createdCount > 0) {
        toast.success(
          'Inscritos (Antiguos) registrados',
          `${res.createdCount} estudiante(s) pasaron al listado de inscritos para el año ${promoData.targetYear.yearCode}.`,
        );
      } else {
        toast.warning(
          'Ningún registro creado',
          res.skipped[0]?.reason ?? 'Revisa las observaciones del lote.',
        );
      }
      await Promise.all([loadAll(), loadContinuityCandidates()]);
    } catch (err) {
      toast.error('Error registrando continuidad', err instanceof Error ? err.message : '');
    } finally {
      setPromoSubmitting(false);
    }
  }

  // Cascada dependiente para Bandeja de Inscritos (Año => Sede => Jornada => Grado => Grupo)
  const listCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: yearFilter,
          campusId: campusFilter,
          shiftId: shiftFilter,
          gradeLevelId: gradeFilter,
        },
        { onlyActive: true },
      ),
    [groups, yearFilter, campusFilter, shiftFilter, gradeFilter],
  );

  // Cascada dependiente para Paso 1 del Wizard (Año => Sede => Jornada => Grado => Grupo)
  const wizardCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: offerForm.academicYearId,
          campusId: offerForm.campusId,
          shiftId: offerForm.shiftId,
          gradeLevelId: offerForm.gradeLevelId,
        },
        { onlyActive: true },
      ),
    [groups, offerForm.academicYearId, offerForm.campusId, offerForm.shiftId, offerForm.gradeLevelId],
  );

  const wizardMatchingGroups = wizardCascade.groups;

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

  const matchedExistingInTargetYear = useMemo(() => {
    if (!matchedStudent || !offerForm.academicYearId) return null;
    return (
      matchedStudent.enrollments?.find((e) => e.academicYear.id === offerForm.academicYearId) ?? null
    );
  }, [matchedStudent, offerForm.academicYearId]);

  function goToStep3() {
    if (matchedExistingInTargetYear) {
      toast.warning(
        'Estudiante ya registrado en este año',
        `${matchedStudent?.fullName ?? 'El estudiante'} ya tiene registro ${matchedExistingInTargetYear.enrollmentCode} (${matchedExistingInTargetYear.status}) en ${matchedExistingInTargetYear.academicYear.yearCode}.`,
      );
      return;
    }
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

  async function handleQuickEnrollMatchedInscription() {
    if (!matchedExistingInTargetYear || matchedExistingInTargetYear.status !== 'INSCRITO') return;
    setSaving(true);
    try {
      const formalized = await apiFetch<{ enrollmentCode?: string }>(
        `/api/enrollments/${matchedExistingInTargetYear.id}/formalize`,
        { method: 'POST', token, body: {} },
      );
      toast.success(
        'Inscripción existente matriculada',
        `${matchedStudent?.fullName ?? 'Estudiante'} pasó a MATRICULADO (${formalized?.enrollmentCode ?? matchedExistingInTargetYear.enrollmentCode}).`,
      );
      await loadAll();
      setStatusFilter('MATRICULADO');
      setView('LIST');
    } catch (err) {
      toast.error('No se pudo matricular la inscripción existente', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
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
      setStatusFilter((prev) => (prev === '' || prev === 'INSCRITO' ? prev : 'INSCRITO'));
      setView('LIST');
    } catch (err) {
      toast.error('No se pudo registrar la inscripción', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  const activeInscriptionYear = useMemo(
    () => years.find((y) => resolveAcademicYearStatus(y) === 'INSCRIPCION') ?? null,
    [years],
  );
  const currentActiveYear = useMemo(
    () => years.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE') ?? null,
    [years],
  );
  // Regla de Inscripciones: SOLO el año marcado como INSCRIPCION, o si no existe, el VIGENTE (nunca FINALIZADO)
  const inscriptionAllowedYears = useMemo(() => {
    if (activeInscriptionYear) return [activeInscriptionYear];
    return currentActiveYear ? [currentActiveYear] : [];
  }, [activeInscriptionYear, currentActiveYear]);

  // Filtrado de bandeja (siempre restringido a años permitidos en Inscripción, nunca FINALIZADO)
  const allowedInscriptionYearIds = useMemo(
    () => new Set(inscriptionAllowedYears.map((y) => y.id)),
    [inscriptionAllowedYears],
  );

  const sessionEnrolledSet = useMemo(() => new Set(sessionEnrolledIds), [sessionEnrolledIds]);

  const baseFilteredWithoutStatus = inscriptions.filter((ins) => {
    if (allowedInscriptionYearIds.size > 0 && !allowedInscriptionYearIds.has(ins.academicYearId)) {
      return false;
    }
    if (yearFilter && ins.academicYearId !== yearFilter) return false;
    if (campusFilter && ins.academicGroup.campus.id !== campusFilter) return false;
    if (shiftFilter && ins.academicGroup.shift.id !== shiftFilter) return false;
    if (gradeFilter && ins.academicGroup.gradeLevel.id !== gradeFilter) return false;
    if (groupFilter && ins.academicGroupId !== groupFilter) return false;
    const cond =
      ins.studentCondition ??
      getStudentConditionFromOrigin(ins.originType, Boolean(ins.previousEnrollmentId));
    if (conditionFilter && cond !== conditionFilter) return false;
    if (originFilter && (ins.originType ?? 'NEW_ADMISSION') !== originFilter) return false;
    if (onlyMissingGuardian && !ins.missingGuardianWarning) return false;
    return true;
  });

  const statusCountsByCode = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of baseFilteredWithoutStatus) {
      counts[row.status] = (counts[row.status] ?? 0) + 1;
    }
    return counts;
  }, [baseFilteredWithoutStatus]);

  const filteredInscriptions = baseFilteredWithoutStatus.filter((ins) => {
    if (!statusFilter) return true;
    if (ins.status === statusFilter) return true;
    if (statusFilter === 'INSCRITO' && sessionEnrolledSet.has(ins.id)) return true;
    return false;
  });

  const readyToFormalizeVisible = filteredInscriptions.filter(
    (i) => i.status === 'INSCRITO' && i.canFormalize !== false,
  );
  const pendingInscriptionsCount = baseFilteredWithoutStatus.filter(
    (i) => i.status === 'INSCRITO',
  ).length;
  const readyVisibleIdSet = new Set(readyToFormalizeVisible.map((i) => i.id));
  const activeSelectedIds = selectedInscriptionIds.filter((id) => readyVisibleIdSet.has(id));
  const allReadySelected =
    readyToFormalizeVisible.length > 0 && activeSelectedIds.length === readyToFormalizeVisible.length;

  const missingGuardianTotal = filteredInscriptions.filter((i) => i.missingGuardianWarning).length;
  const newCountVisible = filteredInscriptions.filter(
    (i) =>
      (i.studentCondition ??
        getStudentConditionFromOrigin(i.originType, Boolean(i.previousEnrollmentId))) === 'NUEVO',
  ).length;
  const oldCountVisible = filteredInscriptions.length - newCountVisible;
  const activeStatusMeta = statusCatalog.find((s) => s.code === statusFilter) ?? null;

  const fixGroupCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: fixGroupTarget?.academicYearId ?? '',
          campusId: fixGroupForm.campusId,
          shiftId: fixGroupForm.shiftId,
          gradeLevelId: fixGroupForm.gradeLevelId,
        },
        { onlyActive: true },
      ),
    [groups, fixGroupTarget, fixGroupForm.campusId, fixGroupForm.shiftId, fixGroupForm.gradeLevelId],
  );

  const promoSourceCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: promoSourceYearId,
          campusId: promoCampusFilter,
          shiftId: promoShiftFilter,
          gradeLevelId: promoGradeFilter,
        },
        { onlyActive: true },
      ),
    [groups, promoSourceYearId, promoCampusFilter, promoShiftFilter, promoGradeFilter],
  );

  const yearEndCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: yearEndYearId,
          campusId: yearEndCampusFilter,
          shiftId: yearEndShiftFilter,
          gradeLevelId: yearEndGradeFilter,
        },
        { onlyActive: true },
      ),
    [groups, yearEndYearId, yearEndCampusFilter, yearEndShiftFilter, yearEndGradeFilter],
  );

  const readyPromoCandidates = (promoData?.candidates ?? []).filter(
    (c) => c.canRegister && Boolean(promoGroupOverrides[c.sourceEnrollmentId]),
  );
  const readyPromoIdSet = new Set(readyPromoCandidates.map((c) => c.sourceEnrollmentId));
  const activePromoSelectedIds = promoSelectedIds.filter((id) => readyPromoIdSet.has(id));
  const allPromoSelected =
    readyPromoCandidates.length > 0 && activePromoSelectedIds.length === readyPromoCandidates.length;

  // Para asignación masiva de grupo destino en Promoción: detecta si los seleccionados comparten 1 único grado destino
  const selectedPromoTargetGradeInfo = useMemo(() => {
    const selectedItems = (promoData?.candidates ?? []).filter((c) =>
      activePromoSelectedIds.includes(c.sourceEnrollmentId),
    );
    const gradeIds = Array.from(
      new Set(selectedItems.map((c) => c.targetGrade?.id).filter((id): id is string => Boolean(id))),
    );
    if (gradeIds.length !== 1) return null;
    const gradeId = gradeIds[0];
    const gradeName =
      selectedItems.find((c) => c.targetGrade?.id === gradeId)?.targetGrade?.name ?? '';
    const options = promoData?.targetGroupsByGrade[gradeId] ?? [];
    return { gradeId, gradeName, options };
  }, [promoData, activePromoSelectedIds]);

  const promoSourceYearObj = useMemo(
    () => years.find((y) => y.id === promoSourceYearId) ?? null,
    [years, promoSourceYearId],
  );
  const promoSourceIsOpen = Boolean(
    promoSourceYearObj && resolveAcademicYearStatus(promoSourceYearObj) !== 'FINALIZADO',
  );

  const activeGroupsCountForYearFilter = useMemo(
    () => (yearFilter ? groups.filter((g) => g.academicYearId === yearFilter).length : 0),
    [groups, yearFilter],
  );
  const activeGroupsCountForPromoTarget = useMemo(
    () =>
      promoTargetYearId ? groups.filter((g) => g.academicYearId === promoTargetYearId).length : 0,
    [groups, promoTargetYearId],
  );

  const fixTargetIsReturning = Boolean(
    fixGroupTarget &&
      (fixGroupTarget.studentCondition ??
        getStudentConditionFromOrigin(
          fixGroupTarget.originType,
          Boolean(fixGroupTarget.previousEnrollmentId),
        )) === 'ANTIGUO',
  );

  const yearEndCandidates = yearEndData?.candidates ?? [];
  const yearEndCandidateIdSet = new Set(yearEndCandidates.map((c) => c.enrollmentId));
  const activeYearEndSelectedIds = yearEndSelectedIds.filter((id) => yearEndCandidateIdSet.has(id));
  const allYearEndSelected =
    yearEndCandidates.length > 0 && activeYearEndSelectedIds.length === yearEndCandidates.length;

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
          Registra aspirantes nuevos o trae promovidos/repitentes del año anterior como inscritos (Antiguos).
          Matricula directamente en <strong>1 clic</strong> (reversible en la misma lista) o masivamente por selección.
        </p>
      </div>

      <FormTabs
        activeTab={view}
        onChange={(id) => {
          const next = id as 'LIST' | 'WIZARD' | 'PROMOTION' | 'YEAR_END';
          clearSessionEnrolledFromList();
          if (next === 'WIZARD') openWizard();
          else setView(next);
        }}
        tabs={[
          {
            id: 'LIST',
            label: 'Bandeja de Inscritos',
            icon: ClipboardList,
            badgeCount: pendingInscriptionsCount,
          },
          {
            id: 'WIZARD',
            label: 'Nueva Inscripción (3 Pasos)',
            icon: UserPlus,
          },
          {
            id: 'PROMOTION',
            label: 'Promoción Año Anterior',
            icon: GraduationCap,
            badgeCount: promoData?.summary.readyCount,
          },
          {
            id: 'YEAR_END',
            label: 'Cierre / Promoción de Año',
            icon: Award,
            badgeCount: yearEndData?.summary.enrolledCount,
          },
        ]}
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : view === 'LIST' ? (
        <div className="space-y-4">
          {yearFilter && activeGroupsCountForYearFilter === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-bold">
                    El año {years.find((y) => y.id === yearFilter)?.yearCode ?? ''} aún no tiene grupos activos configurados
                  </p>
                  <p className="mt-0.5 text-amber-900">
                    Para registrar inscripciones o traer promovidos del año anterior, clona primero la oferta de grupos desde el año vigente o créala en Grupos y Cupos.
                  </p>
                </div>
              </div>
              {onGoToGroupsConfig && (
                <button
                  type="button"
                  onClick={onGoToGroupsConfig}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                >
                  Ir a Grupos y Cupos (Clonar Oferta)
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {recentlyFormalized && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  <strong>{recentlyFormalized.student.fullName}</strong> fue matriculado automáticamente en{' '}
                  <strong>{formatAcademicGroupLabel(recentlyFormalized.academicGroup)}</strong>.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewSheetItem(recentlyFormalized)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Ver Ficha PDF
                </button>
                <button
                  type="button"
                  onClick={() => setRecentlyFormalized(null)}
                  className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100"
                  aria-label="Cerrar aviso"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {lastBulkResult && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 text-xs text-blue-950">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold">
                  Resultado Matrícula Masiva: {lastBulkResult.formalizedCount} matriculado(s)
                  {lastBulkResult.skippedCount > 0 ? ` · ${lastBulkResult.skippedCount} omitido(s)` : ''}
                </p>
                <button
                  type="button"
                  onClick={() => setLastBulkResult(null)}
                  className="rounded p-1 text-blue-700 hover:bg-blue-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {lastBulkResult.skipped.length > 0 && (
                <ul className="mt-2 max-h-28 space-y-1 overflow-y-auto text-[11px] text-amber-900">
                  {lastBulkResult.skipped.map((s) => (
                    <li key={s.id}>
                      • <strong>{s.studentName}</strong> ({s.enrollmentCode ?? '—'}): {s.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Filtros dependientes en cascada: Año → Sede → Jornada → Grado → Grupo + Condición Nuevo/Antiguo */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Año Lectivo (Inscripciones)">
                <SearchableSelect
                  value={yearFilter}
                  onChange={(e) => {
                    clearSessionEnrolledFromList();
                    setYearFilter(e.target.value);
                    setCampusFilter('');
                    setShiftFilter('');
                    setGradeFilter('');
                    setGroupFilter('');
                    setSelectedInscriptionIds([]);
                  }}
                  className={fieldInputClass(false)}
                >
                  {inscriptionAllowedYears.length === 0 && (
                    <option value="">Sin año habilitado para inscripciones</option>
                  )}
                  {inscriptionAllowedYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Sede">
                <SearchableSelect
                  value={campusFilter}
                  onChange={(e) => {
                    clearSessionEnrolledFromList();
                    setCampusFilter(e.target.value);
                    setShiftFilter('');
                    setGradeFilter('');
                    setGroupFilter('');
                    setSelectedInscriptionIds([]);
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todas las sedes ({listCascade.campuses.length})</option>
                  {listCascade.campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Jornada">
                <SearchableSelect
                  value={shiftFilter}
                  onChange={(e) => {
                    clearSessionEnrolledFromList();
                    setShiftFilter(e.target.value);
                    setGradeFilter('');
                    setGroupFilter('');
                    setSelectedInscriptionIds([]);
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todas las jornadas ({listCascade.shifts.length})</option>
                  {listCascade.shifts.map((s) => (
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
                    clearSessionEnrolledFromList();
                    setGradeFilter(e.target.value);
                    setGroupFilter('');
                    setSelectedInscriptionIds([]);
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos los grados ({listCascade.grades.length})</option>
                  {listCascade.grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            </div>

            <div className="grid gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Grupo Académico">
                <SearchableSelect
                  value={groupFilter}
                  onChange={(e) => {
                    clearSessionEnrolledFromList();
                    setGroupFilter(e.target.value);
                    setSelectedInscriptionIds([]);
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos los grupos ({listCascade.groups.length})</option>
                  {listCascade.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {formatAcademicGroupLabel(g)} — {g.enrolledCount}/{g.maxCapacity}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Estado de Matrícula">
                <SearchableSelect
                  value={statusFilter}
                  onChange={(e) => {
                    clearSessionEnrolledFromList();
                    setStatusFilter(e.target.value);
                    setSelectedInscriptionIds([]);
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos los estados ({baseFilteredWithoutStatus.length})</option>
                  {statusCatalog.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.id}. {st.description} ({statusCountsByCode[st.code] ?? 0})
                      {!st.isActive ? ' · Inactivo' : ''}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Condición (Nuevo / Antiguo)">
                <SearchableSelect
                  value={conditionFilter}
                  onChange={(e) => {
                    clearSessionEnrolledFromList();
                    setConditionFilter(e.target.value as '' | 'NUEVO' | 'ANTIGUO');
                    setSelectedInscriptionIds([]);
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos ({filteredInscriptions.length})</option>
                  <option value="NUEVO">Solo Nuevos ({newCountVisible})</option>
                  <option value="ANTIGUO">Solo Antiguos ({oldCountVisible})</option>
                </SearchableSelect>
              </FormField>

              <FormField label="Origen de Inscripción">
                <SearchableSelect
                  value={originFilter}
                  onChange={(e) => {
                    clearSessionEnrolledFromList();
                    setOriginFilter(e.target.value);
                    setSelectedInscriptionIds([]);
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos los orígenes</option>
                  <option value="NEW_ADMISSION">Nuevo (Admisión)</option>
                  <option value="PROMOTION">Antiguo · Promovido</option>
                  <option value="REPEAT">Antiguo · Repitente</option>
                  <option value="REENTRY">Antiguo · Reingreso</option>
                </SearchableSelect>
              </FormField>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs font-semibold text-amber-900">
                <input
                  type="checkbox"
                  checked={onlyMissingGuardian}
                  onChange={(e) => {
                    clearSessionEnrolledFromList();
                    setOnlyMissingGuardian(e.target.checked);
                  }}
                />
                Sin acudiente ({missingGuardianTotal})
              </label>

              <button
                type="button"
                onClick={() => void loadAll()}
                title="Recargar listado desde el servidor y actualizar estados"
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition ${
                  sessionEnrolledIds.length > 0
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {sessionEnrolledIds.length > 0
                  ? `Recargar lista (${sessionEnrolledIds.length} mat.)`
                  : 'Recargar lista'}
              </button>
            </div>
          </div>

          {/* Barra de matrícula masiva por checkboxes */}
          {activeSelectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-950">
                <Users className="h-4 w-4 text-emerald-700" />
                <span>
                  <strong>{activeSelectedIds.length}</strong> inscrito(s) seleccionado(s) listo(s) para
                  matricular en su grupo asignado.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedInscriptionIds([])}
                  disabled={bulkFormalizing}
                  className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  Limpiar selección
                </button>
                <button
                  type="button"
                  disabled={bulkFormalizing}
                  onClick={handleBulkFormalizeSelected}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
                >
                  {bulkFormalizing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileCheck2 className="h-3.5 w-3.5" />
                  )}
                  {bulkFormalizing
                    ? 'Matriculando lote...'
                    : `Matricular Seleccionados (${activeSelectedIds.length})`}
                </button>
              </div>
            </div>
          )}

          <DataTable
            title={
              statusFilter === 'INSCRITO'
                ? 'Aspirantes Inscritos Pendientes de Matrícula'
                : statusFilter
                  ? `Registros en Inscripciones — Estado: ${activeStatusMeta?.description ?? statusFilter}`
                  : 'Registros en Inscripciones (Todos los estados)'
            }
            exportFilename="inscripciones_aspirantes"
            schoolName={schoolName}
            data={filteredInscriptions}
            getRowKey={(r) => r.id}
            getRowClassName={(r) =>
              statusFilter === 'INSCRITO' && sessionEnrolledSet.has(r.id) ? 'bg-emerald-50/70' : ''
            }
            searchPlaceholder="Buscar por código, estudiante, documento, grado o sede..."
            emptyMessage={
              statusFilter === 'INSCRITO'
                ? 'No hay inscripciones pendientes para los filtros actuales.'
                : statusFilter
                  ? `No hay registros en estado ${activeStatusMeta?.description ?? statusFilter} para los filtros actuales.`
                  : 'No hay registros para los filtros actuales.'
            }
            columns={[
              {
                key: 'select',
                header: 'Sel.',
                headerRender: () => (
                  <input
                    type="checkbox"
                    aria-label="Seleccionar todos los inscritos listos"
                    checked={allReadySelected}
                    disabled={readyToFormalizeVisible.length === 0}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedInscriptionIds(readyToFormalizeVisible.map((i) => i.id));
                      } else {
                        setSelectedInscriptionIds([]);
                      }
                    }}
                  />
                ),
                excludeFromExport: true,
                render: (r) => {
                  const isInscribed = r.status === 'INSCRITO';
                  const canForm = isInscribed && r.canFormalize !== false;
                  return (
                    <input
                      type="checkbox"
                      disabled={!canForm}
                      title={
                        !isInscribed
                          ? `Registro en estado ${r.status} (la selección masiva aplica solo a INSCRITO)`
                          : canForm
                            ? 'Seleccionar para matrícula masiva'
                            : r.formalizeBlockReason ?? 'Soluciona los requisitos antes de matricular'
                      }
                      checked={activeSelectedIds.includes(r.id)}
                      onChange={(e) => {
                        setSelectedInscriptionIds((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, r.id]))
                            : prev.filter((id) => id !== r.id),
                        );
                      }}
                    />
                  );
                },
              },
              {
                key: 'code',
                header: 'Inscripción / Estado',
                render: (r) => (
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-mono font-bold text-indigo-900">{r.enrollmentCode}</p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          ENROLLMENT_STATUS_BADGE[r.status] ?? 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {r.academicYear.yearCode} · {r.enrolledAt.slice(0, 10)}
                    </p>
                  </div>
                ),
                exportValue: (r) => `${r.enrollmentCode} [${r.status}] (${r.academicYear.yearCode})`,
              },
              {
                key: 'condition',
                header: 'Condición / Origen',
                render: (r) => {
                  const cond =
                    r.studentCondition ??
                    getStudentConditionFromOrigin(r.originType, Boolean(r.previousEnrollmentId));
                  const isOld = cond === 'ANTIGUO';
                  const originLabel = getEnrollmentOriginLabel(r.originType);
                  return (
                    <div className="space-y-0.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isOld
                            ? 'bg-violet-100 text-violet-800'
                            : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {isOld ? 'ANTIGUO' : 'NUEVO'}
                      </span>
                      <p className="text-[11px] text-slate-600">
                        {originLabel}
                        {r.previousEnrollment?.academicYear?.yearCode
                          ? ` (${r.previousEnrollment.academicYear.yearCode})`
                          : ''}
                      </p>
                    </div>
                  );
                },
                exportValue: (r) => {
                  const cond =
                    r.studentCondition ??
                    getStudentConditionFromOrigin(r.originType, Boolean(r.previousEnrollmentId));
                  return `${cond} - ${getEnrollmentOriginLabel(r.originType)}`;
                },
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
                      {formatAcademicGroupLabel(r.academicGroup)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {r.academicGroup.campus.name} · {r.academicGroup.shift.name}
                    </p>
                    {r.groupIsEffectivelyActive === false && (
                      <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800">
                        <AlertTriangle className="h-3 w-3" />
                        Grupo inactivo — corregir antes
                      </span>
                    )}
                  </div>
                ),
                exportValue: (r) =>
                  `${r.academicGroup.campus.name} / ${r.academicGroup.shift.name} / ${formatAcademicGroupLabel(r.academicGroup)}`,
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
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                        <AlertTriangle className="h-3 w-3" />
                        Sin acudiente
                      </span>
                      {(r.status === 'INSCRITO' || r.status === 'MATRICULADO') && (
                        <button
                          type="button"
                          onClick={() => setQuickGuardianTarget(r)}
                          title="Asignar o crear acudiente principal sin salir de la bandeja"
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-50"
                        >
                          <UserPlus className="h-3 w-3" />
                          + Acudiente
                        </button>
                      )}
                    </div>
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
                render: (r) => {
                  const isInscribed = r.status === 'INSCRITO';
                  const isEnrolledNow = r.status === 'MATRICULADO';
                  const isSessionEnrolled = sessionEnrolledSet.has(r.id);
                  const canForm = isEnrolledNow || (isInscribed && r.canFormalize !== false);
                  const isBusy = formalizingRowId === r.id;

                  if (!isInscribed && !isEnrolledNow) {
                    return (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewSheetItem(r)}
                          title="Abrir o descargar Ficha Oficial de Matrícula (PDF + QR)"
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                        >
                          <FileText className="h-3 w-3" />
                          Ficha PDF
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!canForm || isBusy}
                        title={
                          isEnrolledNow
                            ? 'Estudiante MATRICULADO. Haz clic para devolverlo a INSCRITO y liberar cupo'
                            : canForm
                              ? 'Matricular automáticamente en 1 clic'
                              : r.formalizeBlockReason ?? 'Corrige el grupo o requisitos antes de matricular'
                        }
                        onClick={() => handleToggleEnrollRow(r)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 ${
                          isEnrolledNow
                            ? 'border border-emerald-400 bg-emerald-100 text-emerald-900 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-900'
                            : 'bg-emerald-600 text-white hover:bg-emerald-700'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : isEnrolledNow ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <FileCheck2 className="h-3 w-3" />
                        )}
                        {isBusy
                          ? isEnrolledNow
                            ? 'Revirtiendo...'
                            : 'Matriculando...'
                          : isEnrolledNow
                            ? isSessionEnrolled
                              ? 'Matriculado (Deshacer)'
                              : 'Devolver a Inscrito'
                            : 'Matricular'}
                      </button>

                      {isEnrolledNow ? (
                        <button
                          type="button"
                          onClick={() => setPreviewSheetItem(r)}
                          title="Abrir o descargar Ficha Oficial de Matrícula (PDF + QR)"
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                        >
                          <FileText className="h-3 w-3" />
                          Ficha PDF
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onFormalizeInscription(r)}
                            title="Abrir asistente en pasos para revisar o completar grupo, variables SIMAT, acudiente y perfil SIMPADE antes de matricular"
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                          >
                            <ClipboardList className="h-3 w-3" />
                            Formalizar
                          </button>
                          <button
                            type="button"
                            onClick={() => openFixGroupModal(r)}
                            title="Cambiar o corregir grupo antes de matricular"
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                              r.groupIsEffectivelyActive === false
                                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <Pencil className="h-3 w-3" />
                            Grupo
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancelInscription(r)}
                            title="Anular inscripción pendiente"
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                },
              },
            ]}
          />
        </div>
      ) : view === 'PROMOTION' ? (
        /* PESTAÑA PROMOCIÓN AÑO ANTERIOR -> SIEMPRE CREA INSCRITOS (ANTIGUOS) */
        <div className="space-y-4">
          {promoTargetYearId && activeGroupsCountForPromoTarget === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-bold">
                    El año destino {years.find((y) => y.id === promoTargetYearId)?.yearCode ?? ''} tiene 0 grupos activos
                  </p>
                  <p className="mt-0.5 text-amber-900">
                    Clona primero la oferta académica de grupos hacia este año para asignar grupos destino automáticamente.
                  </p>
                </div>
              </div>
              {onGoToGroupsConfig && (
                <button
                  type="button"
                  onClick={onGoToGroupsConfig}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                >
                  Ir a Grupos y Cupos
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950">
            <p className="font-bold">Continuidad / Promoción desde Año Anterior hacia Bandeja de Inscritos</p>
            <p className="mt-1 text-indigo-800">
              Trae estudiantes en estado <strong>PROMOVIDO</strong> (sugiriendo automáticamente el{' '}
              <strong>grado siguiente SIMAT</strong>) o <strong>REPROBADO</strong> (mismo grado como repitente)
              y los registra en estado <strong>INSCRITO (Antiguo)</strong> en el año destino, sin consumir cupo
              definitivo hasta que confirmen y formalices su matrícula. Si aún no has ejecutado el cierre del año vigente,
              usa la pestaña <strong>Cierre / Promoción de Año</strong> o habilita abajo el modo <strong>Pre-promoción (MATRICULADO)</strong>.
            </p>
          </div>

          {lastPromoResult && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-950">
              <div>
                <p className="font-bold">
                  Continuidad procesada: {lastPromoResult.createdCount} inscrito(s) Antiguo(s) creado(s)
                  {lastPromoResult.skippedCount > 0
                    ? ` · ${lastPromoResult.skippedCount} omitido(s)`
                    : ''}
                </p>
                {lastPromoResult.skipped.length > 0 && (
                  <p className="mt-1 text-[11px] text-amber-900">
                    Omitidos: {lastPromoResult.skipped.slice(0, 3).map((s) => `${s.studentName} (${s.reason})`).join(' · ')}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setYearFilter(promoTargetYearId);
                    setStatusFilter('INSCRITO');
                    setConditionFilter('ANTIGUO');
                    setView('LIST');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
                >
                  Ver en Bandeja de Inscritos
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLastPromoResult(null)}
                  className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Filtros Año Origen => Año Destino + Cascada Origen */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Año Lectivo Origen" required>
                <SearchableSelect
                  value={promoSourceYearId}
                  onChange={(e) => {
                    setPromoSourceYearId(e.target.value);
                    setPromoCampusFilter('');
                    setPromoShiftFilter('');
                    setPromoGradeFilter('');
                    setPromoGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Selecciona año origen...</option>
                  {years
                    .filter((y) => y.id !== promoTargetYearId)
                    .map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                      </option>
                    ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Año Lectivo Destino (Inscripción)" required>
                <SearchableSelect
                  value={promoTargetYearId}
                  onChange={(e) => setPromoTargetYearId(e.target.value)}
                  className={fieldInputClass(false)}
                >
                  {inscriptionAllowedYears.length === 0 && (
                    <option value="">Sin año habilitado para inscripción</option>
                  )}
                  {inscriptionAllowedYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Resultado Año Origen">
                <SearchableSelect
                  value={promoStatusFilter}
                  onChange={(e) =>
                    setPromoStatusFilter(
                      e.target.value as 'ALL' | 'PROMOVIDO' | 'REPROBADO' | 'MATRICULADO',
                    )
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="ALL">
                    {promoIncludeEnrolled
                      ? 'Promovidos, Reprobados y Matriculados'
                      : 'Promovidos y Reprobados'}
                  </option>
                  <option value="PROMOVIDO">Solo Promovidos (grado siguiente)</option>
                  <option value="REPROBADO">Solo Reprobados (repitentes)</option>
                  {promoIncludeEnrolled && (
                    <option value="MATRICULADO">Solo Matriculados (Pre-promoción)</option>
                  )}
                </SearchableSelect>
              </FormField>

              <FormField label="Buscar estudiante">
                <input
                  value={promoSearch}
                  onChange={(e) => setPromoSearch(e.target.value)}
                  placeholder="Nombre o documento..."
                  className={fieldInputClass(false)}
                />
              </FormField>
            </div>

            <div className="grid gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Sede Origen">
                <SearchableSelect
                  value={promoCampusFilter}
                  onChange={(e) => {
                    setPromoCampusFilter(e.target.value);
                    setPromoShiftFilter('');
                    setPromoGradeFilter('');
                    setPromoGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todas ({promoSourceCascade.campuses.length})</option>
                  {promoSourceCascade.campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Jornada Origen">
                <SearchableSelect
                  value={promoShiftFilter}
                  onChange={(e) => {
                    setPromoShiftFilter(e.target.value);
                    setPromoGradeFilter('');
                    setPromoGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todas ({promoSourceCascade.shifts.length})</option>
                  {promoSourceCascade.shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Grado Origen">
                <SearchableSelect
                  value={promoGradeFilter}
                  onChange={(e) => {
                    setPromoGradeFilter(e.target.value);
                    setPromoGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos ({promoSourceCascade.grades.length})</option>
                  {promoSourceCascade.grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Grupo Origen">
                <SearchableSelect
                  value={promoGroupFilter}
                  onChange={(e) => setPromoGroupFilter(e.target.value)}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos ({promoSourceCascade.groups.length})</option>
                  {promoSourceCascade.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {formatAcademicGroupLabel(g)}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            </div>

            {promoSourceIsOpen && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-blue-950">
                  <input
                    type="checkbox"
                    checked={promoIncludeEnrolled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setPromoIncludeEnrolled(next);
                      if (!next && promoStatusFilter === 'MATRICULADO') {
                        setPromoStatusFilter('ALL');
                      }
                    }}
                  />
                  Incluir estudiantes aún MATRICULADOS en {promoSourceYearObj?.yearCode} (Pre-promoción / Reserva de cupo)
                </label>
                <button
                  type="button"
                  onClick={() => setView('YEAR_END')}
                  className="text-xs font-semibold text-indigo-700 hover:underline"
                >
                  ¿Ya cerró el año {promoSourceYearObj?.yearCode}? Ir a Cierre / Promoción Masiva →
                </button>
              </div>
            )}
          </div>

          {promoSourceYearId && promoSourceYearId === promoTargetYearId ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              Selecciona un <strong>Año Lectivo Destino</strong> diferente al Año Lectivo Origen para consultar
              candidatos de continuidad.
            </div>
          ) : promoLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
              Consultando candidatos de continuidad...
            </div>
          ) : (
            <>
              {promoData && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Candidatos disponibles</p>
                    <p className="text-lg font-bold text-slate-900">{promoData.summary.totalCandidates}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                    <p className="text-[11px] text-emerald-700">Promovidos (grado +1)</p>
                    <p className="text-lg font-bold text-emerald-900">{promoData.summary.promotedCount}</p>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                    <p className="text-[11px] text-amber-700">Reprobados (repitentes)</p>
                    <p className="text-lg font-bold text-amber-900">{promoData.summary.repeatedCount}</p>
                  </div>
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                    <p className="text-[11px] text-blue-700">Listos para inscribir</p>
                    <p className="text-lg font-bold text-blue-900">{promoData.summary.readyCount}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <p className="text-[11px] text-slate-500">Egreso / Sin oferta</p>
                    <p className="text-lg font-bold text-slate-700">
                      {promoData.summary.terminalCount + promoData.summary.missingOfferCount}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                <span className="text-slate-700">
                  <strong>{activePromoSelectedIds.length}</strong> candidato(s) seleccionado(s) de{' '}
                  {readyPromoCandidates.length} listo(s). Se crearán en estado <strong>INSCRITO (Antiguo)</strong>.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedPromoTargetGradeInfo && selectedPromoTargetGradeInfo.options.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1">
                      <span className="text-[11px] font-semibold text-indigo-900">
                        Grupo masivo ({selectedPromoTargetGradeInfo.gradeName}):
                      </span>
                      <SearchableSelect
                        value={promoBulkTargetGroupId}
                        onChange={(e) => setPromoBulkTargetGroupId(e.target.value)}
                        className="w-56 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                      >
                        <option value="">Elegir grupo destino...</option>
                        {selectedPromoTargetGradeInfo.options.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label} · {opt.campusName} ({opt.shiftName})
                          </option>
                        ))}
                      </SearchableSelect>
                      <button
                        type="button"
                        disabled={!promoBulkTargetGroupId}
                        onClick={() => {
                          if (!promoBulkTargetGroupId) return;
                          setPromoGroupOverrides((prev) => {
                            const next = { ...prev };
                            for (const sid of activePromoSelectedIds) {
                              next[sid] = promoBulkTargetGroupId;
                            }
                            return next;
                          });
                          toast.success(
                            'Grupo destino aplicado en lote',
                            `Se asignó el grupo seleccionado a ${activePromoSelectedIds.length} estudiante(s).`,
                          );
                        }}
                        className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        Aplicar ({activePromoSelectedIds.length})
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => void loadContinuityCandidates()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Recargar
                  </button>
                  <button
                    type="button"
                    disabled={promoSubmitting || activePromoSelectedIds.length === 0}
                    onClick={handleSubmitContinuityBatch}
                    className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-[11px] font-semibold text-white shadow-sm disabled:opacity-50"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    {promoSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <UserPlus className="h-3.5 w-3.5" />
                    )}
                    {promoSubmitting
                      ? 'Registrando inscritos...'
                      : `Registrar Seleccionados como Inscritos (${activePromoSelectedIds.length})`}
                  </button>
                </div>
              </div>

              <DataTable
                title="Candidatos Promovidos / Repitentes del Año Anterior"
                exportFilename="candidatos_promocion_inscritos"
                schoolName={schoolName}
                data={promoData?.candidates ?? []}
                getRowKey={(c) => c.sourceEnrollmentId}
                searchPlaceholder="Filtrar en tabla por nombre, documento o grado..."
                emptyMessage="No hay estudiantes promovidos o reprobados pendientes por inscribir en el año destino."
                columns={[
                  {
                    key: 'select',
                    header: 'Sel.',
                    headerRender: () => (
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos los candidatos listos"
                        checked={allPromoSelected}
                        disabled={readyPromoCandidates.length === 0}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setPromoSelectedIds(readyPromoCandidates.map((c) => c.sourceEnrollmentId));
                          } else {
                            setPromoSelectedIds([]);
                          }
                        }}
                      />
                    ),
                    excludeFromExport: true,
                    render: (c) => {
                      const canCheck = c.canRegister && Boolean(promoGroupOverrides[c.sourceEnrollmentId]);
                      return (
                        <input
                          type="checkbox"
                          disabled={!canCheck}
                          checked={activePromoSelectedIds.includes(c.sourceEnrollmentId)}
                          onChange={(e) => {
                            setPromoSelectedIds((prev) =>
                              e.target.checked
                                ? Array.from(new Set([...prev, c.sourceEnrollmentId]))
                                : prev.filter((id) => id !== c.sourceEnrollmentId),
                            );
                          }}
                        />
                      );
                    },
                  },
                  {
                    key: 'student',
                    header: 'Estudiante (Antiguo)',
                    render: (c) => (
                      <div>
                        <p className="font-semibold text-slate-900">{c.student.fullName}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {c.student.documentType} {c.student.documentNumber}
                        </p>
                      </div>
                    ),
                    exportValue: (c) => `${c.student.fullName} (${c.student.documentNumber})`,
                  },
                  {
                    key: 'origin',
                    header: 'Resultado Origen',
                    render: (c) => (
                      <div>
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            c.sourceStatus === 'PROMOVIDO'
                              ? 'bg-emerald-100 text-emerald-800'
                              : c.sourceStatus === 'MATRICULADO'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {c.sourceStatus === 'MATRICULADO' ? 'PRE-PROMOCIÓN' : c.sourceStatus}
                        </span>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {c.sourceGroup.label} · {c.sourceGroup.campusName}
                        </p>
                      </div>
                    ),
                    exportValue: (c) => `${c.sourceStatus} - ${c.sourceGroup.label}`,
                  },
                  {
                    key: 'targetGrade',
                    header: 'Grado Destino (Obligatorio)',
                    render: (c) =>
                      c.targetGrade ? (
                        <div>
                          <p className="font-semibold text-slate-900">{c.targetGrade.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {c.isRepeating ? 'Repitente (mismo grado)' : 'Promoción grado siguiente'}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-500">
                          Egreso / Último grado
                        </span>
                      ),
                    exportValue: (c) => c.targetGrade?.name ?? 'Egreso',
                  },
                  {
                    key: 'targetGroup',
                    header: 'Grupo Destino (Año Destino)',
                    excludeFromExport: true,
                    render: (c) => {
                      if (!c.targetGrade || !c.canRegister) {
                        return (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {c.blockReason ?? 'No disponible'}
                          </span>
                        );
                      }
                      const options = promoData?.targetGroupsByGrade[c.targetGrade.id] ?? [];
                      return (
                        <SearchableSelect
                          value={promoGroupOverrides[c.sourceEnrollmentId] ?? ''}
                          onChange={(e) =>
                            setPromoGroupOverrides((prev) => ({
                              ...prev,
                              [c.sourceEnrollmentId]: e.target.value,
                            }))
                          }
                          className="w-60 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {options.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label} · {opt.campusName} ({opt.shiftName}) [{opt.enrolledCount}/{opt.maxCapacity}]
                            </option>
                          ))}
                        </SearchableSelect>
                      );
                    },
                  },
                ]}
              />
            </>
          )}
        </div>
      ) : view === 'YEAR_END' ? (
        /* PESTAÑA CIERRE / PROMOCIÓN ACADÉMICA MASIVA DEL AÑO VIGENTE */
        <div className="space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
            <p className="font-bold">Cierre y Promoción Académica Masiva del Año Vigente</p>
            <p className="mt-1 text-emerald-900">
              Define en lote el resultado académico final de tus estudiantes matriculados (<strong>PROMOVIDO</strong>,{' '}
              <strong>REPROBADO</strong> o <strong>GRADUADO</strong> en el último grado). Cuando existen definitivas 5D
              calculadas, el sistema sugiere automáticamente el resultado según la escala institucional
              {yearEndData?.scaleSummary
                ? ` (nota aprobatoria ${yearEndData.scaleSummary.passingScore}, máx. ${yearEndData.scaleSummary.maxFailedAreasToPromote} área(s) perdida(s) para promover)`
                : ''}
              . Luego podrás pasarlos a <strong>Promoción Año Anterior</strong> para inscribirlos en el siguiente año.
            </p>
          </div>

          {lastYearEndResult && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-xs text-blue-950">
              <div>
                <p className="font-bold">
                  Cierre procesado: {lastYearEndResult.updatedCount} estudiante(s) actualizados (
                  {lastYearEndResult.countsByStatus.PROMOVIDO} Promovidos ·{' '}
                  {lastYearEndResult.countsByStatus.REPROBADO} Reprobados ·{' '}
                  {lastYearEndResult.countsByStatus.GRADUADO} Graduados)
                  {lastYearEndResult.skippedCount > 0
                    ? ` · ${lastYearEndResult.skippedCount} omitido(s)`
                    : ''}
                </p>
                {lastYearEndResult.skipped.length > 0 && (
                  <p className="mt-1 text-[11px] text-amber-900">
                    Omitidos:{' '}
                    {lastYearEndResult.skipped
                      .slice(0, 3)
                      .map((s) => `${s.studentName} (${s.reason})`)
                      .join(' · ')}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (yearEndYearId) setPromoSourceYearId(yearEndYearId);
                    setPromoIncludeEnrolled(false);
                    setView('PROMOTION');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                >
                  Ir a Promoción Año Anterior
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLastYearEndResult(null)}
                  className="rounded p-1 text-blue-700 hover:bg-blue-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Filtros cascada para Cierre Masivo */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Año Lectivo Vigente" required>
                <SearchableSelect
                  value={yearEndYearId}
                  onChange={(e) => {
                    setYearEndYearId(e.target.value);
                    setYearEndCampusFilter('');
                    setYearEndShiftFilter('');
                    setYearEndGradeFilter('');
                    setYearEndGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  {!currentActiveYear && <option value="">Sin año vigente activo</option>}
                  {years
                    .filter((y) => resolveAcademicYearStatus(y) === 'VIGENTE')
                    .map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.yearCode} — {y.name} (Vigente)
                      </option>
                    ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Estado Actual">
                <SearchableSelect
                  value={yearEndStatusFilter}
                  onChange={(e) =>
                    setYearEndStatusFilter(e.target.value as 'MATRICULADO' | 'ALL')
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="MATRICULADO">Pendientes de cierre (MATRICULADO)</option>
                  <option value="ALL">Todos (Matriculados y ya cerrados)</option>
                </SearchableSelect>
              </FormField>

              <FormField label="Sede">
                <SearchableSelect
                  value={yearEndCampusFilter}
                  onChange={(e) => {
                    setYearEndCampusFilter(e.target.value);
                    setYearEndShiftFilter('');
                    setYearEndGradeFilter('');
                    setYearEndGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todas ({yearEndCascade.campuses.length})</option>
                  {yearEndCascade.campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Jornada">
                <SearchableSelect
                  value={yearEndShiftFilter}
                  onChange={(e) => {
                    setYearEndShiftFilter(e.target.value);
                    setYearEndGradeFilter('');
                    setYearEndGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todas ({yearEndCascade.shifts.length})</option>
                  {yearEndCascade.shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
            </div>

            <div className="grid gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2 lg:grid-cols-3">
              <FormField label="Grado">
                <SearchableSelect
                  value={yearEndGradeFilter}
                  onChange={(e) => {
                    setYearEndGradeFilter(e.target.value);
                    setYearEndGroupFilter('');
                  }}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos ({yearEndCascade.grades.length})</option>
                  {yearEndCascade.grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Grupo">
                <SearchableSelect
                  value={yearEndGroupFilter}
                  onChange={(e) => setYearEndGroupFilter(e.target.value)}
                  className={fieldInputClass(false)}
                >
                  <option value="">Todos ({yearEndCascade.groups.length})</option>
                  {yearEndCascade.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {formatAcademicGroupLabel(g)}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Buscar estudiante">
                <input
                  value={yearEndSearch}
                  onChange={(e) => setYearEndSearch(e.target.value)}
                  placeholder="Nombre, documento o código..."
                  className={fieldInputClass(false)}
                />
              </FormField>
            </div>
          </div>

          {yearEndLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
              Analizando matrículas y definitivas 5D...
            </div>
          ) : (
            <>
              {yearEndData && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Estudiantes en lista</p>
                    <p className="text-lg font-bold text-slate-900">{yearEndData.summary.total}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                    <p className="text-[11px] text-emerald-700">Sugeridos PROMOVIDO</p>
                    <p className="text-lg font-bold text-emerald-900">
                      {yearEndData.summary.suggestedPromoted}
                    </p>
                  </div>
                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                    <p className="text-[11px] text-rose-700">Sugeridos REPROBADO</p>
                    <p className="text-lg font-bold text-rose-900">
                      {yearEndData.summary.suggestedRepeated}
                    </p>
                  </div>
                  <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-3">
                    <p className="text-[11px] text-purple-700">Sugeridos GRADUADO</p>
                    <p className="text-lg font-bold text-purple-900">
                      {yearEndData.summary.suggestedGraduated}
                    </p>
                  </div>
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                    <p className="text-[11px] text-blue-700">Con definitivas 5D</p>
                    <p className="text-lg font-bold text-blue-900">
                      {yearEndData.summary.withFinalGrades}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-700">
                    <strong>{activeYearEndSelectedIds.length}</strong> seleccionado(s) de{' '}
                    {yearEndCandidates.length}
                  </span>
                  {activeYearEndSelectedIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 border-l border-slate-300 pl-2">
                      <span className="text-[11px] font-semibold text-slate-600">Marcar lote:</span>
                      <button
                        type="button"
                        onClick={() =>
                          setYearEndStatusOverrides((prev) => {
                            const next = { ...prev };
                            for (const id of activeYearEndSelectedIds) next[id] = 'PROMOVIDO';
                            return next;
                          })
                        }
                        className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        PROMOVIDO
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setYearEndStatusOverrides((prev) => {
                            const next = { ...prev };
                            for (const id of activeYearEndSelectedIds) next[id] = 'REPROBADO';
                            return next;
                          })
                        }
                        className="rounded border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                      >
                        REPROBADO
                      </button>
                      {yearEndData?.activePromotionStatuses.GRADUADO && (
                        <button
                          type="button"
                          onClick={() =>
                            setYearEndStatusOverrides((prev) => {
                              const next = { ...prev };
                              for (const id of activeYearEndSelectedIds) next[id] = 'GRADUADO';
                              return next;
                            })
                          }
                          className="rounded border border-purple-300 bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-800 hover:bg-purple-100"
                        >
                          GRADUADO
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadYearEndCandidates()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Recargar
                  </button>
                  <button
                    type="button"
                    disabled={
                      yearEndSubmitting ||
                      activeYearEndSelectedIds.length === 0 ||
                      !yearEndData?.academicYear.canApply
                    }
                    onClick={handleSubmitYearEndBatch}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {yearEndSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Award className="h-3.5 w-3.5" />
                    )}
                    {yearEndSubmitting
                      ? 'Aplicando cierre...'
                      : `Aplicar Cierre a Seleccionados (${activeYearEndSelectedIds.length})`}
                  </button>
                </div>
              </div>

              <DataTable
                title="Estudiantes para Cierre y Promoción de Año"
                exportFilename="cierre_promocion_anio"
                schoolName={schoolName}
                data={yearEndCandidates}
                getRowKey={(c) => c.enrollmentId}
                searchPlaceholder="Filtrar en tabla por nombre, documento o grupo..."
                emptyMessage="No hay estudiantes en este filtro para cierre/promoción."
                columns={[
                  {
                    key: 'select',
                    header: 'Sel.',
                    headerRender: () => (
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos para cierre"
                        checked={allYearEndSelected}
                        disabled={yearEndCandidates.length === 0}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setYearEndSelectedIds(yearEndCandidates.map((c) => c.enrollmentId));
                          } else {
                            setYearEndSelectedIds([]);
                          }
                        }}
                      />
                    ),
                    excludeFromExport: true,
                    render: (c) => (
                      <input
                        type="checkbox"
                        checked={activeYearEndSelectedIds.includes(c.enrollmentId)}
                        onChange={(e) => {
                          setYearEndSelectedIds((prev) =>
                            e.target.checked
                              ? Array.from(new Set([...prev, c.enrollmentId]))
                              : prev.filter((id) => id !== c.enrollmentId),
                          );
                        }}
                      />
                    ),
                  },
                  {
                    key: 'student',
                    header: 'Estudiante / Estado Actual',
                    render: (c) => (
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-slate-900">{c.student.fullName}</p>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              ENROLLMENT_STATUS_BADGE[c.currentStatus] ?? 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {c.currentStatus}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-slate-500">
                          {c.student.documentType} {c.student.documentNumber} · {c.enrollmentCode}
                        </p>
                      </div>
                    ),
                    exportValue: (c) =>
                      `${c.student.fullName} (${c.student.documentNumber}) [${c.currentStatus}]`,
                  },
                  {
                    key: 'group',
                    header: 'Grupo Actual',
                    render: (c) => (
                      <div>
                        <p className="font-medium text-slate-900">{c.academicGroup.label}</p>
                        <p className="text-[11px] text-slate-500">
                          {c.academicGroup.campusName} · {c.academicGroup.shiftName}
                          {c.isTerminalGrade ? ' · Último grado' : ''}
                        </p>
                      </div>
                    ),
                    exportValue: (c) => `${c.academicGroup.label} - ${c.academicGroup.campusName}`,
                  },
                  {
                    key: 'grades5d',
                    header: 'Desempeño 5D',
                    render: (c) =>
                      c.gradeDataSource === 'FINAL' ? (
                        <div className="text-xs">
                          <p className="font-semibold text-slate-900">
                            Prom: {c.averageScore ?? '—'} · {c.finalSubjectsCount} asig.
                          </p>
                          <p
                            className={`text-[11px] ${
                              c.failedAreasCount > 0 ? 'font-semibold text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {c.failedAreasCount > 0
                              ? `${c.failedAreasCount} área(s) / ${c.failedSubjectsCount} asig. perdida(s)`
                              : 'Sin áreas perdidas'}
                          </p>
                        </div>
                      ) : c.gradeDataSource === 'PERIOD_PARTIAL' ? (
                        <div className="text-xs text-slate-600">
                          <p>Parcial periodos (Prom: {c.averageScore ?? '—'})</p>
                          <p className="text-[11px] text-amber-700">Sin definitivas anuales aún</p>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Sin notas 5D registradas</span>
                      ),
                    exportValue: (c) =>
                      c.gradeDataSource === 'FINAL'
                        ? `Prom ${c.averageScore} (${c.failedAreasCount} áreas perdidas)`
                        : 'Sin definitivas',
                  },
                  {
                    key: 'targetStatus',
                    header: 'Decisión de Cierre',
                    excludeFromExport: true,
                    render: (c) => {
                      const val = yearEndStatusOverrides[c.enrollmentId] ?? c.suggestedStatus;
                      return (
                        <div className="space-y-1">
                          <SearchableSelect
                            value={val}
                            onChange={(e) =>
                              setYearEndStatusOverrides((prev) => ({
                                ...prev,
                                [c.enrollmentId]: e.target.value as
                                  | 'PROMOVIDO'
                                  | 'REPROBADO'
                                  | 'GRADUADO',
                              }))
                            }
                            className="w-44 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                          >
                            <option value="PROMOVIDO">PROMOVIDO</option>
                            <option value="REPROBADO">REPROBADO</option>
                            {yearEndData?.activePromotionStatuses.GRADUADO && (
                              <option value="GRADUADO">GRADUADO</option>
                            )}
                          </SearchableSelect>
                          <p className="text-[10px] text-slate-500">
                            Sugerido: <strong>{c.suggestedStatus}</strong>
                          </p>
                        </div>
                      );
                    },
                  },
                ]}
              />
            </>
          )}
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
              {/* Fila 1: Cascada dependiente Año Lectivo → Sede → Jornada → Grado */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField label="Año Lectivo" required>
                  <SearchableSelect
                    value={offerForm.academicYearId}
                    onChange={(e) =>
                      setOfferForm({
                        ...offerForm,
                        academicYearId: e.target.value,
                        campusId: '',
                        shiftId: '',
                        gradeLevelId: '',
                        academicGroupId: '',
                      })
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="">Selecciona año abierto...</option>
                    {inscriptionAllowedYears.length === 0 && (
                      <option value="">Sin año habilitado...</option>
                    )}
                    {inscriptionAllowedYears.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>

                <FormField label="Sede Educativa" required>
                  <SearchableSelect
                    value={offerForm.campusId}
                    onChange={(e) =>
                      setOfferForm({
                        ...offerForm,
                        campusId: e.target.value,
                        shiftId: '',
                        gradeLevelId: '',
                        academicGroupId: '',
                      })
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="">Selecciona sede activa...</option>
                    {wizardCascade.campuses.map((c) => (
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
                      setOfferForm({
                        ...offerForm,
                        shiftId: e.target.value,
                        gradeLevelId: '',
                        academicGroupId: '',
                      })
                    }
                    className={fieldInputClass(false)}
                  >
                    <option value="">Selecciona jornada configurada...</option>
                    {wizardCascade.shifts.map((s) => (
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
                    <option value="">Selecciona grado configurado...</option>
                    {wizardCascade.grades.map((g) => (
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
                        {formatAcademicGroupShortLabel(g)} — {g.enrolledCount}/{g.maxCapacity} mat. ·{' '}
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
                        Advertencia: el grupo {formatAcademicGroupLabel(selectedWizardGroup)}{' '}
                        alcanzó su cupo máximo (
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
                                {formatAcademicGroupShortLabel(g)}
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
                <div className="space-y-3">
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

                  {matchedExistingInTargetYear && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-950">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                        <div>
                          <p className="font-bold">
                            Este estudiante ya está registrado en el año{' '}
                            {matchedExistingInTargetYear.academicYear.yearCode}
                          </p>
                          <p className="mt-0.5 text-red-900">
                            Código <strong>{matchedExistingInTargetYear.enrollmentCode}</strong> · Estado:{' '}
                            <strong>{matchedExistingInTargetYear.status}</strong> · Grupo:{' '}
                            <strong>
                              {formatAcademicGroupLabel(matchedExistingInTargetYear.academicGroup)}
                            </strong>{' '}
                            ({matchedExistingInTargetYear.academicGroup.campus.name}). No es necesario volver a inscribirlo.
                          </p>
                        </div>
                      </div>
                      {matchedExistingInTargetYear.status === 'INSCRITO' && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={handleQuickEnrollMatchedInscription}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <FileCheck2 className="h-3.5 w-3.5" />
                          {saving ? 'Matriculando...' : 'Matricular Inscripción Existente'}
                        </button>
                      )}
                    </div>
                  )}

                  {!matchedExistingInTargetYear && matchedStudent.suggestedOffer && (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 text-xs ${
                        matchedStudent.suggestedOffer.gradeLevelId &&
                        matchedStudent.suggestedOffer.gradeLevelId !== offerForm.gradeLevelId
                          ? 'border-amber-300 bg-amber-50 text-amber-950'
                          : 'border-blue-200 bg-blue-50/70 text-blue-950'
                      }`}
                    >
                      <div>
                        <p className="font-bold">
                          Historial detectado ({matchedStudent.suggestedOffer.sourceYearCode} —{' '}
                          {matchedStudent.suggestedOffer.sourceStatus})
                        </p>
                        <p className="mt-0.5">
                          {matchedStudent.suggestedOffer.isTerminalGrade
                            ? 'El estudiante culminó el último grado del ciclo.'
                            : matchedStudent.suggestedOffer.gradeName
                              ? `Grado sugerido automáticamente: ${matchedStudent.suggestedOffer.gradeName}${matchedStudent.suggestedOffer.isRepeating ? ' (Repitente)' : ' (Promoción siguiente grado)'}.`
                              : 'Verifica que el grado elegido en el Paso 1 sea el correcto.'}
                        </p>
                      </div>
                      {matchedStudent.suggestedOffer.gradeLevelId &&
                        matchedStudent.suggestedOffer.gradeLevelId !== offerForm.gradeLevelId && (
                          <button
                            type="button"
                            onClick={() => {
                              const sug = matchedStudent.suggestedOffer!;
                              setOfferForm((prev) => ({
                                ...prev,
                                campusId: sug.campusId || prev.campusId,
                                shiftId: sug.shiftId || prev.shiftId,
                                gradeLevelId: sug.gradeLevelId || prev.gradeLevelId,
                                academicGroupId: '',
                              }));
                              setStep(1);
                              toast.info(
                                'Oferta ajustada al grado sugerido',
                                `Revisa o selecciona el grupo de ${sug.gradeName ?? 'grado sugerido'} en el Paso 1.`,
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                          >
                            Ajustar al grado sugerido
                          </button>
                        )}
                    </div>
                  )}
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

      {/* Modal rápido para corregir / asignar grupo activo antes de formalizar */}
      {fixGroupTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Asignar / Corregir Grupo antes de Formalizar
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  {fixGroupTarget.student.fullName} ({fixGroupTarget.enrollmentCode}) · Año{' '}
                  {fixGroupTarget.academicYear.yearCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFixGroupTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <FormField label="Sede Activa" required>
                <SearchableSelect
                  value={fixGroupForm.campusId}
                  onChange={(e) =>
                    setFixGroupForm((prev) => ({
                      campusId: e.target.value,
                      shiftId: '',
                      gradeLevelId:
                        fixTargetIsReturning && !fixAllowGradeChange
                          ? prev.gradeLevelId
                          : '',
                      academicGroupId: '',
                    }))
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="">Selecciona sede...</option>
                  {fixGroupCascade.campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Jornada Activa" required>
                <SearchableSelect
                  value={fixGroupForm.shiftId}
                  onChange={(e) =>
                    setFixGroupForm((prev) => ({
                      ...prev,
                      shiftId: e.target.value,
                      gradeLevelId:
                        fixTargetIsReturning && !fixAllowGradeChange
                          ? prev.gradeLevelId
                          : '',
                      academicGroupId: '',
                    }))
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="">Selecciona jornada...</option>
                  {fixGroupCascade.shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField
                label={
                  fixTargetIsReturning && !fixAllowGradeChange
                    ? 'Grado Activo (Bloqueado para Antiguo)'
                    : 'Grado Activo'
                }
                required
              >
                <SearchableSelect
                  value={fixGroupForm.gradeLevelId}
                  disabled={fixTargetIsReturning && !fixAllowGradeChange}
                  onChange={(e) =>
                    setFixGroupForm((prev) => ({
                      ...prev,
                      gradeLevelId: e.target.value,
                      academicGroupId: '',
                    }))
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="">Selecciona grado...</option>
                  {fixGroupCascade.grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Grupo Académico Activo" required>
                <SearchableSelect
                  value={fixGroupForm.academicGroupId}
                  onChange={(e) =>
                    setFixGroupForm((prev) => ({ ...prev, academicGroupId: e.target.value }))
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="">Selecciona grupo...</option>
                  {fixGroupCascade.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {formatAcademicGroupLabel(g)} ({g.enrolledCount}/{g.maxCapacity})
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              {fixTargetIsReturning && (
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={fixAllowGradeChange}
                    onChange={(e) => {
                      const allow = e.target.checked;
                      setFixAllowGradeChange(allow);
                      if (!allow && fixGroupTarget) {
                        setFixGroupForm((prev) => ({
                          ...prev,
                          gradeLevelId: fixGroupTarget.academicGroup.gradeLevel.id,
                          academicGroupId: '',
                        }));
                      }
                    }}
                  />
                  <Lock className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <span>
                    Permitir cambio de grado (<strong>corrección administrativa</strong> para estudiante Antiguo)
                  </span>
                </label>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3.5">
              <button
                type="button"
                onClick={() => setFixGroupTarget(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={fixingGroup || !fixGroupForm.academicGroupId}
                onClick={handleSaveFixedGroup}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                {fixingGroup ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {fixingGroup ? 'Guardando...' : 'Guardar Grupo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal rápido para asignar / crear acudiente sin salir de la bandeja */}
      <QuickGuardianModal
        enrollment={quickGuardianTarget}
        token={token}
        guardians={guardians}
        onClose={() => setQuickGuardianTarget(null)}
        onSaved={loadAll}
      />

      {/* Visor Ficha PDF oficial tras formalización directa 1-clic */}
      <EnrollmentSheetPreviewModal
        enrollment={previewSheetItem}
        token={token}
        schoolName={schoolName}
        onClose={() => setPreviewSheetItem(null)}
      />
    </div>
  );
}
