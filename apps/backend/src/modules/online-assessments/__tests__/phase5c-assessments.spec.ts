import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateAttemptScores,
  computeEffectiveTimeLimitMinutes,
  convertPointsToSieeScale,
  gradeSingleQuestion,
  sanitizeQuestionForStudent,
  type ScaleConversionConfig,
} from '../assessment-grading.engine';

const SCALE_1_5: ScaleConversionConfig = {
  minScore: 1.0,
  maxScore: 5.0,
  decimalPlaces: 2,
  roundingMode: 'HALF_UP',
};

describe('Fase 5C-2 — Motor de Autocalificación (7 Tipos de Pregunta)', () => {
  it('califica MULTIPLE_CHOICE_SINGLE (acierto y error)', () => {
    const config = {
      options: [
        { id: 'a', text: 'Bogotá', isCorrect: true },
        { id: 'b', text: 'Cali', isCorrect: false },
      ],
    };
    const ok = gradeSingleQuestion('MULTIPLE_CHOICE_SINGLE', config, { selectedOptionId: 'a' }, 10);
    assert.equal(ok.autoGraded, true);
    assert.equal(ok.isCorrect, true);
    assert.equal(ok.earnedPoints, 10);

    const bad = gradeSingleQuestion('MULTIPLE_CHOICE_SINGLE', config, { selectedOptionId: 'b' }, 10);
    assert.equal(bad.isCorrect, false);
    assert.equal(bad.earnedPoints, 0);
  });

  it('califica MULTIPLE_CHOICE_MULTI con crédito proporcional y penalización por distractores', () => {
    const config = {
      options: [
        { id: 'a', text: '2', isCorrect: true },
        { id: 'b', text: '4', isCorrect: false },
        { id: 'c', text: '7', isCorrect: true },
      ],
    };
    // Exacto -> 100%
    const full = gradeSingleQuestion(
      'MULTIPLE_CHOICE_MULTI',
      config,
      { selectedOptionIds: ['a', 'c'] },
      10,
    );
    assert.equal(full.isCorrect, true);
    assert.equal(full.earnedPoints, 10);

    // 1 de 2 correctas sin falsos positivos -> 50% (5 pts)
    const partial = gradeSingleQuestion(
      'MULTIPLE_CHOICE_MULTI',
      config,
      { selectedOptionIds: ['a'] },
      10,
    );
    assert.equal(partial.isCorrect, false);
    assert.equal(partial.earnedPoints, 5);

    // 1 correcta + 1 incorrecta -> (1 - 1)/2 = 0 pts
    const penalized = gradeSingleQuestion(
      'MULTIPLE_CHOICE_MULTI',
      config,
      { selectedOptionIds: ['a', 'b'] },
      10,
    );
    assert.equal(penalized.earnedPoints, 0);
  });

  it('califica TRUE_FALSE correctamente', () => {
    const ok = gradeSingleQuestion('TRUE_FALSE', { correctBoolean: false }, { value: false }, 5);
    assert.equal(ok.isCorrect, true);
    assert.equal(ok.earnedPoints, 5);

    const wrong = gradeSingleQuestion('TRUE_FALSE', { correctBoolean: false }, { value: true }, 5);
    assert.equal(wrong.isCorrect, false);
    assert.equal(wrong.earnedPoints, 0);
  });

  it('califica SHORT_ANSWER ignorando tildes y mayúsculas por defecto', () => {
    const config = {
      acceptedAnswers: ['Medellín', 'La ciudad de la eterna primavera'],
      ignoreAccents: true,
      caseSensitive: false,
    };
    const ok = gradeSingleQuestion('SHORT_ANSWER', config, { text: '  medellin ' }, 10);
    assert.equal(ok.isCorrect, true);
    assert.equal(ok.earnedPoints, 10);

    const strictCfg = { ...config, caseSensitive: true };
    const strictFail = gradeSingleQuestion('SHORT_ANSWER', strictCfg, { text: 'medellín' }, 10);
    assert.equal(strictFail.isCorrect, false);
    assert.equal(strictFail.earnedPoints, 0);
  });

  it('califica MATCHING con puntaje proporcional por parejas acertadas', () => {
    const config = {
      pairs: [
        { id: 'p1', leftText: 'Mitocondria', rightText: 'Energía' },
        { id: 'p2', leftText: 'Cloroplasto', rightText: 'Fotosíntesis' },
        { id: 'p3', leftText: 'Núcleo', rightText: 'ADN' },
      ],
    };
    const twoOfThree = gradeSingleQuestion(
      'MATCHING',
      config,
      { pairs: { p1: 'Energía', p2: 'Fotosíntesis', p3: 'Energía' } },
      15,
    );
    assert.equal(twoOfThree.isCorrect, false);
    assert.equal(twoOfThree.earnedPoints, 10);
  });

  it('califica FILL_BLANKS aceptando sinónimos con [a|b] y normalización', () => {
    const config = {
      templateText: 'El agua hierve a [100|cien] grados [Celsius|centígrados].',
      ignoreAccents: true,
      caseSensitive: false,
    };
    const full = gradeSingleQuestion(
      'FILL_BLANKS',
      config,
      { blanks: ['CIEN', 'centigrados'] },
      20,
    );
    assert.equal(full.isCorrect, true);
    assert.equal(full.earnedPoints, 20);

    const half = gradeSingleQuestion(
      'FILL_BLANKS',
      config,
      { blanks: ['100', 'Fahrenheit'] },
      20,
    );
    assert.equal(half.isCorrect, false);
    assert.equal(half.earnedPoints, 10);
  });

  it('marca OPEN_ESSAY como pendiente de revisión docente (autoGraded = false)', () => {
    const res = gradeSingleQuestion(
      'OPEN_ESSAY',
      { rubricHint: 'Argumentar con 2 ejemplos', maxWords: 200 },
      { text: 'Los páramos regulan el ciclo hídrico de Colombia.' },
      15,
    );
    assert.equal(res.autoGraded, false);
    assert.equal(res.isCorrect, null);
    assert.equal(res.earnedPoints, null);
  });
});

