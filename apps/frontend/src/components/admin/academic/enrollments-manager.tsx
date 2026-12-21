'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  Briefcase,
  CheckCircle2,
  Contact,
  Eye,
  FileCheck2,
  Hash,
  HeartPulse,
  Home,
  Layers,
  Link2,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  Unlink,
  UserMinus,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  ENROLLMENT_STATUS_CATALOG,
  getAcademicYearStatusLabel,
  getEnrollmentOriginLabel,
  getStudentConditionFromOrigin,
  resolveAcademicYearStatus,
  type EnrollmentStatusCode,
} from '@cincod/shared-types';
import {
  compareSimatGroups,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  type InstitutionalSettings,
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
  EnrollmentItem,
  EnrollmentStatusCatalogItem,
  GuardianItem,
  StudentItem,
  WithdrawalCauseItem,
} from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';

export type EnrollmentsTabKey = 'ENROLLMENTS' | 'STUDENTS' | 'GUARDIANS' | 'CAUSES';

interface EnrollmentsManagerProps {
  token: string;
  schoolName?: string;
  initialTab?: EnrollmentsTabKey;
  singleView?: boolean;
  institutionalSettings?: InstitutionalSettings;
  initialFormalizeEnrollment?: EnrollmentItem | null;
  onClearFormalizeEnrollment?: () => void;
  onReturnToInscriptions?: () => void;
}

const ENROLLMENTS_VIEW_META: Record<EnrollmentsTabKey, { title: string; subtitle: string }> = {
  STUDENTS: {
    title: 'Estudiantes (Ficha Integral SIMAT)',
    subtitle:
      'Registra y actualiza la ficha demográfica, de salud, inclusión (PIAR / Decreto 1421), vínculo de acudientes y completitud SIMAT.',
  },
  GUARDIANS: {
    title: 'Acudientes y Responsables',
    subtitle:
      'Administra el directorio de padres, madres y acudientes legales con caracterización sociofamiliar compatible con SIMPADE.',
  },
  ENROLLMENTS: {
    title: 'Matrículas y Novedades',
    subtitle:
      'Formaliza matrículas con control transaccional de cupos, ejecuta traslados de grupo, registra retiros y monitorea alertas tempranas SIMPADE.',
  },
  CAUSES: {
    title: 'Causales de Retiro (SIMPADE)',
    subtitle:
      'Administra el catálogo de causales oficiales y propias para tipificar retiros estudiantiles y análisis de deserción SIMPADE.',
  },
};

const DOC_TYPES = ['RC', 'TI', 'CC', 'CE', 'PPT', 'NES', 'PASAPORTE', 'OTHER'] as const;
const BLOOD_TYPES = ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'] as const;
const RELATIONSHIPS = [
  'MADRE',
  'PADRE',
  'ABUELO',
  'TIO',
  'HERMANO',
  'ACUDIENTE_LEGAL',
  'OTRO',
] as const;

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

const RISK_BADGE: Record<string, string> = {
  LOW: 'bg-emerald-100 text-emerald-800',
  MEDIUM: 'bg-amber-100 text-amber-800',
  HIGH: 'bg-orange-100 text-orange-800',
  CRITICAL: 'bg-red-100 text-red-800',
};

