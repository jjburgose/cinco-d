import { z } from 'zod';
import {
  ACADEMIC_PERIOD_STATUSES,
  ACADEMIC_YEAR_STATUSES,
  ACTIVITY_CATEGORIES,
  ACTIVITY_DELIVERY_MODES,
  ANNUAL_EXAM_MODES,
  ASSESSMENT_ATTEMPT_GRADING_RULES,
  ASSESSMENT_FEEDBACK_MODES,
  ASSESSMENT_SCORE_CONVERSION_MODES,
  ASSESSMENT_STATUSES,
  ATTENDANCE_STATUSES,
  BIOLOGICAL_SEX_VALUES,
  CERTIFICATE_MARGIN_PRESETS,
  CERTIFICATE_NUMERIC_SCORE_MODES,
  CERTIFICATE_PLAN_DEFAULTS,
  CERTIFICATE_PREVIOUS_YEARS_FILTERS,
  CERTIFICATE_SIGNATURE_ANCHORS,
  DEFAULT_CERTIFICATE_PRINT_LAYOUT,
  type CertificateGovernanceLimits,
  type CertificatePlanCode,
  type EffectiveCertificateGovernance,
  COMPONENT_SCOPE_TYPES,
  COORDINATOR_TYPES,
  DEFAULT_EDITABLE_FORMAT_FAMILIES,
  DEFAULT_QUALITATIVE_SCALE_PREESCOLAR,
  DOCUMENT_KINDS,
  DOCUMENT_TYPES,
  EDUCATION_LEVELS,
  ENROLLMENT_COMPLETE_SECTIONS,
  ENROLLMENT_ORIGIN_TYPES,
  ENROLLMENT_PROFILES,
  ENROLLMENT_STATUSES,
  FOOTER_PRESET_CODES,
  FORMAT_FAMILY_CODES,
  GRADE_ACTIVITY_KINDS,
  GRADING_MODEL_TYPES,
  GRADING_PROFILES,
  GUARDIAN_RELATIONSHIPS,
  HEADER_PRESET_CODES,
  INSTITUTION_CHARACTER_VALUES,
  isCertificateDocumentKind,
  LESSON_PLAN_APPROVAL_MODES,
  LESSON_PLAN_STATUSES,
  LESSON_PLAN_TARGET_SCOPES,
  LEVEL_EVALUATION_MODES,
  MEDIA_CHARACTERS,
  NATIONAL_PERFORMANCE_LEVELS,
  NORMATIVE_PRESETS,
  PDF_ORIENTATIONS,
  PDF_PAGE_FORMATS,
  PERFORMANCE_DIMENSIONS,
  PERIOD_RECOVERY_RULES,
  PUBLIC_ADMISSIONS_QUOTA_MODES,
  type PublicAdmissionsWindowStatus,
  type QualitativeScaleItem,
  QUESTION_DIFFICULTIES,
  QUESTION_SCOPES,
  QUESTION_TYPES,
  ROUNDING_MODES,
  SELF_REGISTER_ALLOWED_ROLES,
  SIGNATORY_CATEGORIES,
  SIGNATURE_LAYOUT_MODES,
  SIGNATURE_RENDER_MODES,
  SIGNATURE_SOURCE_TYPES,
  SIMAT_EDUCATION_MODES,
  SUBMISSION_STATUSES,
  TEMPLATE_CATEGORIES,
  TEMPLATE_EDUCATION_LEVELS,
  TEMPLATE_HEADER_FOOTER_MODES,
  TEMPLATE_RENDER_ENGINES,
} from '@cincod/shared-types';

export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Debe ingresar un correo electrónico válido')
  .max(255);

export const tenantSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/,
    'El slug debe tener entre 3 y 50 caracteres alfanuméricos en minúscula o guiones',
  );

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/, 'Color hexadecimal inválido (#RRGGBB)');

export const subscriptionPlanSchema = z.enum(['STARTER', 'STANDARD', 'PREMIUM', 'ENTERPRISE']);

export const provisionTenantSchema = z.object({
  slug: tenantSlugSchema,
  name: z.string().trim().min(3).max(200),
  subdomain: tenantSlugSchema.optional(),
  normativePreset: z.enum(NORMATIVE_PRESETS).default('COLOMBIA_MEN'),
  calendarType: z.enum(['CALENDAR_A', 'CALENDAR_B', 'CUSTOM']).default('CALENDAR_A'),
  countryCode: z.string().trim().length(2).toUpperCase().default('CO'),
  currencyCode: z.string().trim().length(3).toUpperCase().default('COP'),
  timezone: z.string().trim().min(3).max(64).default('America/Bogota'),
  locale: z.string().trim().min(2).max(16).default('es-CO'),
  subscriptionPlan: subscriptionPlanSchema.default('STANDARD'),
  maxStudents: z.number().int().min(50).max(100000).default(1500),
  storageQuotaMb: z.number().int().min(512).max(1048576).default(10240),
  allowedModuleCodes: z.array(z.string().min(2).max(64)).optional(),
  adminEmail: normalizedEmailSchema,
  adminFirstName: z.string().trim().min(2).max(100),
  adminLastName: z.string().trim().min(2).max(100),
  adminPassword: z.string().min(10).max(128).optional(),
});

export type ProvisionTenantInput = z.infer<typeof provisionTenantSchema>;

export const PREVIEWABLE_TENANT_ROLES = [
  'SCHOOL_ADMIN',
  'RECTOR',
  'ACADEMIC_COORDINATOR',
  'DISCIPLINE_COORDINATOR',
  'SECRETARY',
  'COUNSELOR',
  'TEACHER',
  'STUDENT',
  'GUARDIAN',
] as const;
export type PreviewableTenantRoleCode = (typeof PREVIEWABLE_TENANT_ROLES)[number];

export const rolePreviewRequestSchema = z.object({
  roleCode: z.enum(PREVIEWABLE_TENANT_ROLES),
  targetUserId: z.string().uuid('Usuario de vista previa inválido').nullable().optional(),
});
export type RolePreviewRequestInput = z.infer<typeof rolePreviewRequestSchema>;

/**
 * Campos editables por autogestión del usuario en "Mi Perfil".
 * Los datos oficiales de identidad (nombres, apellidos, tipo/número de documento y correo de acceso)
 * quedan bloqueados en servidor y solo pueden actualizarse en Secretaría Académica con soportes.
 */
export const userProfileUpdateSchema = z.object({
  phone: z
    .string()
    .trim()
    .max(40, 'El teléfono no debe superar 40 caracteres')
    .nullable()
    .optional(),
  specialty: z
    .string()
    .trim()
    .max(160, 'La especialidad no debe superar 160 caracteres')
    .nullable()
    .optional(),
  address: z
    .string()
    .trim()
    .max(255, 'La dirección no debe superar 255 caracteres')
    .nullable()
    .optional(),
  occupation: z
    .string()
    .trim()
    .max(120, 'La ocupación no debe superar 120 caracteres')
    .nullable()
    .optional(),
});
export type UserProfileUpdateInput = z.infer<typeof userProfileUpdateSchema>;

export const accessConfigUpdateSchema = z.object({
  allowPublicRegistration: z.boolean(),
  allowedSelfRegisterRoles: z.array(z.enum(SELF_REGISTER_ALLOWED_ROLES)).default([]),
  approvalMode: z.enum(['MANUAL_REVIEW', 'EMAIL_OTP_AUTO']),
  allowPasswordLogin: z.boolean().default(true),
  allowEmailOtpLogin: z.boolean().default(true),
  otpExpiryMinutes: z.number().int().min(3).max(30).default(10),
  otpMaxAttempts: z.number().int().min(1).max(5).default(3),
  requireHabeasDataConsent: z.boolean().default(true),
  habeasDataPolicyText: z.string().max(10000).optional(),
});

export type AccessConfigUpdateInput = z.infer<typeof accessConfigUpdateSchema>;

export const strongPasswordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(128)
  .regex(/[A-Z]/, 'Debe incluir al menos una letra mayúscula')
  .regex(/[a-z]/, 'Debe incluir al menos una letra minúscula')
  .regex(/[0-9]/, 'Debe incluir al menos un número');

export const securePasswordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(128, 'La contraseña no debe superar 128 caracteres')
  .refine((v) => !/\s/.test(v), 'La contraseña no puede contener espacios en blanco')
  .refine((v) => /[A-Z]/.test(v), 'Debe incluir al menos una letra mayúscula (A–Z)')
  .refine((v) => /[a-z]/.test(v), 'Debe incluir al menos una letra minúscula (a–z)')
  .refine((v) => /[0-9]/.test(v), 'Debe incluir al menos un número (0–9)')
  .refine(
    (v) => /[^A-Za-z0-9\s]/.test(v),
    'Debe incluir al menos un carácter especial (!@#$%&*._-)',
  );

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().max(128).optional(),
    newPassword: securePasswordSchema,
    confirmPassword: z.string().min(1, 'Confirma la nueva contraseña').max(128),
    revokeOtherSessions: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.newPassword !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'La confirmación no coincide con la nueva contraseña',
      });
    }
    if (data.currentPassword && data.currentPassword === data.newPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['newPassword'],
        message: 'La nueva contraseña debe ser diferente a la contraseña actual',
      });
    }
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export interface PasswordStrengthEvaluation {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Muy débil' | 'Débil' | 'Media' | 'Fuerte' | 'Muy segura';
  isValid: boolean;
  checks: {
    minLength: boolean;
    recommendedLength: boolean;
    hasUppercase: boolean;
    hasLowercase: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
    noSpaces: boolean;
    differentFromCurrent: boolean;
  };
}

export function evaluatePasswordStrength(
  password: string,
  currentPassword?: string,
): PasswordStrengthEvaluation {
  const checks = {
    minLength: password.length >= 8,
    recommendedLength: password.length >= 12,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9\s]/.test(password),
    noSpaces: password.length > 0 && !/\s/.test(password),
    differentFromCurrent:
      !currentPassword || password.length === 0 || password !== currentPassword,
  };

  const isValid =
    checks.minLength &&
    checks.hasUppercase &&
    checks.hasLowercase &&
    checks.hasNumber &&
    checks.hasSpecial &&
    checks.noSpaces &&
    checks.differentFromCurrent;

  if (!password) {
    return { score: 0, label: 'Muy débil', isValid: false, checks };
  }

  let points = 0;
  if (checks.minLength) points += 1;
  if (checks.recommendedLength) points += 1;
  if (checks.hasUppercase && checks.hasLowercase) points += 1;
  if (checks.hasNumber) points += 1;
  if (checks.hasSpecial) points += 1;
  if (password.length >= 16) points += 1;
  if (!checks.noSpaces || !checks.differentFromCurrent) {
    points = Math.min(points, 1);
  }

  let score: 0 | 1 | 2 | 3 | 4 = 1;
  let label: PasswordStrengthEvaluation['label'] = 'Débil';

  if (points <= 1) {
    score = 0;
    label = 'Muy débil';
  } else if (points === 2) {
    score = 1;
    label = 'Débil';
  } else if (points === 3 || !isValid) {
    score = 2;
    label = 'Media';
  } else if (points === 4) {
    score = 3;
    label = 'Fuerte';
  } else {
    score = 4;
    label = 'Muy segura';
  }

  return { score, label, isValid, checks };
}

export const loginPasswordSchema = z.object({
  email: normalizedEmailSchema,
  password: z.string().min(1, 'Ingrese su contraseña').max(128),
});

export const emailOtpRequestSchema = z.object({
  email: normalizedEmailSchema,
});

export const emailOtpVerifySchema = z.object({
  email: normalizedEmailSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'El código OTP debe tener 6 dígitos'),
});

export const passwordSetupSchema = z.object({
  email: normalizedEmailSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'El código OTP debe tener 6 dígitos'),
  newPassword: strongPasswordSchema,
});

export const publicRegisterGuardianPayloadSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES),
  documentNumber: z.string().trim().min(4, 'Documento mínimo 4 caracteres').max(40),
  firstName: z.string().trim().min(2, 'Nombre obligatorio').max(100),
  lastName: z.string().trim().min(2, 'Apellido obligatorio').max(100),
  phone: z.string().trim().max(40).nullable().optional(),
  email: normalizedEmailSchema.nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  relationship: z.enum(GUARDIAN_RELATIONSHIPS).default('ACUDIENTE_LEGAL'),
  isPrimaryGuardian: z.boolean().optional().default(true),
});

export const publicRegisterStudentPayloadSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES),
  documentNumber: z.string().trim().min(4, 'Documento mínimo 4 caracteres').max(40),
  firstName: z.string().trim().min(2, 'Primer nombre obligatorio').max(100),
  middleName: z.string().trim().max(100).nullable().optional(),
  lastName: z.string().trim().min(2, 'Primer apellido obligatorio').max(100),
  secondLastName: z.string().trim().max(100).nullable().optional(),
  birthDate: z
    .string()
    .trim()
    .min(8, 'Fecha de nacimiento inválida')
    .refine((val) => !Number.isNaN(Date.parse(val)), 'Fecha inválida'),
  biologicalSex: z.enum(BIOLOGICAL_SEX_VALUES).default('UNSPECIFIED'),
  relationship: z.enum(GUARDIAN_RELATIONSHIPS).default('ACUDIENTE_LEGAL'),
  isPrimaryGuardian: z.boolean().optional().default(true),
});

export const publicRegisterSchema = z.object({
  email: normalizedEmailSchema,
  firstName: z.string().trim().min(2, 'El primer nombre es obligatorio').max(100),
  middleName: z.string().trim().max(100).nullable().optional(),
  lastName: z.string().trim().min(2, 'El primer apellido es obligatorio').max(100),
  secondLastName: z.string().trim().max(100).nullable().optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(255).nullable().optional(),
  residenceZone: z.enum(['URBANA', 'RURAL']).nullable().optional(),
  documentType: z.enum(DOCUMENT_TYPES).optional(),
  documentNumber: z.string().trim().min(4).max(40).optional(),
  birthDate: z
    .string()
    .trim()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), 'Fecha inválida')
    .nullable()
    .optional(),
  biologicalSex: z.enum(BIOLOGICAL_SEX_VALUES).optional(),
  requestedRoleCode: z.enum(SELF_REGISTER_ALLOWED_ROLES),
  desiredAcademicYearId: z.string().uuid().nullable().optional(),
  desiredCampusId: z.string().uuid().nullable().optional(),
  desiredShiftId: z.string().uuid().nullable().optional(),
  desiredGradeLevelId: z.string().uuid().nullable().optional(),
  guardianData: publicRegisterGuardianPayloadSchema.nullable().optional(),
  studentData: publicRegisterStudentPayloadSchema.nullable().optional(),
  previousSchoolName: z.string().trim().max(180).nullable().optional(),
  previousGradeLabel: z.string().trim().max(80).nullable().optional(),
  epsName: z.string().trim().max(120).nullable().optional(),
  bloodType: z.string().trim().max(16).nullable().optional(),
  needsEducationalSupport: z.boolean().nullable().optional(),
  educationalSupportNote: z.string().trim().max(400).nullable().optional(),
  websiteHoneypot: z.string().max(120).optional(),
  habeasDataAccepted: z.boolean(),
});
export type PublicRegisterInput = z.infer<typeof publicRegisterSchema>;

export const publicAccountRequestOtpSchema = z.object({
  email: normalizedEmailSchema,
  mode: z.enum(['REGISTER', 'LOGIN']).default('REGISTER'),
  firstName: z.string().trim().min(2, 'Ingresa tus nombres').max(100).optional(),
  lastName: z.string().trim().min(2, 'Ingresa tus apellidos').max(100).optional(),
  phone: z.string().trim().max(40).optional(),
  habeasDataAccepted: z.boolean().optional(),
  websiteHoneypot: z.string().max(120).optional(),
});
export type PublicAccountRequestOtpInput = z.infer<typeof publicAccountRequestOtpSchema>;

export const publicAccountVerifyOtpSchema = z.object({
  email: normalizedEmailSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'El código OTP debe tener 6 dígitos'),
  firstName: z.string().trim().min(2, 'Ingresa tus nombres').max(100).optional(),
  lastName: z.string().trim().min(2, 'Ingresa tus apellidos').max(100).optional(),
  phone: z.string().trim().max(40).optional(),
  password: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v : undefined))
    .pipe(strongPasswordSchema.optional()),
  habeasDataAccepted: z.boolean().optional(),
});
export type PublicAccountVerifyOtpInput = z.infer<typeof publicAccountVerifyOtpSchema>;

export const publicRadicadoLookupSchema = z.object({
  radicadoCode: z
    .string()
    .trim()
    .min(6, 'Ingresa el código de radicado completo (ej. RAD-2027-123456)')
    .max(40)
    .transform((v) => v.toUpperCase()),
  documentLast4: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{4}$/, 'Ingresa los últimos 4 caracteres del documento')
    .transform((v) => v.toUpperCase()),
});
export type PublicRadicadoLookupInput = z.infer<typeof publicRadicadoLookupSchema>;

export const publicEnrollmentLookupSchema = z.object({
  documentNumber: z
    .string()
    .trim()
    .min(4, 'Ingresa el número de documento del estudiante (mínimo 4 caracteres)')
    .max(40, 'Número de documento demasiado largo')
    .transform((v) => v.replace(/[\s.-]+/g, '').toUpperCase())
    .refine(
      (v) => /^[A-Z0-9]{4,30}$/.test(v),
      'Ingresa solo letras o números en el documento del estudiante',
    ),
  birthDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Selecciona una fecha de nacimiento válida (AAAA-MM-DD)')
    .refine((v) => {
      const parsed = new Date(`${v}T00:00:00.000Z`);
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
    }, 'La fecha de nacimiento ingresada no es válida'),
  websiteHoneypot: z.string().max(100).optional(),
});
export type PublicEnrollmentLookupInput = z.infer<typeof publicEnrollmentLookupSchema>;

export const publicCancelRequestSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .optional()
  .default({});
export type PublicCancelRequestInput = z.infer<typeof publicCancelRequestSchema>;

export const approveRegistrationOptionsSchema = z
  .object({
    updateExistingGuardianContact: z.boolean().optional().default(true),
    createInscription: z.boolean().optional().default(true),
    academicYearId: z.string().uuid().nullable().optional(),
    academicGroupId: z.string().uuid().nullable().optional(),
  })
  .optional()
  .default({});
export type ApproveRegistrationOptionsInput = z.infer<typeof approveRegistrationOptionsSchema>;

export const schoolConfigUpdateSchema = z.object({
  officialName: z.string().trim().min(3).max(200).optional(),
  shortName: z.string().trim().min(2).max(80).optional(),
  slogan: z.string().trim().max(255).nullable().optional(),
  daneCode: z.string().trim().max(32).nullable().optional(),
  nit: z.string().trim().max(32).nullable().optional(),
  approvalResolution: z.string().trim().max(255).nullable().optional(),
  icfesCode: z.string().trim().max(32).nullable().optional(),
  normativePresetCode: z.string().trim().max(64).optional(),
  normativeRulesJson: z.record(z.union([z.boolean(), z.string(), z.number()])).optional(),
  calendarType: z.enum(['CALENDAR_A', 'CALENDAR_B', 'CUSTOM']).optional(),
  currencyCode: z.string().trim().length(3).toUpperCase().optional(),
  timezone: z.string().trim().max(64).optional(),
  locale: z.string().trim().max(16).optional(),
  brandPrimaryHex: hexColorSchema.optional(),
  brandSecondaryHex: hexColorSchema.optional(),
  brandAccentHex: hexColorSchema.optional(),
  brandHeaderBgHex: hexColorSchema.optional(),
  brandHeaderTextHex: hexColorSchema.optional(),
  rectorUserId: z.string().uuid().nullable().optional(),
  secretaryUserId: z.string().uuid().nullable().optional(),
  rectorName: z.string().trim().max(180).nullable().optional(),
  secretaryName: z.string().trim().max(180).nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  cityName: z.string().trim().max(120).nullable().optional(),
  departmentName: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  publicEmail: normalizedEmailSchema.nullable().optional(),
  websiteUrl: z.string().trim().max(255).nullable().optional(),
});

export const campusCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'El código de sede debe tener al menos 2 caracteres')
    .max(32)
    .regex(/^[A-Z0-9_-]+$/, 'Usa solo letras mayúsculas, números, guion o guion bajo'),
  name: z.string().trim().min(3, 'El nombre de la sede debe tener al menos 3 caracteres').max(150),
  daneCampusCode: z.string().trim().max(32).nullable().optional(),
  icfesCode: z.string().trim().max(32).nullable().optional(),
  institutionCharacter: z.enum(INSTITUTION_CHARACTER_VALUES).nullable().optional(),
  simatConsecutive: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  cityName: z.string().trim().max(120).nullable().optional(),
  departmentName: z.string().trim().max(120).nullable().optional(),
  divipolaMunicipality: z.string().trim().max(10).nullable().optional(),
  zoneType: z.enum(['URBANA', 'RURAL']).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  email: normalizedEmailSchema.nullable().optional(),
  scheduleInfo: z.string().trim().max(200).nullable().optional(),
  coordinatorUserId: z.string().uuid().nullable().optional(),
  isMain: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
});

export type CampusCreateInput = z.infer<typeof campusCreateSchema>;

export const campusUpdateSchema = campusCreateSchema.partial();

export type CampusUpdateInput = z.infer<typeof campusUpdateSchema>;

export const pqrsCreateSchema = z.object({
  pqrsType: z.enum(['PETITION', 'COMPLAINT', 'CLAIM', 'SUGGESTION', 'CONTACT']),
  senderName: z.string().trim().min(2).max(180),
  senderEmail: normalizedEmailSchema,
  senderPhone: z.string().trim().max(40).optional(),
  subject: z.string().trim().min(4).max(220),
  message: z.string().trim().min(10).max(5000),
});

export const tenantSubscriptionUpdateSchema = z.object({
  name: z.string().trim().min(3).max(200).optional(),
  subscriptionPlan: subscriptionPlanSchema.optional(),
  subscriptionStartsAt: z.string().datetime().nullable().optional(),
  subscriptionEndsAt: z.string().datetime().nullable().optional(),
  maxStudents: z.number().int().min(50).max(100000).optional(),
  storageQuotaMb: z.number().int().min(512).max(1048576).optional(),
  customDomain: z.string().trim().max(255).nullable().optional(),
  contactName: z.string().trim().max(180).nullable().optional(),
  contactEmail: normalizedEmailSchema.nullable().optional(),
  contactPhone: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
});

export type TenantSubscriptionUpdateInput = z.infer<typeof tenantSubscriptionUpdateSchema>;

export const tenantEntitlementsUpdateSchema = z.object({
  entitlements: z.array(
    z.object({
      moduleCode: z.string().min(2).max(64),
      isAllowed: z.boolean(),
      reason: z.string().trim().max(255).nullable().optional(),
      enableInTenant: z.boolean().optional(),
    }),
  ),
});

export type TenantEntitlementsUpdateInput = z.infer<typeof tenantEntitlementsUpdateSchema>;

export const tenantTemplatesUpdateSchema = z.object({
  templates: z.array(
    z.object({
      packageId: z.string().uuid(),
      isAllowed: z.boolean(),
    }),
  ),
});

