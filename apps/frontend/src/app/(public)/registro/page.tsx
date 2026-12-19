'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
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

  // Filtros en cascada sobre offerCombinations (solo estructura no sensible)
  const availableCampuses = useMemo(() => {
    if (!offer) return [];
    if (!form.desiredAcademicYearId || offer.offerCombinations.length === 0) return offer.campuses;
    const validIds = new Set(
      offer.offerCombinations
        .filter((c) => c.academicYearId === form.desiredAcademicYearId)
        .map((c) => c.campusId),
    );
    return offer.campuses.filter((c) => validIds.has(c.id));
  }, [offer, form.desiredAcademicYearId]);

  const availableShifts = useMemo(() => {
    if (!offer) return [];
    const base = !form.desiredCampusId
      ? offer.shifts
      : offer.shifts.filter((s) =>
          offer.offerCombinations.some(
            (c) =>
              (!form.desiredAcademicYearId || c.academicYearId === form.desiredAcademicYearId) &&
              c.campusId === form.desiredCampusId &&
              c.shiftId === s.id,
          ),
        );
    return [...base].sort(compareSimatShifts);
  }, [offer, form.desiredAcademicYearId, form.desiredCampusId]);

  const availableGrades = useMemo(() => {
    if (!offer) return [];
    const base =
      !form.desiredCampusId || !form.desiredShiftId
        ? offer.grades
        : offer.grades.filter((g) =>
            offer.offerCombinations.some(
              (c) =>
                (!form.desiredAcademicYearId || c.academicYearId === form.desiredAcademicYearId) &&
                c.campusId === form.desiredCampusId &&
                c.shiftId === form.desiredShiftId &&
                c.gradeLevelId === g.id,
            ),
          );
    return [...base].sort(compareSimatGrades);
  }, [offer, form.desiredAcademicYearId, form.desiredCampusId, form.desiredShiftId]);

  if (isLoading) {
    return <div className="p-10 text-center text-sm text-slate-500">Cargando...</div>;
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
    if (!isGuardianRole && includeGuardian) {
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
        guardianData:
          !isGuardianRole && includeGuardian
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
        devOtpPreview?: string;
      }>('/api/public/register', {
        method: 'POST',
        body: payload,
      });

      if (res.approvalMode === 'EMAIL_OTP_AUTO') {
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
      const res = await apiFetch<{ message: string }>('/api/public/register/verify-otp', {
        method: 'POST',
        body: { email: form.email, code: otpCode },
      });
      setStep('DONE');
      setDoneMsg(res.message);
      toast.success('Cuenta activada', res.message);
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
            {offer?.admissionsEnabled
              ? 'Inscripción y Registro Público'
              : 'Registro Público Institucional'}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Ingresa los datos básicos de identificación. Por protección de datos (Ley 1581), la
            verificación con registros previos del colegio se realiza internamente al aprobar tu
            solicitud.
          </p>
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

                <FormField label="Teléfono / Celular" icon={Phone}>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="300 000 0000"
                    className={fieldInputClass(false)}
                  />
                </FormField>

                <FormField
                  label="Dirección de Residencia"
                  icon={MapPin}
                  className={isGuardianRole ? 'sm:col-span-2 lg:col-span-3' : 'sm:col-span-2'}
                >
                  <input
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="Calle / Carrera / Barrio / Vereda"
                    className={fieldInputClass(false)}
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

            {/* 3A. Si es ASPIRANT / STUDENT: bloque opcional de Acudiente */}
            {!isGuardianRole && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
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

                {includeGuardian && (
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

                    <FormField label="Grado / CLEI">
                      <SearchableSelect
                        value={form.desiredGradeLevelId}
                        onChange={(e) =>
                          setForm({ ...form, desiredGradeLevelId: e.target.value })
                        }
                        className={fieldInputClass(false)}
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
                </div>
              )}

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
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <UserPlus className="h-4 w-4" />
              {busy ? 'Enviando solicitud...' : 'Enviar Solicitud de Registro'}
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
              {busy ? 'Verificando...' : 'Activar Cuenta'}
            </button>
          </form>
        )}

        {step === 'DONE' && (
          <div className="mt-6 space-y-4">
            <p className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{doneMsg}</p>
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
