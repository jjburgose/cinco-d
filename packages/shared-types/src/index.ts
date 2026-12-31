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

export const STAFF_SIGNATURE_ROLES = [
  'SCHOOL_ADMIN',
  'RECTOR',
  'SECRETARY',
  'ACADEMIC_COORDINATOR',
  'DISCIPLINE_COORDINATOR',
  'TEACHER',
  'COUNSELOR',
  'FINANCE_MANAGER',
] as const;

export type StaffSignatureRoleCode = (typeof STAFF_SIGNATURE_ROLES)[number];

export const COORDINATOR_TYPES = ['ACADEMIC', 'DISCIPLINE', 'GENERAL'] as const;
export type CoordinatorTypeCode = (typeof COORDINATOR_TYPES)[number];

export const COORDINATOR_TYPE_LABELS: Record<CoordinatorTypeCode, string> = {
  ACADEMIC: 'Coordinador Académico',
  DISCIPLINE: 'Coordinador de Convivencia',
  GENERAL: 'Coordinador General / Integral',
};

export const SIGNATORY_CATEGORIES = [
  'DIRECTIVE',
  'COORDINATOR',
  'TEACHER',
  'WELFARE',
  'FINANCE',
  'ADMINISTRATIVE',
  'OTHER',
] as const;
export type SignatoryCategoryCode = (typeof SIGNATORY_CATEGORIES)[number];

export const SIGNATORY_CATEGORY_LABELS: Record<SignatoryCategoryCode, string> = {
  DIRECTIVE: 'Directivos (Rectoría / Secretaría)',
  COORDINATOR: 'Coordinación',
  TEACHER: 'Docencia / Dirección de Grupo',
  WELFARE: 'Orientación y Bienestar (PIAR)',
  FINANCE: 'Gestión Financiera / Tesorería',
  ADMINISTRATIVE: 'Administrativo / Registro',
  OTHER: 'Otros Firmantes',
};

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

export const TRANSFER_GRADES_STATUSES = [
  'NOT_APPLICABLE',
  'PENDING',
  'PARTIAL',
  'COMPLETED',
] as const;
export type TransferGradesStatusCode = (typeof TRANSFER_GRADES_STATUSES)[number];

export const TRANSFER_GRADES_STATUS_LABELS: Record<TransferGradesStatusCode, string> = {
  NOT_APPLICABLE: 'No aplica',
  PENDING: 'Pendiente de notas',
  PARTIAL: 'Homologación parcial',
  COMPLETED: 'Notas completas',
};

export const PERIOD_GRADE_SOURCES = [
  'TEACHER',
  'TRANSFER',
  'HISTORICAL_IMPORT',
] as const;
export type PeriodGradeSourceCode = (typeof PERIOD_GRADE_SOURCES)[number];

export const PERIOD_GRADE_SOURCE_LABELS: Record<PeriodGradeSourceCode, string> = {
  TEACHER: 'Docente',
  TRANSFER: 'Homologada (Traslado)',
  HISTORICAL_IMPORT: 'Histórico migrado',
};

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

export const PROMOTION_RULE_TYPES = [
  'PROMEDIO_SOLO',
  'PROMEDIO_Y_ASIGNATURAS',
  'INFORME_FINAL_SOLO',
  'INFORME_FINAL_Y_ASIGNATURAS',
  'PROMEDIO_Y_AREAS',
  'INFORME_FINAL_Y_AREAS',
] as const;
export type PromotionRuleTypeCode = (typeof PROMOTION_RULE_TYPES)[number];

export interface PromotionRuleMeta {
  code: PromotionRuleTypeCode;
  label: string;
  shortLabel: string;
  source: 'PROMEDIO' | 'INFORME_FINAL';
  unit: 'ASIGNATURA' | 'AREA';
  usesThreshold: boolean;
  description: string;
}

export const PROMOTION_RULE_CATALOG: readonly PromotionRuleMeta[] = [
  {
    code: 'PROMEDIO_SOLO',
    label: 'Solo Promedio (pierde con 1 asignatura)',
    shortLabel: 'Solo Promedio',
    source: 'PROMEDIO',
    unit: 'ASIGNATURA',
    usesThreshold: false,
    description:
      'Calcula la definitiva de cada asignatura con el promedio ponderado de los periodos registrados. Si el estudiante pierde 1 o más asignaturas (nota inferior a la mínima aprobatoria), reprueba el año.',
  },
  {
    code: 'PROMEDIO_Y_ASIGNATURAS',
    label: 'Promedio + Asignaturas reprobadas',
    shortLabel: 'Promedio + Asignaturas',
    source: 'PROMEDIO',
    unit: 'ASIGNATURA',
    usesThreshold: true,
    description:
      'Calcula cada asignatura con el promedio ponderado de los periodos. El estudiante reprueba al alcanzar o superar la cantidad configurada de asignaturas perdidas (por defecto 3).',
  },
  {
    code: 'INFORME_FINAL_SOLO',
    label: 'Solo Informe Final (pierde con 1 asignatura)',
    shortLabel: 'Solo Informe Final',
    source: 'INFORME_FINAL',
    unit: 'ASIGNATURA',
    usesThreshold: false,
    description:
      'Usa las definitivas consolidadas del Informe Final anual (incluyendo nivelaciones de fin de año). Si el estudiante pierde 1 o más asignaturas, reprueba el año.',
  },
  {
    code: 'INFORME_FINAL_Y_ASIGNATURAS',
    label: 'Informe Final + Asignaturas reprobadas',
    shortLabel: 'Informe Final + Asignaturas',
    source: 'INFORME_FINAL',
    unit: 'ASIGNATURA',
    usesThreshold: true,
    description:
      'Usa las definitivas consolidadas del Informe Final anual (incluyendo nivelaciones de fin de año). El estudiante reprueba al alcanzar o superar la cantidad configurada de asignaturas perdidas (por defecto 3).',
  },
  {
    code: 'PROMEDIO_Y_AREAS',
    label: 'Promedio + Áreas reprobadas (Decreto 1290)',
    shortLabel: 'Promedio + Áreas',
    source: 'PROMEDIO',
    unit: 'AREA',
    usesThreshold: true,
    description:
      'Calcula el promedio ponderado de periodos por asignatura y luego agrupa por Área según los pesos de la Malla Curricular (normativa MEN Decreto 1290). Reprueba al alcanzar o superar la cantidad configurada de áreas perdidas.',
  },
  {
    code: 'INFORME_FINAL_Y_AREAS',
    label: 'Informe Final + Áreas reprobadas (Decreto 1290)',
    shortLabel: 'Informe Final + Áreas',
    source: 'INFORME_FINAL',
    unit: 'AREA',
    usesThreshold: true,
    description:
      'Usa las definitivas consolidadas del Informe Final anual (con nivelaciones) agrupadas por Área según la Malla Curricular (normativa MEN Decreto 1290). Reprueba al alcanzar o superar la cantidad configurada de áreas perdidas.',
  },
] as const;

export function getPromotionRuleMeta(code: string | null | undefined): PromotionRuleMeta {
  const normalized = (code ?? '').trim().toUpperCase();
  return (
    PROMOTION_RULE_CATALOG.find((r) => r.code === normalized) ??
    PROMOTION_RULE_CATALOG.find((r) => r.code === 'INFORME_FINAL_Y_ASIGNATURAS')!
  );
}

export function formatPromotionRuleSummary(params: {
  ruleType: PromotionRuleTypeCode | string;
  failSubjectsThreshold: number;
  failAreasThreshold: number;
  passingScore: number;
  requireGeneralAverage?: boolean;
}): string {
  const meta = getPromotionRuleMeta(params.ruleType);
  const passing = params.passingScore.toFixed(2);
  const avgClause =
    meta.usesThreshold && params.requireGeneralAverage
      ? ` o si el promedio general es inferior a ${passing}`
      : '';

  switch (meta.code) {
    case 'PROMEDIO_SOLO':
      return `Solo Promedio de periodos · Pierde el año con 1 o más asignaturas por debajo de ${passing}.`;
    case 'PROMEDIO_Y_ASIGNATURAS':
      return `Promedio de periodos + Asignaturas · Pierde a partir de ${params.failSubjectsThreshold} asignatura(s) por debajo de ${passing}${avgClause}.`;
    case 'INFORME_FINAL_SOLO':
      return `Solo Informe Final (con nivelaciones) · Pierde el año con 1 o más asignaturas por debajo de ${passing}.`;
    case 'INFORME_FINAL_Y_ASIGNATURAS':
      return `Informe Final (con nivelaciones) + Asignaturas · Pierde a partir de ${params.failSubjectsThreshold} asignatura(s) por debajo de ${passing}${avgClause}.`;
    case 'PROMEDIO_Y_AREAS':
      return `Promedio de periodos + Áreas (Decreto 1290) · Pierde a partir de ${params.failAreasThreshold} área(s) por debajo de ${passing}${avgClause}.`;
    case 'INFORME_FINAL_Y_AREAS':
      return `Informe Final (con nivelaciones) + Áreas (Decreto 1290) · Pierde a partir de ${params.failAreasThreshold} área(s) por debajo de ${passing}${avgClause}.`;
  }
}

export const ENROLLMENT_REQUIREMENT_LEVEL_CODES = [
  'PREESCOLAR',
  'BASICA_PRIMARIA',
  'BASICA_SECUNDARIA',
  'MEDIA',
  'CLEI',
  'NO_APLICA',
  'TODOS',
] as const;
export type EnrollmentRequirementLevelCode = (typeof ENROLLMENT_REQUIREMENT_LEVEL_CODES)[number];

export interface EnrollmentRequirementLevelMeta {
  code: EnrollmentRequirementLevelCode;
  label: string;
  shortLabel: string;
  sortOrder: number;
}

export const ENROLLMENT_REQUIREMENT_LEVELS: readonly EnrollmentRequirementLevelMeta[] = [
  { code: 'PREESCOLAR', label: 'Preescolar', shortLabel: 'Preescolar', sortOrder: 1 },
  { code: 'BASICA_PRIMARIA', label: 'Básica Primaria', shortLabel: 'Básica Primaria', sortOrder: 2 },
  {
    code: 'BASICA_SECUNDARIA',
    label: 'Básica Secundaria',
    shortLabel: 'Básica Secundaria',
    sortOrder: 3,
  },
  { code: 'MEDIA', label: 'Educación Media', shortLabel: 'Media', sortOrder: 4 },
  { code: 'CLEI', label: 'CLEI (Adultos)', shortLabel: 'CLEI', sortOrder: 5 },
  {
    code: 'NO_APLICA',
    label: 'No Aplica / Extranjeros (Convenio Andrés Bello)',
    shortLabel: 'No Aplica / Extranjeros',
    sortOrder: 6,
  },
  {
    code: 'TODOS',
    label: 'Todos los niveles (General)',
    shortLabel: 'Todos los niveles',
    sortOrder: 7,
  },
] as const;

export function getEnrollmentRequirementLevelLabel(code: string | null | undefined): string {
  const norm = (code ?? '').trim().toUpperCase();
  return (
    ENROLLMENT_REQUIREMENT_LEVELS.find((l) => l.code === norm)?.label ?? (norm || 'General')
  );
}