export type TenantTemplatesUpdateInput = z.infer<typeof tenantTemplatesUpdateSchema>;

export const globalModuleUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  category: z.string().trim().min(2).max(64).optional(),
  minPlan: subscriptionPlanSchema.optional(),
  defaultOn: z.boolean().optional(),
});

export type GlobalModuleUpdateInput = z.infer<typeof globalModuleUpdateSchema>;

export const superAdminRoleSchema = z.enum([
  'ROOT_SUPER_ADMIN',
  'PLATFORM_OPERATOR',
  'SUPPORT_AUDITOR',
]);

export const createSuperAdminSchema = z.object({
  email: normalizedEmailSchema,
  fullName: z.string().trim().min(3, 'El nombre completo debe tener al menos 3 caracteres').max(180),
  role: superAdminRoleSchema.default('PLATFORM_OPERATOR'),
  password: strongPasswordSchema.optional(),
});

export type CreateSuperAdminInput = z.infer<typeof createSuperAdminSchema>;

export const updateSuperAdminSchema = z.object({
  fullName: z.string().trim().min(3).max(180).optional(),
  role: superAdminRoleSchema.optional(),
  isActive: z.boolean().optional(),
  password: strongPasswordSchema.optional(),
});

export type UpdateSuperAdminInput = z.infer<typeof updateSuperAdminSchema>;

// =============================================================================
// FASE 4: ESTRUCTURA ACADÉMICA, CARGA DOCENTE Y MATRÍCULAS (SIMAT / SIMPADE)
// =============================================================================

const upperCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, 'El código es obligatorio')
  .max(32, 'Máximo 32 caracteres')
  .regex(/^[A-Z0-9_-]+$/, 'Usa solo letras mayúsculas, números, guion o guion bajo');

const timeHHmmSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato de hora inválido (HH:mm)');

const dateStringSchema = z
  .string()
  .trim()
  .min(8, 'Debe ingresar una fecha válida (AAAA-MM-DD)')
  .refine((val) => !Number.isNaN(Date.parse(val)), 'Fecha inválida');

// 1. Años lectivos (aca_anios_lectivos)
const academicYearBaseSchema = z.object({
  yearCode: z.coerce
    .number()
    .int('El año debe ser un número entero')
    .min(2000, 'Año mínimo 2000')
    .max(2100, 'Año máximo 2100'),
  name: z.string().trim().min(3, 'El nombre debe tener al menos 3 caracteres').max(80),
  startsAt: dateStringSchema,
  endsAt: dateStringSchema,
  status: z.enum(ACADEMIC_YEAR_STATUSES).optional(),
  isCurrent: z.boolean().optional(),
  isClosed: z.boolean().optional(),
});

export const academicYearCreateSchema = academicYearBaseSchema
  .extend({
    cloneGroupsFromYearId: z.string().uuid('Año origen para clonar grupos inválido').nullable().optional(),
    copyHomeroomTeachers: z.boolean().optional().default(false),
    copyCoordinators: z.boolean().optional().default(true),
    clonePeriodsFromYearId: z.string().uuid('Año origen para clonar periodos inválido').nullable().optional(),
  })
  .refine((data) => Date.parse(data.endsAt) > Date.parse(data.startsAt), {
    message: 'La fecha de finalización debe ser posterior a la fecha de inicio',
    path: ['endsAt'],
  });
export type AcademicYearCreateInput = z.infer<typeof academicYearCreateSchema>;

export const academicYearUpdateSchema = academicYearBaseSchema.partial().refine(
  (data) => {
    if (data.startsAt && data.endsAt) {
      return Date.parse(data.endsAt) > Date.parse(data.startsAt);
    }
    return true;
  },
  {
    message: 'La fecha de finalización debe ser posterior a la fecha de inicio',
    path: ['endsAt'],
  },
);
export type AcademicYearUpdateInput = z.infer<typeof academicYearUpdateSchema>;

// 2. Jornadas (aca_jornadas)
export const shiftCreateSchema = z.object({
  code: upperCodeSchema,
  name: z.string().trim().min(2, 'El nombre de la jornada debe tener al menos 2 caracteres').max(80),
  simatCode: z.string().trim().max(16).nullable().optional(),
  startsTime: timeHHmmSchema.nullable().optional(),
  endsTime: timeHHmmSchema.nullable().optional(),
  isActive: z.boolean().optional().default(true),
});
export type ShiftCreateInput = z.infer<typeof shiftCreateSchema>;

export const shiftUpdateSchema = shiftCreateSchema.partial();
export type ShiftUpdateInput = z.infer<typeof shiftUpdateSchema>;

// 3. Grados / CLEI (aca_grados)
export const gradeLevelCreateSchema = z.object({
  code: upperCodeSchema,
  name: z.string().trim().min(2, 'El nombre del grado debe tener al menos 2 caracteres').max(100),
  simatGradeCode: z.string().trim().max(16).nullable().optional(),
  educationLevel: z.enum(EDUCATION_LEVELS).default('BASICA_PRIMARIA'),
  educationMode: z.enum(SIMAT_EDUCATION_MODES).default('TRADITIONAL'),
  mediaCharacter: z.enum(MEDIA_CHARACTERS).default('NOT_APPLICABLE'),
  specialtyCode: z.string().trim().max(64).nullable().optional(),
  methodologyCode: z.string().trim().max(64).nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().optional().default(true),
});
export type GradeLevelCreateInput = z.infer<typeof gradeLevelCreateSchema>;

export const gradeLevelUpdateSchema = gradeLevelCreateSchema.partial();
export type GradeLevelUpdateInput = z.infer<typeof gradeLevelUpdateSchema>;

// 3.5 Catálogo Maestro de Grupos (aca_catalogo_grupos — Códigos SIMAT 01, 02, 03...)
export const simatGroupCodeSchema = z
  .string()
  .trim()
  .transform((val) => (/^\d$/.test(val) ? val.padStart(2, '0') : val.toUpperCase()))
  .refine((val) => /^\d{2,4}$/.test(val), {
    message: 'El código SIMAT del grupo debe ser numérico de 2 a 4 dígitos (ej. 01, 02, 03).',
  });

export const groupCatalogCreateSchema = z.object({
  code: simatGroupCodeSchema,
  name: z
    .union([z.string().trim().max(80, 'El nombre del grupo no debe superar 80 caracteres'), z.null()])
    .optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().optional().default(true),
});
export type GroupCatalogCreateInput = z.infer<typeof groupCatalogCreateSchema>;

export const groupCatalogUpdateSchema = groupCatalogCreateSchema.partial().extend({
  syncGroupNames: z.boolean().optional(),
});
export type GroupCatalogUpdateInput = z.infer<typeof groupCatalogUpdateSchema>;

// 4. Grupos Académicos (aca_grupos)
export const academicGroupCreateSchema = z.object({
  academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
  campusId: z.string().uuid('Debe seleccionar una sede válida'),
  shiftId: z.string().uuid('Debe seleccionar una jornada válida'),
  gradeLevelId: z.string().uuid('Debe seleccionar un grado válido'),
  code: upperCodeSchema,
  name: z
    .union([z.string().trim().max(80, 'El nombre del grupo no debe superar 80 caracteres'), z.null()])
    .optional(),
  homeroomTeacherId: z.string().uuid('Docente director inválido').nullable().optional(),
  maxCapacity: z.coerce
    .number()
    .int('El cupo máximo debe ser un entero')
    .min(1, 'El cupo mínimo es 1 estudiante')
    .max(200, 'El cupo máximo permitido es 200 estudiantes')
    .default(40),
  isActive: z.boolean().optional().default(true),
});
export type AcademicGroupCreateInput = z.infer<typeof academicGroupCreateSchema>;

export const academicGroupUpdateSchema = academicGroupCreateSchema.partial();
export type AcademicGroupUpdateInput = z.infer<typeof academicGroupUpdateSchema>;

export const academicGroupBulkGenerateSchema = z.object({
  academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
  campusIds: z.array(z.string().uuid()).min(1, 'Seleccione al menos una sede educativa'),
  shiftIds: z.array(z.string().uuid()).min(1, 'Seleccione al menos una jornada'),
  gradeLevelIds: z.array(z.string().uuid()).min(1, 'Seleccione al menos un grado/CLEI'),
  groupCodes: z
    .array(upperCodeSchema)
    .min(1, 'Indique al menos un código de grupo (ej. A, B, 01)')
    .max(20, 'Máximo 20 códigos de grupo por operación'),
  maxCapacity: z.coerce.number().int().min(1).max(200).default(40),
  includeCampusInName: z.boolean().optional().default(false),
});
export type AcademicGroupBulkGenerateInput = z.infer<typeof academicGroupBulkGenerateSchema>;

export const academicGroupCloneYearSchema = z.object({
  sourceAcademicYearId: z.string().uuid('Año lectivo origen inválido'),
  targetAcademicYearId: z.string().uuid('Año lectivo destino inválido'),
  campusIds: z.array(z.string().uuid()).optional(),
  copyHomeroomTeachers: z.boolean().optional().default(false),
  copyCoordinators: z.boolean().optional().default(true),
});
export type AcademicGroupCloneYearInput = z.infer<typeof academicGroupCloneYearSchema>;

export const academicGroupBulkUpdateSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid('ID de grupo inválido'),
        maxCapacity: z.coerce.number().int().min(1).max(200).optional(),
        homeroomTeacherId: z.string().uuid('Docente inválido').nullable().optional(),
        isActive: z.boolean().optional(),
      }),
    )
    .min(1, 'Debe enviar al menos un grupo para actualizar')
    .max(200),
});
export type AcademicGroupBulkUpdateInput = z.infer<typeof academicGroupBulkUpdateSchema>;

export const academicGroupBulkDeleteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Seleccione al menos un grupo para eliminar').max(500),
});
export type AcademicGroupBulkDeleteInput = z.infer<typeof academicGroupBulkDeleteSchema>;

// 5. Áreas Académicas (aca_areas)
export const areaCreateSchema = z.object({
  code: upperCodeSchema,
  name: z.string().trim().min(2, 'El nombre del área debe tener al menos 2 caracteres').max(140),
  isMandatory: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
});
export type AreaCreateInput = z.infer<typeof areaCreateSchema>;

export const areaUpdateSchema = areaCreateSchema.partial();
export type AreaUpdateInput = z.infer<typeof areaUpdateSchema>;

// 6. Asignaturas (aca_asignaturas)
export const subjectCreateSchema = z.object({
  areaId: z.string().uuid('Debe seleccionar un área válida'),
  code: upperCodeSchema,
  name: z.string().trim().min(2, 'El nombre de la asignatura debe tener al menos 2 caracteres').max(140),
  description: z.string().trim().max(2000).nullable().optional(),
  isActive: z.boolean().optional().default(true),
});
export type SubjectCreateInput = z.infer<typeof subjectCreateSchema>;

export const subjectUpdateSchema = subjectCreateSchema.partial();
export type SubjectUpdateInput = z.infer<typeof subjectUpdateSchema>;

// 7. Malla Curricular (aca_mallas_curriculares)
export const curriculumPlanCreateSchema = z.object({
  academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
  gradeLevelId: z.string().uuid('Debe seleccionar un grado válido'),
  subjectId: z.string().uuid('Debe seleccionar una asignatura válida'),
  weeklyHours: z.coerce
    .number()
    .int('La intensidad horaria debe ser un número entero')
    .min(1, 'Mínimo 1 hora semanal')
    .max(40, 'Máximo 40 horas semanales')
    .default(1),
  areaWeightPct: z.coerce
    .number()
    .min(0.01, 'El porcentaje en el área debe ser mayor a 0%')
    .max(100, 'El porcentaje en el área no puede superar 100%')
    .default(100),
  isRequired: z.boolean().optional().default(true),
});
export type CurriculumPlanCreateInput = z.infer<typeof curriculumPlanCreateSchema>;

export const curriculumPlanUpdateSchema = curriculumPlanCreateSchema
  .pick({ weeklyHours: true, areaWeightPct: true, isRequired: true })
  .partial();
export type CurriculumPlanUpdateInput = z.infer<typeof curriculumPlanUpdateSchema>;

export const curriculumPlanCloneSchema = z.object({
  sourceAcademicYearId: z.string().uuid('Año lectivo origen inválido'),
  targetAcademicYearId: z.string().uuid('Año lectivo destino inválido'),
  gradeLevelId: z.string().uuid().optional(),
});
export type CurriculumPlanCloneInput = z.infer<typeof curriculumPlanCloneSchema>;

// 8. Docentes (aca_docentes) y Carga Docente (aca_carga_docente)
export const teacherProfileCreateSchema = z.object({
  userId: z.string().uuid('Debe seleccionar un usuario válido'),
  employeeCode: z.string().trim().max(40).nullable().optional(),
  specialty: z.string().trim().max(160).nullable().optional(),
  scalingGrade: z.string().trim().max(40).nullable().optional(),
  isActive: z.boolean().optional().default(true),
});
export type TeacherProfileCreateInput = z.infer<typeof teacherProfileCreateSchema>;

export const teacherProfileUpdateSchema = teacherProfileCreateSchema
  .omit({ userId: true })
  .partial();
export type TeacherProfileUpdateInput = z.infer<typeof teacherProfileUpdateSchema>;

export const teacherAssignmentCreateSchema = z.object({
  teacherId: z.string().uuid('Debe seleccionar un docente válido'),
  academicGroupId: z.string().uuid('Debe seleccionar un grupo válido'),
  subjectId: z.string().uuid('Debe seleccionar una asignatura válida'),
  weeklyHours: z.coerce
    .number()
    .int('Las horas semanales deben ser un número entero')
    .min(1, 'Mínimo 1 hora semanal')
    .max(40, 'Máximo 40 horas semanales')
    .default(1),
  isActive: z.boolean().optional().default(true),
});
export type TeacherAssignmentCreateInput = z.infer<typeof teacherAssignmentCreateSchema>;

export const teacherAssignmentUpdateSchema = z.object({
  teacherId: z.string().uuid().optional(),
  weeklyHours: z.coerce.number().int().min(1).max(40).optional(),
  isActive: z.boolean().optional(),
});
export type TeacherAssignmentUpdateInput = z.infer<typeof teacherAssignmentUpdateSchema>;

export const teacherAssignmentBatchItemSchema = z.object({
  academicGroupId: z.string().uuid('Debe seleccionar un grupo válido'),
  subjectId: z.string().uuid('Debe seleccionar una asignatura válida'),
  teacherId: z.string().uuid('Debe seleccionar un docente válido').nullable(),
  weeklyHours: z.coerce.number().int().min(1).max(40).optional(),
});
export type TeacherAssignmentBatchItemInput = z.infer<typeof teacherAssignmentBatchItemSchema>;

export const teacherAssignmentHomeroomBatchItemSchema = z.object({
  academicGroupId: z.string().uuid('Debe seleccionar un grupo válido'),
  homeroomTeacherId: z.string().uuid('Debe seleccionar un docente válido').nullable(),
});
export type TeacherAssignmentHomeroomBatchItemInput = z.infer<
  typeof teacherAssignmentHomeroomBatchItemSchema
>;

export const teacherAssignmentBatchSaveSchema = z
  .object({
    academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
    assignments: z.array(teacherAssignmentBatchItemSchema).max(600).default([]),
    homeroomChanges: z.array(teacherAssignmentHomeroomBatchItemSchema).max(200).default([]),
  })
  .refine((data) => data.assignments.length > 0 || data.homeroomChanges.length > 0, {
    message: 'Debes marcar al menos una asignación de asignatura o dirección de grupo para guardar.',
  });
export type TeacherAssignmentBatchSaveInput = z.infer<typeof teacherAssignmentBatchSaveSchema>;

// 9. Estudiantes (est_estudiantes — Ficha Integral SIMAT / Decreto 1421)
export const studentCreateSchema = z.object({
  userId: z.string().uuid().nullable().optional(),
  studentCode: z.string().trim().toUpperCase().max(40).optional(),
  documentType: z.enum(DOCUMENT_TYPES, {
    errorMap: () => ({ message: 'Debe seleccionar un tipo de documento válido' }),
  }),
  documentNumber: z
    .string()
    .trim()
    .min(4, 'El número de documento debe tener al menos 4 caracteres')
    .max(40),
  expDepartmentCode: z.string().trim().max(10).nullable().optional(),
  expMunicipalityCode: z.string().trim().max(10).nullable().optional(),
  firstName: z.string().trim().min(2, 'El primer nombre es obligatorio').max(100),
  middleName: z.string().trim().max(100).nullable().optional(),
  lastName: z.string().trim().min(2, 'El primer apellido es obligatorio').max(100),
  secondLastName: z.string().trim().max(100).nullable().optional(),
  birthDate: dateStringSchema,
  biologicalSex: z.enum(BIOLOGICAL_SEX_VALUES).default('UNSPECIFIED'),
  birthCountryCode: z.string().trim().length(2).toUpperCase().default('CO'),
  birthDivipolaCode: z.string().trim().max(10).nullable().optional(),
  // Campos SIMAT / Decreto 1421 (opcionales y adaptables por colegio)
  residenceAddress: z.string().trim().max(255).nullable().optional(),
  residenceDivipola: z.string().trim().max(10).nullable().optional(),
  residenceZone: z.enum(['URBANA', 'RURAL']).nullable().optional(),
  stratum: z.coerce.number().int().min(0).max(6).nullable().optional(),
  sisbenGroup: z.string().trim().max(16).nullable().optional(),
  epsName: z.string().trim().max(120).nullable().optional(),
  bloodType: z
    .enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'])
    .nullable()
    .optional(),
  ethnicGroup: z.string().trim().max(80).nullable().optional(),
  indigenousReserve: z.string().trim().max(120).nullable().optional(),
  disabilityType: z.string().trim().max(120).nullable().optional(),
  exceptionalAbility: z.string().trim().max(120).nullable().optional(),
  conflictVictim: z.boolean().optional().default(false),
  hasPiar: z.boolean().optional().default(false),
});
export type StudentCreateInput = z.infer<typeof studentCreateSchema>;

export const studentUpdateSchema = studentCreateSchema.partial();
export type StudentUpdateInput = z.infer<typeof studentUpdateSchema>;

// 10. Acudientes (est_acudientes) y Vínculo (est_estudiante_acudientes)
export const guardianCreateSchema = z.object({
  userId: z.string().uuid().nullable().optional(),
  documentType: z.enum(DOCUMENT_TYPES, {
    errorMap: () => ({ message: 'Debe seleccionar un tipo de documento válido' }),
  }),
  documentNumber: z
    .string()
    .trim()
    .min(4, 'El número de documento debe tener al menos 4 caracteres')
    .max(40),
  firstName: z.string().trim().min(2, 'El nombre es obligatorio').max(100),
  lastName: z.string().trim().min(2, 'El apellido es obligatorio').max(100),
  email: normalizedEmailSchema.nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  educationLevel: z.string().trim().max(80).nullable().optional(),
  occupation: z.string().trim().max(120).nullable().optional(),
});
export type GuardianCreateInput = z.infer<typeof guardianCreateSchema>;

export const guardianUpdateSchema = guardianCreateSchema.partial();
export type GuardianUpdateInput = z.infer<typeof guardianUpdateSchema>;

export const studentGuardianLinkSchema = z.object({
  guardianId: z.string().uuid('Debe seleccionar un acudiente válido'),
  relationship: z.enum(GUARDIAN_RELATIONSHIPS).default('ACUDIENTE_LEGAL'),
  isPrimaryGuardian: z.boolean().optional().default(false),
  isFinancialPayer: z.boolean().optional().default(false),
  canPickUp: z.boolean().optional().default(true),
  updateContact: z
    .object({
      address: z.string().trim().max(255).nullable().optional(),
      phone: z.string().trim().max(40).nullable().optional(),
      email: normalizedEmailSchema.nullable().optional(),
      occupation: z.string().trim().max(120).nullable().optional(),
      educationLevel: z.string().trim().max(80).nullable().optional(),
    })
    .optional(),
});
export type StudentGuardianLinkInput = z.infer<typeof studentGuardianLinkSchema>;

export const studentGuardianInlineUpsertSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('EXISTING'),
    guardianId: z.string().uuid('Debe seleccionar un acudiente existente'),
    relationship: z.enum(GUARDIAN_RELATIONSHIPS).default('ACUDIENTE_LEGAL'),
    isPrimaryGuardian: z.boolean().optional().default(true),
    isFinancialPayer: z.boolean().optional().default(false),
    canPickUp: z.boolean().optional().default(true),
    updateContact: z
      .object({
        address: z.string().trim().max(255).nullable().optional(),
        phone: z.string().trim().max(40).nullable().optional(),
        email: normalizedEmailSchema.nullable().optional(),
        occupation: z.string().trim().max(120).nullable().optional(),
        educationLevel: z.string().trim().max(80).nullable().optional(),
      })
      .optional(),
  }),
  z.object({
    mode: z.literal('NEW'),
    documentType: z.enum(DOCUMENT_TYPES),
    documentNumber: z.string().trim().min(4, 'Documento mínimo 4 caracteres').max(40),
    firstName: z.string().trim().min(2, 'El nombre del acudiente es obligatorio').max(100),
    lastName: z.string().trim().min(2, 'El apellido del acudiente es obligatorio').max(100),
    email: normalizedEmailSchema.nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(255).nullable().optional(),
    educationLevel: z.string().trim().max(80).nullable().optional(),
    occupation: z.string().trim().max(120).nullable().optional(),
    relationship: z.enum(GUARDIAN_RELATIONSHIPS).default('ACUDIENTE_LEGAL'),
    isPrimaryGuardian: z.boolean().optional().default(true),
    isFinancialPayer: z.boolean().optional().default(false),
    canPickUp: z.boolean().optional().default(true),
  }),
]);
export type StudentGuardianInlineUpsertInput = z.infer<typeof studentGuardianInlineUpsertSchema>;

export const basicStudentInlineSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES),
  documentNumber: z.string().trim().min(4, 'El número de documento debe tener al menos 4 caracteres').max(40),
  firstName: z.string().trim().min(2, 'El primer nombre es obligatorio').max(100),
  middleName: z.string().trim().max(100).nullable().optional(),
  lastName: z.string().trim().min(2, 'El primer apellido es obligatorio').max(100),
  secondLastName: z.string().trim().max(100).nullable().optional(),
  birthDate: dateStringSchema,
  biologicalSex: z.enum(BIOLOGICAL_SEX_VALUES).default('UNSPECIFIED'),
  residenceAddress: z.string().trim().max(255).nullable().optional(),
  residenceZone: z.enum(['URBANA', 'RURAL']).nullable().optional(),
});
export type BasicStudentInlineInput = z.infer<typeof basicStudentInlineSchema>;

// 11. Perfil SIMPADE (est_perfiles_simpade — factores sensibles cifrados AES-256-GCM)
export const simpadeProfileUpsertSchema = z.object({
  housingType: z.string().trim().max(64).nullable().optional(),
  hasInternet: z.boolean().nullable().optional(),
  hasComputerOrTablet: z.boolean().nullable().optional(),
  commuteMinutes: z.coerce.number().int().min(0).max(480).nullable().optional(),
  householdSize: z.coerce.number().int().min(1).max(30).nullable().optional(),
  priorAbsencesCount: z.coerce.number().int().min(0).max(365).optional().default(0),
  sensitiveNotes: z.string().trim().max(5000).nullable().optional(),
});
export type SimpadeProfileUpsertInput = z.infer<typeof simpadeProfileUpsertSchema>;