function toDateInput(iso?: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

const EMPTY_STUDENT_FORM = {
  studentCode: '',
  documentType: 'TI',
  documentNumber: '',
  expDepartmentCode: '',
  expMunicipalityCode: '',
  firstName: '',
  middleName: '',
  lastName: '',
  secondLastName: '',
  birthDate: '',
  biologicalSex: 'UNSPECIFIED',
  birthCountryCode: 'CO',
  birthDivipolaCode: '',
  residenceAddress: '',
  residenceDivipola: '',
  residenceZone: 'URBANA',
  stratum: '',
  sisbenGroup: '',
  epsName: '',
  bloodType: '',
  ethnicGroup: '',
  indigenousReserve: '',
  disabilityType: '',
  exceptionalAbility: '',
  conflictVictim: false,
  hasPiar: false,
};

const EMPTY_GUARDIAN_FORM = {
  documentType: 'CC',
  documentNumber: '',
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  address: '',
  educationLevel: '',
  occupation: '',
};

export function EnrollmentsManager({
  token,
  schoolName,
  initialTab = 'ENROLLMENTS',
  singleView = false,
  institutionalSettings,
  initialFormalizeEnrollment = null,
  onClearFormalizeEnrollment,
  onReturnToInscriptions,
}: EnrollmentsManagerProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<EnrollmentsTabKey>(initialTab);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [years, setYears] = useState<AcademicYearItem[]>([]);
  const [groups, setGroups] = useState<AcademicGroupItem[]>([]);
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [guardians, setGuardians] = useState<GuardianItem[]>([]);
  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>([]);
  const [causes, setCauses] = useState<WithdrawalCauseItem[]>([]);
  const [statusCatalog, setStatusCatalog] = useState<EnrollmentStatusCatalogItem[]>(() =>
    ENROLLMENT_STATUS_CATALOG.map((s) => ({ ...s, estado: s.isActive ? 'Y' : 'N' })),
  );

  // Vistas LIST / BULK_ENROLL / FORM / TRANSFER / WITHDRAW / SIMPADE
  const [enrollView, setEnrollView] = useState<
    'LIST' | 'BULK_ENROLL' | 'FORM' | 'TRANSFER' | 'WITHDRAW' | 'SIMPADE'
  >('LIST');
  const [studentView, setStudentView] = useState<'LIST' | 'FORM'>('LIST');
  const [guardianView, setGuardianView] = useState<'LIST' | 'FORM'>('LIST');
  const [guardianSubTab, setGuardianSubTab] = useState<'IDENTITY' | 'SIMPADE'>('IDENTITY');
  const [causeView, setCauseView] = useState<'LIST' | 'FORM'>('LIST');

  // Filtros en cascada matrículas (Año → Sede → Jornada → Grado → Grupo + condición + alertas)
  const [yearFilter, setYearFilter] = useState('');
  const [campusFilter, setCampusFilter] = useState('');
  const [shiftFilter, setShiftFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [conditionFilter, setConditionFilter] = useState<'' | 'NUEVO' | 'ANTIGUO'>('');
  const [riskFilter, setRiskFilter] = useState('');
  const [onlyMissingGuardian, setOnlyMissingGuardian] = useState(false);
  const [formalizingRowId, setFormalizingRowId] = useState<string | null>(null);
  const [quickGuardianTarget, setQuickGuardianTarget] = useState<EnrollmentItem | null>(null);
  const [transferAllowGradeChange, setTransferAllowGradeChange] = useState(false);

  // Matrícula Masiva Independiente (Origen → Destino con bloqueo estricto de Grado)
  const [bulkOriginYearId, setBulkOriginYearId] = useState('');
  const [bulkOriginCampusId, setBulkOriginCampusId] = useState('');
  const [bulkOriginShiftId, setBulkOriginShiftId] = useState('');
  const [bulkOriginGradeId, setBulkOriginGradeId] = useState('');
  const [bulkOriginGroupId, setBulkOriginGroupId] = useState('');
  const [bulkOriginCondition, setBulkOriginCondition] = useState<'' | 'NUEVO' | 'ANTIGUO'>('');
  const [bulkOriginType, setBulkOriginType] = useState('');
  const [bulkOriginGuardianFilter, setBulkOriginGuardianFilter] = useState<'ALL' | 'WITH' | 'WITHOUT'>('ALL');
  const [bulkOriginSearch, setBulkOriginSearch] = useState('');
  // Destino (auto-precargado desde Origen; permite cambiar Sede, Jornada y Grupo, NUNCA el Grado)
  const [bulkDestCampusId, setBulkDestCampusId] = useState('');
  const [bulkDestShiftId, setBulkDestShiftId] = useState('');
  const [bulkDestGroupId, setBulkDestGroupId] = useState('');
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkEnrollResult, setBulkEnrollResult] = useState<BulkFormalizeResult | null>(null);

  // Modo Matrícula Express (1 paso para estudiante existente) vs Wizard 3 pasos
  const [newEnrollMode, setNewEnrollMode] = useState<'EXPRESS' | 'WIZARD'>('EXPRESS');
  const [expressDocType, setExpressDocType] = useState<(typeof DOC_TYPES)[number]>('TI');
  const [expressDocNumber, setExpressDocNumber] = useState('');
  const [expressLookupLoading, setExpressLookupLoading] = useState(false);
  const [expressStudent, setExpressStudent] = useState<StudentItem | null>(null);
  const [expressYearId, setExpressYearId] = useState('');
  const [expressCampusId, setExpressCampusId] = useState('');
  const [expressShiftId, setExpressShiftId] = useState('');
  const [expressGradeId, setExpressGradeId] = useState('');
  const [expressGroupId, setExpressGroupId] = useState('');
  const [expressIsRepeating, setExpressIsRepeating] = useState(false);

  // Visor preliminar PDF de Ficha de Matrícula (Fase 6 placeholder)
  const [sheetPreviewEnrollment, setSheetPreviewEnrollment] = useState<EnrollmentItem | null>(null);
  const [recentlyEnrolledId, setRecentlyEnrolledId] = useState<string | null>(null);

  // Asistente 3 pasos para Matrícula Directa o Formalización de Inscrito (INSCRITO → MATRICULADO)
  const [formalizingEnrollment, setFormalizingEnrollment] = useState<EnrollmentItem | null>(null);
  const [enrollStep, setEnrollStep] = useState<1 | 2 | 3>(1);
  const [wizardCampusId, setWizardCampusId] = useState('');
  const [wizardShiftId, setWizardShiftId] = useState('');
  const [wizardGradeId, setWizardGradeId] = useState('');
  const [studentInputMode, setStudentInputMode] = useState<'EXISTING' | 'NEW'>('EXISTING');
  const [inlineStudentForm, setInlineStudentForm] = useState({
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
  const [enrollGuardianDraft, setEnrollGuardianDraft] = useState<InlineGuardianDraft>(
    EMPTY_INLINE_GUARDIAN_DRAFT,
  );
  const [showWizardSimpade, setShowWizardSimpade] = useState(false);

  // Form Matrícula (Crear / Editar)
  const [editingEnrollment, setEditingEnrollment] = useState<EnrollmentItem | null>(null);
  const [enrollFormTab, setEnrollFormTab] = useState<'CORE' | 'SIMAT' | 'SIMPADE'>('CORE');
  const [enrollForm, setEnrollForm] = useState({
    studentId: '',
    academicYearId: '',
    academicGroupId: '',
    enrollmentCode: '',
    status: 'MATRICULADO' as EnrollmentStatusCode,
    simatExternalId: '',
    isRepeating: false,
    isOverAge: false,
    receivesPae: false,
    usesSchoolTransport: false,
    previousInstitution: '',
    housingType: '',
    hasInternet: '' as '' | 'true' | 'false',
    hasComputerOrTablet: '' as '' | 'true' | 'false',
    commuteMinutes: '',
    householdSize: '',
    priorAbsencesCount: 0,
    sensitiveNotes: '',
  });
  const [enrollErrors, setEnrollErrors] = useState<FieldErrors>({});

  // Pestaña Traslado (con filtros dependientes Sede → Jornada → Grado → Grupo Destino)
  const [transferTarget, setTransferTarget] = useState<EnrollmentItem | null>(null);
  const [transferCampusId, setTransferCampusId] = useState('');
  const [transferShiftId, setTransferShiftId] = useState('');
  const [transferGradeId, setTransferGradeId] = useState('');
  const [transferGroupId, setTransferGroupId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferErrors, setTransferErrors] = useState<FieldErrors>({});

  // Pestaña Retiro SIMPADE
  const [withdrawTarget, setWithdrawTarget] = useState<EnrollmentItem | null>(null);
  const [withdrawCauseId, setWithdrawCauseId] = useState('');
  const [withdrawDate, setWithdrawDate] = useState(new Date().toISOString().slice(0, 10));
  const [withdrawNotes, setWithdrawNotes] = useState('');
  const [withdrawErrors, setWithdrawErrors] = useState<FieldErrors>({});

  // Pestaña Perfil SIMPADE (incl. descifrado auditado AES-256-GCM)
  const [simpadeTarget, setSimpadeTarget] = useState<EnrollmentItem | null>(null);
  const [simpadeForm, setSimpadeForm] = useState({
    housingType: '',
    hasInternet: '' as '' | 'true' | 'false',
    hasComputerOrTablet: '' as '' | 'true' | 'false',
    commuteMinutes: '',
    householdSize: '',
    priorAbsencesCount: 0,
    sensitiveNotes: '',
  });
  const [decryptJustification, setDecryptJustification] = useState('');
  const [decryptedText, setDecryptedText] = useState<string | null>(null);

  // Form Estudiante (Ficha Integral SIMAT / Decreto 1421)
  const [studentFormTab, setStudentFormTab] = useState<'ID' | 'RESIDENCE' | 'INCLUSION' | 'GUARDIANS'>('ID');
  const [editingStudent, setEditingStudent] = useState<StudentItem | null>(null);
  const [studentForm, setStudentForm] = useState(EMPTY_STUDENT_FORM);
  const [studentErrors, setStudentErrors] = useState<FieldErrors>({});

  // Vincular acudiente en ficha de estudiante (con actualización rápida de contacto/residencia)
  const [linkGuardianId, setLinkGuardianId] = useState('');
  const [linkRelationship, setLinkRelationship] = useState('MADRE');
  const [linkIsPrimary, setLinkIsPrimary] = useState(true);
  const [linkIsPayer, setLinkIsPayer] = useState(true);
  const [linkCanPickUp, setLinkCanPickUp] = useState(true);
  const [linkUpdateAddress, setLinkUpdateAddress] = useState('');
  const [linkUpdatePhone, setLinkUpdatePhone] = useState('');
  const [linkUpdateEmail, setLinkUpdateEmail] = useState('');

  // Form Acudiente
  const [editingGuardianId, setEditingGuardianId] = useState<string | null>(null);
  const [guardianForm, setGuardianForm] = useState(EMPTY_GUARDIAN_FORM);
  const [guardianErrors, setGuardianErrors] = useState<FieldErrors>({});

  // Form Causa SIMPADE
  const [editingCauseId, setEditingCauseId] = useState<string | null>(null);
  const [causeForm, setCauseForm] = useState({
    simpadeCode: '',
    category: 'FAMILIAR',
    name: '',
    description: '',
    isActive: true,
  });
  const [causeErrors, setCauseErrors] = useState<FieldErrors>({});

  useEffect(() => {
    setActiveTab(initialTab);
    setEnrollView('LIST');
    setStudentView('LIST');
    setGuardianView('LIST');
    setCauseView('LIST');
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [yList, grpList, stList, gList, enrList, cList, statusList] = await Promise.all([
        apiFetch<AcademicYearItem[]>('/api/academic/years', { token }),
        apiFetch<AcademicGroupItem[]>('/api/academic/groups?onlyActive=true', { token }),
        apiFetch<StudentItem[]>('/api/students', { token }),
        apiFetch<GuardianItem[]>('/api/guardians', { token }),
        apiFetch<EnrollmentItem[]>('/api/enrollments', { token }),
        apiFetch<WithdrawalCauseItem[]>('/api/enrollments/withdrawal-causes', { token }),
        apiFetch<EnrollmentStatusCatalogItem[]>('/api/enrollments/statuses', { token }).catch(
          () => ENROLLMENT_STATUS_CATALOG.map((s) => ({ ...s, estado: s.isActive ? ('Y' as const) : ('N' as const) })),
        ),
      ]);
      setYears(yList);
      setGroups([...grpList].sort(compareSimatGroups));
      setStudents(stList);
      setGuardians(gList);
      setEnrollments(enrList);
      setCauses(cList);
      setStatusCatalog(statusList);

      const curYear =
        yList.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE') ??
        yList.find((y) => resolveAcademicYearStatus(y) !== 'INSCRIPCION') ??
        yList[0];
      const insYear = yList.find((y) => resolveAcademicYearStatus(y) === 'INSCRIPCION') ?? null;
      if (curYear) {
        setYearFilter((prev) => prev || curYear.id);
      }
      const preferredActiveEnrollYear = insYear ?? curYear;
      if (preferredActiveEnrollYear) {
        setBulkOriginYearId((prev) => prev || preferredActiveEnrollYear.id);
        setExpressYearId((prev) => prev || preferredActiveEnrollYear.id);
      }

      setEditingStudent((prev) => (prev ? stList.find((s) => s.id === prev.id) ?? null : null));
    } catch (err) {
      toast.error(
        'Error cargando matrículas y estudiantes',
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

  function scrollTopSmooth() {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  // ---------------------------------------------------------------------------
  // MATRÍCULAS (CREAR / EDITAR / TRASLADAR / RETIRAR / SIMPADE)
  // ---------------------------------------------------------------------------

  function openNewEnrollment() {
    const insYear = years.find((y) => resolveAcademicYearStatus(y) === 'INSCRIPCION');
    const curYear = years.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE');
    const defaultActiveYear = insYear ?? curYear ?? years.find((y) => !y.isClosed);
    const targetYearId =
      (yearFilter &&
      years.some((y) => y.id === yearFilter && resolveAcademicYearStatus(y) !== 'FINALIZADO')
        ? yearFilter
        : defaultActiveYear?.id) || '';
    const cascadeInit = deriveAcademicCascade(
      groups,
      { academicYearId: targetYearId },
      { onlyActive: true },
    );
    const nextCampusId =
      campusFilter && cascadeInit.campuses.some((c) => c.id === campusFilter)
        ? campusFilter
        : cascadeInit.campuses[0]?.id || '';
    const cascadeAfterCampus = deriveAcademicCascade(
      groups,
      { academicYearId: targetYearId, campusId: nextCampusId },
      { onlyActive: true },
    );
    const nextShiftId =
      shiftFilter && cascadeAfterCampus.shifts.some((s) => s.id === shiftFilter)
        ? shiftFilter
        : cascadeAfterCampus.shifts[0]?.id || '';
    const cascadeAfterShift = deriveAcademicCascade(
      groups,
      { academicYearId: targetYearId, campusId: nextCampusId, shiftId: nextShiftId },
      { onlyActive: true },
    );
    const nextGradeId =
      gradeFilter && cascadeAfterShift.grades.some((g) => g.id === gradeFilter)
        ? gradeFilter
        : cascadeAfterShift.grades[0]?.id || '';
    const cascadeAfterGrade = deriveAcademicCascade(
      groups,
      {
        academicYearId: targetYearId,
        campusId: nextCampusId,
        shiftId: nextShiftId,
        gradeLevelId: nextGradeId,
      },
      { onlyActive: true },
    );
    const firstGrp = cascadeAfterGrade.groups[0];
    setEditingEnrollment(null);
    setFormalizingEnrollment(null);
    onClearFormalizeEnrollment?.();
    setWizardCampusId(nextCampusId);
    setWizardShiftId(nextShiftId);
    setWizardGradeId(nextGradeId);
    setStudentInputMode('EXISTING');
    setInlineStudentForm({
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
    setEnrollGuardianDraft(EMPTY_INLINE_GUARDIAN_DRAFT);
    setShowWizardSimpade(false);
    setEnrollStep(1);
    setEnrollForm({
      studentId: '',
      academicYearId: targetYearId,
      academicGroupId: firstGrp?.id || '',
      enrollmentCode: '',
      status: 'MATRICULADO',
      simatExternalId: '',
      isRepeating: false,
      isOverAge: false,
      receivesPae: false,
      usesSchoolTransport: false,
      previousInstitution: '',
      housingType: '',
      hasInternet: '',
      hasComputerOrTablet: '',
      commuteMinutes: '',
      householdSize: '',
      priorAbsencesCount: 0,
      sensitiveNotes: '',
    });
    setEnrollErrors({});
    setEnrollFormTab('CORE');
    setEnrollView('FORM');
    scrollTopSmooth();
  }

  const openFormalizeEnrollment = useCallback(
    (ins: EnrollmentItem) => {
      setActiveTab('ENROLLMENTS');
      setEditingEnrollment(null);
      setFormalizingEnrollment(ins);
      setWizardCampusId(ins.academicGroup.campus.id);
      setWizardShiftId(ins.academicGroup.shift.id);
      setWizardGradeId(ins.academicGroup.gradeLevel.id);
      setStudentInputMode('EXISTING');
      setEnrollGuardianDraft(EMPTY_INLINE_GUARDIAN_DRAFT);
      setShowWizardSimpade(false);
      setEnrollStep(1);
      setEnrollForm({
        studentId: ins.studentId,
        academicYearId: ins.academicYearId,
        academicGroupId: ins.academicGroupId,
        enrollmentCode: ins.enrollmentCode,
        status: 'MATRICULADO',
        simatExternalId: ins.simatExternalId ?? '',
        isRepeating: ins.isRepeating,
        isOverAge: ins.isOverAge,
        receivesPae: ins.receivesPae,
        usesSchoolTransport: ins.usesSchoolTransport,
        previousInstitution: ins.previousInstitution ?? '',
        housingType: ins.simpadeProfile?.housingType ?? '',
        hasInternet:
          ins.simpadeProfile?.hasInternet === true
            ? 'true'
            : ins.simpadeProfile?.hasInternet === false
              ? 'false'
              : '',
        hasComputerOrTablet:
          ins.simpadeProfile?.hasComputerOrTablet === true
            ? 'true'
            : ins.simpadeProfile?.hasComputerOrTablet === false
              ? 'false'
              : '',
        commuteMinutes:
          ins.simpadeProfile?.commuteMinutes !== null &&
          ins.simpadeProfile?.commuteMinutes !== undefined
            ? String(ins.simpadeProfile.commuteMinutes)
            : '',
        householdSize:
          ins.simpadeProfile?.householdSize !== null &&
          ins.simpadeProfile?.householdSize !== undefined
            ? String(ins.simpadeProfile.householdSize)
            : '',
        priorAbsencesCount: ins.simpadeProfile?.priorAbsencesCount ?? 0,
        sensitiveNotes: '',
      });
      setEnrollErrors({});
      setEnrollView('FORM');
      scrollTopSmooth();
    },
    [],
  );

  useEffect(() => {
    if (initialFormalizeEnrollment && !loading) {
      openFormalizeEnrollment(initialFormalizeEnrollment);
    }
  }, [initialFormalizeEnrollment, loading, openFormalizeEnrollment]);

  function openEditEnrollment(e: EnrollmentItem) {
    setEditingEnrollment(e);
    setEnrollForm({
      studentId: e.studentId,
      academicYearId: e.academicYearId,
      academicGroupId: e.academicGroupId,
      enrollmentCode: e.enrollmentCode,
      status: e.status === 'RETIRADO' ? 'MATRICULADO' : e.status,
      simatExternalId: e.simatExternalId ?? '',
      isRepeating: e.isRepeating,
      isOverAge: e.isOverAge,
      receivesPae: e.receivesPae,
      usesSchoolTransport: e.usesSchoolTransport,
      previousInstitution: e.previousInstitution ?? '',
      housingType: e.simpadeProfile?.housingType ?? '',
      hasInternet:
        e.simpadeProfile?.hasInternet === true
          ? 'true'
          : e.simpadeProfile?.hasInternet === false
            ? 'false'
            : '',
      hasComputerOrTablet:
        e.simpadeProfile?.hasComputerOrTablet === true
          ? 'true'
          : e.simpadeProfile?.hasComputerOrTablet === false
            ? 'false'
            : '',
      commuteMinutes:
        e.simpadeProfile?.commuteMinutes !== null && e.simpadeProfile?.commuteMinutes !== undefined
          ? String(e.simpadeProfile.commuteMinutes)
          : '',
      householdSize:
        e.simpadeProfile?.householdSize !== null && e.simpadeProfile?.householdSize !== undefined
          ? String(e.simpadeProfile.householdSize)
          : '',
      priorAbsencesCount: e.simpadeProfile?.priorAbsencesCount ?? 0,
      sensitiveNotes: '',
    });
    setEnrollErrors({});
    setEnrollFormTab('SIMAT');
    setEnrollView('FORM');
    scrollTopSmooth();
  }

  async function submitEnrollment(e: FormEvent) {
    e.preventDefault();

    if (editingEnrollment) {
      setEnrollErrors({});
      setSaving(true);
      try {
        await apiFetch(`/api/enrollments/${editingEnrollment.id}`, {
          method: 'PATCH',
          token,
          body: {
            ...(editingEnrollment.status !== 'RETIRADO' ? { status: enrollForm.status } : {}),
            simatExternalId: enrollForm.simatExternalId.trim() || null,
            isRepeating: enrollForm.isRepeating,
            isOverAge: enrollForm.isOverAge,
            receivesPae: enrollForm.receivesPae,
            usesSchoolTransport: enrollForm.usesSchoolTransport,
            previousInstitution: enrollForm.previousInstitution.trim() || null,
          },
        });
        toast.success('Matrícula actualizada', `${editingEnrollment.enrollmentCode} fue guardada.`);
        await loadAll();
        setEditingEnrollment(null);
        setEnrollView('LIST');
      } catch (err) {
        setEnrollErrors(extractFieldErrors(err));
        toast.error('Error actualizando matrícula', err instanceof Error ? err.message : '');
      } finally {
        setSaving(false);
      }
      return;
    }

    const guardianErr = validateInlineGuardianDraft(enrollGuardianDraft);
    if (guardianErr) {
      toast.warning('Revisa los datos del acudiente', guardianErr);
      return;
    }

    const guardianPayload = toInlineGuardianPayload(enrollGuardianDraft);
    const simpadePayload = {
      housingType: enrollForm.housingType.trim() || null,
      hasInternet: enrollForm.hasInternet === '' ? null : enrollForm.hasInternet === 'true',
      hasComputerOrTablet:
        enrollForm.hasComputerOrTablet === '' ? null : enrollForm.hasComputerOrTablet === 'true',
      commuteMinutes: enrollForm.commuteMinutes ? Number(enrollForm.commuteMinutes) : null,
      householdSize: enrollForm.householdSize ? Number(enrollForm.householdSize) : null,
      priorAbsencesCount: Number(enrollForm.priorAbsencesCount) || 0,
      sensitiveNotes: enrollForm.sensitiveNotes.trim() || null,
    };

    // Caso A: Formalización de una inscripción existente (INSCRITO → MATRICULADO)
    if (formalizingEnrollment) {
      if (!enrollForm.academicGroupId) {
        setEnrollStep(1);
        toast.warning('Grupo obligatorio', 'Selecciona el grupo definitivo para formalizar.');
        return;
      }
      setEnrollErrors({});
      setSaving(true);
      try {
        const formalized = await apiFetch<{
          id: string;
          enrollmentCode: string;
          missingGuardianWarning?: boolean;
          simpadeProfile?: { riskLevel: string };
        }>(`/api/enrollments/${formalizingEnrollment.id}/formalize`, {
          method: 'POST',
          token,
          body: {
            academicGroupId: enrollForm.academicGroupId,
            simatExternalId: enrollForm.simatExternalId.trim() || null,
            isRepeating: enrollForm.isRepeating,
            isOverAge: enrollForm.isOverAge,
            receivesPae: enrollForm.receivesPae,
            usesSchoolTransport: enrollForm.usesSchoolTransport,
            previousInstitution: enrollForm.previousInstitution.trim() || null,
            simpadeProfile: simpadePayload,
            guardian: guardianPayload,
          },
        });
        toast.success(
          'Matrícula formalizada (FOR UPDATE)',
          formalized.missingGuardianWarning
            ? `${formalized.enrollmentCode} activa · Aviso: falta asignar acudiente principal.`
            : `${formalized.enrollmentCode} activa · Riesgo SIMPADE: ${formalized.simpadeProfile?.riskLevel ?? 'LOW'}`,
        );
        setRecentlyEnrolledId(formalized.id);
        setFormalizingEnrollment(null);
        onClearFormalizeEnrollment?.();
        await loadAll();
        setEnrollView('LIST');
      } catch (err) {
        setEnrollErrors(extractFieldErrors(err));
        toast.error('No se pudo formalizar la matrícula', err instanceof Error ? err.message : '');
      } finally {
        setSaving(false);
      }
      return;
    }

    // Caso B: Matrícula directa (sin requerir inscripción previa, con estudiante existente o inline)
    const errs: FieldErrors = {};
    if (!enrollForm.academicYearId) errs.academicYearId = 'Selecciona un año lectivo.';
    if (!enrollForm.academicGroupId) errs.academicGroupId = 'Selecciona un grupo con cupo disponible.';
    if (studentInputMode === 'EXISTING' && !enrollForm.studentId) {
      errs.studentId = 'Selecciona un estudiante.';
    }
    if (studentInputMode === 'NEW') {
      if (inlineStudentForm.documentNumber.trim().length < 4) {
        errs.documentNumber = 'Documento mínimo 4 caracteres.';
      }
      if (inlineStudentForm.firstName.trim().length < 2) errs.firstName = 'Primer nombre obligatorio.';
      if (inlineStudentForm.lastName.trim().length < 2) errs.lastName = 'Primer apellido obligatorio.';
      if (!inlineStudentForm.birthDate) errs.birthDate = 'Fecha de nacimiento obligatoria.';
    }
    if (Object.keys(errs).length > 0) {
      setEnrollErrors(errs);
      setEnrollStep(errs.academicYearId || errs.academicGroupId ? 1 : 2);
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de matricular.');
      return;
    }

    const payload = {
      ...(studentInputMode === 'EXISTING'
        ? { studentId: enrollForm.studentId }
        : {
            student: {
              documentType: inlineStudentForm.documentType,
              documentNumber: inlineStudentForm.documentNumber.trim(),
              firstName: inlineStudentForm.firstName.trim(),
              middleName: inlineStudentForm.middleName.trim() || null,
              lastName: inlineStudentForm.lastName.trim(),
              secondLastName: inlineStudentForm.secondLastName.trim() || null,
              birthDate: inlineStudentForm.birthDate,
              biologicalSex: inlineStudentForm.biologicalSex,
              residenceAddress: inlineStudentForm.residenceAddress.trim() || null,
              residenceZone: inlineStudentForm.residenceZone || null,
            },
          }),
      guardian: guardianPayload,
      academicYearId: enrollForm.academicYearId,
      academicGroupId: enrollForm.academicGroupId,
      ...(enrollForm.enrollmentCode.trim()
        ? { enrollmentCode: enrollForm.enrollmentCode.trim().toUpperCase() }
        : {}),
      status: 'MATRICULADO' as const,
      simatExternalId: enrollForm.simatExternalId.trim() || null,
      isRepeating: enrollForm.isRepeating,
      isOverAge: enrollForm.isOverAge,
      receivesPae: enrollForm.receivesPae,
      usesSchoolTransport: enrollForm.usesSchoolTransport,
      previousInstitution: enrollForm.previousInstitution.trim() || null,
      simpadeProfile: simpadePayload,
    };

    setEnrollErrors({});
    setSaving(true);
    try {
      const created = await apiFetch<{
        id: string;
        enrollmentCode: string;
        missingGuardianWarning?: boolean;
        simpadeProfile?: { riskLevel: string };
      }>('/api/enrollments', { method: 'POST', token, body: payload });
      toast.success(
        'Matrícula registrada (FOR UPDATE)',
        created.missingGuardianWarning
          ? `Código ${created.enrollmentCode} · Aviso: falta asignar acudiente principal.`
          : `Código ${created.enrollmentCode} · Riesgo SIMPADE: ${created.simpadeProfile?.riskLevel ?? 'LOW'}`,
      );
      setRecentlyEnrolledId(created.id);
      await loadAll();
      setEnrollView('LIST');
    } catch (err) {
      setEnrollErrors(extractFieldErrors(err));
      toast.error('No se pudo matricular al estudiante', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  function openTransferTab(enr: EnrollmentItem) {
    setTransferTarget(enr);
    setTransferCampusId(enr.academicGroup.campus.id);
    setTransferShiftId(enr.academicGroup.shift.id);
    setTransferGradeId(enr.academicGroup.gradeLevel.id);
    setTransferGroupId('');
    setTransferAllowGradeChange(false);
    setTransferReason('');
    setTransferErrors({});
    setEnrollView('TRANSFER');
    scrollTopSmooth();
  }

  async function submitTransfer(e: FormEvent) {
    e.preventDefault();
    if (!transferTarget) return;
    if (!transferGroupId) {
      setTransferErrors({ targetAcademicGroupId: 'Debes seleccionar el grupo destino.' });
      return;
    }
    if (transferAllowGradeChange && transferReason.trim().length < 5) {
      setTransferErrors({
        reason: 'Para cambiar de grado en un traslado debes indicar un motivo (mínimo 5 caracteres).',
      });
      return;
    }
    setTransferErrors({});
    setSaving(true);
    try {
      await apiFetch(`/api/enrollments/${transferTarget.id}/transfer`, {
        method: 'PATCH',
        token,
        body: {
          targetAcademicGroupId: transferGroupId,
          reason: transferReason.trim() || undefined,
          allowGradeChange: transferAllowGradeChange,
        },
      });
      toast.success(
        'Traslado atómico completado',
        `${transferTarget.student.fullName} fue reasignado con control FOR UPDATE.`,
      );
      await loadAll();
      setTransferTarget(null);
      setEnrollView('LIST');
    } catch (err) {
      setTransferErrors(extractFieldErrors(err));
      toast.error('No se pudo realizar el traslado', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  function openWithdrawTab(enr: EnrollmentItem) {
    setWithdrawTarget(enr);
    setWithdrawCauseId(causes.find((c) => c.isActive)?.id ?? '');
    setWithdrawDate(new Date().toISOString().slice(0, 10));
    setWithdrawNotes('');
    setWithdrawErrors({});
    setEnrollView('WITHDRAW');
    scrollTopSmooth();
  }

  async function submitWithdraw(e: FormEvent) {
    e.preventDefault();
    if (!withdrawTarget) return;
    if (!withdrawCauseId) {
      setWithdrawErrors({ withdrawalCauseId: 'Debes seleccionar una causa de retiro SIMPADE.' });
      return;
    }
    setWithdrawErrors({});
    setSaving(true);
    try {
      await apiFetch(`/api/enrollments/${withdrawTarget.id}/withdraw`, {
        method: 'PATCH',
        token,
        body: {
          withdrawalCauseId: withdrawCauseId,
          withdrawnAt: withdrawDate,
          withdrawalNotes: withdrawNotes.trim() || null,
        },
      });
      toast.success(
        'Retiro SIMPADE registrado',
        `${withdrawTarget.student.fullName} pasó a estado RETIRADO y el cupo fue liberado.`,
      );
      await loadAll();
      setWithdrawTarget(null);
      setEnrollView('LIST');
    } catch (err) {
      setWithdrawErrors(extractFieldErrors(err));
      toast.error('Error registrando retiro', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  function openSimpadeTab(enr: EnrollmentItem) {
    setSimpadeTarget(enr);
    setDecryptedText(null);
    setDecryptJustification('');
    const sp = enr.simpadeProfile;
    setSimpadeForm({
      housingType: sp?.housingType ?? '',
      hasInternet: sp?.hasInternet === true ? 'true' : sp?.hasInternet === false ? 'false' : '',
      hasComputerOrTablet:
        sp?.hasComputerOrTablet === true ? 'true' : sp?.hasComputerOrTablet === false ? 'false' : '',
      commuteMinutes: sp?.commuteMinutes !== null && sp?.commuteMinutes !== undefined ? String(sp.commuteMinutes) : '',
      householdSize: sp?.householdSize !== null && sp?.householdSize !== undefined ? String(sp.householdSize) : '',
      priorAbsencesCount: sp?.priorAbsencesCount ?? 0,
      sensitiveNotes: '',
    });
    setEnrollView('SIMPADE');
    scrollTopSmooth();
  }

  async function submitSimpade(e: FormEvent) {
    e.preventDefault();
    if (!simpadeTarget) return;
    setSaving(true);
    try {
      const updated = await apiFetch<{ riskLevel: string; riskScore: number }>(
        `/api/enrollments/${simpadeTarget.id}/simpade`,
        {
          method: 'PUT',
          token,
          body: {
            housingType: simpadeForm.housingType.trim() || null,
            hasInternet: simpadeForm.hasInternet === '' ? null : simpadeForm.hasInternet === 'true',
            hasComputerOrTablet:
              simpadeForm.hasComputerOrTablet === '' ? null : simpadeForm.hasComputerOrTablet === 'true',
            commuteMinutes: simpadeForm.commuteMinutes ? Number(simpadeForm.commuteMinutes) : null,
            householdSize: simpadeForm.householdSize ? Number(simpadeForm.householdSize) : null,
            priorAbsencesCount: Number(simpadeForm.priorAbsencesCount) || 0,
            ...(simpadeForm.sensitiveNotes.trim()
              ? { sensitiveNotes: simpadeForm.sensitiveNotes.trim() }
              : {}),
          },
        },
      );
      toast.success(
        'Perfil SIMPADE actualizado',
        `Riesgo recalculado: ${updated.riskLevel} (${updated.riskScore}/100).`,
      );
      await loadAll();
      setSimpadeTarget(null);
      setEnrollView('LIST');
    } catch (err) {
      toast.error('Error guardando perfil SIMPADE', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDecryptSimpadeNotes() {
    if (!simpadeTarget) return;
    if (decryptJustification.trim().length < 10) {
      toast.warning(
        'Justificación obligatoria (ABAC-06)',
        'Escribe al menos 10 caracteres explicando el motivo de consulta para aud_datos_sensibles.',
      );
      return;
    }
    try {
      const res = await apiFetch<{ sensitiveNotes: string | null }>(
        `/api/enrollments/${simpadeTarget.id}/simpade/sensitive`,
        {
          method: 'POST',
          token,
          body: { justification: decryptJustification.trim() },
        },
      );
      setDecryptedText(res.sensitiveNotes ?? '(Sin notas sensibles registradas)');
      toast.info('Acceso auditado en aud_datos_sensibles', 'Contenido descifrado con AES-256-GCM.');
    } catch (err) {
      toast.error('No se pudo descifrar', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // ESTUDIANTES (FICHA INTEGRAL SIMAT / DECRETO 1421)
  // ---------------------------------------------------------------------------

  function openNewStudent() {
    setEditingStudent(null);
    setStudentForm(EMPTY_STUDENT_FORM);
    setStudentErrors({});
    setStudentFormTab('ID');
    setStudentView('FORM');
    scrollTopSmooth();
  }

  function openEditStudent(s: StudentItem) {
    setEditingStudent(s);
    setStudentForm({
      studentCode: s.studentCode,
      documentType: s.documentType,
      documentNumber: s.documentNumber,
      expDepartmentCode: s.expDepartmentCode ?? '',
      expMunicipalityCode: s.expMunicipalityCode ?? '',
      firstName: s.firstName,
      middleName: s.middleName ?? '',
      lastName: s.lastName,
      secondLastName: s.secondLastName ?? '',
      birthDate: toDateInput(s.birthDate),
      biologicalSex: s.biologicalSex,
      birthCountryCode: s.birthCountryCode || 'CO',
      birthDivipolaCode: s.birthDivipolaCode ?? '',
      residenceAddress: s.residenceAddress ?? '',
      residenceDivipola: s.residenceDivipola ?? '',
      residenceZone: s.residenceZone ?? 'URBANA',
      stratum: s.stratum !== null && s.stratum !== undefined ? String(s.stratum) : '',
      sisbenGroup: s.sisbenGroup ?? '',
      epsName: s.epsName ?? '',
      bloodType: s.bloodType ?? '',
      ethnicGroup: s.ethnicGroup ?? '',
      indigenousReserve: s.indigenousReserve ?? '',
      disabilityType: s.disabilityType ?? '',
      exceptionalAbility: s.exceptionalAbility ?? '',
      conflictVictim: s.conflictVictim,
      hasPiar: s.hasPiar,
    });
    setStudentErrors({});
    setStudentFormTab('ID');
    setStudentView('FORM');
    scrollTopSmooth();
  }

  async function submitStudent(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (studentForm.documentNumber.trim().length < 4) errs.documentNumber = 'Mínimo 4 caracteres.';
    if (studentForm.firstName.trim().length < 2) errs.firstName = 'Primer nombre obligatorio.';
    if (studentForm.lastName.trim().length < 2) errs.lastName = 'Primer apellido obligatorio.';
    if (!studentForm.birthDate) errs.birthDate = 'Fecha de nacimiento obligatoria.';
    if (Object.keys(errs).length > 0) {
      setStudentErrors(errs);
      setStudentFormTab('ID');
      toast.warning('Revisa los campos marcados', 'Corrige los errores antes de guardar la ficha.');
      return;
    }

    const payload = {
      ...(studentForm.studentCode.trim()
        ? { studentCode: studentForm.studentCode.trim().toUpperCase() }
        : {}),
      documentType: studentForm.documentType,
      documentNumber: studentForm.documentNumber.trim(),
      expDepartmentCode: studentForm.expDepartmentCode.trim() || null,
      expMunicipalityCode: studentForm.expMunicipalityCode.trim() || null,
      firstName: studentForm.firstName.trim(),
      middleName: studentForm.middleName.trim() || null,
      lastName: studentForm.lastName.trim(),
      secondLastName: studentForm.secondLastName.trim() || null,
      birthDate: studentForm.birthDate,
      biologicalSex: studentForm.biologicalSex,
      birthCountryCode: studentForm.birthCountryCode.trim().toUpperCase() || 'CO',
      birthDivipolaCode: studentForm.birthDivipolaCode.trim() || null,
      residenceAddress: studentForm.residenceAddress.trim() || null,
      residenceDivipola: studentForm.residenceDivipola.trim() || null,
      residenceZone: studentForm.residenceZone || null,
      stratum: studentForm.stratum !== '' ? Number(studentForm.stratum) : null,
      sisbenGroup: studentForm.sisbenGroup.trim() || null,
      epsName: studentForm.epsName.trim() || null,
      bloodType: studentForm.bloodType || null,
      ethnicGroup: studentForm.ethnicGroup.trim() || null,
      indigenousReserve: studentForm.indigenousReserve.trim() || null,
      disabilityType: studentForm.disabilityType.trim() || null,
      exceptionalAbility: studentForm.exceptionalAbility.trim() || null,
      conflictVictim: studentForm.conflictVictim,
      hasPiar: studentForm.hasPiar,
    };

    setStudentErrors({});
    setSaving(true);
    try {
      if (editingStudent) {
        await apiFetch(`/api/students/${editingStudent.id}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Ficha estudiantil actualizada', `${payload.firstName} ${payload.lastName}`);
      } else {
        const created = await apiFetch<StudentItem>('/api/students', {
          method: 'POST',
          token,
          body: payload,
        });
        toast.success(
          'Estudiante registrado',
          `Código ${created.studentCode} · Ya puedes vincular acudientes y matricularlo.`,
        );
      }
      await loadAll();
      setEditingStudent(null);
      setStudentView('LIST');
    } catch (err) {
      setStudentErrors(extractFieldErrors(err));
      toast.error('Error guardando estudiante', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleLinkGuardian(e: FormEvent) {
    e.preventDefault();
    if (!editingStudent || !linkGuardianId) return;
    try {
      await apiFetch(`/api/students/${editingStudent.id}/guardians`, {
        method: 'POST',
        token,
        body: {
          guardianId: linkGuardianId,
          relationship: linkRelationship,
          isPrimaryGuardian: linkIsPrimary,
          isFinancialPayer: linkIsPayer,
          canPickUp: linkCanPickUp,
          updateContact: {
            address: linkUpdateAddress.trim() || null,
            phone: linkUpdatePhone.trim() || null,
            email: linkUpdateEmail.trim() ? linkUpdateEmail.trim().toLowerCase() : null,
          },
        },
      });
      toast.success(
        'Acudiente vinculado',
        'Relación familiar y datos de residencia/contacto actualizados.',
      );
      setLinkGuardianId('');
      setLinkUpdateAddress('');
      setLinkUpdatePhone('');
      setLinkUpdateEmail('');
      await loadAll();
    } catch (err) {
      toast.error('Error vinculando acudiente', err instanceof Error ? err.message : '');
    }
  }

  async function handleSetPrimaryGuardian(guardianId: string) {
    if (!editingStudent) return;
    try {
      await apiFetch(`/api/students/${editingStudent.id}/guardians/${guardianId}/primary`, {
        method: 'PATCH',
        token,
      });
      toast.success(
        'Acudiente principal actualizado',
        'Se mantuvo la regla de un único acudiente principal.',
      );
      await loadAll();
    } catch (err) {
      toast.error('No se pudo cambiar el acudiente principal', err instanceof Error ? err.message : '');
    }
  }

  async function handleUnlinkGuardian(guardianId: string) {
    if (!editingStudent) return;
    try {
      const res = await apiFetch<{ promotedGuardianId?: string | null }>(
        `/api/students/${editingStudent.id}/guardians/${guardianId}`,
        { method: 'DELETE', token },
      );
      toast.success(
        'Acudiente desvinculado',
        res.promotedGuardianId
          ? 'Otro acudiente restante fue promovido automáticamente a principal.'
          : undefined,
      );
      await loadAll();
    } catch (err) {
      toast.error('Error desvinculando acudiente', err instanceof Error ? err.message : '');
    }
  }

  async function handleDeleteStudent(s: StudentItem) {
    try {
      await apiFetch(`/api/students/${s.id}`, { method: 'DELETE', token });
      toast.success('Estudiante archivado', s.fullName);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo archivar el estudiante', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // ACUDIENTES
  // ---------------------------------------------------------------------------

  function openNewGuardian() {
    setEditingGuardianId(null);
    setGuardianForm(EMPTY_GUARDIAN_FORM);
    setGuardianErrors({});
    setGuardianSubTab('IDENTITY');
    setGuardianView('FORM');
    scrollTopSmooth();
  }

  function openEditGuardian(g: GuardianItem) {
    setEditingGuardianId(g.id);
    setGuardianForm({
      documentType: g.documentType,
      documentNumber: g.documentNumber,
      firstName: g.firstName,
      lastName: g.lastName,
      email: g.email ?? '',
      phone: g.phone ?? '',
      address: g.address ?? '',
      educationLevel: g.educationLevel ?? '',
      occupation: g.occupation ?? '',
    });
    setGuardianErrors({});
    setGuardianSubTab('IDENTITY');
    setGuardianView('FORM');
    scrollTopSmooth();
  }

  async function submitGuardian(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (guardianForm.documentNumber.trim().length < 4) errs.documentNumber = 'Mínimo 4 caracteres.';
    if (guardianForm.firstName.trim().length < 2) errs.firstName = 'Nombre obligatorio.';
    if (guardianForm.lastName.trim().length < 2) errs.lastName = 'Apellido obligatorio.';
    if (guardianForm.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianForm.email.trim())) {
      errs.email = 'Correo electrónico inválido.';
    }
    if (Object.keys(errs).length > 0) {
      setGuardianErrors(errs);
      setGuardianSubTab('IDENTITY');
      toast.warning('Revisa los campos marcados');
      return;
    }

    const payload = {
      documentType: guardianForm.documentType,
      documentNumber: guardianForm.documentNumber.trim(),
      firstName: guardianForm.firstName.trim(),
      lastName: guardianForm.lastName.trim(),
      email: guardianForm.email.trim() ? guardianForm.email.trim().toLowerCase() : null,
      phone: guardianForm.phone.trim() || null,
      address: guardianForm.address.trim() || null,
      educationLevel: guardianForm.educationLevel.trim() || null,
      occupation: guardianForm.occupation.trim() || null,
    };

    setGuardianErrors({});
    setSaving(true);
    try {
      if (editingGuardianId) {
        await apiFetch(`/api/guardians/${editingGuardianId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Acudiente actualizado', `${payload.firstName} ${payload.lastName}`);
      } else {
        await apiFetch('/api/guardians', { method: 'POST', token, body: payload });
        toast.success('Acudiente creado', `${payload.firstName} ${payload.lastName}`);
      }
      await loadAll();
      setEditingGuardianId(null);
      setGuardianView('LIST');
    } catch (err) {
      setGuardianErrors(extractFieldErrors(err));
      toast.error('Error guardando acudiente', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteGuardian(g: GuardianItem) {
    try {
      await apiFetch(`/api/guardians/${g.id}`, { method: 'DELETE', token });
      toast.success('Acudiente archivado', `${g.firstName} ${g.lastName}`);
      await loadAll();
    } catch (err) {
      toast.error('No se pudo eliminar el acudiente', err instanceof Error ? err.message : '');
    }
  }

  // ---------------------------------------------------------------------------
  // CAUSAS DE RETIRO SIMPADE
  // ---------------------------------------------------------------------------

  function openNewCause() {
    setEditingCauseId(null);
    setCauseForm({ simpadeCode: '', category: 'FAMILIAR', name: '', description: '', isActive: true });
    setCauseErrors({});
    setCauseView('FORM');
    scrollTopSmooth();
  }

  function openEditCause(c: WithdrawalCauseItem) {
    setEditingCauseId(c.id);
    setCauseForm({
      simpadeCode: c.simpadeCode,
      category: c.category,
      name: c.name,
      description: c.description ?? '',
      isActive: c.isActive,
    });
    setCauseErrors({});
    setCauseView('FORM');
    scrollTopSmooth();
  }

  async function submitCause(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (causeForm.simpadeCode.trim().length < 2) errs.simpadeCode = 'Código obligatorio.';
    if (causeForm.name.trim().length < 3) errs.name = 'Nombre mínimo 3 caracteres.';
    if (Object.keys(errs).length > 0) {
      setCauseErrors(errs);
      return;
    }

    const payload = {
      simpadeCode: causeForm.simpadeCode.trim().toUpperCase(),
      category: causeForm.category.trim().toUpperCase(),
      name: causeForm.name.trim(),
      description: causeForm.description.trim() || null,
      isActive: causeForm.isActive,
    };

    setCauseErrors({});
    setSaving(true);
    try {
      if (editingCauseId) {
        await apiFetch(`/api/enrollments/withdrawal-causes/${editingCauseId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Causa SIMPADE actualizada', payload.simpadeCode);
      } else {
        await apiFetch('/api/enrollments/withdrawal-causes', {
          method: 'POST',
          token,
          body: payload,
        });
        toast.success('Causa SIMPADE agregada', payload.simpadeCode);
      }
      await loadAll();
      setEditingCauseId(null);
      setCauseView('LIST');
    } catch (err) {
      setCauseErrors(extractFieldErrors(err));
      toast.error('Error guardando causa SIMPADE', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  // Cascada dependiente para directorio de Matrículas (Año => Sede => Jornada => Grado => Grupo)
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

  // Cascada dependiente para Paso 1 del Wizard de Matrícula (Año => Sede => Jornada => Grado => Grupo)
  const wizardCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: enrollForm.academicYearId,
          campusId: wizardCampusId,
          shiftId: wizardShiftId,
          gradeLevelId: wizardGradeId,
        },
        { onlyActive: true },
      ),
    [groups, enrollForm.academicYearId, wizardCampusId, wizardShiftId, wizardGradeId],
  );

  // Cascada dependiente para Traslado de Grupo (mismo año, excluye grupo actual)
  const transferCascade = useMemo(
    () =>
      transferTarget
        ? deriveAcademicCascade(
            groups,
            {
              academicYearId: transferTarget.academicYearId,
              campusId: transferCampusId,
              shiftId: transferShiftId,
              gradeLevelId: transferGradeId,
            },
            { onlyActive: true, excludeGroupId: transferTarget.academicGroupId },
          )
        : { campuses: [], shifts: [], grades: [], groups: [] },
    [groups, transferTarget, transferCampusId, transferShiftId, transferGradeId],
  );

  // Formalización directa en 1 clic desde el Directorio de Matrículas (para registros INSCRITO)
  async function handleDirectFormalizeRow(enr: EnrollmentItem) {
    if (enr.canFormalize === false) {
      toast.warning(
        'Soluciona los requisitos antes de formalizar',
        enr.formalizeBlockReason ?? 'Verifica grupo activo y requisitos obligatorios.',
      );
      return;
    }
    setFormalizingRowId(enr.id);
    try {
      await apiFetch(`/api/enrollments/${enr.id}/formalize`, {
        method: 'POST',
        token,
        body: {},
      });
      setRecentlyEnrolledId(enr.id);
      toast.success(
        'Matrícula formalizada automáticamente',
        `${enr.student.fullName} pasó a MATRICULADO en ${formatAcademicGroupLabel(enr.academicGroup)}.`,
      );
      await loadAll();
    } catch (err) {
      toast.error('No se pudo formalizar la matrícula', err instanceof Error ? err.message : '');
    } finally {
      setFormalizingRowId(null);
    }
  }

  // Cascada Origen de Matrícula Masiva Independiente
  const bulkOriginCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: bulkOriginYearId,
          campusId: bulkOriginCampusId,
          shiftId: bulkOriginShiftId,
          gradeLevelId: bulkOriginGradeId,
        },
        { onlyActive: true },
      ),
    [groups, bulkOriginYearId, bulkOriginCampusId, bulkOriginShiftId, bulkOriginGradeId],
  );

  // Grupos activos disponibles en Destino: OBLIGATORIAMENTE mismo Año y mismo Grado que Origen
  const bulkDestGradePool = useMemo(() => {
    if (!bulkOriginYearId || !bulkOriginGradeId) return [];
    return groups.filter(
      (g) => g.academicYearId === bulkOriginYearId && g.gradeLevelId === bulkOriginGradeId,
    );
  }, [groups, bulkOriginYearId, bulkOriginGradeId]);

  const bulkDestCascade = useMemo(
    () =>
      deriveAcademicCascade(
        bulkDestGradePool,
        {
          academicYearId: bulkOriginYearId,
          campusId: bulkDestCampusId,
          shiftId: bulkDestShiftId,
          gradeLevelId: bulkOriginGradeId,
        },
        { onlyActive: true },
      ),
    [bulkDestGradePool, bulkOriginYearId, bulkDestCampusId, bulkDestShiftId, bulkOriginGradeId],
  );

  // Handlers de Origen que precargan automáticamente Destino con exactamente lo mismo
  function handleBulkOriginYearChange(nextYearId: string) {
    setBulkOriginYearId(nextYearId);
    setBulkOriginCampusId('');
    setBulkOriginShiftId('');
    setBulkOriginGradeId('');
    setBulkOriginGroupId('');
    setBulkDestCampusId('');
    setBulkDestShiftId('');
    setBulkDestGroupId('');
    setBulkSelectedIds([]);
  }

  function handleBulkOriginCampusChange(nextCampusId: string) {
    setBulkOriginCampusId(nextCampusId);
    setBulkOriginShiftId('');
    setBulkOriginGradeId('');
    setBulkOriginGroupId('');
    // Precargar Destino igual que Origen
    setBulkDestCampusId(nextCampusId);
    setBulkDestShiftId('');
    setBulkDestGroupId('');
    setBulkSelectedIds([]);
  }

  function handleBulkOriginShiftChange(nextShiftId: string) {
    setBulkOriginShiftId(nextShiftId);
    setBulkOriginGradeId('');
    setBulkOriginGroupId('');
    setBulkDestShiftId(nextShiftId);
    setBulkDestGroupId('');
    setBulkSelectedIds([]);
  }

  function handleBulkOriginGradeChange(nextGradeId: string) {
    setBulkOriginGradeId(nextGradeId);
    setBulkOriginGroupId('');
    // Al fijar el grado, precargamos sede y jornada de Destino iguales a Origen (si están disponibles para ese grado)
    setBulkDestCampusId(bulkOriginCampusId);
    setBulkDestShiftId(bulkOriginShiftId);
    setBulkDestGroupId('');
    setBulkSelectedIds([]);
  }

  function handleBulkOriginGroupChange(nextGroupId: string) {
    setBulkOriginGroupId(nextGroupId);
    const chosen = groups.find((g) => g.id === nextGroupId);
    if (chosen) {
      setBulkOriginCampusId(chosen.campusId);
      setBulkOriginShiftId(chosen.shiftId);
      setBulkOriginGradeId(chosen.gradeLevelId);
      setBulkDestCampusId(chosen.campusId);
      setBulkDestShiftId(chosen.shiftId);
      setBulkDestGroupId(chosen.id);
    } else {
      setBulkDestGroupId('');
    }
    setBulkSelectedIds([]);
  }

  function syncDestWithOrigin() {
    setBulkDestCampusId(bulkOriginCampusId);
    setBulkDestShiftId(bulkOriginShiftId);
    setBulkDestGroupId(bulkOriginGroupId);
  }

  const bulkCandidateInscriptions = useMemo(() => {
    const q = bulkOriginSearch.trim().toLowerCase();
    return enrollments.filter((enr) => {
      if (enr.status !== 'INSCRITO') return false;
      if (bulkOriginYearId && enr.academicYearId !== bulkOriginYearId) return false;
      if (bulkOriginCampusId && enr.academicGroup.campus.id !== bulkOriginCampusId) return false;
      if (bulkOriginShiftId && enr.academicGroup.shift.id !== bulkOriginShiftId) return false;
      if (bulkOriginGradeId && enr.academicGroup.gradeLevel.id !== bulkOriginGradeId) return false;
      if (bulkOriginGroupId && enr.academicGroupId !== bulkOriginGroupId) return false;
      const cond =
        enr.studentCondition ??
        getStudentConditionFromOrigin(enr.originType, Boolean(enr.previousEnrollmentId));
      if (bulkOriginCondition && cond !== bulkOriginCondition) return false;
      if (bulkOriginType && (enr.originType ?? 'NEW_ADMISSION') !== bulkOriginType) return false;
      if (bulkOriginGuardianFilter === 'WITH' && enr.missingGuardianWarning) return false;
      if (bulkOriginGuardianFilter === 'WITHOUT' && !enr.missingGuardianWarning) return false;
      if (q) {
        const hay = `${enr.enrollmentCode} ${enr.student.fullName} ${enr.student.documentNumber} ${enr.student.studentCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    enrollments,
    bulkOriginYearId,
    bulkOriginCampusId,
    bulkOriginShiftId,
    bulkOriginGradeId,
    bulkOriginGroupId,
    bulkOriginCondition,
    bulkOriginType,
    bulkOriginGuardianFilter,
    bulkOriginSearch,
  ]);

  const bulkLockedGradeObj = useMemo(
    () =>
      bulkOriginGradeId
        ? bulkOriginCascade.grades.find((g) => g.id === bulkOriginGradeId) ??
          groups.find((g) => g.gradeLevelId === bulkOriginGradeId)?.gradeLevel ??
          null
        : null,
    [bulkOriginGradeId, bulkOriginCascade.grades, groups],
  );

  const bulkSelectedDestGroup = useMemo(
    () => (bulkDestGroupId ? groups.find((g) => g.id === bulkDestGroupId) ?? null : null),
    [groups, bulkDestGroupId],
  );

  const enforceCapacity = Boolean(institutionalSettings?.enforceGroupCapacity);
  const requirePrimaryGuardian = Boolean(
    institutionalSettings?.requirePrimaryGuardianOnEnrollment,
  );

  const bulkReadyCandidates = useMemo(() => {
    return bulkCandidateInscriptions.filter((enr) => {
      if (enr.academicYear.isClosed) return false;
      if (requirePrimaryGuardian && enr.missingGuardianWarning) return false;
      // Si se reubica a un grupo destino activo (mismo grado), no bloquea que el grupo origen estuviera inactivo
      if (bulkSelectedDestGroup) {
        return enr.academicGroup.gradeLevel.id === bulkSelectedDestGroup.gradeLevelId;
      }
      return enr.canFormalize !== false;
    });
  }, [bulkCandidateInscriptions, bulkSelectedDestGroup, requirePrimaryGuardian]);

  const bulkReadyIdSet = new Set(bulkReadyCandidates.map((c) => c.id));
  const activeBulkSelectedIds = bulkSelectedIds.filter((id) => bulkReadyIdSet.has(id));
  const allBulkReadySelected =
    bulkReadyCandidates.length > 0 && activeBulkSelectedIds.length === bulkReadyCandidates.length;

  async function handleExecuteBulkEnrollment() {
    if (activeBulkSelectedIds.length === 0) return;
    if (
      bulkOriginGradeId &&
      !bulkDestGroupId &&
      ((bulkDestCampusId && bulkDestCampusId !== bulkOriginCampusId) ||
        (bulkDestShiftId && bulkDestShiftId !== bulkOriginShiftId))
    ) {
      toast.warning(
        'Selecciona el Grupo Destino',
        'Como modificaste la sede o jornada en Destino, selecciona el grupo destino del mismo grado o iguala Destino a Origen.',
      );
      return;
    }
    setBulkSubmitting(true);
    setBulkEnrollResult(null);
    try {
      const res = await apiFetch<BulkFormalizeResult>('/api/enrollments/bulk-formalize', {
        method: 'POST',
        token,
        body: {
          enrollmentIds: activeBulkSelectedIds,
          ...(bulkSelectedDestGroup ? { targetAcademicGroupId: bulkSelectedDestGroup.id } : {}),
        },
      });
      setBulkEnrollResult(res);
      setBulkSelectedIds([]);
      if (res.formalizedCount > 0 && res.skippedCount === 0) {
        toast.success(
          'Matrícula masiva completada',
          `${res.formalizedCount} estudiante(s) matriculados correctamente.`,
        );
      } else if (res.formalizedCount > 0) {
        toast.warning(
          'Matrícula masiva parcial',
          `${res.formalizedCount} matriculado(s) · ${res.skippedCount} omitido(s). Revisa el detalle.`,
        );
      } else {
        toast.error(
          'No se matriculó ningún registro',
          res.skipped[0]?.reason ?? 'Revisa cupos, requisitos o grado destino.',
        );
      }
      await loadAll();
    } catch (err) {
      toast.error('Error en matrícula masiva', err instanceof Error ? err.message : '');
    } finally {
      setBulkSubmitting(false);
    }
  }

  // Matrícula Express (1 paso para estudiante existente)
  const expressCascade = useMemo(
    () =>
      deriveAcademicCascade(
        groups,
        {
          academicYearId: expressYearId,
          campusId: expressCampusId,
          shiftId: expressShiftId,
          gradeLevelId: expressGradeId,
        },
        { onlyActive: true },
      ),
    [groups, expressYearId, expressCampusId, expressShiftId, expressGradeId],
  );

  const expressExistingInTargetYear = useMemo(() => {
    if (!expressStudent || !expressYearId) return null;
    const fromAll = enrollments.find(
      (e) => e.studentId === expressStudent.id && e.academicYearId === expressYearId,
    );
    if (fromAll) return fromAll;
    const fromStudent = expressStudent.enrollments?.find((e) => e.academicYear.id === expressYearId);
    if (!fromStudent) return null;
    return {
      id: fromStudent.id,
      enrollmentCode: fromStudent.enrollmentCode,
      status: fromStudent.status as EnrollmentStatusCode,
      academicGroupId: fromStudent.academicGroup.id,
      academicYear: fromStudent.academicYear,
      academicGroup: fromStudent.academicGroup,
    };
  }, [expressStudent, expressYearId, enrollments]);

  function applyExpressSuggestedOffer(st: StudentItem, targetYearId: string) {
    if (!targetYearId) return;
    const sug = st.suggestedOffer;
    if (!sug) return;
    setExpressIsRepeating(sug.isRepeating);
    const yearGroups = groups.filter((g) => g.academicYearId === targetYearId);
    if (yearGroups.length === 0) return;

    const validCampus =
      sug.campusId && yearGroups.some((g) => g.campusId === sug.campusId) ? sug.campusId : '';
    const campusPool = validCampus ? yearGroups.filter((g) => g.campusId === validCampus) : yearGroups;
    const validShift =
      sug.shiftId && campusPool.some((g) => g.shiftId === sug.shiftId) ? sug.shiftId : '';
    const shiftPool = validShift ? campusPool.filter((g) => g.shiftId === validShift) : campusPool;
    const validGrade =
      sug.gradeLevelId && shiftPool.some((g) => g.gradeLevelId === sug.gradeLevelId)
        ? sug.gradeLevelId
        : sug.gradeLevelId && yearGroups.some((g) => g.gradeLevelId === sug.gradeLevelId)
          ? sug.gradeLevelId
          : '';
    const gradePool = validGrade
      ? (shiftPool.some((g) => g.gradeLevelId === validGrade) ? shiftPool : yearGroups).filter(
          (g) => g.gradeLevelId === validGrade,
        )
      : [];
    const firstGroup = gradePool[0] ?? null;

    setExpressCampusId(firstGroup ? firstGroup.campusId : validCampus);
    setExpressShiftId(firstGroup ? firstGroup.shiftId : validShift);
    setExpressGradeId(validGrade);
    setExpressGroupId(firstGroup?.id ?? '');
  }

  async function handleExpressLookup(overrideDocType?: string, overrideDocNum?: string) {
    const dt = overrideDocType ?? expressDocType;
    const dn = (overrideDocNum ?? expressDocNumber).trim();
    if (dn.length < 4) {
      toast.warning('Documento corto', 'Ingresa al menos 4 caracteres del documento.');
      return;
    }
    setExpressLookupLoading(true);
    try {
      const res = await apiFetch<{ found: boolean; student: StudentItem | null }>(
        `/api/students/lookup?documentType=${encodeURIComponent(dt)}&documentNumber=${encodeURIComponent(dn)}`,
        { token },
      );
      if (res.found && res.student) {
        setExpressStudent(res.student);
        const lastEnr = res.student.enrollments?.[0];
        setExpressIsRepeating(res.student.suggestedOffer?.isRepeating ?? lastEnr?.status === 'REPROBADO');
        const alreadyInTarget = res.student.enrollments?.find(
          (e) => e.academicYear.id === expressYearId,
        );
        if (!alreadyInTarget) {
          applyExpressSuggestedOffer(res.student, expressYearId);
        } else {
          setExpressCampusId(alreadyInTarget.academicGroup.campus.id);
          setExpressShiftId(alreadyInTarget.academicGroup.shift.id);
          setExpressGradeId(alreadyInTarget.academicGroup.gradeLevel.id);
          setExpressGroupId(alreadyInTarget.academicGroup.id);
        }
        if (!overrideDocNum) {
          toast.success(
            'Estudiante encontrado',
            alreadyInTarget
              ? `${res.student.fullName} ya tiene registro (${alreadyInTarget.status}) en este año.`
              : res.student.suggestedOffer?.gradeName
                ? `${res.student.fullName} — Oferta precargada en grado sugerido: ${res.student.suggestedOffer.gradeName}.`
                : `${res.student.fullName} listo para matrícula rápida en 1 paso.`,
          );
        }
      } else {
        setExpressStudent(null);
        toast.info(
          'Estudiante no registrado todavía',
          'Cambia a "Registro Completo (3 Pasos)" para crear y matricular a un estudiante nuevo.',
        );
      }
    } catch (err) {
      toast.error('Error consultando documento', err instanceof Error ? err.message : '');
    } finally {
      setExpressLookupLoading(false);
    }
  }

  async function handleExpressFormalizeExisting() {
    if (!expressStudent || !expressExistingInTargetYear || expressExistingInTargetYear.status !== 'INSCRITO') {
      return;
    }
    setSaving(true);
    try {
      const formalized = await apiFetch<{ id: string; enrollmentCode: string }>(
        `/api/enrollments/${expressExistingInTargetYear.id}/formalize`,
        {
          method: 'POST',
          token,
          body: {
            ...(expressGroupId ? { academicGroupId: expressGroupId } : {}),
            isRepeating: expressIsRepeating,
          },
        },
      );
      setRecentlyEnrolledId(formalized.id);
      toast.success(
        'Inscripción existente matriculada (FOR UPDATE)',
        `${formalized.enrollmentCode} — ${expressStudent.fullName} pasó a MATRICULADO.`,
      );
      setExpressStudent(null);
      setExpressDocNumber('');
      await loadAll();
      setEnrollView('LIST');
    } catch (err) {
      toast.error('No se pudo matricular la inscripción existente', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitExpressEnrollment(e: FormEvent) {
    e.preventDefault();
    if (!expressStudent) {
      toast.warning('Selecciona un estudiante', 'Busca por documento o elige un estudiante del directorio.');
      return;
    }
    if (!expressYearId || !expressGroupId) {
      toast.warning('Completa la ubicación académica', 'Selecciona Año Lectivo y Grupo Académico destino.');
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetch<{ id: string; enrollmentCode: string }>('/api/enrollments', {
        method: 'POST',
        token,
        body: {
          studentId: expressStudent.id,
          academicYearId: expressYearId,
          academicGroupId: expressGroupId,
          status: 'MATRICULADO',
          isRepeating: expressIsRepeating,
        },
      });
      setRecentlyEnrolledId(created.id);
      toast.success(
        'Matrícula Express registrada (FOR UPDATE)',
        `${created.enrollmentCode} — ${expressStudent.fullName} quedó matriculado.`,
      );
      setExpressStudent(null);
      setExpressDocNumber('');
      await loadAll();
      setEnrollView('LIST');
    } catch (err) {
      toast.error('No se pudo matricular', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  const currentActiveYear = useMemo(
    () => years.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE') ?? null,
    [years],
  );
  const openInscriptionYear = useMemo(
    () => years.find((y) => resolveAcademicYearStatus(y) === 'INSCRIPCION') ?? null,
    [years],
  );
  // Directorio de Matrículas: permite filtrar Vigente (por defecto) + años Finalizados anteriores, OCULTANDO el año EN INSCRIPCIÓN
  const directoryYears = useMemo(
    () => years.filter((y) => resolveAcademicYearStatus(y) !== 'INSCRIPCION'),
    [years],
  );
  // Procesos activos de matrícula (Matrícula Masiva y Nueva Matrícula): permiten VIGENTE e INSCRIPCION (nunca FINALIZADO)
  const activeEnrollmentYears = useMemo(
    () => years.filter((y) => resolveAcademicYearStatus(y) !== 'FINALIZADO'),
    [years],
  );

  // Filtrado en cascada de matrículas y KPIs (Directorio oculta años EN INSCRIPCIÓN)
  const filteredEnrollments = enrollments.filter((enr) => {
    if (resolveAcademicYearStatus(enr.academicYear) === 'INSCRIPCION') return false;
    if (yearFilter && enr.academicYearId !== yearFilter) return false;
    if (campusFilter && enr.academicGroup.campus.id !== campusFilter) return false;
    if (shiftFilter && enr.academicGroup.shift.id !== shiftFilter) return false;
    if (gradeFilter && enr.academicGroup.gradeLevel.id !== gradeFilter) return false;
    if (groupFilter && enr.academicGroupId !== groupFilter) return false;
    if (statusFilter && enr.status !== statusFilter) return false;
    const cond =
      enr.studentCondition ??
      getStudentConditionFromOrigin(enr.originType, Boolean(enr.previousEnrollmentId));
    if (conditionFilter && cond !== conditionFilter) return false;
    if (riskFilter && enr.simpadeProfile?.riskLevel !== riskFilter) return false;
    if (onlyMissingGuardian && !enr.missingGuardianWarning) return false;
    return true;
  });

  const pendingInscriptionsTotal = useMemo(
    () =>
      enrollments.filter(
        (e) =>
          e.status === 'INSCRITO' && resolveAcademicYearStatus(e.academicYear) !== 'FINALIZADO',
      ).length,
    [enrollments],
  );

  const missingGuardianCount = filteredEnrollments.filter((e) => e.missingGuardianWarning).length;

  // Grupos filtrados para Paso 1 del Wizard de Matrícula
  const wizardFilteredGroups = wizardCascade.groups;

  const selectedEnrollGroup = groups.find((g) => g.id === enrollForm.academicGroupId);
  const selectedStudentForWizard = useMemo(
    () =>
      formalizingEnrollment
        ? students.find((s) => s.id === formalizingEnrollment.studentId) ??
          formalizingEnrollment.student
        : studentInputMode === 'EXISTING'
          ? students.find((s) => s.id === enrollForm.studentId) ?? null
          : null,
    [formalizingEnrollment, students, studentInputMode, enrollForm.studentId],
  );
  const recentlyEnrolledItem = useMemo(
    () => (recentlyEnrolledId ? enrollments.find((e) => e.id === recentlyEnrolledId) ?? null : null),
    [recentlyEnrolledId, enrollments],
  );

  const activeMeta = ENROLLMENTS_VIEW_META[activeTab];

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h1 className="text-lg font-bold text-slate-900">
          {singleView ? activeMeta.title : 'Estudiantes y Matrículas (Ficha Integral SIMAT / SIMPADE)'}
        </h1>
        <p className="text-xs text-slate-500">
          {singleView ? (
            activeMeta.subtitle
          ) : (
            <>
              Gestiona la ficha integral estudiantil (Decreto 1421), acudientes, matrículas con bloqueo de cupos (
              <code>SELECT ... FOR UPDATE</code>), retiros tipificados y alertas tempranas SIMPADE con cifrado AES-256-GCM.
            </>
          )}
        </p>
      </div>

      {!singleView && (
        <FormTabs
          activeTab={activeTab}
          onChange={(id) => setActiveTab(id as EnrollmentsTabKey)}
          tabs={[
            { id: 'ENROLLMENTS', label: 'Matrículas del Año', icon: FileCheck2, badgeCount: enrollments.length },
            { id: 'STUDENTS', label: 'Estudiantes (SIMAT)', icon: Contact, badgeCount: students.length },
            { id: 'GUARDIANS', label: 'Acudientes', icon: Users, badgeCount: guardians.length },
            { id: 'CAUSES', label: 'Causas Retiro SIMPADE', icon: AlertTriangle, badgeCount: causes.length },
          ]}
        />
      )}

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : (
        <>
          {/* TAB 1: MATRÍCULAS */}
          {activeTab === 'ENROLLMENTS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={enrollView}
                onChange={(id) => {
                  const next = id as typeof enrollView;
                  if (next === 'FORM') {
                    if (!editingEnrollment) openNewEnrollment();
                    else setEnrollView('FORM');
                  } else if (next === 'LIST') {
                    setEditingEnrollment(null);
                    setTransferTarget(null);
                    setWithdrawTarget(null);
                    setSimpadeTarget(null);
                    setEnrollView('LIST');
                  } else {
                    setEnrollView(next);
                  }
                }}
                tabs={[
                  {
                    id: 'LIST',
                    label: 'Directorio de Matrículas',
                    icon: FileCheck2,
                    badgeCount: filteredEnrollments.length,
                  },
                  {
                    id: 'BULK_ENROLL',
                    label: 'Matrícula Masiva',
                    icon: Layers,
                    badgeCount: pendingInscriptionsTotal,
                  },
                  {
                    id: 'FORM',
                    label: editingEnrollment
                      ? `Editando: ${editingEnrollment.enrollmentCode}`
                      : formalizingEnrollment
                        ? `Formalizando: ${formalizingEnrollment.enrollmentCode}`
                        : 'Nueva Matrícula',
                    icon: editingEnrollment ? Pencil : UserPlus,
                    hasError: Object.values(enrollErrors).some(Boolean),
                  },
                  ...(transferTarget
                    ? [
                        {
                          id: 'TRANSFER',
                          label: `Trasladar: ${transferTarget.student.firstName} ${transferTarget.student.lastName}`,
                          icon: ArrowRightLeft,
                          hasError: Object.values(transferErrors).some(Boolean),
                        },
                      ]
                    : []),
                  ...(withdrawTarget
                    ? [
                        {
                          id: 'WITHDRAW',
                          label: `Retiro SIMPADE: ${withdrawTarget.enrollmentCode}`,
                          icon: UserMinus,
                          hasError: Object.values(withdrawErrors).some(Boolean),
                        },
                      ]
                    : []),
                  ...(simpadeTarget
                    ? [
                        {
                          id: 'SIMPADE',
                          label: `Perfil SIMPADE: ${simpadeTarget.student.firstName} ${simpadeTarget.student.lastName}`,
                          icon: ShieldAlert,
                        },
                      ]
                    : []),
                ]}
              />

              {enrollView === 'LIST' && (
                <div className="space-y-5">
                  {/* Banner post-matrícula con acceso rápido a Ficha de Matrícula PDF */}
                  {recentlyEnrolledItem && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        <span>
                          <strong>Matrícula {recentlyEnrolledItem.enrollmentCode} registrada:</strong>{' '}
                          {recentlyEnrolledItem.student.fullName} en{' '}
                          {formatAcademicGroupLabel(recentlyEnrolledItem.academicGroup)} (
                          {recentlyEnrolledItem.academicYear.yearCode}).
                          {resolveAcademicYearStatus(recentlyEnrolledItem.academicYear) === 'INSCRIPCION' && (
                            <span className="ml-1.5 font-semibold text-indigo-800">
                              (Año en Inscripción — visible en Bandeja de Inscritos)
                            </span>
                          )}
                          {recentlyEnrolledItem.missingGuardianWarning && (
                            <span className="ml-1.5 font-semibold text-amber-800">
                              (Falta asignar acudiente principal)
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {resolveAcademicYearStatus(recentlyEnrolledItem.academicYear) === 'INSCRIPCION' &&
                          onReturnToInscriptions && (
                            <button
                              type="button"
                              onClick={onReturnToInscriptions}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
                            >
                              <ArrowLeft className="h-3.5 w-3.5" />
                              Volver a Bandeja de Inscritos
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => setSheetPreviewEnrollment(recentlyEnrolledItem)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Imprimir Ficha de Matrícula (PDF)
                        </button>
                        <button
                          type="button"
                          onClick={() => setRecentlyEnrolledId(null)}
                          className="rounded p-1 text-emerald-800 hover:bg-emerald-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Filtros dependientes en cascada: Año → Sede → Jornada → Grado → Grupo + Estado / Riesgo */}
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <FormField label="Año Lectivo">
                        <SearchableSelect
                          value={yearFilter}
                          onChange={(e) => {
                            setYearFilter(e.target.value);
                            setCampusFilter('');
                            setShiftFilter('');
                            setGradeFilter('');
                            setGroupFilter('');
                          }}
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todos los años (Vigente e histórico)</option>
                          {directoryYears.map((y) => (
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
                            setCampusFilter(e.target.value);
                            setShiftFilter('');
                            setGradeFilter('');
                            setGroupFilter('');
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
                            setShiftFilter(e.target.value);
                            setGradeFilter('');
                            setGroupFilter('');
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
                      <FormField label="Grado / CLEI">
                        <SearchableSelect
                          value={gradeFilter}
                          onChange={(e) => {
                            setGradeFilter(e.target.value);
                            setGroupFilter('');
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

                    <div className="grid gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2 lg:grid-cols-5">
                      <FormField label="Grupo Académico">
                        <SearchableSelect
                          value={groupFilter}
                          onChange={(e) => setGroupFilter(e.target.value)}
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
                      <FormField label="Estado">
                        <SearchableSelect
                          value={statusFilter}
                          onChange={(e) => setStatusFilter(e.target.value)}
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todos</option>
                          {statusCatalog.map((st) => (
                            <option key={st.code} value={st.code}>
                              {st.id}. {st.description}
                              {!st.isActive ? ' (Inactivo)' : ''}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                      <FormField label="Condición (Nuevo / Antiguo)">
                        <SearchableSelect
                          value={conditionFilter}
                          onChange={(e) =>
                            setConditionFilter(e.target.value as '' | 'NUEVO' | 'ANTIGUO')
                          }
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todos</option>
                          <option value="NUEVO">Solo Nuevos</option>
                          <option value="ANTIGUO">Solo Antiguos</option>
                        </SearchableSelect>
                      </FormField>
                      <FormField label="Riesgo SIMPADE">
                        <SearchableSelect
                          value={riskFilter}
                          onChange={(e) => setRiskFilter(e.target.value)}
                          className={fieldInputClass(false)}
                        >
                          <option value="">Todos</option>
                          <option value="LOW">Bajo</option>
                          <option value="MEDIUM">Medio</option>
                          <option value="HIGH">Alto</option>
                          <option value="CRITICAL">Crítico</option>
                        </SearchableSelect>
                      </FormField>
                      <div className="flex items-end">
                        <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                          <input
                            type="checkbox"
                            checked={onlyMissingGuardian}
                            onChange={(e) => setOnlyMissingGuardian(e.target.checked)}
                          />
                          Sin acudiente ({missingGuardianCount})
                        </label>
                      </div>
                    </div>
                  </div>

                  <DataTable
                    title="Matrículas Escolares (SIMAT / SIMPADE)"
                    exportFilename="matriculas_escolares"
                    schoolName={schoolName}
                    data={filteredEnrollments}
                    getRowKey={(e) => e.id}
                    searchPlaceholder="Buscar por matrícula, estudiante, documento, acudiente, grupo o sede..."
                    emptyMessage="No hay matrículas registradas para los filtros seleccionados."
                    columns={[
                      {
                        key: 'code',
                        header: 'Matrícula / Año',
                        render: (e) => (
                          <div>
                            <p className="font-mono font-bold text-slate-900">{e.enrollmentCode}</p>
                            <p className="text-[11px] text-slate-500">
                              {e.academicYear.yearCode} · {toDateInput(e.enrolledAt)}
                            </p>
                          </div>
                        ),
                        exportValue: (e) => `${e.enrollmentCode} (${e.academicYear.yearCode})`,
                      },
                      {
                        key: 'student',
                        header: 'Estudiante',
                        render: (e) => {
                          const cond =
                            e.studentCondition ??
                            getStudentConditionFromOrigin(
                              e.originType,
                              Boolean(e.previousEnrollmentId),
                            );
                          return (
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="font-semibold text-slate-900">{e.student.fullName}</p>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                                    cond === 'ANTIGUO'
                                      ? 'bg-violet-100 text-violet-800'
                                      : 'bg-sky-100 text-sky-800'
                                  }`}
                                >
                                  {cond}
                                </span>
                              </div>
                              <p className="font-mono text-[11px] text-slate-500">
                                {e.student.documentType} {e.student.documentNumber} · {e.student.studentCode}
                              </p>
                            </div>
                          );
                        },
                        exportValue: (e) =>
                          `${e.student.fullName} (${e.student.documentType} ${e.student.documentNumber})`,
                      },
                      {
                        key: 'group',
                        header: 'Sede / Jornada / Grado / Grupo',
                        render: (e) => (
                          <div>
                            <p className="font-medium text-slate-900">
                              {formatAcademicGroupLabel(e.academicGroup)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {e.academicGroup.campus.name} · {e.academicGroup.shift.name}
                            </p>
                          </div>
                        ),
                        exportValue: (e) =>
                          `${e.academicGroup.campus.name} - ${e.academicGroup.shift.name} - ${formatAcademicGroupLabel(e.academicGroup)}`,
                      },
                      {
                        key: 'guardian',
                        header: 'Acudiente Principal',
                        render: (e) =>
                          e.primaryGuardian ? (
                            <div>
                              <p className="flex items-center gap-1 font-medium text-slate-900">
                                <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-500" />
                                {e.primaryGuardian.fullName}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {e.primaryGuardian.relationship} ·{' '}
                                {e.primaryGuardian.phone || 'Sin tel'}
                              </p>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                title="Matrícula sin acudiente principal asignado"
                                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900"
                              >
                                <AlertTriangle className="h-3 w-3" />
                                Falta acudiente
                              </span>
                              {resolveAcademicYearStatus(e.academicYear) !== 'FINALIZADO' && (
                                <button
                                  type="button"
                                  onClick={() => setQuickGuardianTarget(e)}
                                  title="Asignar o crear acudiente principal sin salir del directorio"
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-50"
                                >
                                  <UserPlus className="h-3 w-3" />
                                  + Acudiente
                                </button>
                              )}
                            </div>
                          ),
                        exportValue: (e) =>
                          e.primaryGuardian
                            ? `${e.primaryGuardian.fullName} (${e.primaryGuardian.relationship} - ${e.primaryGuardian.phone || ''})`
                            : 'FALTA ACUDIENTE PRINCIPAL',
                      },
                      {
                        key: 'status',
                        header: 'Estado',
                        render: (e) => (
                          <div>
                            <span
                              className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                ENROLLMENT_STATUS_BADGE[e.status] ?? 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {e.status}
                            </span>
                            {e.withdrawalCause && (
                              <p className="mt-0.5 text-[10px] text-red-700">
                                {e.withdrawalCause.simpadeCode}: {e.withdrawalCause.name}
                              </p>
                            )}
                          </div>
                        ),
                        exportValue: (e) =>
                          e.withdrawalCause ? `${e.status} (${e.withdrawalCause.simpadeCode})` : e.status,
                      },
                      {
                        key: 'simpade',
                        header: 'SIMPADE',
                        render: (e) =>
                          e.simpadeProfile ? (
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  RISK_BADGE[e.simpadeProfile.riskLevel] ?? 'bg-slate-200'
                                }`}
                              >
                                {e.simpadeProfile.riskLevel} ({e.simpadeProfile.riskScore})
                              </span>
                              {e.simpadeProfile.hasSensitiveNotes && (
                                <span title="Tiene notas sociofamiliares cifradas AES-256-GCM">
                                  <Lock className="h-3.5 w-3.5 text-amber-600" />
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          ),
                        exportValue: (e) =>
                          e.simpadeProfile
                            ? `${e.simpadeProfile.riskLevel} (${e.simpadeProfile.riskScore}/100)`
                            : '',
                      },
                      {
                        key: 'actions',
                        header: 'Acciones',
                        excludeFromExport: true,
                        render: (e) => {
                          const isFinalizedYear = resolveAcademicYearStatus(e.academicYear) === 'FINALIZADO';
                          return (
                          <div className="flex flex-wrap items-center gap-1">
                            {!isFinalizedYear && e.status === 'INSCRITO' && (
                              <button
                                type="button"
                                disabled={e.canFormalize === false || formalizingRowId === e.id}
                                onClick={() => handleDirectFormalizeRow(e)}
                                title={
                                  e.canFormalize === false
                                    ? e.formalizeBlockReason ?? 'Soluciona los requisitos antes de matricular'
                                    : 'Matricular automáticamente en 1 clic'
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
                              >
                                {formalizingRowId === e.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-3 w-3" />
                                )}
                                {formalizingRowId === e.id ? 'Matriculando...' : 'Matricular'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSheetPreviewEnrollment(e)}
                              title="Imprimir Ficha de Matrícula (Visor PDF)"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                            >
                              <Printer className="h-3 w-3" />
                              Ficha PDF
                            </button>
                            {!isFinalizedYear && (
                              <button
                                type="button"
                                onClick={() => openEditEnrollment(e)}
                                title="Editar variables SIMAT / estado"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Pencil className="h-3 w-3" />
                                Editar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openSimpadeTab(e)}
                              title="Gestionar Perfil SIMPADE"
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              <ShieldAlert className="h-3 w-3" />
                              SIMPADE
                            </button>
                            {!isFinalizedYear && e.status === 'MATRICULADO' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openTransferTab(e)}
                                  title="Trasladar de grupo (FOR UPDATE)"
                                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                                >
                                  <ArrowRightLeft className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openWithdrawTab(e)}
                                  title="Registrar retiro oficial SIMPADE"
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                >
                                  <UserMinus className="h-3 w-3" />
                                </button>
                              </>
                            )}
                            {isFinalizedYear && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                                Histórico
                              </span>
                            )}
                          </div>
                        );
                        },
                      },
                    ]}
                  />
                </div>
              )}

              {enrollView === 'FORM' && editingEnrollment && (
                <form noValidate onSubmit={submitEnrollment} className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-950">
                    <div>
                      <strong>Matrícula {editingEnrollment.enrollmentCode}:</strong>{' '}
                      {editingEnrollment.student.fullName} ·{' '}
                      {formatAcademicGroupLabel(editingEnrollment.academicGroup)} (
                      {editingEnrollment.academicYear.yearCode}). Para cambiar de grupo usa{' '}
                      <strong>Trasladar</strong> y para retiros usa <strong>Retiro SIMPADE</strong>.
                    </div>
                    <button
                      type="button"
                      onClick={() => setSheetPreviewEnrollment(editingEnrollment)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Imprimir Ficha de Matrícula (PDF)
                    </button>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    {editingEnrollment.status !== 'RETIRADO' && (
                      <FormField
                        label="Estado de la Matrícula"
                        error={enrollErrors.status}
                        hint="Solo los estados activos (Y) pueden asignarse; para Retiro utiliza el botón Retirar (SIMPADE)."
                        className="sm:col-span-2"
                      >
                        <SearchableSelect
                          value={enrollForm.status}
                          onChange={(e) =>
                            setEnrollForm({
                              ...enrollForm,
                              status: e.target.value as EnrollmentStatusCode,
                            })
                          }
                          className={fieldInputClass(Boolean(enrollErrors.status))}
                        >
                          {statusCatalog
                            .filter(
                              (st) =>
                                st.code !== 'RETIRADO' &&
                                (st.isActive || st.code === editingEnrollment.status),
                            )
                            .map((st) => (
                              <option key={st.code} value={st.code}>
                                {st.id}. {st.description} — Certificado: {st.certificateLabel}
                                {!st.isActive ? ' (Inactivo — actual)' : ''}
                              </option>
                            ))}
                        </SearchableSelect>
                      </FormField>
                    )}

                    <FormField label="ID Externo SIMAT (opcional)">
                      <input
                        value={enrollForm.simatExternalId}
                        onChange={(e) =>
                          setEnrollForm({ ...enrollForm, simatExternalId: e.target.value })
                        }
                        placeholder="Código consecutivo SIMAT"
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField label="Institución Educativa Anterior (opcional)">
                      <input
                        value={enrollForm.previousInstitution}
                        onChange={(e) =>
                          setEnrollForm({ ...enrollForm, previousInstitution: e.target.value })
                        }
                        placeholder="I.E. de procedencia"
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <div className="grid gap-3 text-xs sm:col-span-2 sm:grid-cols-2">
                      <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                        <input
                          type="checkbox"
                          checked={enrollForm.isRepeating}
                          onChange={(e) =>
                            setEnrollForm({ ...enrollForm, isRepeating: e.target.checked })
                          }
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block text-slate-900">Estudiante Repitente</strong>
                          <span className="text-slate-600">Suma +20 pts al indicador SIMPADE.</span>
                        </span>
                      </label>
                      <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                        <input
                          type="checkbox"
                          checked={enrollForm.isOverAge}
                          onChange={(e) =>
                            setEnrollForm({ ...enrollForm, isOverAge: e.target.checked })
                          }
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block text-slate-900">Extraedad Escolar</strong>
                          <span className="text-slate-600">Suma +20 pts al indicador SIMPADE.</span>
                        </span>
                      </label>
                      <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                        <input
                          type="checkbox"
                          checked={enrollForm.receivesPae}
                          onChange={(e) =>
                            setEnrollForm({ ...enrollForm, receivesPae: e.target.checked })
                          }
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block text-slate-900">Beneficiario PAE</strong>
                          <span className="text-slate-600">Programa de Alimentación Escolar.</span>
                        </span>
                      </label>
                      <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                        <input
                          type="checkbox"
                          checked={enrollForm.usesSchoolTransport}
                          onChange={(e) =>
                            setEnrollForm({ ...enrollForm, usesSchoolTransport: e.target.checked })
                          }
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block text-slate-900">Usa Transporte Escolar</strong>
                          <span className="text-slate-600">Variable de apoyo SIMAT / SIMPADE.</span>
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingEnrollment(null);
                        setEnrollView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-4 w-4" />
                      {saving ? 'Guardando...' : 'Actualizar Matrícula'}
                    </button>
                  </div>
                </form>
              )}

              {/* MATRÍCULA MASIVA INDEPENDIENTE: ORIGEN -> DESTINO (GRADO BLOQUEADO) */}
              {enrollView === 'BULK_ENROLL' && (
                <div className="space-y-5">
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950">
                    <p className="font-bold">
                      Matrícula Masiva Independiente (Origen → Destino con Bloqueo de Grado)
                    </p>
                    <p className="mt-1 text-blue-800">
                      Filtra estudiantes en estado <strong>INSCRITO</strong> (Nuevos o Antiguos promovidos/repitentes).
                      Al seleccionar la ubicación en <strong>Origen</strong>, el panel <strong>Destino</strong> se
                      precarga automáticamente igual; en Destino puedes reubicar <strong>Sede, Jornada y Grupo</strong>,
                      pero el <strong>Grado permanece bloqueado obligatoriamente</strong> para evitar errores de promoción.
                    </p>
                  </div>

                  {bulkEnrollResult && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-950">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold">
                          Resultado Matrícula Masiva: {bulkEnrollResult.formalizedCount} estudiante(s) matriculado(s)
                          {bulkEnrollResult.skippedCount > 0
                            ? ` · ${bulkEnrollResult.skippedCount} omitido(s)`
                            : ''}
                        </p>
                        <button
                          type="button"
                          onClick={() => setBulkEnrollResult(null)}
                          className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {bulkEnrollResult.skipped.length > 0 && (
                        <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-[11px] text-amber-900">
                          {bulkEnrollResult.skipped.map((s) => (
                            <li key={s.id}>
                              • <strong>{s.studentName}</strong> ({s.enrollmentCode ?? '—'}): {s.reason}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {openInscriptionYear &&
                    currentActiveYear &&
                    bulkOriginYearId === currentActiveYear.id && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <div>
                          <p className="font-bold">
                            Atención: existe el año {openInscriptionYear.yearCode} ({openInscriptionYear.name}) en estado EN INSCRIPCIÓN
                          </p>
                          <p className="mt-0.5 text-amber-900">
                            Actualmente tienes seleccionado el año <strong>Vigente ({currentActiveYear.yearCode})</strong>.
                            Verifica si realmente deseas matricular en {currentActiveYear.yearCode} o cambiar al año en
                            inscripción ({openInscriptionYear.yearCode}).
                          </p>
                        </div>
                      </div>
                    )}

                  {/* Dos columnas: ORIGEN (izquierda) => DESTINO (derecha) */}
                  <div className="grid gap-4 lg:grid-cols-2">
                    {/* PANEL ORIGEN */}
                    <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wide text-slate-900">
                            1. Origen (Inscritos a buscar)
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Cascada activa Año → Sede → Jornada → Grado → Grupo
                          </p>
                        </div>
                        <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                          {bulkCandidateInscriptions.length} inscritos
                        </span>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <FormField label="Año Lectivo" required>
                          <SearchableSelect
                            value={bulkOriginYearId}
                            onChange={(e) => handleBulkOriginYearChange(e.target.value)}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Selecciona año activo...</option>
                            {activeEnrollmentYears.map((y) => (
                              <option key={y.id} value={y.id}>
                                {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Sede Origen">
                          <SearchableSelect
                            value={bulkOriginCampusId}
                            onChange={(e) => handleBulkOriginCampusChange(e.target.value)}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todas ({bulkOriginCascade.campuses.length})</option>
                            {bulkOriginCascade.campuses.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.code})
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Jornada Origen">
                          <SearchableSelect
                            value={bulkOriginShiftId}
                            onChange={(e) => handleBulkOriginShiftChange(e.target.value)}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todas ({bulkOriginCascade.shifts.length})</option>
                            {bulkOriginCascade.shifts.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Grado Origen">
                          <SearchableSelect
                            value={bulkOriginGradeId}
                            onChange={(e) => handleBulkOriginGradeChange(e.target.value)}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todos los grados ({bulkOriginCascade.grades.length})</option>
                            {bulkOriginCascade.grades.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Grupo Origen" className="sm:col-span-2">
                          <SearchableSelect
                            value={bulkOriginGroupId}
                            onChange={(e) => handleBulkOriginGroupChange(e.target.value)}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todos los grupos ({bulkOriginCascade.groups.length})</option>
                            {bulkOriginCascade.groups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {formatAcademicGroupLabel(g)} · {g.campus.name} ({g.enrolledCount}/{g.maxCapacity})
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>
                      </div>

                      {/* Filtros avanzados de búsqueda */}
                      <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
                        <FormField label="Condición (Nuevo / Antiguo)">
                          <SearchableSelect
                            value={bulkOriginCondition}
                            onChange={(e) => {
                              setBulkOriginCondition(e.target.value as '' | 'NUEVO' | 'ANTIGUO');
                              setBulkSelectedIds([]);
                            }}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todos (Nuevos y Antiguos)</option>
                            <option value="NUEVO">Solo Nuevos</option>
                            <option value="ANTIGUO">Solo Antiguos</option>
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Tipo de Origen">
                          <SearchableSelect
                            value={bulkOriginType}
                            onChange={(e) => {
                              setBulkOriginType(e.target.value);
                              setBulkSelectedIds([]);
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

                        <FormField label="Acudiente Principal">
                          <SearchableSelect
                            value={bulkOriginGuardianFilter}
                            onChange={(e) => {
                              setBulkOriginGuardianFilter(e.target.value as 'ALL' | 'WITH' | 'WITHOUT');
                              setBulkSelectedIds([]);
                            }}
                            className={fieldInputClass(false)}
                          >
                            <option value="ALL">Todos</option>
                            <option value="WITH">Solo con acudiente</option>
                            <option value="WITHOUT">Solo sin acudiente</option>
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Buscar estudiante / doc.">
                          <input
                            value={bulkOriginSearch}
                            onChange={(e) => setBulkOriginSearch(e.target.value)}
                            placeholder="Nombre, documento o código..."
                            className={fieldInputClass(false)}
                          />
                        </FormField>
                      </div>
                    </div>

                    {/* PANEL DESTINO (SINCRONIZADO + GRADO BLOQUEADO) */}
                    <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/35 p-4">
                      <div className="flex items-center justify-between border-b border-indigo-200/80 pb-2">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wide text-indigo-950">
                            2. Destino de Matrícula (Grado Bloqueado)
                          </p>
                          <p className="text-[11px] text-indigo-800">
                            Precargado desde Origen · Puedes cambiar Sede, Jornada y Grupo
                          </p>
                        </div>
                        {bulkOriginGradeId && (
                          <button
                            type="button"
                            onClick={syncDestWithOrigin}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Igualar a Origen
                          </button>
                        )}
                      </div>

                      {!bulkOriginGradeId ? (
                        <div className="space-y-3 rounded-xl border border-indigo-200/80 bg-white p-4 text-xs text-slate-700">
                          <div className="flex items-start gap-2.5">
                            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                            <div>
                              <p className="font-bold text-slate-900">
                                Modo conservar grupo asignado de cada inscrito
                              </p>
                              <p className="mt-1 text-slate-600">
                                Actualmente tienes <strong>Todos los grados</strong> en Origen, por lo que cada
                                estudiante seleccionado se matriculará en su propio grupo inscrito sin cambiar de
                                grado.
                              </p>
                              <p className="mt-1.5 text-indigo-800">
                                Para reubicar <strong>Sede, Jornada o Grupo Destino</strong> en lote, selecciona
                                primero un <strong>Grado Origen</strong> específico (el grado destino quedará
                                bloqueado exactamente en ese mismo grado).
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {/* Grado Destino BLOQUEADO */}
                          <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-bold text-amber-950">
                                <Lock className="h-3.5 w-3.5 text-amber-700" />
                                Grado Destino (Bloqueado): {bulkLockedGradeObj?.name ?? '—'}
                              </span>
                              <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                                Obligatorio mismo grado
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-amber-900">
                              El grado no se puede modificar en matrícula masiva para evitar promover o bajar
                              estudiantes por error.
                            </p>
                          </div>

                          <div className="grid gap-3 sm:grid-cols-2">
                            <FormField label="Sede Destino (mismo grado)">
                              <SearchableSelect
                                value={bulkDestCampusId}
                                onChange={(e) => {
                                  setBulkDestCampusId(e.target.value);
                                  setBulkDestShiftId('');
                                  setBulkDestGroupId('');
                                }}
                                className={fieldInputClass(false)}
                              >
                                <option value="">Todas ({bulkDestCascade.campuses.length})</option>
                                {bulkDestCascade.campuses.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name} ({c.code})
                                  </option>
                                ))}
                              </SearchableSelect>
                            </FormField>

                            <FormField label="Jornada Destino (mismo grado)">
                              <SearchableSelect
                                value={bulkDestShiftId}
                                onChange={(e) => {
                                  setBulkDestShiftId(e.target.value);
                                  setBulkDestGroupId('');
                                }}
                                className={fieldInputClass(false)}
                              >
                                <option value="">Todas ({bulkDestCascade.shifts.length})</option>
                                {bulkDestCascade.shifts.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </SearchableSelect>
                            </FormField>

                            <FormField
                              label="Grupo Destino (opcional — vacío conserva el grupo de cada inscrito)"
                              className="sm:col-span-2"
                            >
                              <SearchableSelect
                                value={bulkDestGroupId}
                                onChange={(e) => setBulkDestGroupId(e.target.value)}
                                className={fieldInputClass(false)}
                              >
                                <option value="">
                                  Conservar el grupo actual de cada inscrito ({bulkDestCascade.groups.length} disp.)
                                </option>
                                {bulkDestCascade.groups.map((g) => (
                                  <option key={g.id} value={g.id}>
                                    {formatAcademicGroupLabel(g)} · {g.campus.name} · {g.shift.name} —{' '}
                                    {g.enrolledCount}/{g.maxCapacity} ({g.availableSeats} disp.)
                                  </option>
                                ))}
                              </SearchableSelect>
                            </FormField>
                          </div>

                          {/* Medidor de cupo en tiempo real para Grupo Destino */}
                          {bulkSelectedDestGroup && (
                            <div
                              className={`rounded-xl border p-3 text-xs ${
                                bulkSelectedDestGroup.enrolledCount + activeBulkSelectedIds.length >
                                bulkSelectedDestGroup.maxCapacity
                                  ? enforceCapacity
                                    ? 'border-red-300 bg-red-50 text-red-950'
                                    : 'border-amber-300 bg-amber-50 text-amber-950'
                                  : 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                              }`}
                            >
                              <p className="font-bold">
                                Destino: {formatAcademicGroupLabel(bulkSelectedDestGroup)} ·{' '}
                                {bulkSelectedDestGroup.campus.name} ({bulkSelectedDestGroup.shift.name})
                              </p>
                              <p className="mt-0.5 text-[11px]">
                                Cupo actual:{' '}
                                <strong>
                                  {bulkSelectedDestGroup.enrolledCount}/{bulkSelectedDestGroup.maxCapacity}
                                </strong>{' '}
                                · Seleccionados: <strong>{activeBulkSelectedIds.length}</strong> · Proyección:{' '}
                                <strong>
                                  {bulkSelectedDestGroup.enrolledCount + activeBulkSelectedIds.length}/
                                  {bulkSelectedDestGroup.maxCapacity}
                                </strong>
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Barra de ejecución de Matrícula Masiva */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                    <div className="text-slate-700">
                      <strong>{activeBulkSelectedIds.length}</strong> inscrito(s) seleccionado(s) de{' '}
                      <strong>{bulkReadyCandidates.length}</strong> listo(s) para matricular
                      {bulkSelectedDestGroup
                        ? ` en ${formatAcademicGroupLabel(bulkSelectedDestGroup)} (${bulkSelectedDestGroup.campus.name})`
                        : ' conservando su grupo asignado'}
                      .
                    </div>
                    <div className="flex items-center gap-2">
                      {activeBulkSelectedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setBulkSelectedIds([])}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Limpiar selección
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={bulkSubmitting || activeBulkSelectedIds.length === 0}
                        onClick={handleExecuteBulkEnrollment}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {bulkSubmitting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <FileCheck2 className="h-4 w-4" />
                        )}
                        {bulkSubmitting
                          ? 'Matriculando lote (FOR UPDATE)...'
                          : `Matricular Seleccionados (${activeBulkSelectedIds.length})`}
                      </button>
                    </div>
                  </div>

                  <DataTable
                    title="Inscritos Seleccionables para Matrícula Masiva"
                    exportFilename="matricula_masiva_inscritos"
                    schoolName={schoolName}
                    data={bulkCandidateInscriptions}
                    getRowKey={(r) => r.id}
                    searchPlaceholder="Refinar búsqueda rápida en resultados..."
                    emptyMessage="No hay estudiantes inscritos que coincidan con los filtros de Origen."
                    columns={[
                      {
                        key: 'select',
                        header: 'Sel.',
                        headerRender: () => (
                          <input
                            type="checkbox"
                            aria-label="Seleccionar todos los inscritos listos"
                            checked={allBulkReadySelected}
                            disabled={bulkReadyCandidates.length === 0}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setBulkSelectedIds(bulkReadyCandidates.map((c) => c.id));
                              } else {
                                setBulkSelectedIds([]);
                              }
                            }}
                          />
                        ),
                        excludeFromExport: true,
                        render: (r) => {
                          const isReady = bulkReadyIdSet.has(r.id);
                          return (
                            <input
                              type="checkbox"
                              disabled={!isReady}
                              title={
                                isReady
                                  ? 'Seleccionar para matricular en lote'
                                  : r.formalizeBlockReason ?? 'Soluciona requisitos antes de matricular'
                              }
                              checked={activeBulkSelectedIds.includes(r.id)}
                              onChange={(e) => {
                                setBulkSelectedIds((prev) =>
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
                        key: 'condition',
                        header: 'Condición / Origen',
                        render: (r) => {
                          const cond =
                            r.studentCondition ??
                            getStudentConditionFromOrigin(r.originType, Boolean(r.previousEnrollmentId));
                          return (
                            <div>
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  cond === 'ANTIGUO'
                                    ? 'bg-violet-100 text-violet-800'
                                    : 'bg-sky-100 text-sky-800'
                                }`}
                              >
                                {cond}
                              </span>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {getEnrollmentOriginLabel(r.originType)}
                              </p>
                            </div>
                          );
                        },
                        exportValue: (r) =>
                          `${r.studentCondition ?? 'NUEVO'} - ${getEnrollmentOriginLabel(r.originType)}`,
                      },
                      {
                        key: 'student',
                        header: 'Estudiante',
                        render: (r) => (
                          <div>
                            <p className="font-semibold text-slate-900">{r.student.fullName}</p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {r.student.documentType} {r.student.documentNumber} · {r.enrollmentCode}
                            </p>
                          </div>
                        ),
                        exportValue: (r) => `${r.student.fullName} (${r.student.documentNumber})`,
                      },
                      {
                        key: 'originGroup',
                        header: 'Ubicación Actual (Origen)',
                        render: (r) => (
                          <div>
                            <p className="font-medium text-slate-900">
                              {formatAcademicGroupLabel(r.academicGroup)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {r.academicGroup.campus.name} · {r.academicGroup.shift.name}
                            </p>
                          </div>
                        ),
                        exportValue: (r) =>
                          `${formatAcademicGroupLabel(r.academicGroup)} - ${r.academicGroup.campus.name}`,
                      },
                      {
                        key: 'guardian',
                        header: 'Acudiente',
                        render: (r) =>
                          r.primaryGuardian ? (
                            <span className="text-xs text-slate-800">
                              {r.primaryGuardian.fullName}
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                <AlertTriangle className="h-3 w-3" />
                                Sin acudiente
                              </span>
                              <button
                                type="button"
                                onClick={() => setQuickGuardianTarget(r)}
                                title="Asignar o crear acudiente principal directamente sin salir de Matrícula Masiva"
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-50"
                              >
                                <UserPlus className="h-3 w-3" />
                                + Acudiente
                              </button>
                            </div>
                          ),
                        exportValue: (r) => r.primaryGuardian?.fullName ?? 'Sin acudiente',
                      },
                      {
                        key: 'readiness',
                        header: 'Requisitos',
                        render: (r) =>
                          bulkReadyIdSet.has(r.id) ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" />
                              Listo
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800">
                              <AlertTriangle className="h-3 w-3" />
                              {r.formalizeBlockReason ?? 'Revisar antes'}
                            </span>
                          ),
                        exportValue: (r) =>
                          bulkReadyIdSet.has(r.id) ? 'Listo' : r.formalizeBlockReason ?? 'Bloqueado',
                      },
                    ]}
                  />
                </div>
              )}

              {enrollView === 'FORM' && !editingEnrollment && (
                <div className="space-y-5">
                  {!formalizingEnrollment && (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setNewEnrollMode('EXPRESS')}
                        className={`rounded-xl border p-3.5 text-left text-xs transition ${
                          newEnrollMode === 'EXPRESS'
                            ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <p className="flex items-center gap-1.5 font-bold text-slate-900">
                          <Zap className="h-4 w-4 text-emerald-600" />
                          Matrícula Express (1 Paso — Estudiante Existente)
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          Busca un estudiante antiguo o ya registrado por documento y matricúlalo en una sola
                          pantalla sin recorrer 3 pasos.
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewEnrollMode('WIZARD')}
                        className={`rounded-xl border p-3.5 text-left text-xs transition ${
                          newEnrollMode === 'WIZARD'
                            ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <p className="flex items-center gap-1.5 font-bold text-slate-900">
                          <UserPlus className="h-4 w-4 text-blue-600" />
                          Registro Completo (3 Pasos — Estudiante Nuevo / SIMAT / SIMPADE)
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          Crea un estudiante nuevo desde cero o diligencia variables detalladas de acudiente y
                          SIMPADE.
                        </p>
                      </button>
                    </div>
                  )}

                  {!formalizingEnrollment && newEnrollMode === 'EXPRESS' ? (
                    <form onSubmit={handleSubmitExpressEnrollment} className="space-y-5 rounded-2xl border border-slate-200 p-5">
                      {/* 1. Buscar o elegir estudiante existente */}
                      <div className="space-y-3">
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-900">
                          1. Buscar Estudiante Existente (Antiguo / Directorio)
                        </p>
                        <div className="grid gap-3 sm:grid-cols-12">
                          <FormField label="Tipo Doc." className="sm:col-span-2">
                            <SearchableSelect
                              value={expressDocType}
                              onChange={(e) =>
                                setExpressDocType(e.target.value as (typeof DOC_TYPES)[number])
                              }
                              className={fieldInputClass(false)}
                            >
                              {DOC_TYPES.map((dt) => (
                                <option key={dt} value={dt}>
                                  {dt}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>
                          <FormField label="Número de Documento" className="sm:col-span-4">
                            <div className="flex gap-2">
                              <input
                                value={expressDocNumber}
                                onChange={(e) => setExpressDocNumber(e.target.value)}
                                placeholder="Ej. 1098765432"
                                className={fieldInputClass(false)}
                              />
                              <button
                                type="button"
                                disabled={expressLookupLoading}
                                onClick={() => void handleExpressLookup()}
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                              >
                                {expressLookupLoading ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Search className="h-3.5 w-3.5" />
                                )}
                                Buscar
                              </button>
                            </div>
                          </FormField>
                          <FormField label="O seleccionar del directorio" className="sm:col-span-6">
                            <SearchableSelect
                              value={expressStudent?.id ?? ''}
                              onChange={(e) => {
                                const st = students.find((s) => s.id === e.target.value) ?? null;
                                setExpressStudent(st);
                                if (st) {
                                  setExpressDocType(
                                    (st.documentType as (typeof DOC_TYPES)[number]) || 'TI',
                                  );
                                  setExpressDocNumber(st.documentNumber);
                                  setExpressIsRepeating(st.enrollments?.[0]?.status === 'REPROBADO');
                                  void handleExpressLookup(st.documentType, st.documentNumber);
                                }
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Selecciona estudiante existente...</option>
                              {students.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.fullName} ({st.documentType} {st.documentNumber})
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>
                        </div>

                        {expressStudent && (
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-900">
                                    {expressStudent.fullName}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      (expressStudent.enrollments?.length ?? 0) > 0
                                        ? 'bg-violet-100 text-violet-800'
                                        : 'bg-sky-100 text-sky-800'
                                    }`}
                                  >
                                    {(expressStudent.enrollments?.length ?? 0) > 0 ? 'ANTIGUO' : 'NUEVO'}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11px] text-slate-600">
                                  {expressStudent.documentType} {expressStudent.documentNumber} · Código{' '}
                                  {expressStudent.studentCode} · Acudientes: {expressStudent.guardians?.length ?? 0}
                                  {expressStudent.enrollments?.[0]
                                    ? ` · Último registro: ${expressStudent.enrollments[0].academicYear.yearCode} (${expressStudent.enrollments[0].status} en ${formatAcademicGroupLabel(expressStudent.enrollments[0].academicGroup)})`
                                    : ''}
                                  {expressStudent.suggestedOffer?.gradeName && !expressExistingInTargetYear
                                    ? ` · Grado sugerido: ${expressStudent.suggestedOffer.gradeName}`
                                    : ''}
                                </p>
                              </div>
                              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                                <input
                                  type="checkbox"
                                  checked={expressIsRepeating}
                                  onChange={(e) => setExpressIsRepeating(e.target.checked)}
                                />
                                Repitente
                              </label>
                            </div>

                            {expressExistingInTargetYear && (
                              <div
                                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 text-xs ${
                                  expressExistingInTargetYear.status === 'INSCRITO'
                                    ? 'border-indigo-300 bg-indigo-50 text-indigo-950'
                                    : 'border-red-300 bg-red-50 text-red-950'
                                }`}
                              >
                                <div className="flex items-start gap-2">
                                  <AlertTriangle
                                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                                      expressExistingInTargetYear.status === 'INSCRITO'
                                        ? 'text-indigo-600'
                                        : 'text-red-600'
                                    }`}
                                  />
                                  <div>
                                    <p className="font-bold">
                                      {expressExistingInTargetYear.status === 'INSCRITO'
                                        ? `Ya tiene inscripción pendiente (${expressExistingInTargetYear.enrollmentCode}) en ${expressExistingInTargetYear.academicYear.yearCode}`
                                        : `Ya está registrado (${expressExistingInTargetYear.enrollmentCode} · ${expressExistingInTargetYear.status}) en ${expressExistingInTargetYear.academicYear.yearCode}`}
                                    </p>
                                    <p className="mt-0.5 text-[11px]">
                                      Grupo actual:{' '}
                                      <strong>
                                        {formatAcademicGroupLabel(expressExistingInTargetYear.academicGroup)}
                                      </strong>{' '}
                                      ({expressExistingInTargetYear.academicGroup.campus.name}).
                                      {expressExistingInTargetYear.status === 'INSCRITO'
                                        ? ' Puedes formalizar esa inscripción en 1 clic (conservando o cambiando el grupo abajo).'
                                        : ' No puedes crear una doble matrícula en el mismo año lectivo.'}
                                    </p>
                                  </div>
                                </div>
                                {expressExistingInTargetYear.status === 'INSCRITO' && (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={handleExpressFormalizeExisting}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                                  >
                                    <FileCheck2 className="h-4 w-4" />
                                    {saving ? 'Matriculando...' : 'Matricular Inscripción Existente'}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 2. Ubicación académica en cascada */}
                      <div className="space-y-3 border-t border-slate-100 pt-4">
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-900">
                          2. Ubicación Académica Destino (Cascada Activa)
                        </p>
                        {openInscriptionYear &&
                          currentActiveYear &&
                          expressYearId === currentActiveYear.id && (
                            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                              <span>
                                <strong>Atención:</strong> existe el año{' '}
                                <strong>{openInscriptionYear.yearCode} (En Inscripción)</strong> aperturado.
                                Confirma que deseas matricular en el año <strong>Vigente ({currentActiveYear.yearCode})</strong>.
                              </span>
                            </div>
                          )}
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                          <FormField label="Año Lectivo" required>
                            <SearchableSelect
                              value={expressYearId}
                              onChange={(e) => {
                                setExpressYearId(e.target.value);
                                setExpressCampusId('');
                                setExpressShiftId('');
                                setExpressGradeId('');
                                setExpressGroupId('');
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Selecciona año activo...</option>
                              {activeEnrollmentYears.map((y) => (
                                <option key={y.id} value={y.id}>
                                  {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>

                          <FormField label="Sede">
                            <SearchableSelect
                              value={expressCampusId}
                              onChange={(e) => {
                                setExpressCampusId(e.target.value);
                                setExpressShiftId('');
                                setExpressGradeId('');
                                setExpressGroupId('');
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Todas ({expressCascade.campuses.length})</option>
                              {expressCascade.campuses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>

                          <FormField label="Jornada">
                            <SearchableSelect
                              value={expressShiftId}
                              onChange={(e) => {
                                setExpressShiftId(e.target.value);
                                setExpressGradeId('');
                                setExpressGroupId('');
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Todas ({expressCascade.shifts.length})</option>
                              {expressCascade.shifts.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>

                          <FormField label="Grado">
                            <SearchableSelect
                              value={expressGradeId}
                              onChange={(e) => {
                                setExpressGradeId(e.target.value);
                                setExpressGroupId('');
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Todos ({expressCascade.grades.length})</option>
                              {expressCascade.grades.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>

                          <FormField label="Grupo Definitivo" required>
                            <SearchableSelect
                              value={expressGroupId}
                              onChange={(e) => setExpressGroupId(e.target.value)}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Selecciona grupo...</option>
                              {expressCascade.groups.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {formatAcademicGroupLabel(g)} ({g.enrolledCount}/{g.maxCapacity})
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                        <button
                          type="button"
                          onClick={() => setEnrollView('LIST')}
                          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={
                            saving ||
                            !expressStudent ||
                            !expressGroupId ||
                            Boolean(expressExistingInTargetYear)
                          }
                          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {saving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Zap className="h-4 w-4" />
                          )}
                          {saving ? 'Matriculando...' : 'Matricular Ahora (1 Paso)'}
                        </button>
                      </div>
                    </form>
                  ) : (
                <form noValidate onSubmit={submitEnrollment} className="space-y-5">
                  {formalizingEnrollment && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950">
                      <strong>Formalizando Inscripción {formalizingEnrollment.enrollmentCode}:</strong>{' '}
                      {formalizingEnrollment.student.fullName} (
                      {formalizingEnrollment.student.documentType}{' '}
                      {formalizingEnrollment.student.documentNumber}). Confirma el grupo definitivo,
                      variables SIMAT y acudiente principal para pasar a estado{' '}
                      <strong>MATRICULADO</strong>.
                    </div>
                  )}

                  {/* Barra de pasos (3 Pasos) */}
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      {
                        num: 1 as const,
                        title: 'Paso 1: Ubicación Académica',
                        desc: 'Año, Sede, Jornada, Grado y Grupo',
                      },
                      {
                        num: 2 as const,
                        title: 'Paso 2: Estudiante y SIMAT',
                        desc: formalizingEnrollment
                          ? 'Estudiante inscrito + variables'
                          : 'Existente o registro directo',
                      },
                      {
                        num: 3 as const,
                        title: 'Paso 3: Acudiente y Confirmar',
                        desc: 'Acudiente principal + cupo FOR UPDATE',
                      },
                    ].map((s) => (
                      <button
                        key={s.num}
                        type="button"
                        onClick={() => setEnrollStep(s.num)}
                        className={`rounded-xl border px-4 py-3 text-left text-xs transition ${
                          enrollStep === s.num
                            ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                            : enrollStep > s.num
                              ? 'border-emerald-200 bg-emerald-50/50'
                              : 'border-slate-200 bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                              enrollStep === s.num
                                ? 'bg-blue-600 text-white'
                                : enrollStep > s.num
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {enrollStep > s.num ? '✓' : s.num}
                          </span>
                          <strong className="text-slate-900">{s.title}</strong>
                        </div>
                        <p className="mt-1 pl-7 text-[11px] text-slate-600">{s.desc}</p>
                      </button>
                    ))}
                  </div>

                  {/* PASO 1: UBICACIÓN EN CASCADA + SELECT DE GRUPO SEPARADO + LISTADO DE GRUPOS Y CUPOS ABAJO */}
                  {enrollStep === 1 && (
                    <div className="space-y-5 rounded-xl border border-slate-200 p-5">
                      {!formalizingEnrollment &&
                        openInscriptionYear &&
                        currentActiveYear &&
                        enrollForm.academicYearId === currentActiveYear.id && (
                          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                            <span>
                              <strong>Atención:</strong> existe el año{' '}
                              <strong>{openInscriptionYear.yearCode} ({openInscriptionYear.name})</strong> en estado{' '}
                              <strong>En Inscripción</strong>. Verifica que realmente deseas matricular en el año{' '}
                              <strong>Vigente ({currentActiveYear.yearCode})</strong>.
                            </span>
                          </div>
                        )}
                      {/* Fila 1: Cascada dependiente Año Lectivo → Sede → Jornada → Grado */}
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <FormField label="Año Lectivo" required error={enrollErrors.academicYearId}>
                          <SearchableSelect
                            value={enrollForm.academicYearId}
                            disabled={Boolean(formalizingEnrollment)}
                            onChange={(e) => {
                              setEnrollForm({
                                ...enrollForm,
                                academicYearId: e.target.value,
                                academicGroupId: '',
                              });
                              setWizardCampusId('');
                              setWizardShiftId('');
                              setWizardGradeId('');
                              setEnrollErrors((p) => ({ ...p, academicYearId: '' }));
                            }}
                            className={fieldInputClass(Boolean(enrollErrors.academicYearId))}
                          >
                            <option value="">Selecciona año activo...</option>
                            {activeEnrollmentYears.map((y) => (
                              <option key={y.id} value={y.id}>
                                {y.yearCode} — {y.name} ({getAcademicYearStatusLabel(resolveAcademicYearStatus(y))})
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Sede Educativa">
                          <SearchableSelect
                            value={wizardCampusId}
                            onChange={(e) => {
                              setWizardCampusId(e.target.value);
                              setWizardShiftId('');
                              setWizardGradeId('');
                              setEnrollForm((p) => ({ ...p, academicGroupId: '' }));
                            }}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todas las sedes ({wizardCascade.campuses.length})</option>
                            {wizardCascade.campuses.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.code})
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Jornada">
                          <SearchableSelect
                            value={wizardShiftId}
                            onChange={(e) => {
                              setWizardShiftId(e.target.value);
                              setWizardGradeId('');
                              setEnrollForm((p) => ({ ...p, academicGroupId: '' }));
                            }}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todas las jornadas ({wizardCascade.shifts.length})</option>
                            {wizardCascade.shifts.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>

                        <FormField label="Grado / CLEI">
                          <SearchableSelect
                            value={wizardGradeId}
                            onChange={(e) => {
                              setWizardGradeId(e.target.value);
                              setEnrollForm((p) => ({ ...p, academicGroupId: '' }));
                            }}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todos los grados ({wizardCascade.grades.length})</option>
                            {wizardCascade.grades.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>
                      </div>

                      {/* Fila 2: Select separado de Grupo Definitivo */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                        <FormField
                          label="Grupo Académico Definitivo (obligatorio)"
                          required
                          error={enrollErrors.academicGroupId}
                          hint="Puedes buscar y elegir el grupo aquí o hacer clic directamente sobre cualquier grupo en el listado inferior."
                        >
                          <SearchableSelect
                            value={enrollForm.academicGroupId}
                            onChange={(e) => {
                              const gid = e.target.value;
                              const grp = groups.find((g) => g.id === gid);
                              setEnrollForm({ ...enrollForm, academicGroupId: gid });
                              if (grp) {
                                setWizardCampusId(grp.campusId);
                                setWizardShiftId(grp.shiftId);
                                setWizardGradeId(grp.gradeLevelId);
                              }
                              setEnrollErrors((p) => ({ ...p, academicGroupId: '' }));
                            }}
                            className={fieldInputClass(Boolean(enrollErrors.academicGroupId))}
                          >
                            <option value="">Selecciona un grupo...</option>
                            {wizardFilteredGroups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {formatAcademicGroupLabel(g)} · {g.campus.code} · {g.shift.name} —{' '}
                                {g.enrolledCount}/{g.maxCapacity} mat.
                              </option>
                            ))}
                          </SearchableSelect>
                        </FormField>
                      </div>

                      {/* Advertencia (no bloqueante por defecto) cuando el grupo seleccionado alcanzó su cupo */}
                      {selectedEnrollGroup &&
                        selectedEnrollGroup.enrolledCount >= selectedEnrollGroup.maxCapacity && (
                          <div
                            className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
                              enforceCapacity
                                ? 'border-red-300 bg-red-50 text-red-950'
                                : 'border-amber-300 bg-amber-50 text-amber-950'
                            }`}
                          >
                            <AlertTriangle
                              className={`mt-0.5 h-4 w-4 shrink-0 ${
                                enforceCapacity ? 'text-red-600' : 'text-amber-600'
                              }`}
                            />
                            <div>
                              <p className="font-bold">
                                Advertencia: el grupo{' '}
                                {formatAcademicGroupLabel(selectedEnrollGroup)} alcanzó su cupo
                                máximo ({selectedEnrollGroup.enrolledCount}/
                                {selectedEnrollGroup.maxCapacity})
                              </p>
                              <p className="mt-0.5">
                                {enforceCapacity
                                  ? 'La Configuración Global tiene activo el bloqueo estricto de cupos; selecciona otro grupo o amplía el cupo en Grupos y Cupos.'
                                  : 'El cupo es informativo según Configuración Global: puedes continuar y matricular en sobrecupo.'}
                              </p>
                            </div>
                          </div>
                        )}

                      {/* Parte inferior: Listado de todos los grupos y cupos para la selección (clicables) */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                        <p className="font-bold text-slate-900">
                          Grupos y cupos disponibles
                          {wizardGradeId
                            ? ` — ${wizardCascade.grades.find((g) => g.id === wizardGradeId)?.name ?? ''} (${wizardFilteredGroups.length})`
                            : ` (${wizardFilteredGroups.length})`}
                        </p>
                        {wizardFilteredGroups.length === 0 ? (
                          <p className="mt-2 text-amber-800">
                            No hay grupos activos configurados para los filtros seleccionados.
                          </p>
                        ) : (
                          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                            {wizardFilteredGroups.map((g) => {
                              const isSelected = enrollForm.academicGroupId === g.id;
                              const full = g.enrolledCount >= g.maxCapacity;
                              const pct =
                                g.maxCapacity > 0
                                  ? Math.min(100, Math.round((g.enrolledCount / g.maxCapacity) * 100))
                                  : 0;
                              return (
                                <button
                                  key={g.id}
                                  type="button"
                                  onClick={() => {
                                    setEnrollForm({ ...enrollForm, academicGroupId: g.id });
                                    setWizardCampusId(g.campusId);
                                    setWizardShiftId(g.shiftId);
                                    setWizardGradeId(g.gradeLevelId);
                                    setEnrollErrors((p) => ({ ...p, academicGroupId: '' }));
                                  }}
                                  className={`rounded-xl border p-3 text-left transition ${
                                    isSelected
                                      ? 'border-blue-600 bg-blue-50/90 ring-2 ring-blue-500/40'
                                      : full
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
                                        {g.gradeLevel.name} · {g.campus.name} · {g.shift.name}
                                      </p>
                                    </div>
                                    {isSelected ? (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                        <CheckCircle2 className="h-3 w-3" />
                                        Elegido
                                      </span>
                                    ) : full ? (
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
                                        full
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

                      <div className="flex justify-between gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setFormalizingEnrollment(null);
                            onClearFormalizeEnrollment?.();
                            setEnrollView('LIST');
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!enrollForm.academicYearId || !enrollForm.academicGroupId) {
                              toast.warning(
                                'Selecciona Año y Grupo',
                                'El grupo definitivo es obligatorio para matricular.',
                              );
                              return;
                            }
                            setEnrollStep(2);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          Siguiente: Estudiante y SIMAT
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 2: ESTUDIANTE (EXISTENTE O CREACIÓN DIRECTA) + SIMAT / SIMPADE */}
                  {enrollStep === 2 && (
                    <div className="space-y-4 rounded-xl border border-slate-200 p-5">
                      {formalizingEnrollment ? (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                          <p className="font-bold">Estudiante Inscrito</p>
                          <p className="mt-1 text-sm font-bold text-slate-900">
                            {formalizingEnrollment.student.fullName}
                          </p>
                          <p className="text-slate-700">
                            {formalizingEnrollment.student.documentType}{' '}
                            {formalizingEnrollment.student.documentNumber} · Código:{' '}
                            {formalizingEnrollment.student.studentCode}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <button
                              type="button"
                              onClick={() => setStudentInputMode('EXISTING')}
                              className={`rounded-xl border p-3 text-left text-xs transition ${
                                studentInputMode === 'EXISTING'
                                  ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                                  : 'border-slate-200 bg-white'
                              }`}
                            >
                              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                                <Search className="h-3.5 w-3.5 text-blue-600" />
                                Seleccionar Estudiante Existente
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600">
                                Estudiante antiguo o previamente registrado en el directorio.
                              </p>
                            </button>
                            <button
                              type="button"
                              onClick={() => setStudentInputMode('NEW')}
                              className={`rounded-xl border p-3 text-left text-xs transition ${
                                studentInputMode === 'NEW'
                                  ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                                  : 'border-slate-200 bg-white'
                              }`}
                            >
                              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                                <UserPlus className="h-3.5 w-3.5 text-emerald-600" />
                                Matrícula Directa (Estudiante Nuevo)
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600">
                                Registra datos básicos del documento sin requerir inscripción previa.
                              </p>
                            </button>
                          </div>

                          {studentInputMode === 'EXISTING' ? (
                            <FormField
                              label="Estudiante del Directorio"
                              required
                              error={enrollErrors.studentId}
                            >
                              <SearchableSelect
                                value={enrollForm.studentId}
                                onChange={(e) => {
                                  setEnrollForm({ ...enrollForm, studentId: e.target.value });
                                  setEnrollErrors((p) => ({ ...p, studentId: '' }));
                                }}
                                className={fieldInputClass(Boolean(enrollErrors.studentId))}
                              >
                                <option value="">Selecciona estudiante...</option>
                                {students.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.fullName} — {s.documentType} {s.documentNumber} (
                                    {s.studentCode})
                                  </option>
                                ))}
                              </SearchableSelect>
                            </FormField>
                          ) : (
                            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 lg:grid-cols-3">
                              <FormField label="Tipo Documento" required>
                                <SearchableSelect
                                  value={inlineStudentForm.documentType}
                                  onChange={(e) =>
                                    setInlineStudentForm({
                                      ...inlineStudentForm,
                                      documentType: e.target.value as (typeof DOC_TYPES)[number],
                                    })
                                  }
                                  className={fieldInputClass(false)}
                                >
                                  {DOC_TYPES.map((dt) => (
                                    <option key={dt} value={dt}>
                                      {dt}
                                    </option>
                                  ))}
                                </SearchableSelect>
                              </FormField>
                              <FormField
                                label="Número Documento"
                                required
                                error={enrollErrors.documentNumber}
                              >
                                <input
                                  value={inlineStudentForm.documentNumber}
                                  onChange={(e) =>
                                    setInlineStudentForm({
                                      ...inlineStudentForm,
                                      documentNumber: e.target.value,
                                    })
                                  }
                                  className={fieldInputClass(Boolean(enrollErrors.documentNumber))}
                                />
                              </FormField>
                              <FormField
                                label="Fecha de Nacimiento"
                                required
                                error={enrollErrors.birthDate}
                              >
                                <input
                                  type="date"
                                  value={inlineStudentForm.birthDate}
                                  onChange={(e) =>
                                    setInlineStudentForm({
                                      ...inlineStudentForm,
                                      birthDate: e.target.value,
                                    })
                                  }
                                  className={fieldInputClass(Boolean(enrollErrors.birthDate))}
                                />
                              </FormField>
                              <FormField
                                label="Primer Nombre"
                                required
                                error={enrollErrors.firstName}
                              >
                                <input
                                  value={inlineStudentForm.firstName}
                                  onChange={(e) =>
                                    setInlineStudentForm({
                                      ...inlineStudentForm,
                                      firstName: e.target.value,
                                    })
                                  }
                                  className={fieldInputClass(Boolean(enrollErrors.firstName))}
                                />
                              </FormField>
                              <FormField label="Segundo Nombre">
                                <input
                                  value={inlineStudentForm.middleName}
                                  onChange={(e) =>
                                    setInlineStudentForm({
                                      ...inlineStudentForm,
                                      middleName: e.target.value,
                                    })
                                  }
                                  className={fieldInputClass(false)}
                                />
                              </FormField>
                              <FormField
                                label="Primer Apellido"
                                required
                                error={enrollErrors.lastName}
                              >
                                <input
                                  value={inlineStudentForm.lastName}
                                  onChange={(e) =>
                                    setInlineStudentForm({
                                      ...inlineStudentForm,
                                      lastName: e.target.value,
                                    })
                                  }
                                  className={fieldInputClass(Boolean(enrollErrors.lastName))}
                                />
                              </FormField>
                              <FormField label="Segundo Apellido">
                                <input
                                  value={inlineStudentForm.secondLastName}
                                  onChange={(e) =>
                                    setInlineStudentForm({
                                      ...inlineStudentForm,
                                      secondLastName: e.target.value,
                                    })
                                  }
                                  className={fieldInputClass(false)}
                                />
                              </FormField>
                              <FormField label="Sexo Biológico">
                                <SearchableSelect
                                  value={inlineStudentForm.biologicalSex}
                                  onChange={(e) =>
                                    setInlineStudentForm({
                                      ...inlineStudentForm,
                                      biologicalSex: e.target.value as typeof inlineStudentForm.biologicalSex,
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
                              <FormField label="Dirección de Residencia">
                                <input
                                  value={inlineStudentForm.residenceAddress}
                                  onChange={(e) =>
                                    setInlineStudentForm({
                                      ...inlineStudentForm,
                                      residenceAddress: e.target.value,
                                    })
                                  }
                                  className={fieldInputClass(false)}
                                />
                              </FormField>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Variables SIMAT */}
                      <div className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
                        <FormField label="Código Matrícula (auto)">
                          <input
                            value={enrollForm.enrollmentCode}
                            disabled={Boolean(formalizingEnrollment)}
                            onChange={(e) =>
                              setEnrollForm({
                                ...enrollForm,
                                enrollmentCode: e.target.value.toUpperCase(),
                              })
                            }
                            placeholder="Autogenerado"
                            className={fieldInputClass(false)}
                          />
                        </FormField>
                        <FormField label="ID Externo SIMAT">
                          <input
                            value={enrollForm.simatExternalId}
                            onChange={(e) =>
                              setEnrollForm({ ...enrollForm, simatExternalId: e.target.value })
                            }
                            placeholder="Opcional"
                            className={fieldInputClass(false)}
                          />
                        </FormField>
                        <FormField label="I.E. Anterior">
                          <input
                            value={enrollForm.previousInstitution}
                            onChange={(e) =>
                              setEnrollForm({ ...enrollForm, previousInstitution: e.target.value })
                            }
                            placeholder="Opcional"
                            className={fieldInputClass(false)}
                          />
                        </FormField>
                      </div>

                      <div className="grid gap-2.5 text-xs sm:grid-cols-4">
                        <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                          <input
                            type="checkbox"
                            checked={enrollForm.isRepeating}
                            onChange={(e) =>
                              setEnrollForm({ ...enrollForm, isRepeating: e.target.checked })
                            }
                          />
                          <span>Repitente</span>
                        </label>
                        <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                          <input
                            type="checkbox"
                            checked={enrollForm.isOverAge}
                            onChange={(e) =>
                              setEnrollForm({ ...enrollForm, isOverAge: e.target.checked })
                            }
                          />
                          <span>Extraedad</span>
                        </label>
                        <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                          <input
                            type="checkbox"
                            checked={enrollForm.receivesPae}
                            onChange={(e) =>
                              setEnrollForm({ ...enrollForm, receivesPae: e.target.checked })
                            }
                          />
                          <span>Beneficiario PAE</span>
                        </label>
                        <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                          <input
                            type="checkbox"
                            checked={enrollForm.usesSchoolTransport}
                            onChange={(e) =>
                              setEnrollForm({
                                ...enrollForm,
                                usesSchoolTransport: e.target.checked,
                              })
                            }
                          />
                          <span>Transporte Escolar</span>
                        </label>
                      </div>

                      {/* Factores SIMPADE opcionales colapsables */}
                      <div className="border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          onClick={() => setShowWizardSimpade((v) => !v)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 hover:underline"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          {showWizardSimpade
                            ? 'Ocultar caracterización SIMPADE inicial'
                            : 'Agregar caracterización SIMPADE inicial (opcional)'}
                        </button>

                        {showWizardSimpade && (
                          <div className="mt-3 grid gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 sm:grid-cols-3">
                            <FormField label="Tipo de Vivienda">
                              <SearchableSelect
                                value={enrollForm.housingType}
                                onChange={(e) =>
                                  setEnrollForm({ ...enrollForm, housingType: e.target.value })
                                }
                                className={fieldInputClass(false)}
                              >
                                <option value="">Sin especificar</option>
                                <option value="PROPIA">Propia</option>
                                <option value="ARRIENDO">Arriendo</option>
                                <option value="FAMILIAR">Familiar</option>
                                <option value="OTRA">Otra</option>
                              </SearchableSelect>
                            </FormField>
                            <FormField label="¿Internet en casa?">
                              <SearchableSelect
                                value={enrollForm.hasInternet}
                                onChange={(e) =>
                                  setEnrollForm({
                                    ...enrollForm,
                                    hasInternet: e.target.value as '' | 'true' | 'false',
                                  })
                                }
                                className={fieldInputClass(false)}
                              >
                                <option value="">Sin dato</option>
                                <option value="true">Sí</option>
                                <option value="false">No</option>
                              </SearchableSelect>
                            </FormField>
                            <FormField label="¿Computador / Tableta?">
                              <SearchableSelect
                                value={enrollForm.hasComputerOrTablet}
                                onChange={(e) =>
                                  setEnrollForm({
                                    ...enrollForm,
                                    hasComputerOrTablet: e.target.value as '' | 'true' | 'false',
                                  })
                                }
                                className={fieldInputClass(false)}
                              >
                                <option value="">Sin dato</option>
                                <option value="true">Sí</option>
                                <option value="false">No</option>
                              </SearchableSelect>
                            </FormField>
                            <FormField label="Desplazamiento (min)">
                              <input
                                type="number"
                                min={0}
                                max={480}
                                value={enrollForm.commuteMinutes}
                                onChange={(e) =>
                                  setEnrollForm({ ...enrollForm, commuteMinutes: e.target.value })
                                }
                                className={fieldInputClass(false)}
                              />
                            </FormField>
                            <FormField label="Personas hogar">
                              <input
                                type="number"
                                min={1}
                                max={30}
                                value={enrollForm.householdSize}
                                onChange={(e) =>
                                  setEnrollForm({ ...enrollForm, householdSize: e.target.value })
                                }
                                className={fieldInputClass(false)}
                              />
                            </FormField>
                            <FormField label="Inasistencias previas">
                              <input
                                type="number"
                                min={0}
                                max={365}
                                value={enrollForm.priorAbsencesCount}
                                onChange={(e) =>
                                  setEnrollForm({
                                    ...enrollForm,
                                    priorAbsencesCount: Number(e.target.value),
                                  })
                                }
                                className={fieldInputClass(false)}
                              />
                            </FormField>
                            <FormField
                              label="Notas sensibles SIMPADE (Cifrado AES-256-GCM)"
                              icon={Lock}
                              className="sm:col-span-3"
                            >
                              <textarea
                                rows={2}
                                value={enrollForm.sensitiveNotes}
                                onChange={(e) =>
                                  setEnrollForm({ ...enrollForm, sensitiveNotes: e.target.value })
                                }
                                className={fieldInputClass(false)}
                              />
                            </FormField>
                          </div>
                        )}
                      </div>

                      <div className="flex justify-between gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setEnrollStep(1)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <ArrowLeft className="h-4 w-4" />
                          Anterior
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!formalizingEnrollment) {
                              if (studentInputMode === 'EXISTING' && !enrollForm.studentId) {
                                toast.warning('Selecciona un estudiante');
                                return;
                              }
                              if (
                                studentInputMode === 'NEW' &&
                                (inlineStudentForm.documentNumber.trim().length < 4 ||
                                  inlineStudentForm.firstName.trim().length < 2 ||
                                  inlineStudentForm.lastName.trim().length < 2 ||
                                  !inlineStudentForm.birthDate)
                              ) {
                                toast.warning(
                                  'Completa los datos básicos del estudiante',
                                  'Documento, primer nombre, primer apellido y fecha de nacimiento son obligatorios.',
                                );
                                return;
                              }
                            }
                            setEnrollStep(3);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          Siguiente: Acudiente y Confirmación
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 3: ACUDIENTE(S) (NO BLOQUEANTE PERO CON ALERTA) + CONFIRMACIÓN */}
                  {enrollStep === 3 && (
                    <div className="space-y-4 rounded-xl border border-slate-200 p-5">
                      {/* Resumen del cupo y estudiante */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                        <p className="font-bold text-slate-900">Resumen de Matrícula</p>
                        <p className="mt-1 text-slate-700">
                          <strong>Estudiante:</strong>{' '}
                          {selectedStudentForWizard
                            ? `${selectedStudentForWizard.fullName} (${selectedStudentForWizard.documentType} ${selectedStudentForWizard.documentNumber})`
                            : `${inlineStudentForm.firstName} ${inlineStudentForm.lastName} (${inlineStudentForm.documentType} ${inlineStudentForm.documentNumber})`}
                        </p>
                        {selectedEnrollGroup && (
                          <p className="mt-0.5 text-slate-600">
                            <strong>Ubicación:</strong> {selectedEnrollGroup.academicYear.name} ·{' '}
                            {selectedEnrollGroup.campus.name} · {selectedEnrollGroup.shift.name} ·{' '}
                            {selectedEnrollGroup.gradeLevel.name} ·{' '}
                            <strong>{formatAcademicGroupShortLabel(selectedEnrollGroup)}</strong> (Cupos:{' '}
                            {selectedEnrollGroup.enrolledCount}/{selectedEnrollGroup.maxCapacity})
                          </p>
                        )}
                      </div>

                      <InlineGuardianPicker
                        token={token}
                        guardians={guardians}
                        draft={enrollGuardianDraft}
                        onChange={setEnrollGuardianDraft}
                        existingStudentId={selectedStudentForWizard?.id}
                        existingStudentGuardians={selectedStudentForWizard?.guardians ?? []}
                        onStudentGuardiansChanged={loadAll}
                        allowSkip={!requirePrimaryGuardian || Boolean(selectedStudentForWizard?.guardians?.some((g) => g.isPrimaryGuardian))}
                        skipLabel="Puedes matricular sin acudiente, pero quedará marcada la alerta hasta asignarlo."
                      />

                      {/* Aviso cuando falta acudiente principal (no bloqueante por defecto; configurable en Configuración Global) */}
                      {!(selectedStudentForWizard?.guardians?.some((g) => g.isPrimaryGuardian)) &&
                        enrollGuardianDraft.mode === 'NONE' && (
                          <div
                            className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
                              requirePrimaryGuardian
                                ? 'border-red-300 bg-red-50 text-red-950'
                                : 'border-amber-300 bg-amber-50 text-amber-950'
                            }`}
                          >
                            <AlertTriangle
                              className={`mt-0.5 h-4 w-4 shrink-0 ${
                                requirePrimaryGuardian ? 'text-red-600' : 'text-amber-600'
                              }`}
                            />
                            <div>
                              <p className="font-bold">
                                {requirePrimaryGuardian
                                  ? 'Acudiente principal obligatorio (Configuración Global)'
                                  : 'Falta asignar un acudiente principal (no bloquea la matrícula)'}
                              </p>
                              <p className="mt-0.5">
                                {requirePrimaryGuardian
                                  ? 'Selecciona un acudiente existente o registra uno nuevo arriba antes de confirmar la matrícula.'
                                  : 'Puedes confirmar la matrícula ahora mismo, pero el registro aparecerá señalado con la alerta "Falta acudiente" en el directorio y pendiente en la Ficha de Matrícula.'}
                              </p>
                            </div>
                          </div>
                        )}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                        <button
                          type="button"
                          onClick={() => setEnrollStep(2)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <ArrowLeft className="h-4 w-4" />
                          Anterior
                        </button>
                        <button
                          type="submit"
                          disabled={saving}
                          className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {saving
                            ? 'Procesando (FOR UPDATE)...'
                            : formalizingEnrollment
                              ? 'Confirmar y Formalizar Matrícula'
                              : 'Confirmar Matrícula (FOR UPDATE)'}
                        </button>
                      </div>
                    </div>
                  )}
                </form>
                  )}
                </div>
              )}

              {enrollView === 'TRANSFER' && transferTarget && (
                <form noValidate onSubmit={submitTransfer} className="space-y-5">
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-950">
                    <strong>Traslado atómico de grupo (doble SELECT ... FOR UPDATE):</strong>{' '}
                    {transferTarget.student.fullName} — Grupo actual:{' '}
                    <strong>{formatAcademicGroupLabel(transferTarget.academicGroup)}</strong> (
                    {transferTarget.academicYear.yearCode}).
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <FormField label="Sede Destino">
                      <SearchableSelect
                        value={transferCampusId}
                        onChange={(e) => {
                          setTransferCampusId(e.target.value);
                          setTransferShiftId('');
                          if (transferAllowGradeChange) setTransferGradeId('');
                          setTransferGroupId('');
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todas las sedes ({transferCascade.campuses.length})</option>
                        {transferCascade.campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Jornada Destino">
                      <SearchableSelect
                        value={transferShiftId}
                        onChange={(e) => {
                          setTransferShiftId(e.target.value);
                          if (transferAllowGradeChange) setTransferGradeId('');
                          setTransferGroupId('');
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todas las jornadas ({transferCascade.shifts.length})</option>
                        {transferCascade.shifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField
                      label={
                        transferAllowGradeChange
                          ? 'Grado Destino (Corrección habilitada)'
                          : 'Grado Destino (Bloqueado — mismo grado)'
                      }
                    >
                      <SearchableSelect
                        value={transferGradeId}
                        disabled={!transferAllowGradeChange}
                        onChange={(e) => {
                          setTransferGradeId(e.target.value);
                          setTransferGroupId('');
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos los grados ({transferCascade.grades.length})</option>
                        {transferCascade.grades.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950">
                    <input
                      type="checkbox"
                      checked={transferAllowGradeChange}
                      onChange={(e) => {
                        const allow = e.target.checked;
                        setTransferAllowGradeChange(allow);
                        if (!allow && transferTarget) {
                          setTransferGradeId(transferTarget.academicGroup.gradeLevel.id);
                          setTransferGroupId('');
                        }
                      }}
                    />
                    <Lock className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <span>
                      <strong>Permitir cambio de grado (corrección administrativa)</strong> — por defecto el
                      traslado conserva el grado actual ({transferTarget.academicGroup.gradeLevel.name}) para
                      evitar errores. Si habilitas esta opción debes indicar el motivo abajo.
                    </span>
                  </label>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      label="Grupo Destino (mismo año lectivo)"
                      required
                      error={transferErrors.targetAcademicGroupId}
                    >
                      <SearchableSelect
                        value={transferGroupId}
                        onChange={(e) => {
                          setTransferGroupId(e.target.value);
                          setTransferErrors({});
                        }}
                        className={fieldInputClass(Boolean(transferErrors.targetAcademicGroupId))}
                      >
                        <option value="">Selecciona grupo destino...</option>
                        {transferCascade.groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {formatAcademicGroupLabel(g)} · {g.campus.code} · {g.shift.name} —{' '}
                            {g.enrolledCount}/{g.maxCapacity} cupos
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField
                      label="Motivo del Traslado (auditoría)"
                      required={transferAllowGradeChange}
                      error={transferErrors.reason}
                    >
                      <input
                        value={transferReason}
                        onChange={(e) => {
                          setTransferReason(e.target.value);
                          setTransferErrors((p) => ({ ...p, reason: '' }));
                        }}
                        placeholder={
                          transferAllowGradeChange
                            ? 'Obligatorio: justifica la corrección administrativa de grado'
                            : 'Solicitud familiar / cambio de jornada'
                        }
                        className={fieldInputClass(Boolean(transferErrors.reason))}
                      />
                    </FormField>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setTransferTarget(null);
                        setEnrollView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-800 disabled:opacity-50"
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                      {saving ? 'Trasladando...' : 'Ejecutar Traslado Atómico'}
                    </button>
                  </div>
                </form>
              )}

              {enrollView === 'WITHDRAW' && withdrawTarget && (
                <form noValidate onSubmit={submitWithdraw} className="space-y-5">
                  <div className="rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-950">
                    <strong>Retiro Oficial SIMPADE:</strong> {withdrawTarget.student.fullName} (
                    {withdrawTarget.enrollmentCode}) en{' '}
                    {formatAcademicGroupLabel(withdrawTarget.academicGroup)}. Al confirmar se
                    registrará la causa SIMPADE, se liberará el cupo en el grupo bajo <code>FOR UPDATE</code> y se
                    emitirá alerta SSE.
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <FormField
                      label="Causa Oficial SIMPADE"
                      required
                      error={withdrawErrors.withdrawalCauseId}
                      className="sm:col-span-2"
                    >
                      <SearchableSelect
                        value={withdrawCauseId}
                        onChange={(e) => {
                          setWithdrawCauseId(e.target.value);
                          setWithdrawErrors({});
                        }}
                        className={fieldInputClass(Boolean(withdrawErrors.withdrawalCauseId))}
                      >
                        <option value="">Selecciona causa SIMPADE...</option>
                        {causes
                          .filter((c) => c.isActive)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              [{c.simpadeCode}] {c.category} — {c.name}
                            </option>
                          ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Fecha de Retiro">
                      <input
                        type="date"
                        value={withdrawDate}
                        onChange={(e) => setWithdrawDate(e.target.value)}
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField label="Observaciones de Secretaría / Orientación" className="sm:col-span-3">
                      <textarea
                        rows={3}
                        value={withdrawNotes}
                        onChange={(e) => setWithdrawNotes(e.target.value)}
                        placeholder="Detalle del acta de retiro o seguimiento familiar..."
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setWithdrawTarget(null);
                        setEnrollView('LIST');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <X className="h-4 w-4" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
                    >
                      <UserMinus className="h-4 w-4" />
                      {saving ? 'Procesando...' : 'Confirmar Retiro y Liberar Cupo'}
                    </button>
                  </div>
                </form>
              )}

              {enrollView === 'SIMPADE' && simpadeTarget && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
                    <span>
                      <strong>Perfil Preventivo SIMPADE:</strong> {simpadeTarget.student.fullName} (
                      {simpadeTarget.enrollmentCode}) ·{' '}
                      {formatAcademicGroupLabel(simpadeTarget.academicGroup)}
                    </span>
                    {simpadeTarget.simpadeProfile && (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          RISK_BADGE[simpadeTarget.simpadeProfile.riskLevel] ?? 'bg-slate-200'
                        }`}
                      >
                        Riesgo actual: {simpadeTarget.simpadeProfile.riskLevel} (
                        {simpadeTarget.simpadeProfile.riskScore}/100)
                      </span>
                    )}
                  </div>

                  <form onSubmit={submitSimpade} className="space-y-5">
                    <div className="grid gap-4 sm:grid-cols-3">
                      <FormField label="Tipo de Vivienda">
                        <SearchableSelect
                          value={simpadeForm.housingType}
                          onChange={(e) =>
                            setSimpadeForm({ ...simpadeForm, housingType: e.target.value })
                          }
                          className={fieldInputClass(false)}
                        >
                          <option value="">Sin especificar</option>
                          <option value="PROPIA">Propia</option>
                          <option value="ARRIENDO">Arriendo</option>
                          <option value="FAMILIAR">Familiar</option>
                          <option value="OTRA">Otra</option>
                        </SearchableSelect>
                      </FormField>
                      <FormField label="Internet en casa">
                        <SearchableSelect
                          value={simpadeForm.hasInternet}
                          onChange={(e) =>
                            setSimpadeForm({
                              ...simpadeForm,
                              hasInternet: e.target.value as '' | 'true' | 'false',
                            })
                          }
                          className={fieldInputClass(false)}
                        >
                          <option value="">Sin dato</option>
                          <option value="true">Sí</option>
                          <option value="false">No</option>
                        </SearchableSelect>
                      </FormField>
                      <FormField label="Computador / Tableta">
                        <SearchableSelect
                          value={simpadeForm.hasComputerOrTablet}
                          onChange={(e) =>
                            setSimpadeForm({
                              ...simpadeForm,
                              hasComputerOrTablet: e.target.value as '' | 'true' | 'false',
                            })
                          }
                          className={fieldInputClass(false)}
                        >
                          <option value="">Sin dato</option>
                          <option value="true">Sí</option>
                          <option value="false">No</option>
                        </SearchableSelect>
                      </FormField>
                      <FormField label="Desplazamiento (min)">
                        <input
                          type="number"
                          value={simpadeForm.commuteMinutes}
                          onChange={(e) =>
                            setSimpadeForm({ ...simpadeForm, commuteMinutes: e.target.value })
                          }
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Tamaño Hogar">
                        <input
                          type="number"
                          value={simpadeForm.householdSize}
                          onChange={(e) =>
                            setSimpadeForm({ ...simpadeForm, householdSize: e.target.value })
                          }
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Inasistencias Previas">
                        <input
                          type="number"
                          value={simpadeForm.priorAbsencesCount}
                          onChange={(e) =>
                            setSimpadeForm({
                              ...simpadeForm,
                              priorAbsencesCount: Number(e.target.value),
                            })
                          }
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField
                        label="Actualizar Notas Sociofamiliares Sensibles (AES-256-GCM)"
                        icon={Lock}
                        hint="Déjalo vacío para conservar el sobre cifrado actual."
                        className="sm:col-span-3"
                      >
                        <textarea
                          rows={3}
                          value={simpadeForm.sensitiveNotes}
                          onChange={(e) =>
                            setSimpadeForm({ ...simpadeForm, sensitiveNotes: e.target.value })
                          }
                          placeholder="Nuevo texto confidencial..."
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                      <button
                        type="button"
                        onClick={() => {
                          setSimpadeTarget(null);
                          setEnrollView('LIST');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <X className="h-4 w-4" />
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
                      >
                        <Save className="h-4 w-4" />
                        {saving ? 'Guardando...' : 'Guardar y Recalcular Riesgo SIMPADE'}
                      </button>
                    </div>
                  </form>

                  {simpadeTarget.simpadeProfile?.hasSensitiveNotes && (
                    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                        <Lock className="h-4 w-4" />
                        Sobre cifrado AES-256-GCM registrado (consulta auditada en <code>aud_datos_sensibles</code>)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <input
                          value={decryptJustification}
                          onChange={(e) => setDecryptJustification(e.target.value)}
                          placeholder="Justificación obligatoria (mín. 10 caracteres) para descifrar..."
                          className="min-w-[260px] flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={handleDecryptSimpadeNotes}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          <Eye className="h-4 w-4" />
                          Descifrar (ABAC-06)
                        </button>
                      </div>
                      {decryptedText !== null && (
                        <div className="rounded-lg border border-amber-300 bg-white p-3 text-xs text-slate-800">
                          <strong className="block text-[11px] uppercase text-amber-800">
                            Contenido Descifrado (AES-256-GCM):
                          </strong>
                          <p className="mt-1 whitespace-pre-wrap">{decryptedText}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ESTUDIANTES (FICHA INTEGRAL SIMAT / DECRETO 1421) */}
          {activeTab === 'STUDENTS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={studentView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingStudent) openNewStudent();
                    else setStudentView('FORM');
                  } else {
                    setEditingStudent(null);
                    setStudentView('LIST');
                  }
                }}
                tabs={[
                  {
                    id: 'LIST',
                    label: 'Directorio de Estudiantes',
                    icon: Contact,
                    badgeCount: students.length,
                  },
                  {
                    id: 'FORM',
                    label: editingStudent
                      ? `Editando: ${editingStudent.studentCode}`
                      : 'Registrar Nuevo Estudiante',
                    icon: editingStudent ? Pencil : Plus,
                    hasError: Object.values(studentErrors).some(Boolean),
                  },
                ]}
              />

              {studentView === 'LIST' && (
                <DataTable
                  title="Directorio de Estudiantes (SIMAT)"
                  exportFilename="estudiantes_simat"
                  schoolName={schoolName}
                  data={students}
                  getRowKey={(s) => s.id}
                  searchPlaceholder="Buscar por nombre, documento, código o EPS..."
                  emptyMessage="No hay estudiantes registrados todavía."
                  columns={[
                    {
                      key: 'student',
                      header: 'Estudiante',
                      render: (s) => (
                        <div>
                          <p className="font-semibold text-slate-900">{s.fullName}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {s.studentCode} · {s.documentType} {s.documentNumber} · {s.age} años
                          </p>
                        </div>
                      ),
                      exportValue: (s) => `${s.fullName} (${s.documentType} ${s.documentNumber})`,
                    },
                    {
                      key: 'health',
                      header: 'Salud / Zona / Estrato',
                      render: (s) => (
                        <div className="text-slate-700">
                          <p>
                            {s.epsName || 'Sin EPS'} {s.bloodType ? `· RH ${s.bloodType}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {s.residenceZone || '—'}
                            {s.stratum !== null ? ` · Estrato ${s.stratum}` : ''}
                            {s.sisbenGroup ? ` · SISBÉN ${s.sisbenGroup}` : ''}
                          </p>
                        </div>
                      ),
                      exportValue: (s) =>
                        [s.epsName, s.bloodType, s.residenceZone, s.stratum !== null ? `E${s.stratum}` : '']
                          .filter(Boolean)
                          .join(' | '),
                    },
                    {
                      key: 'flags',
                      header: 'Inclusión / Acudientes',
                      render: (s) => (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            {s.guardians.length} acud.
                          </span>
                          {s.hasPiar && (
                            <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800">
                              PIAR
                            </span>
                          )}
                          {s.conflictVictim && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Víctima
                            </span>
                          )}
                        </div>
                      ),
                      exportValue: (s) =>
                        `Acudientes: ${s.guardians.length}${s.hasPiar ? ' | PIAR' : ''}${s.conflictVictim ? ' | Víctima' : ''}`,
                    },
                    {
                      key: 'simat',
                      header: 'Completitud SIMAT',
                      render: (s) => (
                        <div
                          className="min-w-[110px]"
                          title={
                            s.simatCompleteness.missingFields.length > 0
                              ? `Faltantes: ${s.simatCompleteness.missingFields.join(', ')}`
                              : 'Ficha SIMAT completa'
                          }
                        >
                          <div className="flex items-center justify-between text-[11px] font-semibold">
                            <span>{s.simatCompleteness.percent}%</span>
                            <span className="text-slate-400">
                              {s.simatCompleteness.completedCount}/{s.simatCompleteness.totalCount}
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${
                                s.simatCompleteness.percent >= 90
                                  ? 'bg-emerald-600'
                                  : s.simatCompleteness.percent >= 60
                                    ? 'bg-amber-500'
                                    : 'bg-red-500'
                              }`}
                              style={{ width: `${s.simatCompleteness.percent}%` }}
                            />
                          </div>
                        </div>
                      ),
                      exportValue: (s) => `${s.simatCompleteness.percent}%`,
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (s) => (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditStudent(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar Ficha
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStudent(s)}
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

              {studentView === 'FORM' && (
                <div className="space-y-5">
                  <FormTabs
                    activeTab={studentFormTab}
                    onChange={(t) =>
                      setStudentFormTab(t as 'ID' | 'RESIDENCE' | 'INCLUSION' | 'GUARDIANS')
                    }
                    tabs={[
                      {
                        id: 'ID',
                        label: 'Identificación y Nacimiento',
                        icon: Contact,
                        hasError: Boolean(
                          studentErrors.documentNumber ||
                            studentErrors.firstName ||
                            studentErrors.lastName ||
                            studentErrors.birthDate,
                        ),
                      },
                      { id: 'RESIDENCE', label: 'Residencia y Salud (SIMAT)', icon: Home },
                      { id: 'INCLUSION', label: 'Inclusión y PIAR (Dec. 1421)', icon: HeartPulse },
                      ...(editingStudent
                        ? [
                            {
                              id: 'GUARDIANS',
                              label: 'Acudientes Vinculados',
                              icon: Link2,
                              badgeCount: editingStudent.guardians.length,
                            },
                          ]
                        : []),
                    ]}
                  />

                  {studentFormTab !== 'GUARDIANS' ? (
                    <form noValidate onSubmit={submitStudent} className="space-y-5">
                      {studentFormTab === 'ID' && (
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                          <FormField label="Tipo Documento" required>
                            <SearchableSelect
                              value={studentForm.documentType}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, documentType: e.target.value })
                              }
                              className={fieldInputClass(false)}
                            >
                              {DOC_TYPES.map((dt) => (
                                <option key={dt} value={dt}>
                                  {dt}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>
                          <FormField
                            label="Número de Documento"
                            required
                            error={studentErrors.documentNumber}
                          >
                            <input
                              value={studentForm.documentNumber}
                              onChange={(e) => {
                                setStudentForm({ ...studentForm, documentNumber: e.target.value });
                                setStudentErrors((p) => ({ ...p, documentNumber: '' }));
                              }}
                              className={fieldInputClass(Boolean(studentErrors.documentNumber))}
                            />
                          </FormField>
                          <FormField label="Código Estudiante (auto)">
                            <input
                              value={studentForm.studentCode}
                              onChange={(e) =>
                                setStudentForm({
                                  ...studentForm,
                                  studentCode: e.target.value.toUpperCase(),
                                })
                              }
                              placeholder="Autogenerado"
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="Sexo Biológico">
                            <SearchableSelect
                              value={studentForm.biologicalSex}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, biologicalSex: e.target.value })
                              }
                              className={fieldInputClass(false)}
                            >
                              <option value="M">Masculino (M)</option>
                              <option value="F">Femenino (F)</option>
                              <option value="INTERSEX">Intersexual</option>
                              <option value="UNSPECIFIED">Sin especificar</option>
                            </SearchableSelect>
                          </FormField>
                          <FormField label="Primer Nombre" required error={studentErrors.firstName}>
                            <input
                              value={studentForm.firstName}
                              onChange={(e) => {
                                setStudentForm({ ...studentForm, firstName: e.target.value });
                                setStudentErrors((p) => ({ ...p, firstName: '' }));
                              }}
                              className={fieldInputClass(Boolean(studentErrors.firstName))}
                            />
                          </FormField>
                          <FormField label="Segundo Nombre">
                            <input
                              value={studentForm.middleName}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, middleName: e.target.value })
                              }
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="Primer Apellido" required error={studentErrors.lastName}>
                            <input
                              value={studentForm.lastName}
                              onChange={(e) => {
                                setStudentForm({ ...studentForm, lastName: e.target.value });
                                setStudentErrors((p) => ({ ...p, lastName: '' }));
                              }}
                              className={fieldInputClass(Boolean(studentErrors.lastName))}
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
                          <FormField label="Fecha de Nacimiento" required error={studentErrors.birthDate}>
                            <input
                              type="date"
                              value={studentForm.birthDate}
                              onChange={(e) => {
                                setStudentForm({ ...studentForm, birthDate: e.target.value });
                                setStudentErrors((p) => ({ ...p, birthDate: '' }));
                              }}
                              className={fieldInputClass(Boolean(studentErrors.birthDate))}
                            />
                          </FormField>
                          <FormField label="País Nacimiento (ISO2)">
                            <input
                              maxLength={2}
                              value={studentForm.birthCountryCode}
                              onChange={(e) =>
                                setStudentForm({
                                  ...studentForm,
                                  birthCountryCode: e.target.value.toUpperCase(),
                                })
                              }
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="DIVIPOLA Nacimiento">
                            <input
                              value={studentForm.birthDivipolaCode}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, birthDivipolaCode: e.target.value })
                              }
                              placeholder="11001"
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="Depto / Mpio Expedición">
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                placeholder="Depto"
                                value={studentForm.expDepartmentCode}
                                onChange={(e) =>
                                  setStudentForm({
                                    ...studentForm,
                                    expDepartmentCode: e.target.value,
                                  })
                                }
                                className={fieldInputClass(false)}
                              />
                              <input
                                placeholder="Mpio"
                                value={studentForm.expMunicipalityCode}
                                onChange={(e) =>
                                  setStudentForm({
                                    ...studentForm,
                                    expMunicipalityCode: e.target.value,
                                  })
                                }
                                className={fieldInputClass(false)}
                              />
                            </div>
                          </FormField>
                        </div>
                      )}

                      {studentFormTab === 'RESIDENCE' && (
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                          <FormField label="Dirección de Residencia" className="sm:col-span-2">
                            <input
                              value={studentForm.residenceAddress}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, residenceAddress: e.target.value })
                              }
                              placeholder="Calle / Carrera / Barrio"
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="DIVIPOLA Residencia">
                            <input
                              value={studentForm.residenceDivipola}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, residenceDivipola: e.target.value })
                              }
                              placeholder="11001"
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="Zona">
                            <SearchableSelect
                              value={studentForm.residenceZone}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, residenceZone: e.target.value })
                              }
                              className={fieldInputClass(false)}
                            >
                              <option value="URBANA">Urbana</option>
                              <option value="RURAL">Rural</option>
                            </SearchableSelect>
                          </FormField>
                          <FormField label="Estrato (0–6)">
                            <SearchableSelect
                              value={studentForm.stratum}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, stratum: e.target.value })
                              }
                              className={fieldInputClass(false)}
                            >
                              <option value="">Sin dato</option>
                              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                                <option key={n} value={String(n)}>
                                  Estrato {n}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>
                          <FormField label="Grupo SISBÉN IV">
                            <input
                              value={studentForm.sisbenGroup}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, sisbenGroup: e.target.value })
                              }
                              placeholder="A1, B4, C2..."
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="EPS / Entidad de Salud">
                            <input
                              value={studentForm.epsName}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, epsName: e.target.value })
                              }
                              placeholder="Sura / Nueva EPS / Sanitas"
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="Grupo Sanguíneo y RH">
                            <SearchableSelect
                              value={studentForm.bloodType}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, bloodType: e.target.value })
                              }
                              className={fieldInputClass(false)}
                            >
                              {BLOOD_TYPES.map((bt) => (
                                <option key={bt || 'none'} value={bt}>
                                  {bt || 'Sin dato'}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>
                        </div>
                      )}

                      {studentFormTab === 'INCLUSION' && (
                        <div className="grid gap-4 sm:grid-cols-2">
                          <FormField label="Grupo Étnico (opcional)">
                            <input
                              value={studentForm.ethnicGroup}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, ethnicGroup: e.target.value })
                              }
                              placeholder="No aplica / Afrocolombiano / Indígena / Raizal"
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="Resguardo Indígena (opcional)">
                            <input
                              value={studentForm.indigenousReserve}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, indigenousReserve: e.target.value })
                              }
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="Tipo de Discapacidad (Decreto 1421)">
                            <input
                              value={studentForm.disabilityType}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, disabilityType: e.target.value })
                              }
                              placeholder="Ninguna / Auditiva / Cognitiva / Motriz..."
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField label="Capacidad / Talento Excepcional">
                            <input
                              value={studentForm.exceptionalAbility}
                              onChange={(e) =>
                                setStudentForm({
                                  ...studentForm,
                                  exceptionalAbility: e.target.value,
                                })
                              }
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                            <input
                              type="checkbox"
                              checked={studentForm.conflictVictim}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, conflictVictim: e.target.checked })
                              }
                              className="mt-0.5 h-4 w-4"
                            />
                            <span>
                              <strong className="block text-slate-900">Víctima del Conflicto Armado</strong>
                              <span className="mt-0.5 block text-slate-600">
                                Variable de enfoque diferencial SIMAT y factor preventivo SIMPADE.
                              </span>
                            </span>
                          </label>
                          <label className="flex items-start gap-3 rounded-xl border border-purple-200 bg-purple-50/60 p-3.5 text-xs">
                            <input
                              type="checkbox"
                              checked={studentForm.hasPiar}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, hasPiar: e.target.checked })
                              }
                              className="mt-0.5 h-4 w-4"
                            />
                            <span>
                              <strong className="block text-purple-950">Cuenta con PIAR (Decreto 1421)</strong>
                              <span className="mt-0.5 block text-purple-800">
                                Plan Individual de Ajustes Razonables activo para seguimiento docente.
                              </span>
                            </span>
                          </label>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStudent(null);
                            setStudentView('LIST');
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
                            : editingStudent
                              ? 'Actualizar Ficha Estudiantil'
                              : 'Guardar Estudiante'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    editingStudent && (
                      <div className="space-y-5">
                        <form
                          onSubmit={handleLinkGuardian}
                          className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3"
                        >
                          <FormField label="Acudiente del Directorio" required>
                            <SearchableSelect
                              value={linkGuardianId}
                              onChange={(e) => {
                                const id = e.target.value;
                                setLinkGuardianId(id);
                                const found = guardians.find((g) => g.id === id);
                                setLinkUpdateAddress(found?.address ?? '');
                                setLinkUpdatePhone(found?.phone ?? '');
                                setLinkUpdateEmail(found?.email ?? '');
                              }}
                              className={fieldInputClass(false)}
                            >
                              <option value="">Selecciona acudiente...</option>
                              {guardians.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.firstName} {g.lastName} ({g.documentType} {g.documentNumber})
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>
                          <FormField label="Parentesco">
                            <SearchableSelect
                              value={linkRelationship}
                              onChange={(e) => setLinkRelationship(e.target.value)}
                              className={fieldInputClass(false)}
                            >
                              {RELATIONSHIPS.map((rel) => (
                                <option key={rel} value={rel}>
                                  {rel}
                                </option>
                              ))}
                            </SearchableSelect>
                          </FormField>
                          <div className="flex items-end">
                            <button
                              type="submit"
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white"
                              style={{ backgroundColor: 'var(--brand-primary)' }}
                            >
                              <Link2 className="h-4 w-4" />
                              Vincular / Actualizar Contacto
                            </button>
                          </div>

                          {linkGuardianId && (
                            <>
                              <FormField label="Actualizar Dirección (Residencia)">
                                <input
                                  value={linkUpdateAddress}
                                  onChange={(e) => setLinkUpdateAddress(e.target.value)}
                                  placeholder="Dirección actual"
                                  className={fieldInputClass(false)}
                                />
                              </FormField>
                              <FormField label="Actualizar Teléfono">
                                <input
                                  value={linkUpdatePhone}
                                  onChange={(e) => setLinkUpdatePhone(e.target.value)}
                                  placeholder="Celular / Teléfono"
                                  className={fieldInputClass(false)}
                                />
                              </FormField>
                              <FormField label="Actualizar Correo">
                                <input
                                  type="email"
                                  value={linkUpdateEmail}
                                  onChange={(e) => setLinkUpdateEmail(e.target.value)}
                                  placeholder="correo@ejemplo.com"
                                  className={fieldInputClass(false)}
                                />
                              </FormField>
                            </>
                          )}

                          <div className="flex flex-wrap gap-5 text-xs sm:col-span-3">
                            <label className="inline-flex items-center gap-1.5 font-medium">
                              <input
                                type="checkbox"
                                checked={
                                  editingStudent.guardians.length === 0 ? true : linkIsPrimary
                                }
                                disabled={editingStudent.guardians.length === 0}
                                onChange={(e) => setLinkIsPrimary(e.target.checked)}
                              />
                              Acudiente Principal (único)
                            </label>
                            <label className="inline-flex items-center gap-1.5 font-medium">
                              <input
                                type="checkbox"
                                checked={linkIsPayer}
                                onChange={(e) => setLinkIsPayer(e.target.checked)}
                              />
                              Responsable Financiero
                            </label>
                            <label className="inline-flex items-center gap-1.5 font-medium">
                              <input
                                type="checkbox"
                                checked={linkCanPickUp}
                                onChange={(e) => setLinkCanPickUp(e.target.checked)}
                              />
                              Autorizado para recoger
                            </label>
                          </div>
                        </form>

                        {editingStudent.guardians.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            Aún no hay acudientes vinculados a este estudiante.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {editingStudent.guardians.map((lnk) => (
                              <div
                                key={lnk.id}
                                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
                                  lnk.isPrimaryGuardian
                                    ? 'border-amber-300 bg-amber-50/50'
                                    : 'border-slate-200 bg-white'
                                }`}
                              >
                                <div>
                                  <span className="font-semibold text-slate-900">
                                    {lnk.guardian.firstName} {lnk.guardian.lastName}
                                  </span>{' '}
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold">
                                    {lnk.relationship}
                                  </span>
                                  {lnk.isPrimaryGuardian && (
                                    <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                      <Star className="h-2.5 w-2.5 fill-amber-500" />
                                      Acudiente Principal
                                    </span>
                                  )}
                                  <p className="mt-0.5 text-[11px] text-slate-500">
                                    {lnk.guardian.phone || 'Sin tel'} · {lnk.guardian.email || 'Sin correo'}
                                    {lnk.guardian.address ? ` · ${lnk.guardian.address}` : ''}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  {!lnk.isPrimaryGuardian && (
                                    <button
                                      type="button"
                                      onClick={() => handleSetPrimaryGuardian(lnk.guardianId)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-50"
                                    >
                                      <Star className="h-3 w-3" />
                                      Marcar principal
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleUnlinkGuardian(lnk.guardianId)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                  >
                                    <Unlink className="h-3 w-3" />
                                    Quitar
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex justify-end border-t border-slate-100 pt-4">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStudent(null);
                              setStudentView('LIST');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <X className="h-4 w-4" />
                            Volver al Directorio
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: ACUDIENTES */}
          {activeTab === 'GUARDIANS' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={guardianView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingGuardianId) openNewGuardian();
                    else setGuardianView('FORM');
                  } else {
                    setEditingGuardianId(null);
                    setGuardianView('LIST');
                  }
                }}
                tabs={[
                  {
                    id: 'LIST',
                    label: 'Directorio de Acudientes',
                    icon: Users,
                    badgeCount: guardians.length,
                  },
                  {
                    id: 'FORM',
                    label: editingGuardianId
                      ? `Editando: ${guardianForm.firstName || 'Acudiente'}`
                      : 'Registrar Nuevo Acudiente',
                    icon: editingGuardianId ? Pencil : Plus,
                    hasError: Object.values(guardianErrors).some(Boolean),
                  },
                ]}
              />

              {guardianView === 'LIST' && (
                <DataTable
                  title="Directorio de Acudientes"
                  exportFilename="acudientes"
                  schoolName={schoolName}
                  data={guardians}
                  getRowKey={(g) => g.id}
                  emptyMessage="Aún no hay acudientes registrados."
                  columns={[
                    {
                      key: 'name',
                      header: 'Acudiente',
                      render: (g) => (
                        <div>
                          <p className="font-semibold text-slate-900">
                            {g.firstName} {g.lastName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {g.documentType} {g.documentNumber}
                          </p>
                        </div>
                      ),
                      exportValue: (g) => `${g.firstName} ${g.lastName} (${g.documentType} ${g.documentNumber})`,
                    },
                    {
                      key: 'contact',
                      header: 'Contacto',
                      render: (g) => (
                        <div>
                          <p>{g.phone || '—'}</p>
                          <p className="font-mono text-[11px] text-slate-500">{g.email || '—'}</p>
                        </div>
                      ),
                      exportValue: (g) => [g.phone, g.email].filter(Boolean).join(' | '),
                    },
                    {
                      key: 'simpade',
                      header: 'Escolaridad / Ocupación (SIMPADE)',
                      render: (g) => (
                        <div>
                          <p className="text-slate-800">{g.educationLevel || '—'}</p>
                          <p className="text-[11px] text-slate-500">{g.occupation || '—'}</p>
                        </div>
                      ),
                      exportValue: (g) => [g.educationLevel, g.occupation].filter(Boolean).join(' - '),
                    },
                    {
                      key: 'students',
                      header: 'Estudiantes a Cargo',
                      render: (g) => (
                        <span className="text-slate-700">
                          {(g.students ?? []).length > 0
                            ? g.students!.map((s) => `${s.student.firstName} ${s.student.lastName}`).join(', ')
                            : 'Ninguno'}
                        </span>
                      ),
                      exportValue: (g) =>
                        (g.students ?? []).map((s) => `${s.student.firstName} ${s.student.lastName}`).join(', '),
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (g) => (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditGuardian(g)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGuardian(g)}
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

              {guardianView === 'FORM' && (
                <form noValidate onSubmit={submitGuardian} className="space-y-5">
                  <FormTabs
                    activeTab={guardianSubTab}
                    onChange={(id) => setGuardianSubTab(id as 'IDENTITY' | 'SIMPADE')}
                    tabs={[
                      {
                        id: 'IDENTITY',
                        label: 'Identificación y Contacto',
                        icon: Contact,
                        hasError: Boolean(
                          guardianErrors.documentNumber ||
                            guardianErrors.firstName ||
                            guardianErrors.lastName ||
                            guardianErrors.email,
                        ),
                      },
                      {
                        id: 'SIMPADE',
                        label: 'Escolaridad y Ocupación (SIMPADE)',
                        icon: Briefcase,
                      },
                    ]}
                  />

                  {guardianSubTab === 'IDENTITY' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField label="Tipo Documento" required>
                        <SearchableSelect
                          value={guardianForm.documentType}
                          onChange={(e) =>
                            setGuardianForm({ ...guardianForm, documentType: e.target.value })
                          }
                          className={fieldInputClass(false)}
                        >
                          {DOC_TYPES.map((dt) => (
                            <option key={dt} value={dt}>
                              {dt}
                            </option>
                          ))}
                        </SearchableSelect>
                      </FormField>
                      <FormField
                        label="Número Documento"
                        required
                        error={guardianErrors.documentNumber}
                      >
                        <input
                          value={guardianForm.documentNumber}
                          onChange={(e) => {
                            setGuardianForm({ ...guardianForm, documentNumber: e.target.value });
                            setGuardianErrors((p) => ({ ...p, documentNumber: '' }));
                          }}
                          className={fieldInputClass(Boolean(guardianErrors.documentNumber))}
                        />
                      </FormField>
                      <FormField label="Nombres" required error={guardianErrors.firstName}>
                        <input
                          value={guardianForm.firstName}
                          onChange={(e) => {
                            setGuardianForm({ ...guardianForm, firstName: e.target.value });
                            setGuardianErrors((p) => ({ ...p, firstName: '' }));
                          }}
                          className={fieldInputClass(Boolean(guardianErrors.firstName))}
                        />
                      </FormField>
                      <FormField label="Apellidos" required error={guardianErrors.lastName}>
                        <input
                          value={guardianForm.lastName}
                          onChange={(e) => {
                            setGuardianForm({ ...guardianForm, lastName: e.target.value });
                            setGuardianErrors((p) => ({ ...p, lastName: '' }));
                          }}
                          className={fieldInputClass(Boolean(guardianErrors.lastName))}
                        />
                      </FormField>
                      <FormField label="Correo Electrónico" error={guardianErrors.email}>
                        <input
                          type="email"
                          value={guardianForm.email}
                          onChange={(e) => {
                            setGuardianForm({ ...guardianForm, email: e.target.value });
                            setGuardianErrors((p) => ({ ...p, email: '' }));
                          }}
                          className={fieldInputClass(Boolean(guardianErrors.email))}
                        />
                      </FormField>
                      <FormField label="Teléfono / Celular">
                        <input
                          value={guardianForm.phone}
                          onChange={(e) =>
                            setGuardianForm({ ...guardianForm, phone: e.target.value })
                          }
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Dirección de Residencia" className="sm:col-span-2">
                        <input
                          value={guardianForm.address}
                          onChange={(e) =>
                            setGuardianForm({ ...guardianForm, address: e.target.value })
                          }
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>
                  )}

                  {guardianSubTab === 'SIMPADE' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField label="Nivel Educativo del Acudiente (SIMPADE)">
                        <input
                          value={guardianForm.educationLevel}
                          onChange={(e) =>
                            setGuardianForm({ ...guardianForm, educationLevel: e.target.value })
                          }
                          placeholder="Primaria / Bachiller / Técnico / Profesional"
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Ocupación / Actividad Económica (SIMPADE)">
                        <input
                          value={guardianForm.occupation}
                          onChange={(e) =>
                            setGuardianForm({ ...guardianForm, occupation: e.target.value })
                          }
                          placeholder="Comerciante / Empleado / Independiente / Hogar"
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGuardianId(null);
                        setGuardianView('LIST');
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
                        : editingGuardianId
                          ? 'Actualizar Acudiente'
                          : 'Guardar Acudiente'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 4: CAUSAS DE RETIRO SIMPADE */}
          {activeTab === 'CAUSES' && (
            <div className="space-y-5">
              <FormTabs
                activeTab={causeView}
                onChange={(id) => {
                  const next = id as 'LIST' | 'FORM';
                  if (next === 'FORM') {
                    if (!editingCauseId) openNewCause();
                    else setCauseView('FORM');
                  } else {
                    setEditingCauseId(null);
                    setCauseView('LIST');
                  }
                }}
                tabs={[
                  {
                    id: 'LIST',
                    label: 'Catálogo de Causas SIMPADE',
                    icon: AlertTriangle,
                    badgeCount: causes.length,
                  },
                  {
                    id: 'FORM',
                    label: editingCauseId
                      ? `Editando: ${causeForm.simpadeCode}`
                      : 'Registrar Nueva Causa',
                    icon: editingCauseId ? Pencil : Plus,
                    hasError: Object.values(causeErrors).some(Boolean),
                  },
                ]}
              />

              {causeView === 'LIST' && (
                <DataTable
                  title="Catálogo de Causas de Retiro SIMPADE"
                  exportFilename="causas_retiro_simpade"
                  schoolName={schoolName}
                  data={causes}
                  getRowKey={(c) => c.id}
                  columns={[
                    {
                      key: 'code',
                      header: 'Código',
                      render: (c) => <span className="font-mono font-bold text-slate-900">{c.simpadeCode}</span>,
                      exportValue: (c) => c.simpadeCode,
                    },
                    {
                      key: 'category',
                      header: 'Categoría',
                      render: (c) => (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {c.category}
                        </span>
                      ),
                      exportValue: (c) => c.category,
                    },
                    {
                      key: 'name',
                      header: 'Causa de Retiro',
                      render: (c) => <span className="font-medium text-slate-900">{c.name}</span>,
                      exportValue: (c) => c.name,
                    },
                    {
                      key: 'uses',
                      header: 'Retiros',
                      render: (c) => <span>{c._count?.enrollments ?? 0}</span>,
                      exportValue: (c) => c._count?.enrollments ?? 0,
                    },
                    {
                      key: 'status',
                      header: 'Estado',
                      render: (c) => (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            c.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {c.isActive ? 'Activa' : 'Inactiva'}
                        </span>
                      ),
                      exportValue: (c) => (c.isActive ? 'Activa' : 'Inactiva'),
                    },
                    {
                      key: 'actions',
                      header: 'Acciones',
                      excludeFromExport: true,
                      render: (c) => (
                        <button
                          type="button"
                          onClick={() => openEditCause(c)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                      ),
                    },
                  ]}
                />
              )}

              {causeView === 'FORM' && (
                <form noValidate onSubmit={submitCause} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Código SIMPADE" required icon={Hash} error={causeErrors.simpadeCode}>
                      <input
                        value={causeForm.simpadeCode}
                        onChange={(e) => {
                          setCauseForm({ ...causeForm, simpadeCode: e.target.value.toUpperCase() });
                          setCauseErrors((p) => ({ ...p, simpadeCode: '' }));
                        }}
                        placeholder="SIMPADE_08"
                        className={fieldInputClass(Boolean(causeErrors.simpadeCode))}
                      />
                    </FormField>

                    <FormField label="Categoría" required>
                      <input
                        value={causeForm.category}
                        onChange={(e) => setCauseForm({ ...causeForm, category: e.target.value })}
                        placeholder="FAMILIAR / ECONOMICA / SALUD"
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField
                      label="Nombre de la Causa de Retiro"
                      required
                      error={causeErrors.name}
                      className="sm:col-span-2"
                    >
                      <input
                        value={causeForm.name}
                        onChange={(e) => {
                          setCauseForm({ ...causeForm, name: e.target.value });
                          setCauseErrors((p) => ({ ...p, name: '' }));
                        }}
                        placeholder="Motivo tipificado de deserción o traslado..."
                        className={fieldInputClass(Boolean(causeErrors.name))}
                      />
                    </FormField>

                    <FormField label="Descripción ampliada (opcional)" className="sm:col-span-2">
                      <textarea
                        rows={2}
                        value={causeForm.description}
                        onChange={(e) => setCauseForm({ ...causeForm, description: e.target.value })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={causeForm.isActive}
                        onChange={(e) => setCauseForm({ ...causeForm, isActive: e.target.checked })}
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        <strong className="block text-slate-900">Causa Activa</strong>
                        <span className="mt-0.5 block text-slate-600">
                          Visible en el selector de retiros oficiales SIMPADE.
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCauseId(null);
                        setCauseView('LIST');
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
                      {saving ? 'Guardando...' : editingCauseId ? 'Actualizar Causa' : 'Guardar Causa'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </>
      )}

      {/* Modal rápido para asignar / crear acudiente sin salir del directorio ni de Matrícula Masiva */}
      <QuickGuardianModal
        enrollment={quickGuardianTarget}
        token={token}
        guardians={guardians}
        onClose={() => setQuickGuardianTarget(null)}
        onSaved={loadAll}
      />

      {/* Visor PDF oficial de Ficha de Matrícula (Fase 6 conectado a /api/documents/generate) */}
      <EnrollmentSheetPreviewModal
        enrollment={sheetPreviewEnrollment}
        token={token}
        schoolName={schoolName}
        onClose={() => setSheetPreviewEnrollment(null)}
      />
    </div>
  );
}
