'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Contact,
  Eye,
  FileCheck2,
  HeartPulse,
  Home,
  Link2,
  Lock,
  Pencil,
  Plus,
  Save,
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
}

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
}: EnrollmentsManagerProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<EnrollmentsTabKey>(initialTab);
  const [loading, setLoading] = useState(true);

  const [years, setYears] = useState<AcademicYearItem[]>([]);
  const [groups, setGroups] = useState<AcademicGroupItem[]>([]);
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [guardians, setGuardians] = useState<GuardianItem[]>([]);
  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>([]);
  const [causes, setCauses] = useState<WithdrawalCauseItem[]>([]);

  // Filtros matrículas
  const [yearFilter, setYearFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');

  // Form Nueva Matrícula
  const [showEnrollForm, setShowEnrollForm] = useState(false);
  const [enrollFormTab, setEnrollFormTab] = useState<'CORE' | 'SIMAT' | 'SIMPADE'>('CORE');
  const [enrollForm, setEnrollForm] = useState({
    studentId: '',
    academicYearId: '',
    academicGroupId: '',
    enrollmentCode: '',
    status: 'MATRICULADO' as 'INSCRITO' | 'MATRICULADO',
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

  // Panel Traslado
  const [transferTarget, setTransferTarget] = useState<EnrollmentItem | null>(null);
  const [transferGroupId, setTransferGroupId] = useState('');
  const [transferReason, setTransferReason] = useState('');

  // Panel Retiro SIMPADE
  const [withdrawTarget, setWithdrawTarget] = useState<EnrollmentItem | null>(null);
  const [withdrawCauseId, setWithdrawCauseId] = useState('');
  const [withdrawDate, setWithdrawDate] = useState(new Date().toISOString().slice(0, 10));
  const [withdrawNotes, setWithdrawNotes] = useState('');
  const [withdrawErrors, setWithdrawErrors] = useState<FieldErrors>({});

  // Panel Perfil SIMPADE (incl. descifrado auditado AES-256-GCM)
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
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [studentFormTab, setStudentFormTab] = useState<'ID' | 'RESIDENCE' | 'INCLUSION' | 'GUARDIANS'>('ID');
  const [editingStudent, setEditingStudent] = useState<StudentItem | null>(null);
  const [studentForm, setStudentForm] = useState(EMPTY_STUDENT_FORM);
  const [studentErrors, setStudentErrors] = useState<FieldErrors>({});

  // Vincular acudiente en ficha de estudiante
  const [linkGuardianId, setLinkGuardianId] = useState('');
  const [linkRelationship, setLinkRelationship] = useState('MADRE');
  const [linkIsPrimary, setLinkIsPrimary] = useState(true);
  const [linkIsPayer, setLinkIsPayer] = useState(true);
  const [linkCanPickUp, setLinkCanPickUp] = useState(true);

  // Form Acudiente
  const [showGuardianForm, setShowGuardianForm] = useState(false);
  const [editingGuardianId, setEditingGuardianId] = useState<string | null>(null);
  const [guardianForm, setGuardianForm] = useState(EMPTY_GUARDIAN_FORM);
  const [guardianErrors, setGuardianErrors] = useState<FieldErrors>({});

  // Form Causa SIMPADE
  const [showCauseForm, setShowCauseForm] = useState(false);
  const [causeForm, setCauseForm] = useState({
    simpadeCode: '',
    category: 'FAMILIAR',
    name: '',
    description: '',
  });
  const [causeErrors, setCauseErrors] = useState<FieldErrors>({});

  useEffect(() => {
    setActiveTab(initialTab);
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

      // Refrescar estudiante en edición si estaba abierto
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

  // ---------------------------------------------------------------------------
  // MATRÍCULAS (FOR UPDATE)
  // ---------------------------------------------------------------------------

  function openNewEnrollment() {
    const curYear = years.find((y) => y.isCurrent) ?? years[0];
    const targetYearId = yearFilter || curYear?.id || '';
    const yearGroups = groups.filter((g) => g.isActive && (!targetYearId || g.academicYearId === targetYearId));
    setEnrollForm({
      studentId: '',
      academicYearId: targetYearId,
      academicGroupId: yearGroups[0]?.id || '',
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
    setShowEnrollForm(true);
  }

  async function submitEnrollment(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!enrollForm.studentId) errs.studentId = 'Selecciona un estudiante.';
    if (!enrollForm.academicYearId) errs.academicYearId = 'Selecciona un año lectivo.';
    if (!enrollForm.academicGroupId) errs.academicGroupId = 'Selecciona un grupo con cupo disponible.';
    if (Object.keys(errs).length > 0) {
      setEnrollErrors(errs);
      setEnrollFormTab('CORE');
      toast.warning('Revisa los datos de matrícula');
      return;
    }

    const payload = {
      studentId: enrollForm.studentId,
      academicYearId: enrollForm.academicYearId,
      academicGroupId: enrollForm.academicGroupId,
      ...(enrollForm.enrollmentCode.trim() ? { enrollmentCode: enrollForm.enrollmentCode.trim().toUpperCase() } : {}),
      status: enrollForm.status,
      simatExternalId: enrollForm.simatExternalId.trim() || null,
      isRepeating: enrollForm.isRepeating,
      isOverAge: enrollForm.isOverAge,
      receivesPae: enrollForm.receivesPae,
      usesSchoolTransport: enrollForm.usesSchoolTransport,
      previousInstitution: enrollForm.previousInstitution.trim() || null,
      simpadeProfile: {
        housingType: enrollForm.housingType.trim() || null,
        hasInternet: enrollForm.hasInternet === '' ? null : enrollForm.hasInternet === 'true',
        hasComputerOrTablet:
          enrollForm.hasComputerOrTablet === '' ? null : enrollForm.hasComputerOrTablet === 'true',
        commuteMinutes: enrollForm.commuteMinutes ? Number(enrollForm.commuteMinutes) : null,
        householdSize: enrollForm.householdSize ? Number(enrollForm.householdSize) : null,
        priorAbsencesCount: Number(enrollForm.priorAbsencesCount) || 0,
        sensitiveNotes: enrollForm.sensitiveNotes.trim() || null,
      },
    };

    try {
      const created = await apiFetch<{ enrollmentCode: string; simpadeProfile?: { riskLevel: string } }>(
        '/api/enrollments',
        { method: 'POST', token, body: payload },
      );
      toast.success(
        'Matrícula registrada (FOR UPDATE)',
        `Código ${created.enrollmentCode} · Riesgo SIMPADE: ${created.simpadeProfile?.riskLevel ?? 'LOW'}`,
      );
      setShowEnrollForm(false);
      await loadAll();
    } catch (err) {
      setEnrollErrors(extractFieldErrors(err));
      toast.error('No se pudo matricular al estudiante', err instanceof Error ? err.message : '');
    }
  }

  async function submitTransfer(e: FormEvent) {
    e.preventDefault();
    if (!transferTarget || !transferGroupId) return;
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
      setTransferTarget(null);
      setTransferReason('');
      await loadAll();
    } catch (err) {
      toast.error('No se pudo realizar el traslado', err instanceof Error ? err.message : '');
    }
  }

  async function submitWithdraw(e: FormEvent) {
    e.preventDefault();
    if (!withdrawTarget) return;
    if (!withdrawCauseId) {
      setWithdrawErrors({ withdrawalCauseId: 'Debes seleccionar una causa de retiro SIMPADE.' });
      return;
    }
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
      setWithdrawTarget(null);
      setWithdrawNotes('');
      await loadAll();
    } catch (err) {
      setWithdrawErrors(extractFieldErrors(err));
      toast.error('Error registrando retiro', err instanceof Error ? err.message : '');
    }
  }

  function openSimpadePanel(enr: EnrollmentItem) {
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
  }

  async function submitSimpade(e: FormEvent) {
    e.preventDefault();
    if (!simpadeTarget) return;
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
      setSimpadeTarget(null);
      await loadAll();
    } catch (err) {
      toast.error('Error guardando perfil SIMPADE', err instanceof Error ? err.message : '');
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
    setShowStudentForm(true);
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
    setShowStudentForm(true);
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
      toast.warning('Revisa los campos obligatorios de la ficha');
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
      setShowStudentForm(false);
      await loadAll();
    } catch (err) {
      setStudentErrors(extractFieldErrors(err));
      toast.error('Error guardando estudiante', err instanceof Error ? err.message : '');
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
        },
      });
      toast.success('Acudiente vinculado', 'Relación familiar registrada en la ficha del estudiante.');
      setLinkGuardianId('');
      await loadAll();
    } catch (err) {
      toast.error('Error vinculando acudiente', err instanceof Error ? err.message : '');
    }
  }

  async function handleUnlinkGuardian(guardianId: string) {
    if (!editingStudent) return;
    try {
      await apiFetch(`/api/students/${editingStudent.id}/guardians/${guardianId}`, {
        method: 'DELETE',
        token,
      });
      toast.success('Acudiente desvinculado');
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
  // ACUDIENTES Y CAUSAS SIMPADE
  // ---------------------------------------------------------------------------

  async function submitGuardian(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (guardianForm.documentNumber.trim().length < 4) errs.documentNumber = 'Mínimo 4 caracteres.';
    if (guardianForm.firstName.trim().length < 2) errs.firstName = 'Nombre obligatorio.';
    if (guardianForm.lastName.trim().length < 2) errs.lastName = 'Apellido obligatorio.';
    if (Object.keys(errs).length > 0) {
      setGuardianErrors(errs);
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

    try {
      if (editingGuardianId) {
        await apiFetch(`/api/guardians/${editingGuardianId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Acudiente actualizado');
      } else {
        await apiFetch('/api/guardians', { method: 'POST', token, body: payload });
        toast.success('Acudiente creado', `${payload.firstName} ${payload.lastName}`);
      }
      setShowGuardianForm(false);
      await loadAll();
    } catch (err) {
      setGuardianErrors(extractFieldErrors(err));
      toast.error('Error guardando acudiente', err instanceof Error ? err.message : '');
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

  async function submitCause(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (causeForm.simpadeCode.trim().length < 2) errs.simpadeCode = 'Código obligatorio.';
    if (causeForm.name.trim().length < 3) errs.name = 'Nombre mínimo 3 caracteres.';
    if (Object.keys(errs).length > 0) {
      setCauseErrors(errs);
      return;
    }
    try {
      await apiFetch('/api/enrollments/withdrawal-causes', {
        method: 'POST',
        token,
        body: {
          simpadeCode: causeForm.simpadeCode.trim().toUpperCase(),
          category: causeForm.category.trim().toUpperCase(),
          name: causeForm.name.trim(),
          description: causeForm.description.trim() || null,
        },
      });
      toast.success('Causa SIMPADE agregada');
      setShowCauseForm(false);
      setCauseForm({ simpadeCode: '', category: 'FAMILIAR', name: '', description: '' });
      await loadAll();
    } catch (err) {
      setCauseErrors(extractFieldErrors(err));
      toast.error('Error creando causa SIMPADE', err instanceof Error ? err.message : '');
    }
  }

  // Filtrado de matrículas y KPIs
  const filteredEnrollments = enrollments.filter((enr) => {
    if (yearFilter && enr.academicYearId !== yearFilter) return false;
    if (groupFilter && enr.academicGroupId !== groupFilter) return false;
    if (statusFilter && enr.status !== statusFilter) return false;
    if (riskFilter && enr.simpadeProfile?.riskLevel !== riskFilter) return false;
    return true;
  });

  const activeEnrolledCount = filteredEnrollments.filter((e) => e.status === 'MATRICULADO').length;
  const inscritoCount = filteredEnrollments.filter((e) => e.status === 'INSCRITO').length;
  const withdrawnCount = filteredEnrollments.filter((e) => e.status === 'RETIRADO').length;
  const highRiskCount = filteredEnrollments.filter(
    (e) => e.simpadeProfile?.riskLevel === 'HIGH' || e.simpadeProfile?.riskLevel === 'CRITICAL',
  ).length;

  const selectedEnrollGroup = groups.find((g) => g.id === enrollForm.academicGroupId);

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h1 className="text-lg font-bold text-slate-900">
          Estudiantes y Matrículas (Ficha Integral SIMAT / SIMPADE)
        </h1>
        <p className="text-xs text-slate-500">
          Gestiona la ficha integral estudiantil (Decreto 1421), acudientes, matrículas con bloqueo de cupos (
          <code>SELECT ... FOR UPDATE</code>), retiros tipificados y alertas tempranas SIMPADE con cifrado AES-256-GCM.
        </p>
      </div>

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

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
        </div>
      ) : (
        <>
          {/* TAB 1: MATRÍCULAS */}
          {activeTab === 'ENROLLMENTS' && (
            <div className="space-y-5">
              {/* KPIs */}
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase text-emerald-700">Matriculados</p>
                  <p className="mt-1 text-xl font-bold text-emerald-900">{activeEnrolledCount}</p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase text-blue-700">Inscritos</p>
                  <p className="mt-1 text-xl font-bold text-blue-900">{inscritoCount}</p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase text-red-700">Retirados (SIMPADE)</p>
                  <p className="mt-1 text-xl font-bold text-red-900">{withdrawnCount}</p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase text-amber-800">Riesgo Alto / Crítico</p>
                  <p className="mt-1 text-xl font-bold text-amber-950">{highRiskCount}</p>
                </div>
              </div>

              {/* Filtros + Botón Matricular */}
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap gap-3">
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
                  <FormField label="Grupo">
                    <select
                      value={groupFilter}
                      onChange={(e) => setGroupFilter(e.target.value)}
                      className={fieldInputClass(false)}
                    >
                      <option value="">Todos</option>
                      {groups
                        .filter((g) => !yearFilter || g.academicYearId === yearFilter)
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
                </div>

                <button
                  type="button"
                  onClick={openNewEnrollment}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <UserPlus className="h-4 w-4" />
                  Nueva Matrícula
                </button>
              </div>

              {/* Formulario Nueva Matrícula con pestañas */}
              {showEnrollForm && (
                <form
                  noValidate
                  onSubmit={submitEnrollment}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      Registrar Nueva Matrícula (con control de cupos FOR UPDATE)
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowEnrollForm(false)}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <FormTabs
                    activeTab={enrollFormTab}
                    onChange={(t) => setEnrollFormTab(t as 'CORE' | 'SIMAT' | 'SIMPADE')}
                    tabs={[
                      {
                        id: 'CORE',
                        label: 'Estudiante y Grupo',
                        icon: FileCheck2,
                        hasError: Boolean(
                          enrollErrors.studentId ||
                            enrollErrors.academicYearId ||
                            enrollErrors.academicGroupId,
                        ),
                      },
                      { id: 'SIMAT', label: 'Variables SIMAT', icon: CheckCircle2 },
                      { id: 'SIMPADE', label: 'Factores SIMPADE (Cifrado)', icon: ShieldAlert },
                    ]}
                  />

                  {enrollFormTab === 'CORE' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField label="Estudiante" required error={enrollErrors.studentId}>
                        <select
                          value={enrollForm.studentId}
                          onChange={(e) => setEnrollForm({ ...enrollForm, studentId: e.target.value })}
                          className={fieldInputClass(Boolean(enrollErrors.studentId))}
                        >
                          <option value="">Selecciona estudiante...</option>
                          {students.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.fullName} — {s.documentType} {s.documentNumber} ({s.studentCode})
                            </option>
                          ))}
                        </select>
                      </FormField>

                      <FormField label="Año Lectivo" required error={enrollErrors.academicYearId}>
                        <select
                          value={enrollForm.academicYearId}
                          onChange={(e) =>
                            setEnrollForm({
                              ...enrollForm,
                              academicYearId: e.target.value,
                              academicGroupId: '',
                            })
                          }
                          className={fieldInputClass(Boolean(enrollErrors.academicYearId))}
                        >
                          <option value="">Selecciona año...</option>
                          {years
                            .filter((y) => !y.isClosed)
                            .map((y) => (
                              <option key={y.id} value={y.id}>
                                {y.yearCode} — {y.name} {y.isCurrent ? '(Vigente)' : ''}
                              </option>
                            ))}
                        </select>
                      </FormField>

                      <FormField
                        label="Grupo Académico"
                        required
                        error={enrollErrors.academicGroupId}
                        hint={
                          selectedEnrollGroup
                            ? selectedEnrollGroup.availableSeats > 0
                              ? `Cupos disponibles: ${selectedEnrollGroup.availableSeats} de ${selectedEnrollGroup.maxCapacity} (${selectedEnrollGroup.campus.name} · ${selectedEnrollGroup.shift.name})`
                              : `CUPO LLENO (${selectedEnrollGroup.enrolledCount}/${selectedEnrollGroup.maxCapacity}) — El servidor bloqueará la sobreasignación.`
                            : 'El servidor valida cupo en transacción SELECT ... FOR UPDATE.'
                        }
                      >
                        <select
                          value={enrollForm.academicGroupId}
                          onChange={(e) =>
                            setEnrollForm({ ...enrollForm, academicGroupId: e.target.value })
                          }
                          className={fieldInputClass(Boolean(enrollErrors.academicGroupId))}
                        >
                          <option value="">Selecciona grupo...</option>
                          {groups
                            .filter(
                              (g) =>
                                g.isActive &&
                                (!enrollForm.academicYearId ||
                                  g.academicYearId === enrollForm.academicYearId),
                            )
                            .map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name} ({g.gradeLevel.name} · {g.campus.code}) — {g.enrolledCount}/
                                {g.maxCapacity} cupos
                              </option>
                            ))}
                        </select>
                      </FormField>

                      <div className="grid grid-cols-2 gap-3">
                        <FormField label="Estado Inicial">
                          <select
                            value={enrollForm.status}
                            onChange={(e) =>
                              setEnrollForm({
                                ...enrollForm,
                                status: e.target.value as 'INSCRITO' | 'MATRICULADO',
                              })
                            }
                            className={fieldInputClass(false)}
                          >
                            <option value="MATRICULADO">MATRICULADO</option>
                            <option value="INSCRITO">INSCRITO</option>
                          </select>
                        </FormField>
                        <FormField label="Código Matrícula (auto)">
                          <input
                            value={enrollForm.enrollmentCode}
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
                      </div>
                    </div>
                  )}

                  {enrollFormTab === 'SIMAT' && (
                    <div className="grid gap-4 sm:grid-cols-2">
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
                      <div className="grid gap-2.5 sm:col-span-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                        <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
                          <input
                            type="checkbox"
                            checked={enrollForm.isRepeating}
                            onChange={(e) =>
                              setEnrollForm({ ...enrollForm, isRepeating: e.target.checked })
                            }
                          />
                          Repitente (+20 pts SIMPADE)
                        </label>
                        <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
                          <input
                            type="checkbox"
                            checked={enrollForm.isOverAge}
                            onChange={(e) =>
                              setEnrollForm({ ...enrollForm, isOverAge: e.target.checked })
                            }
                          />
                          Extraedad (+20 pts SIMPADE)
                        </label>
                        <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
                          <input
                            type="checkbox"
                            checked={enrollForm.receivesPae}
                            onChange={(e) =>
                              setEnrollForm({ ...enrollForm, receivesPae: e.target.checked })
                            }
                          />
                          Beneficiario PAE
                        </label>
                        <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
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
                          Transporte Escolar
                        </label>
                      </div>
                    </div>
                  )}

                  {enrollFormTab === 'SIMPADE' && (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                      <FormField label="¿Tiene Internet en casa?">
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
                          <option value="false">No (+10 pts riesgo)</option>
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
                          <option value="false">No (+10 pts riesgo)</option>
                        </select>
                      </FormField>
                      <FormField label="Tiempo de desplazamiento (min)">
                        <input
                          type="number"
                          min={0}
                          max={480}
                          value={enrollForm.commuteMinutes}
                          onChange={(e) =>
                            setEnrollForm({ ...enrollForm, commuteMinutes: e.target.value })
                          }
                          placeholder="20"
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Personas en el hogar">
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={enrollForm.householdSize}
                          onChange={(e) =>
                            setEnrollForm({ ...enrollForm, householdSize: e.target.value })
                          }
                          placeholder="4"
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Inasistencias previas (días)">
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
                        label="Factores Sociofamiliares Sensibles (Cifrado AES-256-GCM)"
                        icon={Lock}
                        hint="Se almacena cifrado con Envelope Encryption (DEK por registro) y auditoría en aud_datos_sensibles."
                        className="sm:col-span-2 lg:col-span-3"
                      >
                        <textarea
                          rows={2}
                          value={enrollForm.sensitiveNotes}
                          onChange={(e) =>
                            setEnrollForm({ ...enrollForm, sensitiveNotes: e.target.value })
                          }
                          placeholder="Observaciones reservadas de orientación / contexto familiar..."
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowEnrollForm(false)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-3.5 w-3.5" />
                      Confirmar Matrícula
                    </button>
                  </div>
                </form>
              )}

              {/* Panel Inline: Traslado de Grupo */}
              {transferTarget && (
                <form
                  onSubmit={submitTransfer}
                  className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-blue-950">
                      <ArrowRightLeft className="h-4 w-4 text-blue-600" />
                      Trasladar de Grupo — {transferTarget.student.fullName} (actual:{' '}
                      {transferTarget.academicGroup.name})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setTransferTarget(null)}
                      className="rounded p-1 text-slate-600 hover:bg-blue-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField label="Grupo Destino (mismo año lectivo)" required>
                      <select
                        value={transferGroupId}
                        onChange={(e) => setTransferGroupId(e.target.value)}
                        className={fieldInputClass(false)}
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
                    <FormField label="Motivo del traslado (auditoría)">
                      <input
                        value={transferReason}
                        onChange={(e) => setTransferReason(e.target.value)}
                        placeholder="Solicitud familiar / cambio de jornada"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setTransferTarget(null)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      Ejecutar Traslado Atómico
                    </button>
                  </div>
                </form>
              )}

              {/* Panel Inline: Retiro SIMPADE */}
              {withdrawTarget && (
                <form
                  noValidate
                  onSubmit={submitWithdraw}
                  className="space-y-3 rounded-xl border border-red-200 bg-red-50/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-red-950">
                      <UserMinus className="h-4 w-4 text-red-600" />
                      Retiro Oficial SIMPADE — {withdrawTarget.student.fullName} (
                      {withdrawTarget.enrollmentCode})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setWithdrawTarget(null)}
                      className="rounded p-1 text-red-700 hover:bg-red-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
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
                        rows={2}
                        value={withdrawNotes}
                        onChange={(e) => setWithdrawNotes(e.target.value)}
                        placeholder="Detalle del acta de retiro o seguimiento familiar..."
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setWithdrawTarget(null)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                      Confirmar Retiro y Liberar Cupo
                    </button>
                  </div>
                </form>
              )}

              {/* Panel Inline: Perfil SIMPADE + Descifrado ABAC-06 */}
              {simpadeTarget && (
                <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-amber-950">
                      <ShieldAlert className="h-4 w-4 text-amber-600" />
                      Perfil Preventivo SIMPADE — {simpadeTarget.student.fullName}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSimpadeTarget(null)}
                      className="rounded p-1 text-slate-600 hover:bg-amber-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <form onSubmit={submitSimpade} className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-3">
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
                          rows={2}
                          value={simpadeForm.sensitiveNotes}
                          onChange={(e) =>
                            setSimpadeForm({ ...simpadeForm, sensitiveNotes: e.target.value })
                          }
                          placeholder="Nuevo texto confidencial..."
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Guardar y Recalcular Riesgo SIMPADE
                      </button>
                    </div>
                  </form>

                  {simpadeTarget.simpadeProfile?.hasSensitiveNotes && (
                    <div className="space-y-2 border-t border-amber-200 pt-3">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                        <Lock className="h-3.5 w-3.5" />
                        Sobre cifrado detectado (consulta auditada en <code>aud_datos_sensibles</code>)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <input
                          value={decryptJustification}
                          onChange={(e) => setDecryptJustification(e.target.value)}
                          placeholder="Justificación obligatoria (mín. 10 caracteres) para descifrar..."
                          className="min-w-[260px] flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={handleDecryptSimpadeNotes}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          <Eye className="h-3.5 w-3.5" />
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

              <DataTable
                title="Matrículas Escolares (SIMAT / SIMPADE)"
                exportFilename="matriculas_escolares"
                schoolName={schoolName}
                data={filteredEnrollments}
                getRowKey={(e) => e.id}
                searchPlaceholder="Buscar por matrícula, estudiante, documento, grupo o sede..."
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
                    header: 'Grupo / Sede',
                    render: (e) => (
                      <div>
                        <p className="font-medium text-slate-900">
                          {e.academicGroup.name} ({e.academicGroup.gradeLevel.name})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {e.academicGroup.campus.name} · {e.academicGroup.shift.name}
                        </p>
                      </div>
                    ),
                    exportValue: (e) =>
                      `${e.academicGroup.name} - ${e.academicGroup.gradeLevel.name} (${e.academicGroup.campus.name})`,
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
                    header: 'Riesgo SIMPADE',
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
                        <button
                          type="button"
                          onClick={() => openSimpadePanel(e)}
                          title="Editar Perfil SIMPADE"
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          <ShieldAlert className="h-3 w-3" />
                          SIMPADE
                        </button>
                        {(e.status === 'MATRICULADO' || e.status === 'INSCRITO') && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setTransferTarget(e);
                                setTransferGroupId('');
                              }}
                              title="Trasladar de grupo"
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                            >
                              <ArrowRightLeft className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setWithdrawTarget(e);
                                setWithdrawCauseId(causes[0]?.id ?? '');
                                setWithdrawErrors({});
                              }}
                              title="Registrar retiro SIMPADE"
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

          {/* TAB 2: ESTUDIANTES (FICHA INTEGRAL SIMAT / DECRETO 1421) */}
          {activeTab === 'STUDENTS' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={openNewStudent}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Nuevo Estudiante (Ficha SIMAT)
                </button>
              </div>

              {showStudentForm && (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      {editingStudent
                        ? `Ficha Integral: ${editingStudent.fullName} (${editingStudent.studentCode})`
                        : 'Registrar Estudiante — Ficha Integral SIMAT / Decreto 1421'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowStudentForm(false)}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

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
                    <form noValidate onSubmit={submitStudent} className="space-y-4">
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
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, documentNumber: e.target.value })
                              }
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
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, firstName: e.target.value })
                              }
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
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, lastName: e.target.value })
                              }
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
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, birthDate: e.target.value })
                              }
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
                          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs font-medium text-slate-800">
                            <input
                              type="checkbox"
                              checked={studentForm.conflictVictim}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, conflictVictim: e.target.checked })
                              }
                            />
                            Víctima del Conflicto Armado (SIMAT / SIMPADE)
                          </label>
                          <label className="flex items-center gap-2 rounded-lg border border-purple-200 bg-purple-50/70 p-3 text-xs font-medium text-purple-950">
                            <input
                              type="checkbox"
                              checked={studentForm.hasPiar}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, hasPiar: e.target.checked })
                              }
                            />
                            Cuenta con Plan Individual de Ajustes Razonables (PIAR — Decreto 1421)
                          </label>
                        </div>
                      )}

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowStudentForm(false)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <Save className="h-3.5 w-3.5" />
                          Guardar Ficha Estudiantil
                        </button>
                      </div>
                    </form>
                  ) : (
                    /* Sub-pestaña Acudientes Vinculados del Estudiante */
                    editingStudent && (
                      <div className="space-y-4">
                        <form
                          onSubmit={handleLinkGuardian}
                          className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-3"
                        >
                          <FormField label="Acudiente del Directorio" required>
                            <select
                              value={linkGuardianId}
                              onChange={(e) => setLinkGuardianId(e.target.value)}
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
                              <Link2 className="h-3.5 w-3.5" />
                              Vincular Acudiente
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-4 text-xs sm:col-span-3">
                            <label className="inline-flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={linkIsPrimary}
                                onChange={(e) => setLinkIsPrimary(e.target.checked)}
                              />
                              Acudiente Principal
                            </label>
                            <label className="inline-flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={linkIsPayer}
                                onChange={(e) => setLinkIsPayer(e.target.checked)}
                              />
                              Responsable Financiero
                            </label>
                            <label className="inline-flex items-center gap-1.5">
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
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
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
                                      Principal
                                    </span>
                                  )}
                                  <p className="text-[11px] text-slate-500">
                                    {lnk.guardian.phone || 'Sin tel'} · {lnk.guardian.email || 'Sin correo'}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleUnlinkGuardian(lnk.guardianId)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
                                >
                                  <Unlink className="h-3 w-3" />
                                  Quitar
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  )}
                </div>
              )}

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
                          Ficha
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteStudent(s)}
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

          {/* TAB 3: ACUDIENTES */}
          {activeTab === 'GUARDIANS' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setEditingGuardianId(null);
                    setGuardianForm(EMPTY_GUARDIAN_FORM);
                    setGuardianErrors({});
                    setShowGuardianForm(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Nuevo Acudiente
                </button>
              </div>

              {showGuardianForm && (
                <form
                  noValidate
                  onSubmit={submitGuardian}
                  className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, documentNumber: e.target.value })
                        }
                        className={fieldInputClass(Boolean(guardianErrors.documentNumber))}
                      />
                    </FormField>
                    <FormField label="Nombres" required error={guardianErrors.firstName}>
                      <input
                        value={guardianForm.firstName}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, firstName: e.target.value })
                        }
                        className={fieldInputClass(Boolean(guardianErrors.firstName))}
                      />
                    </FormField>
                    <FormField label="Apellidos" required error={guardianErrors.lastName}>
                      <input
                        value={guardianForm.lastName}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, lastName: e.target.value })
                        }
                        className={fieldInputClass(Boolean(guardianErrors.lastName))}
                      />
                    </FormField>
                    <FormField label="Correo Electrónico" error={guardianErrors.email}>
                      <input
                        type="email"
                        value={guardianForm.email}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, email: e.target.value })
                        }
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
                    <FormField label="Nivel Educativo (SIMPADE)">
                      <input
                        value={guardianForm.educationLevel}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, educationLevel: e.target.value })
                        }
                        placeholder="Bachiller / Técnico / Profesional"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <FormField label="Ocupación (SIMPADE)">
                      <input
                        value={guardianForm.occupation}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, occupation: e.target.value })
                        }
                        placeholder="Comerciante / Empleado / Independiente"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                    <FormField label="Dirección" className="sm:col-span-2 lg:col-span-4">
                      <input
                        value={guardianForm.address}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, address: e.target.value })
                        }
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowGuardianForm(false)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-3.5 w-3.5" />
                      Guardar Acudiente
                    </button>
                  </div>
                </form>
              )}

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
                          onClick={() => {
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
                            setShowGuardianForm(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Pencil className="h-3 w-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGuardian(g)}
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

          {/* TAB 4: CAUSAS DE RETIRO SIMPADE */}
          {activeTab === 'CAUSES' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowCauseForm((v) => !v)}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Agregar Causa SIMPADE
                </button>
              </div>

              {showCauseForm && (
                <form
                  onSubmit={submitCause}
                  className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3"
                >
                  <FormField label="Código SIMPADE" required error={causeErrors.simpadeCode}>
                    <input
                      value={causeForm.simpadeCode}
                      onChange={(e) =>
                        setCauseForm({ ...causeForm, simpadeCode: e.target.value.toUpperCase() })
                      }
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
                  <FormField label="Descripción corta" required error={causeErrors.name}>
                    <input
                      value={causeForm.name}
                      onChange={(e) => setCauseForm({ ...causeForm, name: e.target.value })}
                      placeholder="Motivo tipificado..."
                      className={fieldInputClass(Boolean(causeErrors.name))}
                    />
                  </FormField>
                  <div className="flex justify-end gap-2 sm:col-span-3">
                    <button
                      type="button"
                      onClick={() => setShowCauseForm(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-3.5 w-3.5" />
                      Guardar Causa
                    </button>
                  </div>
                </form>
              )}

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
                    header: 'Retiros Registrados',
                    render: (c) => <span>{c._count?.enrollments ?? 0}</span>,
                    exportValue: (c) => c._count?.enrollments ?? 0,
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