// 11.5 Inscripciones internas (módulo admissions) y Formalización a Matrícula
export const inscriptionCreateSchema = z
  .object({
    academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
    campusId: z.string().uuid('Debe seleccionar una sede educativa válida'),
    shiftId: z.string().uuid('Debe seleccionar una jornada válida'),
    gradeLevelId: z.string().uuid('Debe seleccionar un grado válido'),
    academicGroupId: z.string().uuid('Grupo inválido').nullable().optional(),
    existingStudentId: z.string().uuid('Estudiante inválido').nullable().optional(),
    student: basicStudentInlineSchema.nullable().optional(),
    guardian: studentGuardianInlineUpsertSchema.nullable().optional(),
    previousInstitution: z.string().trim().max(180).nullable().optional(),
    isTransferStudent: z.boolean().optional().default(false),
    entryPeriodNumber: z.number().int().min(1).max(12).nullable().optional(),
    status: z.enum(['INSCRITO', 'MATRICULADO']).default('INSCRITO'),
  })
  .refine((d) => Boolean(d.existingStudentId) || Boolean(d.student), {
    message: 'Debe seleccionar un estudiante existente o ingresar los datos básicos del documento',
    path: ['student'],
  })
  .refine((d) => !d.isTransferStudent || (d.entryPeriodNumber !== null && d.entryPeriodNumber !== undefined), {
    message: 'Indica el periodo al que ingresa el estudiante trasladado de otra institución',
    path: ['entryPeriodNumber'],
  });
export type InscriptionCreateInput = z.infer<typeof inscriptionCreateSchema>;

export const enrollmentFormalizeSchema = z.object({
  academicGroupId: z.string().uuid('Debe seleccionar un grupo académico válido').optional(),
  simatExternalId: z.string().trim().max(64).nullable().optional(),
  isRepeating: z.boolean().optional(),
  isOverAge: z.boolean().optional(),
  receivesPae: z.boolean().optional(),
  usesSchoolTransport: z.boolean().optional(),
  previousInstitution: z.string().trim().max(180).nullable().optional(),
  isTransferStudent: z.boolean().optional(),
  entryPeriodNumber: z.number().int().min(1).max(12).nullable().optional(),
  simpadeProfile: simpadeProfileUpsertSchema.optional(),
  guardian: studentGuardianInlineUpsertSchema.nullable().optional(),
});
export type EnrollmentFormalizeInput = z.infer<typeof enrollmentFormalizeSchema>;

export const inscriptionUpdateGroupSchema = z.object({
  academicGroupId: z.string().uuid('Debe seleccionar un grupo académico válido'),
  allowGradeChange: z.boolean().optional().default(false),
});
export type InscriptionUpdateGroupInput = z.infer<typeof inscriptionUpdateGroupSchema>;

export const enrollmentQuickGuardianSchema = z.object({
  guardian: studentGuardianInlineUpsertSchema,
});
export type EnrollmentQuickGuardianInput = z.infer<typeof enrollmentQuickGuardianSchema>;

export const yearEndPromotionBatchSchema = z.object({
  academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
  items: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('ID de matrícula inválido'),
        targetStatus: z.enum(['PROMOVIDO', 'REPROBADO', 'GRADUADO']),
      }),
    )
    .min(1, 'Debe seleccionar al menos un estudiante')
    .max(500, 'Máximo 500 estudiantes por lote de cierre/promoción'),
});
export type YearEndPromotionBatchInput = z.infer<typeof yearEndPromotionBatchSchema>;

export const promotionExecuteBatchSchema = z.object({
  sourceAcademicYearId: z.string().uuid('Debe indicar el año lectivo vigente (origen)'),
  targetAcademicYearId: z.string().uuid('Debe indicar el año lectivo en inscripción (destino)'),
  items: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('ID de matrícula inválido'),
        decision: z.enum(['PROMOVIDO', 'REPROBADO', 'GRADUADO']),
        targetAcademicGroupId: z.string().uuid('Grupo destino inválido').nullable().optional(),
        skipNextYearInscription: z.boolean().optional().default(false),
      }),
    )
    .min(1, 'Debe seleccionar al menos un estudiante')
    .max(500, 'Máximo 500 estudiantes por lote de promoción'),
});
export type PromotionExecuteBatchInput = z.infer<typeof promotionExecuteBatchSchema>;

export const enrollmentRequirementLevelEnum = z.enum([
  'PREESCOLAR',
  'BASICA_PRIMARIA',
  'BASICA_SECUNDARIA',
  'MEDIA',
  'CLEI',
  'NO_APLICA',
  'TODOS',
]);

export const enrollmentRequirementCreateSchema = z.object({
  educationLevel: enrollmentRequirementLevelEnum,
  description: z
    .string()
    .trim()
    .min(3, 'La descripción del requisito debe tener al menos 3 caracteres')
    .max(500, 'Máximo 500 caracteres'),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
  showOnPublicPortal: z.boolean().default(true),
});
export type EnrollmentRequirementCreateInput = z.infer<typeof enrollmentRequirementCreateSchema>;

export const enrollmentRequirementUpdateSchema = enrollmentRequirementCreateSchema.partial();
export type EnrollmentRequirementUpdateInput = z.infer<typeof enrollmentRequirementUpdateSchema>;

export const enrollmentRequirementsCheckUpsertSchema = z.object({
  requirementsCategory: enrollmentRequirementLevelEnum.nullable().optional(),
  observations: z.string().trim().max(4000, 'Máximo 4000 caracteres').nullable().optional(),
  checks: z
    .array(
      z.object({
        requirementId: z.string().uuid('ID de requisito inválido'),
        isSubmitted: z.boolean(),
      }),
    )
    .max(200),
});
export type EnrollmentRequirementsCheckUpsertInput = z.infer<
  typeof enrollmentRequirementsCheckUpsertSchema
>;

export const enrollmentBulkFormalizeSchema = z.object({
  enrollmentIds: z
    .array(z.string().uuid('ID de inscripción inválido'))
    .min(1, 'Debe seleccionar al menos un estudiante inscrito')
    .max(200, 'Máximo 200 estudiantes por lote de formalización'),
  targetAcademicGroupId: z
    .string()
    .uuid('Debe seleccionar un grupo destino válido')
    .nullable()
    .optional(),
});
export type EnrollmentBulkFormalizeInput = z.infer<typeof enrollmentBulkFormalizeSchema>;

export const enrollmentContinuityBatchSchema = z
  .object({
    sourceAcademicYearId: z.string().uuid('Debe seleccionar el año lectivo origen'),
    targetAcademicYearId: z.string().uuid('Debe seleccionar el año lectivo destino'),
    allowEnrolledPrePromotion: z.boolean().optional().default(false),
    items: z
      .array(
        z.object({
          sourceEnrollmentId: z.string().uuid('ID de matrícula origen inválido'),
          targetAcademicGroupId: z.string().uuid('Debe seleccionar un grupo destino válido'),
        }),
      )
      .min(1, 'Debe seleccionar al menos un estudiante para registrar como inscrito')
      .max(300, 'Máximo 300 estudiantes por lote de continuidad'),
  })
  .refine((d) => d.sourceAcademicYearId !== d.targetAcademicYearId, {
    message: 'El año lectivo destino debe ser diferente al año lectivo origen',
    path: ['targetAcademicYearId'],
  });
export type EnrollmentContinuityBatchInput = z.infer<typeof enrollmentContinuityBatchSchema>;

export const enrollmentOriginTypeSchema = z.enum(ENROLLMENT_ORIGIN_TYPES);

// 12. Matrículas (est_matriculas — con control de cupos FOR UPDATE; directa o desde inscrito)
export const enrollmentCreateSchema = z
  .object({
    studentId: z.string().uuid('Debe seleccionar un estudiante válido').optional(),
    student: basicStudentInlineSchema.optional(),
    guardian: studentGuardianInlineUpsertSchema.nullable().optional(),
    academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
    academicGroupId: z.string().uuid('Debe seleccionar un grupo académico válido'),
    enrollmentCode: z.string().trim().toUpperCase().max(40).optional(),
    status: z.enum(['INSCRITO', 'MATRICULADO']).optional().default('MATRICULADO'),
    simatExternalId: z.string().trim().max(64).nullable().optional(),
    isRepeating: z.boolean().optional().default(false),
    isOverAge: z.boolean().optional().default(false),
    receivesPae: z.boolean().optional().default(false),
    usesSchoolTransport: z.boolean().optional().default(false),
    previousInstitution: z.string().trim().max(180).nullable().optional(),
    isTransferStudent: z.boolean().optional().default(false),
    entryPeriodNumber: z.number().int().min(1).max(12).nullable().optional(),
    simpadeProfile: simpadeProfileUpsertSchema.optional(),
  })
  .refine((d) => Boolean(d.studentId) || Boolean(d.student), {
    message: 'Debe seleccionar un estudiante existente o ingresar los datos básicos de identidad',
    path: ['studentId'],
  })
  .refine((d) => !d.isTransferStudent || (d.entryPeriodNumber !== null && d.entryPeriodNumber !== undefined), {
    message: 'Indica el periodo al que ingresa el estudiante trasladado de otra institución',
    path: ['entryPeriodNumber'],
  });
export type EnrollmentCreateInput = z.infer<typeof enrollmentCreateSchema>;

export const enrollmentUpdateSchema = z.object({
  status: z.enum(ENROLLMENT_STATUSES).optional(),
  simatExternalId: z.string().trim().max(64).nullable().optional(),
  isRepeating: z.boolean().optional(),
  isOverAge: z.boolean().optional(),
  receivesPae: z.boolean().optional(),
  usesSchoolTransport: z.boolean().optional(),
  previousInstitution: z.string().trim().max(180).nullable().optional(),
});
export type EnrollmentUpdateInput = z.infer<typeof enrollmentUpdateSchema>;

export const enrollmentTransferSchema = z
  .object({
    targetAcademicGroupId: z.string().uuid('Debe seleccionar el grupo destino'),
    reason: z.string().trim().max(500).optional(),
    allowGradeChange: z.boolean().optional().default(false),
  })
  .refine((d) => !d.allowGradeChange || (d.reason?.trim().length ?? 0) >= 5, {
    message: 'Para cambiar de grado durante un traslado debes indicar un motivo (mínimo 5 caracteres)',
    path: ['reason'],
  });
export type EnrollmentTransferInput = z.infer<typeof enrollmentTransferSchema>;

export const enrollmentWithdrawSchema = z.object({
  withdrawalCauseId: z.string().uuid('Debe seleccionar la causa de retiro SIMPADE'),
  withdrawalNotes: z.string().trim().max(2000).nullable().optional(),
  withdrawnAt: dateStringSchema.optional(),
});
export type EnrollmentWithdrawInput = z.infer<typeof enrollmentWithdrawSchema>;

export const withdrawalCauseCreateSchema = z.object({
  simpadeCode: upperCodeSchema,
  category: z.string().trim().min(2).max(80),
  name: z.string().trim().min(3).max(180),
  description: z.string().trim().max(1000).nullable().optional(),
  isActive: z.boolean().optional().default(true),
});
export type WithdrawalCauseCreateInput = z.infer<typeof withdrawalCauseCreateSchema>;

export const withdrawalCauseUpdateSchema = withdrawalCauseCreateSchema.partial();
export type WithdrawalCauseUpdateInput = z.infer<typeof withdrawalCauseUpdateSchema>;

export const enrollmentStatusCatalogUpdateSchema = z.object({
  description: z.string().trim().min(2, 'Descripción obligatoria').max(80).optional(),
  certificateLabel: z.string().trim().min(2, 'Texto de certificado obligatorio').max(80).optional(),
  isActive: z.boolean().optional(),
});
export type EnrollmentStatusCatalogUpdateInput = z.infer<typeof enrollmentStatusCatalogUpdateSchema>;

// =============================================================================
// FASE 5: MOTOR PARAMETRIZABLE DE CALIFICACIONES "5D" Y ASISTENCIA
// =============================================================================

const dateTimeStringSchema = z
  .string()
  .trim()
  .min(8, 'Debe ingresar una fecha/hora válida')
  .refine((val) => !Number.isNaN(Date.parse(val)), 'Fecha u hora inválida');

// 1. Escala 5D / Configuración SIEE (eva_escalas_5d)
const gradingScaleBaseSchema = z.object({
  academicYearId: z.string().uuid('Año lectivo inválido').nullable().optional(),
  name: z.string().trim().min(3, 'El nombre de la escala debe tener al menos 3 caracteres').max(120),
  minScore: z.coerce.number().min(0, 'La nota mínima no puede ser negativa').max(1000),
  maxScore: z.coerce.number().min(0.1, 'La nota máxima debe ser mayor a 0').max(1000),
  passingScore: z.coerce.number().min(0).max(1000),
  decimalPlaces: z.coerce.number().int('Los decimales deben ser un número entero').min(0).max(2).default(2),
  roundingMode: z.enum(ROUNDING_MODES).default('HALF_UP'),
  evaluationModel: z.enum(GRADING_MODEL_TYPES).default('WEIGHTED_COMPONENTS'),
  periodsCount: z.coerce.number().int().min(1, 'Mínimo 1 periodo').max(6, 'Máximo 6 periodos').default(4),
  maxAbsencePercent: z.coerce.number().min(0, 'Mínimo 0%').max(100, 'Máximo 100%').default(25),
  allowPartialWeights: z.boolean().optional().default(false),
  enableBehaviorGrading: z.boolean().optional().default(true),
  enablePeriodRecovery: z.boolean().optional().default(true),
  periodRecoveryRule: z.enum(PERIOD_RECOVERY_RULES).optional().default('CAP_AT_MIN_PASSING'),
  showRecoveryBadgeOnReport: z.boolean().optional().default(true),
  enableYearEndRecovery: z.boolean().optional().default(true),
  maxFailedAreasToPromote: z.coerce.number().int().min(0).max(15).default(2),
  isActive: z.boolean().optional().default(true),
});

export const gradingScaleCreateSchema = gradingScaleBaseSchema
  .refine((d) => d.maxScore > d.minScore, {
    message: 'La nota máxima debe ser mayor que la nota mínima',
    path: ['maxScore'],
  })
  .refine((d) => d.passingScore >= d.minScore && d.passingScore <= d.maxScore, {
    message: 'La nota aprobatoria debe estar dentro del rango [mínima, máxima]',
    path: ['passingScore'],
  });
export type GradingScaleCreateInput = z.infer<typeof gradingScaleCreateSchema>;

export const gradingScaleUpdateSchema = gradingScaleBaseSchema.partial().superRefine((d, ctx) => {
  if (d.minScore !== undefined && d.maxScore !== undefined && d.maxScore <= d.minScore) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'La nota máxima debe ser mayor que la nota mínima',
      path: ['maxScore'],
    });
  }
  if (
    d.passingScore !== undefined &&
    ((d.minScore !== undefined && d.passingScore < d.minScore) ||
      (d.maxScore !== undefined && d.passingScore > d.maxScore))
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'La nota aprobatoria debe estar dentro del rango de la escala',
      path: ['passingScore'],
    });
  }
});
export type GradingScaleUpdateInput = z.infer<typeof gradingScaleUpdateSchema>;

// 2. Niveles de desempeño (eva_desempenos_5d)
const performanceLevelBaseSchema = z.object({
  scaleConfigId: z.string().uuid('Debe seleccionar una escala 5D válida'),
  nationalLevel: z.enum(NATIONAL_PERFORMANCE_LEVELS).nullable().optional(),
  code: upperCodeSchema,
  label: z.string().trim().min(2, 'La etiqueta debe tener al menos 2 caracteres').max(80),
  minScore: z.coerce.number().min(0).max(1000),
  maxScore: z.coerce.number().min(0).max(1000),
  isPassing: z.boolean(),
  badgeColorHex: hexColorSchema.default('#1E3A8A'),
  sortOrder: z.coerce.number().int().min(0).max(99).default(0),
});

export const performanceLevelCreateSchema = performanceLevelBaseSchema.refine(
  (d) => d.maxScore >= d.minScore,
  {
    message: 'La nota máxima del nivel debe ser mayor o igual a la mínima',
    path: ['maxScore'],
  },
);
export type PerformanceLevelCreateInput = z.infer<typeof performanceLevelCreateSchema>;

export const performanceLevelUpdateSchema = performanceLevelBaseSchema
  .omit({ scaleConfigId: true })
  .partial()
  .refine(
    (d) => {
      if (d.minScore !== undefined && d.maxScore !== undefined) {
        return d.maxScore >= d.minScore;
      }
      return true;
    },
    {
      message: 'La nota máxima del nivel debe ser mayor o igual a la mínima',
      path: ['maxScore'],
    },
  );
export type PerformanceLevelUpdateInput = z.infer<typeof performanceLevelUpdateSchema>;

// 3. Componentes de evaluación 5D (eva_componentes_5d)
export const evaluationComponentCreateSchema = z.object({
  scaleConfigId: z.string().uuid('Debe seleccionar una escala 5D válida'),
  code: upperCodeSchema,
  name: z.string().trim().min(2, 'El nombre del componente debe tener al menos 2 caracteres').max(100),
  weightPct: z.coerce
    .number()
    .min(0.01, 'El porcentaje debe ser mayor a 0%')
    .max(100, 'El porcentaje no puede superar 100%'),
  sortOrder: z.coerce.number().int().min(0).max(99).default(0),
});
export type EvaluationComponentCreateInput = z.infer<typeof evaluationComponentCreateSchema>;

export const evaluationComponentUpdateSchema = evaluationComponentCreateSchema
  .omit({ scaleConfigId: true })
  .partial();
export type EvaluationComponentUpdateInput = z.infer<typeof evaluationComponentUpdateSchema>;

// 4. Periodos académicos con ventanas ABAC-02/ABAC-03 y nivelaciones (eva_periodos)
const academicPeriodBaseSchema = z.object({
  academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
  periodNumber: z.coerce.number().int('El número de periodo debe ser entero').min(1).max(12),
  code: z.string().trim().max(24).nullable().optional(),
  name: z.string().trim().min(2, 'El nombre del periodo es obligatorio').max(80),
  weightPct: z.coerce
    .number()
    .min(0.01, 'El peso del periodo debe ser mayor a 0%')
    .max(100, 'El peso del periodo no puede superar 100%'),
  startsAt: dateTimeStringSchema,
  endsAt: dateTimeStringSchema,
  gradeEntryOpensAt: dateTimeStringSchema,
  gradeEntryClosesAt: dateTimeStringSchema,
  recoveryOpensAt: dateTimeStringSchema.nullable().optional(),
  recoveryClosesAt: dateTimeStringSchema.nullable().optional(),
  status: z.enum(ACADEMIC_PERIOD_STATUSES).optional().default('UPCOMING'),
});

export const academicPeriodCreateSchema = academicPeriodBaseSchema
  .refine((d) => Date.parse(d.endsAt) > Date.parse(d.startsAt), {
    message: 'La fecha de cierre del periodo debe ser posterior al inicio',
    path: ['endsAt'],
  })
  .refine((d) => Date.parse(d.gradeEntryClosesAt) > Date.parse(d.gradeEntryOpensAt), {
    message: 'El cierre de ventana de digitación debe ser posterior a la apertura',
    path: ['gradeEntryClosesAt'],
  })
  .refine(
    (d) =>
      !d.recoveryOpensAt ||
      !d.recoveryClosesAt ||
      Date.parse(d.recoveryClosesAt) > Date.parse(d.recoveryOpensAt),
    {
      message: 'El cierre de ventana de nivelaciones debe ser posterior a su apertura',
      path: ['recoveryClosesAt'],
    },
  );
export type AcademicPeriodCreateInput = z.infer<typeof academicPeriodCreateSchema>;

export const academicPeriodUpdateSchema = academicPeriodBaseSchema
  .omit({ academicYearId: true })
  .partial()
  .superRefine((d, ctx) => {
    if (d.startsAt && d.endsAt && Date.parse(d.endsAt) <= Date.parse(d.startsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'La fecha de cierre del periodo debe ser posterior al inicio',
        path: ['endsAt'],
      });
    }
    if (
      d.gradeEntryOpensAt &&
      d.gradeEntryClosesAt &&
      Date.parse(d.gradeEntryClosesAt) <= Date.parse(d.gradeEntryOpensAt)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'El cierre de ventana de digitación debe ser posterior a la apertura',
        path: ['gradeEntryClosesAt'],
      });
    }
    if (
      d.recoveryOpensAt &&
      d.recoveryClosesAt &&
      Date.parse(d.recoveryClosesAt) <= Date.parse(d.recoveryOpensAt)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'El cierre de ventana de nivelaciones debe ser posterior a su apertura',
        path: ['recoveryClosesAt'],
      });
    }
  });
export type AcademicPeriodUpdateInput = z.infer<typeof academicPeriodUpdateSchema>;

export const academicPeriodGenerateSchema = z.object({
  academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
  periodsCount: z.coerce.number().int().min(1).max(6).optional(),
  openFirstPeriod: z.boolean().optional().default(true),
});
export type AcademicPeriodGenerateInput = z.infer<typeof academicPeriodGenerateSchema>;

export const academicPeriodStatusChangeSchema = z.object({
  status: z.enum(ACADEMIC_PERIOD_STATUSES),
  gradeEntryOpensAt: dateTimeStringSchema.optional(),
  gradeEntryClosesAt: dateTimeStringSchema.optional(),
  recoveryOpensAt: dateTimeStringSchema.nullable().optional(),
  recoveryClosesAt: dateTimeStringSchema.nullable().optional(),
  reason: z.string().trim().max(500).optional(),
});
export type AcademicPeriodStatusChangeInput = z.infer<typeof academicPeriodStatusChangeSchema>;

// 5. Logros e indicadores (eva_logros)
export const achievementIndicatorCreateSchema = z.object({
  academicPeriodId: z.string().uuid('Debe seleccionar un periodo académico válido'),
  subjectId: z.string().uuid('Debe seleccionar una asignatura válida'),
  code: upperCodeSchema,
  description: z
    .string()
    .trim()
    .min(5, 'La descripción del logro debe tener al menos 5 caracteres')
    .max(2000),
});
export type AchievementIndicatorCreateInput = z.infer<typeof achievementIndicatorCreateSchema>;

export const achievementIndicatorUpdateSchema = z.object({
  code: upperCodeSchema.optional(),
  description: z
    .string()
    .trim()
    .min(5, 'La descripción del logro debe tener al menos 5 caracteres')
    .max(2000)
    .optional(),
});
export type AchievementIndicatorUpdateInput = z.infer<typeof achievementIndicatorUpdateSchema>;

