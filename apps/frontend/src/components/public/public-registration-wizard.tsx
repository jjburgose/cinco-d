'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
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
  FileSearch,
  FileText,
  GraduationCap,
  HeartPulse,
  Home,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MailCheck,
  MapPin,
  Phone,
  Plus,
  School,
  Send,
  ShieldCheck,
  User,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { compareSimatGrades, compareSimatShifts } from '@cincod/shared-validation';
import type { PublicOfferData } from '@/components/admin/academic/types';
import { useBrand } from '@/components/branding/brand-provider';
import { buildPublicRegistrationTour } from '@/components/help-tour/tours/public-tours';
import { PublicShell } from '@/components/landing/public-shell';
import {
  MyInscriptionsPanel,
  type GuardianProfilePrefill,
  type MyInscriptionItem,
} from '@/components/public/my-inscriptions-panel';
import { RadicadoLookupCard } from '@/components/public/radicado-lookup-card';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiDownloadBlob, apiFetch } from '@/lib/api';
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';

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

const RELATIONSHIP_LABELS: Record<string, string> = {
  MADRE: 'Madre',
  PADRE: 'Padre',
  ABUELO: 'Abuelo(a)',
  TIO: 'Tío(a)',
  HERMANO: 'Hermano(a)',
  ACUDIENTE_LEGAL: 'Acudiente legal',
  OTRO: 'Otro',
};

const DEFAULT_TERMS_FALLBACK = `1. La radicación de esta solicitud en línea corresponde al inicio del proceso de inscripción o registro y NO constituye matrícula definitiva hasta la verificación documental en Secretaría Académica.
2. El acudiente declara que los datos de identificación, contacto y procedencia académica del estudiante suministrados son verídicos y coinciden con los documentos legales vigentes.
3. La asignación definitiva de sede, jornada y grupo se realiza conforme a la disponibilidad de cupos y lineamientos institucionales vigentes.
4. La cuenta creada pertenece al acudiente titular y podrá usarse para consultar el estado de sus solicitudes, inscribir a más de un estudiante y acceder al Portal Familias una vez aprobada la matrícula.`;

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

type WizardStepKey = 'START' | 'TERMS' | 'ACCOUNT' | 'OFFER' | 'STUDENT' | 'GUARDIAN' | 'RECEIPT';

interface PublicRegistrationWizardProps {
  mode: 'INSCRIPTION' | 'REGISTRATION';
}