export interface DefaultEnrollmentRequirementSeed {
  educationLevel: EnrollmentRequirementLevelCode;
  description: string;
  sortOrder: number;
}

export const DEFAULT_ENROLLMENT_REQUIREMENTS: readonly DefaultEnrollmentRequirementSeed[] = [
  // PREESCOLAR (13)
  { educationLevel: 'PREESCOLAR', description: 'Carpeta color café (tamaño oficio, no colgante)', sortOrder: 1 },
  { educationLevel: 'PREESCOLAR', description: 'Caso de Discapacidad, certificación actualizada por especialista', sortOrder: 2 },
  { educationLevel: 'PREESCOLAR', description: 'Cédula de quien se presenta a realizar la matrícula', sortOrder: 3 },
  { educationLevel: 'PREESCOLAR', description: 'Certificación de afiliación a una EPS', sortOrder: 4 },
  { educationLevel: 'PREESCOLAR', description: 'Clasificación SISBEN (quien no presente se clasificará como no aplica)', sortOrder: 5 },
  { educationLevel: 'PREESCOLAR', description: 'Copia Carnet vacunas. (Obligatorio, Decreto 2287 de 12 de agosto de 2003)', sortOrder: 6 },
  { educationLevel: 'PREESCOLAR', description: 'Copia Registro Civil de nacimiento', sortOrder: 7 },
  { educationLevel: 'PREESCOLAR', description: 'Correo Electrónico', sortOrder: 8 },
  { educationLevel: 'PREESCOLAR', description: 'Grado Jardín: Tener o Cumplir 4 años antes del 01 de noviembre.', sortOrder: 9 },
  { educationLevel: 'PREESCOLAR', description: 'Grado Transición: Tener o Cumplir 5 años antes del 01 de noviembre', sortOrder: 10 },
  { educationLevel: 'PREESCOLAR', description: 'Número de Celular (es)', sortOrder: 11 },
  { educationLevel: 'PREESCOLAR', description: 'Seguro Estudiantil', sortOrder: 12 },
  { educationLevel: 'PREESCOLAR', description: 'Si pertenece a un grupo étnico, constancia del cabildo o grupo', sortOrder: 13 },

  // BASICA PRIMARIA (11)
  { educationLevel: 'BASICA_PRIMARIA', description: 'BACHILLERATO: Cert. de 5º hasta al grado anterior a matricularse', sortOrder: 1 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'Carpeta color café (tamaño oficio, no colgante)', sortOrder: 2 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'Caso de Discapacidad, certificación actualizada por especialista', sortOrder: 3 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'Cédula de quien se presenta a realizar la matrícula', sortOrder: 4 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'Certificación de afiliación a una EPS', sortOrder: 5 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'Clasificación SISBEN (quien no presente se clasificará como no aplica)', sortOrder: 6 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'Copia Registro Civil de nacimiento', sortOrder: 7 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'Copia Tarjeta de Identidad, obligatorio para mayores de 8 años', sortOrder: 8 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'Número de Celular (es)', sortOrder: 9 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'PRIMARIA: Certificado o Boletín Final del Grado anterior', sortOrder: 10 },
  { educationLevel: 'BASICA_PRIMARIA', description: 'Si pertenece a un grupo étnico, constancia del cabildo o grupo', sortOrder: 11 },

  // NO APLICA / EXTRANJEROS (9)
  { educationLevel: 'NO_APLICA', description: 'Carpeta color café (tamaño oficio, no colgante)', sortOrder: 1 },
  { educationLevel: 'NO_APLICA', description: 'Cédula de quien se presenta a realizar la matrícula', sortOrder: 2 },
  { educationLevel: 'NO_APLICA', description: 'Certificación de afiliación a una EPS', sortOrder: 3 },
  {
    educationLevel: 'NO_APLICA',
    description:
      'Certificado (s) Originales de Escolaridad, debidamente legalizado (s) y apostillado(s), Para la matrícula se tendrá en cuenta la tabla de equivalencias del convenio Andrés Bello',
    sortOrder: 4,
  },
  { educationLevel: 'NO_APLICA', description: 'Copia Carnet vacunas. (Obligatorio, Decreto 2287 de 12 de agosto de 2003)', sortOrder: 5 },
  {
    educationLevel: 'NO_APLICA',
    description:
      'Copia del documento de identidad: (Sin tachaduras o enmendaduras, registro de Nacimiento, Permiso Especial de Permanencia, Permiso de Protección Temporal)',
    sortOrder: 6,
  },
  { educationLevel: 'NO_APLICA', description: 'Correo Electrónico', sortOrder: 7 },
  { educationLevel: 'NO_APLICA', description: 'Número de Celular (es)', sortOrder: 8 },
  { educationLevel: 'NO_APLICA', description: 'Seguro Estudiantil', sortOrder: 9 },
] as const;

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

export const GRADING_PROFILES = [
  'PARTIAL_SIMPLE',
  'PERFORMANCE_ONLY',
  'INTEGRAL_5D',
] as const;
export type GradingProfileCode = (typeof GRADING_PROFILES)[number];

export const ENROLLMENT_PROFILES = ['BASIC', 'COMPLETE'] as const;
export type EnrollmentProfileCode = (typeof ENROLLMENT_PROFILES)[number];

export const ENROLLMENT_COMPLETE_SECTIONS = [
  'SIMAT_IDENTITY',
  'HEALTH_EMERGENCY_INCLUSION',
  'FAMILY_NUCLEUS',
  'SOCIOECONOMIC_SIMPADE',
  'ACADEMIC_ORIGIN',
  'REQUIREMENTS_PHOTO',
] as const;
export type EnrollmentCompleteSectionCode = (typeof ENROLLMENT_COMPLETE_SECTIONS)[number];

export interface EnrollmentProfileMeta {
  code: EnrollmentProfileCode;
  name: string;
  shortName: string;
  minPlan: 'STARTER' | 'STANDARD' | 'PREMIUM' | 'ENTERPRISE';
  isDefault: boolean;
  adminFormReady: boolean;
  description: string;
  highlights: string[];
}

export const ENROLLMENT_PROFILE_CATALOG: readonly EnrollmentProfileMeta[] = [
  {
    code: 'BASIC',
    name: 'Matrícula Básica (Ágil)',
    shortName: 'Básica',
    minPlan: 'STARTER',
    isDefault: true,
    adminFormReady: true,
    description:
      'Flujo ágil predeterminado para todos los colegios (3 pasos en Secretaría + portal público liviano) capturando oferta, identificación esencial, residencia y acudiente.',
    highlights: [
      'Predeterminada para todos los colegios nuevos y planes base',
      'Asistente rápido de 3 pasos en Inscripciones y Matrículas (/admin)',
      'Portal público (/inscripciones) siempre ágil para los acudientes',
      'Compatible con Ficha de Matrícula PDF, requisitos y promoción anual',
    ],
  },
  {
    code: 'COMPLETE',
    name: 'Matrícula Completa (Ficha Integral)',
    shortName: 'Completa',
    minPlan: 'PREMIUM',
    isDefault: false,
    adminFormReady: false,
    description:
      'Ficha integral interna en Secretaría (/admin) con captura ampliada SIMAT/DIVIPOLA, salud y emergencia, núcleo familiar (Madre, Padre y Acudiente), SIMPADE y foto, conservando el portal público liviano.',
    highlights: [
      'Disponible en planes superiores (PREMIUM / ENTERPRISE) o bajo habilitación SuperAdmin',
      'Aplicación exclusiva en gestión interna (/admin); el portal público permanece ágil',
      'Bloques parametrizables: SIMAT, Salud/Emergencia, Núcleo Familiar, SIMPADE y Foto',
      'Formulario ampliado en /admin programado en la hoja de ruta principal (Fase 7B)',
    ],
  },
] as const;

export interface EnrollmentCompleteSectionMeta {
  code: EnrollmentCompleteSectionCode;
  name: string;
  description: string;
  defaultEnabled: boolean;
}

export const ENROLLMENT_COMPLETE_SECTION_CATALOG: readonly EnrollmentCompleteSectionMeta[] = [
  {
    code: 'SIMAT_IDENTITY',
    name: 'Identificación, Expedición y Residencia (SIMAT / DIVIPOLA)',
    description:
      'Departamento y municipio de expedición/nacimiento, barrio o vereda, zona y contacto del estudiante.',
    defaultEnabled: true,
  },
  {
    code: 'HEALTH_EMERGENCY_INCLUSION',
    name: 'Salud, Emergencia e Inclusión (Decreto 1421)',
    description:
      'EPS, régimen, IPS, RH, alergias/medicamentos, seguro, contacto de emergencia, PIAR, discapacidad, etnia y población vulnerable.',
    defaultEnabled: true,
  },
  {
    code: 'FAMILY_NUCLEUS',
    name: 'Núcleo Familiar (Madre, Padre y Acudiente)',
    description:
      'Registro de madre, padre y acudiente con copia en 1 clic, convivencia, ocupación, nivel educativo y autorizados de recogida.',
    defaultEnabled: true,
  },
  {
    code: 'SOCIOECONOMIC_SIMPADE',
    name: 'Socioeconómico y Prevención de Deserción (SIMPADE)',
    description:
      'Estrato, grupo SISBEN, vivienda, conectividad, desplazamiento, PAE, transporte escolar y programas sociales.',
    defaultEnabled: true,
  },
  {
    code: 'ACADEMIC_ORIGIN',
    name: 'Procedencia Académica y Continuidad',
    description:
      'Institución anterior, municipio de procedencia, último grado cursado/aprobado, repitencia y extraedad.',
    defaultEnabled: true,
  },
  {
    code: 'REQUIREMENTS_PHOTO',
    name: 'Fotografía del Estudiante y Checklist de Requisitos',
    description:
      'Fotografía oficial del estudiante para ficha/carnet y verificación integrada de documentos entregados por nivel.',
    defaultEnabled: true,
  },
] as const;

export interface GradingProfileMeta {
  code: GradingProfileCode;
  name: string;
  shortName: string;
  phase: '5A' | '5B' | '5C';
  isReady: boolean;
  description: string;
  highlights: string[];
}