// 6. Actividades evaluativas y Parciales (eva_actividades)
export const gradeActivityCreateSchema = z.object({
  teacherAssignmentId: z.string().uuid('Debe seleccionar una asignación académica válida'),
  academicPeriodId: z.string().uuid('Debe seleccionar un periodo académico válido'),
  evaluationComponentId: z.string().uuid('Componente de evaluación inválido').nullable().optional(),
  activityKind: z.enum(GRADE_ACTIVITY_KINDS).optional().default('COMPONENT_ACTIVITY'),
  activityCategory: z.enum(ACTIVITY_CATEGORIES).optional().default('TAREA'),
  deliveryMode: z.enum(ACTIVITY_DELIVERY_MODES).optional().default('PRESENCIAL_FISICA'),
  title: z.string().trim().min(2, 'El título de la actividad debe tener al menos 2 caracteres').max(160),
  description: z.string().trim().max(4000).nullable().optional(),
  evaluationCriteria: z.string().trim().max(3000).nullable().optional(),
  piarAdaptationNote: z.string().trim().max(2000).nullable().optional(),
  externalResourceUrl: z.string().trim().url('Debe ser una URL válida (https://...)').max(500).or(z.literal('')).nullable().optional(),
  attachmentFileId: z.string().uuid('Archivo adjunto inválido').nullable().optional(),
  weightPct: z.coerce
    .number()
    .min(0.01, 'El peso debe ser mayor a 0%')
    .max(100, 'El peso no puede superar 100%')
    .nullable()
    .optional(),
  availableFrom: dateTimeStringSchema.nullable().optional(),
  dueDate: dateStringSchema.nullable().optional(),
  allowLateSubmission: z.boolean().optional().default(false),
  isVisibleToStudents: z.boolean().optional().default(true),
  isPeriodExam: z.boolean().optional().default(false),
  linkedPerformanceIds: z.array(z.string().uuid('Desempeño inválido')).max(25).optional(),
  orderIndex: z.coerce.number().int().min(0).max(999).optional().default(0),
  closedModifyReason: z.string().trim().max(1000).optional(),
});
export type GradeActivityCreateInput = z.infer<typeof gradeActivityCreateSchema>;

export const gradeActivityUpdateSchema = z.object({
  evaluationComponentId: z.string().uuid('Componente de evaluación inválido').nullable().optional(),
  activityKind: z.enum(GRADE_ACTIVITY_KINDS).optional(),
  activityCategory: z.enum(ACTIVITY_CATEGORIES).optional(),
  deliveryMode: z.enum(ACTIVITY_DELIVERY_MODES).optional(),
  title: z.string().trim().min(2, 'El título de la actividad debe tener al menos 2 caracteres').max(160).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  evaluationCriteria: z.string().trim().max(3000).nullable().optional(),
  piarAdaptationNote: z.string().trim().max(2000).nullable().optional(),
  externalResourceUrl: z.string().trim().url('Debe ser una URL válida (https://...)').max(500).or(z.literal('')).nullable().optional(),
  attachmentFileId: z.string().uuid('Archivo adjunto inválido').nullable().optional(),
  weightPct: z.coerce.number().min(0.01).max(100).nullable().optional(),
  availableFrom: dateTimeStringSchema.nullable().optional(),
  dueDate: dateStringSchema.nullable().optional(),
  allowLateSubmission: z.boolean().optional(),
  isVisibleToStudents: z.boolean().optional(),
  isPeriodExam: z.boolean().optional(),
  linkedPerformanceIds: z.array(z.string().uuid('Desempeño inválido')).max(25).optional(),
  orderIndex: z.coerce.number().int().min(0).max(999).optional(),
  closedModifyReason: z.string().trim().max(1000).optional(),
});
export type GradeActivityUpdateInput = z.infer<typeof gradeActivityUpdateSchema>;

// 6B. Fase 5A — Configuración Multi-Modelo SuperAdmin, SIEE, Parciales, Nivelaciones y Convivencia
export const tenantGradingConfigUpdateSchema = z.object({
  gradingProfile: z.enum(GRADING_PROFILES).optional(),
  allowAttendance: z.boolean().optional(),
  allowBehaviorModule: z.boolean().optional(),
  allowPiarAdjustments: z.boolean().optional(),
  allowQualitativeLevels: z.boolean().optional(),
  allowLessonPlans: z.boolean().optional(),
  allowOnlineAssessments: z.boolean().optional(),
  initializePreset: z.boolean().optional().default(false),
  confirmProfileChangeWithClosedPeriods: z.boolean().optional().default(false),
  reason: z.string().trim().max(500).optional(),
});
export type TenantGradingConfigUpdateInput = z.infer<typeof tenantGradingConfigUpdateSchema>;

export const sieeConfigPutSchema = z
  .object({
    academicYearId: z.string().uuid('Año lectivo inválido').nullable().optional(),
    name: z.string().trim().min(3, 'El nombre de la configuración SIEE es obligatorio').max(120).optional(),
    minScore: z.coerce.number().min(0).max(1000),
    maxScore: z.coerce.number().min(0.1).max(1000),
    passingScore: z.coerce.number().min(0).max(1000),
    decimalPlaces: z.coerce.number().int().min(0).max(2).default(2),
    roundingMode: z.enum(ROUNDING_MODES).default('HALF_UP'),
    periodsCount: z.coerce.number().int().min(1).max(6).default(4),
    maxAbsencePercent: z.coerce.number().min(0).max(100).default(25),
    allowPartialWeights: z.boolean().default(false),
    allowTeacherComponentOverride: z.boolean().optional().default(false),
    annualExamMode: z.enum(ANNUAL_EXAM_MODES).optional().default('DISABLED'),
    annualExamWeightPct: z.coerce.number().min(0).max(50).optional().default(0),
    enableBehaviorGrading: z.boolean().default(true),
    enablePeriodRecovery: z.boolean().default(true),
    periodRecoveryRule: z.enum(PERIOD_RECOVERY_RULES).default('CAP_AT_MIN_PASSING'),
    showRecoveryBadgeOnReport: z.boolean().default(true),
    enableYearEndRecovery: z.boolean().optional().default(true),
    maxFailedAreasToPromote: z.coerce.number().int().min(0).max(15).optional().default(2),
  })
  .refine((d) => d.maxScore > d.minScore, {
    message: 'La nota máxima debe ser mayor que la nota mínima',
    path: ['maxScore'],
  })
  .refine((d) => d.passingScore >= d.minScore && d.passingScore <= d.maxScore, {
    message: 'La nota mínima aprobatoria debe estar dentro de la escala',
    path: ['passingScore'],
  })
  .refine(
    (d) =>
      d.annualExamMode !== 'WEIGHTED_ANNUAL' ||
      (d.annualExamWeightPct > 0 && d.annualExamWeightPct <= 50),
    {
      message: 'Cuando la Evaluación Final de Año es ponderada, el porcentaje debe estar entre 1% y 50%',
      path: ['annualExamWeightPct'],
    },
  );
export type SieeConfigPutInput = z.infer<typeof sieeConfigPutSchema>;

export const sieeScalesPutSchema = z.object({
  academicYearId: z.string().uuid('Año lectivo inválido').nullable().optional(),
  scaleConfigId: z.string().uuid('Escala SIEE inválida').optional(),
  levels: z
    .array(
      z
        .object({
          id: z.string().uuid().optional(),
          nationalLevel: z.enum(NATIONAL_PERFORMANCE_LEVELS),
          code: upperCodeSchema.optional(),
          label: z.string().trim().min(2, 'La etiqueta es obligatoria').max(80),
          minScore: z.coerce.number().min(0).max(1000),
          maxScore: z.coerce.number().min(0).max(1000),
          isPassing: z.boolean(),
          badgeColorHex: hexColorSchema.default('#1E3A8A'),
          sortOrder: z.coerce.number().int().min(0).max(99).optional(),
        })
        .refine((l) => l.maxScore >= l.minScore, {
          message: 'La nota máxima del nivel debe ser mayor o igual a la mínima',
          path: ['maxScore'],
        }),
    )
    .min(2, 'Debe configurar al menos 2 niveles de desempeño')
    .max(10),
});
export type SieeScalesPutInput = z.infer<typeof sieeScalesPutSchema>;

export const partialAssessmentCreateSchema = z.object({
  teacherAssignmentId: z.string().uuid('Debe seleccionar una carga docente válida'),
  academicPeriodId: z.string().uuid('Debe seleccionar un periodo académico válido'),
  title: z.string().trim().min(2, 'El título del parcial debe tener al menos 2 caracteres').max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  weightPct: z.coerce.number().min(0.01, 'El peso debe ser mayor a 0%').max(100).nullable().optional(),
  assessmentDate: dateStringSchema.nullable().optional(),
  orderIndex: z.coerce.number().int().min(0).max(999).optional(),
  closedModifyReason: z.string().trim().max(1000).optional(),
});
export type PartialAssessmentCreateInput = z.infer<typeof partialAssessmentCreateSchema>;

export const partialAssessmentUpdateSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  weightPct: z.coerce.number().min(0.01).max(100).nullable().optional(),
  assessmentDate: dateStringSchema.nullable().optional(),
  orderIndex: z.coerce.number().int().min(0).max(999).optional(),
  closedModifyReason: z.string().trim().max(1000).optional(),
});
export type PartialAssessmentUpdateInput = z.infer<typeof partialAssessmentUpdateSchema>;

export const partialGradesBulkSchema = z.object({
  teacherAssignmentId: z.string().uuid('Carga docente inválida'),
  academicPeriodId: z.string().uuid('Periodo académico inválido'),
  closedModifyReason: z.string().trim().max(1000).optional(),
  grades: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('Matrícula inválida'),
        partialAssessmentId: z.string().uuid('Parcial inválido'),
        score: z.coerce.number().min(0).max(1000).nullable(),
        observation: z.string().trim().max(255).nullable().optional(),
      }),
    )
    .min(1, 'Debe enviar al menos una nota parcial'),
});
export type PartialGradesBulkInput = z.infer<typeof partialGradesBulkSchema>;

export const periodRecoveryUpsertSchema = z.object({
  teacherAssignmentId: z.string().uuid('Carga docente inválida').optional(),
  academicGroupId: z.string().uuid('Grupo académico inválido').optional(),
  subjectId: z.string().uuid('Asignatura inválida').optional(),
  academicPeriodId: z.string().uuid('Periodo académico inválido'),
  enrollmentId: z.string().uuid('Matrícula inválida'),
  recoveryScore: z.coerce.number().min(0).max(1000).nullable(),
  recoveryDate: dateStringSchema.nullable().optional(),
  recoveryObservation: z.string().trim().max(1000).nullable().optional(),
  closedModifyReason: z.string().trim().max(1000).optional(),
});
export type PeriodRecoveryUpsertInput = z.infer<typeof periodRecoveryUpsertSchema>;

export const behaviorGradesBulkSchema = z.object({
  academicGroupId: z.string().uuid('Grupo académico inválido'),
  academicPeriodId: z.string().uuid('Periodo académico inválido'),
  closedModifyReason: z.string().trim().max(1000).optional(),
  entries: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('Matrícula inválida'),
        numericScore: z.coerce.number().min(0).max(1000).nullable().optional(),
        performanceLevelId: z.string().uuid().nullable().optional(),
        observation: z.string().trim().max(1000).nullable().optional(),
      }),
    )
    .min(1, 'Debe enviar al menos una valoración de convivencia'),
});
export type BehaviorGradesBulkInput = z.infer<typeof behaviorGradesBulkSchema>;

// =============================================================================
// FASE 5B — MÓDULO 2: PERFORMANCE_ONLY (DESEMPEÑOS, NIVELES CUALITATIVOS Y PIAR)
// =============================================================================

export const qualitativeScaleItemSchema = z.object({
  nationalLevel: z.enum(NATIONAL_PERFORMANCE_LEVELS),
  code: upperCodeSchema,
  shortCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'El código corto es obligatorio')
    .max(8, 'Máximo 8 caracteres'),
  label: z.string().trim().min(2, 'La etiqueta cualitativa es obligatoria').max(120),
  description: z.string().trim().max(500).nullable().optional(),
  colorHex: hexColorSchema.default('#1E3A8A'),
  numericEquivalent: z.coerce.number().min(0).max(1000),
  isPassing: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(99).default(1),
});
export type QualitativeScaleItemInput = z.infer<typeof qualitativeScaleItemSchema>;

export function resolveQualitativeScale(raw: unknown): QualitativeScaleItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_QUALITATIVE_SCALE_PREESCOLAR.map((item) => ({ ...item }));
  }
  const parsed = z.array(qualitativeScaleItemSchema).safeParse(raw);
  if (!parsed.success || parsed.data.length === 0) {
    return DEFAULT_QUALITATIVE_SCALE_PREESCOLAR.map((item) => ({ ...item }));
  }
  return [...parsed.data].sort((a, b) => a.sortOrder - b.sortOrder);
}

export const sieeLevelConfigUpsertSchema = z.object({
  scaleConfigId: z.string().uuid('Escala SIEE inválida').optional(),
  educationLevel: z.enum(EDUCATION_LEVELS),
  evaluationMode: z.enum(LEVEL_EVALUATION_MODES).default('NUMERIC'),
  showNumericScoreOnReport: z.boolean().default(true),
  allowPerformanceWeights: z.boolean().default(false),
  passingScoreOverride: z.coerce.number().min(0).max(1000).nullable().optional(),
  qualitativeScaleJson: z.array(qualitativeScaleItemSchema).min(2).max(10).nullable().optional(),
  narrativeTemplate: z.string().trim().max(2000).nullable().optional(),
  isActive: z.boolean().optional().default(true),
});
export type SieeLevelConfigUpsertInput = z.infer<typeof sieeLevelConfigUpsertSchema>;

export function extractPerformanceCodeNumbers(code: string | null | undefined): number[] {
  if (!code) return [];
  const matches = code.match(/\d+/g);
  if (!matches) return [];
  return matches
    .map((segment) => Number.parseInt(segment, 10))
    .filter((n) => Number.isFinite(n));
}

export function extractPerformanceCodeSortOrder(
  code: string | null | undefined,
  fallback = 9999,
): number {
  const nums = extractPerformanceCodeNumbers(code);
  if (nums.length === 0) return fallback;
  const primary = nums[nums.length - 1];
  return Math.max(0, Math.min(999999, primary));
}

export interface SortableLearningPerformance {
  code: string;
  isPiarAdapted?: boolean | null;
  sortOrder?: number | null;
  createdAt?: string | Date | null;
}

export function compareLearningPerformances(
  a: SortableLearningPerformance,
  b: SortableLearningPerformance,
): number {
  const aPiar = a.isPiarAdapted ? 1 : 0;
  const bPiar = b.isPiarAdapted ? 1 : 0;
  if (aPiar !== bPiar) return aPiar - bPiar;

  const aNums = extractPerformanceCodeNumbers(a.code);
  const bNums = extractPerformanceCodeNumbers(b.code);

  if (aNums.length > 0 && bNums.length === 0) return -1;
  if (aNums.length === 0 && bNums.length > 0) return 1;

  if (aNums.length > 0 && bNums.length > 0) {
    const len = Math.min(aNums.length, bNums.length);
    for (let i = 0; i < len; i += 1) {
      if (aNums[i] !== bNums[i]) return aNums[i] - bNums[i];
    }
    if (aNums.length !== bNums.length) return aNums.length - bNums.length;
  }

  const codeCmp = (a.code ?? '').localeCompare(b.code ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
  if (codeCmp !== 0) return codeCmp;

  const aSort = a.sortOrder ?? 9999;
  const bSort = b.sortOrder ?? 9999;
  if (aSort !== bSort) return aSort - bSort;

  const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  return aTime - bTime;
}

export function getNextPerformanceCodeNumber(
  existing: ReadonlyArray<{ code: string; isPiarAdapted?: boolean | null }>,
  isPiarAdapted = false,
): number {
  let maxNum = 0;
  for (const item of existing) {
    if (Boolean(item.isPiarAdapted) !== Boolean(isPiarAdapted)) continue;
    const nums = extractPerformanceCodeNumbers(item.code);
    if (nums.length > 0) {
      const n = nums[nums.length - 1];
      if (n > maxNum) maxNum = n;
    }
  }
  return maxNum + 1;
}

export const learningPerformanceCreateSchema = z.object({
  academicPeriodId: z.string().uuid('Debe seleccionar un periodo académico válido'),
  subjectId: z.string().uuid('Debe seleccionar una asignatura válida'),
  gradeLevelId: z.string().uuid('Grado inválido').nullable().optional(),
  teacherAssignmentId: z.string().uuid('Carga docente inválida').nullable().optional(),
  code: upperCodeSchema.optional(),
  title: z.string().trim().min(3, 'El título del desempeño debe tener al menos 3 caracteres').max(180),
  description: z
    .string()
    .trim()
    .min(5, 'La descripción pedagógica del desempeño debe tener al menos 5 caracteres')
    .max(3000),
  dimension: z.enum(PERFORMANCE_DIMENSIONS).nullable().optional(),
  weightPct: z.coerce.number().min(0.01, 'El peso debe ser mayor a 0%').max(100).nullable().optional(),
  isPiarAdapted: z.boolean().optional().default(false),
  piarNotes: z.string().trim().max(1500).nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999999).optional(),
  isActive: z.boolean().optional().default(true),
  closedModifyReason: z.string().trim().max(1000).optional(),
});
export type LearningPerformanceCreateInput = z.infer<typeof learningPerformanceCreateSchema>;

export const learningPerformanceUpdateSchema = z.object({
  code: upperCodeSchema.optional(),
  title: z.string().trim().min(3).max(180).optional(),
  description: z.string().trim().min(5).max(3000).optional(),
  dimension: z.enum(PERFORMANCE_DIMENSIONS).nullable().optional(),
  weightPct: z.coerce.number().min(0.01).max(100).nullable().optional(),
  isPiarAdapted: z.boolean().optional(),
  piarNotes: z.string().trim().max(1500).nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999999).optional(),
  isActive: z.boolean().optional(),
  closedModifyReason: z.string().trim().max(1000).optional(),
});
export type LearningPerformanceUpdateInput = z.infer<typeof learningPerformanceUpdateSchema>;

export const learningPerformanceCloneSchema = z.object({
  sourceAcademicPeriodId: z.string().uuid('Periodo origen inválido'),
  targetAcademicPeriodId: z.string().uuid('Periodo destino inválido'),
  subjectId: z.string().uuid('Asignatura inválida'),
  gradeLevelId: z.string().uuid('Grado inválido').nullable().optional(),
  teacherAssignmentId: z.string().uuid('Carga docente inválida').nullable().optional(),
  includePiarAdapted: z.boolean().optional().default(true),
});
export type LearningPerformanceCloneInput = z.infer<typeof learningPerformanceCloneSchema>;

export const performanceGradesBulkSchema = z.object({
  teacherAssignmentId: z.string().uuid('Carga docente inválida'),
  academicPeriodId: z.string().uuid('Periodo académico inválido'),
  closedModifyReason: z.string().trim().max(1000).optional(),
  grades: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('Matrícula inválida'),
        learningPerformanceId: z.string().uuid('Desempeño inválido'),
        numericScore: z.coerce.number().min(0).max(1000).nullable().optional(),
        qualitativeCode: z.string().trim().toUpperCase().max(40).nullable().optional(),
        performanceLevelId: z.string().uuid().nullable().optional(),
        isPiarAdjusted: z.boolean().optional().default(false),
        piarAdjustmentNote: z.string().trim().max(1000).nullable().optional(),
        observation: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .min(1, 'Debe enviar al menos una valoración por desempeño'),
});
export type PerformanceGradesBulkInput = z.infer<typeof performanceGradesBulkSchema>;

export const studentPiarSubjectAdjustmentUpsertSchema = z.object({
  enrollmentId: z.string().uuid('Matrícula inválida'),
  subjectId: z.string().uuid('Asignatura inválida'),
  academicPeriodId: z.string().uuid('Periodo académico inválido'),
  hasReasonableAdjustment: z.boolean().default(true),
  adjustmentSummary: z
    .string()
    .trim()
    .min(5, 'Describe brevemente el ajuste razonable pedagógico (mínimo 5 caracteres)')
    .max(3000),
  adaptedObjectives: z.string().trim().max(3000).nullable().optional(),
  evaluationAccommodations: z.string().trim().max(2000).nullable().optional(),
  customPassingScore: z.coerce.number().min(0).max(1000).nullable().optional(),
  showPiarNoteOnReport: z.boolean().optional().default(true),
  closedModifyReason: z.string().trim().max(1000).optional(),
});
export type StudentPiarSubjectAdjustmentUpsertInput = z.infer<
  typeof studentPiarSubjectAdjustmentUpsertSchema
>;

// 7. Notas de actividades (eva_notas_actividades) y Calificaciones de periodo (eva_calificaciones_periodo)
export const activityScoresBatchSchema = z.object({
  activityId: z.string().uuid('Actividad inválida'),
  closedModifyReason: z.string().trim().max(1000).optional(),
  scores: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('Matrícula inválida'),
        score: z.coerce.number().min(0).max(1000),
        observations: z.string().trim().max(255).nullable().optional(),
      }),
    )
    .min(1, 'Debe enviar al menos una calificación'),
});
export type ActivityScoresBatchInput = z.infer<typeof activityScoresBatchSchema>;

export const periodGradesBatchSchema = z.object({
  academicGroupId: z.string().uuid('Debe seleccionar un grupo válido'),
  subjectId: z.string().uuid('Debe seleccionar una asignatura válida'),
  academicPeriodId: z.string().uuid('Debe seleccionar un periodo válido'),
  teacherAssignmentId: z.string().uuid().optional(),
  closedModifyReason: z.string().trim().max(1000).optional(),
  entries: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('Matrícula inválida'),
        numericScore: z.coerce.number().min(0).max(1000).optional(),
        recoveryScore: z.coerce.number().min(0).max(1000).nullable().optional(),
        absencesCount: z.coerce.number().int().min(0).max(365).optional(),
        teacherComments: z.string().trim().max(2000).nullable().optional(),
        activityScores: z
          .array(
            z.object({
              activityId: z.string().uuid('Actividad inválida'),
              score: z.coerce.number().min(0).max(1000).nullable(),
              observations: z.string().trim().max(255).nullable().optional(),
            }),
          )
          .optional(),
      }),
    )
    .min(1, 'Debe enviar al menos un estudiante en la planilla'),
});
export type PeriodGradesBatchInput = z.infer<typeof periodGradesBatchSchema>;

export const yearEndRecoveryUpsertSchema = z.object({
  enrollmentId: z.string().uuid('Matrícula inválida'),
  subjectId: z.string().uuid('Asignatura inválida'),
  academicYearId: z.string().uuid('Año lectivo inválido'),
  yearEndRecovery: z.coerce.number().min(0).max(1000).nullable(),
  reason: z.string().trim().max(1000).optional(),
});
export type YearEndRecoveryUpsertInput = z.infer<typeof yearEndRecoveryUpsertSchema>;

