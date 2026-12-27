export type RoundingModeType = 'HALF_UP' | 'TRUNCATE' | 'CEIL' | 'NONE';
export type GradingProfileType = 'PARTIAL_SIMPLE' | 'PERFORMANCE_ONLY' | 'INTEGRAL_5D';
export type NationalPerformanceLevelType = 'SUPERIOR' | 'ALTO' | 'BASICO' | 'BAJO';
export type PeriodRecoveryRuleType = 'CAP_AT_MIN_PASSING' | 'REPLACE_IF_HIGHER' | 'AVERAGE';
export type LevelEvaluationModeType = 'NUMERIC' | 'QUALITATIVE' | 'MIXED';

export interface QualitativeScaleItemDto {
  nationalLevel: NationalPerformanceLevelType;
  code: string;
  shortCode: string;
  label: string;
  description?: string | null;
  colorHex: string;
  numericEquivalent: number;
  isPassing: boolean;
  sortOrder: number;
}

export interface SieeLevelConfigItem {
  id: string | null;
  scaleConfigId?: string;
  educationLevel: string;
  evaluationMode: LevelEvaluationModeType;
  effectiveEvaluationMode?: LevelEvaluationModeType;
  showNumericScoreOnReport: boolean;
  allowPerformanceWeights: boolean;
  passingScoreOverride: number | null;
  qualitativeScale: QualitativeScaleItemDto[];
  narrativeTemplate: string | null;
  isActive?: boolean;
  isConfigured?: boolean;
}

export interface LearningPerformanceItem {
  id: string;
  academicYearId: string;
  academicPeriodId: string;
  subjectId: string;
  gradeLevelId: string | null;
  teacherAssignmentId: string | null;
  scope: 'GRADE_BANK' | 'GROUP_ASSIGNMENT';
  code: string;
  title: string;
  description: string;
  dimension: string | null;
  weightPct: number | null;
  isPiarAdapted: boolean;
  piarNotes: string | null;
  sortOrder: number;
  isActive: boolean;
  scoresCount?: number;
}

export interface LearningPerformanceScoreItem {
  numericScore: number | null;
  qualitativeCode: string | null;
  qualitativeLabel: string | null;
  performanceLevelId: string | null;
  isPiarAdjusted: boolean;
  piarAdjustmentNote: string | null;
  observation: string | null;
}

export interface StudentPiarSubjectAdjustmentItem {
  id: string;
  hasReasonableAdjustment: boolean;
  adjustmentSummary: string;
  adaptedObjectives: string | null;
  evaluationAccommodations: string | null;
  customPassingScore: number | null;
  showPiarNoteOnReport: boolean;
  updatedAt: string;
}
export type GradingModelType =
  | 'DIRECT_PERIOD_GRADE'
  | 'WEIGHTED_COMPONENTS'
  | 'ACHIEVEMENT_INDICATORS';
export type AcademicPeriodStatusType = 'UPCOMING' | 'OPEN' | 'CLOSED';
export type AttendanceStatusType = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

export interface TenantGradingCapabilities {
  gradingProfile: GradingProfileType;
  allowAttendance: boolean;
  allowBehaviorModule: boolean;
  allowPiarAdjustments: boolean;
  allowQualitativeLevels: boolean;
  allowLessonPlans: boolean;
  allowOnlineAssessments?: boolean;
}

export interface PerformanceLevelItem {
  id: string;
  scaleConfigId: string;
  nationalLevel?: NationalPerformanceLevelType | null;
  code: string;
  label: string;
  minScore: number;
  maxScore: number;
  isPassing: boolean;
  badgeColorHex: string;
  sortOrder: number;
}

export interface EvaluationComponentItem {
  id: string;
  scaleConfigId: string;
  schemeId?: string | null;
  code: string;
  name: string;
  weightPct: number;
  isPeriodExam?: boolean;
  colorHex?: string | null;
  sortOrder: number;
}

