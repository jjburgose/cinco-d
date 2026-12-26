import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type PeriodRecoveryRuleCode } from '@cincod/shared-types';
import { DomainException } from '../../core/exceptions/domain.exception';
import {
  clampScore,
  resolvePerformanceLevel,
  roundScore,
  type PerformanceLevelMath,
  type ScaleMathConfig,
} from './grading-5d.math';

export interface PeriodRecoveryApplyInput {
  computedScore: number;
  recoveryScore: number | null;
  scale: ScaleMathConfig;
  performanceLevels: PerformanceLevelMath[];
}

export interface PeriodRecoveryApplyResult {
  computedScore: number;
  recoveryScore: number | null;
  finalScore: number;
  isRecovered: boolean;
  performanceLevel: PerformanceLevelMath | null;
}

/**
 * Servicio puro transversal de Nivelaciones / Recuperaciones de Periodo (Fases 5A, 5B y 5C).
 * - Valida elegibilidad (solo estudiantes reprobados: computedScore < passingScore).
 * - Aplica la regla institucional (`CAP_AT_MIN_PASSING`, `REPLACE_IF_HIGHER`, `AVERAGE`)
 *   garantizando que la nivelación NUNCA perjudique la nota computada original.
 * - Recalcula el nivel de desempeño correspondiente de la Escala Nacional.
 */
@Injectable()
export class PeriodRecoveryService {
  apply(input: PeriodRecoveryApplyInput): PeriodRecoveryApplyResult {
    const { scale, performanceLevels } = input;
    const roundedComputed = roundScore(
      clampScore(input.computedScore, scale.minScore, scale.maxScore),
      scale.decimalPlaces,
      scale.roundingMode,
    );

    // Limpiar nivelación: restaura nota computada original
    if (input.recoveryScore === null || input.recoveryScore === undefined) {
      return {
        computedScore: roundedComputed,
        recoveryScore: null,
        finalScore: roundedComputed,
        isRecovered: false,
        performanceLevel: resolvePerformanceLevel(roundedComputed, performanceLevels),
      };
    }

    if (!scale.enablePeriodRecovery) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Las nivelaciones/recuperaciones de periodo están deshabilitadas en la configuración SIEE vigente.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (
      input.recoveryScore < scale.minScore - 1e-6 ||
      input.recoveryScore > scale.maxScore + 1e-6
    ) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La nota de nivelación (${input.recoveryScore}) debe estar dentro de la escala [${scale.minScore} – ${scale.maxScore}].`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'recoveryScore',
            message: `Debe estar entre ${scale.minScore} y ${scale.maxScore}.`,
          },
        ],
      );
    }

    if (roundedComputed >= scale.passingScore - 1e-6) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El estudiante ya aprobó el periodo con ${roundedComputed} (mínima aprobatoria: ${scale.passingScore}). Solo los estudiantes reprobados son elegibles para nivelación.`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'recoveryScore',
            message: 'Solo aplica para estudiantes con desempeño reprobatorio.',
          },
        ],
      );
    }

    const roundedRecovery = roundScore(
      clampScore(input.recoveryScore, scale.minScore, scale.maxScore),
      scale.decimalPlaces,
      scale.roundingMode,
    );

    const rule: PeriodRecoveryRuleCode = scale.periodRecoveryRule ?? 'CAP_AT_MIN_PASSING';
    let candidateScore: number;

    if (rule === 'REPLACE_IF_HIGHER') {
      candidateScore = roundedRecovery;
    } else if (rule === 'AVERAGE') {
      const avg = (roundedComputed + roundedRecovery) / 2;
      candidateScore = roundScore(
        clampScore(avg, scale.minScore, scale.maxScore),
        scale.decimalPlaces,
        scale.roundingMode,
      );
    } else {
      // CAP_AT_MIN_PASSING
      candidateScore =
        roundedRecovery >= scale.passingScore - 1e-6 ? scale.passingScore : roundedRecovery;
    }

    // Garantía inmutable: nunca perjudicar la nota original del estudiante
    const finalScore = Math.max(roundedComputed, candidateScore);
    const isRecovered = finalScore > roundedComputed + 1e-6;

    return {
      computedScore: roundedComputed,
      recoveryScore: roundedRecovery,
      finalScore,
      isRecovered,
      performanceLevel: resolvePerformanceLevel(finalScore, performanceLevels),
    };
  }
}