// 8. Control de Asistencia (asi_asistencias)
export const attendanceBatchUpsertSchema = z.object({
  academicGroupId: z.string().uuid('Debe seleccionar un grupo válido'),
  academicPeriodId: z.string().uuid('Debe seleccionar un periodo académico válido'),
  subjectId: z.string().uuid('Asignatura inválida').nullable().optional(),
  attendanceDate: dateStringSchema,
  records: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('Matrícula inválida'),
        status: z.enum(ATTENDANCE_STATUSES),
        excuseNote: z.string().trim().max(500).nullable().optional(),
        excuseFileId: z.string().uuid().nullable().optional(),
      }),
    )
    .min(1, 'Debe incluir al menos un estudiante en el registro de asistencia'),
});
export type AttendanceBatchUpsertInput = z.infer<typeof attendanceBatchUpsertSchema>;

export const attendanceExcuseUpdateSchema = z.object({
  status: z.enum(ATTENDANCE_STATUSES),
  excuseNote: z.string().trim().max(500).nullable().optional(),
  excuseFileId: z.string().uuid().nullable().optional(),
});
export type AttendanceExcuseUpdateInput = z.infer<typeof attendanceExcuseUpdateSchema>;

// =============================================================================
// CONFIGURACIÓN GLOBAL OPERATIVA DE LA INSTITUCIÓN (cfg_institucion.normative_rules_json)
// =============================================================================

export const institutionalSettingsSchema = z.object({
  // 1. Inscripciones, Matrículas y Cupos
  enforceGroupCapacity: z.boolean().default(false),
  requirePrimaryGuardianOnEnrollment: z.boolean().default(false),
  allowDirectEnrollmentWithoutInscription: z.boolean().default(true),
  requireGroupOnInscription: z.boolean().default(false),
  defaultGroupCapacity: z.coerce.number().int().min(1).max(200).default(35),
  allowGuardianContactAutoUpdateOnApproval: z.boolean().default(true),
  showPublicEnrollmentLookup: z.boolean().default(true),

  // 2. Asistencia, SIMAT y Prevención de Deserción SIMPADE
  simatInteroperability: z.boolean().default(true),
  simpadeInteroperability: z.boolean().default(true),
  attendanceAlertThreshold: z.coerce.number().int().min(1).max(30).default(3),
  attendanceHighRiskAbsences: z.coerce.number().int().min(2).max(50).default(5),
  attendanceMinRatePct: z.coerce.number().int().min(50).max(100).default(85),
  maxAbsencePercent: z.coerce.number().min(0).max(100).default(25),

  // 3. Evaluación 5D, Periodos, Nivelaciones, Auditoría ABAC y Prefijos de Códigos
  academicPeriodsPerYear: z.coerce.number().int().min(1).max(6).default(4),
  periodClosingAlertDays: z.coerce.number().int().min(1).max(15).default(5),
  defaultRecoveryWindowDays: z.coerce.number().int().min(0).max(30).default(7),
  enablePeriodRecovery: z.boolean().default(true),
  periodRecoveryRule: z.enum(PERIOD_RECOVERY_RULES).default('CAP_AT_MIN_PASSING'),
  showRecoveryBadgeOnReport: z.boolean().default(true),
  enableYearEndRecovery: z.boolean().default(true),
  allowTeacherComponentOverride: z.boolean().default(false),
  lessonPlanApprovalMode: z.enum(LESSON_PLAN_APPROVAL_MODES).default('COORDINATOR_REVIEW'),
  annualExamMode: z.enum(ANNUAL_EXAM_MODES).default('DISABLED'),
  annualExamWeightPct: z.coerce.number().min(0).max(50).default(0),
  enableBehaviorGrading: z.boolean().default(true),
  allowEditClosedPeriodGrades: z.boolean().default(false),
  allowDirectGradeEditInTransferMatrix: z.boolean().default(false),
  institutionCharacter: z.enum(INSTITUTION_CHARACTER_VALUES).default('OFICIAL'),
  certificateDefaultWeeksPerYear: z.coerce.number().int().min(1).max(52).default(40),
  closedPeriodJustificationMinLength: z.coerce.number().int().min(5).max(100).default(15),
  autoSyncAttendanceToGradebook: z.boolean().default(true),
  enrollmentCodePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'Mínimo 2 caracteres')
    .max(10, 'Máximo 10 caracteres')
    .regex(/^[A-Z0-9_-]+$/, 'Solo letras mayúsculas, números o guion')
    .default('MAT'),
  inscriptionCodePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'Mínimo 2 caracteres')
    .max(10, 'Máximo 10 caracteres')
    .regex(/^[A-Z0-9_-]+$/, 'Solo letras mayúsculas, números o guion')
    .default('INS'),

  // 4. Reglas de Promoción y Reprobación Escolar
  promotionRuleType: z
    .enum([
      'PROMEDIO_SOLO',
      'PROMEDIO_Y_ASIGNATURAS',
      'INFORME_FINAL_SOLO',
      'INFORME_FINAL_Y_ASIGNATURAS',
      'PROMEDIO_Y_AREAS',
      'INFORME_FINAL_Y_AREAS',
    ])
    .default('INFORME_FINAL_Y_ASIGNATURAS'),
  promotionFailSubjectsThreshold: z.coerce.number().int().min(1).max(20).default(3),
  promotionFailAreasThreshold: z.coerce.number().int().min(1).max(20).default(3),
  promotionRequireGeneralAverage: z.boolean().default(false),

  // 5. Informes, Firmas y Presentación en Menú
  reportsPerPage: z.coerce.number().int().min(3).max(25).default(5),
  allowStaffSelfSignatureManagement: z.boolean().default(true),
});

export type InstitutionalSettings = z.infer<typeof institutionalSettingsSchema>;

export const institutionalSettingsUpdateSchema = institutionalSettingsSchema.partial();
export type InstitutionalSettingsUpdateInput = z.infer<typeof institutionalSettingsUpdateSchema>;

export const DEFAULT_INSTITUTIONAL_SETTINGS: InstitutionalSettings =
  institutionalSettingsSchema.parse({});

export function resolveInstitutionalSettings(
  rawRules: unknown,
  normativePresetCode?: string | null,
): InstitutionalSettings {
  const rules =
    rawRules && typeof rawRules === 'object' && !Array.isArray(rawRules)
      ? (rawRules as Record<string, unknown>)
      : {};
  const isColombia = !normativePresetCode || normativePresetCode === 'COLOMBIA_MEN';
  const parsed = institutionalSettingsSchema.safeParse({
    ...rules,
    simatInteroperability:
      rules.simatInteroperability !== undefined ? Boolean(rules.simatInteroperability) : isColombia,
    simpadeInteroperability:
      rules.simpadeInteroperability !== undefined
        ? Boolean(rules.simpadeInteroperability)
        : isColombia,
  });
  return parsed.success
    ? parsed.data
    : {
        ...DEFAULT_INSTITUTIONAL_SETTINGS,
        simatInteroperability: isColombia,
        simpadeInteroperability: isColombia,
      };
}

// =============================================================================
// ORDENAMIENTO CANÓNICO POR CÓDIGO SIMAT (JORNADAS, GRADOS Y GRUPOS)
// =============================================================================

export function parseSimatNumericOrder(
  simatCode?: string | number | null,
  fallbackOrder?: number | null,
): number {
  if (typeof simatCode === 'number' && Number.isFinite(simatCode)) {
    return simatCode;
  }
  if (typeof simatCode === 'string') {
    const trimmed = simatCode.trim();
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
      return Number(trimmed);
    }
    const embedded = trimmed.match(/-?\d+/);
    if (embedded) {
      return Number(embedded[0]);
    }
  }
  if (typeof fallbackOrder === 'number' && Number.isFinite(fallbackOrder)) {
    return fallbackOrder;
  }
  return Number.POSITIVE_INFINITY;
}

export function compareSimatShifts(
  a: { simatCode?: string | null; code?: string | null; name?: string | null },
  b: { simatCode?: string | null; code?: string | null; name?: string | null },
): number {
  const numA = parseSimatNumericOrder(a.simatCode);
  const numB = parseSimatNumericOrder(b.simatCode);
  if (numA !== numB) return numA - numB;
  const codeCmp = (a.code ?? '').localeCompare(b.code ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
  if (codeCmp !== 0) return codeCmp;
  return (a.name ?? '').localeCompare(b.name ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
}

export function compareSimatGrades(
  a: {
    simatGradeCode?: string | null;
    sortOrder?: number | null;
    code?: string | null;
    name?: string | null;
  },
  b: {
    simatGradeCode?: string | null;
    sortOrder?: number | null;
    code?: string | null;
    name?: string | null;
  },
): number {
  const numA = parseSimatNumericOrder(a.simatGradeCode, a.sortOrder);
  const numB = parseSimatNumericOrder(b.simatGradeCode, b.sortOrder);
  if (numA !== numB) return numA - numB;
  const sortA = a.sortOrder ?? Number.POSITIVE_INFINITY;
  const sortB = b.sortOrder ?? Number.POSITIVE_INFINITY;
  if (sortA !== sortB) return sortA - sortB;
  const codeCmp = (a.code ?? '').localeCompare(b.code ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
  if (codeCmp !== 0) return codeCmp;
  return (a.name ?? '').localeCompare(b.name ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
}

export function compareSimatGroups(
  a: {
    code?: string | null;
    name?: string | null;
    academicYear?: { yearCode?: number | null } | null;
    gradeLevel?: {
      simatGradeCode?: string | null;
      sortOrder?: number | null;
      code?: string | null;
      name?: string | null;
    } | null;
    shift?: { simatCode?: string | null; code?: string | null; name?: string | null } | null;
    campus?: { name?: string | null } | null;
  },
  b: {
    code?: string | null;
    name?: string | null;
    academicYear?: { yearCode?: number | null } | null;
    gradeLevel?: {
      simatGradeCode?: string | null;
      sortOrder?: number | null;
      code?: string | null;
      name?: string | null;
    } | null;
    shift?: { simatCode?: string | null; code?: string | null; name?: string | null } | null;
    campus?: { name?: string | null } | null;
  },
): number {
  const yearA = a.academicYear?.yearCode ?? 0;
  const yearB = b.academicYear?.yearCode ?? 0;
  if (yearA !== yearB) return yearB - yearA;

  if (a.gradeLevel || b.gradeLevel) {
    const gradeCmp = compareSimatGrades(a.gradeLevel ?? {}, b.gradeLevel ?? {});
    if (gradeCmp !== 0) return gradeCmp;
  }

  if (a.shift || b.shift) {
    const shiftCmp = compareSimatShifts(a.shift ?? {}, b.shift ?? {});
    if (shiftCmp !== 0) return shiftCmp;
  }

  const codeCmp = (a.code ?? '').localeCompare(b.code ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
  if (codeCmp !== 0) return codeCmp;

  const nameCmp = (a.name ?? '').localeCompare(b.name ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
  if (nameCmp !== 0) return nameCmp;

  return (a.campus?.name ?? '').localeCompare(b.campus?.name ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
}

export function compareGroupCatalogItems(
  a: { sortOrder?: number | null; code?: string | null; name?: string | null },
  b: { sortOrder?: number | null; code?: string | null; name?: string | null },
): number {
  const sortA = a.sortOrder ?? Number.POSITIVE_INFINITY;
  const sortB = b.sortOrder ?? Number.POSITIVE_INFINITY;
  if (sortA !== sortB) return sortA - sortB;
  const codeCmp = (a.code ?? '').localeCompare(b.code ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
  if (codeCmp !== 0) return codeCmp;
  return (a.name ?? '').localeCompare(b.name ?? '', 'es', {
    numeric: true,
    sensitivity: 'base',
  });
}

// =============================================================================
// ETIQUETAS CANÓNICAS DE GRUPOS ACADÉMICOS (NOMBRE OPCIONAL)
// =============================================================================

export interface AcademicGroupLabelInput {
  code?: string | null;
  name?: string | null;
  gradeLevel?: { name?: string | null; code?: string | null } | null;
  gradeName?: string | null;
}

/**
 * Etiqueta corta de un grupo cuando el grado ya se muestra por separado.
 * Solo incluye el nombre opcional cuando tiene valor y no duplica el código.
 */
export function formatAcademicGroupShortLabel(
  group: { code?: string | null; name?: string | null } | null | undefined,
  options?: { prefixIfEmpty?: boolean },
): string {
  const code = group?.code?.trim() || '';
  const name = group?.name?.trim() || '';
  if (name) {
    return code && name.toUpperCase() !== code.toUpperCase() ? `${code} — ${name}` : name;
  }
  if (!code) return 'Sin grupo';
  return options?.prefixIfEmpty === false ? code : `Grupo ${code}`;
}

/**
 * Etiqueta completa de un grupo cuando el grado no aparece en otra columna.
 * - Sin nombre opcional: "PRIMERO · A" (o "Grupo A" si no se pasó grado).
 * - Con nombre opcional: "PRIMERO · A (Bilingüe)".
 */
export function formatAcademicGroupLabel(
  group: AcademicGroupLabelInput | null | undefined,
): string {
  const code = group?.code?.trim() || '';
  const name = group?.name?.trim() || '';
  const gradeName = group?.gradeLevel?.name?.trim() || group?.gradeName?.trim() || '';

  if (gradeName) {
    if (name && code && name.toUpperCase() !== code.toUpperCase()) {
      return `${gradeName} · ${code} (${name})`;
    }
    if (code) {
      return `${gradeName} · ${code}`;
    }
    if (name) {
      return `${gradeName} · ${name}`;
    }
    return gradeName;
  }

  return formatAcademicGroupShortLabel({ code, name });
}

// =============================================================================
// FASE 6: PAQUETES DE PLANTILLAS DOCUMENTALES (HTML/CSS -> PDF + QR)
// =============================================================================

export const templateOverridesSchema = z.object({
  pageFormat: z.enum(PDF_PAGE_FORMATS).default('LETTER'),
  showLogo: z.boolean().default(true),
  showSecondaryLogo: z.boolean().default(false),
  showRectorSignature: z.boolean().default(true),
  showSecretarySignature: z.boolean().default(true),
  showIndicators: z.boolean().default(true),
  showAbsences: z.boolean().default(true),
  showAreaSummary: z.boolean().default(true),
  showStudentRanking: z.boolean().default(true),
  showQrCode: z.boolean().default(true),
  allowInscriptionCertificate: z.boolean().default(true),
  reportAccentBgHex: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Color hexadecimal inválido (ej. #F9EBEA)')
    .nullable()
    .optional(),
  cityExpedition: z.string().trim().max(120).nullable().optional(),
  headerNote: z.string().trim().max(250).nullable().optional(),
  footerNote: z.string().trim().max(400).nullable().optional(),
  certificatePurposeDefault: z.string().trim().max(250).nullable().optional(),
});
export type TemplateOverridesConfig = z.infer<typeof templateOverridesSchema>;

export const DEFAULT_TEMPLATE_OVERRIDES: TemplateOverridesConfig = templateOverridesSchema.parse({});

export function resolveTemplateOverrides(raw: unknown): TemplateOverridesConfig {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const parsed = templateOverridesSchema.safeParse(obj);
  return parsed.success ? parsed.data : { ...DEFAULT_TEMPLATE_OVERRIDES };
}

export const templateSelectionUpdateSchema = z.object({
  masterPackageId: z.string().uuid('Debe seleccionar un paquete de plantillas válido'),
  reportCardTemplateKey: z.string().trim().min(2).max(80).optional(),
  certificateTemplateKey: z.string().trim().min(2).max(80).optional(),
  rosterTemplateKey: z.string().trim().min(2).max(80).optional(),
  overridesJson: templateOverridesSchema.partial().optional(),
});
export type TemplateSelectionUpdateInput = z.infer<typeof templateSelectionUpdateSchema>;

export const generateDocumentSchema = z
  .object({
    documentKind: z.enum(DOCUMENT_KINDS, {
      errorMap: () => ({ message: 'Tipo de documento PDF inválido' }),
    }),
    enrollmentId: z.string().uuid('Matrícula inválida').optional(),
    studentId: z.string().uuid('Estudiante inválido').optional(),
    academicYearId: z.string().uuid('Año lectivo inválido').optional(),
    academicGroupId: z.string().uuid('Grupo académico inválido').optional(),
    academicPeriodId: z.string().uuid('Periodo académico inválido').optional(),
    subjectId: z.string().uuid('Asignatura inválida').optional(),
    packageCode: z.string().trim().min(2).max(64).optional(),
    purpose: z.string().trim().max(300, 'El propósito no debe superar 300 caracteres').nullable().optional(),
    observations: z
      .string()
      .trim()
      .max(1000, 'Las observaciones no deben superar 1000 caracteres')
      .nullable()
      .optional(),
    includeBlankRows: z.coerce.number().int().min(0).max(20).optional().default(0),
    showIndicators: z.boolean().optional(),
    showSignatures: z.boolean().optional(),
  })
  .superRefine((d, ctx) => {
    if (d.documentKind === 'FICHA_MATRICULA' && !d.enrollmentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Debe seleccionar una matrícula para generar la Ficha de Matrícula.',
        path: ['enrollmentId'],
      });
    }
    if (d.documentKind === 'BOLETIN_PERIODO') {
      if (!d.academicPeriodId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Debe seleccionar un periodo académico para el boletín.',
          path: ['academicPeriodId'],
        });
      }
      if (!d.enrollmentId && !d.academicGroupId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Debe seleccionar un estudiante (matrícula) o un grupo académico.',
          path: ['academicGroupId'],
        });
      }
    }
    if (d.documentKind === 'BOLETIN_ANUAL' && !d.enrollmentId && !d.academicGroupId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Debe seleccionar un estudiante (matrícula) o un grupo académico.',
        path: ['academicGroupId'],
      });
    }
    if (isCertificateDocumentKind(d.documentKind) && !d.enrollmentId && !d.studentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Debe seleccionar un estudiante o matrícula para emitir el certificado.',
        path: ['enrollmentId'],
      });
    }
    if (d.documentKind === 'PLANILLA_NOTAS') {
      if (!d.academicGroupId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Debe seleccionar un grupo académico para la planilla de notas.',
          path: ['academicGroupId'],
        });
      }
      if (!d.subjectId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Debe seleccionar una asignatura para la planilla de notas.',
          path: ['subjectId'],
        });
      }
      if (!d.academicPeriodId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Debe seleccionar un periodo académico para la planilla de notas.',
          path: ['academicPeriodId'],
        });
      }
    }
    if (d.documentKind === 'PLANILLA_ASISTENCIA') {
      if (!d.academicGroupId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Debe seleccionar un grupo académico para la planilla de asistencia.',
          path: ['academicGroupId'],
        });
      }
      if (!d.academicPeriodId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Debe seleccionar un periodo académico para la planilla de asistencia.',
          path: ['academicPeriodId'],
        });
      }
    }
    if (d.documentKind === 'LISTA_ESTUDIANTES' && !d.academicGroupId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Debe seleccionar un grupo académico para la lista de estudiantes.',
        path: ['academicGroupId'],
      });
    }
  });
export type GenerateDocumentInput = z.infer<typeof generateDocumentSchema>;

export const revokeDocumentSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, 'El motivo de anulación debe tener al menos 5 caracteres')
    .max(500, 'El motivo no debe superar 500 caracteres'),
});
export type RevokeDocumentInput = z.infer<typeof revokeDocumentSchema>;

// =============================================================================
// CATÁLOGO GLOBAL DE INFORMES (SuperAdmin) Y CONFIGURACIÓN POR COLEGIO (Admin)
// =============================================================================

export const reportCategoryEnum = z.enum([
  'BOLETINES',
  'CERTIFICADOS',
  'PLANILLAS',
  'MATRICULAS',
  'ACADEMICO',
  'ASISTENCIA',
  'BIENESTAR',
  'FINANZAS',
]);

export const globalReportCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(3, 'El código debe tener al menos 3 caracteres')
    .max(64, 'Máximo 64 caracteres')
    .regex(/^[A-Z0-9_]+$/, 'Solo letras mayúsculas, números y guion bajo'),
  name: z
    .string()
    .trim()
    .min(3, 'El nombre debe tener al menos 3 caracteres')
    .max(140, 'Máximo 140 caracteres'),
  category: reportCategoryEnum,
  moduleCode: z.string().trim().min(2).max(64).nullable().optional(),
  systemDescription: z
    .string()
    .trim()
    .min(5, 'La descripción del sistema debe tener al menos 5 caracteres')
    .max(2000, 'Máximo 2000 caracteres'),
  isActive: z.boolean().default(true),
  defaultVisible: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
});
export type GlobalReportCreateInput = z.infer<typeof globalReportCreateSchema>;

export const globalReportUpdateSchema = z.object({
  name: z.string().trim().min(3).max(140).optional(),
  category: reportCategoryEnum.optional(),
  moduleCode: z.string().trim().min(2).max(64).nullable().optional(),
  systemDescription: z.string().trim().min(5).max(2000).optional(),
  isActive: z.boolean().optional(),
  defaultVisible: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
});
export type GlobalReportUpdateInput = z.infer<typeof globalReportUpdateSchema>;

export const tenantReportConfigUpdateSchema = z.object({
  isEnabled: z.boolean().optional(),
  customDescription: z
    .string()
    .trim()
    .max(2000, 'La descripción propia no debe superar 2000 caracteres')
    .nullable()
    .optional(),
});
export type TenantReportConfigUpdateInput = z.infer<typeof tenantReportConfigUpdateSchema>;

// =============================================================================
// ASIGNACIÓN ANUAL DE COORDINADORES POR GRUPO Y PANEL CENTRALIZADO DE FIRMAS
// =============================================================================

export const coordinatorAssignmentBatchItemSchema = z.object({
  academicGroupId: z.string().uuid('Debe seleccionar un grupo académico válido'),
  coordinatorType: z.enum(COORDINATOR_TYPES),
  userId: z.string().uuid('Debe seleccionar un usuario coordinador válido').nullable(),
  notes: z.string().trim().max(255, 'Las notas no deben superar 255 caracteres').nullable().optional(),
});
export type CoordinatorAssignmentBatchItemInput = z.infer<
  typeof coordinatorAssignmentBatchItemSchema
>;

export const coordinatorAssignmentBatchSaveSchema = z.object({
  academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
  assignments: z
    .array(coordinatorAssignmentBatchItemSchema)
    .min(1, 'Debe enviar al menos un cambio de asignación de coordinador')
    .max(600, 'Máximo 600 cambios por guardado'),
  allowTeachersAsCoordinators: z.boolean().optional().default(true),
});
export type CoordinatorAssignmentBatchSaveInput = z.infer<
  typeof coordinatorAssignmentBatchSaveSchema
>;

export const coordinatorCloneYearSchema = z
  .object({
    sourceAcademicYearId: z.string().uuid('Año lectivo origen inválido'),
    targetAcademicYearId: z.string().uuid('Año lectivo destino inválido'),
    overwriteExisting: z.boolean().optional().default(false),
    coordinatorTypes: z.array(z.enum(COORDINATOR_TYPES)).min(1).max(3).optional(),
  })
  .refine((d) => d.sourceAcademicYearId !== d.targetAcademicYearId, {
    message: 'El año lectivo destino debe ser diferente al año lectivo origen',
    path: ['targetAcademicYearId'],
  });
export type CoordinatorCloneYearInput = z.infer<typeof coordinatorCloneYearSchema>;

