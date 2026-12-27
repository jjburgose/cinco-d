import type {
  AssessmentAttemptGradingRuleCode,
  AssessmentScoreConversionModeCode,
  QuestionTypeCode,
} from '@cincod/shared-types';
import type { QuestionConfigJson } from '@cincod/shared-validation';
import { clampScore, roundScore, type RoundingModeValue } from '../grading-5d/grading-5d.math';

export interface GradeQuestionResult {
  autoGraded: boolean;
  isCorrect: boolean | null;
  earnedPoints: number | null;
  maxPoints: number;
  correctReference?: unknown;
}

export interface ScaleConversionConfig {
  minScore: number;
  maxScore: number;
  decimalPlaces: number;
  roundingMode: RoundingModeValue;
}

export function normalizeShortAnswerText(
  value: string,
  options?: { ignoreAccents?: boolean; caseSensitive?: boolean },
): string {
  let out = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (options?.ignoreAccents !== false) {
    out = out.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  if (!options?.caseSensitive) {
    out = out.toLowerCase();
  }
  return out;
}

/**
 * Analiza una oración con espacios entre corchetes, por ejemplo:
 * "El agua hierve a [100|cien] grados [Celsius]."
 * Retorna los segmentos de texto y las respuestas aceptadas por cada blanco.
 */
export function parseFillBlanksTemplate(templateText: string): {
  segments: string[];
  blanks: Array<{ index: number; acceptedAnswers: string[] }>;
} {
  const segments: string[] = [];
  const blanks: Array<{ index: number; acceptedAnswers: string[] }> = [];
  const regex = /\[([^\[\]]+)\]/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let blankIdx = 0;

  while ((match = regex.exec(templateText)) !== null) {
    segments.push(templateText.slice(lastIndex, match.index));
    const rawAnswers = match[1]
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    blanks.push({
      index: blankIdx,
      acceptedAnswers: rawAnswers.length > 0 ? rawAnswers : [match[1].trim()],
    });
    blankIdx += 1;
    lastIndex = regex.lastIndex;
  }
  segments.push(templateText.slice(lastIndex));

  return { segments, blanks };
}

/**
 * Califica una respuesta individual del estudiante de forma 100% determinista en servidor.
 */
export function gradeSingleQuestion(
  questionType: QuestionTypeCode,
  rawConfig: unknown,
  rawAnswerPayload: unknown,
  maxPoints: number,
): GradeQuestionResult {
  const config = (rawConfig && typeof rawConfig === 'object' ? rawConfig : {}) as QuestionConfigJson;
  const answer = (
    rawAnswerPayload && typeof rawAnswerPayload === 'object' ? rawAnswerPayload : {}
  ) as Record<string, unknown>;
  const safeMax = Math.max(0, Number.isFinite(maxPoints) ? maxPoints : 0);

  if (questionType === 'OPEN_ESSAY') {
    return {
      autoGraded: false,
      isCorrect: null,
      earnedPoints: null,
      maxPoints: safeMax,
    };
  }

  if (questionType === 'MULTIPLE_CHOICE_SINGLE') {
    const opts = config.options ?? [];
    const correctOpt = opts.find((o) => o.isCorrect);
    const selectedId = typeof answer.selectedOptionId === 'string' ? answer.selectedOptionId : '';
    const isCorrect = Boolean(correctOpt && selectedId === correctOpt.id);
    return {
      autoGraded: true,
      isCorrect,
      earnedPoints: isCorrect ? safeMax : 0,
      maxPoints: safeMax,
      correctReference: correctOpt ? { optionId: correctOpt.id, text: correctOpt.text } : null,
    };
  }

  if (questionType === 'MULTIPLE_CHOICE_MULTI') {
    const opts = config.options ?? [];
    const correctIds = new Set(opts.filter((o) => o.isCorrect).map((o) => o.id));
    const selectedRaw = Array.isArray(answer.selectedOptionIds) ? answer.selectedOptionIds : [];
    const selectedIds = new Set(selectedRaw.filter((v): v is string => typeof v === 'string'));

    if (correctIds.size === 0) {
      return { autoGraded: true, isCorrect: false, earnedPoints: 0, maxPoints: safeMax };
    }

    let hits = 0;
    let wrong = 0;
    for (const id of selectedIds) {
      if (correctIds.has(id)) hits += 1;
      else wrong += 1;
    }

    const ratio = Math.max(0, Math.min(1, (hits - wrong) / correctIds.size));
    const earned = Number((ratio * safeMax).toFixed(2));
    const isExact = hits === correctIds.size && wrong === 0;
    return {
      autoGraded: true,
      isCorrect: isExact,
      earnedPoints: earned,
      maxPoints: safeMax,
      correctReference: {
        optionIds: Array.from(correctIds),
        texts: opts.filter((o) => o.isCorrect).map((o) => o.text),
      },
    };
  }

  if (questionType === 'TRUE_FALSE') {
    const expected = Boolean(config.correctBoolean);
    const provided =
      typeof answer.value === 'boolean'
        ? answer.value
        : answer.value === 'true'
          ? true
          : answer.value === 'false'
            ? false
            : null;
    const isCorrect = provided !== null && provided === expected;
    return {
      autoGraded: true,
      isCorrect,
      earnedPoints: isCorrect ? safeMax : 0,
      maxPoints: safeMax,
      correctReference: { correctBoolean: expected },
    };
  }

  if (questionType === 'SHORT_ANSWER') {
    const accepted = config.acceptedAnswers ?? [];
    const providedRaw = typeof answer.text === 'string' ? answer.text : '';
    const normProvided = normalizeShortAnswerText(providedRaw, {
      ignoreAccents: config.ignoreAccents !== false,
      caseSensitive: Boolean(config.caseSensitive),
    });
    const isCorrect =
      normProvided.length > 0 &&
      accepted.some(
        (acc) =>
          normalizeShortAnswerText(acc, {
            ignoreAccents: config.ignoreAccents !== false,
            caseSensitive: Boolean(config.caseSensitive),
          }) === normProvided,
      );
    return {
      autoGraded: true,
      isCorrect,
      earnedPoints: isCorrect ? safeMax : 0,
      maxPoints: safeMax,
      correctReference: { acceptedAnswers: accepted },
    };
  }

  if (questionType === 'MATCHING') {
    const pairs = config.pairs ?? [];
    if (pairs.length === 0) {
      return { autoGraded: true, isCorrect: false, earnedPoints: 0, maxPoints: safeMax };
    }
    const rawMatches =
      (answer.matches && typeof answer.matches === 'object' && !Array.isArray(answer.matches)
        ? answer.matches
        : answer.pairs && typeof answer.pairs === 'object' && !Array.isArray(answer.pairs)
          ? answer.pairs
          : {}) as Record<string, string>;
    const matches = rawMatches;
    let hits = 0;
    for (const pair of pairs) {
      const selectedRight = typeof matches[pair.id] === 'string' ? matches[pair.id].trim() : '';
      if (selectedRight === pair.rightText.trim()) {
        hits += 1;
      }
    }
    const ratio = hits / pairs.length;
    const earned = Number((ratio * safeMax).toFixed(2));
    return {
      autoGraded: true,
      isCorrect: hits === pairs.length,
      earnedPoints: earned,
      maxPoints: safeMax,
      correctReference: {
        pairs: pairs.map((p) => ({ id: p.id, leftText: p.leftText, rightText: p.rightText })),
      },
    };
  }

  if (questionType === 'FILL_BLANKS') {
    const parsed = config.templateText
      ? parseFillBlanksTemplate(config.templateText)
      : { segments: [], blanks: config.blanks ?? [] };
    const blanks = parsed.blanks.length > 0 ? parsed.blanks : config.blanks ?? [];
    if (blanks.length === 0) {
      return { autoGraded: true, isCorrect: false, earnedPoints: 0, maxPoints: safeMax };
    }
    const valuesRaw = Array.isArray(answer.values)
      ? answer.values
      : Array.isArray(answer.blanks)
        ? answer.blanks
        : [];
    let hits = 0;
    for (let i = 0; i < blanks.length; i += 1) {
      const blank = blanks[i];
      const provided = typeof valuesRaw[i] === 'string' ? valuesRaw[i] : '';
      const normProvided = normalizeShortAnswerText(provided, {
        ignoreAccents: config.ignoreAccents !== false,
        caseSensitive: Boolean(config.caseSensitive),
      });
      if (
        normProvided.length > 0 &&
        blank.acceptedAnswers.some(
          (acc) =>
            normalizeShortAnswerText(acc, {
              ignoreAccents: config.ignoreAccents !== false,
              caseSensitive: Boolean(config.caseSensitive),
            }) === normProvided,
        )
      ) {
        hits += 1;
      }
    }
    const ratio = hits / blanks.length;
    const earned = Number((ratio * safeMax).toFixed(2));
    return {
      autoGraded: true,
      isCorrect: hits === blanks.length,
      earnedPoints: earned,
      maxPoints: safeMax,
      correctReference: {
        blanks: blanks.map((b) => ({ index: b.index, acceptedAnswers: b.acceptedAnswers })),
      },
    };
  }

  return {
    autoGraded: false,
    isCorrect: null,
    earnedPoints: null,
    maxPoints: safeMax,
  };
}

/**
 * Convierte un puntaje obtenido (earnedPoints / maxPoints) a la escala numérica SIEE del colegio.
 * - PROPORTIONAL_FLOOR: max(minScore, (earned/max) * maxScore) -> en 1.0–5.0, 60% = 3.00.
 * - LINEAR_RANGE: minScore + (earned/max) * (maxScore - minScore) -> en 1.0–5.0, 50% = 3.00.
 */
export function convertPointsToSieeScale(
  earnedPoints: number,
  maxPoints: number,
  scale: ScaleConversionConfig,
  mode: AssessmentScoreConversionModeCode = 'PROPORTIONAL_FLOOR',
): { percentage: number; scaledScore: number } {
  const ratio =
    maxPoints > 0 ? Math.max(0, Math.min(1, earnedPoints / maxPoints)) : 0;
  const percentage = Number((ratio * 100).toFixed(2));

  const raw =
    mode === 'LINEAR_RANGE'
      ? scale.minScore + ratio * (scale.maxScore - scale.minScore)
      : Math.max(scale.minScore, ratio * scale.maxScore);

  const clamped = clampScore(raw, scale.minScore, scale.maxScore);
  const scaledScore = roundScore(clamped, scale.decimalPlaces, scale.roundingMode);
  return { percentage, scaledScore };
}

/**
 * Agrega las notas de múltiples intentos completados según la regla de la evaluación.
 */
export function aggregateAttemptScores(
  scaledScoresOrderedChronologically: number[],
  rule: AssessmentAttemptGradingRuleCode,
  scale: ScaleConversionConfig,
): number | null {
  if (scaledScoresOrderedChronologically.length === 0) return null;
  let raw: number;
  if (rule === 'LATEST') {
    raw = scaledScoresOrderedChronologically[scaledScoresOrderedChronologically.length - 1];
  } else if (rule === 'AVERAGE') {
    raw =
      scaledScoresOrderedChronologically.reduce((a, b) => a + b, 0) /
      scaledScoresOrderedChronologically.length;
  } else {
    // HIGHEST
    raw = Math.max(...scaledScoresOrderedChronologically);
  }
  return roundScore(
    clampScore(raw, scale.minScore, scale.maxScore),
    scale.decimalPlaces,
    scale.roundingMode,
  );
}

/**
 * Calcula tiempo efectivo en minutos aplicando tiempo extra PIAR automático cuando corresponde.
 */
export function computeEffectiveTimeLimitMinutes(
  baseMinutes: number | null | undefined,
  hasPiar: boolean,
  piarExtraTimePct = 25,
): number | null {
  if (!baseMinutes || baseMinutes <= 0) return null;
  if (!hasPiar || piarExtraTimePct <= 0) return baseMinutes;
  return baseMinutes + Math.ceil((baseMinutes * piarExtraTimePct) / 100);
}

function deterministicShuffle<T>(items: readonly T[], seed: string): T[] {
  const copy = [...items];
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const nextRand = () => {
    hash += 0x6d2b79f5;
    let t = Math.imul(hash ^ (hash >>> 15), 1 | hash);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Sanitiza una pregunta para entregarla al navegador del estudiante durante un intento activo:
 * NUNCA incluye `isCorrect`, `correctBoolean`, `acceptedAnswers`, `blanks` ni `explanationText`.
 */
export function sanitizeQuestionForStudent(
  question: {
    id: string;
    orderIndex: number;
    points: number;
    questionType: QuestionTypeCode;
    promptText: string;
    imageFileId: string | null;
    configJson: unknown;
  },
  shuffleOptions: boolean,
  shuffleSeed: string,
) {
  const config = (
    question.configJson && typeof question.configJson === 'object' ? question.configJson : {}
  ) as QuestionConfigJson;

  const studentConfig: Record<string, unknown> = {};

  if (
    question.questionType === 'MULTIPLE_CHOICE_SINGLE' ||
    question.questionType === 'MULTIPLE_CHOICE_MULTI'
  ) {
    const opts = (config.options ?? []).map((o) => ({ id: o.id, text: o.text }));
    studentConfig.options = shuffleOptions
      ? deterministicShuffle(opts, `${shuffleSeed}:${question.id}:opts`)
      : opts;
  } else if (question.questionType === 'MATCHING') {
    const pairs = config.pairs ?? [];
    studentConfig.leftItems = pairs.map((p) => ({ id: p.id, text: p.leftText }));
    const rightOptions = pairs.map((p) => p.rightText);
    studentConfig.rightOptions = deterministicShuffle(
      rightOptions,
      `${shuffleSeed}:${question.id}:match`,
    );
  } else if (question.questionType === 'FILL_BLANKS') {
    const parsed = parseFillBlanksTemplate(config.templateText ?? '');
    studentConfig.segments = parsed.segments;
    studentConfig.blanksCount = parsed.blanks.length;
  } else if (question.questionType === 'OPEN_ESSAY') {
    studentConfig.maxWords = config.maxWords ?? null;
  }

  return {
    id: question.id,
    orderIndex: question.orderIndex,
    points: question.points,
    questionType: question.questionType,
    promptText: question.promptText,
    imageFileId: question.imageFileId,
    studentConfig,
  };
}

export function shuffleQuestionIds(ids: string[], seed: string): string[] {
  return deterministicShuffle(ids, seed);
}
