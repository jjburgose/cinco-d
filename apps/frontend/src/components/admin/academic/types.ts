import type {
  AcademicYearStatusCode,
  EnrollmentOriginTypeCode,
  EnrollmentStatusCode,
  PublicAdmissionsWindowStatus,
  PublicOfferQuotaStatus,
  StudentConditionCode,
  TransferGradesStatusCode,
} from '@cincod/shared-types';
import type { PublicAdmissionsConfig } from '@cincod/shared-validation';

export interface EnrollmentStatusCatalogItem {
  id: number;
  code: EnrollmentStatusCode;
  description: string;
  certificateLabel: string;
  isActive: boolean;
  estado: 'Y' | 'N';
  occupiesSeat: boolean;
}

export interface AcademicYearItem {
  id: string;
  yearCode: number;
  name: string;
  startsAt: string;
  endsAt: string;
  status?: AcademicYearStatusCode;
  isCurrent: boolean;
  isClosed: boolean;
  _count?: {
    groups: number;
    enrollments: number;
    curriculumPlans: number;
    periods?: number;
  };
}

export type ReadinessItemStatus = 'READY' | 'WARNING' | 'MISSING' | 'OPTIONAL';

export type ReadinessCategoryKey =
  | 'INSTITUTION_BASE'
  | 'ACADEMIC_OFFER'
  | 'GRADING_SIEE'
  | 'ENROLLMENT_OPERATIONS';

export interface AcademicYearReadinessCheck {
  key: string;
  category: ReadinessCategoryKey;
  title: string;
  status: ReadinessItemStatus;
  required: boolean;
  metricLabel: string;
  summary: string;
  details: string[];
  progressPct?: number | null;
  actionLabel?: string;
  targetSection?: string;
  targetTab?: string;
}

export interface AcademicYearReadinessData {
  targetYear: {
    id: string;
    yearCode: number;
    name: string;
    status: AcademicYearStatusCode;
    startsAt: string;
    endsAt: string;
  } | null;
  hasInscriptionYear: boolean;
  currentYear: { id: string; yearCode: number; name: string } | null;
  inscriptionYear: { id: string; yearCode: number; name: string } | null;
  gradingProfile: string;
  gradingProfileName: string;
  admissionsEnabled: boolean;
  summary: {
    readinessPct: number;
    totalChecks: number;
    requiredChecks: number;
    readyCount: number;
    warningCount: number;
    missingCount: number;
    optionalCount: number;
    missingRequiredCount: number;
    canStartYear: boolean;
    statusLabel: string;
  };
  categories: Array<{
    key: ReadinessCategoryKey;
    title: string;
    subtitle: string;
    readyCount: number;
    warningCount: number;
    missingCount: number;
    optionalCount: number;
    totalCount: number;
  }>;
  checks: AcademicYearReadinessCheck[];
  generatedAt: string;
}

export interface ShiftItem {
  id: string;
  code: string;
  name: string;
  simatCode: string | null;
  startsTime: string | null;
  endsTime: string | null;
  isActive: boolean;
  _count?: { groups: number };
}

export interface GradeLevelItem {
  id: string;
  code: string;
  name: string;
  simatGradeCode: string | null;
  educationLevel: string;
  educationMode: 'TRADITIONAL' | 'CLEI' | 'FLEXIBLE_MODEL' | 'OTHER';
  mediaCharacter: 'ACADEMIC' | 'TECHNICAL' | 'NOT_APPLICABLE';
  specialtyCode: string | null;
  methodologyCode: string | null;
  sortOrder: number;
  isActive: boolean;
  _count?: { groups: number; curriculumPlans: number };
}

export interface GroupCatalogItem {
  id: string;
  code: string;
  name: string | null;
  sortOrder: number;
  isActive: boolean;
  _count?: { groups: number };
}

export interface TeacherProfileItem {
  id: string;
  userId: string;
  employeeCode: string | null;
  specialty: string | null;
  scalingGrade: string | null;
  isActive: boolean;
  totalWeeklyHours?: number;
  activeAssignmentsCount?: number;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
    status: string;
  };
  homeroomGroups?: Array<{
    id: string;
    code: string;
    name: string | null;
    gradeLevel?: { id: string; code: string; name: string; simatGradeCode?: string | null };
  }>;
}