export const userSignatureMetadataSchema = z.object({
  signatureTitle: z
    .string()
    .trim()
    .max(120, 'El cargo o título al firmar no debe superar 120 caracteres')
    .nullable()
    .optional(),
  signatureSubtitle: z
    .string()
    .trim()
    .max(120, 'El subtítulo (documento / tarjeta profesional) no debe superar 120 caracteres')
    .nullable()
    .optional(),
});
export type UserSignatureMetadataInput = z.infer<typeof userSignatureMetadataSchema>;

export const documentSignatoryCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'El código debe tener al menos 2 caracteres')
    .max(48, 'Máximo 48 caracteres')
    .regex(/^[A-Z0-9_-]+$/, 'Solo letras mayúsculas, números, guion o guion bajo')
    .optional(),
  category: z.enum(SIGNATORY_CATEGORIES).default('OTHER'),
  fullName: z
    .string()
    .trim()
    .min(3, 'El nombre completo del firmante es obligatorio (mínimo 3 caracteres)')
    .max(180),
  roleTitle: z
    .string()
    .trim()
    .min(2, 'El cargo o título es obligatorio (mínimo 2 caracteres)')
    .max(120),
  subtitle: z.string().trim().max(120).nullable().optional(),
  documentNumber: z.string().trim().max(40).nullable().optional(),
  userId: z.string().uuid('Usuario vinculado inválido').nullable().optional(),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).max(999).optional().default(0),
});
export type DocumentSignatoryCreateInput = z.infer<typeof documentSignatoryCreateSchema>;

export const documentSignatoryUpdateSchema = documentSignatoryCreateSchema
  .omit({ code: true })
  .partial();
export type DocumentSignatoryUpdateInput = z.infer<typeof documentSignatoryUpdateSchema>;

// =============================================================================
// BLOQUE 2: SISTEMA MODULAR DE PLANTILLAS DOCUMENTALES (ENTREGAS 1 Y 2)
// =============================================================================

export const documentHeaderConfigSchema = z.object({
  showLogo: z.boolean().default(true),
  showSecondaryLogo: z.boolean().default(false),
  showSlogan: z.boolean().default(true),
  showApprovalResolution: z.boolean().default(true),
  showDaneCode: z.boolean().default(true),
  showNit: z.boolean().default(true),
  showIcfesCode: z.boolean().default(true),
  showAddressContact: z.boolean().default(true),
  showDocumentBadge: z.boolean().default(true),
  headerNote: z.string().trim().max(300).nullable().optional(),
  bannerMaxHeightPx: z.coerce.number().int().min(48).max(200).default(100),
});
export type DocumentHeaderConfig = z.infer<typeof documentHeaderConfigSchema>;
export const DEFAULT_DOCUMENT_HEADER_CONFIG: DocumentHeaderConfig =
  documentHeaderConfigSchema.parse({});

export function resolveDocumentHeaderConfig(raw: unknown): DocumentHeaderConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const parsed = documentHeaderConfigSchema.safeParse(obj);
  return parsed.success ? parsed.data : { ...DEFAULT_DOCUMENT_HEADER_CONFIG };
}

export const documentFooterConfigSchema = z.object({
  showQrCode: z.boolean().default(true),
  showPageNumbers: z.boolean().default(true),
  showContactLine: z.boolean().default(true),
  showVerificationMetadata: z.boolean().default(true),
  footerNote: z.string().trim().max(500).nullable().optional(),
});
export type DocumentFooterConfig = z.infer<typeof documentFooterConfigSchema>;
export const DEFAULT_DOCUMENT_FOOTER_CONFIG: DocumentFooterConfig =
  documentFooterConfigSchema.parse({});

export function resolveDocumentFooterConfig(raw: unknown): DocumentFooterConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const parsed = documentFooterConfigSchema.safeParse(obj);
  return parsed.success ? parsed.data : { ...DEFAULT_DOCUMENT_FOOTER_CONFIG };
}

export const documentSignatureBlockItemSchema = z.object({
  source: z.enum(SIGNATURE_SOURCE_TYPES),
  signatoryId: z.string().uuid().nullable().optional(),
  customRoleLabel: z.string().trim().max(120).nullable().optional(),
  mode: z.enum(SIGNATURE_RENDER_MODES).default('DIGITAL_IMAGE'),
  showDocumentNumber: z.boolean().default(false),
  showSubtitle: z.boolean().default(true),
});
export type DocumentSignatureBlockItem = z.infer<typeof documentSignatureBlockItemSchema>;

export const documentSignaturesConfigSchema = z.object({
  enabled: z.boolean().default(true),
  layout: z.enum(SIGNATURE_LAYOUT_MODES).default('AUTO'),
  items: z.array(documentSignatureBlockItemSchema).max(8).default([]),
});
export type DocumentSignaturesConfig = z.infer<typeof documentSignaturesConfigSchema>;

export const documentContentOptionsSchema = z.object({
  showIndicators: z.boolean().default(true),
  showAbsences: z.boolean().default(true),
  showAreaSummary: z.boolean().default(true),
  showStudentRanking: z.boolean().default(true),
  showScaleLegend: z.boolean().default(true),
  showNumericScore: z.boolean().default(true),
  showTeacherComments: z.boolean().default(true),
  showHomeroomObservationBox: z.boolean().default(true),
  showCityOnCertificates: z.boolean().default(true),
  cityExpedition: z.string().trim().max(120).nullable().optional(),
  certificatePurposeDefault: z.string().trim().max(250).nullable().optional(),
  certificateBodyTemplate: z.string().trim().max(4000).nullable().optional(),
  commitmentClauseText: z.string().trim().max(4000).nullable().optional(),
});
export type DocumentContentOptions = z.infer<typeof documentContentOptionsSchema>;
export const DEFAULT_DOCUMENT_CONTENT_OPTIONS: DocumentContentOptions =
  documentContentOptionsSchema.parse({});

export function resolveDocumentContentOptions(raw: unknown): DocumentContentOptions {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const parsed = documentContentOptionsSchema.safeParse(obj);
  return parsed.success ? parsed.data : { ...DEFAULT_DOCUMENT_CONTENT_OPTIONS };
}

export const documentBaseConfigUpdateSchema = z.object({
  masterPackageId: z.string().uuid().optional(),
  defaultHeaderPreset: z.enum(HEADER_PRESET_CODES).optional(),
  defaultFooterPreset: z.enum(FOOTER_PRESET_CODES).optional(),
  secondaryLogoFileId: z.string().uuid().nullable().optional(),
  headerBannerFileId: z.string().uuid().nullable().optional(),
  headerConfigJson: documentHeaderConfigSchema.partial().optional(),
  footerConfigJson: documentFooterConfigSchema.partial().optional(),
  overridesJson: templateOverridesSchema.partial().optional(),
});
export type DocumentBaseConfigUpdateInput = z.infer<typeof documentBaseConfigUpdateSchema>;

export const documentTemplateConfigUpsertSchema = z.object({
  documentKind: z.enum(DOCUMENT_KINDS),
  educationLevel: z.enum(TEMPLATE_EDUCATION_LEVELS).default('ALL'),
  displayName: z.string().trim().max(120).nullable().optional(),
  layoutCode: z.string().trim().min(2, 'Debe seleccionar un diseño válido').max(80),
  customTemplateItemId: z.string().uuid().nullable().optional(),
  themeStyleCode: z.string().trim().min(2).max(64).default('INHERIT'),
  headerMode: z.enum(TEMPLATE_HEADER_FOOTER_MODES).default('INHERIT_DEFAULT'),
  headerPresetCode: z.enum(HEADER_PRESET_CODES).nullable().optional(),
  headerOverridesJson: documentHeaderConfigSchema.partial().nullable().optional(),
  footerMode: z.enum(TEMPLATE_HEADER_FOOTER_MODES).default('INHERIT_DEFAULT'),
  footerPresetCode: z.enum(FOOTER_PRESET_CODES).nullable().optional(),
  footerOverridesJson: documentFooterConfigSchema.partial().nullable().optional(),
  pageFormat: z.enum(['INHERIT', ...PDF_PAGE_FORMATS] as const).default('INHERIT'),
  orientation: z.enum(PDF_ORIENTATIONS).default('PORTRAIT'),
  signaturesJson: documentSignaturesConfigSchema.optional(),
  contentOptionsJson: documentContentOptionsSchema.partial().optional(),
  isActive: z.boolean().optional().default(true),
});
export type DocumentTemplateConfigUpsertInput = z.infer<typeof documentTemplateConfigUpsertSchema>;

export const documentTemplatePreviewSchema = z.object({
  documentKind: z.enum(DOCUMENT_KINDS),
  educationLevel: z.enum(TEMPLATE_EDUCATION_LEVELS).optional().default('ALL'),
  baseConfigOverride: documentBaseConfigUpdateSchema.optional(),
  documentConfigOverride: documentTemplateConfigUpsertSchema.partial().optional(),
});
export type DocumentTemplatePreviewInput = z.infer<typeof documentTemplatePreviewSchema>;

export const applyTemplatePackagePresetSchema = z.object({
  masterPackageId: z.string().uuid('Debe seleccionar un paquete válido'),
  resetDocumentOverrides: z.boolean().optional().default(false),
});
export type ApplyTemplatePackagePresetInput = z.infer<typeof applyTemplatePackagePresetSchema>;

// Gobernanza de certificados por plan y excepciones SuperAdmin (dentro de template_policy_json)
export const certificateGovernanceOverrideSchema = z.object({
  usePlanDefaults: z.boolean().default(true),
  allowEditHtml: z.boolean().optional(),
  allowCustomCss: z.boolean().optional(),
  maxCustomCertificates: z.coerce.number().int().min(0).max(500).nullable().optional(),
  allowBatchEmission: z.boolean().optional(),
  maxBatchSize: z.coerce.number().int().min(1).max(500).optional(),
  allowCustomHeaderFooter: z.boolean().optional(),
  allowCustomBankSignatories: z.boolean().optional(),
  maxSignatories: z.coerce.number().int().min(1).max(8).optional(),
});
export type CertificateGovernanceOverride = z.infer<typeof certificateGovernanceOverrideSchema>;

export function resolveEffectiveCertificateGovernance(
  subscriptionPlanRaw: string | null | undefined,
  policy: {
    editableFamilies: readonly string[];
    certificateGovernance?: CertificateGovernanceOverride | null;
  },
): EffectiveCertificateGovernance {
  const up = String(subscriptionPlanRaw ?? 'STANDARD').toUpperCase();
  const subscriptionPlan: CertificatePlanCode =
    up === 'STARTER' || up === 'STANDARD' || up === 'PREMIUM' || up === 'ENTERPRISE'
      ? up
      : 'STANDARD';

  const planDefaults: CertificateGovernanceLimits = {
    ...CERTIFICATE_PLAN_DEFAULTS[subscriptionPlan],
  };
  const familyEditable = policy.editableFamilies.includes('CERTIFICADOS');
  const ov = policy.certificateGovernance;
  const isOverridden = Boolean(ov && ov.usePlanDefaults === false);

  const merged: CertificateGovernanceLimits = isOverridden
    ? {
        allowEditHtml: ov?.allowEditHtml ?? planDefaults.allowEditHtml,
        allowCustomCss: ov?.allowCustomCss ?? planDefaults.allowCustomCss,
        maxCustomCertificates:
          ov?.maxCustomCertificates !== undefined
            ? ov.maxCustomCertificates
            : planDefaults.maxCustomCertificates,
        allowBatchEmission: ov?.allowBatchEmission ?? planDefaults.allowBatchEmission,
        maxBatchSize: ov?.maxBatchSize ?? planDefaults.maxBatchSize,
        allowCustomHeaderFooter:
          ov?.allowCustomHeaderFooter ?? planDefaults.allowCustomHeaderFooter,
        allowCustomBankSignatories:
          ov?.allowCustomBankSignatories ?? planDefaults.allowCustomBankSignatories,
        maxSignatories: ov?.maxSignatories ?? planDefaults.maxSignatories,
      }
    : { ...planDefaults };

  // Invariantes de seguridad y bloqueo maestro de familia CERTIFICADOS
  const allowEditHtml = familyEditable ? merged.allowEditHtml : false;
  const allowCustomCss = allowEditHtml ? merged.allowCustomCss : false;
  const maxCustomCertificates = allowEditHtml ? merged.maxCustomCertificates : 0;
  const allowCustomHeaderFooter = familyEditable ? merged.allowCustomHeaderFooter : false;
  const allowBatchEmission = merged.allowBatchEmission;
  const maxBatchSize = allowBatchEmission ? Math.max(1, Math.min(500, merged.maxBatchSize)) : 1;
  const maxSignatories = Math.max(1, Math.min(8, merged.maxSignatories));

  return {
    subscriptionPlan,
    isOverridden,
    familyEditable,
    planDefaults,
    effective: {
      allowEditHtml,
      allowCustomCss,
      maxCustomCertificates,
      allowBatchEmission,
      maxBatchSize,
      allowCustomHeaderFooter,
      allowCustomBankSignatories: merged.allowCustomBankSignatories,
      maxSignatories,
    },
  };
}

// Gobernanza de formatos y plantillas permitidas por colegio (SuperAdmin -> Tenant)
export const tenantTemplatePolicySchema = z.object({
  editableFamilies: z
    .array(z.enum(FORMAT_FAMILY_CODES))
    .default([...DEFAULT_EDITABLE_FORMAT_FAMILIES]),
  allowedLayoutCodesByFamily: z
    .record(z.enum(FORMAT_FAMILY_CODES), z.array(z.string().trim().min(2).max(80)))
    .default({}),
  certificateGovernance: certificateGovernanceOverrideSchema.optional(),
});
export type TenantTemplatePolicy = z.infer<typeof tenantTemplatePolicySchema>;

export const DEFAULT_TENANT_TEMPLATE_POLICY: TenantTemplatePolicy =
  tenantTemplatePolicySchema.parse({});

export function resolveTenantTemplatePolicy(raw: unknown): TenantTemplatePolicy {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const parsed = tenantTemplatePolicySchema.safeParse(obj);
  return parsed.success ? parsed.data : { ...DEFAULT_TENANT_TEMPLATE_POLICY };
}

export const superAdminTenantTemplatePolicyUpdateSchema = z.object({
  editableFamilies: z.array(z.enum(FORMAT_FAMILY_CODES)),
  allowedLayoutCodesByFamily: z
    .record(z.enum(FORMAT_FAMILY_CODES), z.array(z.string().trim().min(2).max(80)))
    .optional()
    .default({}),
  certificateGovernance: certificateGovernanceOverrideSchema.optional(),
});
export type SuperAdminTenantTemplatePolicyUpdateInput = z.infer<
  typeof superAdminTenantTemplatePolicyUpdateSchema
>;

// Gobernanza de Perfil de Inscripción y Matrícula interna (/admin) desde SuperAdmin
export const tenantEnrollmentPolicySchema = z.object({
  enabledSections: z
    .array(z.enum(ENROLLMENT_COMPLETE_SECTIONS))
    .default([...ENROLLMENT_COMPLETE_SECTIONS]),
  applyToPublicPortal: z.literal(false).default(false),
  notes: z.string().trim().max(300).nullable().optional(),
});
export type TenantEnrollmentPolicy = z.infer<typeof tenantEnrollmentPolicySchema>;

export const DEFAULT_TENANT_ENROLLMENT_POLICY: TenantEnrollmentPolicy =
  tenantEnrollmentPolicySchema.parse({});

export function resolveTenantEnrollmentPolicy(raw: unknown): TenantEnrollmentPolicy {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const parsed = tenantEnrollmentPolicySchema.safeParse({
    ...obj,
    applyToPublicPortal: false,
  });
  return parsed.success ? parsed.data : { ...DEFAULT_TENANT_ENROLLMENT_POLICY };
}

export const superAdminTenantEnrollmentConfigUpdateSchema = z.object({
  enrollmentProfile: z.enum(ENROLLMENT_PROFILES),
  enabledSections: z
    .array(z.enum(ENROLLMENT_COMPLETE_SECTIONS))
    .optional()
    .default([...ENROLLMENT_COMPLETE_SECTIONS]),
  notes: z.string().trim().max(300).nullable().optional(),
});
export type SuperAdminTenantEnrollmentConfigUpdateInput = z.infer<
  typeof superAdminTenantEnrollmentConfigUpdateSchema
>;

// Asignación rápida de Matriz de Formatos en /admin (sin firmas: gestionadas aparte)
export const formatsMatrixUpdateSchema = z.object({
  boletinByLevel: z
    .array(
      z.object({
        educationLevel: z.enum(TEMPLATE_EDUCATION_LEVELS),
        layoutCode: z.string().trim().min(2).max(80),
        customTemplateItemId: z.string().uuid().nullable().optional(),
        showStudentRanking: z.boolean().optional(),
      }),
    )
    .optional(),
  boletinAnual: z
    .object({
      layoutCode: z.string().trim().min(2).max(80),
      customTemplateItemId: z.string().uuid().nullable().optional(),
    })
    .optional(),
  certificadoUnificado: z
    .object({
      layoutCode: z.string().trim().min(2).max(80),
      customTemplateItemId: z.string().uuid().nullable().optional(),
      showCityOnCertificates: z.boolean().optional(),
      cityExpedition: z.string().trim().max(120).nullable().optional(),
    })
    .optional(),
  fichaMatricula: z
    .object({
      layoutCode: z.string().trim().min(2).max(80),
      customTemplateItemId: z.string().uuid().nullable().optional(),
    })
    .optional(),
  planillas: z
    .object({
      planillaNotasLayoutCode: z.string().trim().min(2).max(80).optional(),
      planillaAsistenciaLayoutCode: z.string().trim().min(2).max(80).optional(),
      listaEstudiantesLayoutCode: z.string().trim().min(2).max(80).optional(),
    })
    .optional(),
  quickOptions: z
    .object({
      reportAccentBgHex: z
        .string()
        .trim()
        .regex(/^#[0-9A-Fa-f]{6}$/, 'Color hexadecimal inválido (ej. #F9EBEA)')
        .nullable()
        .optional(),
      showSecondaryLogo: z.boolean().optional(),
      allowInscriptionCertificate: z.boolean().optional(),
      showRankingPreescolar: z.boolean().optional(),
      showRankingGeneral: z.boolean().optional(),
    })
    .optional(),
});
export type FormatsMatrixUpdateInput = z.infer<typeof formatsMatrixUpdateSchema>;

// SuperAdmin (Entrega 2): gestión de diseños de catálogo y plantillas a medida exclusivas por colegio
export const superAdminTemplateDesignCreateSchema = z.object({
  packageId: z.string().uuid('Debe seleccionar un paquete de plataforma válido'),
  category: z.enum(TEMPLATE_CATEGORIES).default('REPORT_CARD'),
  documentKind: z.enum(DOCUMENT_KINDS),
  templateKey: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'La clave de plantilla debe tener al menos 3 caracteres')
    .max(80)
    .regex(/^[a-z0-9_-]+$/, 'Solo minúsculas, números, guion y guion bajo'),
  layoutCode: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9_-]+$/, 'Solo minúsculas, números, guion y guion bajo'),
  name: z.string().trim().min(3, 'El nombre es obligatorio').max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  renderEngine: z.enum(TEMPLATE_RENDER_ENGINES).default('CUSTOM_MUSTACHE_SAFE'),
  exclusiveTenantId: z.string().uuid('Colegio exclusivo inválido').nullable().optional(),
  htmlTemplate: z.string().min(10, 'El cuerpo HTML/Mustache debe tener al menos 10 caracteres').max(200000),
  cssTemplate: z.string().max(100000).optional().default(''),
  pageFormat: z.enum(PDF_PAGE_FORMATS).default('LETTER'),
  orientation: z.enum(PDF_ORIENTATIONS).default('PORTRAIT'),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).max(999).optional().default(50),
});
export type SuperAdminTemplateDesignCreateInput = z.infer<
  typeof superAdminTemplateDesignCreateSchema
>;

export const superAdminTemplateDesignUpdateSchema = superAdminTemplateDesignCreateSchema
  .omit({ packageId: true, templateKey: true })
  .partial();
export type SuperAdminTemplateDesignUpdateInput = z.infer<
  typeof superAdminTemplateDesignUpdateSchema
>;

// =============================================================================
// CONFIGURACIÓN INSTITUCIONAL DE INSCRIPCIONES EN LÍNEA (cfg_modulos['admissions'].settings_json)
// =============================================================================

const optionalIsoDateTimeString = z
  .string()
  .trim()
  .refine((val) => !val || !Number.isNaN(Date.parse(val)), 'Fecha u hora inválida')
  .nullable()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

export const publicAdmissionsConfigSchema = z.object({
  // A. Calendario y textos
  enabled: z.boolean().default(true),
  opensAt: optionalIsoDateTimeString.default(null),
  closesAt: optionalIsoDateTimeString.default(null),
  allowCurrentYearTransfers: z.boolean().default(false),
  welcomeTitle: z.string().trim().max(150).nullable().optional().default(null),
  welcomeMessage: z.string().trim().max(1000).nullable().optional().default(null),
  closedMessage: z.string().trim().max(600).nullable().optional().default(null),
  postSubmitInstructions: z.string().trim().max(1000).nullable().optional().default(null),
  termsAndConditionsText: z.string().trim().max(8000).nullable().optional().default(null),

  // B. Verificación de correo (configurable por el colegio)
  requireEmailOtp: z.boolean().default(true),

  // C. Control fino de oferta pública y cupos
  allowedCampusIds: z.array(z.string().uuid()).default([]),
  allowedShiftIds: z.array(z.string().uuid()).default([]),
  allowedGradeLevelIds: z.array(z.string().uuid()).default([]),
  quotaDisplayMode: z.enum(PUBLIC_ADMISSIONS_QUOTA_MODES).default('STATUS_BADGE'),
  lowSeatsThreshold: z.coerce.number().int().min(1).max(50).default(5),
  blockSubmitWhenFull: z.boolean().default(false),

  // D. Personalización de campos del formulario público
  requirePrimaryGuardian: z.boolean().default(true),
  requirePhone: z.boolean().default(true),
  requireAddress: z.boolean().default(false),
  collectPreviousSchool: z.boolean().default(true),
  requirePreviousSchool: z.boolean().default(false),
  collectHealthAndSupportInfo: z.boolean().default(false),
});

export type PublicAdmissionsConfig = z.infer<typeof publicAdmissionsConfigSchema>;

export const publicAdmissionsConfigUpdateSchema = publicAdmissionsConfigSchema
  .partial()
  .extend({
    allowPublicRegistration: z.boolean().optional(),
    habeasDataPolicyText: z.string().trim().max(8000).nullable().optional(),
  })
  .refine(
    (d) => {
      if (d.opensAt && d.closesAt) {
        return Date.parse(d.closesAt) > Date.parse(d.opensAt);
      }
      return true;
    },
    {
      message: 'La fecha de cierre de inscripciones debe ser posterior a la fecha de apertura.',
      path: ['closesAt'],
    },
  );
export type PublicAdmissionsConfigUpdateInput = z.infer<
  typeof publicAdmissionsConfigUpdateSchema
>;

export const DEFAULT_PUBLIC_ADMISSIONS_CONFIG: PublicAdmissionsConfig =
  publicAdmissionsConfigSchema.parse({});