export function PublicRegistrationWizard({ mode }: PublicRegistrationWizardProps) {
  const toast = useToast();
  const { bootstrap, isLoading } = useBrand();
  const { tenantToken, tenantUser, setTenantSession, clearTenantSession } = useAuthStore();

  const [offer, setOffer] = useState<PublicOfferData | null>(null);
  const [offerLoaded, setOfferLoaded] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);

  // Navegación del asistente y vistas secundarias
  const [currentStep, setCurrentStep] = useState<WizardStepKey>('START');
  const [maxReachedIndex, setMaxReachedIndex] = useState(0);
  const [showLookupPanel, setShowLookupPanel] = useState(false);
  const [showMyInscriptionsView, setShowMyInscriptionsView] = useState(false);
  const [directSkipAccount, setDirectSkipAccount] = useState(false);

  // Términos y Habeas Data
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [habeasDataAccepted, setHabeasDataAccepted] = useState(false);

  // Paso 3: Cuenta del Acudiente (Crear con OTP + contraseña opcional | Iniciar sesión OTP o Contraseña)
  const [accountTab, setAccountTab] = useState<'REGISTER' | 'LOGIN'>('REGISTER');
  const [loginMethod, setLoginMethod] = useState<'PASSWORD' | 'OTP'>('PASSWORD');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountFirstName, setAccountFirstName] = useState('');
  const [accountLastName, setAccountLastName] = useState('');
  const [accountPhone, setAccountPhone] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [showOptionalPassword, setShowOptionalPassword] = useState(false);
  const [accountOtpRequested, setAccountOtpRequested] = useState(false);
  const [accountOtpCode, setAccountOtpCode] = useState('');
  const [accountExistsHint, setAccountExistsHint] = useState(false);
  const [accountDevOtp, setAccountDevOtp] = useState<string | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);

  // Panel "Mis Inscripciones"
  const [myRequests, setMyRequests] = useState<MyInscriptionItem[]>([]);
  const [myRequestsLoading, setMyRequestsLoading] = useState(false);

  // Paso 4: Oferta deseada
  const [offerForm, setOfferForm] = useState({
    desiredAcademicYearId: '',
    desiredCampusId: '',
    desiredShiftId: '',
    desiredGradeLevelId: '',
  });

  // Paso 5: Datos del Estudiante a Inscribir
  const [studentForm, setStudentForm] = useState({
    documentType: 'TI',
    documentNumber: '',
    firstName: '',
    middleName: '',
    lastName: '',
    secondLastName: '',
    birthDate: '',
    biologicalSex: 'UNSPECIFIED' as 'M' | 'F' | 'INTERSEX' | 'UNSPECIFIED',
    address: '',
    residenceZone: 'URBANA' as 'URBANA' | 'RURAL',
    previousSchoolName: '',
    previousGradeLabel: '',
    epsName: '',
    bloodType: '',
    needsEducationalSupport: false,
    educationalSupportNote: '',
  });

  // Paso 6: Datos del Acudiente Titular (se pre-cargan de la cuenta verificada)
  const [guardianForm, setGuardianForm] = useState({
    documentType: 'CC',
    documentNumber: '',
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    relationship: 'MADRE',
    isPrimaryGuardian: true,
    websiteHoneypot: '',
  });

  // Paso 7: Comprobante PDF
  const [receiptPhase, setReceiptPhase] = useState<'NONE' | 'OTP' | 'DONE'>('NONE');
  const [postOtpCode, setPostOtpCode] = useState('');
  const [postDevOtp, setPostDevOtp] = useState<string | null>(null);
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

  // Rol efectivo al radicar: GUARDIAN (cuenta familiar/acudiente para primaria y bachillerato)
  // con fallback automático a ASPIRANT si una institución deshabilitó GUARDIAN en cfg_acceso.
  const submitRoleCode = useMemo(() => {
    if (allowedRoles.includes('GUARDIAN')) return 'GUARDIAN';
    if (allowedRoles.includes('ASPIRANT')) return 'ASPIRANT';
    return allowedRoles[0] || 'GUARDIAN';
  }, [allowedRoles]);

  const applyGuardianPrefill = useCallback((profile: GuardianProfilePrefill) => {
    setGuardianForm((prev) => ({
      ...prev,
      firstName: profile.firstName || prev.firstName,
      lastName: profile.lastName || prev.lastName,
      email: profile.email || prev.email,
      phone: profile.phone || prev.phone,
      documentType: profile.documentType || prev.documentType || 'CC',
      documentNumber: profile.documentNumber || prev.documentNumber,
    }));
    if (profile.address) {
      setStudentForm((prev) => ({
        ...prev,
        address: prev.address || profile.address,
        residenceZone: profile.residenceZone || prev.residenceZone,
      }));
    }
  }, []);

  const loadMyInscriptions = useCallback(
    async (activeToken: string) => {
      setMyRequestsLoading(true);
      try {
        const res = await apiFetch<{
          items: MyInscriptionItem[];
          guardianProfile: GuardianProfilePrefill;
          postSubmitInstructions?: string | null;
        }>('/api/public/register/my-requests', { token: activeToken });
        setMyRequests(res.items);
        applyGuardianPrefill(res.guardianProfile);
        return res;
      } catch {
        return null;
      } finally {
        setMyRequestsLoading(false);
      }
    },
    [applyGuardianPrefill],
  );

  // 1. Restaurar sesión si existe cookie HttpOnly (cincod_rt) o token en store
  useEffect(() => {
    let cancelled = false;
    async function restoreSession() {
      if (tenantToken && tenantUser) {
        await loadMyInscriptions(tenantToken);
        if (!cancelled) setSessionChecked(true);
        return;
      }
      try {
        const refreshed = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
          '/api/auth/refresh',
          { method: 'POST' },
        );
        if (!cancelled) {
          setTenantSession(refreshed.accessToken, refreshed.user);
          await loadMyInscriptions(refreshed.accessToken);
        }
      } catch {
        // Sin sesión previa activa — usuario visitante normal
      } finally {
        if (!cancelled) setSessionChecked(true);
      }
    }
    void restoreSession();
    return () => {
      cancelled = true;
    };
    // Solo al montar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Cargar oferta académica pública y configuración de admisiones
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
          setOfferForm((prev) => ({
            ...prev,
            desiredAcademicYearId: prev.desiredAcademicYearId || defaultYear.id,
          }));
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

  // Sincronizar datos básicos del usuario autenticado hacia el formulario de acudiente
  useEffect(() => {
    if (tenantUser) {
      setGuardianForm((prev) => ({
        ...prev,
        email: tenantUser.email,
        firstName: prev.firstName || tenantUser.firstName,
        lastName: prev.lastName || tenantUser.lastName,
      }));
      setTermsAccepted(true);
      setHabeasDataAccepted(true);
    }
  }, [tenantUser]);

  const admCfg = offer?.admissionsConfig;
  const admWindow = offer?.window;
  const hasOfferStep = Boolean(
    offer?.available && offer.admissionsEnabled && offer.academicYears.length > 0,
  );
  const requireEmailOtp = Boolean(
    offer?.admissionsEnabled ? (admCfg?.requireEmailOtp ?? true) : true,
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

  const isAuthenticated = Boolean(tenantToken && tenantUser);
  const hasPlatformPortalAccess = Boolean(
    tenantUser?.roles.some((r) => r === 'GUARDIAN' || r === 'STUDENT'),
  );
  const isClosedWindow = Boolean(offer?.admissionsEnabled && admWindow && !admWindow.isOpen);

  // Definición dinámica de pasos del stepper horizontal
  const steps = useMemo<Array<{ key: WizardStepKey; label: string; num: number }>>(() => {
    const list: Array<{ key: WizardStepKey; label: string }> = [
      { key: 'START', label: 'Inicio' },
      { key: 'TERMS', label: 'Términos' },
      { key: 'ACCOUNT', label: 'Cuenta' },
    ];
    if (hasOfferStep) {
      list.push({ key: 'OFFER', label: 'Oferta' });
    }
    list.push({ key: 'STUDENT', label: 'Estudiante' });
    list.push({ key: 'GUARDIAN', label: 'Acudiente' });
    list.push({ key: 'RECEIPT', label: 'Comprobante' });
    return list.map((s, idx) => ({ ...s, num: idx + 1 }));
  }, [hasOfferStep]);

  const currentStepIndex = Math.max(
    0,
    steps.findIndex((s) => s.key === currentStep),
  );

  // Filtros en cascada sobre offerCombinations
  const availableCampuses = useMemo(() => {
    if (!offer || !offerForm.desiredAcademicYearId) return [];
    const validIds = new Set(
      offer.offerCombinations
        .filter((c) => c.academicYearId === offerForm.desiredAcademicYearId)
        .map((c) => c.campusId),
    );
    return offer.campuses.filter((c) => validIds.has(c.id));
  }, [offer, offerForm.desiredAcademicYearId]);

  const availableShifts = useMemo(() => {
    if (!offer || !offerForm.desiredAcademicYearId) return [];
    const validIds = new Set(
      offer.offerCombinations
        .filter(
          (c) =>
            c.academicYearId === offerForm.desiredAcademicYearId &&
            (!offerForm.desiredCampusId || c.campusId === offerForm.desiredCampusId),
        )
        .map((c) => c.shiftId),
    );
    return offer.shifts.filter((s) => validIds.has(s.id)).sort(compareSimatShifts);
  }, [offer, offerForm.desiredAcademicYearId, offerForm.desiredCampusId]);

  const availableGrades = useMemo(() => {
    if (!offer || !offerForm.desiredAcademicYearId) return [];
    const validIds = new Set(
      offer.offerCombinations
        .filter(
          (c) =>
            c.academicYearId === offerForm.desiredAcademicYearId &&
            (!offerForm.desiredCampusId || c.campusId === offerForm.desiredCampusId) &&
            (!offerForm.desiredShiftId || c.shiftId === offerForm.desiredShiftId),
        )
        .map((c) => c.gradeLevelId),
    );
    return offer.grades.filter((g) => validIds.has(g.id)).sort(compareSimatGrades);
  }, [offer, offerForm.desiredAcademicYearId, offerForm.desiredCampusId, offerForm.desiredShiftId]);

  const selectedGradeObj = useMemo(
    () => availableGrades.find((g) => g.id === offerForm.desiredGradeLevelId) ?? null,
    [availableGrades, offerForm.desiredGradeLevelId],
  );

  const selectedOfferCombo = useMemo(() => {
    if (
      !offer ||
      !offerForm.desiredAcademicYearId ||
      !offerForm.desiredCampusId ||
      !offerForm.desiredShiftId ||
      !offerForm.desiredGradeLevelId
    ) {
      return null;
    }
    return (
      offer.offerCombinations.find(
        (c) =>
          c.academicYearId === offerForm.desiredAcademicYearId &&
          c.campusId === offerForm.desiredCampusId &&
          c.shiftId === offerForm.desiredShiftId &&
          c.gradeLevelId === offerForm.desiredGradeLevelId,
      ) ?? null
    );
  }, [
    offer,
    offerForm.desiredAcademicYearId,
    offerForm.desiredCampusId,
    offerForm.desiredShiftId,
    offerForm.desiredGradeLevelId,
  ]);

  const isSelectedGradeBlockedFull = Boolean(
    selectedOfferCombo?.quotaStatus === 'FULL' &&
      admCfg?.quotaDisplayMode === 'WAITLIST_CAP' &&
      admCfg?.blockSubmitWhenFull,
  );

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
    setShowMyInscriptionsView(false);
    setCurrentStep(nextKey);
    setMaxReachedIndex((prev) => Math.max(prev, idx));
    setErrors({});
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function startNewChildInscription() {
    if (isClosedWindow) {
      toast.warning(
        'Convocatoria cerrada',
        admWindow?.reasonMessage || 'Las inscripciones en línea se encuentran cerradas.',
      );
      return;
    }
    // Reiniciar únicamente los datos del nuevo estudiante y comprobante (conservar acudiente y cuenta)
    setReceiptPhase('NONE');
    setSubmittedRequestId(null);
    setReceiptToken(null);
    setRadicadoCode(null);
    setDoneMsg('');
    setDoneWaitlisted(false);
    setOfferForm((prev) => ({
      ...prev,
      desiredCampusId: '',
      desiredShiftId: '',
      desiredGradeLevelId: '',
    }));
    setStudentForm((prev) => ({
      documentType: 'TI',
      documentNumber: '',
      firstName: '',
      middleName: '',
      lastName: '',
      secondLastName: '',
      birthDate: '',
      biologicalSex: 'UNSPECIFIED',
      address: prev.address,
      residenceZone: prev.residenceZone,
      previousSchoolName: '',
      previousGradeLabel: '',
      epsName: '',
      bloodType: '',
      needsEducationalSupport: false,
      educationalSupportNote: '',
    }));
    setShowMyInscriptionsView(false);
    setTermsAccepted(true);
    setHabeasDataAccepted(true);
    goToStep(hasOfferStep ? 'OFFER' : 'STUDENT');
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignorar errores de red al cerrar sesión
    }
    clearTenantSession();
    setMyRequests([]);
    setShowMyInscriptionsView(false);
    setReceiptPhase('NONE');
    setAccountOtpRequested(false);
    setAccountOtpCode('');
    setAccountDevOtp(null);
    setDirectSkipAccount(false);
    setCurrentStep('START');
    setMaxReachedIndex(0);
    toast.info('Sesión cerrada', 'Puedes volver a iniciar sesión cuando lo necesites.');
  }

  // ===========================================================================
  // HANDLERS PASO 3: CUENTA DE ACUDIENTE (CREAR OTP / INICIAR SESIÓN OTP O CLAVE)
  // ===========================================================================

  async function handleRequestAccountOtp(e: FormEvent, forcedMode?: 'REGISTER' | 'LOGIN') {
    e.preventDefault();
    const targetMode = forcedMode ?? accountTab;
    const errs: FieldErrors = {};

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountEmail.trim())) {
      errs.accountEmail = 'Ingresa un correo electrónico válido.';
    }
    if (targetMode === 'REGISTER') {
      if (accountFirstName.trim().length < 2) {
        errs.accountFirstName = 'Ingresa los nombres del acudiente.';
      }
      if (accountLastName.trim().length < 2) {
        errs.accountLastName = 'Ingresa los apellidos del acudiente.';
      }
      if (requirePhone && accountPhone.trim().length < 7) {
        errs.accountPhone = 'Ingresa un teléfono / celular válido (mínimo 7 dígitos).';
      }
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los datos del acudiente');
      return;
    }

    setErrors({});
    setAccountBusy(true);
    try {
      const res = await apiFetch<{
        accountExists: boolean;
        email: string;
        expiresInMinutes: number;
        message: string;
        devOtpPreview?: string;
      }>('/api/public/register/account/request-otp', {
        method: 'POST',
        body: {
          email: accountEmail.trim().toLowerCase(),
          mode: targetMode,
          ...(targetMode === 'REGISTER'
            ? {
                firstName: accountFirstName.trim(),
                lastName: accountLastName.trim(),
                phone: accountPhone.trim() || undefined,
                habeasDataAccepted: true,
              }
            : {}),
          websiteHoneypot: guardianForm.websiteHoneypot,
        },
      });
      setAccountOtpRequested(true);
      setAccountExistsHint(res.accountExists);
      setAccountDevOtp(res.devOtpPreview ?? null);
      toast.success('Código enviado al correo', res.message);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error(
        'No se pudo enviar el código',
        err instanceof Error ? err.message : 'Verifica tu correo electrónico.',
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function handleVerifyAccountOtp(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!/^\d{6}$/.test(accountOtpCode.trim())) {
      errs.accountOtpCode = 'El código de verificación debe tener 6 dígitos.';
    }
    if (accountTab === 'REGISTER' && !accountExistsHint && showOptionalPassword && accountPassword) {
      if (accountPassword.length < 8) {
        errs.accountPassword = 'La contraseña opcional debe tener mínimo 8 caracteres.';
      } else if (!/[A-Z]/.test(accountPassword) || !/[a-z]/.test(accountPassword) || !/[0-9]/.test(accountPassword)) {
        errs.accountPassword = 'Debe incluir mayúscula, minúscula y al menos un número.';
      }
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    setErrors({});
    setAccountBusy(true);
    try {
      const res = await apiFetch<{
        accessToken: string;
        user: TenantSessionUser;
        isNewAccount: boolean;
        guardianProfile: GuardianProfilePrefill;
      }>('/api/public/register/account/verify-otp', {
        method: 'POST',
        body: {
          email: accountEmail.trim().toLowerCase(),
          code: accountOtpCode.trim(),
          ...(accountTab === 'REGISTER' && !accountExistsHint
            ? {
                firstName: accountFirstName.trim(),
                lastName: accountLastName.trim(),
                phone: accountPhone.trim() || undefined,
                password: showOptionalPassword && accountPassword.trim() ? accountPassword : undefined,
                habeasDataAccepted: true,
              }
            : {}),
        },
      });

      setTenantSession(res.accessToken, res.user);
      applyGuardianPrefill(res.guardianProfile);
      setAccountOtpRequested(false);
      setAccountOtpCode('');
      setAccountDevOtp(null);
      setTermsAccepted(true);
      setHabeasDataAccepted(true);

      const loaded = await loadMyInscriptions(res.accessToken);
      const existingCount = loaded?.items.length ?? 0;

      if (accountTab === 'LOGIN' || (res.isNewAccount === false && existingCount > 0)) {
        toast.success(
          `Bienvenido(a), ${res.user.firstName}`,
          existingCount > 0
            ? `Encontramos ${existingCount} inscripción(es) vinculada(s) a tu cuenta.`
            : 'Sesión verificada. Ya puedes iniciar tu inscripción.',
        );
        if (existingCount > 0 || isClosedWindow) {
          setShowMyInscriptionsView(true);
        } else {
          goToStep(hasOfferStep ? 'OFFER' : 'STUDENT');
        }
      } else {
        toast.success(
          'Cuenta de acudiente verificada',
          'Tu correo fue validado. Continúa seleccionando la oferta académica del estudiante.',
        );
        goToStep(hasOfferStep ? 'OFFER' : 'STUDENT');
      }
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error(
        'Código inválido o expirado',
        err instanceof Error ? err.message : 'Verifica los 6 dígitos enviados a tu correo.',
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountEmail.trim())) {
      errs.accountEmail = 'Ingresa un correo electrónico válido.';
    }
    if (!accountPassword) {
      errs.accountPassword = 'Ingresa tu contraseña.';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    setErrors({});
    setAccountBusy(true);
    try {
      const res = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: { email: accountEmail.trim().toLowerCase(), password: accountPassword },
        },
      );
      setTenantSession(res.accessToken, res.user);
      setAccountPassword('');
      setTermsAccepted(true);
      setHabeasDataAccepted(true);

      const loaded = await loadMyInscriptions(res.accessToken);
      const existingCount = loaded?.items.length ?? 0;
      toast.success(`Bienvenido(a), ${res.user.firstName}`, 'Sesión iniciada correctamente.');
      if (existingCount > 0 || isClosedWindow) {
        setShowMyInscriptionsView(true);
      } else {
        goToStep(hasOfferStep ? 'OFFER' : 'STUDENT');
      }
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error(
        'No se pudo iniciar sesión',
        err instanceof Error ? err.message : 'Credenciales inválidas.',
      );
    } finally {
      setAccountBusy(false);
    }
  }

  // ===========================================================================
  // VALIDACIÓN DE PASOS DEL FORMULARIO
  // ===========================================================================

  function validateStep(stepKey: WizardStepKey): boolean {
    const errs: FieldErrors = {};

    if (stepKey === 'TERMS') {
      if (!termsAccepted) {
        errs.termsAccepted = 'Debes aceptar los términos y condiciones institucionales para continuar.';
      }
      if (access?.requireHabeasDataConsent !== false && !habeasDataAccepted) {
        errs.habeasDataAccepted =
          'Debes autorizar el tratamiento de datos personales (Ley 1581 de 2012).';
      }
    }

    if (stepKey === 'ACCOUNT') {
      if (!isAuthenticated && !(directSkipAccount && !requireEmailOtp)) {
        errs.accountEmail =
          'Verifica tu correo electrónico con el código OTP para crear o ingresar a tu cuenta de acudiente.';
      }
    }

    if (stepKey === 'OFFER') {
      if (!offerForm.desiredAcademicYearId) errs.desiredAcademicYearId = 'Selecciona un año lectivo.';
      if (!offerForm.desiredCampusId) errs.desiredCampusId = 'Selecciona una sede educativa.';
      if (!offerForm.desiredShiftId) errs.desiredShiftId = 'Selecciona una jornada.';
      if (!offerForm.desiredGradeLevelId) errs.desiredGradeLevelId = 'Selecciona el grado al que aspira el estudiante.';
      if (isSelectedGradeBlockedFull) {
        errs.desiredGradeLevelId = 'Los cupos para este grado se encuentran agotados.';
      }
    }

    if (stepKey === 'STUDENT') {
      if (studentForm.documentNumber.trim().length < 4) {
        errs.studentDoc = 'El documento del estudiante debe tener al menos 4 caracteres.';
      }
      if (studentForm.firstName.trim().length < 2) {
        errs.studentFirstName = 'El primer nombre del estudiante es obligatorio.';
      }
      if (studentForm.lastName.trim().length < 2) {
        errs.studentLastName = 'El primer apellido del estudiante es obligatorio.';
      }
      if (!studentForm.birthDate) {
        errs.studentBirthDate = 'La fecha de nacimiento del estudiante es obligatoria.';
      }
      if (requireAddress && studentForm.address.trim().length < 5) {
        errs.address = 'La dirección de residencia es obligatoria.';
      }
      if (requirePreviousSchool && studentForm.previousSchoolName.trim().length < 2) {
        errs.previousSchoolName = 'Indica la institución educativa de procedencia.';
      }
    }

    if (stepKey === 'GUARDIAN') {
      if (guardianForm.documentNumber.trim().length < 4) {
        errs.guardianDoc = 'El número de documento del acudiente debe tener al menos 4 caracteres.';
      }
      if (guardianForm.firstName.trim().length < 2) {
        errs.guardianFirstName = 'Los nombres del acudiente son obligatorios.';
      }
      if (guardianForm.lastName.trim().length < 2) {
        errs.guardianLastName = 'Los apellidos del acudiente son obligatorios.';
      }
      const effectiveEmail = (tenantUser?.email || guardianForm.email).trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(effectiveEmail)) {
        errs.guardianEmail = 'Ingresa un correo electrónico válido del acudiente.';
      }
      if (requirePhone && guardianForm.phone.trim().length < 7) {
        errs.guardianPhone = 'El teléfono / celular del acudiente es obligatorio (mínimo 7 dígitos).';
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

  // ===========================================================================
  // ENVÍO FINAL DE INSCRIPCIÓN (CUENTA DE ACUDIENTE -> GUARDIAN + studentData)
  // ===========================================================================

  async function handleSubmitRegistration(e: FormEvent) {
    e.preventDefault();
    if (!validateStep('GUARDIAN')) return;

    const effectiveGuardianEmail = (tenantUser?.email || guardianForm.email).trim().toLowerCase();

    setBusy(true);
    try {
      const commonOfferAndExtra = {
        address: studentForm.address.trim() || null,
        residenceZone: studentForm.residenceZone,
        desiredAcademicYearId: offerForm.desiredAcademicYearId || null,
        desiredCampusId: offerForm.desiredCampusId || null,
        desiredShiftId: offerForm.desiredShiftId || null,
        desiredGradeLevelId: offerForm.desiredGradeLevelId || null,
        previousSchoolName: collectPreviousSchool
          ? studentForm.previousSchoolName.trim() || null
          : null,
        previousGradeLabel: collectPreviousSchool
          ? studentForm.previousGradeLabel.trim() || null
          : null,
        epsName: collectHealthAndSupport ? studentForm.epsName.trim() || null : null,
        bloodType: collectHealthAndSupport ? studentForm.bloodType.trim() || null : null,
        needsEducationalSupport: collectHealthAndSupport
          ? studentForm.needsEducationalSupport
          : null,
        educationalSupportNote:
          collectHealthAndSupport && studentForm.needsEducationalSupport
            ? studentForm.educationalSupportNote.trim() || null
            : null,
        websiteHoneypot: guardianForm.websiteHoneypot,
        habeasDataAccepted: true,
      };

      const payload =
        submitRoleCode === 'GUARDIAN'
          ? {
              requestedRoleCode: 'GUARDIAN' as const,
              documentType: guardianForm.documentType,
              documentNumber: guardianForm.documentNumber.trim(),
              firstName: guardianForm.firstName.trim(),
              lastName: guardianForm.lastName.trim(),
              email: effectiveGuardianEmail,
              phone: guardianForm.phone.trim() || undefined,
              studentData: {
                documentType: studentForm.documentType,
                documentNumber: studentForm.documentNumber.trim(),
                firstName: studentForm.firstName.trim(),
                middleName: studentForm.middleName.trim() || null,
                lastName: studentForm.lastName.trim(),
                secondLastName: studentForm.secondLastName.trim() || null,
                birthDate: studentForm.birthDate,
                biologicalSex: studentForm.biologicalSex,
                relationship: guardianForm.relationship,
                isPrimaryGuardian: guardianForm.isPrimaryGuardian,
              },
              guardianData: null,
              ...commonOfferAndExtra,
            }
          : {
              requestedRoleCode: submitRoleCode,
              documentType: studentForm.documentType,
              documentNumber: studentForm.documentNumber.trim(),
              firstName: studentForm.firstName.trim(),
              middleName: studentForm.middleName.trim() || null,
              lastName: studentForm.lastName.trim(),
              secondLastName: studentForm.secondLastName.trim() || null,
              birthDate: studentForm.birthDate,
              biologicalSex: studentForm.biologicalSex,
              email: effectiveGuardianEmail,
              phone: guardianForm.phone.trim() || undefined,
              guardianData: {
                documentType: guardianForm.documentType,
                documentNumber: guardianForm.documentNumber.trim(),
                firstName: guardianForm.firstName.trim(),
                lastName: guardianForm.lastName.trim(),
                phone: guardianForm.phone.trim() || null,
                email: effectiveGuardianEmail,
                address: studentForm.address.trim() || null,
                relationship: guardianForm.relationship,
                isPrimaryGuardian: guardianForm.isPrimaryGuardian,
              },
              studentData: null,
              ...commonOfferAndExtra,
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
        token: tenantToken,
        body: payload,
      });

      setSubmittedRequestId(res.requestId);
      setReceiptToken(res.receiptToken ?? null);
      setRadicadoCode(res.radicadoCode ?? null);
      setDoneWaitlisted(Boolean(res.waitlisted));
      setDoneInstructions(res.postSubmitInstructions ?? null);
      setDoneMsg(res.message);

      if (tenantToken) {
        await loadMyInscriptions(tenantToken);
      }

      if (res.status === 'PENDING_OTP_VERIFICATION') {
        setReceiptPhase('OTP');
        setPostDevOtp(res.devOtpPreview ?? null);
        toast.success('Código OTP enviado', res.message);
      } else {
        setReceiptPhase('DONE');
        toast.success('Inscripción radicada', res.message);
      }
      goToStep('RECEIPT');
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('No se pudo radicar la solicitud', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyPostOtp(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(postOtpCode.trim())) {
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
        body: { email: guardianForm.email.trim().toLowerCase(), code: postOtpCode.trim() },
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

  async function handleDownloadCurrentReceiptPdf() {
    if (!submittedRequestId) {
      toast.warning('Comprobante no disponible');
      return;
    }
    setDownloadingPdf(true);
    try {
      let blob: Blob;
      let filename: string;
      if (tenantToken) {
        const dl = await apiDownloadBlob(
          `/api/public/register/my-requests/${encodeURIComponent(submittedRequestId)}/pdf`,
          { token: tenantToken },
        );
        blob = dl.blob;
        filename = dl.filename;
      } else if (receiptToken) {
        const dl = await apiDownloadBlob(
          `/api/public/register/receipt/${encodeURIComponent(submittedRequestId)}/pdf?token=${encodeURIComponent(receiptToken)}`,
        );
        blob = dl.blob;
        filename = dl.filename;
      } else {
        throw new Error('Inicia sesión con tu cuenta de acudiente para descargar el comprobante.');
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        filename || `Comprobante_Inscripcion_${(radicadoCode || 'CINCOD').replace(/[^A-Za-z0-9_-]/g, '')}.pdf`;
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

  const selectedCampusName =
    availableCampuses.find((c) => c.id === offerForm.desiredCampusId)?.name ?? null;
  const selectedShiftName =
    availableShifts.find((s) => s.id === offerForm.desiredShiftId)?.name ?? null;
  const selectedYearName =
    offer?.academicYears.find((y) => y.id === offerForm.desiredAcademicYearId)?.name ?? null;

  return (
    <PublicShell
      helpTour={{
        scopeKey: `public:${bootstrap?.tenant.slug ?? 'default'}`,
        primaryTour: buildPublicRegistrationTour(mode),
        theme: 'brand',
      }}
    >
      {isLoading || !offerLoaded || !sessionChecked ? (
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
          {/* BARRA DE SESIÓN ACTIVA DEL ACUDIENTE (cuando ya inició sesión) */}
          {isAuthenticated && tenantUser && (
            <div className="border-b border-emerald-200 bg-emerald-50/80">
              <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-3">
                <div className="flex items-center gap-2.5 text-xs text-emerald-950">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white">
                    <UserCheck className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-bold">
                      Cuenta de acudiente activa: {tenantUser.firstName} {tenantUser.lastName}
                    </p>
                    <p className="font-mono text-[11px] text-emerald-800">{tenantUser.email}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMyInscriptionsView((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      showMyInscriptionsView
                        ? 'bg-emerald-700 text-white'
                        : 'border border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100'
                    }`}
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    Mis Inscripciones ({myRequests.length})
                  </button>
                  {!isClosedWindow && (
                    <button
                      type="button"
                      onClick={startNewChildInscription}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-sm"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Nueva inscripción
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Salir
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* BARRA STEPPER HORIZONTAL (se oculta si el usuario está viendo solo su tablero Mis Inscripciones) */}
          {!showMyInscriptionsView && (
            <div data-tour="wizard-stepper" className="border-b border-slate-200 bg-white">
              <div className="mx-auto max-w-5xl overflow-x-auto px-6 py-6">
                <div className="relative flex min-w-[600px] items-start justify-between">
                  <div
                    className="pointer-events-none absolute left-8 right-8 top-5 h-0.5 bg-slate-200"
                    aria-hidden="true"
                  />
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
                      idx < currentStepIndex ||
                      (st.key === 'ACCOUNT' && isAuthenticated) ||
                      (st.key === 'RECEIPT' && receiptPhase === 'DONE');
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
                              ? 'font-extrabold text-slate-900'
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
          )}

          {/* CONTENIDO PRINCIPAL */}
          <div data-tour="wizard-body" className="mx-auto max-w-4xl px-6 py-8">
            {/* VISTA DEDICADA: MIS INSCRIPCIONES */}
            {showMyInscriptionsView && isAuthenticated && tenantToken ? (
              <div className="space-y-6">
                <MyInscriptionsPanel
                  token={tenantToken}
                  items={myRequests}
                  loading={myRequestsLoading}
                  canStartNew={!isClosedWindow}
                  hasPlatformPortalAccess={hasPlatformPortalAccess}
                  onRefresh={async () => {
                    await loadMyInscriptions(tenantToken);
                  }}
                  onStartNewInscription={startNewChildInscription}
                />
                <RadicadoLookupCard />
              </div>
            ) : (
              <>
                {/* ============================================================= */}
                {/* PASO 1: INICIO (CALENDARIO + 3 CAMINOS DE ACCESO + RADICADO)  */}
                {/* ============================================================= */}
                {currentStep === 'START' && (
                  <div className="space-y-6">
                    {/* Tarjeta de Calendario de Inscripciones */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                        <div className="flex items-center gap-3">
                          <div
                            className="flex h-11 w-11 items-center justify-center rounded-xl text-white"
                            style={{ backgroundColor: 'var(--brand-primary)' }}
                          >
                            <CalendarClock className="h-6 w-6" />
                          </div>
                          <div>
                            <h2 className="text-lg font-bold text-slate-900">
                              {mode === 'INSCRIPTION'
                                ? 'Inscripciones en Línea — Calendario y Acceso'
                                : 'Registro e Inscripciones Institucionales'}
                            </h2>
                            <p className="text-xs text-slate-500">
                              Proceso oficial con cuenta de acudiente verificada por correo
                              electrónico para Preescolar, Primaria y Bachillerato.
                            </p>
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                            isClosedWindow
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {isClosedWindow ? (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          {isClosedWindow ? 'Convocatoria cerrada' : 'Convocatoria abierta'}
                        </span>
                      </div>

                      {admCfg?.welcomeMessage && (
                        <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-sm text-blue-950 whitespace-pre-line">
                          {admCfg.welcomeMessage}
                        </div>
                      )}

                      {isClosedWindow && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                          <p className="font-bold">
                            {admWindow?.reasonMessage ||
                              'Las nuevas inscripciones en línea se encuentran cerradas en este momento.'}
                          </p>
                          <p className="mt-1 text-xs text-amber-900">
                            Si ya radicaste una inscripción anteriormente, puedes iniciar sesión o
                            consultar el estado de tu radicado abajo.
                          </p>
                        </div>
                      )}

                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Año Lectivo Habilitado
                          </p>
                          <p className="mt-1 text-sm font-bold text-slate-900">
                            {offer?.academicYears?.[0]
                              ? `${offer.academicYears[0].yearCode} — ${offer.academicYears[0].name}`
                              : 'Proceso vigente'}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Fecha de Apertura
                          </p>
                          <p className="mt-1 text-sm font-bold text-slate-900">
                            {formatSpanishDateTime(admCfg?.opensAt) || 'Abierto permanentemente'}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Fecha de Cierre
                          </p>
                          <p className="mt-1 text-sm font-bold text-slate-900">
                            {formatSpanishDateTime(admCfg?.closesAt) || 'Sin fecha límite definida'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* 3 CAMINOS DE ENTRADA CLAROS */}
                    <div className="grid gap-4 md:grid-cols-3">
                      {/* Camino 1: Primera vez */}
                      <div className="flex flex-col justify-between rounded-2xl border-2 border-blue-200 bg-white p-5 shadow-sm">
                        <div className="space-y-2">
                          <div
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-white"
                            style={{ backgroundColor: 'var(--brand-primary)' }}
                          >
                            <UserPlus className="h-5 w-5" />
                          </div>
                          <h3 className="text-base font-bold text-slate-900">
                            {isAuthenticated
                              ? 'Inscribir un estudiante'
                              : 'Primera vez — Nueva inscripción'}
                          </h3>
                          <p className="text-xs leading-relaxed text-slate-600">
                            {isAuthenticated
                              ? 'Usa tu cuenta de acudiente ya verificada para radicar una nueva inscripción (puedes inscribir varios hijos).'
                              : 'Crea tu cuenta de acudiente verificando tu correo con un código OTP (contraseña opcional). Te servirá para seguimiento y luego para entrar a la plataforma.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isClosedWindow}
                          onClick={() => {
                            if (isAuthenticated) {
                              startNewChildInscription();
                            } else {
                              setAccountTab('REGISTER');
                              goToStep('TERMS');
                            }
                          }}
                          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          {isAuthenticated ? 'Comenzar inscripción' : 'Crear cuenta e iniciar'}
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>

                      {/* Camino 2: Ya estoy registrado */}
                      <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="space-y-2">
                          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                            <LogIn className="h-5 w-5" />
                          </div>
                          <h3 className="text-base font-bold text-slate-900">
                            {isAuthenticated
                              ? `Mis Inscripciones (${myRequests.length})`
                              : 'Ya tengo cuenta / Ya me inscribí'}
                          </h3>
                          <p className="text-xs leading-relaxed text-slate-600">
                            {isAuthenticated
                              ? 'Consulta el estado actual de tus radicados, descarga nuevamente tus comprobantes PDF o retira una solicitud pendiente.'
                              : 'Inicia sesión con código OTP al correo (o contraseña) para ver tus radicados, descargar tus PDFs, retirar pendientes o inscribir a otro hijo.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (isAuthenticated) {
                              setShowMyInscriptionsView(true);
                            } else {
                              setAccountTab('LOGIN');
                              setLoginMethod('PASSWORD');
                              setAccountOtpRequested(false);
                              setTermsAccepted(true);
                              setHabeasDataAccepted(true);
                              goToStep('ACCOUNT');
                            }
                          }}
                          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-800 transition hover:bg-slate-100"
                        >
                          {isAuthenticated ? (
                            <>
                              <ClipboardCheck className="h-4 w-4" />
                              Ver Mis Inscripciones
                            </>
                          ) : (
                            <>
                              <LogIn className="h-4 w-4" />
                              Iniciar sesión
                            </>
                          )}
                        </button>
                      </div>

                      {/* Camino 3: Consultar por Radicado */}
                      <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="space-y-2">
                          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                            <FileSearch className="h-5 w-5" />
                          </div>
                          <h3 className="text-base font-bold text-slate-900">
                            Consultar por Radicado
                          </h3>
                          <p className="text-xs leading-relaxed text-slate-600">
                            Verifica rápidamente el estado de una inscripción usando tu código{' '}
                            <code className="rounded bg-slate-100 px-1">RAD-...</code> y los
                            últimos 4 dígitos del documento (sin exponer datos personales).
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowLookupPanel((v) => !v)}
                          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-950 transition hover:bg-amber-100"
                        >
                          <FileSearch className="h-4 w-4" />
                          {showLookupPanel ? 'Ocultar consulta' : 'Consultar radicado'}
                        </button>
                      </div>
                    </div>

                    {/* Panel desplegable de Consulta Rápida por Radicado */}
                    {showLookupPanel && (
                      <RadicadoLookupCard
                        onRequestLogin={() => {
                          setAccountTab('LOGIN');
                          setLoginMethod('PASSWORD');
                          setAccountOtpRequested(false);
                          setTermsAccepted(true);
                          setHabeasDataAccepted(true);
                          goToStep('ACCOUNT');
                        }}
                      />
                    )}

                    {/* Resumen de requisitos si existen */}
                    {matchingRequirements && matchingRequirements.items.length > 0 && (
                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                          <ClipboardCheck
                            className="h-4 w-4"
                            style={{ color: 'var(--brand-primary)' }}
                          />
                          Documentos que te pedirá Secretaría al formalizar matrícula
                        </h3>
                        <ul className="mt-3 grid gap-1.5 text-xs text-slate-600 sm:grid-cols-2">
                          {matchingRequirements.items.slice(0, 8).map((item) => (
                            <li key={item.id} className="flex items-start gap-2">
                              <span
                                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: 'var(--brand-primary)' }}
                              />
                              <span>{item.description}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {/* ============================================================= */}
                {/* PASO 2: TÉRMINOS Y HABEAS DATA (LEY 1581)                     */}
                {/* ============================================================= */}
                {currentStep === 'TERMS' && (
                  <div className="space-y-6">
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
                      <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                        <div
                          className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <FileText className="h-5 w-5" />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold text-slate-900">
                            Términos y Condiciones + Tratamiento de Datos (Ley 1581)
                          </h2>
                          <p className="text-xs text-slate-500">
                            Lee y acepta antes de crear tu cuenta verificada de acudiente.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                          1. Términos y Condiciones del Proceso de Inscripción
                        </h3>
                        <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                          {termsText}
                        </div>
                        <label
                          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm transition ${
                            errors.termsAccepted
                              ? 'border-rose-300 bg-rose-50/70'
                              : termsAccepted
                                ? 'border-emerald-300 bg-emerald-50/50'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={termsAccepted}
                            onChange={(e) => {
                              setTermsAccepted(e.target.checked);
                              setErrors((prev) => {
                                const next = { ...prev };
                                delete next.termsAccepted;
                                return next;
                              });
                            }}
                            className="mt-0.5 h-4 w-4 rounded accent-blue-700"
                          />
                          <span className="text-xs font-semibold text-slate-800">
                            He leído y acepto los términos y condiciones del proceso de inscripción
                            de {bootstrap?.schoolConfig?.officialName ?? 'la institución'}.
                          </span>
                        </label>
                        {errors.termsAccepted && (
                          <p className="text-xs font-medium text-rose-600">{errors.termsAccepted}</p>
                        )}
                      </div>

                      <div className="space-y-2">
                        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                          <ShieldCheck className="h-4 w-4 text-emerald-600" />
                          2. Autorización de Tratamiento de Datos Personales (Ley 1581 de 2012)
                        </h3>
                        <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                          {habeasDataText}
                        </div>
                        <label
                          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm transition ${
                            errors.habeasDataAccepted
                              ? 'border-rose-300 bg-rose-50/70'
                              : habeasDataAccepted
                                ? 'border-emerald-300 bg-emerald-50/50'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={habeasDataAccepted}
                            onChange={(e) => {
                              setHabeasDataAccepted(e.target.checked);
                              setErrors((prev) => {
                                const next = { ...prev };
                                delete next.habeasDataAccepted;
                                return next;
                              });
                            }}
                            className="mt-0.5 h-4 w-4 rounded accent-blue-700"
                          />
                          <span className="text-xs font-semibold text-slate-800">
                            Autorizo el tratamiento de datos personales del estudiante y del
                            acudiente conforme a la política de Habeas Data (Ley 1581 de 2012).
                          </span>
                        </label>
                        {errors.habeasDataAccepted && (
                          <p className="text-xs font-medium text-rose-600">
                            {errors.habeasDataAccepted}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={handlePrev}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        Anterior
                      </button>
                      <button
                        type="button"
                        onClick={handleNext}
                        className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-95"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        Aceptar y continuar a Cuenta
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* ============================================================= */}
                {/* PASO 3: CUENTA DE ACUDIENTE + VERIFICACIÓN INICIAL POR OTP    */}
                {/* ============================================================= */}
                {currentStep === 'ACCOUNT' && (
                  <div className="space-y-6">
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
                      <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                        <div
                          className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <MailCheck className="h-5 w-5" />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold text-slate-900">
                            Cuenta del Acudiente y Verificación de Correo
                          </h2>
                          <p className="text-xs text-slate-500">
                            Esta cuenta pertenece al padre/madre o acudiente (tanto para Primaria
                            como Bachillerato). Te servirá para seguir tus radicados, inscribir
                            varios hijos y luego ingresar al Portal Familias.
                          </p>
                        </div>
                      </div>

                      {isAuthenticated && tenantUser ? (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-4">
                          <div className="flex items-start gap-3">
                            <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" />
                            <div>
                              <h3 className="text-sm font-bold text-emerald-950">
                                Correo y cuenta verificados correctamente
                              </h3>
                              <p className="mt-1 text-xs text-emerald-900">
                                Estás autenticado como{' '}
                                <strong>
                                  {tenantUser.firstName} {tenantUser.lastName}
                                </strong>{' '}
                                (<span className="font-mono">{tenantUser.email}</span>).
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {!isClosedWindow && (
                              <button
                                type="button"
                                onClick={() => goToStep(hasOfferStep ? 'OFFER' : 'STUDENT')}
                                className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm"
                                style={{ backgroundColor: 'var(--brand-primary)' }}
                              >
                                Continuar a Oferta Académica
                                <ArrowRight className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setShowMyInscriptionsView(true)}
                              className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 py-2.5 text-sm font-bold text-emerald-900 hover:bg-emerald-100"
                            >
                              <ClipboardCheck className="h-4 w-4" />
                              Ver Mis Inscripciones ({myRequests.length})
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <FormTabs
                            activeTab={accountTab}
                            onChange={(t) => {
                              setAccountTab(t as 'REGISTER' | 'LOGIN');
                              setAccountOtpRequested(false);
                              setAccountOtpCode('');
                              setAccountDevOtp(null);
                              setErrors({});
                            }}
                            tabs={[
                              {
                                id: 'REGISTER',
                                label: 'Primera vez — Crear cuenta de acudiente',
                                icon: UserPlus,
                              },
                              {
                                id: 'LOGIN',
                                label: 'Ya tengo cuenta — Iniciar sesión',
                                icon: LogIn,
                              },
                            ]}
                          />

                          {/* TAB A: CREAR CUENTA DE ACUDIENTE CON OTP + CONTRASEÑA OPCIONAL */}
                          {accountTab === 'REGISTER' && (
                            <div className="space-y-5">
                              {!accountOtpRequested ? (
                                <form
                                  onSubmit={(e) => void handleRequestAccountOtp(e, 'REGISTER')}
                                  className="space-y-4"
                                  noValidate
                                >
                                  <div className="grid gap-4 sm:grid-cols-2">
                                    <FormField
                                      label="Correo electrónico del acudiente"
                                      required
                                      error={errors.accountEmail}
                                      hint="Recibirás un código de 6 dígitos en este correo"
                                    >
                                      <input
                                        type="email"
                                        value={accountEmail}
                                        onChange={(e) => setAccountEmail(e.target.value)}
                                        placeholder="acudiente@correo.com"
                                        className={fieldInputClass(Boolean(errors.accountEmail))}
                                      />
                                    </FormField>
                                    <FormField
                                      label="Teléfono / Celular del acudiente"
                                      required={requirePhone}
                                      error={errors.accountPhone}
                                    >
                                      <input
                                        type="tel"
                                        value={accountPhone}
                                        onChange={(e) => setAccountPhone(e.target.value)}
                                        placeholder="300 000 0000"
                                        className={fieldInputClass(Boolean(errors.accountPhone))}
                                      />
                                    </FormField>
                                    <FormField
                                      label="Nombres del acudiente"
                                      required
                                      error={errors.accountFirstName}
                                    >
                                      <input
                                        type="text"
                                        value={accountFirstName}
                                        onChange={(e) => setAccountFirstName(e.target.value)}
                                        placeholder="Ej. María Fernanda"
                                        className={fieldInputClass(Boolean(errors.accountFirstName))}
                                      />
                                    </FormField>
                                    <FormField
                                      label="Apellidos del acudiente"
                                      required
                                      error={errors.accountLastName}
                                    >
                                      <input
                                        type="text"
                                        value={accountLastName}
                                        onChange={(e) => setAccountLastName(e.target.value)}
                                        placeholder="Ej. Gómez Rodríguez"
                                        className={fieldInputClass(Boolean(errors.accountLastName))}
                                      />
                                    </FormField>
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                                    {!requireEmailOtp && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDirectSkipAccount(true);
                                          setGuardianForm((prev) => ({
                                            ...prev,
                                            email: accountEmail.trim() || prev.email,
                                            firstName: accountFirstName.trim() || prev.firstName,
                                            lastName: accountLastName.trim() || prev.lastName,
                                            phone: accountPhone.trim() || prev.phone,
                                          }));
                                          goToStep(hasOfferStep ? 'OFFER' : 'STUDENT');
                                        }}
                                        className="text-xs font-semibold text-slate-500 underline hover:text-slate-700"
                                      >
                                        Continuar sin verificar correo previo (modo directo)
                                      </button>
                                    )}
                                    <button
                                      type="submit"
                                      disabled={accountBusy}
                                      className="ml-auto inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
                                      style={{ backgroundColor: 'var(--brand-primary)' }}
                                    >
                                      {accountBusy ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                      ) : (
                                        <Send className="h-4 w-4" />
                                      )}
                                      Enviar código de verificación al correo
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <form
                                  onSubmit={(e) => void handleVerifyAccountOtp(e)}
                                  className="space-y-5"
                                  noValidate
                                >
                                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-950 space-y-1">
                                    <p className="font-bold">
                                      {accountExistsHint
                                        ? `Este correo ya está registrado (${accountEmail}).`
                                        : `Enviamos un código de 6 dígitos a ${accountEmail}.`}
                                    </p>
                                    <p>
                                      {accountExistsHint
                                        ? 'Ingresa el código de 6 dígitos que enviamos a tu correo para iniciar sesión y ver o agregar inscripciones.'
                                        : 'Revisa tu bandeja de entrada (o correo no deseado) e ingresa el código para activar tu cuenta de acudiente.'}
                                    </p>
                                  </div>

                                  {accountDevOtp && (
                                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-center text-xs text-amber-900">
                                      Modo desarrollo (SMTP sin configurar): código OTP:{' '}
                                      <span className="font-mono text-base font-extrabold tracking-widest">
                                        {accountDevOtp}
                                      </span>
                                    </div>
                                  )}

                                  <div className="grid gap-4 sm:grid-cols-2">
                                    <FormField
                                      label="Código de verificación (6 dígitos)"
                                      required
                                      error={errors.accountOtpCode}
                                    >
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={accountOtpCode}
                                        onChange={(e) =>
                                          setAccountOtpCode(
                                            e.target.value.replace(/\D/g, '').slice(0, 6),
                                          )
                                        }
                                        placeholder="000000"
                                        className={`${fieldInputClass(Boolean(errors.accountOtpCode))} text-center font-mono text-lg font-bold tracking-[0.4em]`}
                                      />
                                    </FormField>

                                    {!accountExistsHint && (
                                      <div className="flex flex-col justify-center">
                                        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                                          <input
                                            type="checkbox"
                                            checked={showOptionalPassword}
                                            onChange={(e) =>
                                              setShowOptionalPassword(e.target.checked)
                                            }
                                            className="h-4 w-4 rounded accent-blue-700"
                                          />
                                          Definir contraseña ahora (opcional)
                                        </label>
                                        <p className="mt-1 text-[11px] text-slate-500">
                                          No es obligatoria: siempre podrás entrar con código OTP al
                                          correo.
                                        </p>
                                      </div>
                                    )}
                                  </div>

                                  {!accountExistsHint && showOptionalPassword && (
                                    <FormField
                                      label="Contraseña opcional (mínimo 8 caracteres, mayúscula, minúscula y número)"
                                      error={errors.accountPassword}
                                    >
                                      <input
                                        type="password"
                                        value={accountPassword}
                                        onChange={(e) => setAccountPassword(e.target.value)}
                                        placeholder="Ej. Familia2027*"
                                        className={fieldInputClass(Boolean(errors.accountPassword))}
                                      />
                                    </FormField>
                                  )}

                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAccountOtpRequested(false);
                                        setAccountOtpCode('');
                                        setAccountDevOtp(null);
                                      }}
                                      className="text-xs font-semibold text-slate-600 underline hover:text-slate-900"
                                    >
                                      Cambiar correo electrónico
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={accountBusy}
                                      className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
                                      style={{ backgroundColor: 'var(--brand-primary)' }}
                                    >
                                      {accountBusy ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                      ) : (
                                        <ShieldCheck className="h-4 w-4" />
                                      )}
                                      Verificar correo y continuar
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          )}

                          {/* TAB B: YA TENGO CUENTA (CONTRASEÑA POR DEFECTO O CORREO + OTP) */}
                          {accountTab === 'LOGIN' && (
                            <div className="space-y-5">
                              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-semibold">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLoginMethod('PASSWORD');
                                    setErrors({});
                                  }}
                                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                                    loginMethod === 'PASSWORD'
                                      ? 'bg-white text-slate-900 shadow-sm'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  <KeyRound className="h-3.5 w-3.5" />
                                  Contraseña
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLoginMethod('OTP');
                                    setAccountOtpRequested(false);
                                    setErrors({});
                                  }}
                                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                                    loginMethod === 'OTP'
                                      ? 'bg-white text-slate-900 shadow-sm'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  <Mail className="h-3.5 w-3.5" />
                                  Correo + OTP
                                </button>
                              </div>

                              {loginMethod === 'OTP' ? (
                                !accountOtpRequested ? (
                                  <form
                                    onSubmit={(e) => void handleRequestAccountOtp(e, 'LOGIN')}
                                    className="space-y-4"
                                    noValidate
                                  >
                                    <FormField
                                      label="Correo electrónico registrado"
                                      required
                                      error={errors.accountEmail}
                                    >
                                      <input
                                        type="email"
                                        value={accountEmail}
                                        onChange={(e) => setAccountEmail(e.target.value)}
                                        placeholder="acudiente@correo.com"
                                        className={fieldInputClass(Boolean(errors.accountEmail))}
                                      />
                                    </FormField>
                                    <div className="flex justify-end">
                                      <button
                                        type="submit"
                                        disabled={accountBusy}
                                        className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm"
                                        style={{ backgroundColor: 'var(--brand-primary)' }}
                                      >
                                        {accountBusy ? (
                                          <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                          <Send className="h-4 w-4" />
                                        )}
                                        Enviar código OTP
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  <form
                                    onSubmit={(e) => void handleVerifyAccountOtp(e)}
                                    className="space-y-4"
                                    noValidate
                                  >
                                    <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-xs text-blue-950">
                                      Ingresa el código de 6 dígitos enviado a{' '}
                                      <strong>{accountEmail}</strong>.
                                    </div>
                                    {accountDevOtp && (
                                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-center text-xs text-amber-900">
                                        Modo desarrollo — código OTP:{' '}
                                        <span className="font-mono text-base font-extrabold tracking-widest">
                                          {accountDevOtp}
                                        </span>
                                      </div>
                                    )}
                                    <FormField
                                      label="Código OTP (6 dígitos)"
                                      required
                                      error={errors.accountOtpCode}
                                    >
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={accountOtpCode}
                                        onChange={(e) =>
                                          setAccountOtpCode(
                                            e.target.value.replace(/\D/g, '').slice(0, 6),
                                          )
                                        }
                                        placeholder="000000"
                                        className={`${fieldInputClass(Boolean(errors.accountOtpCode))} text-center font-mono text-lg font-bold tracking-[0.4em]`}
                                      />
                                    </FormField>
                                    <div className="flex items-center justify-between">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAccountOtpRequested(false);
                                          setAccountOtpCode('');
                                        }}
                                        className="text-xs font-semibold text-slate-600 underline"
                                      >
                                        Cambiar correo
                                      </button>
                                      <button
                                        type="submit"
                                        disabled={accountBusy}
                                        className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm"
                                        style={{ backgroundColor: 'var(--brand-primary)' }}
                                      >
                                        {accountBusy ? (
                                          <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                          <LogIn className="h-4 w-4" />
                                        )}
                                        Ingresar a Mis Inscripciones
                                      </button>
                                    </div>
                                  </form>
                                )
                              ) : (
                                <form
                                  onSubmit={(e) => void handlePasswordLogin(e)}
                                  className="space-y-4"
                                  noValidate
                                >
                                  <div className="grid gap-4 sm:grid-cols-2">
                                    <FormField
                                      label="Correo electrónico"
                                      required
                                      error={errors.accountEmail}
                                    >
                                      <input
                                        type="email"
                                        value={accountEmail}
                                        onChange={(e) => setAccountEmail(e.target.value)}
                                        placeholder="acudiente@correo.com"
                                        className={fieldInputClass(Boolean(errors.accountEmail))}
                                      />
                                    </FormField>
                                    <FormField
                                      label="Contraseña"
                                      required
                                      error={errors.accountPassword}
                                    >
                                      <input
                                        type="password"
                                        value={accountPassword}
                                        onChange={(e) => setAccountPassword(e.target.value)}
                                        placeholder="••••••••"
                                        className={fieldInputClass(Boolean(errors.accountPassword))}
                                      />
                                    </FormField>
                                  </div>
                                  <div className="flex justify-end">
                                    <button
                                      type="submit"
                                      disabled={accountBusy}
                                      className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm"
                                      style={{ backgroundColor: 'var(--brand-primary)' }}
                                    >
                                      {accountBusy ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                      ) : (
                                        <LogIn className="h-4 w-4" />
                                      )}
                                      Iniciar sesión
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={handlePrev}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        Anterior
                      </button>
                      {isAuthenticated && !isClosedWindow && (
                        <button
                          type="button"
                          onClick={handleNext}
                          className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          Siguiente
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* ============================================================= */}
                {/* PASO 4: OFERTA ACADÉMICA (SEDE, JORNADA, GRADO)               */}
                {/* ============================================================= */}
                {currentStep === 'OFFER' && hasOfferStep && offer && (
                  <div className="space-y-6">
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
                      <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                        <div
                          className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <Building2 className="h-5 w-5" />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold text-slate-900">
                            Oferta Académica del Estudiante
                          </h2>
                          <p className="text-xs text-slate-500">
                            Selecciona el año lectivo, sede educativa, jornada y grado al que aspira
                            el estudiante.
                          </p>
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <FormField
                          label="Año Lectivo"
                          required
                          error={errors.desiredAcademicYearId}
                        >
                          <SearchableSelect
                            value={offerForm.desiredAcademicYearId}
                            onValueChange={(v) =>
                              setOfferForm({
                                desiredAcademicYearId: v,
                                desiredCampusId: '',
                                desiredShiftId: '',
                                desiredGradeLevelId: '',
                              })
                            }
                            placeholder="Selecciona año lectivo..."
                            options={offer.academicYears.map((y) => ({
                              value: y.id,
                              label: `${y.yearCode} — ${y.name}`,
                            }))}
                          />
                        </FormField>

                        <FormField
                          label="Sede Educativa"
                          required
                          error={errors.desiredCampusId}
                        >
                          <SearchableSelect
                            value={offerForm.desiredCampusId}
                            disabled={!offerForm.desiredAcademicYearId}
                            onValueChange={(v) =>
                              setOfferForm((prev) => ({
                                ...prev,
                                desiredCampusId: v,
                                desiredShiftId: '',
                                desiredGradeLevelId: '',
                              }))
                            }
                            placeholder="Selecciona sede..."
                            options={availableCampuses.map((c) => ({
                              value: c.id,
                              label: c.name,
                            }))}
                          />
                        </FormField>

                        <FormField label="Jornada" required error={errors.desiredShiftId}>
                          <SearchableSelect
                            value={offerForm.desiredShiftId}
                            disabled={!offerForm.desiredCampusId}
                            onValueChange={(v) =>
                              setOfferForm((prev) => ({
                                ...prev,
                                desiredShiftId: v,
                                desiredGradeLevelId: '',
                              }))
                            }
                            placeholder="Selecciona jornada..."
                            options={availableShifts.map((s) => ({
                              value: s.id,
                              label: s.name,
                            }))}
                          />
                        </FormField>

                        <FormField
                          label="Grado / CLEI al que aspira"
                          required
                          error={errors.desiredGradeLevelId}
                        >
                          <SearchableSelect
                            value={offerForm.desiredGradeLevelId}
                            disabled={!offerForm.desiredShiftId}
                            onValueChange={(v) =>
                              setOfferForm((prev) => ({ ...prev, desiredGradeLevelId: v }))
                            }
                            placeholder="Selecciona grado..."
                            options={availableGrades.map((g) => ({
                              value: g.id,
                              label: g.name,
                            }))}
                          />
                        </FormField>
                      </div>

                      {selectedOfferCombo && admCfg?.quotaDisplayMode !== 'HIDDEN' && (
                        <div
                          className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
                            selectedOfferCombo.quotaStatus === 'FULL'
                              ? isSelectedGradeBlockedFull
                                ? 'border-rose-300 bg-rose-50 text-rose-900'
                                : 'border-amber-300 bg-amber-50 text-amber-950'
                              : selectedOfferCombo.quotaStatus === 'LOW'
                                ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          }`}
                        >
                          {selectedOfferCombo.quotaStatus === 'FULL'
                            ? isSelectedGradeBlockedFull
                              ? 'Los cupos para esta combinación están agotados. Selecciona otra jornada o sede.'
                              : 'Los cupos regulares están completos; tu solicitud se radicará en Lista de Espera prioritaria.'
                            : selectedOfferCombo.quotaStatus === 'LOW'
                              ? 'Últimos cupos disponibles para el grado y jornada seleccionados.'
                              : 'Cupos disponibles para el grado y jornada seleccionados.'}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={handlePrev}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        Anterior
                      </button>
                      <button
                        type="button"
                        onClick={handleNext}
                        disabled={isSelectedGradeBlockedFull}
                        className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm disabled:opacity-50"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        Continuar a Datos del Estudiante
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* ============================================================= */}
                {/* PASO 5: DATOS DEL ESTUDIANTE                                  */}
                {/* ============================================================= */}
                {currentStep === 'STUDENT' && (
                  <div className="space-y-6">
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
                      <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                        <div
                          className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <GraduationCap className="h-5 w-5" />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold text-slate-900">
                            Datos del Estudiante a Inscribir
                          </h2>
                          <p className="text-xs text-slate-500">
                            Ingresa la información tal como aparece en el Registro Civil, Tarjeta de
                            Identidad o documento vigente del estudiante.
                          </p>
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <FormField label="Tipo de documento del estudiante" required>
                          <SearchableSelect
                            value={studentForm.documentType}
                            onValueChange={(v) =>
                              setStudentForm((prev) => ({ ...prev, documentType: v }))
                            }
                            options={STUDENT_DOC_TYPES.map((t) => ({ value: t, label: t }))}
                          />
                        </FormField>
                        <FormField
                          label="Número de documento del estudiante"
                          required
                          error={errors.studentDoc}
                        >
                          <input
                            type="text"
                            value={studentForm.documentNumber}
                            onChange={(e) =>
                              setStudentForm((prev) => ({
                                ...prev,
                                documentNumber: e.target.value,
                              }))
                            }
                            placeholder="Ej. 1098765432"
                            className={fieldInputClass(Boolean(errors.studentDoc))}
                          />
                        </FormField>

                        <FormField
                          label="Primer nombre"
                          required
                          error={errors.studentFirstName}
                        >
                          <input
                            type="text"
                            value={studentForm.firstName}
                            onChange={(e) =>
                              setStudentForm((prev) => ({ ...prev, firstName: e.target.value }))
                            }
                            placeholder="Ej. Samuel"
                            className={fieldInputClass(Boolean(errors.studentFirstName))}
                          />
                        </FormField>
                        <FormField label="Segundo nombre (opcional)">
                          <input
                            type="text"
                            value={studentForm.middleName}
                            onChange={(e) =>
                              setStudentForm((prev) => ({ ...prev, middleName: e.target.value }))
                            }
                            placeholder="Ej. Alejandro"
                            className={fieldInputClass(false)}
                          />
                        </FormField>

                        <FormField
                          label="Primer apellido"
                          required
                          error={errors.studentLastName}
                        >
                          <input
                            type="text"
                            value={studentForm.lastName}
                            onChange={(e) =>
                              setStudentForm((prev) => ({ ...prev, lastName: e.target.value }))
                            }
                            placeholder="Ej. Pérez"
                            className={fieldInputClass(Boolean(errors.studentLastName))}
                          />
                        </FormField>
                        <FormField label="Segundo apellido (opcional)">
                          <input
                            type="text"
                            value={studentForm.secondLastName}
                            onChange={(e) =>
                              setStudentForm((prev) => ({
                                ...prev,
                                secondLastName: e.target.value,
                              }))
                            }
                            placeholder="Ej. Gómez"
                            className={fieldInputClass(false)}
                          />
                        </FormField>

                        <FormField
                          label="Fecha de nacimiento"
                          required
                          error={errors.studentBirthDate}
                        >
                          <input
                            type="date"
                            value={studentForm.birthDate}
                            onChange={(e) =>
                              setStudentForm((prev) => ({ ...prev, birthDate: e.target.value }))
                            }
                            className={fieldInputClass(Boolean(errors.studentBirthDate))}
                          />
                        </FormField>
                        <FormField label="Sexo biológico">
                          <SearchableSelect
                            value={studentForm.biologicalSex}
                            onValueChange={(v) =>
                              setStudentForm((prev) => ({
                                ...prev,
                                biologicalSex: v as 'M' | 'F' | 'INTERSEX' | 'UNSPECIFIED',
                              }))
                            }
                            options={[
                              { value: 'UNSPECIFIED', label: 'Prefiero no especificar' },
                              { value: 'F', label: 'Femenino' },
                              { value: 'M', label: 'Masculino' },
                              { value: 'INTERSEX', label: 'Intersexual' },
                            ]}
                          />
                        </FormField>
                      </div>

                      {/* Residencia */}
                      <div className="border-t border-slate-100 pt-5 space-y-3">
                        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                          <MapPin className="h-4 w-4 text-slate-400" />
                          Dirección y Zona de Residencia
                        </h3>
                        <div className="grid gap-4 sm:grid-cols-3">
                          <div className="sm:col-span-2">
                            <FormField
                              label="Dirección de residencia"
                              required={requireAddress}
                              error={errors.address}
                            >
                              <input
                                type="text"
                                value={studentForm.address}
                                onChange={(e) =>
                                  setStudentForm((prev) => ({ ...prev, address: e.target.value }))
                                }
                                placeholder="Vereda, barrio o dirección completa"
                                className={fieldInputClass(Boolean(errors.address))}
                              />
                            </FormField>
                          </div>
                          <FormField label="Zona">
                            <SearchableSelect
                              value={studentForm.residenceZone}
                              onValueChange={(v) =>
                                setStudentForm((prev) => ({
                                  ...prev,
                                  residenceZone: v as 'URBANA' | 'RURAL',
                                }))
                              }
                              options={[
                                { value: 'URBANA', label: 'Urbana' },
                                { value: 'RURAL', label: 'Rural' },
                              ]}
                            />
                          </FormField>
                        </div>
                      </div>

                      {/* Procedencia académica */}
                      {collectPreviousSchool && (
                        <div className="border-t border-slate-100 pt-5 space-y-3">
                          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                            <School className="h-4 w-4 text-slate-400" />
                            Procedencia Académica
                          </h3>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <FormField
                              label="Institución de procedencia"
                              required={requirePreviousSchool}
                              error={errors.previousSchoolName}
                            >
                              <input
                                type="text"
                                value={studentForm.previousSchoolName}
                                onChange={(e) =>
                                  setStudentForm((prev) => ({
                                    ...prev,
                                    previousSchoolName: e.target.value,
                                  }))
                                }
                                placeholder="Colegio anterior (o Nuevo ingreso)"
                                className={fieldInputClass(Boolean(errors.previousSchoolName))}
                              />
                            </FormField>
                            <FormField label="Último grado cursado (opcional)">
                              <input
                                type="text"
                                value={studentForm.previousGradeLabel}
                                onChange={(e) =>
                                  setStudentForm((prev) => ({
                                    ...prev,
                                    previousGradeLabel: e.target.value,
                                  }))
                                }
                                placeholder="Ej. Quinto / Transición"
                                className={fieldInputClass(false)}
                              />
                            </FormField>
                          </div>
                        </div>
                      )}

                      {/* Salud y apoyo educativo */}
                      {collectHealthAndSupport && (
                        <div className="border-t border-slate-100 pt-5 space-y-3">
                          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                            <HeartPulse className="h-4 w-4 text-rose-500" />
                            Salud y Apoyo Educativo (Opcional)
                          </h3>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <FormField label="EPS / Régimen de salud">
                              <input
                                type="text"
                                value={studentForm.epsName}
                                onChange={(e) =>
                                  setStudentForm((prev) => ({ ...prev, epsName: e.target.value }))
                                }
                                placeholder="Ej. Nueva EPS / Sanitas"
                                className={fieldInputClass(false)}
                              />
                            </FormField>
                            <FormField label="Grupo sanguíneo y RH">
                              <SearchableSelect
                                value={studentForm.bloodType}
                                onValueChange={(v) =>
                                  setStudentForm((prev) => ({ ...prev, bloodType: v }))
                                }
                                placeholder="Selecciona..."
                                options={[
                                  { value: '', label: 'Sin definir' },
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
                              checked={studentForm.needsEducationalSupport}
                              onChange={(e) =>
                                setStudentForm((prev) => ({
                                  ...prev,
                                  needsEducationalSupport: e.target.checked,
                                }))
                              }
                              className="h-4 w-4 rounded accent-blue-700"
                            />
                            El estudiante requiere apoyos pedagógicos / PIAR o atención diferencial
                          </label>
                          {studentForm.needsEducationalSupport && (
                            <FormField label="Observación breve para Orientación Escolar">
                              <textarea
                                rows={2}
                                value={studentForm.educationalSupportNote}
                                onChange={(e) =>
                                  setStudentForm((prev) => ({
                                    ...prev,
                                    educationalSupportNote: e.target.value,
                                  }))
                                }
                                placeholder="Información confidencial tratada únicamente por Orientación Escolar..."
                                className={fieldInputClass(false)}
                              />
                            </FormField>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={handlePrev}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        Anterior
                      </button>
                      <button
                        type="button"
                        onClick={handleNext}
                        className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        Continuar a Acudiente
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* ============================================================= */}
                {/* PASO 6: DATOS DEL ACUDIENTE TITULAR Y RADICACIÓN FINAL        */}
                {/* ============================================================= */}
                {currentStep === 'GUARDIAN' && (
                  <form
                    onSubmit={(e) => void handleSubmitRegistration(e)}
                    className="space-y-6"
                    noValidate
                  >
                    {/* Campo honeypot anti-bot invisible */}
                    <input
                      type="text"
                      name="websiteHoneypot"
                      value={guardianForm.websiteHoneypot}
                      onChange={(e) =>
                        setGuardianForm((prev) => ({ ...prev, websiteHoneypot: e.target.value }))
                      }
                      tabIndex={-1}
                      autoComplete="off"
                      className="hidden"
                      aria-hidden="true"
                    />

                    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
                      <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                        <div
                          className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <Users className="h-5 w-5" />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold text-slate-900">
                            Datos del Acudiente Titular y Confirmación
                          </h2>
                          <p className="text-xs text-slate-500">
                            Confirma los datos del acudiente responsable. Cuando Secretaría apruebe
                            la solicitud, esta cuenta quedará vinculada al estudiante para ingresar
                            al Portal Familias.
                          </p>
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <FormField label="Tipo de documento del acudiente" required>
                          <SearchableSelect
                            value={guardianForm.documentType}
                            onValueChange={(v) =>
                              setGuardianForm((prev) => ({ ...prev, documentType: v }))
                            }
                            options={GUARDIAN_DOC_TYPES.map((t) => ({ value: t, label: t }))}
                          />
                        </FormField>
                        <FormField
                          label="Número de documento del acudiente"
                          required
                          error={errors.guardianDoc}
                        >
                          <input
                            type="text"
                            value={guardianForm.documentNumber}
                            onChange={(e) =>
                              setGuardianForm((prev) => ({
                                ...prev,
                                documentNumber: e.target.value,
                              }))
                            }
                            placeholder="Ej. 52987654"
                            className={fieldInputClass(Boolean(errors.guardianDoc))}
                          />
                        </FormField>

                        <FormField
                          label="Nombres del acudiente"
                          required
                          error={errors.guardianFirstName}
                        >
                          <input
                            type="text"
                            value={guardianForm.firstName}
                            onChange={(e) =>
                              setGuardianForm((prev) => ({ ...prev, firstName: e.target.value }))
                            }
                            className={fieldInputClass(Boolean(errors.guardianFirstName))}
                          />
                        </FormField>
                        <FormField
                          label="Apellidos del acudiente"
                          required
                          error={errors.guardianLastName}
                        >
                          <input
                            type="text"
                            value={guardianForm.lastName}
                            onChange={(e) =>
                              setGuardianForm((prev) => ({ ...prev, lastName: e.target.value }))
                            }
                            className={fieldInputClass(Boolean(errors.guardianLastName))}
                          />
                        </FormField>

                        <FormField
                          label="Parentesco con el estudiante"
                          required
                        >
                          <SearchableSelect
                            value={guardianForm.relationship}
                            onValueChange={(v) =>
                              setGuardianForm((prev) => ({ ...prev, relationship: v }))
                            }
                            options={RELATIONSHIPS.map((r) => ({
                              value: r,
                              label: RELATIONSHIP_LABELS[r] || r,
                            }))}
                          />
                        </FormField>
                        <FormField
                          label="Teléfono / Celular de contacto"
                          required={requirePhone}
                          error={errors.guardianPhone}
                        >
                          <div className="relative">
                            <Phone className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                            <input
                              type="tel"
                              value={guardianForm.phone}
                              onChange={(e) =>
                                setGuardianForm((prev) => ({ ...prev, phone: e.target.value }))
                              }
                              placeholder="300 000 0000"
                              className={`${fieldInputClass(Boolean(errors.guardianPhone))} pl-9`}
                            />
                          </div>
                        </FormField>

                        <div className="sm:col-span-2">
                          <FormField
                            label="Correo electrónico titular de la cuenta"
                            required
                            error={errors.guardianEmail}
                            hint={
                              isAuthenticated
                                ? 'Correo verificado vinculado a tu sesión de acudiente.'
                                : undefined
                            }
                          >
                            <input
                              type="email"
                              readOnly={isAuthenticated}
                              value={tenantUser?.email || guardianForm.email}
                              onChange={(e) =>
                                setGuardianForm((prev) => ({ ...prev, email: e.target.value }))
                              }
                              className={`${fieldInputClass(Boolean(errors.guardianEmail))} ${
                                isAuthenticated ? 'bg-slate-100 text-slate-600' : ''
                              }`}
                            />
                          </FormField>
                        </div>
                      </div>

                      {/* Resumen antes de radicar */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
                        <p className="font-bold uppercase tracking-wider text-slate-600">
                          Resumen de tu inscripción
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <p className="text-slate-700">
                            <User className="mr-1 inline h-3.5 w-3.5 text-slate-400" />
                            <strong>Estudiante:</strong>{' '}
                            {[
                              studentForm.firstName,
                              studentForm.middleName,
                              studentForm.lastName,
                              studentForm.secondLastName,
                            ]
                              .filter(Boolean)
                              .join(' ')}{' '}
                            ({studentForm.documentType} {studentForm.documentNumber})
                          </p>
                          {selectedGradeObj && (
                            <p className="text-slate-700">
                              <GraduationCap className="mr-1 inline h-3.5 w-3.5 text-slate-400" />
                              <strong>Oferta:</strong> {selectedGradeObj.name} ·{' '}
                              {selectedShiftName || '—'} · {selectedCampusName || '—'}{' '}
                              {selectedYearName ? `(${selectedYearName})` : ''}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={handlePrev}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        Anterior
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="inline-flex items-center gap-2 rounded-xl px-7 py-3 text-sm font-bold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        {busy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        Radicar Inscripción
                      </button>
                    </div>
                  </form>
                )}

                {/* ============================================================= */}
                {/* PASO 7: COMPROBANTE PDF Y PANEL MIS INSCRIPCIONES             */}
                {/* ============================================================= */}
                {currentStep === 'RECEIPT' && (
                  <div className="space-y-6">
                    {receiptPhase === 'OTP' ? (
                      <form
                        onSubmit={(e) => void handleVerifyPostOtp(e)}
                        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
                      >
                        <div className="text-center space-y-2">
                          <Mail className="mx-auto h-10 w-10 text-blue-600" />
                          <h2 className="text-lg font-bold text-slate-900">
                            Confirma tu código de verificación
                          </h2>
                          <p className="text-xs text-slate-600">{doneMsg}</p>
                        </div>
                        {postDevOtp && (
                          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-center text-xs text-amber-900">
                            Modo desarrollo — código OTP:{' '}
                            <span className="font-mono text-base font-extrabold tracking-widest">
                              {postDevOtp}
                            </span>
                          </div>
                        )}
                        <FormField label="Código OTP (6 dígitos)" required error={errors.code}>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={postOtpCode}
                            onChange={(e) =>
                              setPostOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                            }
                            placeholder="000000"
                            className={`${fieldInputClass(Boolean(errors.code))} text-center font-mono text-xl font-bold tracking-[0.4em]`}
                          />
                        </FormField>
                        <button
                          type="submit"
                          disabled={busy}
                          className="w-full rounded-xl py-3 text-sm font-bold text-white shadow-sm"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          {busy ? 'Verificando...' : 'Verificar y ver Comprobante PDF'}
                        </button>
                      </form>
                    ) : (
                      <div className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
                              <CheckCircle2 className="h-7 w-7" />
                            </div>
                            <div>
                              <h2 className="text-lg font-extrabold text-slate-900">
                                {doneWaitlisted
                                  ? 'Solicitud radicada en Lista de Espera'
                                  : '¡Inscripción radicada con éxito!'}
                              </h2>
                              <p className="text-xs text-slate-600">{doneMsg}</p>
                            </div>
                          </div>
                          {radicadoCode && (
                            <div className="rounded-xl border-2 border-slate-900 bg-slate-50 px-4 py-2 text-right">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Número de Radicado
                              </p>
                              <p className="font-mono text-base font-extrabold text-slate-900">
                                {radicadoCode}
                              </p>
                            </div>
                          )}
                        </div>

                        {doneInstructions && (
                          <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-xs text-blue-950 whitespace-pre-line">
                            <p className="mb-1 font-bold">Instrucciones de la institución:</p>
                            {doneInstructions}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={downloadingPdf}
                            onClick={() => void handleDownloadCurrentReceiptPdf()}
                            className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
                            style={{ backgroundColor: 'var(--brand-primary)' }}
                          >
                            {downloadingPdf ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Download className="h-4 w-4" />
                            )}
                            Descargar Comprobante PDF
                          </button>

                          {isAuthenticated && !isClosedWindow && (
                            <button
                              type="button"
                              onClick={startNewChildInscription}
                              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
                            >
                              <Plus className="h-4 w-4" />
                              Inscribir otro estudiante
                            </button>
                          )}

                          <Link
                            href="/"
                            className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            Volver al portal del colegio
                          </Link>
                        </div>
                      </div>
                    )}

                    {/* Debajo del comprobante: mostrar todas las inscripciones de esta cuenta */}
                    {isAuthenticated && tenantToken && (
                      <MyInscriptionsPanel
                        token={tenantToken}
                        items={myRequests}
                        loading={myRequestsLoading}
                        canStartNew={!isClosedWindow}
                        hasPlatformPortalAccess={hasPlatformPortalAccess}
                        onRefresh={async () => {
                    await loadMyInscriptions(tenantToken);
                  }}
                        onStartNewInscription={startNewChildInscription}
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </PublicShell>
  );
}