export interface TeacherCandidateItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: Array<{ code: string; name: string }>;
}

export interface AcademicGroupItem {
  id: string;
  academicYearId: string;
  campusId: string;
  shiftId: string;
  gradeLevelId: string;
  code: string;
  name: string | null;
  homeroomTeacherId: string | null;
  maxCapacity: number;
  enrolledCount: number;
  inscribedCount?: number;
  matriculatedCount?: number;
  totalEnrollmentsCount?: number;
  canDelete?: boolean;
  deleteBlockReason?: string | null;
  availableSeats: number;
  occupancyPct: number;
  isActive: boolean;
  catalogActive?: boolean;
  isEffectivelyActive?: boolean;
  academicYear: { id: string; yearCode: number; name: string; isCurrent?: boolean; isClosed?: boolean };
  campus: { id: string; code: string; name: string; isMain?: boolean; isActive?: boolean };
  shift: { id: string; code: string; name: string; simatCode?: string | null; isActive?: boolean };
  gradeLevel: {
    id: string;
    code: string;
    name: string;
    simatGradeCode?: string | null;
    educationLevel?: string;
    educationMode?: string;
    sortOrder?: number;
    isActive?: boolean;
  };
  homeroomTeacher?: {
    id: string;
    user: { id: string; email: string; firstName: string; lastName: string };
  } | null;
  _count?: { teacherAssignments: number; enrollments?: number };
}

export interface OfferGradeStat {
  gradeLevelId: string;
  gradeCode: string;
  gradeName: string;
  simatGradeCode?: string | null;
  sortOrder: number;
  groupsCount: number;
  maxCapacity: number;
  enrolledCount: number;
  inscribedCount: number;
  availableSeats: number;
  occupancyPct: number;
}

export interface OfferGroupStat {
  id: string;
  code: string;
  name: string | null;
  academicYearId: string;
  campusId: string;
  campusName: string;
  shiftId: string;
  shiftName: string;
  gradeLevelId: string;
  gradeName: string;
  maxCapacity: number;
  enrolledCount: number;
  inscribedCount: number;
  availableSeats: number;
  occupancyPct: number;
  homeroomTeacherName: string | null;
}

export interface OfferStatsData {
  totals: {
    groupsCount: number;
    maxCapacity: number;
    enrolledCount: number;
    inscribedCount: number;
    availableSeats: number;
    occupancyPct: number;
  };
  byGrade: OfferGradeStat[];
  byGroup: OfferGroupStat[];
}

export interface AreaItem {
  id: string;
  code: string;
  name: string;
  isMandatory: boolean;
  sortOrder: number;
  _count?: { subjects: number };
}

export interface SubjectItem {
  id: string;
  areaId: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  area: { id: string; code: string; name: string; isMandatory?: boolean };
  _count?: { curriculumPlans: number; teacherAssignments: number };
}

export interface CurriculumPlanItem {
  id: string;
  academicYearId: string;
  gradeLevelId: string;
  subjectId: string;
  weeklyHours: number;
  areaWeightPct: number;
  isRequired: boolean;
  academicYear: { id: string; yearCode: number; name: string };
  gradeLevel: { id: string; code: string; name: string; simatGradeCode?: string | null; sortOrder?: number };
  subject: {
    id: string;
    code: string;
    name: string;
    area: { id: string; code: string; name: string; isMandatory?: boolean };
  };
}

export interface TeacherAssignmentItem {
  id: string;
  teacherId: string;
  academicGroupId: string;
  subjectId: string;
  weeklyHours: number;
  isActive: boolean;
  teacher: {
    id: string;
    user: { id: string; email: string; firstName: string; lastName: string };
  };
  academicGroup: {
    id: string;
    code: string;
    name: string | null;
    maxCapacity?: number;
    enrolledCount?: number;
    academicYear: { id: string; yearCode: number; name: string };
    campus: { id: string; code: string; name: string };
    shift: { id: string; code: string; name: string; simatCode?: string | null };
    gradeLevel: { id: string; code: string; name: string; simatGradeCode?: string | null; sortOrder?: number };
  };
  subject: {
    id: string;
    code: string;
    name: string;
    area: { id: string; code: string; name: string };
  };
}

