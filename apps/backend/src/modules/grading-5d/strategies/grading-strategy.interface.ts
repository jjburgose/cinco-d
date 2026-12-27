import type {
  AnnualPromotionStatusCode,
  GradingProfileCode,
  LevelEvaluationModeCode,
  QualitativeScaleItem,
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

export interface LearningPerformanceMath {
  id: string;
  weightPct: number | null;
  isPiarAdapted?: boolean;
}

export interface EffectiveLevelConfigMath {
  educationLevel: string;
  evaluationMode: LevelEvaluationModeCode;
  showNumericScoreOnReport: boolean;
  allowPerformanceWeights: boolean;
  passingScoreOverride: number | null;
  qualitativeScale: QualitativeScaleItem[];
}

export interface PeriodCalculationInput {
  scale: ScaleMathConfig;
  performanceLevels: PerformanceLevelMath[];
  partialAssessments?: PartialAssessmentMath[];
  learningPerformances?: LearningPerformanceMath[];
  levelConfig?: EffectiveLevelConfigMath | null;
  components?: EvaluationComponentMath[];
  activities?: ActivityMath[];
  scoresByAssessmentId: Map<string, number>;
  qualitativeCodesByAssessmentId?: Map<string, string>;
  directNumericScore?: number | null;
  recoveryScore?: number | null;
  piarCustomPassingScore?: number | null;
  isPiarEvaluated?: boolean;
  absencesCount?: number;
  totalAttendanceSessions?: number;
}

export interface PeriodCalculationOutput {
  computedScore: number | null;
  recoveryScore: number | null;
  finalScore: number | null;
  isRecovered: boolean;
  performanceLevel: PerformanceLevelMath | null;
  isQualitative?: boolean;
  qualitativeCode?: string | null;
  qualitativeLabel?: string | null;
  isPiarEvaluated?: boolean;
  effectivePassingScore?: number;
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
