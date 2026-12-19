'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Contact,
  Eye,
  FileCheck2,
  Hash,
  HeartPulse,
  Home,
  Link2,
  Lock,
  Pencil,
  Plus,
  Printer,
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
import { EnrollmentSheetPreviewModal } from './enrollment-sheet-preview-modal';
import {
  EMPTY_INLINE_GUARDIAN_DRAFT,
  InlineGuardianPicker,
  toInlineGuardianPayload,
  validateInlineGuardianDraft,
  type InlineGuardianDraft,
} from './inline-guardian-picker';
import type {
  AcademicGroupItem,
  AcademicYearItem,
  EnrollmentItem,
  GuardianItem,
  StudentItem,
  WithdrawalCauseItem,
} from './types';

export type EnrollmentsTabKey = 'ENROLLMENTS' | 'STUDENTS' | 'GUARDIANS' | 'CAUSES';

interface EnrollmentsManagerProps {
  token: string;
  schoolName?: string;
  initialTab?: EnrollmentsTabKey;
  singleView?: boolean;
  initialFormalizeEnrollment?: EnrollmentItem | null;
  onClearFormalizeEnrollment?: () => void;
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
  MATRICULADO: 'bg-emerald-100 text-emerald-800',
  INSCRITO: 'bg-blue-100 text-blue-800',
  RETIRADO: 'bg-red-100 text-red-800',
  GRADUADO: 'bg-purple-100 text-purple-800',
  PROMOVIDO: 'bg-teal-100 text-teal-800',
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
  initialFormalizeEnrollment = null,
  onClearFormalizeEnrollment,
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

  // Vistas LIST / FORM estilo CampusesManager
  const [enrollView, setEnrollView] = useState<'LIST' | 'FORM' | 'TRANSFER' | 'WITHDRAW' | 'SIMPADE'>('LIST');
  const [studentView, setStudentView] = useState<'LIST' | 'FORM'>('LIST');
  const [guardianView, setGuardianView] = useState<'LIST' | 'FORM'>('LIST');
  const [guardianSubTab, setGuardianSubTab] = useState<'IDENTITY' | 'SIMPADE'>('IDENTITY');
  const [causeView, setCauseView] = useState<'LIST' | 'FORM'>('LIST');