export function resolvePublicAdmissionsConfig(raw: unknown): PublicAdmissionsConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const parsed = publicAdmissionsConfigSchema.safeParse(obj);
  return parsed.success ? parsed.data : { ...DEFAULT_PUBLIC_ADMISSIONS_CONFIG };
}

export function evaluatePublicAdmissionsWindow(
  cfg: PublicAdmissionsConfig,
  now: Date = new Date(),
): {
  status: PublicAdmissionsWindowStatus;
  isOpen: boolean;
  opensAt: string | null;
  closesAt: string | null;
  reasonMessage: string | null;
} {
  if (!cfg.enabled) {
    return {
      status: 'DISABLED',
      isOpen: false,
      opensAt: cfg.opensAt ?? null,
      closesAt: cfg.closesAt ?? null,
      reasonMessage:
        cfg.closedMessage?.trim() ||
        'Las inscripciones en línea se encuentran temporalmente pausadas por la institución.',
    };
  }
  const nowMs = now.getTime();
  if (cfg.opensAt) {
    const openMs = Date.parse(cfg.opensAt);
    if (!Number.isNaN(openMs) && nowMs < openMs) {
      return {
        status: 'NOT_OPEN_YET',
        isOpen: false,
        opensAt: cfg.opensAt,
        closesAt: cfg.closesAt ?? null,
        reasonMessage:
          cfg.closedMessage?.trim() ||
          'El proceso de inscripciones en línea aún no ha iniciado. Consulta la fecha de apertura.',
      };
    }
  }
  if (cfg.closesAt) {
    const closeMs = Date.parse(cfg.closesAt);
    if (!Number.isNaN(closeMs) && nowMs > closeMs) {
      return {
        status: 'CLOSED',
        isOpen: false,
        opensAt: cfg.opensAt ?? null,
        closesAt: cfg.closesAt,
        reasonMessage:
          cfg.closedMessage?.trim() ||
          'El plazo de inscripciones en línea ha finalizado. Comunícate con Secretaría Académica.',
      };
    }
  }
  return {
    status: 'OPEN',
    isOpen: true,
    opensAt: cfg.opensAt ?? null,
    closesAt: cfg.closesAt ?? null,
    reasonMessage: null,
  };
}




// =============================================================================
// FASE 5C-1 — INTEGRAL_5D (CASCADA DE COMPONENTES, EVALUACIÓN FINAL, ENTREGAS Y PLANEACIONES)
// =============================================================================

export const componentSchemeItemInputSchema = z.object({
  id: z.string().uuid().optional(),
  code: upperCodeSchema,
  name: z.string().trim().min(2, 'El nombre del componente es obligatorio').max(100),
  weightPct: z.coerce
    .number()
    .min(0.01, 'El porcentaje debe ser mayor a 0%')
    .max(100, 'El porcentaje no puede superar 100%'),
  isPeriodExam: z.boolean().optional().default(false),
  colorHex: hexColorSchema.nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(99).optional(),
});
export type ComponentSchemeItemInput = z.infer<typeof componentSchemeItemInputSchema>;

export const componentSchemeUpsertSchema = z
  .object({
    scaleConfigId: z.string().uuid('Escala SIEE inválida').optional(),
    scopeType: z.enum(COMPONENT_SCOPE_TYPES).default('GLOBAL'),
    educationLevel: z.enum(EDUCATION_LEVELS).nullable().optional(),
    areaId: z.string().uuid('Área académica inválida').nullable().optional(),
    subjectId: z.string().uuid('Asignatura inválida').nullable().optional(),
    teacherAssignmentId: z.string().uuid('Carga docente inválida').nullable().optional(),
    name: z.string().trim().min(2, 'El nombre del esquema es obligatorio').max(140).optional(),
    isActive: z.boolean().optional().default(true),
    components: z
      .array(componentSchemeItemInputSchema)
      .min(1, 'Debe configurar al menos 1 componente evaluativo')
      .max(12, 'Máximo 12 componentes por esquema'),
  })
  .superRefine((data, ctx) => {
    const sum = Number(data.components.reduce((acc, c) => acc + c.weightPct, 0).toFixed(2));
    if (Math.abs(sum - 100) > 0.01) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['components'],
        message: `Los porcentajes de los componentes deben sumar exactamente 100% (actual: ${sum.toFixed(2)}%).`,
      });
    }
    const codes = new Set<string>();
    let periodExamCount = 0;
    data.components.forEach((c, idx) => {
      const norm = c.code.trim().toUpperCase();
      if (codes.has(norm)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['components', idx, 'code'],
          message: `El código de componente "${norm}" está duplicado.`,
        });
      }
      codes.add(norm);
      if (c.isPeriodExam) periodExamCount += 1;
    });
    if (periodExamCount > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['components'],
        message: 'Solo puede marcar máximo un componente como Evaluación de Periodo.',
      });
    }
    if (data.scopeType === 'LEVEL' && !data.educationLevel) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['educationLevel'],
        message: 'Debe seleccionar el nivel educativo para una regla de alcance LEVEL.',
      });
    }
    if (data.scopeType === 'AREA' && !data.areaId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['areaId'],
        message: 'Debe seleccionar el área académica para una regla de alcance AREA.',
      });
    }
    if (data.scopeType === 'SUBJECT' && !data.subjectId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subjectId'],
        message: 'Debe seleccionar la asignatura para una regla de alcance SUBJECT.',
      });
    }
    if (data.scopeType === 'TEACHING_LOAD' && !data.teacherAssignmentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['teacherAssignmentId'],
        message: 'Debe seleccionar la carga docente para una regla de alcance TEACHING_LOAD.',
      });
    }
  });
export type ComponentSchemeUpsertInput = z.infer<typeof componentSchemeUpsertSchema>;

export const teachingLoadComponentOverrideSchema = z.object({
  teacherAssignmentId: z.string().uuid('Carga docente inválida'),
  name: z.string().trim().min(2).max(140).optional(),
  components: z
    .array(componentSchemeItemInputSchema)
    .min(1, 'Debe incluir al menos 1 componente')
    .max(12),
});
export type TeachingLoadComponentOverrideInput = z.infer<
  typeof teachingLoadComponentOverrideSchema
>;

export const integralScoresBulkSchema = z.object({
  teacherAssignmentId: z.string().uuid('Carga docente inválida'),
  academicPeriodId: z.string().uuid('Periodo académico inválido'),
  closedModifyReason: z.string().trim().max(1000).optional(),
  scores: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('Matrícula inválida'),
        activityId: z.string().uuid('Actividad inválida'),
        score: z.coerce.number().min(0).max(1000).nullable(),
        observations: z.string().trim().max(255).nullable().optional(),
      }),
    )
    .min(1, 'Debe enviar al menos una calificación de actividad'),
});
export type IntegralScoresBulkInput = z.infer<typeof integralScoresBulkSchema>;

export const finalExamScoreUpsertSchema = z.object({
  enrollmentId: z.string().uuid('Matrícula inválida'),
  subjectId: z.string().uuid('Asignatura inválida'),
  academicYearId: z.string().uuid('Año lectivo inválido'),
  finalExamScore: z.coerce.number().min(0).max(1000).nullable(),
  finalExamObservation: z.string().trim().max(1000).nullable().optional(),
  reason: z.string().trim().max(1000).optional(),
});
export type FinalExamScoreUpsertInput = z.infer<typeof finalExamScoreUpsertSchema>;

export const finalExamScoresBulkSchema = z.object({
  academicGroupId: z.string().uuid('Grupo académico inválido'),
  subjectId: z.string().uuid('Asignatura inválida'),
  academicYearId: z.string().uuid('Año lectivo inválido'),
  reason: z.string().trim().max(1000).optional(),
  entries: z
    .array(
      z.object({
        enrollmentId: z.string().uuid('Matrícula inválida'),
        finalExamScore: z.coerce.number().min(0).max(1000).nullable(),
        finalExamObservation: z.string().trim().max(1000).nullable().optional(),
      }),
    )
    .min(1, 'Debe enviar al menos una calificación de evaluación final'),
});
export type FinalExamScoresBulkInput = z.infer<typeof finalExamScoresBulkSchema>;

// Entregas digitales de actividades por parte de estudiantes
export const studentActivitySubmissionUpsertSchema = z.object({
  textResponse: z.string().trim().max(15000).nullable().optional(),
  attachmentFileId: z.string().uuid('Archivo adjunto inválido').nullable().optional(),
  submit: z.boolean().optional().default(true),
});
export type StudentActivitySubmissionUpsertInput = z.infer<
  typeof studentActivitySubmissionUpsertSchema
>;

export const teacherGradeSubmissionSchema = z.object({
  score: z.coerce.number().min(0).max(1000).nullable().optional(),
  status: z.enum(SUBMISSION_STATUSES).optional().default('GRADED'),
  teacherFeedback: z.string().trim().max(3000).nullable().optional(),
  closedModifyReason: z.string().trim().max(1000).optional(),
});
export type TeacherGradeSubmissionInput = z.infer<typeof teacherGradeSubmissionSchema>;

// Planeaciones Docentes (eva_planeaciones)
export const lessonPlanPerformanceItemSchema = z.object({
  id: z.string().uuid().optional(),
  tempKey: z.string().trim().max(64).optional(),
  sourcePerformanceId: z.string().uuid().nullable().optional(),
  code: upperCodeSchema.optional(),
  title: z.string().trim().min(3, 'El título del desempeño es obligatorio').max(180),
  description: z.string().trim().min(5, 'La descripción pedagógica es obligatoria').max(3000),
  dimension: z.enum(PERFORMANCE_DIMENSIONS).nullable().optional(),
  weightPct: z.coerce.number().min(0.01).max(100).nullable().optional(),
  isPiarAdapted: z.boolean().optional().default(false),
  piarNotes: z.string().trim().max(1500).nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
});
export type LessonPlanPerformanceItemInput = z.infer<typeof lessonPlanPerformanceItemSchema>;

export const lessonPlanActivityItemSchema = z.object({
  id: z.string().uuid().optional(),
  evaluationComponentId: z.string().uuid().nullable().optional(),
  componentCode: upperCodeSchema.nullable().optional(),
  activityCategory: z.enum(ACTIVITY_CATEGORIES).optional().default('TAREA'),
  deliveryMode: z.enum(ACTIVITY_DELIVERY_MODES).optional().default('PRESENCIAL_FISICA'),
  isPeriodExam: z.boolean().optional().default(false),
  title: z.string().trim().min(2, 'El título de la actividad es obligatorio').max(160),
  description: z.string().trim().max(4000).nullable().optional(),
  evaluationCriteria: z.string().trim().max(3000).nullable().optional(),
  piarAdaptationNote: z.string().trim().max(2000).nullable().optional(),
  weightPct: z.coerce.number().min(0.01).max(100).nullable().optional(),
  plannedDueDate: dateStringSchema.nullable().optional(),
  orderIndex: z.coerce.number().int().min(0).max(999).optional().default(0),
  linkedPerformanceKeys: z.array(z.string().trim().min(1).max(64)).max(25).optional().default([]),
});
export type LessonPlanActivityItemInput = z.infer<typeof lessonPlanActivityItemSchema>;

export const lessonPlanCreateSchema = z
  .object({
    academicYearId: z.string().uuid('Año lectivo inválido').optional(),
    academicPeriodId: z.string().uuid('Debe seleccionar un periodo académico válido'),
    subjectId: z.string().uuid('Debe seleccionar una asignatura válida'),
    gradeLevelId: z.string().uuid('Debe seleccionar un grado válido'),
    targetScope: z.enum(LESSON_PLAN_TARGET_SCOPES).default('TEACHING_LOAD'),
    teacherAssignmentId: z.string().uuid('Carga docente inválida').nullable().optional(),
    title: z.string().trim().min(3, 'El título de la planeación debe tener al menos 3 caracteres').max(200),
    standardsDba: z.string().trim().max(6000).nullable().optional(),
    learningObjectives: z.string().trim().max(6000).nullable().optional(),
    thematicUnits: z.string().trim().max(8000).nullable().optional(),
    methodology: z.string().trim().max(6000).nullable().optional(),
    resources: z.string().trim().max(4000).nullable().optional(),
    evaluationCriteria: z.string().trim().max(4000).nullable().optional(),
    piarStrategies: z.string().trim().max(4000).nullable().optional(),
    estimatedWeeks: z.coerce.number().int().min(1).max(40).nullable().optional(),
    performances: z.array(lessonPlanPerformanceItemSchema).max(40).optional().default([]),
    activities: z.array(lessonPlanActivityItemSchema).max(60).optional().default([]),
  })
  .refine(
    (d) => d.targetScope !== 'TEACHING_LOAD' || Boolean(d.teacherAssignmentId),
    {
      message: 'Cuando el alcance es por carga puntual, debes seleccionar el grupo/carga docente.',
      path: ['teacherAssignmentId'],
    },
  );
export type LessonPlanCreateInput = z.infer<typeof lessonPlanCreateSchema>;

export const lessonPlanUpdateSchema = z.object({
  targetScope: z.enum(LESSON_PLAN_TARGET_SCOPES).optional(),
  teacherAssignmentId: z.string().uuid('Carga docente inválida').nullable().optional(),
  title: z.string().trim().min(3).max(200).optional(),
  standardsDba: z.string().trim().max(6000).nullable().optional(),
  learningObjectives: z.string().trim().max(6000).nullable().optional(),
  thematicUnits: z.string().trim().max(8000).nullable().optional(),
  methodology: z.string().trim().max(6000).nullable().optional(),
  resources: z.string().trim().max(4000).nullable().optional(),
  evaluationCriteria: z.string().trim().max(4000).nullable().optional(),
  piarStrategies: z.string().trim().max(4000).nullable().optional(),
  estimatedWeeks: z.coerce.number().int().min(1).max(40).nullable().optional(),
  status: z.enum(LESSON_PLAN_STATUSES).optional(),
  performances: z.array(lessonPlanPerformanceItemSchema).max(40).optional(),
  activities: z.array(lessonPlanActivityItemSchema).max(60).optional(),
});
export type LessonPlanUpdateInput = z.infer<typeof lessonPlanUpdateSchema>;

export const lessonPlanReviewSchema = z
  .object({
    action: z.enum(['APPROVE', 'APPROVE_AND_PUBLISH', 'REQUEST_CHANGES']),
    reviewNotes: z.string().trim().max(3000).nullable().optional(),
    targetAssignmentIds: z.array(z.string().uuid()).optional(),
  })
  .refine(
    (d) =>
      d.action !== 'REQUEST_CHANGES' ||
      (typeof d.reviewNotes === 'string' && d.reviewNotes.trim().length >= 10),
    {
      message: 'Al devolver una planeación debes indicar observaciones claras de al menos 10 caracteres.',
      path: ['reviewNotes'],
    },
  );
export type LessonPlanReviewInput = z.infer<typeof lessonPlanReviewSchema>;

export const lessonPlanPublishSchema = z.object({
  targetAssignmentIds: z.array(z.string().uuid()).optional(),
});
export type LessonPlanPublishInput = z.infer<typeof lessonPlanPublishSchema>;

export const lessonPlanCloneSchema = z.object({
  targetAcademicPeriodId: z.string().uuid('Periodo destino inválido'),
  targetAssignmentId: z.string().uuid('Carga docente destino inválida').nullable().optional(),
  title: z.string().trim().min(3).max(200).optional(),
});
export type LessonPlanCloneInput = z.infer<typeof lessonPlanCloneSchema>;

// =============================================================================
// FASE 5C-2 — BANCO DE PREGUNTAS, EVALUACIONES EN LÍNEA Y PORTAL ESTUDIANTE
// =============================================================================

export const questionChoiceOptionSchema = z.object({
  id: z.string().trim().min(1).max(48),
  text: z.string().trim().min(1, 'El texto de la opción es obligatorio').max(1000),
  isCorrect: z.boolean().default(false),
});

export const questionMatchingPairSchema = z.object({
  id: z.string().trim().min(1).max(48),
  leftText: z.string().trim().min(1, 'El elemento de la columna A es obligatorio').max(500),
  rightText: z.string().trim().min(1, 'El elemento de la columna B es obligatorio').max(500),
});

export const questionConfigJsonSchema = z.object({
  options: z.array(questionChoiceOptionSchema).max(10).optional(),
  correctBoolean: z.boolean().optional(),
  acceptedAnswers: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  caseSensitive: z.boolean().optional().default(false),
  ignoreAccents: z.boolean().optional().default(true),
  pairs: z.array(questionMatchingPairSchema).max(12).optional(),
  templateText: z.string().trim().max(4000).optional(),
  blanks: z
    .array(
      z.object({
        index: z.coerce.number().int().min(0).max(20),
        acceptedAnswers: z.array(z.string().trim().min(1).max(200)).min(1).max(10),
      }),
    )
    .max(20)
    .optional(),
  rubricHint: z.string().trim().max(2000).optional(),
  maxWords: z.coerce.number().int().min(10).max(5000).nullable().optional(),
});
export type QuestionConfigJson = z.infer<typeof questionConfigJsonSchema>;

export function validateQuestionPayloadByType(
  questionType: (typeof QUESTION_TYPES)[number],
  config: QuestionConfigJson,
  ctx: z.RefinementCtx,
): void {
  if (questionType === 'MULTIPLE_CHOICE_SINGLE') {
    const opts = config.options ?? [];
    if (opts.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['configJson', 'options'],
        message: 'Debes agregar al menos 2 opciones de respuesta.',
      });
      return;
    }
    const correctCount = opts.filter((o) => o.isCorrect).length;
    if (correctCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['configJson', 'options'],
        message: 'En Selección Múltiple (1 correcta) debes marcar exactamente 1 opción como correcta.',
      });
    }
  } else if (questionType === 'MULTIPLE_CHOICE_MULTI') {
    const opts = config.options ?? [];
    if (opts.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['configJson', 'options'],
        message: 'Debes agregar al menos 2 opciones de respuesta.',
      });
      return;
    }
    const correctCount = opts.filter((o) => o.isCorrect).length;
    if (correctCount < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['configJson', 'options'],
        message: 'Debes marcar al menos 1 opción como correcta.',
      });
    }
  } else if (questionType === 'TRUE_FALSE') {
    if (typeof config.correctBoolean !== 'boolean') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['configJson', 'correctBoolean'],
        message: 'Debes indicar si la respuesta correcta es Verdadero o Falso.',
      });
    }
  } else if (questionType === 'SHORT_ANSWER') {
    if (!config.acceptedAnswers || config.acceptedAnswers.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['configJson', 'acceptedAnswers'],
        message: 'Debes escribir al menos una respuesta aceptada para la autocalificación.',
      });
    }
  } else if (questionType === 'MATCHING') {
    if (!config.pairs || config.pairs.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['configJson', 'pairs'],
        message: 'Debes configurar al menos 2 parejas para relacionar columnas.',
      });
    }
  } else if (questionType === 'FILL_BLANKS') {
    const hasBrackets = Boolean(config.templateText && /\[[^\[\]]+\]/.test(config.templateText));
    const hasBlanks = Boolean(config.blanks && config.blanks.length > 0);
    if (!hasBrackets && !hasBlanks) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['configJson', 'templateText'],
        message: 'Escribe al menos una palabra entre corchetes, por ejemplo: La capital es [Bogotá].',
      });
    }
  }
}