export const GRADING_PROFILE_CATALOG: readonly GradingProfileMeta[] = [
  {
    code: 'PARTIAL_SIMPLE',
    name: 'Módulo 1 — Parciales Ágil',
    shortName: 'Parciales Ágil',
    phase: '5A',
    isReady: true,
    description:
      'Calificación ágil mediante notas parciales directas (promedio simple o ponderado), nivelaciones de periodo, asistencia y convivencia opcional.',
    highlights: [
      'Columnas parciales dinámicas por docente y periodo',
      'Equivalencia automática a la Escala Nacional (Superior, Alto, Básico, Bajo)',
      'Nivelaciones/recuperaciones de periodo con 3 reglas configurables',
      'Control de asistencia integrado y valoración opcional de convivencia',
    ],
  },
  {
    code: 'PERFORMANCE_ONLY',
    name: 'Módulo 2 — Evaluación por Desempeños',
    shortName: 'Desempeños',
    phase: '5B',
    isReady: true,
    description:
      'Evaluación estructurada por desempeños de aprendizaje, configuración diferencial por nivel educativo y valoración cualitativa/PIAR.',
    highlights: [
      'Banco de desempeños de aprendizaje por asignatura, grado y periodo',
      'Reglas diferenciadas por nivel educativo (Preescolar cualitativo, Primaria/Bachillerato numérico o mixto)',
      'Valoración cualitativa y ajustes razonables PIAR (Decreto 1421)',
      'Nivelaciones de periodo, asistencia integrada y convivencia opcional',
    ],
  },
  {
    code: 'INTEGRAL_5D',
    name: 'Módulo 3 — Integral 5D + Planeaciones y Evaluaciones',
    shortName: 'Integral 5D',
    phase: '5C',
    isReady: true,
    description:
      'Sistema SIEE completo con componentes ponderados en cascada (Global → Nivel → Área → Asignatura → Docente), actividades normativas MEN con vínculo dual a desempeños, evaluación de periodo/año, planeaciones y evaluaciones en línea autocalificables.',
    highlights: [
      'Herencia en cascada de componentes ponderados con validación estricta del 100%',
      'Actividades normativas MEN con vínculo dual a desempeños/DBA y entregas digitales',
      'Evaluación de periodo (componente) y evaluación final de año configurable',
      'Planeaciones docentes transversales y evaluaciones en línea autocalificables',
    ],
  },
] as const;

export const NATIONAL_PERFORMANCE_LEVELS = ['SUPERIOR', 'ALTO', 'BASICO', 'BAJO'] as const;
export type NationalPerformanceLevelCode = (typeof NATIONAL_PERFORMANCE_LEVELS)[number];

export const NATIONAL_PERFORMANCE_LABELS: Record<NationalPerformanceLevelCode, string> = {
  SUPERIOR: 'Desempeño Superior',
  ALTO: 'Desempeño Alto',
  BASICO: 'Desempeño Básico',
  BAJO: 'Desempeño Bajo',
};

export const PERIOD_RECOVERY_RULES = [
  'CAP_AT_MIN_PASSING',
  'REPLACE_IF_HIGHER',
  'AVERAGE',
] as const;
export type PeriodRecoveryRuleCode = (typeof PERIOD_RECOVERY_RULES)[number];

export const PERIOD_RECOVERY_RULE_LABELS: Record<
  PeriodRecoveryRuleCode,
  { label: string; description: string }
> = {
  CAP_AT_MIN_PASSING: {
    label: 'Tope en nota mínima aprobatoria (Decreto 1290 habitual)',
    description:
      'Si el estudiante aprueba la nivelación, su nota definitiva sube máximo hasta la nota mínima aprobatoria (ej. 3.00); si saca menos, conserva la mayor entre original y nivelación.',
  },
  REPLACE_IF_HIGHER: {
    label: 'Reemplazar si la nivelación es superior',
    description:
      'La nota definitiva toma el valor más alto entre la nota computada original y la calificación de nivelación (nunca perjudica al estudiante).',
  },
  AVERAGE: {
    label: 'Promedio entre nota original y nivelación',
    description:
      'Calcula el promedio entre la nota original y la de nivelación; si el promedio resultara inferior a la nota original, se conserva la nota original.',
  },
};

export const GRADE_ACTIVITY_KINDS = ['PARTIAL', 'COMPONENT_ACTIVITY'] as const;
export type GradeActivityKindCode = (typeof GRADE_ACTIVITY_KINDS)[number];

export const ANNUAL_PROMOTION_STATUSES = [
  'PROMOTED',
  'NOT_PROMOTED',
  'PENDING_RECOVERY',
] as const;
export type AnnualPromotionStatusCode = (typeof ANNUAL_PROMOTION_STATUSES)[number];

export const LEVEL_EVALUATION_MODES = ['NUMERIC', 'QUALITATIVE', 'MIXED'] as const;
export type LevelEvaluationModeCode = (typeof LEVEL_EVALUATION_MODES)[number];

export const LEVEL_EVALUATION_MODE_LABELS: Record<
  LevelEvaluationModeCode,
  { label: string; shortLabel: string; description: string }
> = {
  NUMERIC: {
    label: 'Numérico + Escala Nacional',
    shortLabel: 'Numérico',
    description:
      'Calificación cuantitativa por desempeño dentro del rango numérico SIEE con equivalencia automática a la Escala Nacional.',
  },
  QUALITATIVE: {
    label: 'Cualitativo (Sin nota numérica)',
    shortLabel: 'Cualitativo',
    description:
      'Valoración descriptiva por escala cualitativa institucional (ideal para Preescolar — Decreto 2247). El boletín muestra el nivel cualitativo sin número.',
  },
  MIXED: {
    label: 'Mixto (Numérico + Descriptor Cualitativo)',
    shortLabel: 'Mixto',
    description:
      'Registra nota numérica y proyecta simultáneamente el descriptor cualitativo personalizado del nivel educativo.',
  },
};

export const PERFORMANCE_DIMENSIONS = [
  'COGNITIVO',
  'PROCEDIMENTAL',
  'ACTITUDINAL',
  'COMUNICATIVO',
  'SOCIOAFECTIVO',
  'CORPORAL',
  'ESTETICO',
  'ETICO',
  'GENERAL',
] as const;
export type PerformanceDimensionCode = (typeof PERFORMANCE_DIMENSIONS)[number];

export const PERFORMANCE_DIMENSION_LABELS: Record<PerformanceDimensionCode, string> = {
  COGNITIVO: 'Cognitivo (Saber)',
  PROCEDIMENTAL: 'Procedimental (Hacer)',
  ACTITUDINAL: 'Actitudinal (Ser)',
  COMUNICATIVO: 'Dimensión Comunicativa',
  SOCIOAFECTIVO: 'Dimensión Socioafectiva',
  CORPORAL: 'Dimensión Corporal',
  ESTETICO: 'Dimensión Estética',
  ETICO: 'Dimensión Ética y Valores',
  GENERAL: 'Desempeño General',
};

export interface QualitativeScaleItem {
  nationalLevel: NationalPerformanceLevelCode;
  code: string;
  shortCode: string;
  label: string;
  description?: string | null;
  colorHex: string;
  numericEquivalent: number;
  isPassing: boolean;
  sortOrder: number;
}

export const DEFAULT_QUALITATIVE_SCALE_PREESCOLAR: readonly QualitativeScaleItem[] = [
  {
    nationalLevel: 'SUPERIOR',
    code: 'SUPERIOR',
    shortCode: 'S',
    label: 'Alcanzado con Excelencia',
    description: 'Evidencia dominio sobresaliente y autónomo de la dimensión o desempeño.',
    colorHex: '#15803D',
    numericEquivalent: 4.8,
    isPassing: true,
    sortOrder: 1,
  },
  {
    nationalLevel: 'ALTO',
    code: 'ALTO',
    shortCode: 'A',
    label: 'Alcanzado',
    description: 'Alcanza satisfactoriamente los logros esperados para el periodo.',
    colorHex: '#1D4ED8',
    numericEquivalent: 4.25,
    isPassing: true,
    sortOrder: 2,
  },
  {
    nationalLevel: 'BASICO',
    code: 'BASICO',
    shortCode: 'B',
    label: 'En Proceso',
    description: 'Avanza progresivamente en el desarrollo de la habilidad con acompañamiento.',
    colorHex: '#D97706',
    numericEquivalent: 3.5,
    isPassing: true,
    sortOrder: 3,
  },
  {
    nationalLevel: 'BAJO',
    code: 'BAJO',
    shortCode: 'RA',
    label: 'Requiere Apoyo',
    description: 'Requiere estrategias pedagógicas de refuerzo y acompañamiento continuo.',
    colorHex: '#DC2626',
    numericEquivalent: 2.0,
    isPassing: false,
    sortOrder: 4,
  },
] as const;

export interface TenantGradingCapabilities {
  gradingProfile: GradingProfileCode;
  allowAttendance: boolean;
  allowBehaviorModule: boolean;
  allowPiarAdjustments: boolean;
  allowQualitativeLevels: boolean;
  allowLessonPlans: boolean;
  allowOnlineAssessments: boolean;
}

// =============================================================================
// FASE 5C — INTEGRAL 5D, CASCADA DE COMPONENTES, ACTIVIDADES MEN, PLANEACIONES Y EVALUACIONES EN LÍNEA
// =============================================================================

export const COMPONENT_SCOPE_TYPES = [
  'GLOBAL',
  'LEVEL',
  'AREA',
  'SUBJECT',
  'TEACHING_LOAD',
] as const;
export type ComponentScopeTypeCode = (typeof COMPONENT_SCOPE_TYPES)[number];

export const COMPONENT_SCOPE_LABELS: Record<
  ComponentScopeTypeCode,
  { label: string; shortLabel: string; description: string; priority: number }
> = {
  GLOBAL: {
    label: 'Global Institucional',
    shortLabel: 'Global',
    description: 'Esquema base predeterminado para todo el colegio cuando no existe excepción más específica.',
    priority: 1,
  },
  LEVEL: {
    label: 'Por Nivel Educativo',
    shortLabel: 'Nivel',
    description: 'Sobrescribe los componentes globales para un nivel (ej. Primaria, Secundaria, Media, CLEI).',
    priority: 2,
  },
  AREA: {
    label: 'Por Área Académica',
    shortLabel: 'Área',
    description: 'Ajusta porcentajes para todas las asignaturas de un área (ej. Educación Física, Artística).',
    priority: 3,
  },
  SUBJECT: {
    label: 'Por Asignatura',
    shortLabel: 'Asignatura',
    description: 'Define ponderación específica para una asignatura concreta.',
    priority: 4,
  },
  TEACHING_LOAD: {
    label: 'Por Carga Docente (Grupo + Asignatura)',
    shortLabel: 'Carga Docente',
    description: 'Personalización puntual para un grupo y asignatura específicos.',
    priority: 5,
  },
};

export const ANNUAL_EXAM_MODES = ['DISABLED', 'WEIGHTED_ANNUAL', 'RECOVERY_ONLY'] as const;
export type AnnualExamModeCode = (typeof ANNUAL_EXAM_MODES)[number];

export const ANNUAL_EXAM_MODE_LABELS: Record<
  AnnualExamModeCode,
  { label: string; shortLabel: string; description: string }
> = {
  DISABLED: {
    label: 'Deshabilitada (Solo ponderación de periodos)',
    shortLabel: 'Deshabilitada',
    description: 'La nota definitiva anual se calcula únicamente con los pesos de los periodos académicos.',
  },
  WEIGHTED_ANNUAL: {
    label: 'Ponderada en la Definitiva Anual (%)',
    shortLabel: 'Ponderada Anual',
    description:
      'La Evaluación Final de Año aporta un porcentaje directo a la definitiva anual y los periodos aportan el porcentaje restante.',
  },
  RECOVERY_ONLY: {
    label: 'Solo para Estudiantes Reprobados (Habilitación)',
    shortLabel: 'Solo Recuperación',
    description:
      'Solo se aplica a estudiantes con acumulado anual inferior a la nota aprobatoria, aplicando la política de nivelación SIEE sin perjudicar la nota original.',
  },
};

