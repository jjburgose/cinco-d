export const GLOBAL_MODULE_CODES = [
  'landing_page',
  'public_registration',
  'grades_5d',
  'attendance',
  'observer',
  'piar_inclusion',
  'simat_sync',
  'simpade_sync',
  'family_portal',
  'finance',
  'schedules',
  'admissions',
] as const;

export type GlobalModuleCode = (typeof GLOBAL_MODULE_CODES)[number];

export const LANDING_MODULE_KEYS = [
  'HERO',
  'ABOUT',
  'NEWS_EVENTS',
  'MEMORIES',
  'ACADEMIC_OFFER',
  'INSTITUTIONAL_DOCS',
  'ADMISSIONS_REGISTER',
  'CONTACT_PQRS',
] as const;

export type LandingModuleKey = (typeof LANDING_MODULE_KEYS)[number];

export const SCHOOL_ROLE_CODES = [
  'SCHOOL_ADMIN',
  'RECTOR',
  'ACADEMIC_COORDINATOR',
  'DISCIPLINE_COORDINATOR',
  'TEACHER',
  'SECRETARY',
  'COUNSELOR',
  'FINANCE_MANAGER',
  'STUDENT',
  'GUARDIAN',
  'ASPIRANT',
] as const;

export type SchoolRoleCode = (typeof SCHOOL_ROLE_CODES)[number];

export const SELF_REGISTER_ALLOWED_ROLES = ['ASPIRANT', 'STUDENT', 'GUARDIAN'] as const;
export type SelfRegisterAllowedRole = (typeof SELF_REGISTER_ALLOWED_ROLES)[number];

export const NORMATIVE_PRESETS = ['COLOMBIA_MEN', 'GENERIC_LATAM', 'CUSTOM'] as const;
export type NormativePresetCode = (typeof NORMATIVE_PRESETS)[number];

export const DOCUMENT_TYPES = [
  'RC',
  'TI',
  'CC',
  'CE',
  'PPT',
  'NES',
  'PASAPORTE',
  'OTHER',
] as const;
export type DocumentTypeCode = (typeof DOCUMENT_TYPES)[number];

export const BIOLOGICAL_SEX_VALUES = ['M', 'F', 'INTERSEX', 'UNSPECIFIED'] as const;
export type BiologicalSexCode = (typeof BIOLOGICAL_SEX_VALUES)[number];

export const EDUCATION_LEVELS = [
  'PREESCOLAR',
  'BASICA_PRIMARIA',
  'BASICA_SECUNDARIA',
  'MEDIA',
  'CLEI',
  'OTRO',
] as const;
export type EducationLevelCode = (typeof EDUCATION_LEVELS)[number];

export const SIMAT_EDUCATION_MODES = [
  'TRADITIONAL',
  'CLEI',
  'FLEXIBLE_MODEL',
  'OTHER',
] as const;
export type SimatEducationModeCode = (typeof SIMAT_EDUCATION_MODES)[number];

export const MEDIA_CHARACTERS = ['ACADEMIC', 'TECHNICAL', 'NOT_APPLICABLE'] as const;
export type MediaCharacterCode = (typeof MEDIA_CHARACTERS)[number];

export const ACADEMIC_YEAR_STATUSES = ['INSCRIPCION', 'VIGENTE', 'FINALIZADO'] as const;
export type AcademicYearStatusCode = (typeof ACADEMIC_YEAR_STATUSES)[number];

export function resolveAcademicYearStatus(year: {
  status?: string | null;
  isCurrent?: boolean | null;
  isClosed?: boolean | null;
}): AcademicYearStatusCode {
  const raw = (year.status ?? '').trim().toUpperCase();
  if (raw === 'INSCRIPCION' || raw === 'VIGENTE' || raw === 'FINALIZADO') {
    return raw;
  }
  if (year.isCurrent) return 'VIGENTE';
  if (year.isClosed) return 'FINALIZADO';
  return 'INSCRIPCION';
}

export function getAcademicYearStatusLabel(status: string | null | undefined): string {
  switch ((status ?? '').trim().toUpperCase()) {
    case 'VIGENTE':
      return 'Vigente';
    case 'INSCRIPCION':
      return 'En Inscripción';
    case 'FINALIZADO':
      return 'Finalizado';
    default:
      return status || 'En Inscripción';
  }
}

export const ENROLLMENT_STATUSES = [
  'INSCRITO',
  'MATRICULADO',
  'PROMOVIDO',
  'REPROBADO',
  'RETIRADO',
  'GRADUADO',
  'SANCIONADO',
  'CANCELADO',
] as const;
export type EnrollmentStatusCode = (typeof ENROLLMENT_STATUSES)[number];

export interface EnrollmentStatusMeta {
  id: number;
  code: EnrollmentStatusCode;
  description: string;
  certificateLabel: string;
  isActive: boolean;
  occupiesSeat: boolean;
}