  // Filtros en cascada matrículas (Año → Sede → Jornada → Grado → Grupo + alertas)
  const [yearFilter, setYearFilter] = useState('');
  const [campusFilter, setCampusFilter] = useState('');
  const [shiftFilter, setShiftFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [onlyMissingGuardian, setOnlyMissingGuardian] = useState(false);
  const [showGradeIndicators, setShowGradeIndicators] = useState(true);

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
    status: 'MATRICULADO' as 'INSCRITO' | 'MATRICULADO' | 'GRADUADO' | 'PROMOVIDO',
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

  // Pestaña Traslado
  const [transferTarget, setTransferTarget] = useState<EnrollmentItem | null>(null);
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
      const [yList, grpList, stList, gList, enrList, cList] = await Promise.all([
        apiFetch<AcademicYearItem[]>('/api/academic/years', { token }),
        apiFetch<AcademicGroupItem[]>('/api/academic/groups', { token }),
        apiFetch<StudentItem[]>('/api/students', { token }),
        apiFetch<GuardianItem[]>('/api/guardians', { token }),
        apiFetch<EnrollmentItem[]>('/api/enrollments', { token }),
        apiFetch<WithdrawalCauseItem[]>('/api/enrollments/withdrawal-causes', { token }),
      ]);
      setYears(yList);
      setGroups(grpList);
      setStudents(stList);
      setGuardians(gList);
      setEnrollments(enrList);
      setCauses(cList);

      const curYear = yList.find((y) => y.isCurrent) ?? yList[0];
      if (curYear) {
        setYearFilter((prev) => prev || curYear.id);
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
    const curYear = years.find((y) => y.isCurrent && !y.isClosed) ?? years.find((y) => !y.isClosed) ?? years[0];
    const targetYearId = yearFilter || curYear?.id || '';
    const yearGroups = groups.filter((g) => g.isActive && (!targetYearId || g.academicYearId === targetYearId));
    const firstGrp = yearGroups[0];
    setEditingEnrollment(null);
    setFormalizingEnrollment(null);
    onClearFormalizeEnrollment?.();
    setWizardCampusId(campusFilter || firstGrp?.campusId || '');
    setWizardShiftId(shiftFilter || firstGrp?.shiftId || '');
    setWizardGradeId(gradeFilter || firstGrp?.gradeLevelId || '');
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
      status:
        e.status === 'RETIRADO'
          ? 'MATRICULADO'
          : (e.status as 'INSCRITO' | 'MATRICULADO' | 'GRADUADO' | 'PROMOVIDO'),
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
    setTransferGroupId('');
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
    setTransferErrors({});
    setSaving(true);
    try {
      await apiFetch(`/api/enrollments/${transferTarget.id}/transfer`, {
        method: 'PATCH',
        token,
        body: {
          targetAcademicGroupId: transferGroupId,
          reason: transferReason.trim() || undefined,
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

  // Opciones únicas en cascada derivadas de los grupos activos (Sedes, Jornadas, Grados)
  const campusOptions = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    for (const g of groups) {
      if (!map.has(g.campus.id)) map.set(g.campus.id, g.campus);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [groups]);

  const shiftOptions = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    for (const g of groups) {
      if (!map.has(g.shift.id)) map.set(g.shift.id, g.shift);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [groups]);

  const gradeOptions = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string; sortOrder: number }>();
    for (const g of groups) {
      if (!map.has(g.gradeLevel.id)) {
        map.set(g.gradeLevel.id, {
          id: g.gradeLevel.id,
          code: g.gradeLevel.code,
          name: g.gradeLevel.name,
          sortOrder: g.gradeLevel.sortOrder ?? 999,
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
    );
  }, [groups]);

  // Filtrado en cascada de matrículas y KPIs
  const filteredEnrollments = enrollments.filter((enr) => {
    if (yearFilter && enr.academicYearId !== yearFilter) return false;
    if (campusFilter && enr.academicGroup.campus.id !== campusFilter) return false;
    if (shiftFilter && enr.academicGroup.shift.id !== shiftFilter) return false;
    if (gradeFilter && enr.academicGroup.gradeLevel.id !== gradeFilter) return false;
    if (groupFilter && enr.academicGroupId !== groupFilter) return false;
    if (statusFilter && enr.status !== statusFilter) return false;
    if (riskFilter && enr.simpadeProfile?.riskLevel !== riskFilter) return false;
    if (onlyMissingGuardian && !enr.missingGuardianWarning) return false;
    return true;
  });

  const activeEnrolledCount = filteredEnrollments.filter((e) => e.status === 'MATRICULADO').length;
  const inscritoCount = filteredEnrollments.filter((e) => e.status === 'INSCRITO').length;
  const missingGuardianCount = filteredEnrollments.filter((e) => e.missingGuardianWarning).length;
  const withdrawnCount = filteredEnrollments.filter((e) => e.status === 'RETIRADO').length;
  const highRiskCount = filteredEnrollments.filter(
    (e) => e.simpadeProfile?.riskLevel === 'HIGH' || e.simpadeProfile?.riskLevel === 'CRITICAL',
  ).length;

  // Indicadores de matriculados / cupos por grado para el alcance filtrado
  const gradeIndicators = useMemo(() => {
    const scoped = groups.filter(
      (g) =>
        g.isActive &&
        (!yearFilter || g.academicYearId === yearFilter) &&
        (!campusFilter || g.campusId === campusFilter) &&
        (!shiftFilter || g.shiftId === shiftFilter) &&
        (!gradeFilter || g.gradeLevelId === gradeFilter) &&
        (!groupFilter || g.id === groupFilter),
    );
    const map = new Map<
      string,
      {
        gradeLevelId: string;
        gradeName: string;
        sortOrder: number;
        groupsCount: number;
        maxCapacity: number;
        enrolledCount: number;
        inscribedCount: number;
      }
    >();
    for (const g of scoped) {
      const prev = map.get(g.gradeLevelId) ?? {
        gradeLevelId: g.gradeLevelId,
        gradeName: g.gradeLevel.name,
        sortOrder: g.gradeLevel.sortOrder ?? 999,
        groupsCount: 0,
        maxCapacity: 0,
        enrolledCount: 0,
        inscribedCount: 0,
      };
      prev.groupsCount += 1;
      prev.maxCapacity += g.maxCapacity;
      prev.enrolledCount += g.enrolledCount;
      prev.inscribedCount += g.inscribedCount ?? 0;
      map.set(g.gradeLevelId, prev);
    }
    return Array.from(map.values()).sort(
      (a, b) => a.sortOrder - b.sortOrder || a.gradeName.localeCompare(b.gradeName),
    );
  }, [groups, yearFilter, campusFilter, shiftFilter, gradeFilter, groupFilter]);

  // Grupos filtrados para Paso 1 del Wizard de Matrícula
  const wizardFilteredGroups = useMemo(
    () =>
      groups.filter(
        (g) =>
          g.isActive &&
          (!enrollForm.academicYearId || g.academicYearId === enrollForm.academicYearId) &&
          (!wizardCampusId || g.campusId === wizardCampusId) &&
          (!wizardShiftId || g.shiftId === wizardShiftId) &&
          (!wizardGradeId || g.gradeLevelId === wizardGradeId),
      ),
    [groups, enrollForm.academicYearId, wizardCampusId, wizardShiftId, wizardGradeId],
  );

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
                    id: 'FORM',
                    label: editingEnrollment
                      ? `Editando: ${editingEnrollment.enrollmentCode}`
                      : formalizingEnrollment
                        ? `Formalizando: ${formalizingEnrollment.enrollmentCode}`
                        : 'Nueva Matrícula (3 Pasos)',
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
                          {recentlyEnrolledItem.academicGroup.name}.
                          {recentlyEnrolledItem.missingGuardianWarning && (
                            <span className="ml-1.5 font-semibold text-amber-800">
                              (Falta asignar acudiente principal)
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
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

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                      <p className="text-[11px] font-semibold uppercase text-emerald-700">Matriculados</p>
                      <p className="mt-1 text-xl font-bold text-emerald-900">{activeEnrolledCount}</p>
                    </div>
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                      <p className="text-[11px] font-semibold uppercase text-blue-700">Inscritos</p>
                      <p className="mt-1 text-xl font-bold text-blue-900">{inscritoCount}</p>
                    </div>
                    <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3">
                      <p className="text-[11px] font-semibold uppercase text-amber-800">Sin Acudiente</p>
                      <p className="mt-1 text-xl font-bold text-amber-950">{missingGuardianCount}</p>
                    </div>
                    <div className="rounded-xl border border-red-200 bg-red-50/70 p-3">
                      <p className="text-[11px] font-semibold uppercase text-red-700">Retirados</p>
                      <p className="mt-1 text-xl font-bold text-red-900">{withdrawnCount}</p>
                    </div>
                    <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3">
                      <p className="text-[11px] font-semibold uppercase text-orange-800">Riesgo SIMPADE</p>
                      <p className="mt-1 text-xl font-bold text-orange-950">{highRiskCount}</p>
                    </div>
                  </div>

                  {/* Filtros en cascada: Año → Sede → Jornada → Grado → Grupo + Estado / Riesgo */}
                  <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
                    <FormField label="Año Lectivo">
                      <select
                        value={yearFilter}
                        onChange={(e) => {
                          setYearFilter(e.target.value);
                          setGroupFilter('');
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos</option>
                        {years.map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.yearCode} — {y.name}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Sede">
                      <select
                        value={campusFilter}
                        onChange={(e) => {
                          setCampusFilter(e.target.value);
                          setGroupFilter('');
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todas las sedes</option>
                        {campusOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Jornada">
                      <select
                        value={shiftFilter}
                        onChange={(e) => {
                          setShiftFilter(e.target.value);
                          setGroupFilter('');
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todas las jornadas</option>
                        {shiftOptions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Grado / CLEI">
                      <select
                        value={gradeFilter}
                        onChange={(e) => {
                          setGradeFilter(e.target.value);
                          setGroupFilter('');
                        }}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos los grados</option>
                        {gradeOptions.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Grupo">
                      <select
                        value={groupFilter}
                        onChange={(e) => setGroupFilter(e.target.value)}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos los grupos</option>
                        {groups
                          .filter(
                            (g) =>
                              (!yearFilter || g.academicYearId === yearFilter) &&
                              (!campusFilter || g.campusId === campusFilter) &&
                              (!shiftFilter || g.shiftId === shiftFilter) &&
                              (!gradeFilter || g.gradeLevelId === gradeFilter),
                          )
                          .map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} ({g.enrolledCount}/{g.maxCapacity})
                            </option>
                          ))}
                      </select>
                    </FormField>
                    <FormField label="Estado">
                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos</option>
                        <option value="MATRICULADO">Matriculado</option>
                        <option value="INSCRITO">Inscrito</option>
                        <option value="RETIRADO">Retirado</option>
                        <option value="PROMOVIDO">Promovido</option>
                        <option value="GRADUADO">Graduado</option>
                      </select>
                    </FormField>
                    <FormField label="Riesgo SIMPADE">
                      <select
                        value={riskFilter}
                        onChange={(e) => setRiskFilter(e.target.value)}
                        className={fieldInputClass(false)}
                      >
                        <option value="">Todos</option>
                        <option value="LOW">Bajo</option>
                        <option value="MEDIUM">Medio</option>
                        <option value="HIGH">Alto</option>
                        <option value="CRITICAL">Crítico</option>
                      </select>
                    </FormField>
                    <div className="flex items-end">
                      <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                        <input
                          type="checkbox"
                          checked={onlyMissingGuardian}
                          onChange={(e) => setOnlyMissingGuardian(e.target.checked)}
                        />
                        Solo sin acudiente ({missingGuardianCount})
                      </label>
                    </div>
                  </div>

                  {/* Indicadores de matriculados y cupos por grado */}
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowGradeIndicators((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <BarChart3 className="h-3.5 w-3.5 text-blue-600" />
                      {showGradeIndicators
                        ? 'Ocultar indicadores por grado y cupos'
                        : 'Mostrar indicadores por grado y cupos'}{' '}
                      ({gradeIndicators.length})
                    </button>

                    {showGradeIndicators && gradeIndicators.length > 0 && (
                      <div className="grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50/50 p-3 sm:grid-cols-2 lg:grid-cols-4">
                        {gradeIndicators.map((gi) => {
                          const avail = Math.max(0, gi.maxCapacity - gi.enrolledCount);
                          const pct =
                            gi.maxCapacity > 0
                              ? Math.round((gi.enrolledCount / gi.maxCapacity) * 100)
                              : 0;
                          return (
                            <button
                              key={gi.gradeLevelId}
                              type="button"
                              onClick={() =>
                                setGradeFilter((prev) =>
                                  prev === gi.gradeLevelId ? '' : gi.gradeLevelId,
                                )
                              }
                              className={`rounded-lg border p-2.5 text-left text-xs transition ${
                                gradeFilter === gi.gradeLevelId
                                  ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="truncate font-bold text-slate-900">
                                  {gi.gradeName}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  {gi.groupsCount} grp.
                                </span>
                              </div>
                              <div className="mt-1 flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-blue-800">
                                  {gi.enrolledCount}/{gi.maxCapacity} mat.
                                </span>
                                <span className="text-emerald-700">{avail} disp.</span>
                              </div>
                              {gi.inscribedCount > 0 && (
                                <p className="text-[10px] font-medium text-indigo-700">
                                  +{gi.inscribedCount} inscrito(s)
                                </p>
                              )}
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full ${
                                    pct >= 100
                                      ? 'bg-red-600'
                                      : pct >= 85
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-600'
                                  }`}
                                  style={{ width: `${Math.min(100, pct)}%` }}
                                />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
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
                        render: (e) => (
                          <div>
                            <p className="font-semibold text-slate-900">{e.student.fullName}</p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {e.student.documentType} {e.student.documentNumber} · {e.student.studentCode}
                            </p>
                          </div>
                        ),
                        exportValue: (e) =>
                          `${e.student.fullName} (${e.student.documentType} ${e.student.documentNumber})`,
                      },
                      {
                        key: 'group',
                        header: 'Sede / Jornada / Grado / Grupo',
                        render: (e) => (
                          <div>
                            <p className="font-medium text-slate-900">
                              {e.academicGroup.gradeLevel.name} · {e.academicGroup.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {e.academicGroup.campus.name} · {e.academicGroup.shift.name}
                            </p>
                          </div>
                        ),
                        exportValue: (e) =>
                          `${e.academicGroup.campus.name} - ${e.academicGroup.shift.name} - ${e.academicGroup.gradeLevel.name} - ${e.academicGroup.name}`,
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
                            <span
                              title="Matrícula sin acudiente principal asignado"
                              className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900"
                            >
                              <AlertTriangle className="h-3 w-3" />
                              Falta acudiente
                            </span>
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
                        render: (e) => (
                          <div className="flex flex-wrap gap-1">
                            {e.status === 'INSCRITO' && (
                              <button
                                type="button"
                                onClick={() => openFormalizeEnrollment(e)}
                                title="Formalizar inscripción a matrícula oficial"
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Formalizar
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
                            <button
                              type="button"
                              onClick={() => openEditEnrollment(e)}
                              title="Editar variables SIMAT / estado"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" />
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => openSimpadeTab(e)}
                              title="Gestionar Perfil SIMPADE"
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              <ShieldAlert className="h-3 w-3" />
                              SIMPADE
                            </button>
                            {e.status === 'MATRICULADO' && (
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
                          </div>
                        ),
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
                      {editingEnrollment.student.fullName} · {editingEnrollment.academicGroup.name} (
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
                      <FormField label="Estado de la Matrícula" className="sm:col-span-2">
                        <select
                          value={enrollForm.status}
                          onChange={(e) =>
                            setEnrollForm({
                              ...enrollForm,
                              status: e.target.value as typeof enrollForm.status,
                            })
                          }
                          className={fieldInputClass(false)}
                        >
                          <option value="INSCRITO">INSCRITO</option>
                          <option value="MATRICULADO">MATRICULADO</option>
                          <option value="PROMOVIDO">PROMOVIDO</option>
                          <option value="GRADUADO">GRADUADO</option>
                        </select>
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

              {enrollView === 'FORM' && !editingEnrollment && (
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

                  {/* PASO 1: UBICACIÓN EN CASCADA + INDICADORES DE CUPO */}
                  {enrollStep === 1 && (
                    <div className="space-y-4 rounded-xl border border-slate-200 p-5">
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        <FormField label="Año Lectivo" required error={enrollErrors.academicYearId}>
                          <select
                            value={enrollForm.academicYearId}
                            disabled={Boolean(formalizingEnrollment)}
                            onChange={(e) => {
                              setEnrollForm({
                                ...enrollForm,
                                academicYearId: e.target.value,
                                academicGroupId: '',
                              });
                              setEnrollErrors((p) => ({ ...p, academicYearId: '' }));
                            }}
                            className={fieldInputClass(Boolean(enrollErrors.academicYearId))}
                          >
                            <option value="">Selecciona año abierto...</option>
                            {years
                              .filter((y) => !y.isClosed)
                              .map((y) => (
                                <option key={y.id} value={y.id}>
                                  {y.yearCode} — {y.name} {y.isCurrent ? '(Vigente)' : ''}
                                </option>
                              ))}
                          </select>
                        </FormField>

                        <FormField label="Sede Educativa">
                          <select
                            value={wizardCampusId}
                            onChange={(e) => {
                              setWizardCampusId(e.target.value);
                              setEnrollForm((p) => ({ ...p, academicGroupId: '' }));
                            }}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todas las sedes</option>
                            {campusOptions.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.code})
                              </option>
                            ))}
                          </select>
                        </FormField>

                        <FormField label="Jornada">
                          <select
                            value={wizardShiftId}
                            onChange={(e) => {
                              setWizardShiftId(e.target.value);
                              setEnrollForm((p) => ({ ...p, academicGroupId: '' }));
                            }}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todas las jornadas</option>
                            {shiftOptions.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </FormField>

                        <FormField label="Grado / CLEI">
                          <select
                            value={wizardGradeId}
                            onChange={(e) => {
                              setWizardGradeId(e.target.value);
                              setEnrollForm((p) => ({ ...p, academicGroupId: '' }));
                            }}
                            className={fieldInputClass(false)}
                          >
                            <option value="">Todos los grados</option>
                            {gradeOptions.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </select>
                        </FormField>

                        <FormField
                          label="Grupo Definitivo (obligatorio)"
                          required
                          error={enrollErrors.academicGroupId}
                          className="sm:col-span-2"
                        >
                          <select
                            value={enrollForm.academicGroupId}
                            onChange={(e) => {
                              setEnrollForm({ ...enrollForm, academicGroupId: e.target.value });
                              setEnrollErrors((p) => ({ ...p, academicGroupId: '' }));
                            }}
                            className={fieldInputClass(Boolean(enrollErrors.academicGroupId))}
                          >
                            <option value="">Selecciona grupo con cupo disponible...</option>
                            {wizardFilteredGroups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name} ({g.gradeLevel.name} · {g.campus.code} · {g.shift.name}) —{' '}
                                {g.enrolledCount}/{g.maxCapacity} mat. ({g.availableSeats} disp.)
                              </option>
                            ))}
                          </select>
                        </FormField>
                      </div>

                      {/* Tarjetas de cupo de grupos coincidentes */}
                      {wizardFilteredGroups.length > 0 && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                          <p className="mb-2 text-xs font-bold text-slate-800">
                            Cupos en vivo por Grupo ({wizardFilteredGroups.length}) — haz clic para elegir
                          </p>
                          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {wizardFilteredGroups.slice(0, 9).map((g) => {
                              const isSelected = enrollForm.academicGroupId === g.id;
                              const full = g.availableSeats <= 0;
                              return (
                                <button
                                  key={g.id}
                                  type="button"
                                  onClick={() => {
                                    setEnrollForm({ ...enrollForm, academicGroupId: g.id });
                                    setEnrollErrors((p) => ({ ...p, academicGroupId: '' }));
                                  }}
                                  className={`rounded-lg border p-2.5 text-left text-xs transition ${
                                    isSelected
                                      ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600'
                                      : full
                                        ? 'border-red-200 bg-red-50/50'
                                        : 'border-slate-200 bg-white hover:border-slate-300'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-slate-900">
                                      {g.name} ({g.code})
                                    </span>
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                        full
                                          ? 'bg-red-100 text-red-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {full ? 'LLENO' : `${g.availableSeats} disp.`}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-slate-600">
                                    {g.gradeLevel.name} · {g.campus.name} · {g.shift.name}
                                  </p>
                                  <p className="mt-1 text-[11px] font-semibold text-slate-800">
                                    {g.enrolledCount}/{g.maxCapacity} matriculados
                                    {(g.inscribedCount ?? 0) > 0 && (
                                      <span className="ml-1.5 font-normal text-indigo-700">
                                        (+{g.inscribedCount} ins.)
                                      </span>
                                    )}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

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
                              <select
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
                              </select>
                            </FormField>
                          ) : (
                            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 lg:grid-cols-3">
                              <FormField label="Tipo Documento" required>
                                <select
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
                                </select>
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
                                <select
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
                                </select>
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
                              <select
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
                              </select>
                            </FormField>
                            <FormField label="¿Internet en casa?">
                              <select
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
                              </select>
                            </FormField>
                            <FormField label="¿Computador / Tableta?">
                              <select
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
                              </select>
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
                            <strong>{selectedEnrollGroup.name}</strong> (Cupos:{' '}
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
                        allowSkip
                        skipLabel="Puedes matricular sin acudiente, pero quedará marcada la alerta hasta asignarlo."
                      />

                      {/* Aviso NO bloqueante cuando falta acudiente principal */}
                      {!(selectedStudentForWizard?.guardians?.some((g) => g.isPrimaryGuardian)) &&
                        enrollGuardianDraft.mode === 'NONE' && (
                          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                            <div>
                              <p className="font-bold">
                                Falta asignar un acudiente principal (no bloquea la matrícula)
                              </p>
                              <p className="mt-0.5 text-amber-800">
                                Puedes confirmar la matrícula ahora mismo, pero el registro aparecerá
                                señalado con la alerta <strong>&ldquo;Falta acudiente&rdquo;</strong>{' '}
                                en el directorio y sin nombre de acudiente en la Ficha de Matrícula.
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

              {enrollView === 'TRANSFER' && transferTarget && (
                <form noValidate onSubmit={submitTransfer} className="space-y-5">
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-950">
                    <strong>Traslado atómico de grupo (doble SELECT ... FOR UPDATE):</strong>{' '}
                    {transferTarget.student.fullName} — Grupo actual:{' '}
                    <strong>{transferTarget.academicGroup.name}</strong> ({transferTarget.academicYear.yearCode}).
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      label="Grupo Destino (mismo año lectivo)"
                      required
                      error={transferErrors.targetAcademicGroupId}
                    >
                      <select
                        value={transferGroupId}
                        onChange={(e) => {
                          setTransferGroupId(e.target.value);
                          setTransferErrors({});
                        }}
                        className={fieldInputClass(Boolean(transferErrors.targetAcademicGroupId))}
                      >
                        <option value="">Selecciona grupo destino...</option>
                        {groups
                          .filter(
                            (g) =>
                              g.isActive &&
                              g.academicYearId === transferTarget.academicYearId &&
                              g.id !== transferTarget.academicGroupId,
                          )
                          .map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} ({g.gradeLevel.name} · {g.campus.code}) — {g.enrolledCount}/
                              {g.maxCapacity} cupos
                            </option>
                          ))}
                      </select>
                    </FormField>

                    <FormField label="Motivo del Traslado (auditoría)">
                      <input
                        value={transferReason}
                        onChange={(e) => setTransferReason(e.target.value)}
                        placeholder="Solicitud familiar / cambio de jornada"
                        className={fieldInputClass(false)}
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
                    {withdrawTarget.enrollmentCode}) en {withdrawTarget.academicGroup.name}. Al confirmar se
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
                      <select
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
                      </select>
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
                      {simpadeTarget.enrollmentCode}) · Grupo {simpadeTarget.academicGroup.name}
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
                        <select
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
                        </select>
                      </FormField>
                      <FormField label="Internet en casa">
                        <select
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
                        </select>
                      </FormField>
                      <FormField label="Computador / Tableta">
                        <select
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
                        </select>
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
                            <select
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
                            </select>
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
                            <select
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
                            </select>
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
                            <select
                              value={studentForm.residenceZone}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, residenceZone: e.target.value })
                              }
                              className={fieldInputClass(false)}
                            >
                              <option value="URBANA">Urbana</option>
                              <option value="RURAL">Rural</option>
                            </select>
                          </FormField>
                          <FormField label="Estrato (0–6)">
                            <select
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
                            </select>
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
                            <select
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
                            </select>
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
                            <select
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
                            </select>
                          </FormField>
                          <FormField label="Parentesco">
                            <select
                              value={linkRelationship}
                              onChange={(e) => setLinkRelationship(e.target.value)}
                              className={fieldInputClass(false)}
                            >
                              {RELATIONSHIPS.map((rel) => (
                                <option key={rel} value={rel}>
                                  {rel}
                                </option>
                              ))}
                            </select>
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
                        <select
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
                        </select>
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

      {/* Visor preliminar PDF de Ficha de Matrícula (Fase 6 placeholder) */}
      <EnrollmentSheetPreviewModal
        enrollment={sheetPreviewEnrollment}
        schoolName={schoolName}
        onClose={() => setSheetPreviewEnrollment(null)}
      />
    </div>
  );
}