export const ACTIVITY_CATEGORIES = [
  'TAREA',
  'TRABAJO_CLASE',
  'EXPOSICION_PROYECTO',
  'QUIZ_EVALUACION',
  'EVALUACION_PERIODO',
  'NIVELACION',
] as const;
export type ActivityCategoryCode = (typeof ACTIVITY_CATEGORIES)[number];

export const ACTIVITY_CATEGORY_LABELS: Record<ActivityCategoryCode, string> = {
  TAREA: 'Tarea / Taller en casa',
  TRABAJO_CLASE: 'Trabajo en clase / Laboratorio / Práctica',
  EXPOSICION_PROYECTO: 'Exposición / Proyecto / Producto',
  QUIZ_EVALUACION: 'Quiz / Evaluación rápida',
  EVALUACION_PERIODO: 'Evaluación Acumulativa de Periodo',
  NIVELACION: 'Actividad de Nivelación / Plan de Mejoramiento',
};

export const ACTIVITY_DELIVERY_MODES = [
  'PRESENCIAL_FISICA',
  'ENTREGA_DIGITAL',
  'EVALUACION_EN_LINEA',
] as const;
export type ActivityDeliveryModeCode = (typeof ACTIVITY_DELIVERY_MODES)[number];

export const ACTIVITY_DELIVERY_MODE_LABELS: Record<
  ActivityDeliveryModeCode,
  { label: string; shortLabel: string; description: string }
> = {
  PRESENCIAL_FISICA: {
    label: 'Actividad Presencial / Física',
    shortLabel: 'Presencial',
    description: 'El estudiante visualiza la consigna y criterios en su portal; la nota la registra el docente en planilla.',
  },
  ENTREGA_DIGITAL: {
    label: 'Entrega Digital en Plataforma',
    shortLabel: 'Entrega Digital',
    description: 'El estudiante responde en texto y/o sube un archivo o foto evidencia desde su portal para revisión docente.',
  },
  EVALUACION_EN_LINEA: {
    label: 'Evaluación en Línea (Autocalificable)',
    shortLabel: 'Eval. en Línea',
    description: 'Cuestionario interactivo con banco de preguntas que el estudiante responde en línea y se califica automáticamente hacia la planilla 5D.',
  },
};

export const SUBMISSION_STATUSES = ['DRAFT', 'SUBMITTED', 'LATE', 'GRADED', 'RETURNED'] as const;
export type SubmissionStatusCode = (typeof SUBMISSION_STATUSES)[number];

export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatusCode, string> = {
  DRAFT: 'Borrador',
  SUBMITTED: 'Entregada',
  LATE: 'Entregada con retraso',
  GRADED: 'Calificada',
  RETURNED: 'Devuelta para corregir',
};

export const LESSON_PLAN_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'CHANGES_REQUESTED',
  'APPROVED',
  'PUBLISHED',
  'ARCHIVED',
] as const;
export type LessonPlanStatusCode = (typeof LESSON_PLAN_STATUSES)[number];

export const LESSON_PLAN_STATUS_LABELS: Record<LessonPlanStatusCode, string> = {
  DRAFT: 'Borrador',
  SUBMITTED: 'En Revisión (Coordinación)',
  CHANGES_REQUESTED: 'Devuelta con Observaciones',
  APPROVED: 'Aprobada (Lista para Publicar)',
  PUBLISHED: 'Publicada en Planilla',
  ARCHIVED: 'Archivada',
};

export const LESSON_PLAN_TARGET_SCOPES = ['TEACHING_LOAD', 'GRADE_SUBJECT'] as const;
export type LessonPlanTargetScopeCode = (typeof LESSON_PLAN_TARGET_SCOPES)[number];

export const LESSON_PLAN_TARGET_SCOPE_LABELS: Record<LessonPlanTargetScopeCode, string> = {
  TEACHING_LOAD: 'Una carga puntual (grupo + asignatura)',
  GRADE_SUBJECT: 'Todos mis grupos del mismo grado en esta asignatura',
};

export const LESSON_PLAN_APPROVAL_MODES = ['COORDINATOR_REVIEW', 'AUTO_APPROVE'] as const;
export type LessonPlanApprovalModeCode = (typeof LESSON_PLAN_APPROVAL_MODES)[number];

export const LESSON_PLAN_APPROVAL_MODE_LABELS: Record<
  LessonPlanApprovalModeCode,
  { label: string; shortLabel: string; description: string }
> = {
  COORDINATOR_REVIEW: {
    label: 'Envío y revisión por Coordinación Académica (Método actual)',
    shortLabel: 'Revisión Coordinación',
    description:
      'El docente redacta y envía su planeación; el Coordinador Académico asignado a esos grupos la revisa, puede devolverla con observaciones o aprobarla y publicarla.',
  },
  AUTO_APPROVE: {
    label: 'Aprobación automática sin revisión previa',
    shortLabel: 'Aprobación Automática',
    description:
      'Al finalizar y enviar la planeación, el sistema la aprueba y publica automáticamente en la planilla sin esperar revisión de Coordinación (siempre auditado).',
  },
};

export const QUESTION_TYPES = [
  'MULTIPLE_CHOICE_SINGLE',
  'MULTIPLE_CHOICE_MULTI',
  'TRUE_FALSE',
  'SHORT_ANSWER',
  'MATCHING',
  'FILL_BLANKS',
  'OPEN_ESSAY',
] as const;
export type QuestionTypeCode = (typeof QUESTION_TYPES)[number];

export interface QuestionTypeMeta {
  code: QuestionTypeCode;
  label: string;
  shortLabel: string;
  description: string;
  exampleHint: string;
  isAutoGradable: boolean;
}

export const QUESTION_TYPE_CATALOG: readonly QuestionTypeMeta[] = [
  {
    code: 'MULTIPLE_CHOICE_SINGLE',
    label: 'Selección Múltiple (1 correcta — Tipo Saber)',
    shortLabel: 'Opción Múltiple',
    description: 'El estudiante elige una sola respuesta correcta entre varias opciones (A, B, C, D).',
    exampleHint: 'Ej. ¿Cuál es el río más largo de Colombia? A) Cauca B) Magdalena ✓ C) Atrato D) Meta',
    isAutoGradable: true,
  },
  {
    code: 'MULTIPLE_CHOICE_MULTI',
    label: 'Selección Múltiple (Varias correctas)',
    shortLabel: 'Varias Correctas',
    description: 'El estudiante marca todas las opciones verdaderas; el sistema otorga puntaje proporcional automático.',
    exampleHint: 'Ej. Selecciona los números primos: [✓] 2, [ ] 4, [✓] 7, [✓] 11',
    isAutoGradable: true,
  },
  {
    code: 'TRUE_FALSE',
    label: 'Verdadero o Falso',
    shortLabel: 'Verdadero / Falso',
    description: 'Afirmación rápida donde el estudiante responde Verdadero o Falso.',
    exampleHint: 'Ej. La fotosíntesis ocurre únicamente durante la noche. (Falso)',
    isAutoGradable: true,
  },
  {
    code: 'SHORT_ANSWER',
    label: 'Respuesta Corta',
    shortLabel: 'Respuesta Corta',
    description: 'El estudiante escribe una palabra o frase corta. Se aceptan sinónimos y se ignoran tildes y mayúsculas.',
    exampleHint: 'Ej. Capital del departamento de Antioquia → Respuesta aceptada: Medellín',
    isAutoGradable: true,
  },
  {
    code: 'MATCHING',
    label: 'Relacionar Columnas (Emparejar)',
    shortLabel: 'Emparejar',
    description: 'Une conceptos de la Columna A con su pareja en la Columna B (se desordena automáticamente).',
    exampleHint: 'Ej. Mitocondria ↔ Energía celular | Cloroplasto ↔ Fotosíntesis',
    isAutoGradable: true,
  },
  {
    code: 'FILL_BLANKS',
    label: 'Completar Espacios en Blanco',
    shortLabel: 'Completar',
    description: 'Escribe la oración colocando entre corchetes las palabras que el estudiante debe completar.',
    exampleHint: 'Ej. El agua hierve a [100] grados [Celsius] al nivel del mar.',
    isAutoGradable: true,
  },
  {
    code: 'OPEN_ESSAY',
    label: 'Pregunta Abierta / Reflexión (Revisión Docente)',
    shortLabel: 'Abierta / Ensayo',
    description: 'Permite argumentación o respuesta libre. El docente la revisa y califica desde una bandeja rápida.',
    exampleHint: 'Ej. Explica con tus palabras la importancia del cuidado de los páramos.',
    isAutoGradable: false,
  },
] as const;

export const QUESTION_DIFFICULTIES = ['BASIC', 'INTERMEDIATE', 'ADVANCED'] as const;
export type QuestionDifficultyCode = (typeof QUESTION_DIFFICULTIES)[number];

export const QUESTION_DIFFICULTY_LABELS: Record<QuestionDifficultyCode, string> = {
  BASIC: 'Básico',
  INTERMEDIATE: 'Intermedio',
  ADVANCED: 'Avanzado',
};

export const QUESTION_SCOPES = ['PERSONAL', 'INSTITUTIONAL'] as const;
export type QuestionScopeCode = (typeof QUESTION_SCOPES)[number];

export const ASSESSMENT_STATUSES = ['DRAFT', 'PUBLISHED', 'CLOSED'] as const;
export type AssessmentStatusCode = (typeof ASSESSMENT_STATUSES)[number];

export const ASSESSMENT_ATTEMPT_GRADING_RULES = ['HIGHEST', 'LATEST', 'AVERAGE'] as const;
export type AssessmentAttemptGradingRuleCode = (typeof ASSESSMENT_ATTEMPT_GRADING_RULES)[number];

export const ASSESSMENT_ATTEMPT_GRADING_RULE_LABELS: Record<
  AssessmentAttemptGradingRuleCode,
  string
> = {
  HIGHEST: 'Conservar la nota más alta',
  LATEST: 'Conservar el último intento',
  AVERAGE: 'Promedio de todos los intentos',
};

export const ASSESSMENT_FEEDBACK_MODES = ['IMMEDIATE', 'AFTER_CLOSE', 'SCORE_ONLY'] as const;
export type AssessmentFeedbackModeCode = (typeof ASSESSMENT_FEEDBACK_MODES)[number];

export const ASSESSMENT_FEEDBACK_MODE_LABELS: Record<AssessmentFeedbackModeCode, string> = {
  IMMEDIATE: 'Mostrar nota y corrección detallada apenas finalice',
  AFTER_CLOSE: 'Mostrar nota inmediata y corrección al cerrar la fecha límite',
  SCORE_ONLY: 'Mostrar únicamente la calificación obtenida',
};

export const ASSESSMENT_SCORE_CONVERSION_MODES = ['PROPORTIONAL_FLOOR', 'LINEAR_RANGE'] as const;
export type AssessmentScoreConversionModeCode = (typeof ASSESSMENT_SCORE_CONVERSION_MODES)[number];