export interface ComponentSchemeSummary {
  id: string;
  scaleConfigId: string;
  scopeType: 'GLOBAL' | 'LEVEL' | 'AREA' | 'SUBJECT' | 'TEACHING_LOAD';
  scopeKey: string;
  scopeLabel: string;
  educationLevel: string | null;
  areaId: string | null;
  subjectId: string | null;
  teacherAssignmentId: string | null;
  name: string;
  isActive: boolean;
  components: EvaluationComponentItem[];
  totalWeightPct: number;
  periodExamComponent: EvaluationComponentItem | null;
}

export interface EffectiveComponentsResolutionDto {
  effectiveScheme: ComponentSchemeSummary | null;
  inheritedFromScope: 'GLOBAL' | 'LEVEL' | 'AREA' | 'SUBJECT' | 'TEACHING_LOAD';
  inheritedFromLabel: string;
  isOverriddenAtTeachingLoad: boolean;
  canTeacherCustomize: boolean;
  components: EvaluationComponentItem[];
  periodExamComponent: EvaluationComponentItem | null;
  chain: Array<{
    scopeType: 'GLOBAL' | 'LEVEL' | 'AREA' | 'SUBJECT' | 'TEACHING_LOAD';
    scopeKey: string;
    label: string;
    configured: boolean;
    schemeId: string | null;
    schemeName: string | null;
    isEffective: boolean;
  }>;
}

export interface GradingScaleItem {
  id: string;
  academicYearId?: string | null;
  name: string;
  minScore: number;
  maxScore: number;
  passingScore: number;
  decimalPlaces: number;
  roundingMode: RoundingModeType;
  evaluationModel: GradingModelType;
  periodsCount: number;
  maxAbsencePercent: number;
  allowPartialWeights: boolean;
  allowTeacherComponentOverride?: boolean;
  annualExamMode?: 'DISABLED' | 'WEIGHTED_ANNUAL' | 'RECOVERY_ONLY';
  annualExamWeightPct?: number;
  enableBehaviorGrading: boolean;
  enablePeriodRecovery: boolean;
  periodRecoveryRule: PeriodRecoveryRuleType;
  showRecoveryBadgeOnReport: boolean;
  enableYearEndRecovery: boolean;
  maxFailedAreasToPromote: number;
  isActive: boolean;
  performanceLevels: PerformanceLevelItem[];
  evaluationComponents: EvaluationComponentItem[];
  componentsTotalWeightPct: number;
}

export interface AcademicPeriodItem {
  id: string;
  academicYearId: string;
  periodNumber: number;
  code?: string | null;
  name: string;
  weightPct: number;
  startsAt: string;
  endsAt: string;
  gradeEntryOpensAt: string;
  gradeEntryClosesAt: string;
  recoveryOpensAt?: string | null;
  recoveryClosesAt?: string | null;
  status: AcademicPeriodStatusType;
  closedAt: string | null;
  windowStatus: 'CLOSED' | 'UPCOMING' | 'WINDOW_OPEN' | 'WINDOW_UPCOMING' | 'WINDOW_EXPIRED';
  isTeacherWindowOpen: boolean;
  recoveryWindowStatus?: 'CLOSED' | 'UPCOMING' | 'WINDOW_OPEN' | 'WINDOW_UPCOMING' | 'WINDOW_EXPIRED';
  isRecoveryWindowOpen?: boolean;
  academicYear?: {
    id: string;
    yearCode: number;
    name: string;
    isCurrent: boolean;
    isClosed: boolean;
  };
  counts?: {
    indicators: number;
    activities: number;
    periodGrades: number;
    attendance: number;
  };
}

export interface SieeConfigResponse {
  gradingProfile: GradingProfileType;
  capabilities: TenantGradingCapabilities;
  academicYear: SimpleAcademicYear | null;
  scale: GradingScaleItem | null;
  levelConfigs?: SieeLevelConfigItem[];
  rangeValidation: { valid: boolean; errors: string[] };
  periods: AcademicPeriodItem[];
  totalPeriodsWeightPct: number;
}

export interface SimpleAcademicYear {
  id: string;
  yearCode: number;
  name: string;
  status?: 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO';
  startsAt?: string;
  endsAt?: string;
  isCurrent: boolean;
  isClosed: boolean;
}