export const ENROLLMENT_STATUS_CATALOG: readonly EnrollmentStatusMeta[] = [
  {
    id: 1,
    code: 'INSCRITO',
    description: 'INSCRITO',
    certificateLabel: 'INSCRITO',
    isActive: true,
    occupiesSeat: false,
  },
  {
    id: 2,
    code: 'MATRICULADO',
    description: 'MATRICULADO',
    certificateLabel: 'CURSANDO',
    isActive: true,
    occupiesSeat: true,
  },
  {
    id: 3,
    code: 'PROMOVIDO',
    description: 'PROMOVIDO',
    certificateLabel: 'PROMOVIDO(A)',
    isActive: true,
    occupiesSeat: false,
  },
  {
    id: 4,
    code: 'REPROBADO',
    description: 'REPROBADO',
    certificateLabel: 'REPROBADO(A)',
    isActive: true,
    occupiesSeat: false,
  },
  {
    id: 5,
    code: 'RETIRADO',
    description: 'RETIRADO',
    certificateLabel: 'RETIRADO(A)',
    isActive: true,
    occupiesSeat: false,
  },
  {
    id: 6,
    code: 'GRADUADO',
    description: 'GRADUADO',
    certificateLabel: 'GRADUADO(A)',
    isActive: false,
    occupiesSeat: false,
  },
  {
    id: 7,
    code: 'SANCIONADO',
    description: 'SANCIONADO',
    certificateLabel: 'SANCIONADO(A)',
    isActive: false,
    occupiesSeat: false,
  },
  {
    id: 8,
    code: 'CANCELADO',
    description: 'CANCELADO',
    certificateLabel: 'CANCELADO',
    isActive: true,
    occupiesSeat: false,
  },
] as const;

export const ACADEMIC_RECORD_ENROLLMENT_STATUSES = [
  'MATRICULADO',
  'PROMOVIDO',
  'REPROBADO',
  'GRADUADO',
] as const;

export function getEnrollmentStatusMeta(code: string | null | undefined): EnrollmentStatusMeta {
  const normalized = (code ?? '').trim().toUpperCase();
  return (
    ENROLLMENT_STATUS_CATALOG.find((item) => item.code === normalized) ?? {
      id: 0,
      code: 'MATRICULADO',
      description: normalized || 'MATRICULADO',
      certificateLabel: normalized || 'CURSANDO',
      isActive: true,
      occupiesSeat: false,
    }
  );
}

export function getEnrollmentCertificateLabel(code: string | null | undefined): string {
  return getEnrollmentStatusMeta(code).certificateLabel;
}

export const ENROLLMENT_ORIGIN_TYPES = [
  'NEW_ADMISSION',
  'PROMOTION',
  'REPEAT',
  'REENTRY',
  'DIRECT_ENROLLMENT',
] as const;
export type EnrollmentOriginTypeCode = (typeof ENROLLMENT_ORIGIN_TYPES)[number];

export const STUDENT_CONDITIONS = ['NUEVO', 'ANTIGUO'] as const;
export type StudentConditionCode = (typeof STUDENT_CONDITIONS)[number];

export function getStudentConditionFromOrigin(
  originType: string | null | undefined,
  hasPriorEnrollment = false,
): StudentConditionCode {
  const normalized = (originType ?? '').trim().toUpperCase();
  if (normalized === 'PROMOTION' || normalized === 'REPEAT' || normalized === 'REENTRY') {
    return 'ANTIGUO';
  }
  if (normalized === 'NEW_ADMISSION') {
    return hasPriorEnrollment ? 'ANTIGUO' : 'NUEVO';
  }
  return hasPriorEnrollment ? 'ANTIGUO' : 'NUEVO';
}

export function getEnrollmentOriginLabel(originType: string | null | undefined): string {
  switch ((originType ?? '').trim().toUpperCase()) {
    case 'PROMOTION':
      return 'Antiguo · Promovido';
    case 'REPEAT':
      return 'Antiguo · Repitente';
    case 'REENTRY':
      return 'Antiguo · Reingreso';
    case 'DIRECT_ENROLLMENT':
      return 'Matrícula directa';
    case 'NEW_ADMISSION':
    default:
      return 'Nuevo';
  }
}

export const DROPOUT_RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type DropoutRiskLevelCode = (typeof DROPOUT_RISK_LEVELS)[number];

export const GUARDIAN_RELATIONSHIPS = [
  'MADRE',
  'PADRE',
  'ABUELO',
  'TIO',
  'HERMANO',
  'ACUDIENTE_LEGAL',
  'OTRO',
] as const;
export type GuardianRelationshipCode = (typeof GUARDIAN_RELATIONSHIPS)[number];

export const GRADING_MODEL_TYPES = [
  'DIRECT_PERIOD_GRADE',
  'WEIGHTED_COMPONENTS',
  'ACHIEVEMENT_INDICATORS',
] as const;
export type GradingModelTypeCode = (typeof GRADING_MODEL_TYPES)[number];

export const ROUNDING_MODES = ['HALF_UP', 'TRUNCATE', 'CEIL'] as const;
export type RoundingModeCode = (typeof ROUNDING_MODES)[number];

export const ACADEMIC_PERIOD_STATUSES = ['UPCOMING', 'OPEN', 'CLOSED'] as const;
export type AcademicPeriodStatusCode = (typeof ACADEMIC_PERIOD_STATUSES)[number];

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as const;
export type AttendanceStatusCode = (typeof ATTENDANCE_STATUSES)[number];