export const ASSESSMENT_SCORE_CONVERSION_MODE_LABELS: Record<
  AssessmentScoreConversionModeCode,
  { label: string; description: string }
> = {
  PROPORTIONAL_FLOOR: {
    label: 'Proporcional con piso de escala (60% = 3.00)',
    description:
      'Calcula nota = máx(notaMínima, porcentaje × notaMáxima). En escala 1.0–5.0, aprobar con 3.00 equivale al 60% de aciertos.',
  },
  LINEAR_RANGE: {
    label: 'Lineal sobre todo el rango (50% = 3.00)',
    description:
      'Distribuye linealmente de 0% = notaMínima hasta 100% = notaMáxima. En escala 1.0–5.0, el 50% de aciertos equivale a 3.00.',
  },
};

export const ASSESSMENT_ATTEMPT_STATUSES = [
  'IN_PROGRESS',
  'SUBMITTED',
  'AUTO_GRADED',
  'PENDING_MANUAL_REVIEW',
  'GRADED',
] as const;
export type AssessmentAttemptStatusCode = (typeof ASSESSMENT_ATTEMPT_STATUSES)[number];

export const ASSESSMENT_ATTEMPT_STATUS_LABELS: Record<AssessmentAttemptStatusCode, string> = {
  IN_PROGRESS: 'En curso',
  SUBMITTED: 'Enviada',
  AUTO_GRADED: 'Calificada automáticamente',
  PENDING_MANUAL_REVIEW: 'Pendiente revisión docente',
  GRADED: 'Calificada',
};

export const GRADING_MODEL_TYPES = [
  'DIRECT_PERIOD_GRADE',
  'WEIGHTED_COMPONENTS',
  'ACHIEVEMENT_INDICATORS',
] as const;
export type GradingModelTypeCode = (typeof GRADING_MODEL_TYPES)[number];

export const ROUNDING_MODES = ['HALF_UP', 'TRUNCATE', 'CEIL', 'NONE'] as const;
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
  'CERTIFICADO_PROMOCION',
  'CONSTANCIA_MATRICULA',
  'CONSTANCIA_ANIOS_ANTERIORES',
  'CONSTANCIA_INTENSIDAD_HORARIA',
  'CERTIFICADO_UNIVERSIDAD',
  'CERTIFICADO_PERSONALIZADO',
  'CERTIFICADO_ESTUDIO',
  'CERTIFICADO_NOTAS',
  'CERTIFICADO_MATRICULA',
  'PLANILLA_NOTAS',
  'PLANILLA_ASISTENCIA',
  'LISTA_ESTUDIANTES',
] as const;
export type DocumentKindCode = (typeof DOCUMENT_KINDS)[number];

export const TEMPLATE_EDUCATION_LEVELS = [
  'ALL',
  'PREESCOLAR',
  'BASICA_PRIMARIA',
  'BASICA_SECUNDARIA',
  'MEDIA',
  'CLEI',
  'OTRO',
] as const;
export type TemplateEducationLevelCode = (typeof TEMPLATE_EDUCATION_LEVELS)[number];

export const TEMPLATE_EDUCATION_LEVEL_LABELS: Record<TemplateEducationLevelCode, string> = {
  ALL: 'Todos los niveles (Predeterminado)',
  PREESCOLAR: 'Preescolar',
  BASICA_PRIMARIA: 'Básica Primaria',
  BASICA_SECUNDARIA: 'Básica Secundaria',
  MEDIA: 'Media (10° y 11°)',
  CLEI: 'Ciclos CLEI',
  OTRO: 'Otros Niveles',
};

export const HEADER_PRESET_CODES = [
  'CLASSIC_CENTERED',
  'DOUBLE_CREST',
  'MODERN_LEFT',
  'EXECUTIVE_BANNER',
  'IMAGE_LETTERHEAD',
  'COMPACT_ONE_LINE',
] as const;
export type HeaderPresetCode = (typeof HEADER_PRESET_CODES)[number];

export interface HeaderPresetMeta {
  code: HeaderPresetCode;
  name: string;
  description: string;
}

export const HEADER_PRESET_CATALOG: readonly HeaderPresetMeta[] = [
  {
    code: 'CLASSIC_CENTERED',
    name: 'Clásico Centrado',
    description: 'Escudo a la izquierda, nombre y datos oficiales centrados e insignia del documento a la derecha.',
  },
  {
    code: 'DOUBLE_CREST',
    name: 'Oficial Doble Escudo',
    description: 'Escudo institucional a la izquierda, información oficial al centro y segundo escudo/sello de calidad a la derecha.',
  },
  {
    code: 'MODERN_LEFT',
    name: 'Moderno Alineado a la Izquierda',
    description: 'Estética limpia y contemporánea con datos alineados junto al escudo y título tipo píldora.',
  },
  {
    code: 'EXECUTIVE_BANNER',
    name: 'Ejecutivo Franja Institucional',
    description: 'Encabezado tipo banner con fondo corporativo (--brand-header-bg) y acento inferior destacado.',
  },
  {
    code: 'IMAGE_LETTERHEAD',
    name: 'Imagen de Membrete Oficial',
    description: 'Utiliza la imagen de cabezote pre-diseñado subida por la institución a ancho completo.',
  },
  {
    code: 'COMPACT_ONE_LINE',
    name: 'Compacto 1 Línea (Planillas)',
    description: 'Encabezado ultra compacto ideal para planillas horizontales y listas de alta densidad.',
  },
] as const;

export const FOOTER_PRESET_CODES = [
  'OFFICIAL_QR',
  'COMPACT_QR',
  'LEGAL_ONLY',
  'MINIMAL_NONE',
] as const;
export type FooterPresetCode = (typeof FOOTER_PRESET_CODES)[number];

export interface FooterPresetMeta {
  code: FooterPresetCode;
  name: string;
  description: string;
}

export const FOOTER_PRESET_CATALOG: readonly FooterPresetMeta[] = [
  {
    code: 'OFFICIAL_QR',
    name: 'Oficial con QR Completo',
    description: 'Bloque completo de verificación QR, URL, código único, huella SHA-256 y nota institucional.',
  },
  {
    code: 'COMPACT_QR',
    name: 'Compacto con QR Lateral',
    description: 'Pie condensado de baja altura con código QR discreto a la izquierda y nota legal a la derecha.',
  },
  {
    code: 'LEGAL_ONLY',
    name: 'Solo Pie Legal y Contacto (Sin QR)',
    description: 'Muestra únicamente la dirección, contacto y nota legal del colegio sin bloque QR.',
  },
  {
    code: 'MINIMAL_NONE',
    name: 'Sin Pie de Página',
    description: 'Omite el bloque inferior (ideal para hojas preimpresas o planillas auxiliares).',
  },
] as const;

export const TEMPLATE_HEADER_FOOTER_MODES = ['INHERIT_DEFAULT', 'CUSTOM_PRESET', 'NONE'] as const;
export type TemplateHeaderFooterMode = (typeof TEMPLATE_HEADER_FOOTER_MODES)[number];

export const SIGNATURE_SOURCE_TYPES = [
  'RECTOR',
  'SECRETARY',
  'ACADEMIC_COORDINATOR',
  'DISCIPLINE_COORDINATOR',
  'CAMPUS_COORDINATOR',
  'HOMEROOM_TEACHER',
  'SUBJECT_TEACHER',
  'COUNSELOR',
  'FINANCE_MANAGER',
  'PRIMARY_GUARDIAN',
  'SECONDARY_GUARDIAN',
  'STUDENT',
  'ISSUER_USER',
  'CUSTOM_SIGNATORY',
] as const;
export type SignatureSourceType = (typeof SIGNATURE_SOURCE_TYPES)[number];

export interface SignatureSourceMeta {
  code: SignatureSourceType;
  label: string;
  defaultRoleLabel: string;
  defaultMode: 'DIGITAL_IMAGE' | 'HANDWRITTEN_LINE';
  kind: 'INSTITUTIONAL' | 'DYNAMIC_STAFF' | 'FAMILY_STUDENT';
}

export const SIGNATURE_SOURCE_CATALOG: readonly SignatureSourceMeta[] = [
  { code: 'RECTOR', label: 'Rector(a)', defaultRoleLabel: 'Rector(a)', defaultMode: 'DIGITAL_IMAGE', kind: 'INSTITUTIONAL' },
  { code: 'SECRETARY', label: 'Secretario(a) Académico(a)', defaultRoleLabel: 'Secretario(a) Académico(a)', defaultMode: 'DIGITAL_IMAGE', kind: 'INSTITUTIONAL' },
  { code: 'ACADEMIC_COORDINATOR', label: 'Coordinador(a) Académico(a) del Grupo', defaultRoleLabel: 'Coordinador(a) Académico(a)', defaultMode: 'DIGITAL_IMAGE', kind: 'DYNAMIC_STAFF' },
  { code: 'DISCIPLINE_COORDINATOR', label: 'Coordinador(a) de Convivencia del Grupo', defaultRoleLabel: 'Coordinador(a) de Convivencia', defaultMode: 'DIGITAL_IMAGE', kind: 'DYNAMIC_STAFF' },
  { code: 'CAMPUS_COORDINATOR', label: 'Coordinador(a) de Sede', defaultRoleLabel: 'Coordinador(a) de Sede', defaultMode: 'DIGITAL_IMAGE', kind: 'DYNAMIC_STAFF' },
  { code: 'HOMEROOM_TEACHER', label: 'Director(a) de Grupo', defaultRoleLabel: 'Director(a) de Grupo', defaultMode: 'DIGITAL_IMAGE', kind: 'DYNAMIC_STAFF' },
  { code: 'SUBJECT_TEACHER', label: 'Docente de la Asignatura', defaultRoleLabel: 'Docente Titular', defaultMode: 'DIGITAL_IMAGE', kind: 'DYNAMIC_STAFF' },
  { code: 'COUNSELOR', label: 'Orientador(a) Escolar (PIAR)', defaultRoleLabel: 'Orientador(a) Escolar', defaultMode: 'DIGITAL_IMAGE', kind: 'INSTITUTIONAL' },
  { code: 'FINANCE_MANAGER', label: 'Tesorería / Gestión Financiera', defaultRoleLabel: 'Tesorería / Pagaduría', defaultMode: 'DIGITAL_IMAGE', kind: 'INSTITUTIONAL' },
  { code: 'PRIMARY_GUARDIAN', label: 'Padre de Familia / Acudiente Principal', defaultRoleLabel: 'Padre de Familia / Acudiente', defaultMode: 'HANDWRITTEN_LINE', kind: 'FAMILY_STUDENT' },
  { code: 'SECONDARY_GUARDIAN', label: 'Segundo Acudiente / Madre o Padre', defaultRoleLabel: 'Segundo Acudiente', defaultMode: 'HANDWRITTEN_LINE', kind: 'FAMILY_STUDENT' },
  { code: 'STUDENT', label: 'Estudiante', defaultRoleLabel: 'Firma del Estudiante', defaultMode: 'HANDWRITTEN_LINE', kind: 'FAMILY_STUDENT' },
  { code: 'ISSUER_USER', label: 'Usuario Emisor del Documento', defaultRoleLabel: 'Expedido por', defaultMode: 'DIGITAL_IMAGE', kind: 'DYNAMIC_STAFF' },
  { code: 'CUSTOM_SIGNATORY', label: 'Firmante Adicional (Banco de Firmas)', defaultRoleLabel: 'Autoridad Institucional', defaultMode: 'DIGITAL_IMAGE', kind: 'INSTITUTIONAL' },
] as const;

