'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  GraduationCap,
  HeartPulse,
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
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { SearchableSelect } from '@/components/ui/searchable-select';

const ROLE_NAMES: Record<string, { label: string; desc: string }> = {
  ASPIRANT: {
    label: 'Aspirante / Inscripción de Estudiante',
    desc: 'Datos básicos del documento de identidad, sede/grado deseado y acudiente opcional.',
  },
  STUDENT: {
    label: 'Estudiante',
    desc: 'Registro de cuenta de estudiante con datos básicos de identificación.',
  },
  GUARDIAN: {
    label: 'Acudiente / Padre de Familia',
    desc: 'Datos básicos de contacto, residencia y estudiante a cargo.',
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

export default function PublicRegisterPage() {
  const toast = useToast();
  const { bootstrap, isLoading } = useBrand();

  const [offer, setOffer] = useState<PublicOfferData | null>(null);
  const [requestedRoleCode, setRequestedRoleCode] = useState<string>('ASPIRANT');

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

  // Bloque opcional de acudiente cuando se registra un ASPIRANT / STUDENT
  const [includeGuardian, setIncludeGuardian] = useState(false);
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

  // Bloque opcional de estudiante a cargo cuando se registra un GUARDIAN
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

  const [step, setStep] = useState<'FORM' | 'OTP' | 'DONE'>('FORM');
  const [otpCode, setOtpCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState('');
  const [radicadoCode, setRadicadoCode] = useState<string | null>(null);
  const [doneWaitlisted, setDoneWaitlisted] = useState(false);
  const [doneInstructions, setDoneInstructions] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  const access = bootstrap?.accessConfig;
  const allowedRoles = useMemo(
    () => access?.allowedSelfRegisterRoles ?? [],
    [access?.allowedSelfRegisterRoles],
  );

  useEffect(() => {
    if (allowedRoles.length > 0 && !allowedRoles.includes(requestedRoleCode)) {
      const first = allowedRoles[0];
      setRequestedRoleCode(first);
      setForm((prev) => ({
        ...prev,
        documentType: first === 'GUARDIAN' ? 'CC' : 'TI',
      }));
    }
  }, [allowedRoles, requestedRoleCode]);

  useEffect(() => {
    if (!access?.allowPublicRegistration) return;
    let cancelled = false;
    apiFetch<PublicOfferData>('/api/public/offer')
      .then((data) => {
        if (cancelled) return;
        setOffer(data);
        const defaultYear =
          data.academicYears.find((y) => y.isCurrent) ?? data.academicYears[0];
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
        // Silencioso: si no hay oferta pública disponible, el registro básico continúa funcionando
      });
    return () => {
      cancelled = true;
    };
  }, [access?.allowPublicRegistration]);

  const effectiveRole = allowedRoles.includes(requestedRoleCode)
    ? requestedRoleCode
    : allowedRoles[0] || 'ASPIRANT';
  const isGuardianRole = effectiveRole === 'GUARDIAN';

  // Filtros dependientes en cascada sobre offerCombinations (Año => Sede => Jornada => Grado)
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

  const admCfg = offer?.admissionsConfig;
  const admWindow = offer?.window;
  const requirePrimaryGuardian = Boolean(
    offer?.admissionsEnabled && admCfg?.requirePrimaryGuardian,
  );
  const requirePhone = Boolean(offer?.admissionsEnabled && admCfg?.requirePhone);
  const requireAddress = Boolean(offer?.admissionsEnabled && admCfg?.requireAddress);
  const collectPreviousSchool = Boolean(
    !offer?.admissionsEnabled ? false : admCfg?.collectPreviousSchool ?? true,
  );
  const requirePreviousSchool = Boolean(
    collectPreviousSchool && admCfg?.requirePreviousSchool,
  );
  const collectHealthAndSupport = Boolean(
    offer?.admissionsEnabled && admCfg?.collectHealthAndSupportInfo,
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

  if (isLoading) {
    return <div className="p-10 text-center text-sm text-slate-500">Cargando...</div>;
  }

  if (offer?.admissionsEnabled && admWindow && !admWindow.isOpen && step === 'FORM') {
    const fmtDateTime = (iso: string | null) => {
      if (!iso) return null;
      const d = new Date(iso);
      return Number.isNaN(d.getTime())
        ? null
        : d.toLocaleString('es-CO', {
            day: '2-digit',
            month: 'long',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });
    };
    const openLabel = fmtDateTime(admWindow.opensAt);
    const closeLabel = fmtDateTime(admWindow.closesAt);

    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <CalendarClock className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {admWindow.status === 'NOT_OPEN_YET'
              ? 'Inscripciones Próximamente'
              : 'Inscripciones en Línea Cerradas'}
          </h1>
          <p className="mt-3 text-sm text-slate-600">
            {admWindow.reasonMessage ||
              'El proceso de inscripciones en línea no se encuentra habilitado en este momento.'}
          </p>
          {(openLabel || closeLabel) && (
            <div className="mt-4 space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              {openLabel && (
                <p>
                  <strong>Apertura:</strong> {openLabel}
                </p>
              )}
              {closeLabel && (
                <p>
                  <strong>Cierre:</strong> {closeLabel}
                </p>
              )}
            </div>
          )}
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href="/"
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              Volver al Portal
            </Link>
            <Link
              href="/login"
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Iniciar Sesión
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!access?.allowPublicRegistration) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">Registro Público Cerrado</h1>
          <p className="mt-3 text-sm text-slate-600">
            {bootstrap?.schoolConfig?.officialName ?? 'Esta institución'} opera actualmente en modo
            cerrado. Tu cuenta debe ser creada previamente por administración o secretaría académica.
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
              Volver al Portal
            </Link>
          </div>
        </div>
      </main>
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};

    if (form.documentNumber.trim().length < 4) {
      errs.documentNumber = 'El número de documento debe tener al menos 4 caracteres.';
    }
    if (form.firstName.trim().length < 2) errs.firstName = 'Primer nombre obligatorio.';
    if (form.lastName.trim().length < 2) errs.lastName = 'Primer apellido obligatorio.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errs.email = 'Ingresa un correo electrónico válido.';
    }
    if (!isGuardianRole && !form.birthDate) {
      errs.birthDate = 'La fecha de nacimiento es obligatoria para estudiantes.';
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
    if (isSelectedGradeBlockedFull) {
      errs.desiredGradeLevelId = 'Los cupos para este grado se encuentran agotados.';
    }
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
    if (access?.requireHabeasDataConsent && !form.habeasDataAccepted) {
      errs.habeasDataAccepted = 'Debes aceptar la política de datos personales (Ley 1581).';
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los campos marcados', 'Completa la información obligatoria.');
      return;
    }

    setErrors({});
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
        approvalMode: string;
        status: string;
        message: string;
        radicadoCode?: string | null;
        waitlisted?: boolean;
        postSubmitInstructions?: string | null;
        devOtpPreview?: string;
      }>('/api/public/register', {
        method: 'POST',
        body: payload,
      });

      setRadicadoCode(res.radicadoCode ?? null);
      setDoneWaitlisted(Boolean(res.waitlisted));
      setDoneInstructions(res.postSubmitInstructions ?? null);

      if (res.status === 'PENDING_OTP_VERIFICATION') {
        setStep('OTP');
        setDevOtp(res.devOtpPreview ?? null);
        toast.success('Código OTP enviado', res.message);
      } else {
        setStep('DONE');
        setDoneMsg(res.message);
        toast.success('Solicitud registrada', res.message);
      }
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('Error al registrar', err instanceof Error ? err.message : '');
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
        body: { email: form.email, code: otpCode },
      });
      if (res.radicadoCode) setRadicadoCode(res.radicadoCode);
      if (res.postSubmitInstructions) setDoneInstructions(res.postSubmitInstructions);
      setStep('DONE');
      setDoneMsg(res.message);
      toast.success('Correo verificado', res.message);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('OTP inválido', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-4 py-10 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="border-b border-slate-100 pb-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {bootstrap?.schoolConfig?.officialName}
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            {admCfg?.welcomeTitle ||
              (offer?.admissionsEnabled
                ? 'Inscripción y Registro Público'
                : 'Registro Público Institucional')}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            {admCfg?.welcomeMessage ||
              'Ingresa los datos básicos de identificación. Por protección de datos (Ley 1581), la verificación con registros previos del colegio se realiza internamente al aprobar tu solicitud.'}
          </p>
          {admWindow?.closesAt && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-[11px] font-semibold text-blue-800">
              <CalendarClock className="h-3.5 w-3.5" />
              Inscripciones abiertas hasta{' '}
              {new Date(admWindow.closesAt).toLocaleString('es-CO', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          )}
        </div>

        {step === 'FORM' && (
          <form noValidate onSubmit={handleSubmit} className="mt-6 space-y-6">
            {/* 1. Selección de Perfil */}
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                1. ¿Cómo deseas registrarte?
              </p>
              <div className="grid gap-2.5 sm:grid-cols-3">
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
                        setErrors({});
                      }}
                      className={`rounded-xl border p-3 text-left text-xs transition ${
                        active
                          ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <p className="font-bold text-slate-900">{meta.label}</p>
                      <p className="mt-0.5 text-[11px] text-slate-600">{meta.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Datos básicos del solicitante */}
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-800">
                {isGuardianRole ? (
                  <>
                    <Users className="h-4 w-4 text-blue-600" />
                    2. Datos Básicos y Contacto del Acudiente
                  </>
                ) : (
                  <>
                    <GraduationCap className="h-4 w-4 text-blue-600" />
                    2. Datos Básicos del Estudiante (Documento de Identidad)
                  </>
                )}
              </p>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <FormField label="Tipo de Documento" required>
                  <SearchableSelect
                    value={form.documentType}
                    onChange={(e) => setForm({ ...form, documentType: e.target.value })}
                    className={fieldInputClass(false)}
                  >
                    {(isGuardianRole ? GUARDIAN_DOC_TYPES : STUDENT_DOC_TYPES).map((dt) => (
                      <option key={dt} value={dt}>
                        {dt}
                      </option>
                    ))}
                  </SearchableSelect>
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
                    <FormField
                      label="Fecha de Nacimiento"
                      required
                      error={errors.birthDate}
                    >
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
                        onChange={(e) =>
                          setForm({
                            ...form,
                            biologicalSex: e.target.value as typeof form.biologicalSex,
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
                  </>
                )}

                <FormField
                  label="Correo electrónico (acceso a plataforma)"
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
                      onChange={(e) =>
                        setForm({ ...form, residenceZone: e.target.value as 'URBANA' | 'RURAL' })
                      }
                      className={fieldInputClass(false)}
                    >
                      <option value="URBANA">URBANA</option>
                      <option value="RURAL">RURAL</option>
                    </SearchableSelect>
                  </FormField>
                )}
              </div>
            </div>

            {/* 3A. Si es ASPIRANT / STUDENT: bloque de Acudiente (obligatorio u opcional según colegio) */}
            {!isGuardianRole && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                {requirePrimaryGuardian ? (
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-800">
                    <Users className="h-4 w-4 text-blue-600" />
                    Datos del Acudiente Principal (Obligatorio)
                  </p>
                ) : (
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                    <input
                      type="checkbox"
                      checked={includeGuardian}
                      onChange={(e) => setIncludeGuardian(e.target.checked)}
                      className="mt-0.5 h-4 w-4"
                    />
                    <span>
                      <strong className="block text-slate-900">
                        Registrar datos básicos de un acudiente (opcional)
                      </strong>
                      <span className="text-slate-600">
                        Si el acudiente ya existe en el colegio, secretaría actualizará su dirección y
                        teléfono al aprobar sin duplicar registros.
                      </span>
                    </span>
                  </label>
                )}

                {(requirePrimaryGuardian || includeGuardian) && (
                  <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Tipo Documento">
                      <SearchableSelect
                        value={guardianForm.documentType}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, documentType: e.target.value })
                        }
                        className={fieldInputClass(false)}
                      >
                        {GUARDIAN_DOC_TYPES.map((dt) => (
                          <option key={dt} value={dt}>
                            {dt}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                    <FormField
                      label="Documento del Acudiente"
                      required
                      error={errors.guardianDoc}
                    >
                      <input
                        value={guardianForm.documentNumber}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, documentNumber: e.target.value })
                        }
                        className={fieldInputClass(Boolean(errors.guardianDoc))}
                      />
                    </FormField>
                    <FormField label="Parentesco">
                      <SearchableSelect
                        value={guardianForm.relationship}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, relationship: e.target.value })
                        }
                        className={fieldInputClass(false)}
                      >
                        {RELATIONSHIPS.map((rel) => (
                          <option key={rel} value={rel}>
                            {rel}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                    <FormField label="Nombres" required error={errors.guardianName}>
                      <input
                        value={guardianForm.firstName}
                        onChange={(e) =>
                          setGuardianForm({ ...guardianForm, firstName: e.target.value })
                        }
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
                    <label className="flex items-center gap-2 text-xs font-semibold text-amber-900 sm:col-span-2 lg:col-span-3">
                      <input
                        type="checkbox"
                        checked={guardianForm.isPrimaryGuardian}
                        onChange={(e) =>
                          setGuardianForm({
                            ...guardianForm,
                            isPrimaryGuardian: e.target.checked,
                          })
                        }
                      />
                      Indicar como acudiente principal del estudiante
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* 3B. Si es GUARDIAN: bloque opcional de Estudiante a cargo */}
            {isGuardianRole && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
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
                    <span className="text-slate-600">
                      Ingresa los datos básicos del documento de identidad del estudiante y tu
                      parentesco.
                    </span>
                  </span>
                </label>

                {includeStudent && (
                  <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Tipo Documento">
                      <SearchableSelect
                        value={studentForm.documentType}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, documentType: e.target.value })
                        }
                        className={fieldInputClass(false)}
                      >
                        {STUDENT_DOC_TYPES.map((dt) => (
                          <option key={dt} value={dt}>
                            {dt}
                          </option>
                        ))}
                      </SearchableSelect>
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
                    <FormField label="Tu Parentesco">
                      <SearchableSelect
                        value={studentForm.relationship}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, relationship: e.target.value })
                        }
                        className={fieldInputClass(false)}
                      >
                        {RELATIONSHIPS.map((rel) => (
                          <option key={rel} value={rel}>
                            {rel}
                          </option>
                        ))}
                      </SearchableSelect>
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
                    <FormField label="Segundo Nombre">
                      <input
                        value={studentForm.middleName}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, middleName: e.target.value })
                        }
                        className={fieldInputClass(false)}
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
                    <FormField label="Segundo Apellido">
                      <input
                        value={studentForm.secondLastName}
                        onChange={(e) =>
                          setStudentForm({ ...studentForm, secondLastName: e.target.value })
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
                    <label className="flex items-center gap-2 text-xs font-semibold text-amber-900 sm:col-span-2 lg:col-span-3">
                      <input
                        type="checkbox"
                        checked={studentForm.isPrimaryGuardian}
                        onChange={(e) =>
                          setStudentForm({
                            ...studentForm,
                            isPrimaryGuardian: e.target.checked,
                          })
                        }
                      />
                      Soy el acudiente principal del estudiante
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* 4. Oferta Académica Deseada (solo si admissions está habilitado y hay años abiertos) */}
            {offer?.available &&
              offer.admissionsEnabled &&
              offer.academicYears.length > 0 &&
              (!isGuardianRole || includeStudent) && (
                <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-950">
                    <Building2 className="h-4 w-4 text-indigo-600" />
                    Oferta Académica Deseada (para pre-inscripción)
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <FormField label="Año Lectivo">
                      <SearchableSelect
                        value={form.desiredAcademicYearId}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            desiredAcademicYearId: e.target.value,
                            desiredCampusId: '',
                            desiredShiftId: '',
                            desiredGradeLevelId: '',
                          })
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="">Selecciona año...</option>
                        {offer.academicYears.map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.yearCode} — {y.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Sede Educativa">
                      <SearchableSelect
                        value={form.desiredCampusId}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            desiredCampusId: e.target.value,
                            desiredShiftId: '',
                            desiredGradeLevelId: '',
                          })
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="">Selecciona sede...</option>
                        {availableCampuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Jornada">
                      <SearchableSelect
                        value={form.desiredShiftId}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            desiredShiftId: e.target.value,
                            desiredGradeLevelId: '',
                          })
                        }
                        className={fieldInputClass(false)}
                      >
                        <option value="">Selecciona jornada...</option>
                        {availableShifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>

                    <FormField label="Grado / CLEI" error={errors.desiredGradeLevelId}>
                      <SearchableSelect
                        value={form.desiredGradeLevelId}
                        onChange={(e) => {
                          setForm({ ...form, desiredGradeLevelId: e.target.value });
                          setErrors((p) => ({ ...p, desiredGradeLevelId: '' }));
                        }}
                        className={fieldInputClass(Boolean(errors.desiredGradeLevelId))}
                      >
                        <option value="">Selecciona grado...</option>
                        {availableGrades.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                  </div>

                  {selectedOfferCombo?.quotaStatus && (
                    <div
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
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
                          Cupos disponibles para esta selección.
                        </>
                      ) : selectedOfferCombo.quotaStatus === 'LOW' ? (
                        <>
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          Últimos cupos disponibles para este grado y jornada.
                        </>
                      ) : isSelectedGradeBlockedFull ? (
                        <>
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          Los cupos para este grado se encuentran agotados. Elige otra jornada o
                          comunícate con Secretaría.
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          Sin cupos inmediatos — puedes enviar tu solicitud y quedará registrada en{' '}
                          <strong>Lista de Espera</strong>.
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

            {/* 5. Colegio de procedencia (configurable por la institución) */}
            {collectPreviousSchool && (!isGuardianRole || includeStudent) && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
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
                      onChange={(e) => setForm({ ...form, previousGradeLabel: e.target.value })}
                      placeholder="Ej. Quinto (5°)"
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                </div>
              </div>
            )}

            {/* 6. Salud básica y apoyo educativo (opcional si el colegio lo activó) */}
            {collectHealthAndSupport && (!isGuardianRole || includeStudent) && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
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
                  El estudiante requiere acompañamiento pedagógico especial o PIAR (Decreto 1421)
                </label>
                {form.needsEducationalSupport && (
                  <FormField label="Observación orientativa (tratada de forma confidencial)">
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={form.educationalSupportNote}
                      onChange={(e) =>
                        setForm({ ...form, educationalSupportNote: e.target.value })
                      }
                      placeholder="Indica brevemente qué acompañamiento necesita para que Orientación Escolar lo conozca."
                      className={fieldInputClass(false)}
                    />
                  </FormField>
                )}
              </div>
            )}

            {/* Campo honeypot oculto anti-bots */}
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

            {/* Ley 1581 */}
            <div>
              <label className="flex items-start gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={form.habeasDataAccepted}
                  onChange={(e) => {
                    setForm({ ...form, habeasDataAccepted: e.target.checked });
                    setErrors((p) => ({ ...p, habeasDataAccepted: '' }));
                  }}
                  className="mt-0.5"
                />
                <span>
                  Acepto la política de tratamiento de datos personales (Ley 1581 de 2012) y
                  autorizo a la institución a validar y actualizar estos datos para fines
                  académicos.
                </span>
              </label>
              {errors.habeasDataAccepted && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  {errors.habeasDataAccepted}
                </p>
              )}
            </div>

            <button
              disabled={busy || isSelectedGradeBlockedFull}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <UserPlus className="h-4 w-4" />
              {busy
                ? 'Enviando solicitud...'
                : offer?.admissionsEnabled
                  ? 'Enviar Inscripción en Línea'
                  : 'Enviar Solicitud de Registro'}
            </button>
          </form>
        )}

        {step === 'OTP' && (
          <form noValidate onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
            {devOtp && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-xs text-amber-900">
                [DEV OTP]: <strong>{devOtp}</strong>
              </p>
            )}
            <FormField
              label="Código OTP de 6 dígitos"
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
                className={`${fieldInputClass(Boolean(errors.code))} text-center font-mono text-lg tracking-widest`}
              />
            </FormField>
            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <CheckCircle2 className="h-4 w-4" />
              {busy ? 'Verificando...' : 'Confirmar Código OTP'}
            </button>
          </form>
        )}

        {step === 'DONE' && (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="font-semibold">{doneMsg}</p>
              {radicadoCode && (
                <p className="mt-2 text-xs">
                  Número de radicado:{' '}
                  <strong className="rounded bg-white px-2 py-0.5 font-mono text-emerald-950 ring-1 ring-emerald-200">
                    {radicadoCode}
                  </strong>
                  {doneWaitlisted && (
                    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                      Lista de Espera
                    </span>
                  )}
                </p>
              )}
            </div>
            {doneInstructions && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950">
                <p className="font-bold">Instrucciones de la institución:</p>
                <p className="mt-1 whitespace-pre-line">{doneInstructions}</p>
              </div>
            )}
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              Ir a Iniciar Sesión
            </Link>
          </div>
        )}

        <div className="mt-6 text-center text-xs text-slate-500">
          <Link href="/" className="inline-flex items-center gap-1 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al portal institucional
          </Link>
        </div>
      </div>
    </main>
  );
}
