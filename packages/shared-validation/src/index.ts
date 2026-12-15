import { z } from 'zod';
import {
  BIOLOGICAL_SEX_VALUES,
  DOCUMENT_TYPES,
  EDUCATION_LEVELS,
  ENROLLMENT_STATUSES,
  GUARDIAN_RELATIONSHIPS,
  MEDIA_CHARACTERS,
  NORMATIVE_PRESETS,
  SELF_REGISTER_ALLOWED_ROLES,
  SIMAT_EDUCATION_MODES,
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

export const publicRegisterSchema = z.object({
  email: normalizedEmailSchema,
  firstName: z.string().trim().min(2).max(100),
  lastName: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(40).optional(),
  requestedRoleCode: z.enum(SELF_REGISTER_ALLOWED_ROLES),
  habeasDataAccepted: z.boolean(),
});

export const schoolConfigUpdateSchema = z.object({
  officialName: z.string().trim().min(3).max(200).optional(),
  shortName: z.string().trim().min(2).max(80).optional(),
  slogan: z.string().trim().max(255).nullable().optional(),
  daneCode: z.string().trim().max(32).nullable().optional(),
  nit: z.string().trim().max(32).nullable().optional(),
  approvalResolution: z.string().trim().max(255).nullable().optional(),
  icfesCode: z.string().trim().max(32).nullable().optional(),
  normativePresetCode: z.string().trim().max(64).optional(),
  normativeRulesJson: z.record(z.union([z.boolean(), z.string()])).optional(),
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
  isCurrent: z.boolean().optional().default(false),
  isClosed: z.boolean().optional().default(false),
});

export const academicYearCreateSchema = academicYearBaseSchema.refine(
  (data) => Date.parse(data.endsAt) > Date.parse(data.startsAt),
  {
    message: 'La fecha de finalización debe ser posterior a la fecha de inicio',
    path: ['endsAt'],
  },
);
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

// 4. Grupos Académicos (aca_grupos)
export const academicGroupCreateSchema = z.object({
  academicYearId: z.string().uuid('Debe seleccionar un año lectivo válido'),
  campusId: z.string().uuid('Debe seleccionar una sede válida'),
  shiftId: z.string().uuid('Debe seleccionar una jornada válida'),
  gradeLevelId: z.string().uuid('Debe seleccionar un grado válido'),
  code: upperCodeSchema,
  name: z.string().trim().min(1, 'El nombre del grupo es obligatorio').max(80),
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
});
export type StudentGuardianLinkInput = z.infer<typeof studentGuardianLinkSchema>;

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

// 12. Matrículas (est_matriculas — con control de cupos FOR UPDATE)
export const enrollmentCreateSchema = z.object({
  studentId: z.string().uuid('Debe seleccionar un estudiante válido'),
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
  simpadeProfile: simpadeProfileUpsertSchema.optional(),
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

export const enrollmentTransferSchema = z.object({
  targetAcademicGroupId: z.string().uuid('Debe seleccionar el grupo destino'),
  reason: z.string().trim().max(500).optional(),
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