export const SIGNATURE_RENDER_MODES = ['DIGITAL_IMAGE', 'HANDWRITTEN_LINE'] as const;
export type SignatureRenderMode = (typeof SIGNATURE_RENDER_MODES)[number];

export const SIGNATURE_LAYOUT_MODES = ['AUTO', '2', '3', '4'] as const;
export type SignatureLayoutMode = (typeof SIGNATURE_LAYOUT_MODES)[number];

export const TEMPLATE_RENDER_ENGINES = ['BUILTIN_TS', 'CUSTOM_MUSTACHE_SAFE'] as const;
export type TemplateRenderEngine = (typeof TEMPLATE_RENDER_ENGINES)[number];

export interface DocumentLayoutMeta {
  code: string;
  documentKind: DocumentKindCode;
  name: string;
  description: string;
  recommendedOrientation: PdfOrientationCode;
  recommendedLevels?: TemplateEducationLevelCode[];
  supportsIndicators?: boolean;
  supportsRanking?: boolean;
  supportsPeriodHistory?: boolean;
  supportsCustomBodyText?: boolean;
  supportsCommitmentClause?: boolean;
}

export const CERTIFICATE_DOCUMENT_KINDS = [
  'CERTIFICADO_PROMOCION',
  'CONSTANCIA_MATRICULA',
  'CONSTANCIA_ANIOS_ANTERIORES',
  'CONSTANCIA_INTENSIDAD_HORARIA',
  'CERTIFICADO_UNIVERSIDAD',
  'CERTIFICADO_PERSONALIZADO',
  'CERTIFICADO_ESTUDIO',
  'CERTIFICADO_NOTAS',
  'CERTIFICADO_MATRICULA',
] as const;
export type CertificateDocumentKindCode = (typeof CERTIFICATE_DOCUMENT_KINDS)[number];

export function isCertificateDocumentKind(kind: string): kind is CertificateDocumentKindCode {
  return (CERTIFICATE_DOCUMENT_KINDS as readonly string[]).includes(kind);
}

export const FORMAT_FAMILY_CODES = [
  'BOLETIN_PERIODO',
  'BOLETIN_ANUAL',
  'CERTIFICADOS',
  'FICHA_MATRICULA',
  'PLANILLAS',
] as const;
export type FormatFamilyCode = (typeof FORMAT_FAMILY_CODES)[number];

export interface FormatFamilyMeta {
  code: FormatFamilyCode;
  name: string;
  description: string;
  defaultEditable: boolean;
  documentKinds: readonly DocumentKindCode[];
}

export const FORMAT_FAMILY_CATALOG: readonly FormatFamilyMeta[] = [
  {
    code: 'BOLETIN_PERIODO',
    name: 'Boletines por Periodo (por Nivel)',
    description:
      'Permite asignar una plantilla de boletín para cada nivel educativo activo (Preescolar, Primaria, Secundaria, Media y CLEI).',
    defaultEditable: true,
    documentKinds: ['BOLETIN_PERIODO'],
  },
  {
    code: 'BOLETIN_ANUAL',
    name: 'Informe Final Anual',
    description: 'Formato consolidado anual con evaluación de promoción por áreas o asignaturas.',
    defaultEditable: true,
    documentKinds: ['BOLETIN_ANUAL'],
  },
  {
    code: 'CERTIFICADOS',
    name: 'Certificados y Constancias (Editor de Plantillas)',
    description:
      'Controla la edición de plantillas HTML/CSS, variables dinámicas y formatos de los certificados y constancias institucionales.',
    defaultEditable: true,
    documentKinds: [
      'CERTIFICADO_PROMOCION',
      'CONSTANCIA_MATRICULA',
      'CONSTANCIA_ANIOS_ANTERIORES',
      'CONSTANCIA_INTENSIDAD_HORARIA',
      'CERTIFICADO_UNIVERSIDAD',
      'CERTIFICADO_PERSONALIZADO',
      'CERTIFICADO_ESTUDIO',
      'CERTIFICADO_NOTAS',
      'CERTIFICADO_MATRICULA',
    ],
  },
  {
    code: 'FICHA_MATRICULA',
    name: 'Ficha de Matrícula',
    description: 'Formato oficial de matrícula SIMAT / Decreto 1421 o con cláusula de compromiso.',
    defaultEditable: true,
    documentKinds: ['FICHA_MATRICULA'],
  },
  {
    code: 'PLANILLAS',
    name: 'Planillas y Listas Docentes',
    description: 'Planillas de notas, control de asistencia y listas oficiales de estudiantes.',
    defaultEditable: false,
    documentKinds: ['PLANILLA_NOTAS', 'PLANILLA_ASISTENCIA', 'LISTA_ESTUDIANTES'],
  },
] as const;

export const DEFAULT_EDITABLE_FORMAT_FAMILIES: readonly FormatFamilyCode[] = FORMAT_FAMILY_CATALOG
  .filter((f) => f.defaultEditable)
  .map((f) => f.code);

export function mapDocumentKindToFormatFamily(kind: DocumentKindCode | string): FormatFamilyCode {
  if (kind === 'BOLETIN_PERIODO') return 'BOLETIN_PERIODO';
  if (kind === 'BOLETIN_ANUAL') return 'BOLETIN_ANUAL';
  if (isCertificateDocumentKind(kind)) return 'CERTIFICADOS';
  if (kind === 'FICHA_MATRICULA') return 'FICHA_MATRICULA';
  return 'PLANILLAS';
}

export interface UnifiedCertificateLayoutMeta {
  code: string;
  name: string;
  description: string;
  recommendedOrientation: PdfOrientationCode;
  supportsCustomBodyText: boolean;
}

export const UNIFIED_CERTIFICATE_LAYOUTS: readonly UnifiedCertificateLayoutMeta[] = [
  {
    code: 'cert_formato_01',
    name: 'Formato Certificado 01 — Solemne Tradicional',
    description:
      'Modelo institucional clásico con marco solemne, encabezado oficial y cuerpo adaptable a todos los certificados y constancias.',
    recommendedOrientation: 'PORTRAIT',
    supportsCustomBodyText: true,
  },
  {
    code: 'cert_formato_02',
    name: 'Formato Certificado 02 — Moderno con Tarjeta de Datos',
    description:
      'Modelo contemporáneo con ficha estructurada de identificación del estudiante y declaración institucional aplicable a todos los certificados.',
    recommendedOrientation: 'PORTRAIT',
    supportsCustomBodyText: true,
  },
] as const;

export function normalizeCertificateLayoutCode(code: string | null | undefined): string {
  const raw = (code ?? '').trim();
  if (!raw) return 'cert_formato_01';
  if (
    raw === 'cert_solemne' ||
    raw === 'cert_notas_solemne' ||
    raw === 'cert_matricula_solemne' ||
    raw === 'cert_formato_01'
  ) {
    return 'cert_formato_01';
  }
  if (
    raw === 'cert_moderno_ficha' ||
    raw === 'cert_notas_moderno' ||
    raw === 'cert_matricula_moderno' ||
    raw === 'cert_formato_02'
  ) {
    return 'cert_formato_02';
  }
  return raw;
}

