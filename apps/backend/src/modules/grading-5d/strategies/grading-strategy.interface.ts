import type {
  AnnualPromotionStatusCode,
  GradingProfileCode,
} from '@cincod/shared-types';
import type {
  ActivityMath,
  ComponentBreakdownItem,
  EvaluationComponentMath,
  PerformanceLevelMath,
  ScaleMathConfig,
} from '../grading-5d.math';

export interface PartialAssessmentMath {
  id: string;
  weightPct: number | null;
}

export interface PeriodCalculationInput {
  scale: ScaleMathConfig;
  performanceLevels: PerformanceLevelMath[];
  partialAssessments?: PartialAssessmentMath[];
  components?: EvaluationComponentMath[];
  activities?: ActivityMath[];
  scoresByAssessmentId: Map<string, number>;
  directNumericScore?: number | null;
  recoveryScore?: number | null;
  absencesCount?: number;
  totalAttendanceSessions?: number;
}

export interface PeriodCalculationOutput {
  computedScore: number | null;
  recoveryScore: number | null;
  finalScore: number | null;
  isRecovered: boolean;
  performanceLevel: PerformanceLevelMath | null;
  absenceAlert: boolean;
  usedWeightedMode: boolean;
  componentBreakdown: ComponentBreakdownItem[];
}

export interface AnnualCalculationInput {
  scale: ScaleMathConfig;
  performanceLevels: PerformanceLevelMath[];
  periodEntries: Array<{
    periodWeightPct: number;
    finalPeriodScore: number;
    absencesCount?: number;
  }>;
  finalExamScore?: number | null;
  yearEndRecovery?: number | null;
}

export interface AnnualCalculationOutput {
  periodsWeightedScore: number;
  finalExamScore: number | null;
  yearEndRecovery: number | null;
  finalScore: number;
  performanceLevel: PerformanceLevelMath | null;
  totalAbsences: number;
  isPassed: boolean;
  promotionStatus: AnnualPromotionStatusCode;
  evaluatedWeightPct: number;
}

export interface IGradingStrategy {
  readonly profile: GradingProfileCode;
  calculatePeriodGrade(input: PeriodCalculationInput): PeriodCalculationOutput;
  calculateAnnualGrade(input: AnnualCalculationInput): AnnualCalculationOutput;
}
