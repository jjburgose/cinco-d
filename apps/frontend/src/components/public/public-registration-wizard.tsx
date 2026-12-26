'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  GraduationCap,
  HeartPulse,
  Home,
  Loader2,
  Mail,
  MapPin,
  Phone,
  School,
  ShieldCheck,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import { compareSimatGrades, compareSimatShifts } from '@cincod/shared-validation';
import type { PublicOfferData } from '@/components/admin/academic/types';
import { useBrand } from '@/components/branding/brand-provider';
import { PublicShell } from '@/components/landing/public-shell';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

const ROLE_NAMES: Record<string, { label: string; desc: string }> = {
  ASPIRANT: {
    label: 'Aspirante / Inscripción de Estudiante',
    desc: 'Postulación a cupo escolar con datos básicos del estudiante, oferta deseada y acudiente.',
  },
  GUARDIAN: {
    label: 'Acudiente / Padre de Familia',
    desc: 'Registro como acudiente con datos de contacto y estudiante a cargo.',
  },
  STUDENT: {
    label: 'Estudiante',
    desc: 'Registro de cuenta de estudiante con datos básicos de identificación.',
  },
};

const STUDENT_DOC_TYPES = ['RC', 'TI', 'CC', 'CE', 'PPT', 'NES', 'PASAPORTE', 'OTHER'] as const;
const GUARDIAN_DOC_TYPES = ['CC', 'CE', 'PPT', 'TI', 'PASAPORTE', 'OTHER'] as const;
const RELATIONSHIPS = [
  'MADRE',
  'PADRE',
  'ABUELO',
  'TIO',
  'HERMANO',
  'ACUDIENTE_LEGAL',
  'OTRO',
] as const;

const DEFAULT_TERMS_FALLBACK = `1. La radicación de esta solicitud en línea corresponde al inicio del proceso de inscripción o registro y NO constituye matrícula definitiva hasta la verificación documental en Secretaría Académica.
2. El solicitante y/o acudiente declara que los datos de identificación, contacto y procedencia académica suministrados son verídicos y coinciden con los documentos legales vigentes.
3. La asignación definitiva de sede, jornada y grupo se realiza conforme a la disponibilidad de cupos y lineamientos institucionales vigentes.
4. Al finalizar el registro, descarga y conserva tu comprobante PDF con el número de radicado oficial.`;

const DEFAULT_HABEAS_DATA_FALLBACK = `De conformidad con la Ley Estatutaria 1581 de 2012 y el Decreto 1377 de 2013, autorizo libre, previa y expresamente a la institución educativa para recolectar, almacenar, usar y actualizar los datos personales del aspirante/estudiante y de su acudiente con fines exclusivamente académicos, administrativos, de bienestar estudiantil, reporte ante el Ministerio de Educación Nacional (SIMAT/SIMPADE) y comunicaciones oficiales. Conozco mi derecho a conocer, actualizar, rectificar y solicitar la supresión de mis datos ante Secretaría Académica.`;

function formatSpanishDateTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('es-CO', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type WizardStepKey = 'START' | 'TERMS' | 'OFFER' | 'PERSONAL' | 'FAMILY' | 'RECEIPT';

interface PublicRegistrationWizardProps {
  mode: 'INSCRIPTION' | 'REGISTRATION';
}

export function PublicRegistrationWizard({ mode }: PublicRegistrationWizardProps) {
  const toast = useToast();
  const { bootstrap, isLoading } = useBrand();

  const [offer, setOffer] = useState<PublicOfferData | null>(null);
  const [offerLoaded, setOfferLoaded] = useState(false);
  const [requestedRoleCode, setRequestedRoleCode] = useState<string>(
    mode === 'INSCRIPTION' ? 'ASPIRANT' : 'ASPIRANT',
  );

  // Stepper actual
  const [currentStep, setCurrentStep] = useState<WizardStepKey>('START');
  const [maxReachedIndex, setMaxReachedIndex] = useState(0);

  // Términos y Habeas Data
  const [termsAccepted, setTermsAccepted] = useState(false);

  const [form, setForm] = useState({
    documentType: 'TI',
    documentNumber: '',
    firstName: '',
    middleName: '',
    lastName: '',
    secondLastName: '',
    birthDate: '',
    biologicalSex: 'UNSPECIFIED' as 'M' | 'F' | 'INTERSEX' | 'UNSPECIFIED',
    email: '',
    phone: '',
    address: '',
    residenceZone: 'URBANA' as 'URBANA' | 'RURAL',
    desiredAcademicYearId: '',
    desiredCampusId: '',
    desiredShiftId: '',
    desiredGradeLevelId: '',
    previousSchoolName: '',
    previousGradeLabel: '',
    epsName: '',
    bloodType: '',
    needsEducationalSupport: false,
    educationalSupportNote: '',
    websiteHoneypot: '',
    habeasDataAccepted: false,
  });

  const [includeGuardian, setIncludeGuardian] = useState(true);
  const [guardianForm, setGuardianForm] = useState({
    documentType: 'CC',
    documentNumber: '',
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    address: '',
    relationship: 'MADRE',
    isPrimaryGuardian: true,
  });

  const [includeStudent, setIncludeStudent] = useState(true);
  const [studentForm, setStudentForm] = useState({
    documentType: 'TI',
    documentNumber: '',
    firstName: '',
    middleName: '',
    lastName: '',
    secondLastName: '',
    birthDate: '',
    biologicalSex: 'UNSPECIFIED' as 'M' | 'F' | 'INTERSEX' | 'UNSPECIFIED',
    relationship: 'MADRE',
    isPrimaryGuardian: true,
  });

  // Estado final (OTP + Comprobante PDF)
  const [receiptPhase, setReceiptPhase] = useState<'NONE' | 'OTP' | 'DONE'>('NONE');
  const [otpCode, setOtpCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState('');
  const [submittedRequestId, setSubmittedRequestId] = useState<string | null>(null);
  const [receiptToken, setReceiptToken] = useState<string | null>(null);
  const [radicadoCode, setRadicadoCode] = useState<string | null>(null);
  const [doneWaitlisted, setDoneWaitlisted] = useState(false);
  const [doneInstructions, setDoneInstructions] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  const access = bootstrap?.accessConfig;
  const allowedRoles = useMemo(
    () => access?.allowedSelfRegisterRoles ?? [],
    [access?.allowedSelfRegisterRoles],
  );

  useEffect(() => {
    if (allowedRoles.length > 0 && !allowedRoles.includes(requestedRoleCode)) {
      const preferred =
        mode === 'INSCRIPTION' && allowedRoles.includes('ASPIRANT')
          ? 'ASPIRANT'
          : allowedRoles[0];
      setRequestedRoleCode(preferred);
      setForm((prev) => ({
        ...prev,
        documentType: preferred === 'GUARDIAN' ? 'CC' : 'TI',
      }));
    }
  }, [allowedRoles, requestedRoleCode, mode]);

  useEffect(() => {
    if (!access?.allowPublicRegistration) {
      setOfferLoaded(true);
      return;
    }
    let cancelled = false;
    apiFetch<PublicOfferData>('/api/public/offer')
      .then((data) => {
        if (cancelled) return;
        setOffer(data);
        const defaultYear =
          data.academicYears.find((y) => y.status === 'INSCRIPCION') ??
          data.academicYears.find((y) => y.isCurrent) ??
          data.academicYears[0];
        if (defaultYear) {
          setForm((prev) => ({
            ...prev,
            desiredAcademicYearId: prev.desiredAcademicYearId || defaultYear.id,
          }));
        }
        if (data.admissionsEnabled && data.admissionsConfig?.requirePrimaryGuardian) {
          setIncludeGuardian(true);
        }
      })
      .catch(() => {
        // Silencioso
      })
      .finally(() => {
        if (!cancelled) setOfferLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [access?.allowPublicRegistration]);

  const effectiveRole = allowedRoles.includes(requestedRoleCode)
    ? requestedRoleCode
    : allowedRoles[0] || 'ASPIRANT';
  const isGuardianRole = effectiveRole === 'GUARDIAN';

  const admCfg = offer?.admissionsConfig;
  const admWindow = offer?.window;
  const hasOfferStep = Boolean(
    offer?.available && offer.admissionsEnabled && offer.academicYears.length > 0,
  );
  const requirePrimaryGuardian = Boolean(
    offer?.admissionsEnabled && admCfg?.requirePrimaryGuardian,
  );
  const requirePhone = Boolean(offer?.admissionsEnabled && admCfg?.requirePhone);
  const requireAddress = Boolean(offer?.admissionsEnabled && admCfg?.requireAddress);
  const collectPreviousSchool = Boolean(
    offer?.admissionsEnabled ? (admCfg?.collectPreviousSchool ?? true) : false,
  );
  const requirePreviousSchool = Boolean(collectPreviousSchool && admCfg?.requirePreviousSchool);
  const collectHealthAndSupport = Boolean(
    offer?.admissionsEnabled && admCfg?.collectHealthAndSupportInfo,
  );

  // Definición dinámica de pasos del stepper horizontal
  const steps = useMemo<Array<{ key: WizardStepKey; label: string; num: number }>>(() => {
    const list: Array<{ key: WizardStepKey; label: string }> = [
      { key: 'START', label: 'Inicio' },
      { key: 'TERMS', label: 'Términos' },
    ];
    if (hasOfferStep) {
      list.push({ key: 'OFFER', label: 'Oferta' });
    }
    list.push({ key: 'PERSONAL', label: 'Datos Personales' });
    list.push({ key: 'FAMILY', label: isGuardianRole ? 'Estudiante' : 'Acudiente' });
    list.push({ key: 'RECEIPT', label: 'Comprobante' });
    return list.map((s, idx) => ({ ...s, num: idx + 1 }));
  }, [hasOfferStep, isGuardianRole]);

  const currentStepIndex = Math.max(
    0,
    steps.findIndex((s) => s.key === currentStep),
  );

  // Filtros en cascada sobre offerCombinations
  const availableCampuses = useMemo(() => {
    if (!offer || !form.desiredAcademicYearId) return [];
    const validIds = new Set(
      offer.offerCombinations
        .filter((c) => c.academicYearId === form.desiredAcademicYearId)
        .map((c) => c.campusId),
    );
    return offer.campuses.filter((c) => validIds.has(c.id));
  }, [offer, form.desiredAcademicYearId]);

  const availableShifts = useMemo(() => {
    if (!offer || !form.desiredAcademicYearId) return [];
    const validIds = new Set(
      offer.offerCombinations
        .filter(
          (c) =>
            c.academicYearId === form.desiredAcademicYearId &&
            (!form.desiredCampusId || c.campusId === form.desiredCampusId),
        )
        .map((c) => c.shiftId),
    );
    return offer.shifts.filter((s) => validIds.has(s.id)).sort(compareSimatShifts);
  }, [offer, form.desiredAcademicYearId, form.desiredCampusId]);

  const availableGrades = useMemo(() => {
    if (!offer || !form.desiredAcademicYearId) return [];
    const validIds = new Set(
      offer.offerCombinations
        .filter(
          (c) =>
            c.academicYearId === form.desiredAcademicYearId &&
            (!form.desiredCampusId || c.campusId === form.desiredCampusId) &&
            (!form.desiredShiftId || c.shiftId === form.desiredShiftId),
        )
        .map((c) => c.gradeLevelId),
    );
    return offer.grades.filter((g) => validIds.has(g.id)).sort(compareSimatGrades);
  }, [offer, form.desiredAcademicYearId, form.desiredCampusId, form.desiredShiftId]);

  const selectedGradeObj = useMemo(
    () => availableGrades.find((g) => g.id === form.desiredGradeLevelId) ?? null,
    [availableGrades, form.desiredGradeLevelId],
  );

  const selectedOfferCombo = useMemo(() => {
    if (
      !offer ||
      !form.desiredAcademicYearId ||
      !form.desiredCampusId ||
      !form.desiredShiftId ||
      !form.desiredGradeLevelId
    ) {
      return null;
    }
    return (
      offer.offerCombinations.find(
        (c) =>
          c.academicYearId === form.desiredAcademicYearId &&
          c.campusId === form.desiredCampusId &&
          c.shiftId === form.desiredShiftId &&
          c.gradeLevelId === form.desiredGradeLevelId,
      ) ?? null
    );
  }, [
    offer,
    form.desiredAcademicYearId,
    form.desiredCampusId,
    form.desiredShiftId,
    form.desiredGradeLevelId,
  ]);

  const isSelectedGradeBlockedFull = Boolean(
    selectedOfferCombo?.quotaStatus === 'FULL' &&
      admCfg?.quotaDisplayMode === 'WAITLIST_CAP' &&
      admCfg?.blockSubmitWhenFull,
  );

  // Requisitos del nivel educativo seleccionado (o generales)
  const matchingRequirements = useMemo(() => {
    const groups = bootstrap?.enrollmentRequirements ?? [];
    if (selectedGradeObj?.educationLevel) {
      const exact = groups.find((g) => g.educationLevel === selectedGradeObj.educationLevel);
      if (exact) return exact;
    }
    return groups.find((g) => g.educationLevel === 'GENERAL') ?? groups[0] ?? null;
  }, [bootstrap?.enrollmentRequirements, selectedGradeObj]);

  function goToStep(nextKey: WizardStepKey) {
    const idx = steps.findIndex((s) => s.key === nextKey);
    if (idx < 0) return;
    setCurrentStep(nextKey);
    setMaxReachedIndex((prev) => Math.max(prev, idx));
    setErrors({});
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function validateStep(stepKey: WizardStepKey): boolean {
    const errs: FieldErrors = {};

    if (stepKey === 'TERMS') {
      if (!termsAccepted) {
        errs.termsAccepted = 'Debes aceptar los términos y condiciones institucionales para continuar.';
      }
      if (access?.requireHabeasDataConsent !== false && !form.habeasDataAccepted) {
        errs.habeasDataAccepted =
          'Debes autorizar el tratamiento de datos personales (Ley 1581 de 2012).';
      }
    }

    if (stepKey === 'OFFER') {
      if (!form.desiredAcademicYearId) errs.desiredAcademicYearId = 'Selecciona un año lectivo.';
      if (!form.desiredCampusId) errs.desiredCampusId = 'Selecciona una sede educativa.';
      if (!form.desiredShiftId) errs.desiredShiftId = 'Selecciona una jornada.';
      if (!form.desiredGradeLevelId) errs.desiredGradeLevelId = 'Selecciona el grado al que aspiras.';
      if (isSelectedGradeBlockedFull) {
        errs.desiredGradeLevelId = 'Los cupos para este grado se encuentran agotados.';
      }
    }

    if (stepKey === 'PERSONAL') {
      if (form.documentNumber.trim().length < 4) {
        errs.documentNumber = 'El número de documento debe tener al menos 4 caracteres.';
      }
      if (form.firstName.trim().length < 2) errs.firstName = 'El primer nombre es obligatorio.';
      if (form.lastName.trim().length < 2) errs.lastName = 'El primer apellido es obligatorio.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
        errs.email = 'Ingresa un correo electrónico válido.';
      }
      if (!isGuardianRole && !form.birthDate) {
        errs.birthDate = 'La fecha de nacimiento es obligatoria.';
      }
      if (requirePhone && form.phone.trim().length < 7) {
        errs.phone = 'El teléfono / celular es obligatorio (mínimo 7 dígitos).';
      }
      if (requireAddress && form.address.trim().length < 5) {
        errs.address = 'La dirección de residencia es obligatoria.';
      }
      if (requirePreviousSchool && form.previousSchoolName.trim().length < 2) {
        errs.previousSchoolName = 'Indica la institución educativa de procedencia.';
      }
    }

    if (stepKey === 'FAMILY') {
      const effectiveIncludeGuardian = requirePrimaryGuardian || includeGuardian;
      if (!isGuardianRole && effectiveIncludeGuardian) {
        if (guardianForm.documentNumber.trim().length < 4) {
          errs.guardianDoc = 'Documento del acudiente mínimo 4 caracteres.';
        }
        if (guardianForm.firstName.trim().length < 2 || guardianForm.lastName.trim().length < 2) {
          errs.guardianName = 'Nombre y apellido del acudiente son obligatorios.';
        }
      }
      if (isGuardianRole && includeStudent) {
        if (studentForm.documentNumber.trim().length < 4) {
          errs.studentDoc = 'Documento del estudiante mínimo 4 caracteres.';
        }
        if (studentForm.firstName.trim().length < 2 || studentForm.lastName.trim().length < 2) {
          errs.studentName = 'Nombre y apellido del estudiante son obligatorios.';
        }
        if (!studentForm.birthDate) {
          errs.studentBirthDate = 'Fecha de nacimiento del estudiante obligatoria.';
        }
      }
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los campos marcados', 'Completa la información obligatoria de este paso.');
      return false;
    }
    setErrors({});
    return true;
  }

  function handleNext() {
    if (!validateStep(currentStep)) return;
    const nextStep = steps[currentStepIndex + 1];
    if (nextStep) {
      goToStep(nextStep.key);
    }
  }

  function handlePrev() {
    const prevStep = steps[currentStepIndex - 1];
    if (prevStep && receiptPhase === 'NONE') {
      goToStep(prevStep.key);
    }
  }

  async function handleSubmitRegistration(e: FormEvent) {
    e.preventDefault();
    if (!validateStep('FAMILY')) return;

    setBusy(true);
    try {
      const payload = {
        requestedRoleCode: effectiveRole,
        documentType: form.documentType,
        documentNumber: form.documentNumber.trim(),
        firstName: form.firstName.trim(),
        middleName: !isGuardianRole ? form.middleName.trim() || null : null,
        lastName: form.lastName.trim(),
        secondLastName: !isGuardianRole ? form.secondLastName.trim() || null : null,
        birthDate: !isGuardianRole ? form.birthDate || null : null,
        biologicalSex: !isGuardianRole ? form.biologicalSex : 'UNSPECIFIED',
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim() || undefined,
        address: form.address.trim() || null,
        residenceZone: !isGuardianRole ? form.residenceZone : null,
        desiredAcademicYearId: form.desiredAcademicYearId || null,
        desiredCampusId: form.desiredCampusId || null,
        desiredShiftId: form.desiredShiftId || null,
        desiredGradeLevelId: form.desiredGradeLevelId || null,
        previousSchoolName: collectPreviousSchool ? form.previousSchoolName.trim() || null : null,
        previousGradeLabel: collectPreviousSchool ? form.previousGradeLabel.trim() || null : null,
        epsName: collectHealthAndSupport ? form.epsName.trim() || null : null,
        bloodType: collectHealthAndSupport ? form.bloodType.trim() || null : null,
        needsEducationalSupport: collectHealthAndSupport ? form.needsEducationalSupport : null,
        educationalSupportNote:
          collectHealthAndSupport && form.needsEducationalSupport
            ? form.educationalSupportNote.trim() || null
            : null,
        websiteHoneypot: form.websiteHoneypot,
        guardianData:
          !isGuardianRole && (requirePrimaryGuardian || includeGuardian)
            ? {
                documentType: guardianForm.documentType,
                documentNumber: guardianForm.documentNumber.trim(),
                firstName: guardianForm.firstName.trim(),
                lastName: guardianForm.lastName.trim(),
                phone: guardianForm.phone.trim() || null,
                email: guardianForm.email.trim()
                  ? guardianForm.email.trim().toLowerCase()
                  : null,
                address: guardianForm.address.trim() || null,
                relationship: guardianForm.relationship,
                isPrimaryGuardian: guardianForm.isPrimaryGuardian,
              }
            : null,
        studentData:
          isGuardianRole && includeStudent
            ? {
                documentType: studentForm.documentType,
                documentNumber: studentForm.documentNumber.trim(),
                firstName: studentForm.firstName.trim(),
                middleName: studentForm.middleName.trim() || null,
                lastName: studentForm.lastName.trim(),
                secondLastName: studentForm.secondLastName.trim() || null,
                birthDate: studentForm.birthDate,
                biologicalSex: studentForm.biologicalSex,
                relationship: studentForm.relationship,
                isPrimaryGuardian: studentForm.isPrimaryGuardian,
              }
            : null,
        habeasDataAccepted: form.habeasDataAccepted,
      };

      const res = await apiFetch<{
        requestId: string;
        receiptToken?: string | null;
        radicadoCode?: string | null;
        waitlisted?: boolean;
        approvalMode: string;
        status: string;
        message: string;
        postSubmitInstructions?: string | null;
        devOtpPreview?: string;
      }>('/api/public/register', {
        method: 'POST',
        body: payload,
      });

      setSubmittedRequestId(res.requestId);
      setReceiptToken(res.receiptToken ?? null);
      setRadicadoCode(res.radicadoCode ?? null);
      setDoneWaitlisted(Boolean(res.waitlisted));
      setDoneInstructions(res.postSubmitInstructions ?? null);
      setDoneMsg(res.message);

      if (res.status === 'PENDING_OTP_VERIFICATION') {
        setReceiptPhase('OTP');
        setDevOtp(res.devOtpPreview ?? null);
        toast.success('Código OTP enviado', res.message);
      } else {
        setReceiptPhase('DONE');
        toast.success('Solicitud radicada', res.message);
      }
      goToStep('RECEIPT');
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('No se pudo radicar la solicitud', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setErrors({ code: 'El código OTP debe tener 6 dígitos.' });
      toast.warning('Código OTP inválido');
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await apiFetch<{
        message: string;
        radicadoCode?: string | null;
        postSubmitInstructions?: string | null;
      }>('/api/public/register/verify-otp', {
        method: 'POST',
        body: { email: form.email, code: otpCode.trim() },
      });
      if (res.radicadoCode) setRadicadoCode(res.radicadoCode);
      if (res.postSubmitInstructions) setDoneInstructions(res.postSubmitInstructions);
      setDoneMsg(res.message);
      setReceiptPhase('DONE');
      toast.success('Correo verificado', res.message);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('OTP inválido', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadReceiptPdf() {
    if (!submittedRequestId || !receiptToken) {
      toast.warning('Comprobante no disponible', 'No se encontró el token de descarga.');
      return;
    }
    setDownloadingPdf(true);
    try {
      const res = await fetch(
        `/api/public/register/receipt/${encodeURIComponent(submittedRequestId)}/pdf?token=${encodeURIComponent(receiptToken)}`,
        { method: 'GET', credentials: 'include' },
      );
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(errJson?.error?.message || `Error HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Comprobante_Inscripcion_${(radicadoCode || 'CINCOD').replace(/[^A-Za-z0-9_-]/g, '')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success('Comprobante PDF descargado', radicadoCode ?? '');
    } catch (err) {
      toast.error('Error descargando comprobante PDF', err instanceof Error ? err.message : '');
    } finally {
      setDownloadingPdf(false);
    }
  }

  const termsText =
    admCfg?.termsAndConditionsText?.trim() ||
    bootstrap?.admissionsConfig?.termsAndConditionsText?.trim() ||
    DEFAULT_TERMS_FALLBACK;
  const habeasDataText =
    access?.habeasDataPolicyText?.trim() || DEFAULT_HABEAS_DATA_FALLBACK;

  const isClosedWindow = Boolean(
    offer?.admissionsEnabled && admWindow && !admWindow.isOpen && receiptPhase === 'NONE',
  );

  return (
    <PublicShell>
      {/* Cabecera de contexto de página */}
      <section
        className="border-b border-white/10 py-8 text-white"
        style={{ backgroundColor: 'var(--brand-primary)' }}
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-white/75">
              {bootstrap?.schoolConfig?.officialName}
            </p>
            <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
              {admCfg?.welcomeTitle ||
                (mode === 'INSCRIPTION'
                  ? 'Inscripciones en Línea'
                  : 'Registro Público Institucional')}
            </h1>
            <p className="mt-1 max-w-2xl text-xs text-white/85 sm:text-sm">
              Sigue cada paso del asistente para radicar tu solicitud y descargar tu comprobante
              oficial en PDF.
            </p>
          </div>
          {admWindow && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                admWindow.status === 'OPEN'
                  ? 'bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-300/50'
                  : admWindow.status === 'NOT_OPEN_YET'
                    ? 'bg-blue-500/20 text-blue-100 ring-1 ring-blue-300/50'
                    : 'bg-amber-500/25 text-amber-100 ring-1 ring-amber-300/50'
              }`}
            >
              <CalendarClock className="h-3.5 w-3.5" />
              {admWindow.status === 'OPEN'
                ? 'Proceso abierto'
                : admWindow.status === 'NOT_OPEN_YET'
                  ? 'Próxima apertura'
                  : 'Proceso cerrado'}
            </span>
          )}
        </div>
      </section>

      {isLoading || !offerLoaded ? (
        <div className="mx-auto flex max-w-5xl justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        </div>
      ) : !access?.allowPublicRegistration ? (
        <div className="mx-auto max-w-xl px-6 py-16">
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">Registro Público Cerrado</h2>
            <p className="mt-3 text-sm text-slate-600">
              {bootstrap?.schoolConfig?.officialName ?? 'Esta institución'} opera actualmente en
              modo cerrado. Tu cuenta o inscripción debe ser gestionada directamente en Secretaría
              Académica.
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Link
                href="/login"
                className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                Ir a Iniciar Sesión
              </Link>
              <Link
                href="/"
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Volver al Inicio
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* BARRA STEPPER HORIZONTAL (estilo circular conectado) */}
          <div className="border-b border-slate-200 bg-white">
            <div className="mx-auto max-w-5xl overflow-x-auto px-6 py-6">
              <div className="relative flex min-w-[560px] items-start justify-between">
                {/* Línea conectora continua */}
                <div
                  className="pointer-events-none absolute left-8 right-8 top-5 h-0.5 bg-slate-200"
                  aria-hidden="true"
                />
                {/* Línea de progreso activa */}
                <div
                  className="pointer-events-none absolute left-8 top-5 h-0.5 transition-all duration-300"
                  style={{
                    backgroundColor: 'var(--brand-primary)',
                    width:
                      steps.length > 1
                        ? `calc((100% - 4rem) * ${currentStepIndex / (steps.length - 1)})`
                        : '0%',
                  }}
                  aria-hidden="true"
                />

                {steps.map((st, idx) => {
                  const isActive = st.key === currentStep;
                  const isCompleted =
                    idx < currentStepIndex || (st.key === 'RECEIPT' && receiptPhase === 'DONE');
                  const canJump =
                    receiptPhase === 'NONE' && idx <= maxReachedIndex && idx < steps.length - 1;

                  return (
                    <button
                      key={st.key}
                      type="button"
                      disabled={!canJump}
                      onClick={() => {
                        if (canJump) goToStep(st.key);
                      }}
                      className={`relative z-10 flex flex-col items-center gap-2 text-center transition ${
                        canJump ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <span
                        className={`flex h-10 w-10 items-center justify-center rounded-full border-2 text-sm font-bold transition ${
                          isActive
                            ? 'border-transparent text-white ring-4 ring-slate-200/90 shadow-sm'
                            : isCompleted
                              ? 'border-transparent text-white'
                              : 'border-slate-200 bg-white text-slate-400'
                        }`}
                        style={
                          isActive || isCompleted
                            ? { backgroundColor: 'var(--brand-primary)' }
                            : undefined
                        }
                      >
                        {st.key === 'START' && !isCompleted ? (
                          <Home className="h-4 w-4" />
                        ) : isCompleted ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          st.num
                        )}
                      </span>
                      <span
                        className={`text-xs transition ${
                          isActive
                            ? 'font-bold text-slate-900'
                            : isCompleted
                              ? 'font-semibold text-slate-700'
                              : 'font-medium text-slate-400'
                        }`}
                      >
                        {st.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* CONTENIDO DEL PASO ACTIVO */}
          <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
              {/* ============================================================= */}
              {/* PASO 1: INICIO (CALENDARIO, REQUISITOS Y PERFIL)              */}
              {/* ============================================================= */}
              {currentStep === 'START' && (
                <div className="space-y-6">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      1. Bienvenida y Calendario de Inscripciones
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {admCfg?.welcomeMessage ||
                        'Antes de iniciar, revisa el calendario vigente, los requisitos generales y selecciona el perfil con el que deseas realizar el proceso.'}
                    </p>
                  </div>

                  {/* Tarjeta de Calendario de Inscripciones */}
                  <div
                    className={`rounded-2xl border p-5 ${
                      isClosedWindow
                        ? 'border-amber-200 bg-amber-50/70'
                        : 'border-blue-100 bg-blue-50/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                          style={{
                            backgroundColor: isClosedWindow ? '#D97706' : 'var(--brand-primary)',
                          }}
                        >
                          <CalendarClock className="h-5 w-5" />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-900">
                            {isClosedWindow
                              ? admWindow?.status === 'NOT_OPEN_YET'
                                ? 'Inscripciones Programadas (Aún no inicia)'
                                : 'Inscripciones en Línea Cerradas'
                              : 'Calendario de Inscripciones Vigente'}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {isClosedWindow
                              ? admWindow?.reasonMessage
                              : offer?.academicYears.length
                                ? `Año(s) abierto(s): ${offer.academicYears.map((y) => `${y.yearCode} (${y.name})`).join(' · ')}`
                                : 'Proceso habilitado para registro institucional.'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                          isClosedWindow
                            ? 'bg-amber-200 text-amber-950'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {isClosedWindow ? 'Cerrado' : 'Abierto ahora'}
                      </span>
                    </div>

                    <div className="mt-4 grid gap-3 border-t border-slate-200/70 pt-3.5 text-xs sm:grid-cols-3">
                      <div className="rounded-xl bg-white/90 p-3 ring-1 ring-slate-200/70">
                        <span className="block text-[10px] font-bold uppercase text-slate-400">
                          Fecha de Apertura
                        </span>
                        <span className="mt-0.5 block font-semibold text-slate-800">
                          {formatSpanishDateTime(admWindow?.opensAt) || 'Abierto inmediatamente'}
                        </span>
                      </div>
                      <div className="rounded-xl bg-white/90 p-3 ring-1 ring-slate-200/70">
                        <span className="block text-[10px] font-bold uppercase text-slate-400">
                          Fecha de Cierre
                        </span>
                        <span className="mt-0.5 block font-semibold text-slate-800">
                          {formatSpanishDateTime(admWindow?.closesAt) || 'Hasta agotar cupos / aviso oficial'}
                        </span>
                      </div>
                      <div className="rounded-xl bg-white/90 p-3 ring-1 ring-slate-200/70">
                        <span className="block text-[10px] font-bold uppercase text-slate-400">
                          Verificación de Correo
                        </span>
                        <span className="mt-0.5 block font-semibold text-slate-800">
                          {admCfg?.requireEmailOtp !== false
                            ? 'Código OTP de 6 dígitos al correo'
                            : 'Envío directo (revisión en Secretaría)'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Resumen rápido de requisitos públicos */}
                  {matchingRequirements && matchingRequirements.items.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                        <ClipboardCheck className="h-4 w-4 text-blue-700" />
                        Documentos recomendados para tener a la mano ({matchingRequirements.label})
                      </p>
                      <ul className="mt-2 grid gap-1.5 text-xs text-slate-600 sm:grid-cols-2">
                        {matchingRequirements.items.slice(0, 8).map((it) => (
                          <li key={it.id} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            <span>{it.description}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Selección de Perfil */}
                  {!isClosedWindow && (
                    <div>
                      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                        ¿Con qué perfil deseas continuar?
                      </p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        {allowedRoles.map((role) => {
                          const meta = ROLE_NAMES[role] ?? { label: role, desc: '' };
                          const active = effectiveRole === role;
                          return (
                            <button
                              key={role}
                              type="button"
                              onClick={() => {
                                setRequestedRoleCode(role);
                                setForm((prev) => ({
                                  ...prev,
                                  documentType: role === 'GUARDIAN' ? 'CC' : 'TI',
                                }));
                              }}
                              className={`rounded-xl border p-3.5 text-left text-xs transition ${
                                active
                                  ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <p className="font-bold text-slate-900">{meta.label}</p>
                              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                                {meta.desc}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    <Link
                      href="/"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Volver al Portal
                    </Link>
                    {!isClosedWindow && (
                      <button
                        type="button"
                        onClick={handleNext}
                        className="inline-flex items-center gap-1.5 rounded-lg px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:opacity-95"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        Comenzar proceso
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* ============================================================= */}
              {/* PASO 2: TÉRMINOS Y CONDICIONES + HABEAS DATA (LEY 1581)       */}
              {/* ============================================================= */}
              {currentStep === 'TERMS' && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      2. Términos, Condiciones y Tratamiento de Datos Personales
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      Lee cuidadosamente las condiciones establecidas por{' '}
                      <strong>{bootstrap?.schoolConfig?.officialName}</strong> antes de suministrar
                      información personal.
                    </p>
                  </div>

                  {/* Caja 1: Términos y Condiciones */}
                  <div className="space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-800">
                      <FileText className="h-4 w-4 text-blue-700" />
                      Términos y Condiciones de Inscripción
                    </p>
                    <div className="max-h-48 overflow-y-auto whitespace-pre-line rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700">
                      {termsText}
                    </div>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                      <input
                        type="checkbox"
                        checked={termsAccepted}
                        onChange={(e) => {
                          setTermsAccepted(e.target.checked);
                          setErrors((p) => ({ ...p, termsAccepted: '' }));
                        }}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                      <span className="font-semibold text-slate-800">
                        He leído y acepto los Términos y Condiciones del proceso de inscripción de{' '}
                        {bootstrap?.schoolConfig?.officialName ?? 'la institución'}.
                      </span>
                    </label>
                    {errors.termsAccepted && (
                      <p className="text-xs font-semibold text-rose-600">{errors.termsAccepted}</p>
                    )}
                  </div>

                  {/* Caja 2: Política de Tratamiento de Datos (Ley 1581) */}
                  <div className="space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-800">
                      <ShieldCheck className="h-4 w-4 text-emerald-700" />
                      Política de Tratamiento de Datos Personales (Habeas Data · Ley 1581 de 2012)
                    </p>
                    <div className="max-h-48 overflow-y-auto whitespace-pre-line rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700">
                      {habeasDataText}
                    </div>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                      <input
                        type="checkbox"
                        checked={form.habeasDataAccepted}
                        onChange={(e) => {
                          setForm({ ...form, habeasDataAccepted: e.target.checked });
                          setErrors((p) => ({ ...p, habeasDataAccepted: '' }));
                        }}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                      <span className="font-semibold text-slate-800">
                        Autorizo expresamente el tratamiento de datos personales conforme a la Ley
                        1581 de 2012 para fines académicos y administrativos.
                      </span>
                    </label>
                    {errors.habeasDataAccepted && (
                      <p className="text-xs font-semibold text-rose-600">
                        {errors.habeasDataAccepted}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={handlePrev}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Anterior
                    </button>
                    <button
                      type="button"
                      onClick={handleNext}
                      className="inline-flex items-center gap-1.5 rounded-lg px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:opacity-95"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      Aceptar y Continuar
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* ============================================================= */}
              {/* PASO 3: OFERTA ACADÉMICA Y REQUISITOS DEL NIVEL               */}
              {/* ============================================================= */}
              {currentStep === 'OFFER' && offer && (
                <div className="space-y-5">
                  <div>
                    <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                      <Building2 className="h-5 w-5 text-blue-700" />
                      3. Selecciona la Oferta Académica Deseada
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      Elige el año lectivo, sede, jornada y grado al que aspira el estudiante.
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Año Lectivo" required error={errors.desiredAcademicYearId}>
                      <SearchableSelect
                        value={form.desiredAcademicYearId}
                        onValueChange={(val) => {
                          setForm({
                            ...form,
                            desiredAcademicYearId: val,
                            desiredCampusId: '',
                            desiredShiftId: '',
                            desiredGradeLevelId: '',
                          });
                          setErrors((p) => ({ ...p, desiredAcademicYearId: '' }));
                        }}
                        options={[
                          { value: '', label: 'Selecciona año...' },
                          ...offer.academicYears.map((y) => ({
                            value: y.id,
                            label: `${y.yearCode} — ${y.name}`,
                          })),
                        ]}
                      />
                    </FormField>

                    <FormField label="Sede Educativa" required error={errors.desiredCampusId}>
                      <SearchableSelect
                        value={form.desiredCampusId}
                        onValueChange={(val) => {
                          setForm({
                            ...form,
                            desiredCampusId: val,
                            desiredShiftId: '',
                            desiredGradeLevelId: '',
                          });
                          setErrors((p) => ({ ...p, desiredCampusId: '' }));
                        }}
                        options={[
                          { value: '', label: 'Selecciona sede...' },
                          ...availableCampuses.map((c) => ({ value: c.id, label: c.name })),
                        ]}
                      />
                    </FormField>

                    <FormField label="Jornada" required error={errors.desiredShiftId}>
                      <SearchableSelect
                        value={form.desiredShiftId}
                        onValueChange={(val) => {
                          setForm({ ...form, desiredShiftId: val, desiredGradeLevelId: '' });
                          setErrors((p) => ({ ...p, desiredShiftId: '' }));
                        }}
                        options={[
                          { value: '', label: 'Selecciona jornada...' },
                          ...availableShifts.map((s) => ({ value: s.id, label: s.name })),
                        ]}
                      />
                    </FormField>

                    <FormField label="Grado / CLEI" required error={errors.desiredGradeLevelId}>
                      <SearchableSelect
                        value={form.desiredGradeLevelId}
                        onValueChange={(val) => {
                          setForm({ ...form, desiredGradeLevelId: val });
                          setErrors((p) => ({ ...p, desiredGradeLevelId: '' }));
                        }}
                        options={[
                          { value: '', label: 'Selecciona grado...' },
                          ...availableGrades.map((g) => ({ value: g.id, label: g.name })),
                        ]}
                      />
                    </FormField>
                  </div>

                  {selectedOfferCombo?.quotaStatus && (
                    <div
                      className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
                        selectedOfferCombo.quotaStatus === 'AVAILABLE'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : selectedOfferCombo.quotaStatus === 'LOW'
                            ? 'border-amber-200 bg-amber-50 text-amber-900'
                            : isSelectedGradeBlockedFull
                              ? 'border-rose-200 bg-rose-50 text-rose-800'
                              : 'border-amber-300 bg-amber-50 text-amber-950'
                      }`}
                    >
                      {selectedOfferCombo.quotaStatus === 'AVAILABLE' ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          Cupos disponibles para esta sede, jornada y grado.
                        </>
                      ) : selectedOfferCombo.quotaStatus === 'LOW' ? (
                        <>
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          Últimos cupos disponibles para este grado y jornada.
                        </>
                      ) : isSelectedGradeBlockedFull ? (
                        <>
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          Los cupos para este grado están agotados. Elige otra jornada o comunícate
                          con Secretaría.
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          Sin cupos inmediatos — puedes continuar y tu solicitud quedará registrada
                          en <strong>Lista de Espera</strong>.
                        </>
                      )}
                    </div>
                  )}

                  {selectedGradeObj && matchingRequirements && matchingRequirements.items.length > 0 && (
                    <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                        <ClipboardCheck className="h-4 w-4 text-indigo-600" />
                        Requisitos aplicables para {selectedGradeObj.name} ({matchingRequirements.label})
                      </p>
                      <ul className="mt-2 grid gap-1.5 text-xs text-slate-700 sm:grid-cols-2">
                        {matchingRequirements.items.map((it) => (
                          <li key={it.id} className="flex items-start gap-1.5">
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
                            <span>{it.description}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={handlePrev}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Anterior
                    </button>
                    <button
                      type="button"
                      disabled={isSelectedGradeBlockedFull}
                      onClick={handleNext}
                      className="inline-flex items-center gap-1.5 rounded-lg px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      Continuar a Datos Personales
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* ============================================================= */}
              {/* PASO 4: DATOS PERSONALES + PROCEDENCIA + SALUD/PIAR           */}
              {/* ============================================================= */}
              {currentStep === 'PERSONAL' && (
                <div className="space-y-5">
                  <div>
                    <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                      {isGuardianRole ? (
                        <>
                          <Users className="h-5 w-5 text-blue-700" />
                          Datos Personales y Contacto del Acudiente
                        </>
                      ) : (
                        <>
                          <GraduationCap className="h-5 w-5 text-blue-700" />
                          Datos Personales del Estudiante
                        </>
                      )}
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      Digita los nombres exactamente como figuran en el documento de identidad.
                    </p>
                  </div>

                  <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Tipo de Documento" required>
                      <SearchableSelect
                        value={form.documentType}
                        onValueChange={(val) => setForm({ ...form, documentType: val })}
                        options={(isGuardianRole ? GUARDIAN_DOC_TYPES : STUDENT_DOC_TYPES).map(
                          (dt) => ({ value: dt, label: dt }),
                        )}
                      />
                    </FormField>

                    <FormField
                      label="Número de Documento"
                      required
                      error={errors.documentNumber}
                      className="lg:col-span-2"
                    >
                      <input
                        value={form.documentNumber}
                        onChange={(e) => {
                          setForm({ ...form, documentNumber: e.target.value });
                          setErrors((p) => ({ ...p, documentNumber: '' }));
                        }}
                        placeholder="Sin puntos ni espacios"
                        className={fieldInputClass(Boolean(errors.documentNumber))}
                      />
                    </FormField>

                    <FormField label="Primer Nombre" required icon={User} error={errors.firstName}>
                      <input
                        value={form.firstName}
                        onChange={(e) => {
                          setForm({ ...form, firstName: e.target.value });
                          setErrors((p) => ({ ...p, firstName: '' }));
                        }}
                        className={fieldInputClass(Boolean(errors.firstName))}
                      />
                    </FormField>

                    {!isGuardianRole && (
                      <FormField label="Segundo Nombre">
                        <input
                          value={form.middleName}
                          onChange={(e) => setForm({ ...form, middleName: e.target.value })}
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    )}

                    <FormField label="Primer Apellido" required icon={User} error={errors.lastName}>
                      <input
                        value={form.lastName}
                        onChange={(e) => {
                          setForm({ ...form, lastName: e.target.value });
                          setErrors((p) => ({ ...p, lastName: '' }));
                        }}
                        className={fieldInputClass(Boolean(errors.lastName))}
                      />
                    </FormField>

                    {!isGuardianRole && (
                      <>
                        <FormField label="Segundo Apellido">
                          <input
                            value={form.secondLastName}
                            onChange={(e) => setForm({ ...form, secondLastName: e.target.value })}
                            className={fieldInputClass(false)}
                          />
                        </FormField>
                        <FormField label="Fecha de Nacimiento" required error={errors.birthDate}>
                          <input
                            type="date"
                            value={form.birthDate}
                            onChange={(e) => {
                              setForm({ ...form, birthDate: e.target.value });
                              setErrors((p) => ({ ...p, birthDate: '' }));
                            }}
                            className={fieldInputClass(Boolean(errors.birthDate))}
                          />
                        </FormField>
                        <FormField label="Sexo Biológico">
                          <SearchableSelect
                            value={form.biologicalSex}
                            onValueChange={(val) =>
                              setForm({
                                ...form,
                                biologicalSex: val as typeof form.biologicalSex,
                              })
                            }
                            options={[
                              { value: 'UNSPECIFIED', label: 'Sin especificar' },
                              { value: 'F', label: 'Femenino (F)' },
                              { value: 'M', label: 'Masculino (M)' },
                              { value: 'INTERSEX', label: 'Intersexual' },
                            ]}
                          />
                        </FormField>
                      </>
                    )}

                    <FormField
                      label="Correo Electrónico"
                      required
                      icon={Mail}
                      error={errors.email}
                    >
                      <input
                        type="email"
                        value={form.email}
                        onChange={(e) => {
                          setForm({ ...form, email: e.target.value });
                          setErrors((p) => ({ ...p, email: '' }));
                        }}
                        className={fieldInputClass(Boolean(errors.email))}
                      />
                    </FormField>

                    <FormField
                      label="Teléfono / Celular"
                      required={requirePhone}
                      icon={Phone}
                      error={errors.phone}
                    >
                      <input
                        value={form.phone}
                        onChange={(e) => {
                          setForm({ ...form, phone: e.target.value });
                          setErrors((p) => ({ ...p, phone: '' }));
                        }}
                        placeholder="300 000 0000"
                        className={fieldInputClass(Boolean(errors.phone))}
                      />
                    </FormField>

                    <FormField
                      label="Dirección de Residencia"
                      required={requireAddress}
                      icon={MapPin}
                      error={errors.address}
                      className={isGuardianRole ? 'sm:col-span-2 lg:col-span-3' : 'sm:col-span-2'}
                    >
                      <input
                        value={form.address}
                        onChange={(e) => {
                          setForm({ ...form, address: e.target.value });
                          setErrors((p) => ({ ...p, address: '' }));
                        }}
                        placeholder="Calle / Carrera / Barrio / Vereda"
                        className={fieldInputClass(Boolean(errors.address))}
                      />
                    </FormField>

                    {!isGuardianRole && (
                      <FormField label="Zona">
                        <SearchableSelect
                          value={form.residenceZone}
                          onValueChange={(val) =>
                            setForm({ ...form, residenceZone: val as 'URBANA' | 'RURAL' })
                          }
                          options={[
                            { value: 'URBANA', label: 'URBANA' },
                            { value: 'RURAL', label: 'RURAL' },
                          ]}
                        />
                      </FormField>
                    )}
                  </div>

                  {/* Procedencia Académica */}
                  {collectPreviousSchool && (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-800">
                        <School className="h-4 w-4 text-blue-600" />
                        Procedencia Académica ({requirePreviousSchool ? 'Obligatorio' : 'Opcional'})
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <FormField
                          label="Institución Educativa de Procedencia"
                          required={requirePreviousSchool}
                          error={errors.previousSchoolName}
                        >
                          <input
                            value={form.previousSchoolName}
                            onChange={(e) => {
                              setForm({ ...form, previousSchoolName: e.target.value });
                              setErrors((p) => ({ ...p, previousSchoolName: '' }));
                            }}
                            placeholder="Ej. I.E. San José / Primer ingreso"
                            className={fieldInputClass(Boolean(errors.previousSchoolName))}
                          />
                        </FormField>
                        <FormField label="Último Grado Cursado">
                          <input
                            value={form.previousGradeLabel}
                            onChange={(e) =>
                              setForm({ ...form, previousGradeLabel: e.target.value })
                            }
                            placeholder="Ej. Quinto (5°)"
                            className={fieldInputClass(false)}
                          />
                        </FormField>
                      </div>
                    </div>
                  )}

                  {/* Salud básica y apoyo PIAR */}
                  {collectHealthAndSupport && (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-800">
                        <HeartPulse className="h-4 w-4 text-rose-600" />
                        Salud Básica y Apoyo Educativo (Opcional · Ley 1581)
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <FormField label="EPS / Entidad de Salud">
                          <input
                            value={form.epsName}
                            onChange={(e) => setForm({ ...form, epsName: e.target.value })}
                            placeholder="Ej. Nueva EPS, Sura, Sanitas..."
                            className={fieldInputClass(false)}
                          />
                        </FormField>
                        <FormField label="Grupo Sanguíneo y RH">
                          <SearchableSelect
                            value={form.bloodType}
                            onValueChange={(v) => setForm({ ...form, bloodType: v })}
                            options={[
                              { value: '', label: 'Sin especificar' },
                              { value: 'O+', label: 'O+' },
                              { value: 'O-', label: 'O-' },
                              { value: 'A+', label: 'A+' },
                              { value: 'A-', label: 'A-' },
                              { value: 'B+', label: 'B+' },
                              { value: 'B-', label: 'B-' },
                              { value: 'AB+', label: 'AB+' },
                              { value: 'AB-', label: 'AB-' },
                            ]}
                          />
                        </FormField>
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={form.needsEducationalSupport}
                          onChange={(e) =>
                            setForm({ ...form, needsEducationalSupport: e.target.checked })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        Requiere acompañamiento pedagógico especial o PIAR (Decreto 1421)
                      </label>
                      {form.needsEducationalSupport && (
                        <FormField label="Observación orientativa confidencial">
                          <textarea
                            rows={2}
                            maxLength={400}
                            value={form.educationalSupportNote}
                            onChange={(e) =>
                              setForm({ ...form, educationalSupportNote: e.target.value })
                            }
                            className={fieldInputClass(false)}
                          />
                        </FormField>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={handlePrev}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Anterior
                    </button>
                    <button
                      type="button"
                      onClick={handleNext}
                      className="inline-flex items-center gap-1.5 rounded-lg px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:opacity-95"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      Siguiente: {isGuardianRole ? 'Estudiante' : 'Acudiente'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* ============================================================= */}
              {/* PASO 5: ACUDIENTE / ESTUDIANTE + CONFIRMACIÓN Y ENVÍO         */}
              {/* ============================================================= */}
              {currentStep === 'FAMILY' && (
                <form noValidate onSubmit={handleSubmitRegistration} className="space-y-5">
                  <div>
                    <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                      <Users className="h-5 w-5 text-blue-700" />
                      {isGuardianRole
                        ? 'Estudiante a Cargo y Confirmación Final'
                        : 'Acudiente Principal y Confirmación Final'}
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      Completa los datos familiares y verifica tu resumen antes de radicar la
                      solicitud.
                    </p>
                  </div>

                  {!isGuardianRole ? (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/40 p-4">
                      {!requirePrimaryGuardian && (
                        <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                          <input
                            type="checkbox"
                            checked={includeGuardian}
                            onChange={(e) => setIncludeGuardian(e.target.checked)}
                            className="mt-0.5 h-4 w-4"
                          />
                          <span>
                            <strong className="block text-slate-900">
                              Incluir datos del acudiente principal (opcional)
                            </strong>
                            <span className="text-slate-600">
                              Si el acudiente ya existe en el colegio, secretaría actualizará su
                              contacto sin duplicar registros.
                            </span>
                          </span>
                        </label>
                      )}

                      {(requirePrimaryGuardian || includeGuardian) && (
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          <FormField label="Tipo Documento">
                            <SearchableSelect
                              value={guardianForm.documentType}
                              onValueChange={(val) =>
                                setGuardianForm({ ...guardianForm, documentType: val })
                              }
                              options={GUARDIAN_DOC_TYPES.map((dt) => ({ value: dt, label: dt }))}
                            />
                          </FormField>
                          <FormField
                            label="Documento del Acudiente"
                            required
                            error={errors.guardianDoc}
                          >
                            <input
                              value={guardianForm.documentNumber}
                              onChange={(e) => {
                                setGuardianForm({ ...guardianForm, documentNumber: e.target.value });
                                setErrors((p) => ({ ...p, guardianDoc: '' }));
                              }}
                              className={fieldInputClass(Boolean(errors.guardianDoc))}
                            />
                          </FormField>
                          <FormField label="Parentesco">
                            <SearchableSelect
                              value={guardianForm.relationship}
                              onValueChange={(val) =>
                                setGuardianForm({ ...guardianForm, relationship: val })
                              }
                              options={RELATIONSHIPS.map((rel) => ({ value: rel, label: rel }))}
                            />
                          </FormField>
                          <FormField label="Nombres" required error={errors.guardianName}>
                            <input
                              value={guardianForm.firstName}
                              onChange={(e) => {
                                setGuardianForm({ ...guardianForm, firstName: e.target.value });
                                setErrors((p) => ({ ...p, guardianName: '' }));
                              }}
                              className={fieldInputClass(Boolean(errors.guardianName))}
                            />
                          </FormField>
                          <FormField label="Apellidos" required>
                            <input
                              value={guardianForm.lastName}
                              onChange={(e) =>
                                setGuardianForm({ ...guardianForm, lastName: e.target.value })
                              }
                              className={fieldInputClass(false)}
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
                          <FormField label="Correo del Acudiente">
                            <input
                              type="email"
                              value={guardianForm.email}
                              onChange={(e) =>
                                setGuardianForm({ ...guardianForm, email: e.target.value })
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
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/40 p-4">
                      <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                        <input
                          type="checkbox"
                          checked={includeStudent}
                          onChange={(e) => setIncludeStudent(e.target.checked)}
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          <strong className="block text-slate-900">
                            Vincular o inscribir a mi estudiante a cargo
                          </strong>
                        </span>
                      </label>
                      {includeStudent && (
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          <FormField label="Tipo Documento">
                            <SearchableSelect
                              value={studentForm.documentType}
                              onValueChange={(val) =>
                                setStudentForm({ ...studentForm, documentType: val })
                              }
                              options={STUDENT_DOC_TYPES.map((dt) => ({ value: dt, label: dt }))}
                            />
                          </FormField>
                          <FormField
                            label="Documento del Estudiante"
                            required
                            error={errors.studentDoc}
                          >
                            <input
                              value={studentForm.documentNumber}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, documentNumber: e.target.value })
                              }
                              className={fieldInputClass(Boolean(errors.studentDoc))}
                            />
                          </FormField>
                          <FormField label="Parentesco">
                            <SearchableSelect
                              value={studentForm.relationship}
                              onValueChange={(val) =>
                                setStudentForm({ ...studentForm, relationship: val })
                              }
                              options={RELATIONSHIPS.map((rel) => ({ value: rel, label: rel }))}
                            />
                          </FormField>
                          <FormField label="Primer Nombre" required error={errors.studentName}>
                            <input
                              value={studentForm.firstName}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, firstName: e.target.value })
                              }
                              className={fieldInputClass(Boolean(errors.studentName))}
                            />
                          </FormField>
                          <FormField label="Primer Apellido" required>
                            <input
                              value={studentForm.lastName}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, lastName: e.target.value })
                              }
                              className={fieldInputClass(false)}
                            />
                          </FormField>
                          <FormField
                            label="Fecha de Nacimiento"
                            required
                            error={errors.studentBirthDate}
                          >
                            <input
                              type="date"
                              value={studentForm.birthDate}
                              onChange={(e) =>
                                setStudentForm({ ...studentForm, birthDate: e.target.value })
                              }
                              className={fieldInputClass(Boolean(errors.studentBirthDate))}
                            />
                          </FormField>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Resumen previo al envío */}
                  <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 text-xs">
                    <p className="font-bold text-blue-950">Resumen de tu solicitud</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <p className="text-slate-700">
                        Solicitante:{' '}
                        <strong>
                          {form.firstName} {form.lastName}
                        </strong>{' '}
                        ({form.documentType} {form.documentNumber})
                      </p>
                      <p className="text-slate-700">
                        Correo: <strong>{form.email}</strong>
                      </p>
                      {hasOfferStep && selectedGradeObj && (
                        <p className="text-slate-700 sm:col-span-2">
                          Oferta:{' '}
                          <strong>
                            {offer?.academicYears.find((y) => y.id === form.desiredAcademicYearId)
                              ?.name ?? ''}{' '}
                            · {availableCampuses.find((c) => c.id === form.desiredCampusId)?.name ?? ''}{' '}
                            · {availableShifts.find((s) => s.id === form.desiredShiftId)?.name ?? ''}{' '}
                            · {selectedGradeObj.name}
                          </strong>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Honeypot anti-bots */}
                  <input
                    type="text"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    value={form.websiteHoneypot}
                    onChange={(e) => setForm({ ...form, websiteHoneypot: e.target.value })}
                    className="hidden"
                    aria-hidden="true"
                  />

                  <div className="flex items-center justify-between border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={handlePrev}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Anterior
                    </button>
                    <button
                      disabled={busy}
                      type="submit"
                      className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <UserPlus className="h-4 w-4" />
                      )}
                      {busy
                        ? 'Radicando solicitud...'
                        : hasOfferStep
                          ? 'Radicar Inscripción'
                          : 'Enviar Registro'}
                    </button>
                  </div>
                </form>
              )}

              {/* ============================================================= */}
              {/* PASO 6: VERIFICACIÓN OTP (SI APLICA) Y COMPROBANTE PDF        */}
              {/* ============================================================= */}
              {currentStep === 'RECEIPT' && receiptPhase === 'OTP' && (
                <form noValidate onSubmit={handleVerifyOtp} className="space-y-5">
                  <div>
                    <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                      <ShieldCheck className="h-5 w-5 text-blue-700" />
                      Confirma tu Correo Electrónico (Código OTP)
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">{doneMsg}</p>
                  </div>

                  {radicadoCode && (
                    <p className="text-xs text-slate-600">
                      Radicado preliminar:{' '}
                      <strong className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-900">
                        {radicadoCode}
                      </strong>
                    </p>
                  )}

                  {devOtp && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 font-mono text-xs text-amber-900">
                      [DEV OTP]: <strong>{devOtp}</strong>
                    </p>
                  )}

                  <FormField
                    label="Código OTP de 6 dígitos enviado a tu correo"
                    required
                    icon={ShieldCheck}
                    error={errors.code}
                  >
                    <input
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => {
                        setOtpCode(e.target.value);
                        setErrors({});
                      }}
                      placeholder="000000"
                      className={`${fieldInputClass(Boolean(errors.code))} text-center font-mono text-lg tracking-widest`}
                    />
                  </FormField>

                  <button
                    disabled={busy}
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    {busy ? 'Verificando código...' : 'Confirmar y Generar Comprobante'}
                  </button>
                </form>
              )}

              {currentStep === 'RECEIPT' && receiptPhase === 'DONE' && (
                <div className="space-y-5">
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-6 text-center">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <h2 className="text-lg font-extrabold text-emerald-950">
                      ¡Proceso Radicado Exitosamente!
                    </h2>
                    <p className="mt-1 text-sm text-emerald-900">{doneMsg}</p>

                    {radicadoCode && (
                      <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-white px-5 py-2.5 shadow-xs">
                        <span className="text-xs font-semibold text-slate-500">
                          Radicado oficial:
                        </span>
                        <span className="font-mono text-base font-extrabold text-slate-900">
                          {radicadoCode}
                        </span>
                        {doneWaitlisted && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                            Lista de Espera
                          </span>
                        )}
                      </div>
                    )}

                    {/* Botón prominente de descarga PDF */}
                    {submittedRequestId && receiptToken && (
                      <div className="mt-5">
                        <button
                          type="button"
                          disabled={downloadingPdf}
                          onClick={() => void handleDownloadReceiptPdf()}
                          className="inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-white shadow-md transition hover:opacity-95 disabled:opacity-60"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          {downloadingPdf ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Download className="h-4 w-4" />
                          )}
                          {downloadingPdf
                            ? 'Generando Comprobante PDF...'
                            : 'Descargar Comprobante de Inscripción (PDF)'}
                        </button>
                      </div>
                    )}
                  </div>

                  {doneInstructions && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950">
                      <p className="font-bold">Siguientes pasos e instrucciones institucionales:</p>
                      <p className="mt-1 whitespace-pre-line leading-relaxed">{doneInstructions}</p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    <Link
                      href="/"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Volver al Portal Institucional
                    </Link>
                    <Link
                      href="/login"
                      className="inline-flex items-center gap-1.5 rounded-lg px-5 py-2 text-xs font-bold text-white"
                      style={{ backgroundColor: 'var(--brand-accent)' }}
                    >
                      Ir a Iniciar Sesión
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </PublicShell>
  );
}