export const BUILTIN_DOCUMENT_LAYOUTS: readonly DocumentLayoutMeta[] = [
  // BOLETIN_PERIODO
  {
    code: 'boletin_clasico_areas',
    documentKind: 'BOLETIN_PERIODO',
    name: 'Boletín 01 — Clásico por Áreas y Logros',
    description: 'Tabla detallada agrupada por áreas con intensidad horaria, nota, nivelación, desempeño 5D, inasistencias e indicadores de logro.',
    recommendedOrientation: 'PORTRAIT',
    supportsIndicators: true,
    supportsRanking: true,
  },
  {
    code: 'boletin_compacto_1p',
    documentKind: 'BOLETIN_PERIODO',
    name: 'Boletín 02 — Compacto 1 Hoja (Resumen Ejecutivo)',
    description: 'Formato condensado de alta legibilidad diseñado para imprimir todo el boletín en una sola hoja sin logros extensos.',
    recommendedOrientation: 'PORTRAIT',
    supportsIndicators: false,
    supportsRanking: true,
  },
  {
    code: 'boletin_historico_periodos',
    documentKind: 'BOLETIN_PERIODO',
    name: 'Boletín 03 — Histórico Acumulado (P1–Pn + Barras 5D)',
    description: 'Muestra evolución comparativa de periodos anteriores junto al periodo actual, barra visual de rendimiento y cuadro de observaciones.',
    recommendedOrientation: 'PORTRAIT',
    supportsIndicators: true,
    supportsRanking: true,
    supportsPeriodHistory: true,
  },
  {
    code: 'boletin_preescolar_cualitativo',
    documentKind: 'BOLETIN_PERIODO',
    name: 'Boletín 04 — Preescolar / Cualitativo por Dimensiones',
    description: 'Enfoque descriptivo por dimensiones del desarrollo, logros alcanzados, fortalezas y acompañamiento sin énfasis numérico pesado.',
    recommendedOrientation: 'PORTRAIT',
    recommendedLevels: ['PREESCOLAR'],
    supportsIndicators: true,
    supportsRanking: false,
  },

  // BOLETIN_ANUAL
  {
    code: 'anual_sabana_completa',
    documentKind: 'BOLETIN_ANUAL',
    name: 'Informe Final 01 — Sábana Anual Completa por Áreas',
    description: 'Tabla integral con P1..Pn, acumulado, nivelación fin de año, nota definitiva, desempeño 5D y dictamen oficial de promoción.',
    recommendedOrientation: 'PORTRAIT',
    supportsRanking: true,
  },
  {
    code: 'anual_resumen_ejecutivo',
    documentKind: 'BOLETIN_ANUAL',
    name: 'Informe Final 02 — Resumen Ejecutivo de Promoción',
    description: 'Presentación sintética orientada a padres con dictamen destacado de promoción, resumen de áreas aprobadas/reprobadas y promedio general.',
    recommendedOrientation: 'PORTRAIT',
    supportsRanking: true,
  },

  // FICHA_MATRICULA
  {
    code: 'ficha_simat_completa',
    documentKind: 'FICHA_MATRICULA',
    name: 'Ficha 01 — Integral SIMAT / Decreto 1421',
    description: 'Incluye datos completos de identificación SIMAT, salud/inclusión, acudiente principal, otros autorizados y observaciones de matrícula.',
    recommendedOrientation: 'PORTRAIT',
  },
  {
    code: 'ficha_contrato_compromiso',
    documentKind: 'FICHA_MATRICULA',
    name: 'Ficha 02 — Ficha + Compromiso / Contrato de Matrícula',
    description: 'Combina la ficha de matrícula con cláusula personalizable de corresponsabilidad, aceptación del Manual de Convivencia y firmas de familia/estudiante.',
    recommendedOrientation: 'PORTRAIT',
    supportsCommitmentClause: true,
  },

  // CERTIFICADOS (MODELO UNIFICADO APLICABLE A TODOS LOS CERTIFICADOS INSTITUCIONALES)
  {
    code: 'cert_formato_01',
    documentKind: 'CERTIFICADO_ESTUDIO',
    name: 'Formato Certificado 01 — Solemne Tradicional',
    description: 'Formato jurídico clásico con marco institucional aplicable a certificados de estudio, notas, matrícula y constancias.',
    recommendedOrientation: 'PORTRAIT',
    supportsCustomBodyText: true,
  },
  {
    code: 'cert_formato_02',
    documentKind: 'CERTIFICADO_ESTUDIO',
    name: 'Formato Certificado 02 — Moderno con Tarjeta de Datos',
    description: 'Formato moderno con tarjeta estructurada de identificación escolar aplicable a todos los certificados institucionales.',
    recommendedOrientation: 'PORTRAIT',
    supportsCustomBodyText: true,
  },
  {
    code: 'cert_formato_01',
    documentKind: 'CERTIFICADO_NOTAS',
    name: 'Formato Certificado 01 — Solemne Tradicional',
    description: 'Formato solemne con tabla oficial de calificaciones definitivas por área/asignatura, intensidad horaria y escala 5D.',
    recommendedOrientation: 'PORTRAIT',
    supportsCustomBodyText: true,
  },
  {
    code: 'cert_formato_02',
    documentKind: 'CERTIFICADO_NOTAS',
    name: 'Formato Certificado 02 — Moderno con Tarjeta de Datos',
    description: 'Ficha de datos destacada, tabla moderna con badges de desempeño y resumen de promedio/promoción.',
    recommendedOrientation: 'PORTRAIT',
    supportsCustomBodyText: true,
  },
  {
    code: 'cert_formato_01',
    documentKind: 'CERTIFICADO_MATRICULA',
    name: 'Formato Certificado 01 — Solemne Tradicional',
    description: 'Constancia oficial clásica con redacción editable para trámites de EPS, subsidios o cajas de compensación.',
    recommendedOrientation: 'PORTRAIT',
    supportsCustomBodyText: true,
  },
  {
    code: 'cert_formato_02',
    documentKind: 'CERTIFICADO_MATRICULA',
    name: 'Formato Certificado 02 — Moderno con Tarjeta de Datos',
    description: 'Constancia contemporánea con tarjeta de sede, jornada, grado, código de matrícula y estado.',
    recommendedOrientation: 'PORTRAIT',
    supportsCustomBodyText: true,
  },

  // PLANILLAS Y LISTAS
  {
    code: 'planilla_notas_estandar',
    documentKind: 'PLANILLA_NOTAS',
    name: 'Planilla Notas 01 — Horizontal Estándar',
    description: 'Columnas de actividades, nota, nivelación, definitiva, desempeño y fallas con espacio cómodo de lectura.',
    recommendedOrientation: 'LANDSCAPE',
  },
  {
    code: 'planilla_notas_compacta',
    documentKind: 'PLANILLA_NOTAS',
    name: 'Planilla Notas 02 — Alta Densidad (Compacta)',
    description: 'Filas reducidas que permiten imprimir hasta 45 estudiantes por página.',
    recommendedOrientation: 'LANDSCAPE',
  },
  {
    code: 'planilla_asistencia_estandar',
    documentKind: 'PLANILLA_ASISTENCIA',
    name: 'Planilla Asistencia 01 — Estándar',
    description: 'Resumen de asistencias, fallas, tardanzas y excusas más casillas manuales de control.',
    recommendedOrientation: 'LANDSCAPE',
  },
  {
    code: 'planilla_asistencia_compacta',
    documentKind: 'PLANILLA_ASISTENCIA',
    name: 'Planilla Asistencia 02 — Compacta (20 Casillas)',
    description: 'Alta densidad con 20 casillas rápidas de control diario en una sola hoja.',
    recommendedOrientation: 'LANDSCAPE',
  },
  {
    code: 'lista_estudiantes_estandar',
    documentKind: 'LISTA_ESTUDIANTES',
    name: 'Lista 01 — Oficial Estándar',
    description: 'Directorio completo del grupo con documento, fecha de nacimiento, sexo, estado y teléfono de acudiente.',
    recommendedOrientation: 'PORTRAIT',
  },
  {
    code: 'lista_estudiantes_compacta',
    documentKind: 'LISTA_ESTUDIANTES',
    name: 'Lista 02 — Compacta de Llamado / Firmas',
    description: 'Formato ágil de una línea por estudiante con columna adicional para firma de asistencia o entrega de boletines.',
    recommendedOrientation: 'PORTRAIT',
  },
] as const;

export function getDefaultLayoutCodeForKind(kind: DocumentKindCode): string {
  if (isCertificateDocumentKind(kind)) return 'cert_formato_01';
  return (
    BUILTIN_DOCUMENT_LAYOUTS.find((l) => l.documentKind === kind)?.code ?? 'boletin_clasico_areas'
  );
}

export const REPORT_CATEGORY_CODES = [
  'BOLETINES',
  'CERTIFICADOS',
  'PLANILLAS',
  'MATRICULAS',
  'ACADEMICO',
  'ASISTENCIA',
  'BIENESTAR',
  'FINANZAS',
] as const;
export type ReportCategoryCode = (typeof REPORT_CATEGORY_CODES)[number];

export const REPORT_CATEGORIES: ReadonlyArray<{
  code: ReportCategoryCode;
  label: string;
  sortOrder: number;
}> = [
  { code: 'BOLETINES', label: 'Boletines 5D', sortOrder: 1 },
  { code: 'CERTIFICADOS', label: 'Certificados y Constancias', sortOrder: 2 },
  { code: 'PLANILLAS', label: 'Planillas Docentes', sortOrder: 3 },
  { code: 'MATRICULAS', label: 'Matrículas y SIMAT', sortOrder: 4 },
  { code: 'ACADEMICO', label: 'Consolidados Académicos', sortOrder: 5 },
  { code: 'ASISTENCIA', label: 'Asistencia y Puntualidad', sortOrder: 6 },
  { code: 'BIENESTAR', label: 'Convivencia, PIAR y SIMPADE', sortOrder: 7 },
  { code: 'FINANZAS', label: 'Finanzas y Cartera', sortOrder: 8 },
];

export function getReportCategoryLabel(code?: string | null): string {
  const normalized = (code ?? '').trim().toUpperCase();
  return REPORT_CATEGORIES.find((c) => c.code === normalized)?.label ?? (code || 'General');
}

export interface DefaultGlobalReportSeedItem {
  code: string;
  name: string;
  category: ReportCategoryCode;
  moduleCode: string | null;
  systemDescription: string;
  documentKind: DocumentKindCode | null;
  targetTab: 'REPORT_CARDS' | 'CERTIFICATES' | 'ROSTERS' | null;
  isImplemented: boolean;
  defaultVisible: boolean;
  sortOrder: number;
}