export interface GuardianItem {
  id: string;
  userId: string | null;
  documentType: string;
  documentNumber: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  educationLevel: string | null;
  occupation: string | null;
  students?: Array<{
    id: string;
    relationship: string;
    isPrimaryGuardian: boolean;
    student: {
      id: string;
      studentCode: string;
      firstName: string;
      lastName: string;
      documentType: string;
      documentNumber: string;
    };
  }>;
}

export interface StudentGuardianLinkItem {
  id: string;
  studentId: string;
  guardianId: string;
  relationship: string;
  isPrimaryGuardian: boolean;
  isFinancialPayer: boolean;
  canPickUp: boolean;
  guardian: GuardianItem;
}

export interface SimatCompletenessInfo {
  simatInteroperability: boolean;
  percent: number;
  completedCount: number;
  totalCount: number;
  missingFields: string[];
}

export interface StudentItem {
  id: string;
  userId: string | null;
  studentCode: string;
  documentType: string;
  documentNumber: string;
  expDepartmentCode: string | null;
  expMunicipalityCode: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  secondLastName: string | null;
  fullName: string;
  birthDate: string;
  age: number;
  biologicalSex: string;
  birthCountryCode: string;
  birthDivipolaCode: string | null;
  residenceAddress: string | null;
  residenceDivipola: string | null;
  residenceZone: string | null;
  stratum: number | null;
  sisbenGroup: string | null;
  epsName: string | null;
  bloodType: string | null;
  ethnicGroup: string | null;
  indigenousReserve: string | null;
  disabilityType: string | null;
  exceptionalAbility: string | null;
  conflictVictim: boolean;
  hasPiar: boolean;
  simatCompleteness: SimatCompletenessInfo;
  guardians: StudentGuardianLinkItem[];
  enrollments?: Array<{
    id: string;
    enrollmentCode: string;
    status: string;
    academicYear: {
      id: string;
      yearCode: number;
      name: string;
      status?: AcademicYearStatusCode;
      isCurrent: boolean;
      isClosed?: boolean;
    };
    academicGroup: {
      id: string;
      code: string;
      name: string | null;
      campusId?: string;
      shiftId?: string;
      gradeLevelId?: string;
      campus: { id: string; code: string; name: string };
      gradeLevel: { id: string; code: string; name: string };
      shift: { id: string; code: string; name: string };
    };
  }>;
  suggestedOffer?: {
    sourceEnrollmentId: string;
    sourceYearCode: number;
    sourceStatus: string;
    campusId: string;
    shiftId: string;
    gradeLevelId: string | null;
    gradeName: string | null;
    isRepeating: boolean;
    isTerminalGrade: boolean;
  } | null;
}

export interface WithdrawalCauseItem {
  id: string;
  simpadeCode: string;
  category: string;
  name: string;
  description: string | null;
  isActive: boolean;
  _count?: { enrollments: number };
}

export interface SimpadeProfileSummary {
  id: string;
  housingType: string | null;
  hasInternet: boolean | null;
  hasComputerOrTablet: boolean | null;
  commuteMinutes: number | null;
  householdSize: number | null;
  priorAbsencesCount: number;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  riskScore: number;
  hasSensitiveNotes: boolean;
  updatedAt?: string;
}

export interface PrimaryGuardianSummary {
  id: string;
  documentType: string | null;
  documentNumber: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  relationship: string;
}

