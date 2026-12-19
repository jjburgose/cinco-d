export interface AcademicYearItem {
  id: string;
  yearCode: number;
  name: string;
  startsAt: string;
  endsAt: string;
  isCurrent: boolean;
  isClosed: boolean;
  _count?: {
    groups: number;
    enrollments: number;
    curriculumPlans: number;
  };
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
  academicYear: { id: string; yearCode: number; name: string; isCurrent?: boolean; isClosed?: boolean };
  campus: { id: string; code: string; name: string; isMain?: boolean };
  shift: { id: string; code: string; name: string; simatCode?: string | null };
  gradeLevel: {
    id: string;
    code: string;
    name: string;
    simatGradeCode?: string | null;
    educationLevel?: string;
    educationMode?: string;
    sortOrder?: number;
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
    academicYear: { id: string; yearCode: number; name: string; isCurrent: boolean };
    academicGroup: {
      id: string;
      code: string;
      name: string | null;
      campus: { id: string; code: string; name: string };
      gradeLevel: { id: string; code: string; name: string };
      shift: { id: string; code: string; name: string };
    };
  }>;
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
  status: 'INSCRITO' | 'MATRICULADO' | 'RETIRADO' | 'GRADUADO' | 'PROMOVIDO';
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
  guardiansCount?: number;
  hasPrimaryGuardian?: boolean;
  missingGuardianWarning?: boolean;
  primaryGuardian?: PrimaryGuardianSummary | null;
  student: StudentItem;
  academicYear: { id: string; yearCode: number; name: string; isCurrent: boolean; isClosed: boolean };
  academicGroup: {
    id: string;
    code: string;
    name: string | null;
    maxCapacity: number;
    enrolledCount: number;
    campus: { id: string; code: string; name: string };
    shift: { id: string; code: string; name: string; simatCode?: string | null };
    gradeLevel: { id: string; code: string; name: string; simatGradeCode?: string | null; sortOrder?: number };
  };
  withdrawalCause?: WithdrawalCauseItem | null;
  simpadeProfile?: SimpadeProfileSummary | null;
}

export interface PublicOfferData {
  available: boolean;
  admissionsEnabled: boolean;
  academicYears: Array<{ id: string; yearCode: number; name: string; isCurrent: boolean }>;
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
  }>;
}

export interface RegistrationReconciliationData {
  admissionsEnabled: boolean;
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