export interface SimpleGroup {
  id: string;
  academicYearId: string;
  code: string;
  name: string | null;
  isActive?: boolean;
  catalogActive?: boolean;
  homeroomTeacherId?: string | null;
  academicYear: { id: string; yearCode: number; name: string };
  campus: { id: string; code: string; name: string; isMain?: boolean; isActive?: boolean };
  shift: { id: string; code: string; name: string; simatCode?: string | null; isActive?: boolean };
  gradeLevel: {
    id: string;
    code: string;
    name: string;
    educationLevel?: string;
    simatGradeCode?: string | null;
    sortOrder: number;
    isActive?: boolean;
  };
}

export interface SimpleSubject {
  id: string;
  code: string;
  name: string;
  area: { id: string; code: string; name: string };
}

export interface WorkspaceAssignment {
  id: string;
  teacherId?: string;
  academicGroupId: string;
  subjectId: string;
  weeklyHours: number;
  academicGroup: SimpleGroup;
  subject: SimpleSubject;
  teacher?: {
    id: string;
    user: { id: string; firstName: string; lastName: string; email: string };
  };
}

export interface GradingWorkspaceResponse {
  mode: 'MANAGER' | 'READER' | 'TEACHER';
  gradingProfile?: GradingProfileType;
  capabilities?: TenantGradingCapabilities;
  periodClosingAlertDays?: number;
  defaultRecoveryWindowDays?: number;
  hasTeacherProfile?: boolean;
  canManageConfig: boolean;
  canManagePeriods: boolean;
  canModifyClosed: boolean;
  activeScale: GradingScaleItem;
  years: SimpleAcademicYear[];
  periods: AcademicPeriodItem[];
  groups: SimpleGroup[];
  homeroomGroups: SimpleGroup[];
  subjects: SimpleSubject[];
  assignments: WorkspaceAssignment[];
}

export interface AchievementIndicatorItem {
  id: string;
  academicPeriodId: string;
  subjectId: string;
  code: string;
  description: string;
  academicPeriod?: { id: string; periodNumber: number; name: string; status: string };
  subject?: { id: string; code: string; name: string; area?: { name: string } };
}

export interface GradeActivityItem {
  id: string;
  teacherAssignmentId: string;
  academicPeriodId: string;
  evaluationComponentId: string | null;
  activityKind?: 'PARTIAL' | 'COMPONENT_ACTIVITY';
  activityCategory?:
    | 'TAREA'
    | 'TRABAJO_CLASE'
    | 'EXPOSICION_PROYECTO'
    | 'QUIZ_EVALUACION'
    | 'EVALUACION_PERIODO'
    | 'NIVELACION';
  deliveryMode?: 'PRESENCIAL_FISICA' | 'ENTREGA_DIGITAL' | 'EVALUACION_EN_LINEA';
  orderIndex?: number;
  evaluationComponent: {
    id: string;
    code: string;
    name: string;
    weightPct: number;
    isPeriodExam?: boolean;
    colorHex?: string | null;
  } | null;
  title: string;
  description: string | null;
  evaluationCriteria?: string | null;
  piarAdaptationNote?: string | null;
  externalResourceUrl?: string | null;
  attachmentFile?: {
    id: string;
    originalFilename: string;
    detectedMime: string;
    sizeBytes: number;
  } | null;
  weightPct: number | null;
  availableFrom?: string | null;
  dueDate: string | null;
  allowLateSubmission?: boolean;
  isVisibleToStudents?: boolean;
  isPeriodExam?: boolean;
  lessonPlanActivityId?: string | null;
  linkedPerformanceIds?: string[];
  submissionsCount?: number;
  scoresCount?: number;
  onlineAssessment?: {
    id: string;
    status: 'DRAFT' | 'PUBLISHED' | 'CLOSED';
    timeLimitMinutes: number | null;
    maxAttempts: number;
    totalPoints: number;
    questionsCount: number;
    attemptsCount: number;
  } | null;
  _count?: { scores: number };
}

