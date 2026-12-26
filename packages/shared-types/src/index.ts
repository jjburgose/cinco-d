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
    code: 'CERTIFICADO_ESTUDIO',
    name: 'Certificado de Estudio (QR)',
    category: 'CERTIFICADOS',
    moduleCode: 'grades_5d',
    systemDescription:
      'Expide el certificado oficial que acredita la escolaridad activa o cursada del estudiante en un año y grado determinado, con firmas de Rectoría/Secretaría y código QR de verificación pública.',
    documentKind: 'CERTIFICADO_ESTUDIO',
    targetTab: 'CERTIFICATES',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 3,
  },
  {
    code: 'CERTIFICADO_NOTAS',
    name: 'Certificado de Calificaciones (QR)',
    category: 'CERTIFICADOS',
    moduleCode: 'grades_5d',
    systemDescription:
      'Genera el certificado oficial de notas definitivas por área y asignatura con intensidad horaria, escala de desempeño 5D y validación criptográfica SHA-256 + QR.',
    documentKind: 'CERTIFICADO_NOTAS',
    targetTab: 'CERTIFICATES',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 4,
  },
  {
    code: 'CERTIFICADO_MATRICULA',
    name: 'Constancia de Matrícula (QR)',
    category: 'CERTIFICADOS',
    moduleCode: null,
    systemDescription:
      'Constancia oficial que certifica que el estudiante se encuentra matriculado en la sede, jornada, grado y grupo del año lectivo seleccionado, apta para trámites de subsidios, EPS o cajas de compensación.',
    documentKind: 'CERTIFICADO_MATRICULA',
    targetTab: 'CERTIFICATES',
    isImplemented: true,
    defaultVisible: true,
    sortOrder: 5,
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
    sortOrder: 6,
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
  FORBIDDEN_COORDINATOR_SCOPE = 'FORBIDDEN_COORDINATOR_SCOPE',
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