export const TEMPLATE_CATEGORIES = ['REPORT_CARD', 'CERTIFICATE', 'ROSTER_SHEET'] as const;
export type TemplateCategoryCode = (typeof TEMPLATE_CATEGORIES)[number];

export const PDF_PAGE_FORMATS = ['LETTER', 'LEGAL', 'A4'] as const;
export type PdfPageFormatCode = (typeof PDF_PAGE_FORMATS)[number];

export const PDF_ORIENTATIONS = ['PORTRAIT', 'LANDSCAPE'] as const;
export type PdfOrientationCode = (typeof PDF_ORIENTATIONS)[number];

export const DOCUMENT_KINDS = [
  'FICHA_MATRICULA',
  'BOLETIN_PERIODO',
  'BOLETIN_ANUAL',
  'CERTIFICADO_ESTUDIO',
  'CERTIFICADO_NOTAS',
  'CERTIFICADO_MATRICULA',
  'PLANILLA_NOTAS',
  'PLANILLA_ASISTENCIA',
  'LISTA_ESTUDIANTES',
] as const;
export type DocumentKindCode = (typeof DOCUMENT_KINDS)[number];

export const PERMISSION_CODES = [
  'school_config:read',
  'school_config:update',
  'modules:toggle',
  'access_policy:update',
  'templates:select',
  'landing:manage',
  'landing:publish',
  'pqrs:read',
  'pqrs:respond',
  'users:read',
  'users:create',
  'users:update',
  'users:approve_registration',
  'roles:manage',
  'academic:read',
  'academic:manage',
  'teacher_load:manage',
  'students:read',
  'students:write',
  'enrollments:read',
  'enrollments:manage',
  'enrollments:withdraw',
  'grading_config:manage',
  'periods:manage',
  'grades:read',
  'grades:write',
  'grades:modify_closed',
  'grades:publish',
  'attendance:read',
  'attendance:write',
  'observer:read',
  'observer:write',
  'observer:read_confidential',
  'piar:read',
  'piar:write',
  'counseling:read',
  'counseling:write',
  'simat:import',
  'simat:export',
  'simpade:read',
  'simpade:export',
  'documents:generate',
  'documents:read_own',
  'finance:read',
  'finance:manage',
  'finance:record_payment',
  'audit:read',
  'sensitive_audit:read',
  'admissions:apply_own',
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];

export enum ErrorCode {
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  UNAUTHORIZED = 'UNAUTHORIZED',
  FORBIDDEN = 'FORBIDDEN',
  NOT_FOUND = 'NOT_FOUND',
  CONFLICT = 'CONFLICT',
  TENANT_NOT_FOUND = 'TENANT_NOT_FOUND',
  TENANT_SUSPENDED = 'TENANT_SUSPENDED',
  TENANT_PROVISIONING = 'TENANT_PROVISIONING',
  TENANT_CONTEXT_REQUIRED = 'TENANT_CONTEXT_REQUIRED',
  FORBIDDEN_TEACHER_LOAD = 'FORBIDDEN_TEACHER_LOAD',
  PERIOD_ENTRY_WINDOW_CLOSED = 'PERIOD_ENTRY_WINDOW_CLOSED',
  GRADE_PERIOD_CLOSED = 'GRADE_PERIOD_CLOSED',
  FORBIDDEN_CAMPUS_SCOPE = 'FORBIDDEN_CAMPUS_SCOPE',
  FORBIDDEN_FAMILY_SCOPE = 'FORBIDDEN_FAMILY_SCOPE',
  FORBIDDEN_SENSITIVE_RECORD = 'FORBIDDEN_SENSITIVE_RECORD',
  FORBIDDEN_CONFIDENTIAL_OBSERVER = 'FORBIDDEN_CONFIDENTIAL_OBSERVER',
  MODULE_DISABLED = 'MODULE_DISABLED',
  PUBLIC_REGISTRATION_DISABLED = 'PUBLIC_REGISTRATION_DISABLED',
  GROUP_CAPACITY_EXCEEDED = 'GROUP_CAPACITY_EXCEEDED',
  TEMPLATE_PACKAGE_NOT_ALLOWED = 'TEMPLATE_PACKAGE_NOT_ALLOWED',
  DOCUMENT_REVOKED = 'DOCUMENT_REVOKED',
  INTERNAL_SERVER_ERROR = 'INTERNAL_SERVER_ERROR',
}

export interface ApiMeta {
  requestId: string;
  timestamp: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta: ApiMeta;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: ErrorCode | string;
    message: string;
    details?: ApiErrorDetail[];
  };
  meta: ApiMeta;
}

export interface ResolvedTenantContext {
  id: string;
  slug: string;
  subdomain: string;
  name: string;
  dbName: string;
  dbHost: string;
  dbPort: number;
  dbUser: string;
  dbPasswordEncrypted: string;
  dbKeyVersion: number;
  normativePreset: NormativePresetCode;
  timezone: string;
  locale: string;
  currencyCode: string;
}