export interface BehaviorGradeItem {
  id: string;
  numericScore: number | null;
  performanceLevelId: string | null;
  performanceLevel: {
    id: string;
    nationalLevel?: NationalPerformanceLevelType | null;
    code: string;
    label: string;
    isPassing: boolean;
    badgeColorHex: string;
  } | null;
  observation: string | null;
  updatedAt: string;
}

export interface GradebookRowItem {
  enrollmentId: string;
  enrollmentCode: string;
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    firstName: string;
    lastName: string;
    hasPiar: boolean;
    fullName: string;
  };
  activityScores: Record<string, { score: number; observations: string | null }>;
  performanceScores?: Record<string, LearningPerformanceScoreItem>;
  piarAdjustment?: StudentPiarSubjectAdjustmentItem | null;
  componentBreakdown: Array<{
    componentId: string | null;
    code: string;
    name: string;
    weightPct: number;
    average: number | null;
    scoredCount: number;
    totalActivities: number;
  }>;
  performanceBreakdown?: Array<{
    learningPerformanceId: string;
    average: number | null;
    scoredActivitiesCount: number;
    totalLinkedActivities: number;
  }>;
  computedNumericScore: number | null;
  grade: {
    id: string;
    numericScore: number;
    recoveryScore: number | null;
    recoveryDate?: string | null;
    recoveryObservation?: string | null;
    isRecovered?: boolean;
    finalPeriodScore: number;
    performanceLevelId: string | null;
    isQualitative?: boolean;
    qualitativeCode?: string | null;
    qualitativeLabel?: string | null;
    isPiarEvaluated?: boolean;
    performanceLevel: {
      id: string;
      nationalLevel?: NationalPerformanceLevelType | null;
      code: string;
      label: string;
      isPassing: boolean;
      badgeColorHex: string;
    } | null;
    absencesCount: number;
    absenceAlert?: boolean;
    teacherComments: string | null;
    isLocked: boolean;
    closedModifyReason: string | null;
    closedModifiedById: string | null;
    updatedAt: string;
  } | null;
  behaviorGrade?: BehaviorGradeItem | null;
  trackedAttendanceAbsences: number;
  trackedAttendanceSessions?: number;
  absenceAlert?: boolean;
}

export interface GradebookSheetResponse {
  gradingProfile?: GradingProfileType;
  capabilities?: TenantGradingCapabilities;
  scale: GradingScaleItem;
  componentCascade?: EffectiveComponentsResolutionDto | null;
  levelConfig?: SieeLevelConfigItem | null;
  performanceWeightsSummary?: {
    allowPerformanceWeights: boolean;
    totalWeightPct: number;
    isWeightedActive: boolean;
  } | null;
  learningPerformances?: LearningPerformanceItem[];
  period: AcademicPeriodItem;
  group: SimpleGroup;
  subject: SimpleSubject;
  teacherAssignment: WorkspaceAssignment | null;
  indicators: AchievementIndicatorItem[];
  partialWeightsSummary?: {
    allowPartialWeights: boolean;
    totalWeightPct: number;
    isWeightedActive: boolean;
  };
  activities: GradeActivityItem[];
  permissions: {
    canEditNow: boolean;
    canEditRecoveryNow?: boolean;
    requiresClosedOverride: boolean;
    isClosedOrLocked: boolean;
    abacReason: string | null;
    recoveryAbacReason?: string | null;
  };
  summary: {
    totalStudents: number;
    gradedCount: number;
    passingCount: number;
    failingCount: number;
    recoveredCount?: number;
    absenceAlertCount?: number;
    averageScore: number | null;
  };
  rows: GradebookRowItem[];
}

