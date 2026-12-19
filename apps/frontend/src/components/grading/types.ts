export type RoundingModeType = 'HALF_UP' | 'TRUNCATE' | 'CEIL';
export type GradingModelType =
  | 'DIRECT_PERIOD_GRADE'
  | 'WEIGHTED_COMPONENTS'
  | 'ACHIEVEMENT_INDICATORS';
export type AcademicPeriodStatusType = 'UPCOMING' | 'OPEN' | 'CLOSED';
export type AttendanceStatusType = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

export interface PerformanceLevelItem {
  id: string;
  scaleConfigId: string;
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
  code: string;
  name: string;
  weightPct: number;
  sortOrder: number;
}

export interface GradingScaleItem {
  id: string;
  name: string;
  minScore: number;
  maxScore: number;
  passingScore: number;
  decimalPlaces: number;
  roundingMode: RoundingModeType;
  evaluationModel: GradingModelType;
  periodsCount: number;
  enablePeriodRecovery: boolean;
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
  name: string;
  weightPct: number;
  startsAt: string;
  endsAt: string;
  gradeEntryOpensAt: string;
  gradeEntryClosesAt: string;
  status: AcademicPeriodStatusType;
  closedAt: string | null;
  windowStatus: 'CLOSED' | 'UPCOMING' | 'WINDOW_OPEN' | 'WINDOW_UPCOMING' | 'WINDOW_EXPIRED';
  isTeacherWindowOpen: boolean;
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

export interface SimpleAcademicYear {
  id: string;
  yearCode: number;
  name: string;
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
  homeroomTeacherId?: string | null;
  academicYear: { id: string; yearCode: number; name: string };
  campus: { id: string; code: string; name: string };
  shift: { id: string; code: string; name: string; simatCode?: string | null };
  gradeLevel: { id: string; code: string; name: string; simatGradeCode?: string | null; sortOrder: number };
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
  evaluationComponent: {
    id: string;
    code: string;
    name: string;
    weightPct: number;
  } | null;
  title: string;
  description: string | null;
  weightPct: number;
  dueDate: string | null;
  _count?: { scores: number };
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
  componentBreakdown: Array<{
    componentId: string | null;
    code: string;
    name: string;
    weightPct: number;
    average: number | null;
    scoredCount: number;
    totalActivities: number;
  }>;
  computedNumericScore: number | null;
  grade: {
    id: string;
    numericScore: number;
    recoveryScore: number | null;
    finalPeriodScore: number;
    performanceLevelId: string | null;
    performanceLevel: {
      id: string;
      code: string;
      label: string;
      isPassing: boolean;
      badgeColorHex: string;
    } | null;
    absencesCount: number;
    teacherComments: string | null;
    isLocked: boolean;
    closedModifyReason: string | null;
    closedModifiedById: string | null;
    updatedAt: string;
  } | null;
  trackedAttendanceAbsences: number;
}

export interface GradebookSheetResponse {
  scale: GradingScaleItem;
  period: AcademicPeriodItem;
  group: SimpleGroup;
  subject: SimpleSubject;
  teacherAssignment: WorkspaceAssignment | null;
  indicators: AchievementIndicatorItem[];
  activities: GradeActivityItem[];
  permissions: {
    canEditNow: boolean;
    requiresClosedOverride: boolean;
    isClosedOrLocked: boolean;
    abacReason: string | null;
  };
  summary: {
    totalStudents: number;
    gradedCount: number;
    passingCount: number;
    failingCount: number;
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
  hasTeacherProfile?: boolean;
  canWriteDaily: boolean;
  years: SimpleAcademicYear[];
  periods: Array<{
    id: string;
    academicYearId: string;
    periodNumber: number;
    name: string;
    status: AcademicPeriodStatusType;
    startsAt: string;
    endsAt: string;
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