export const DEFAULT_GLOBAL_REPORTS: ReadonlyArray<DefaultGlobalReportSeedItem> = [
  {
    code: 'BOLETIN_PERIODO',
    name: 'Boletín 5D por Periodo',
    category: 'BOLETINES',
    moduleCode: 'grades_5d',
    systemDescription:
      'Genera el boletín oficial por periodo académico (individual o masivo por grupo) con áreas, asignaturas, desempeño 5D, indicadores de logro, inasistencias, firmas digitales y QR verificable.',
    documentKind: 'BOLETIN_PERIODO',
    targetTab: 'REPORT_CARDS',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 1,
  },
  {
    code: 'BOLETIN_ANUAL',
    name: 'Informe Final Anual 5D',
    category: 'BOLETINES',
    moduleCode: 'grades_5d',
    systemDescription:
      'Emite el informe académico definitivo de cierre de año con ponderación de todos los periodos, calificación final por área y asignatura, desempeño 5D y concepto de promoción.',
    documentKind: 'BOLETIN_ANUAL',
    targetTab: 'REPORT_CARDS',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 2,
  },
  {
    code: 'CERTIFICADO_PROMOCION',
    name: 'Certificado de Promoción (QR)',
    category: 'CERTIFICADOS',
    moduleCode: 'grades_5d',
    systemDescription:
      'Expide el certificado oficial de promoción y calificaciones definitivas por asignatura con intensidad horaria semanal (I.H.S), Escala Nacional, recuperaciones de fin de año, consecutivo anual y QR verificable.',
    documentKind: 'CERTIFICADO_PROMOCION',
    targetTab: 'CERTIFICATES',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 3,
  },
  {
    code: 'CONSTANCIA_MATRICULA',
    name: 'Constancia de Matrícula (QR)',
    category: 'CERTIFICADOS',
    moduleCode: null,
    systemDescription:
      'Constancia oficial del estado de matrícula del estudiante (grado, nivel educativo, jornada, año lectivo y fechas de matrícula o retiro) con consecutivo anual y código QR.',
    documentKind: 'CONSTANCIA_MATRICULA',
    targetTab: 'CERTIFICATES',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 4,
  },
  {
    code: 'CONSTANCIA_ANIOS_ANTERIORES',
    name: 'Constancia Años Anteriores (QR)',
    category: 'CERTIFICADOS',
    moduleCode: null,
    systemDescription:
      'Relaciona el historial de matrículas de años lectivos anteriores cursados por el estudiante (año, fecha de matrícula, sede, jornada y grado) con consecutivo anual y verificación QR.',
    documentKind: 'CONSTANCIA_ANIOS_ANTERIORES',
    targetTab: 'CERTIFICATES',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 5,
  },
  {
    code: 'CONSTANCIA_INTENSIDAD_HORARIA',
    name: 'Constancia Intensidad Horaria (QR)',
    category: 'CERTIFICADOS',
    moduleCode: null,
    systemDescription:
      'Acredita la matrícula activa del estudiante, código DANE de sede, jornada y la intensidad horaria semanal del plan de estudios vigente, con consecutivo anual y QR verificable.',
    documentKind: 'CONSTANCIA_INTENSIDAD_HORARIA',
    targetTab: 'CERTIFICATES',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 6,
  },
  {
    code: 'CERTIFICADO_UNIVERSIDAD',
    name: 'Certificado Universidad (QR)',
    category: 'CERTIFICADOS',
    moduleCode: null,
    systemDescription:
      'Certificado oficial para trámites ante universidades e instituciones de educación superior con código ICFES, carácter, calendario, valor pagado en letras y cláusula Decreto 4807 de 2011.',
    documentKind: 'CERTIFICADO_UNIVERSIDAD',
    targetTab: 'CERTIFICATES',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 7,
  },
  {
    code: 'FICHA_MATRICULA',
    name: 'Ficha Oficial de Matrícula',
    category: 'MATRICULAS',
    moduleCode: null,
    systemDescription:
      'Imprime la ficha completa de matrícula SIMAT con datos del estudiante, acudiente principal, variables de cobertura, observaciones institucionales y espacio de firmas de compromiso.',
    documentKind: 'FICHA_MATRICULA',
    targetTab: 'CERTIFICATES',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 8,
  },
  {
    code: 'PLANILLA_NOTAS',
    name: 'Planilla de Calificaciones 5D',
    category: 'PLANILLAS',
    moduleCode: 'grades_5d',
    systemDescription:
      'Genera la planilla imprimible en formato horizontal por grupo, asignatura y periodo con notas por componente, definitiva 5D, desempeño y fallas registradas.',
    documentKind: 'PLANILLA_NOTAS',
    targetTab: 'ROSTERS',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 7,
  },
  {
    code: 'PLANILLA_ASISTENCIA',
    name: 'Planilla de Asistencia',
    category: 'PLANILLAS',
    moduleCode: 'attendance',
    systemDescription:
      'Imprime la planilla de control de asistencia por grupo y periodo con listado ordenado de estudiantes, resumen de inasistencias, tardanzas y excusas.',
    documentKind: 'PLANILLA_ASISTENCIA',
    targetTab: 'ROSTERS',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 8,
  },
  {
    code: 'LISTA_ESTUDIANTES',
    name: 'Lista de Estudiantes por Grupo',
    category: 'MATRICULAS',
    moduleCode: null,
    systemDescription:
      'Listado oficial de estudiantes matriculados por sede, jornada, grado y grupo con documento de identidad, código estudiantil y datos de contacto del acudiente principal.',
    documentKind: 'LISTA_ESTUDIANTES',
    targetTab: 'ROSTERS',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 9,
  },
  // Informes de ejemplo (hoja de ruta) condicionados por los módulos globales del SaaS
  {
    code: 'CONSOLIDADO_PROMEDIOS',
    name: 'Consolidado de Promedios y Puestos',
    category: 'ACADEMICO',
    moduleCode: 'grades_5d',
    systemDescription:
      'Sábana consolidada por grupo y periodo con todas las asignaturas, promedio general del estudiante, distribución por desempeño 5D y cuadro de honor institucional.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 10,
  },
  {
    code: 'ALERTA_REPROBACION',
    name: 'Estudiantes en Riesgo de Reprobación',
    category: 'ACADEMICO',
    moduleCode: 'grades_5d',
    systemDescription:
      'Identifica automáticamente a los estudiantes que acumulan áreas o asignaturas en desempeño Bajo según la regla de promoción configurada en el colegio para planes de mejoramiento.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 11,
  },
  {
    code: 'ACTA_PROMOCION_FINAL',
    name: 'Acta de Promoción y Reprobación',
    category: 'ACADEMICO',
    moduleCode: 'grades_5d',
    systemDescription:
      'Acta oficial de comisión de evaluación y promoción por grado y grupo con el listado de promovidos, reprobados, pendientes y estadísticas finales del año lectivo.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 12,
  },
  {
    code: 'RESUMEN_INASISTENCIA',
    name: 'Consolidado Mensual de Inasistencias',
    category: 'ASISTENCIA',
    moduleCode: 'attendance',
    systemDescription:
      'Resumen estadístico de ausentismo, llegadas tarde y excusas por sede, grupo y estudiante, destacando casos que superan el umbral de alerta temprana configurado.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 13,
  },
  {
    code: 'PENDIENTES_REQUISITOS',
    name: 'Estudiantes con Requisitos Pendientes',
    category: 'MATRICULAS',
    moduleCode: 'admissions',
    systemDescription:
      'Listado para secretaría académica con todos los inscritos y matriculados que tienen documentos pendientes de entrega por nivel educativo, incluyendo sus observaciones de matrícula.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 14,
  },
  {
    code: 'REPORTE_SIMAT',
    name: 'Consolidado de Cobertura SIMAT',
    category: 'MATRICULAS',
    moduleCode: 'simat_sync',
    systemDescription:
      'Informe de matrícula activa, retiros, traslados, población vulnerable, etnia y completitud de campos obligatorios SIMAT por sede y jornada para reporte al MEN.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 15,
  },
  {
    code: 'ALERTAS_SIMPADE',
    name: 'Informe de Riesgo de Deserción SIMPADE',
    category: 'BIENESTAR',
    moduleCode: 'simpade_sync',
    systemDescription:
      'Consolidado de factores de riesgo sociofamiliar, brecha digital, extraedad, repitencia y retiros tipificados por causal SIMPADE para seguimiento de permanencia escolar.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 16,
  },
  {
    code: 'CONVIVENCIA_LEY1620',
    name: 'Reporte de Convivencia Escolar (Ley 1620)',
    category: 'BIENESTAR',
    moduleCode: 'observer',
    systemDescription:
      'Estadísticas y seguimiento de situaciones Tipo I, II y III, reconocimientos positivos y compromisos registrados en el observador estudiantil para el Comité de Convivencia.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 17,
  },
  {
    code: 'SEGUIMIENTO_PIAR',
    name: 'Seguimiento de Inclusión y PIAR (Dec. 1421)',
    category: 'BIENESTAR',
    moduleCode: 'piar_inclusion',
    systemDescription:
      'Informe de estudiantes con ajustes razonables PIAR activos, apoyos pedagógicos definidos por asignatura y avances de seguimiento por periodo académico.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 18,
  },
  {
    code: 'ESTADO_CARTERA',
    name: 'Informe de Cartera y Pensiones en Mora',
    category: 'FINANZAS',
    moduleCode: 'finance',
    systemDescription:
      'Resumen de facturación, recaudos recibidos, saldos pendientes por edades de mora y paz y salvos por sede, grado y acudiente responsable de pago.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 19,
  },
  {
    code: 'HORARIOS_DOCENTES',
    name: 'Horarios Consolidados de Docentes y Grupos',
    category: 'ACADEMICO',
    moduleCode: 'schedules',
    systemDescription:
      'Genera la parrilla oficial de horarios semanales por grupo académico, docente y aula, verificando intensidad horaria frente a la malla curricular.',
    documentKind: null,
    targetTab: null,
    isImplemented: false,
    defaultVisible: true,
    sortOrder: 20,
  },
];

export const PERMISSION_CODES = [
  'school_config:read',
  'school_config:update',
  'modules:toggle',
  'access_policy:update',
  'templates:select',
  'signatures:manage',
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
  'lesson_plans:read',
  'lesson_plans:write',
  'lesson_plans:review',
  'lesson_plans:publish',
  'assessments:read',
  'assessments:manage',
  'assessments:take',
  'question_bank:manage',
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
  RECOVERY_WINDOW_CLOSED = 'RECOVERY_WINDOW_CLOSED',
  GRADE_PERIOD_CLOSED = 'GRADE_PERIOD_CLOSED',
  BEHAVIOR_MODULE_DISABLED = 'BEHAVIOR_MODULE_DISABLED',
  ATTENDANCE_CAPABILITY_DISABLED = 'ATTENDANCE_CAPABILITY_DISABLED',
  QUALITATIVE_LEVELS_DISABLED = 'QUALITATIVE_LEVELS_DISABLED',
  PIAR_ADJUSTMENTS_DISABLED = 'PIAR_ADJUSTMENTS_DISABLED',
  LESSON_PLANS_DISABLED = 'LESSON_PLANS_DISABLED',
  ONLINE_ASSESSMENTS_DISABLED = 'ONLINE_ASSESSMENTS_DISABLED',
  COMPONENT_OVERRIDE_NOT_ALLOWED = 'COMPONENT_OVERRIDE_NOT_ALLOWED',
  INVALID_COMPONENT_WEIGHTS = 'INVALID_COMPONENT_WEIGHTS',
  LESSON_PLAN_INVALID_STATE = 'LESSON_PLAN_INVALID_STATE',
  ANNUAL_EXAM_DISABLED = 'ANNUAL_EXAM_DISABLED',
  FORBIDDEN_STUDENT_SCOPE = 'FORBIDDEN_STUDENT_SCOPE',
  ASSESSMENT_NOT_AVAILABLE = 'ASSESSMENT_NOT_AVAILABLE',
  ASSESSMENT_ATTEMPTS_EXCEEDED = 'ASSESSMENT_ATTEMPTS_EXCEEDED',
  ASSESSMENT_TIME_EXPIRED = 'ASSESSMENT_TIME_EXPIRED',
  FORBIDDEN_CAMPUS_SCOPE = 'FORBIDDEN_CAMPUS_SCOPE',
  FORBIDDEN_COORDINATOR_SCOPE = 'FORBIDDEN_COORDINATOR_SCOPE',
  FORBIDDEN_FAMILY_SCOPE = 'FORBIDDEN_FAMILY_SCOPE',
  FORBIDDEN_SENSITIVE_RECORD = 'FORBIDDEN_SENSITIVE_RECORD',
  FORBIDDEN_CONFIDENTIAL_OBSERVER = 'FORBIDDEN_CONFIDENTIAL_OBSERVER',
  MODULE_DISABLED = 'MODULE_DISABLED',
  PUBLIC_REGISTRATION_DISABLED = 'PUBLIC_REGISTRATION_DISABLED',
  PUBLIC_ENROLLMENT_LOOKUP_DISABLED = 'PUBLIC_ENROLLMENT_LOOKUP_DISABLED',
  GROUP_CAPACITY_EXCEEDED = 'GROUP_CAPACITY_EXCEEDED',
  ENROLLMENT_NOT_ACTIVE_IN_PERIOD = 'ENROLLMENT_NOT_ACTIVE_IN_PERIOD',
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

export const PUBLIC_ADMISSIONS_QUOTA_MODES = [
  'HIDDEN',
  'STATUS_BADGE',
  'WAITLIST_CAP',
] as const;
export type PublicAdmissionsQuotaMode = (typeof PUBLIC_ADMISSIONS_QUOTA_MODES)[number];

export const PUBLIC_ADMISSIONS_QUOTA_MODE_LABELS: Record<PublicAdmissionsQuotaMode, string> = {
  HIDDEN: 'Oculto (no mostrar estado de cupos en línea)',
  STATUS_BADGE: 'Indicador orientativo (Disponible / Últimos cupos / Sin cupos)',
  WAITLIST_CAP: 'Control por cupo (Lista de espera o bloqueo en grados llenos)',
};

export const PUBLIC_ADMISSIONS_WINDOW_STATUSES = [
  'OPEN',
  'NOT_OPEN_YET',
  'CLOSED',
  'DISABLED',
] as const;
export type PublicAdmissionsWindowStatus = (typeof PUBLIC_ADMISSIONS_WINDOW_STATUSES)[number];

export const PUBLIC_OFFER_QUOTA_STATUSES = ['AVAILABLE', 'LOW', 'FULL'] as const;
export type PublicOfferQuotaStatus = (typeof PUBLIC_OFFER_QUOTA_STATUSES)[number];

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
  gradingProfile?: GradingProfileCode;
  allowAttendance?: boolean;
  allowBehaviorModule?: boolean;
  allowPiarAdjustments?: boolean;
  allowQualitativeLevels?: boolean;
  allowLessonPlans?: boolean;
  allowOnlineAssessments?: boolean;
  enrollmentProfile?: EnrollmentProfileCode;
}

export * from './certificates';