describe('Fase 5C-2 — Conversión SIEE, Múltiples Intentos, PIAR y Seguridad Anti-Trampa', () => {
  it('convierte puntajes en modo PROPORTIONAL_FLOOR (60% = 3.00) y LINEAR_RANGE (50% = 3.00)', () => {
    // PROPORTIONAL_FLOOR en escala 1.0–5.0
    assert.equal(convertPointsToSieeScale(0, 100, SCALE_1_5, 'PROPORTIONAL_FLOOR').scaledScore, 1.0);
    assert.equal(convertPointsToSieeScale(60, 100, SCALE_1_5, 'PROPORTIONAL_FLOOR').scaledScore, 3.0);
    assert.equal(convertPointsToSieeScale(80, 100, SCALE_1_5, 'PROPORTIONAL_FLOOR').scaledScore, 4.0);
    assert.equal(convertPointsToSieeScale(100, 100, SCALE_1_5, 'PROPORTIONAL_FLOOR').scaledScore, 5.0);

    // LINEAR_RANGE en escala 1.0–5.0
    assert.equal(convertPointsToSieeScale(0, 100, SCALE_1_5, 'LINEAR_RANGE').scaledScore, 1.0);
    assert.equal(convertPointsToSieeScale(50, 100, SCALE_1_5, 'LINEAR_RANGE').scaledScore, 3.0);
    assert.equal(convertPointsToSieeScale(75, 100, SCALE_1_5, 'LINEAR_RANGE').scaledScore, 4.0);
    assert.equal(convertPointsToSieeScale(100, 100, SCALE_1_5, 'LINEAR_RANGE').scaledScore, 5.0);
  });

  it('agrega múltiples intentos según regla HIGHEST, LATEST y AVERAGE', () => {
    const scores = [2.8, 4.2, 3.5];
    assert.equal(aggregateAttemptScores(scores, 'HIGHEST', SCALE_1_5), 4.2);
    assert.equal(aggregateAttemptScores(scores, 'LATEST', SCALE_1_5), 3.5);
    assert.equal(aggregateAttemptScores(scores, 'AVERAGE', SCALE_1_5), 3.5);
  });

  it('aplica tiempo extra PIAR automático cuando el estudiante tiene PIAR activo', () => {
    assert.equal(computeEffectiveTimeLimitMinutes(30, false, 25), 30);
    assert.equal(computeEffectiveTimeLimitMinutes(30, true, 25), 38); // 30 + ceil(7.5) = 38
    assert.equal(computeEffectiveTimeLimitMinutes(40, true, 50), 60);
    assert.equal(computeEffectiveTimeLimitMinutes(null, true, 25), null);
  });

  it('sanitiza payload para estudiante sin filtrar ninguna clave de respuesta (anti-trampa)', () => {
    const sanitizedMc = sanitizeQuestionForStudent(
      {
        id: 'q1',
        orderIndex: 1,
        points: 10,
        questionType: 'MULTIPLE_CHOICE_SINGLE',
        promptText: '¿Capital de Colombia?',
        imageFileId: null,
        configJson: {
          options: [
            { id: 'a', text: 'Bogotá', isCorrect: true },
            { id: 'b', text: 'Cali', isCorrect: false },
          ],
        },
      },
      true,
      'seed-1',
    );
    assert.equal(JSON.stringify(sanitizedMc).includes('isCorrect'), false);

    const sanitizedTf = sanitizeQuestionForStudent(
      {
        id: 'q2',
        orderIndex: 2,
        points: 10,
        questionType: 'TRUE_FALSE',
        promptText: 'El sol es una estrella.',
        imageFileId: null,
        configJson: { correctBoolean: true },
      },
      true,
      'seed-1',
    );
    assert.equal(JSON.stringify(sanitizedTf).includes('correctBoolean'), false);

    const sanitizedShort = sanitizeQuestionForStudent(
      {
        id: 'q3',
        orderIndex: 3,
        points: 10,
        questionType: 'SHORT_ANSWER',
        promptText: 'Capital de Antioquia:',
        imageFileId: null,
        configJson: { acceptedAnswers: ['Medellín'] },
      },
      true,
      'seed-1',
    );
    assert.equal(JSON.stringify(sanitizedShort).includes('Medellín'), false);
    assert.equal(JSON.stringify(sanitizedShort).includes('acceptedAnswers'), false);

    const sanitizedBlanks = sanitizeQuestionForStudent(
      {
        id: 'q4',
        orderIndex: 4,
        points: 10,
        questionType: 'FILL_BLANKS',
        promptText: 'Completa la frase:',
        imageFileId: null,
        configJson: { templateText: 'La capital es [Bogotá] en [Colombia].' },
      },
      true,
      'seed-1',
    );
    const jsonBlanks = JSON.stringify(sanitizedBlanks);
    assert.equal(jsonBlanks.includes('Bogotá'), false);
    assert.equal(jsonBlanks.includes('Colombia'), false);
    assert.equal(sanitizedBlanks.studentConfig.blanksCount, 2);
  });
});