export interface ConsolidatedResponse {
  scale: GradingScaleItem;
  group: SimpleGroup;
  periods: AcademicPeriodItem[];
  subjects: Array<{
    id: string;
    code: string;
    name: string;
    areaId: string;
    areaCode: string;
    areaName: string;
    areaWeightPct: number;
  }>;
  rows: Array<{
    enrollmentId: string;
    enrollmentCode: string;
    student: {
      id: string;
      studentCode: string;
      documentType: string;
      documentNumber: string;
      fullName: string;
    };
    subjects: Array<{
      subjectId: string;
      subjectCode: string;
      subjectName: string;
      areaId: string;
      areaName: string;
      areaWeightPct: number;
      periodScores: Record<string, number | null>;
      accumulatedScore: number | null;
      finalExamScore?: number | null;
      finalExamObservation?: string | null;
      yearEndRecovery: number | null;
      finalScore: number | null;
      isPassed: boolean | null;
      performanceLevel: {
        code: string;
        label: string;
        badgeColorHex: string;
      } | null;
    }>;
    areas: Array<{
      areaId: string;
      areaName: string;
      areaScore: number;
      isPassed: boolean;
    }>;
    generalAverage: number | null;
    failedAreasCount: number;
    promotionStatus: 'SIN_NOTAS' | 'PROMOVIBLE' | 'EN_RIESGO_NIVELACION' | 'NO_PROMOVIBLE';
  }>;
}

export interface AttendanceWorkspaceResponse {
  mode: 'MANAGER' | 'READER' | 'TEACHER';
  periodClosingAlertDays?: number;
  hasTeacherProfile?: boolean;
  canWriteDaily: boolean;
  years: SimpleAcademicYear[];
  periods: Array<{
    id: string;
    academicYearId: string;
    periodNumber: number;
    code?: string | null;
    name: string;
    weightPct?: number;
    status: AcademicPeriodStatusType;
    startsAt: string;
    endsAt: string;
    gradeEntryOpensAt?: string;
    gradeEntryClosesAt?: string;
    recoveryOpensAt?: string | null;
    recoveryClosesAt?: string | null;
    closedAt?: string | null;
  }>;
  groups: SimpleGroup[];
  homeroomGroupIds: string[];
  subjects: SimpleSubject[];
  assignments: Array<{
    id: string;
    academicGroupId: string;
    subjectId: string;
    subject: { id: string; code: string; name: string };
  }>;
}

export interface AttendanceSheetResponse {
  group: SimpleGroup;
  period: { id: string; periodNumber: number; name: string; status: AcademicPeriodStatusType };
  subject: { id: string; code: string; name: string } | null;
  attendanceDate: string;
  canWriteNow: boolean;
  writeBlockedReason: string | null;
  summary: {
    totalStudents: number;
    recordedCount: number;
    presentCount: number;
    absentCount: number;
    lateCount: number;
    excusedCount: number;
  };
  rows: Array<{
    enrollmentId: string;
    enrollmentCode: string;
    student: {
      id: string;
      studentCode: string;
      documentType: string;
      documentNumber: string;
      fullName: string;
    };
    recordId: string | null;
    status: AttendanceStatusType | null;
    excuseNote: string | null;
    excuseFileId: string | null;
    periodStats: {
      PRESENT: number;
      ABSENT: number;
      LATE: number;
      EXCUSED: number;
    };
  }>;
}

export interface AttendanceRecordHistoryItem {
  id: string;
  attendanceDate: string;
  status: AttendanceStatusType;
  excuseNote: string | null;
  excuseFileId: string | null;
  enrollmentId: string;
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
  academicGroup: {
    id: string;
    code: string;
    name: string;
    gradeLevel: { name: string };
    campus: { name: string };
  };
  academicPeriod: { id: string; periodNumber: number; name: string };
  subject: { id: string; code: string; name: string } | null;
}

export interface AttendanceSummaryResponse {
  group: SimpleGroup;
  kpis: {
    totalStudents: number;
    totalRecords: number;
    overallAttendancePct: number;
    totalAbsences: number;
    totalLates: number;
    criticalStudentsCount: number;
    watchStudentsCount: number;
  };
  students: Array<{
    enrollmentId: string;
    enrollmentCode: string;
    student: {
      id: string;
      studentCode: string;
      documentType: string;
      documentNumber: string;
      fullName: string;
    };
    totalSessions: number;
    presentCount: number;
    absentCount: number;
    lateCount: number;
    excusedCount: number;
    attendanceRatePct: number;
    alertLevel: 'NORMAL' | 'WATCH' | 'CRITICAL';
  }>;
}