export interface EnrollmentItem {
  id: string;
  enrollmentCode: string;
  studentId: string;
  academicYearId: string;
  academicGroupId: string;
  status: EnrollmentStatusCode;
  originType?: EnrollmentOriginTypeCode;
  studentCondition?: StudentConditionCode;
  previousEnrollmentId?: string | null;
  previousEnrollment?: {
    id: string;
    enrollmentCode: string;
    status: EnrollmentStatusCode;
    academicYear: { id: string; yearCode: number; name: string };
    academicGroup: {
      id: string;
      code: string;
      name: string | null;
      gradeLevel: { id: string; code: string; name: string };
    };
  } | null;
  groupIsEffectivelyActive?: boolean;
  canFormalize?: boolean;
  formalizeBlockReason?: string | null;
  enrolledAt: string;
  withdrawnAt: string | null;
  withdrawalCauseId: string | null;
  withdrawalNotes: string | null;
  simatExternalId: string | null;
  isRepeating: boolean;
  isOverAge: boolean;
  receivesPae: boolean;
  usesSchoolTransport: boolean;
  previousInstitution: string | null;
  observations?: string | null;
  requirementsCategory?: string | null;
  isTransferStudent?: boolean;
  entryPeriodNumber?: number | null;
  transferGradesStatus?: TransferGradesStatusCode;
  pendingRequirementsCount?: number;
  hasPendingRequirements?: boolean;
  pendingRequirements?: Array<{ id: string; description: string; educationLevel: string }>;
  guardiansCount?: number;
  hasPrimaryGuardian?: boolean;
  missingGuardianWarning?: boolean;
  primaryGuardian?: PrimaryGuardianSummary | null;
  student: StudentItem;
  academicYear: {
    id: string;
    yearCode: number;
    name: string;
    status?: AcademicYearStatusCode;
    isCurrent: boolean;
    isClosed: boolean;
  };
  academicGroup: {
    id: string;
    code: string;
    name: string | null;
    maxCapacity: number;
    enrolledCount: number;
    isActive?: boolean;
    campus: { id: string; code: string; name: string; isActive?: boolean };
    shift: { id: string; code: string; name: string; simatCode?: string | null; isActive?: boolean };
    gradeLevel: {
      id: string;
      code: string;
      name: string;
      simatGradeCode?: string | null;
      sortOrder?: number;
      isActive?: boolean;
    };
  };
  withdrawalCause?: WithdrawalCauseItem | null;
  simpadeProfile?: SimpadeProfileSummary | null;
}

export interface BulkFormalizeResult {
  formalizedCount: number;
  skippedCount: number;
  formalizedIds: string[];
  skipped: Array<{
    id: string;
    enrollmentCode: string | null;
    studentName: string;
    reason: string;
  }>;
}

export interface ContinuityTargetGroupOption {
  id: string;
  code: string;
  name: string | null;
  label: string;
  campusId: string;
  campusName: string;
  shiftId: string;
  shiftName: string;
  gradeLevelId: string;
  gradeName: string;
  enrolledCount: number;
  maxCapacity: number;
}

export interface ContinuityCandidateItem {
  sourceEnrollmentId: string;
  sourceEnrollmentCode: string;
  sourceStatus: 'PROMOVIDO' | 'REPROBADO' | 'MATRICULADO';
  isPrePromotion?: boolean;
  originType: 'PROMOTION' | 'REPEAT';
  studentCondition: 'ANTIGUO';
  isRepeating: boolean;
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
    hasPrimaryGuardian: boolean;
    primaryGuardianName: string | null;
  };
  sourceGroup: {
    id: string;
    code: string;
    name: string | null;
    label: string;
    campusId: string;
    campusName: string;
    shiftId: string;
    shiftName: string;
    gradeLevelId: string;
    gradeName: string;
  };
  targetGrade: {
    id: string;
    code: string;
    name: string;
  } | null;
  suggestedTargetGroupId: string | null;
  isTerminalGrade: boolean;
  canRegister: boolean;
  blockReason: string | null;
}

export interface ContinuityCandidatesResponse {
  sourceYear: { id: string; yearCode: number; name: string };
  targetYear: { id: string; yearCode: number; name: string; isClosed: boolean };
  candidates: ContinuityCandidateItem[];
  targetGroupsByGrade: Record<string, ContinuityTargetGroupOption[]>;
  summary: {
    totalCandidates: number;
    promotedCount: number;
    repeatedCount: number;
    enrolledPrePromoCount?: number;
    readyCount: number;
    terminalCount: number;
    missingOfferCount: number;
  };
}