export const questionBankItemCreateSchema = z
  .object({
    subjectId: z.string().uuid('Debe seleccionar una asignatura válida'),
    gradeLevelId: z.string().uuid('Grado inválido').nullable().optional(),
    learningPerformanceId: z.string().uuid('Desempeño inválido').nullable().optional(),
    scope: z.enum(QUESTION_SCOPES).optional().default('PERSONAL'),
    questionType: z.enum(QUESTION_TYPES),
    difficulty: z.enum(QUESTION_DIFFICULTIES).optional().default('BASIC'),
    promptText: z
      .string()
      .trim()
      .min(3, 'El enunciado de la pregunta debe tener al menos 3 caracteres')
      .max(4000),
    imageFileId: z.string().uuid('Imagen inválida').nullable().optional(),
    configJson: questionConfigJsonSchema,
    explanationText: z.string().trim().max(2000).nullable().optional(),
    defaultPoints: z.coerce.number().min(0.1).max(1000).optional().default(1),
    tags: z.array(z.string().trim().min(1).max(40)).max(10).optional().default([]),
    isActive: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => validateQuestionPayloadByType(data.questionType, data.configJson, ctx));
export type QuestionBankItemCreateInput = z.infer<typeof questionBankItemCreateSchema>;

export const questionBankItemUpdateSchema = z.object({
  gradeLevelId: z.string().uuid('Grado inválido').nullable().optional(),
  learningPerformanceId: z.string().uuid('Desempeño inválido').nullable().optional(),
  scope: z.enum(QUESTION_SCOPES).optional(),
  questionType: z.enum(QUESTION_TYPES).optional(),
  difficulty: z.enum(QUESTION_DIFFICULTIES).optional(),
  promptText: z.string().trim().min(3).max(4000).optional(),
  imageFileId: z.string().uuid('Imagen inválida').nullable().optional(),
  configJson: questionConfigJsonSchema.optional(),
  explanationText: z.string().trim().max(2000).nullable().optional(),
  defaultPoints: z.coerce.number().min(0.1).max(1000).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  isActive: z.boolean().optional(),
});
export type QuestionBankItemUpdateInput = z.infer<typeof questionBankItemUpdateSchema>;

export const onlineAssessmentUpsertSchema = z
  .object({
    activityId: z.string().uuid('Actividad evaluativa inválida'),
    status: z.enum(ASSESSMENT_STATUSES).optional(),
    instructions: z.string().trim().max(4000).nullable().optional(),
    opensAt: dateTimeStringSchema.nullable().optional(),
    closesAt: dateTimeStringSchema.nullable().optional(),
    timeLimitMinutes: z.coerce.number().int().min(1).max(360).nullable().optional(),
    piarExtraTimePct: z.coerce.number().int().min(0).max(200).optional().default(25),
    maxAttempts: z.coerce.number().int().min(1).max(20).optional().default(1),
    attemptGradingRule: z.enum(ASSESSMENT_ATTEMPT_GRADING_RULES).optional().default('HIGHEST'),
    scoreConversionMode: z
      .enum(ASSESSMENT_SCORE_CONVERSION_MODES)
      .optional()
      .default('PROPORTIONAL_FLOOR'),
    shuffleQuestions: z.boolean().optional().default(true),
    shuffleOptions: z.boolean().optional().default(true),
    feedbackMode: z.enum(ASSESSMENT_FEEDBACK_MODES).optional().default('IMMEDIATE'),
    autoSyncToGradebook: z.boolean().optional().default(true),
  })
  .refine(
    (d) => {
      if (d.opensAt && d.closesAt) {
        return Date.parse(d.closesAt) > Date.parse(d.opensAt);
      }
      return true;
    },
    {
      message: 'La fecha de cierre de la evaluación debe ser posterior a la fecha de apertura.',
      path: ['closesAt'],
    },
  );
export type OnlineAssessmentUpsertInput = z.infer<typeof onlineAssessmentUpsertSchema>;

export const onlineAssessmentQuestionUpsertSchema = z
  .object({
    id: z.string().uuid().optional(),
    sourceQuestionId: z.string().uuid().nullable().optional(),
    saveToBank: z.boolean().optional().default(true),
    bankScope: z.enum(QUESTION_SCOPES).optional().default('PERSONAL'),
    difficulty: z.enum(QUESTION_DIFFICULTIES).optional().default('BASIC'),
    learningPerformanceId: z.string().uuid().nullable().optional(),
    questionType: z.enum(QUESTION_TYPES),
    promptText: z.string().trim().min(3, 'El enunciado es obligatorio').max(4000),
    imageFileId: z.string().uuid().nullable().optional(),
    configJson: questionConfigJsonSchema,
    explanationText: z.string().trim().max(2000).nullable().optional(),
    points: z.coerce.number().min(0.1).max(1000).optional().default(1),
    orderIndex: z.coerce.number().int().min(0).max(500).optional(),
  })
  .superRefine((data, ctx) => validateQuestionPayloadByType(data.questionType, data.configJson, ctx));
export type OnlineAssessmentQuestionUpsertInput = z.infer<
  typeof onlineAssessmentQuestionUpsertSchema
>;

export const onlineAssessmentAttachBankSchema = z.object({
  questionIds: z.array(z.string().uuid()).max(100).optional().default([]),
  randomFilter: z
    .object({
      count: z.coerce.number().int().min(1).max(50),
      difficulty: z.enum(QUESTION_DIFFICULTIES).nullable().optional(),
      learningPerformanceId: z.string().uuid().nullable().optional(),
      questionType: z.enum(QUESTION_TYPES).nullable().optional(),
      onlyAutoGradable: z.boolean().optional().default(false),
    })
    .nullable()
    .optional(),
  pointsPerQuestion: z.coerce.number().min(0.1).max(1000).nullable().optional(),
});
export type OnlineAssessmentAttachBankInput = z.infer<typeof onlineAssessmentAttachBankSchema>;

export const onlineAssessmentEqualizePointsSchema = z.object({
  targetTotalPoints: z.coerce.number().min(1).max(1000).optional().default(100),
});
export type OnlineAssessmentEqualizePointsInput = z.infer<
  typeof onlineAssessmentEqualizePointsSchema
>;

export const studentAttemptAnswerSaveSchema = z.object({
  assessmentQuestionId: z.string().uuid('Pregunta inválida'),
  answerPayload: z.record(z.unknown()),
});
export type StudentAttemptAnswerSaveInput = z.infer<typeof studentAttemptAnswerSaveSchema>;

export const studentAttemptSubmitSchema = z.object({
  answers: z.array(studentAttemptAnswerSaveSchema).optional(),
});
export type StudentAttemptSubmitInput = z.infer<typeof studentAttemptSubmitSchema>;

export const manualGradeAttemptSchema = z.object({
  grades: z
    .array(
      z.object({
        answerId: z.string().uuid('Respuesta inválida'),
        earnedPoints: z.coerce.number().min(0).max(1000),
        manualFeedback: z.string().trim().max(2000).nullable().optional(),
      }),
    )
    .min(1, 'Debe enviar al menos una calificación'),
  teacherFeedback: z.string().trim().max(3000).nullable().optional(),
  syncToGradebook: z.boolean().optional().default(true),
});
export type ManualGradeAttemptInput = z.infer<typeof manualGradeAttemptSchema>;

// =============================================================================
// CONFIGURACIÓN SMTP (GLOBAL SUPERADMIN + OPCIONAL POR COLEGIO CON CIFRADO .ENV)
// =============================================================================

export const SMTP_ENCRYPTION_MODES = ['STARTTLS', 'SSL_TLS', 'NONE'] as const;
export type SmtpEncryptionMode = (typeof SMTP_ENCRYPTION_MODES)[number];

export const SMTP_AUTH_METHODS = ['PASSWORD', 'GOOGLE_OAUTH2'] as const;
export type SmtpAuthMethod = (typeof SMTP_AUTH_METHODS)[number];

export const SMTP_PROVIDER_PRESETS = [
  'CUSTOM',
  'GMAIL',
  'OUTLOOK',
  'BREVO',
  'RESEND',
  'MAILGUN',
  'SES',
  'MAILPIT',
] as const;
export type SmtpProviderPreset = (typeof SMTP_PROVIDER_PRESETS)[number];

export interface SmtpProviderPresetSpec {
  code: SmtpProviderPreset;
  label: string;
  host: string;
  port: number;
  encryptionMode: SmtpEncryptionMode;
  requireAuth: boolean;
  hint: string;
}

export const SMTP_PROVIDER_PRESET_CATALOG: readonly SmtpProviderPresetSpec[] = [
  {
    code: 'CUSTOM',
    label: 'Servidor SMTP Personalizado',
    host: '',
    port: 587,
    encryptionMode: 'STARTTLS',
    requireAuth: true,
    hint: 'Configura manualmente cualquier servidor SMTP corporativo, cPanel o proveedor propio.',
  },
  {
    code: 'GMAIL',
    label: 'Google Workspace / Gmail',
    host: 'smtp.gmail.com',
    port: 587,
    encryptionMode: 'STARTTLS',
    requireAuth: true,
    hint: 'Usa una Contraseña de Aplicación (App Password) generada con 2FA activo en Google.',
  },
  {
    code: 'OUTLOOK',
    label: 'Microsoft 365 / Outlook',
    host: 'smtp.office365.com',
    port: 587,
    encryptionMode: 'STARTTLS',
    requireAuth: true,
    hint: 'Habilita Authenticated SMTP en el buzón de Microsoft 365 y usa el correo remitente como usuario.',
  },
  {
    code: 'BREVO',
    label: 'Brevo (Sendinblue)',
    host: 'smtp-relay.brevo.com',
    port: 587,
    encryptionMode: 'STARTTLS',
    requireAuth: true,
    hint: 'Usa tu usuario SMTP de Brevo y la clave SMTP generada en el panel SMTP & API.',
  },
  {
    code: 'RESEND',
    label: 'Resend SMTP',
    host: 'smtp.resend.com',
    port: 465,
    encryptionMode: 'SSL_TLS',
    requireAuth: true,
    hint: 'Usa "resend" como usuario y tu API Key (re_...) como contraseña SMTP.',
  },
  {
    code: 'MAILGUN',
    label: 'Mailgun SMTP',
    host: 'smtp.mailgun.org',
    port: 587,
    encryptionMode: 'STARTTLS',
    requireAuth: true,
    hint: 'Usa las credenciales SMTP del dominio verificado en Mailgun (postmaster@...).',
  },
  {
    code: 'SES',
    label: 'Amazon SES',
    host: 'email-smtp.us-east-1.amazonaws.com',
    port: 587,
    encryptionMode: 'STARTTLS',
    requireAuth: true,
    hint: 'Ajusta la región en el host (ej. us-east-1) y usa las credenciales SMTP IAM de SES.',
  },
  {
    code: 'MAILPIT',
    label: 'Mailpit / Desarrollo Local',
    host: '127.0.0.1',
    port: 1026,
    encryptionMode: 'NONE',
    requireAuth: false,
    hint: 'Captura correos localmente en Mailpit (puerto 1026 en CINCO D) sin envío real a internet.',
  },
] as const;

export const smtpConfigUpsertSchema = z
  .object({
    enabled: z.boolean(),
    providerPreset: z.enum(SMTP_PROVIDER_PRESETS).default('CUSTOM'),
    authMethod: z.enum(SMTP_AUTH_METHODS).default('PASSWORD'),
    host: z.string().trim().max(255, 'El host SMTP no debe superar 255 caracteres'),
    port: z.coerce
      .number()
      .int('El puerto debe ser un número entero')
      .min(1, 'El puerto debe ser mayor o igual a 1')
      .max(65535, 'El puerto no puede superar 65535'),
    encryptionMode: z.enum(SMTP_ENCRYPTION_MODES).default('STARTTLS'),
    requireAuth: z.boolean().default(true),
    username: z.string().trim().max(255).nullable().optional(),
    smtpPassword: z.string().max(512).optional(),
    clearPassword: z.boolean().optional().default(false),
    oauthClientId: z.string().trim().max(255).nullable().optional(),
    oauthClientSecret: z.string().max(512).optional(),
    clearOauthClientSecret: z.boolean().optional().default(false),
    fromName: z
      .string()
      .trim()
      .min(1, 'Ingresa el nombre visible del remitente')
      .max(160, 'El nombre del remitente no debe superar 160 caracteres'),
    fromEmail: normalizedEmailSchema,
    replyToEmail: z
      .union([z.literal(''), normalizedEmailSchema])
      .nullable()
      .optional()
      .transform((v) => (v && v.trim() ? v.trim().toLowerCase() : null)),
    connectionTimeoutMs: z.coerce
      .number()
      .int()
      .min(2000, 'El tiempo de espera mínimo es 2000 ms')
      .max(60000, 'El tiempo de espera máximo es 60000 ms')
      .default(10000),
    allowSelfSignedTls: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.enabled) {
      if (!data.host || data.host.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['host'],
          message: 'Ingresa el servidor SMTP (host) para activar el envío.',
        });
      }
      if (
        data.authMethod === 'PASSWORD' &&
        data.requireAuth &&
        (!data.username || data.username.trim().length === 0)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['username'],
          message: 'Ingresa el usuario o correo SMTP cuando la autenticación está activa.',
        });
      }
    }
  });
export type SmtpConfigUpsertInput = z.infer<typeof smtpConfigUpsertSchema>;

export const googleSmtpOauthStartSchema = z.object({
  loginHint: z
    .union([z.literal(''), normalizedEmailSchema])
    .nullable()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim().toLowerCase() : undefined)),
  oauthClientId: z.string().trim().max(255).nullable().optional(),
  oauthClientSecret: z.string().max(512).optional(),
  fromName: z.string().trim().max(160).optional(),
  fromEmail: z
    .union([z.literal(''), normalizedEmailSchema])
    .nullable()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim().toLowerCase() : undefined)),
  returnOrigin: z.string().trim().max(255).optional(),
});
export type GoogleSmtpOauthStartInput = z.infer<typeof googleSmtpOauthStartSchema>;

export const smtpTestConnectionSchema = z.object({
  recipientEmail: normalizedEmailSchema,
  useSavedConfig: z.boolean().optional().default(true),
  overrideConfig: z
    .object({
      host: z.string().trim().min(3, 'Ingresa el host SMTP').max(255),
      port: z.coerce.number().int().min(1).max(65535),
      encryptionMode: z.enum(SMTP_ENCRYPTION_MODES).default('STARTTLS'),
      requireAuth: z.boolean().default(true),
      username: z.string().trim().max(255).nullable().optional(),
      smtpPassword: z.string().max(512).optional(),
      fromName: z.string().trim().min(1).max(160),
      fromEmail: normalizedEmailSchema,
      replyToEmail: z
        .union([z.literal(''), normalizedEmailSchema])
        .nullable()
        .optional()
        .transform((v) => (v && v.trim() ? v.trim().toLowerCase() : null)),
      connectionTimeoutMs: z.coerce.number().int().min(2000).max(60000).default(10000),
      allowSelfSignedTls: z.boolean().optional().default(false),
    })
    .optional(),
});
export type SmtpTestConnectionInput = z.infer<typeof smtpTestConnectionSchema>;

// =============================================================================
// TRASLADOS DE OTRA INSTITUCIÓN, VIGENCIA POR PERIODO Y HOMOLOGACIÓN DE NOTAS
// =============================================================================

export const transferPeriodParticipationItemSchema = z.object({
  academicPeriodId: z.string().uuid('Periodo académico inválido'),
  isActiveInSchool: z.boolean(),
});

export const transferGradeEntrySchema = z.object({
  subjectId: z.string().uuid('Asignatura inválida'),
  academicPeriodId: z.string().uuid('Periodo académico inválido'),
  numericScore: z.number().min(0).max(100).nullable().optional(),
  qualitativeCode: z.string().trim().max(40).nullable().optional(),
  clearGrade: z.boolean().optional().default(false),
});

export const transferGradesSaveSchema = z.object({
  isTransferStudent: z.boolean().optional(),
  entryPeriodNumber: z.number().int().min(1).max(12).nullable().optional(),
  previousInstitution: z.string().trim().max(180).nullable().optional(),
  observations: z.string().trim().max(2000).nullable().optional(),
  periodParticipations: z.array(transferPeriodParticipationItemSchema).optional(),
  forceDeactivateWithTeacherData: z.boolean().optional().default(false),
  grades: z.array(transferGradeEntrySchema).optional().default([]),
});
export type TransferGradesSaveInput = z.infer<typeof transferGradesSaveSchema>;

// =============================================================================
// PLANTILLAS EDITABLES DE CERTIFICADOS POR INSTITUCIÓN (cfg_certificados_plantillas)
// =============================================================================

export const certificatePrintLayoutSchema = z.object({
  fitToOnePage: z.boolean().default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.fitToOnePage),
  marginPreset: z
    .enum(CERTIFICATE_MARGIN_PRESETS)
    .default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.marginPreset),
  scalePct: z.coerce
    .number()
    .int()
    .min(70)
    .max(100)
    .default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.scalePct),
  fontSizePx: z.coerce
    .number()
    .min(9)
    .max(14)
    .default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.fontSizePx),
  lineHeight: z.coerce
    .number()
    .min(1.1)
    .max(1.8)
    .default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.lineHeight),
  paragraphGapPx: z.coerce
    .number()
    .int()
    .min(2)
    .max(18)
    .default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.paragraphGapPx),
  tableCellPaddingY: z.coerce
    .number()
    .int()
    .min(2)
    .max(10)
    .default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.tableCellPaddingY),
  signatureTopGapPx: z.coerce
    .number()
    .int()
    .min(4)
    .max(48)
    .default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.signatureTopGapPx),
  framePaddingPx: z.coerce
    .number()
    .int()
    .min(6)
    .max(24)
    .default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.framePaddingPx),
  signatureAnchor: z
    .enum(CERTIFICATE_SIGNATURE_ANCHORS)
    .default(DEFAULT_CERTIFICATE_PRINT_LAYOUT.signatureAnchor),
});
export type CertificatePrintLayoutInput = z.infer<typeof certificatePrintLayoutSchema>;

export function resolveCertificatePrintLayout(raw: unknown): CertificatePrintLayoutInput {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const parsed = certificatePrintLayoutSchema.safeParse(obj);
  return parsed.success ? parsed.data : { ...DEFAULT_CERTIFICATE_PRINT_LAYOUT };
}

export const certificateTemplateOptionsSchema = z.object({
  showDoubleBorder: z.boolean().default(true),
  showApprovalDecreeBlock: z.boolean().default(true),
  showDecree2150Note: z.boolean().default(true),
  decree2150NoteText: z
    .string()
    .trim()
    .max(400)
    .default(
      'De conformidad con el Decreto 2150 de 1995, la firma mecánica aquí plasmada tiene la misma validez legal.',
    ),
  fallbackToEnrollmentIfWithdrawn: z.boolean().default(false),
  showNumericScoreColumnMode: z.enum(CERTIFICATE_NUMERIC_SCORE_MODES).default('AUTO'),
  previousYearsStatusFilter: z.enum(CERTIFICATE_PREVIOUS_YEARS_FILTERS).default('PROMOTED_ONLY'),
  weeksPerYear: z.coerce.number().int().min(1).max(52).default(40),
  enableUniversityFields: z.boolean().default(false),
  enableGradesData: z.boolean().default(false),
  enablePreviousYearsData: z.boolean().default(false),
  enableHourlyIntensityData: z.boolean().default(false),
  showCityOnCertificates: z.boolean().default(true),
  cityExpedition: z.string().trim().max(120).nullable().optional(),
  defaultPurpose: z.string().trim().max(250).nullable().optional(),
  printLayout: certificatePrintLayoutSchema.default(DEFAULT_CERTIFICATE_PRINT_LAYOUT),
});
export type CertificateTemplateOptions = z.infer<typeof certificateTemplateOptionsSchema>;
export const DEFAULT_CERTIFICATE_TEMPLATE_OPTIONS: CertificateTemplateOptions =
  certificateTemplateOptionsSchema.parse({});

export function resolveCertificateTemplateOptions(raw: unknown): CertificateTemplateOptions {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const normalized = {
    ...obj,
    printLayout: resolveCertificatePrintLayout(obj.printLayout),
  };
  const parsed = certificateTemplateOptionsSchema.safeParse(normalized);
  return parsed.success ? parsed.data : { ...DEFAULT_CERTIFICATE_TEMPLATE_OPTIONS };
}

export const certificateTemplateCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(3, 'El código debe tener al menos 3 caracteres')
    .max(64, 'El código no puede superar 64 caracteres')
    .regex(/^[A-Z0-9_]+$/, 'Usa solo letras mayúsculas, números y guion bajo'),
  name: z
    .string()
    .trim()
    .min(3, 'El nombre del certificado debe tener al menos 3 caracteres')
    .max(140, 'Máximo 140 caracteres'),
  description: z.string().trim().max(1000).nullable().optional(),
  htmlTemplate: z
    .string()
    .min(10, 'El contenido HTML debe tener al menos 10 caracteres')
    .max(200000, 'El contenido HTML es demasiado extenso'),
  cssTemplate: z.string().max(100000, 'El CSS es demasiado extenso').optional().default(''),
  headerMode: z.enum(TEMPLATE_HEADER_FOOTER_MODES).optional().default('INHERIT_DEFAULT'),
  headerPresetCode: z.enum(HEADER_PRESET_CODES).nullable().optional(),
  headerOverridesJson: documentHeaderConfigSchema.partial().nullable().optional(),
  footerMode: z.enum(TEMPLATE_HEADER_FOOTER_MODES).optional().default('INHERIT_DEFAULT'),
  footerPresetCode: z.enum(FOOTER_PRESET_CODES).nullable().optional(),
  footerOverridesJson: documentFooterConfigSchema.partial().nullable().optional(),
  pageFormat: z.enum(['INHERIT', ...PDF_PAGE_FORMATS]).optional().default('LETTER'),
  orientation: z.enum(PDF_ORIENTATIONS).optional().default('PORTRAIT'),
  signaturesJson: documentSignaturesConfigSchema.optional(),
  optionsJson: certificateTemplateOptionsSchema.partial().optional(),
  sortOrder: z.coerce.number().int().min(1).max(999).optional(),
  isActive: z.boolean().optional().default(true),
});
export type CertificateTemplateCreateInput = z.infer<typeof certificateTemplateCreateSchema>;

export const certificateTemplateUpdateSchema = certificateTemplateCreateSchema
  .omit({ code: true })
  .partial();
export type CertificateTemplateUpdateInput = z.infer<typeof certificateTemplateUpdateSchema>;

export const certificateTemplateToggleSchema = z.object({
  isActive: z.boolean(),
});
export type CertificateTemplateToggleInput = z.infer<typeof certificateTemplateToggleSchema>;

export const certificateTemplatePreviewSchema = z.object({
  certificateTemplateId: z.string().uuid().optional(),
  certificateCode: z.string().trim().min(2).max(64).optional(),
  name: z.string().trim().max(140).optional(),
  htmlTemplate: z.string().max(200000).optional(),
  cssTemplate: z.string().max(100000).optional(),
  headerMode: z.enum(TEMPLATE_HEADER_FOOTER_MODES).optional(),
  headerPresetCode: z.enum(HEADER_PRESET_CODES).nullable().optional(),
  headerOverridesJson: documentHeaderConfigSchema.partial().nullable().optional(),
  footerMode: z.enum(TEMPLATE_HEADER_FOOTER_MODES).optional(),
  footerPresetCode: z.enum(FOOTER_PRESET_CODES).nullable().optional(),
  footerOverridesJson: documentFooterConfigSchema.partial().nullable().optional(),
  pageFormat: z.enum(['INHERIT', ...PDF_PAGE_FORMATS]).optional(),
  orientation: z.enum(PDF_ORIENTATIONS).optional(),
  signaturesJson: documentSignaturesConfigSchema.optional(),
  optionsJson: certificateTemplateOptionsSchema.partial().optional(),
  // Fuente de datos: si se pasa enrollmentId usa ese estudiante real; si no, datos de ejemplo
  enrollmentId: z.string().uuid().nullable().optional(),
  // Parámetros contextuales de vista previa
  universityName: z.string().trim().max(220).nullable().optional(),
  tuitionAmount: z.coerce.number().min(0).max(999999999).nullable().optional(),
  showNumericScoreMode: z.enum(CERTIFICATE_NUMERIC_SCORE_MODES).optional(),
  previousYearsFilter: z.enum(CERTIFICATE_PREVIOUS_YEARS_FILTERS).optional(),
  selectedAcademicYearIds: z.array(z.string().uuid()).max(30).optional(),
  weeksPerYear: z.coerce.number().int().min(1).max(52).optional(),
  purpose: z.string().trim().max(300).nullable().optional(),
  observations: z.string().trim().max(1000).nullable().optional(),
  applyWithdrawnFallback: z.boolean().optional().default(true),
  printLayoutOverride: certificatePrintLayoutSchema.partial().optional(),
});
export type CertificateTemplatePreviewInput = z.infer<typeof certificateTemplatePreviewSchema>;

export const certificateEmitSchema = z
  .object({
    certificateTemplateId: z.string().uuid().optional(),
    certificateCode: z.string().trim().min(2).max(64).optional(),
    enrollmentId: z.string().uuid('Matrícula inválida').optional(),
    enrollmentIds: z.array(z.string().uuid('Matrícula inválida')).max(500).optional(),
    academicGroupId: z.string().uuid('Grupo académico inválido').optional(),
    universityName: z.string().trim().max(220).nullable().optional(),
    tuitionAmount: z.coerce.number().min(0).max(999999999).nullable().optional(),
    showNumericScoreMode: z.enum(CERTIFICATE_NUMERIC_SCORE_MODES).optional(),
    previousYearsFilter: z.enum(CERTIFICATE_PREVIOUS_YEARS_FILTERS).optional(),
    selectedAcademicYearIds: z.array(z.string().uuid()).max(30).optional(),
    weeksPerYear: z.coerce.number().int().min(1).max(52).optional(),
    purpose: z.string().trim().max(300).nullable().optional(),
    observations: z.string().trim().max(1000).nullable().optional(),
    applyWithdrawnFallback: z.boolean().optional().default(true),
    pageFormatOverride: z.enum(['INHERIT', ...PDF_PAGE_FORMATS]).optional(),
    printLayoutOverride: certificatePrintLayoutSchema.partial().optional(),
  })
  .superRefine((d, ctx) => {
    if (!d.certificateTemplateId && !d.certificateCode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Debe seleccionar la plantilla de certificado a emitir.',
        path: ['certificateCode'],
      });
    }
    const hasIds = Array.isArray(d.enrollmentIds) && d.enrollmentIds.length > 0;
    if (!d.enrollmentId && !hasIds && !d.academicGroupId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Debe seleccionar al menos un estudiante o un grupo académico.',
        path: ['enrollmentId'],
      });
    }
  });
export type CertificateEmitInput = z.infer<typeof certificateEmitSchema>;