export interface YearEndCandidateItem {
  enrollmentId: string;
  enrollmentCode: string;
  currentStatus: EnrollmentStatusCode;
  student: {
    id: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
  academicGroup: {
    id: string;
    code: string;
    name: string | null;
    label: string;
    campusId: string;
    campusName: string;
    shiftId: string;
    shiftName: string;
    gradeLevelId: string;
    gradeName: string;
  };
  isTerminalGrade: boolean;
  nextGrade: { id: string; name: string } | null;
  gradeDataSource: 'FINAL' | 'PERIOD_PARTIAL' | 'NONE';
  finalSubjectsCount: number;
  periodGradesCount: number;
  failedSubjectsCount: number;
  failedAreasCount: number;
  averageScore: number | null;
  suggestedStatus: 'PROMOVIDO' | 'REPROBADO' | 'GRADUADO';
}

export interface YearEndCandidatesResponse {
  academicYear: {
    id: string;
    yearCode: number;
    name: string;
    status: AcademicYearStatusCode;
    isClosed: boolean;
    canApply: boolean;
  };
  scaleSummary: {
    name: string;
    passingScore: number;
    maxFailedAreasToPromote: number;
  };
  activePromotionStatuses: {
    PROMOVIDO: boolean;
    REPROBADO: boolean;
    GRADUADO: boolean;
  };
  candidates: YearEndCandidateItem[];
  summary: {
    total: number;
    enrolledCount: number;
    suggestedPromoted: number;
    suggestedRepeated: number;
    suggestedGraduated: number;
    withFinalGrades: number;
  };
}

export interface YearEndPromotionBatchResult {
  updatedCount: number;
  skippedCount: number;
  countsByStatus: Record<'PROMOVIDO' | 'REPROBADO' | 'GRADUADO', number>;
  updatedIds: string[];
  skipped: Array<{
    enrollmentId: string;
    studentName: string;
    reason: string;
  }>;
}

export interface ContinuityBatchResult {
  createdCount: number;
  skippedCount: number;
  createdIds: string[];
  skipped: Array<{
    sourceEnrollmentId: string;
    studentName: string;
    reason: string;
  }>;
}

export interface PublicAdmissionsWindowInfo {
  status: PublicAdmissionsWindowStatus;
  isOpen: boolean;
  opensAt: string | null;
  closesAt: string | null;
  reasonMessage: string | null;
}

export interface PublicAdmissionsConfigWorkspace {
  config: PublicAdmissionsConfig;
  window: PublicAdmissionsWindowInfo;
  allowPublicRegistration: boolean;
  publicRegistrationModuleEnabled: boolean;
  approvalMode: 'MANUAL_REVIEW' | 'EMAIL_OTP_AUTO';
  requireHabeasDataConsent?: boolean;
  habeasDataPolicyText?: string | null;
  allowedSelfRegisterRoles: string[];
  catalogs: {
    years: Array<{ id: string; yearCode: number; name: string; status: string; isCurrent: boolean }>;
    campuses: Array<{ id: string; code: string; name: string; isMain: boolean }>;
    shifts: Array<{ id: string; code: string; name: string; simatCode?: string | null }>;
    grades: Array<{
      id: string;
      code: string;
      name: string;
      simatGradeCode?: string | null;
      educationLevel: string;
      sortOrder: number;
    }>;
  };
}

export interface PublicOfferData {
  available: boolean;
  admissionsEnabled: boolean;
  admissionsConfig?: PublicAdmissionsConfig;
  window?: PublicAdmissionsWindowInfo;
  academicYears: Array<{
    id: string;
    yearCode: number;
    name: string;
    status?: AcademicYearStatusCode;
    isCurrent: boolean;
  }>;
  campuses: Array<{
    id: string;
    code: string;
    name: string;
    isMain: boolean;
    address: string | null;
    cityName: string | null;
  }>;
  shifts: Array<{
    id: string;
    code: string;
    name: string;
    simatCode?: string | null;
    startsTime: string | null;
    endsTime: string | null;
  }>;
  grades: Array<{
    id: string;
    code: string;
    name: string;
    simatGradeCode?: string | null;
    educationLevel: string;
    sortOrder: number;
  }>;
  offerCombinations: Array<{
    academicYearId: string;
    campusId: string;
    shiftId: string;
    gradeLevelId: string;
    quotaStatus?: PublicOfferQuotaStatus | null;
  }>;
}

export interface RegistrationReconciliationData {
  admissionsEnabled: boolean;
  extraInfo?: {
    radicadoCode: string | null;
    waitlisted: boolean;
    emailVerified: boolean;
    otpBypassed: boolean;
    previousSchoolName: string | null;
    previousGradeLabel: string | null;
    epsName: string | null;
    bloodType: string | null;
    needsEducationalSupport: boolean | null;
    educationalSupportNote: string | null;
  };
  studentCandidate: {
    documentType: string;
    documentNumber: string;
    firstName: string;
    middleName: string | null;
    lastName: string;
    secondLastName: string | null;
    birthDate: string | null;
    biologicalSex: string;
    residenceAddress: string | null;
    residenceZone: string | null;
  } | null;
  guardianCandidate: {
    documentType: string;
    documentNumber: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    relationship: string;
    isPrimaryGuardian: boolean;
  } | null;
  existingStudent: {
    id: string;
    studentCode: string;
    fullName: string;
    documentType: string;
    documentNumber: string;
    guardiansCount: number;
  } | null;
  existingGuardian: {
    id: string;
    fullName: string;
    documentType: string;
    documentNumber: string;
    currentContact: { address: string | null; phone: string | null; email: string | null };
    submittedContact: { address: string | null; phone: string | null; email: string | null };
    hasContactChanges: boolean;
  } | null;
  desiredOffer: {
    academicYearId: string | null;
    academicYearName: string | null;
    campusId: string | null;
    campusName: string | null;
    shiftId: string | null;
    shiftName: string | null;
    gradeLevelId: string | null;
    gradeLevelName: string | null;
  };
  matchingGroups: Array<{
    id: string;
    code: string;
    name: string | null;
    maxCapacity: number;
    enrolledCount: number;
  }>;
}

export interface AcademicSummaryData {
  currentYear: AcademicYearItem | null;
  counts: {
    years: number;
    campuses: number;
    shifts: number;
    grades: number;
    groups: number;
    totalGroupsAllYears: number;
    areas: number;
    subjects: number;
    teachers: number;
  };
  capacity: {
    totalCapacity: number;
    totalEnrolled: number;
    availableSeats: number;
    occupancyPct: number;
  };
}

export interface PromotionTargetGroupOption {
  id: string;
  code: string;
  name: string | null;
  label: string;
  campusId: string;
  campusName: string;
  shiftId: string;
  shiftName: string;
  gradeLevelId: string;
  gradeName: string;
  enrolledCount: number;
  maxCapacity: number;
}

export interface PromotionWorkspaceCandidate {
  enrollmentId: string;
  enrollmentCode: string;
  currentStatus: string;
  isAlreadyProcessed: boolean;
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
  sourceGroup: {
    id: string;
    code: string;
    name: string | null;
    label: string;
    campusId: string;
    campusName: string;
    shiftId: string;
    shiftName: string;
    gradeLevelId: string;
    gradeName: string;
  };
  isTerminalGrade: boolean;
  promotionTargetGrade: { id: string; code: string; name: string } | null;
  repeatTargetGrade: { id: string; code: string; name: string } | null;
  suggestedPromotionGroupId: string | null;
  suggestedRepeatGroupId: string | null;
  targetEnrollment: {
    id: string;
    enrollmentCode: string;
    status: string;
    academicGroupId: string;
    academicGroupLabel: string;
    gradeLevelId: string;
    gradeName: string;
  } | null;
  hasRequiredGrades: boolean;
  gradeBlockReason: string | null;
  gradeDataSource: 'INFORME_FINAL' | 'PROMEDIO_PERIODOS' | 'NONE';
  evaluatedSubjectsCount: number;
  evaluatedAreasCount: number;
  periodGradesCount: number;
  finalGradesCount: number;
  averageScore: number | null;
  failedSubjectsCount: number;
  failedSubjectNames: string[];
  failedAreasCount: number;
  failedAreaNames: string[];
  calculationReason: string;
  suggestedDecision: 'PROMOVIDO' | 'REPROBADO' | 'GRADUADO' | null;
  canProcess: boolean;
  processBlockReason: string | null;
}

export interface PromotionWorkspaceResponse {
  preconditions: {
    hasCurrentYear: boolean;
    hasInscriptionYear: boolean;
    hasTargetGroups: boolean;
    readyToExecute: boolean;
    missingReasons: string[];
  };
  sourceYear: { id: string; yearCode: number; name: string; status: string } | null;
  targetYear: { id: string; yearCode: number; name: string; status: string } | null;
  ruleConfig: {
    promotionRuleType: string;
    ruleLabel: string;
    ruleShortLabel: string;
    ruleDescription: string;
    ruleSource: 'PROMEDIO' | 'INFORME_FINAL';
    ruleUnit: 'ASIGNATURA' | 'AREA';
    usesThreshold: boolean;
    ruleSummaryText: string;
    failSubjectsThreshold: number;
    failAreasThreshold: number;
    requireGeneralAverage: boolean;
    passingScore: number;
    decimalPlaces: number;
    roundingMode: string;
    scaleName: string;
  };
  graduadoActive: boolean;
  sourceGroups: Array<{
    id: string;
    code: string;
    name: string | null;
    label: string;
    campusId: string;
    campusName: string;
    campusCode: string;
    shiftId: string;
    shiftName: string;
    shiftSimatCode: string | null;
    gradeLevelId: string;
    gradeName: string;
    gradeSimatCode: string | null;
    gradeSortOrder: number;
  }>;
  targetGroupsByGrade: Record<string, PromotionTargetGroupOption[]>;
  summary: {
    totalStudents: number;
    pendingCount: number;
    readyToProcessCount: number;
    suggestedPromotedCount: number;
    suggestedFailedCount: number;
    suggestedGraduatedCount: number;
    blockedNoGradesCount: number;
    alreadyProcessedCount: number;
  };
  candidates: PromotionWorkspaceCandidate[];
}

export interface PromotionExecuteBatchResult {
  processedCount: number;
  countsByDecision: Record<'PROMOVIDO' | 'REPROBADO' | 'GRADUADO', number>;
  targetInscriptionsCreated: number;
  targetInscriptionsUpdated: number;
  graduatedOrSkippedTargetCount: number;
  skippedCount: number;
  skipped: Array<{ enrollmentId: string; studentName: string; reason: string }>;
  notes: Array<{ enrollmentId: string; studentName: string; note: string }>;
}

export interface EnrollmentRequirementItem {
  id: string;
  educationLevel: string;
  educationLevelLabel: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
  showOnPublicPortal: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EnrollmentRequirementsChecklistResponse {
  enrollment: {
    id: string;
    enrollmentCode: string;
    status: string;
    observations: string;
    requirementsCategory: string | null;
    isReadOnly: boolean;
    academicYear: { id: string; yearCode: number; name: string; status: string; isClosed: boolean };
    studentName: string;
    studentDocument: string;
    gradeName: string;
    gradeEducationLevel: string;
    gradeEducationLevelLabel: string;
  };
  resolvedCategory: string;
  resolvedCategoryLabel: string;
  usedFallbackFromLevel: string | null;
  usedFallbackFromLevelLabel: string | null;
  availableCategories: Array<{
    code: string;
    label: string;
    shortLabel: string;
    count: number;
  }>;
  summary: {
    total: number;
    submittedCount: number;
    pendingCount: number;
  };
  items: Array<{
    requirementId: string;
    educationLevel: string;
    educationLevelLabel: string;
    description: string;
    sortOrder: number;
    isSubmitted: boolean;
    checkedAt: string | null;
  }>;
}
