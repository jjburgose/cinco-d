import 'dotenv/config';
import type { Prisma } from '../apps/backend/node_modules/@prisma/client-tenant';
import { PrismaClient as MasterPrismaClient } from '../apps/backend/node_modules/@prisma/client-master';
import { PrismaClient as TenantPrismaClient } from '../apps/backend/node_modules/@prisma/client-tenant';
import {
  convertPointsToSieeScale,
  gradeSingleQuestion,
} from '../apps/backend/src/modules/online-assessments/assessment-grading.engine';
import { decryptCompactSecret } from './lib/crypto-helper';

type SeedQuestionType =
  | 'MULTIPLE_CHOICE_SINGLE'
  | 'MULTIPLE_CHOICE_MULTI'
  | 'TRUE_FALSE'
  | 'SHORT_ANSWER'
  | 'MATCHING'
  | 'FILL_BLANKS'
  | 'OPEN_ESSAY';

type SeedDifficulty = 'BASIC' | 'INTERMEDIATE' | 'ADVANCED';

interface SeedQuestionBlueprint {
  questionType: SeedQuestionType;
  difficulty: SeedDifficulty;
  scope: 'PERSONAL' | 'INSTITUTIONAL';
  promptText: string;
  configJson: Record<string, unknown>;
  explanationText: string;
  defaultPoints: number;
  tags: string[];
  sampleCorrectAnswer: Record<string, unknown>;
  samplePartialOrWrongAnswer: Record<string, unknown>;
}

interface SubjectAssessmentCatalog {
  key: string;
  assessmentTitle: string;
  draftAssessmentTitle: string;
  digitalTaskTitle: string;
  digitalTaskDescription: string;
  digitalTaskCriteria: string;
  instructions: string;
  questions: SeedQuestionBlueprint[];
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getCatalogForSubject(subjectName: string): SubjectAssessmentCatalog {
  const norm = normalizeText(subjectName);

  if (
    norm.includes('cienc') &&
    (norm.includes('natur') || norm.includes('biolog') || norm.includes('ecolog'))
  ) {
    return {
      key: 'CIENCIAS_NATURALES',
      assessmentTitle: '[Ejemplo] Evaluación en Línea: Célula, Ecosistemas y Ciclo del Agua',
      draftAssessmentTitle: '[Ejemplo] Quiz Borrador: Método Científico y Materia',
      digitalTaskTitle: '[Ejemplo] Infografía Digital: Cuidado de los Páramos Colombianos',
      digitalTaskDescription:
        'Elabora una infografía o resumen ilustrado explicando por qué los páramos son esenciales para el agua en Colombia y propón 3 acciones de cuidado ambiental en tu hogar.',
      digitalTaskCriteria:
        'Claridad científica (40%), propuestas viables de cuidado ambiental (35%) y presentación ordenada (25%).',
      instructions:
        'Lee con atención cada pregunta de Ciencias Naturales. Tienes 30 minutos y la plataforma calculará tu nota SIEE automáticamente al finalizar (estudiantes PIAR cuentan con +25% de tiempo adicional).',
      questions: [
        {
          questionType: 'MULTIPLE_CHOICE_SINGLE',
          difficulty: 'BASIC',
          scope: 'INSTITUTIONAL',
          promptText:
            '¿Cuál es el organelo celular encargado principalmente de realizar la fotosíntesis en las plantas?',
          configJson: {
            options: [
              { id: 'opt_a', text: 'Cloroplasto', isCorrect: true },
              { id: 'opt_b', text: 'Mitocondria', isCorrect: false },
              { id: 'opt_c', text: 'Ribosoma', isCorrect: false },
              { id: 'opt_d', text: 'Lisosoma', isCorrect: false },
            ],
          },
          explanationText:
            'Los cloroplastos contienen clorofila y transforman la energía solar en energía química mediante la fotosíntesis.',
          defaultPoints: 15,
          tags: ['ejemplo', 'celula', 'fotosintesis'],
          sampleCorrectAnswer: { selectedOptionId: 'opt_a' },
          samplePartialOrWrongAnswer: { selectedOptionId: 'opt_b' },
        },
        {
          questionType: 'MULTIPLE_CHOICE_MULTI',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            'Selecciona TODAS las acciones que contribuyen directamente a la conservación de las fuentes hídricas y los ecosistemas de Colombia:',
          configJson: {
            options: [
              { id: 'opt_a', text: 'Proteger los páramos y humedales nativos', isCorrect: true },
              { id: 'opt_b', text: 'Separar residuos reciclables y evitar arrojar aceites al desagüe', isCorrect: true },
              { id: 'opt_c', text: 'Talar bosques cercanos a los nacimientos de agua', isCorrect: false },
              { id: 'opt_d', text: 'Cerrar la llave mientras se cepillan los dientes', isCorrect: true },
            ],
          },
          explanationText:
            'La protección de páramos, la correcta gestión de residuos y el uso racional del agua preservan el ciclo hídrico.',
          defaultPoints: 20,
          tags: ['ejemplo', 'ecosistemas', 'agua'],
          sampleCorrectAnswer: { selectedOptionIds: ['opt_a', 'opt_b', 'opt_d'] },
          samplePartialOrWrongAnswer: { selectedOptionIds: ['opt_a', 'opt_b'] },
        },
        {
          questionType: 'TRUE_FALSE',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText:
            'En una cadena trófica, los organismos productores (como las plantas y las algas) fabrican su propio alimento a partir de luz solar, agua y dióxido de carbono.',
          configJson: { correctBoolean: true },
          explanationText:
            'Verdadero. Los productores son organismos autótrofos que inician el flujo de energía en el ecosistema.',
          defaultPoints: 15,
          tags: ['ejemplo', 'cadena-trofica'],
          sampleCorrectAnswer: { value: true },
          samplePartialOrWrongAnswer: { value: true },
        },
        {
          questionType: 'SHORT_ANSWER',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            '¿Cómo se llama el cambio de estado físico mediante el cual el agua líquida pasa a vapor por acción del calor?',
          configJson: {
            acceptedAnswers: ['evaporacion', 'evaporación', 'vaporizacion', 'vaporización'],
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText:
            'La evaporación ocurre cuando el agua líquida absorbe energía térmica y se transforma en vapor de agua.',
          defaultPoints: 15,
          tags: ['ejemplo', 'ciclo-del-agua', 'estados-materia'],
          sampleCorrectAnswer: { text: 'Evaporación' },
          samplePartialOrWrongAnswer: { text: 'Condensación' },
        },
        {
          questionType: 'MATCHING',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            'Relaciona cada sistema del cuerpo humano con su función principal:',
          configJson: {
            pairs: [
              { id: 'pair_1', leftText: 'Sistema digestivo', rightText: 'Transforma los alimentos en nutrientes' },
              { id: 'pair_2', leftText: 'Sistema circulatorio', rightText: 'Transporta oxígeno y nutrientes por la sangre' },
              { id: 'pair_3', leftText: 'Sistema respiratorio', rightText: 'Intercambia oxígeno y dióxido de carbono' },
              { id: 'pair_4', leftText: 'Sistema nervioso', rightText: 'Coordina respuestas y procesa estímulos' },
            ],
          },
          explanationText:
            'Los sistemas del cuerpo humano trabajan de manera coordinada para mantener las funciones vitales.',
          defaultPoints: 20,
          tags: ['ejemplo', 'cuerpo-humano'],
          sampleCorrectAnswer: {
            matches: {
              pair_1: 'Transforma los alimentos en nutrientes',
              pair_2: 'Transporta oxígeno y nutrientes por la sangre',
              pair_3: 'Intercambia oxígeno y dióxido de carbono',
              pair_4: 'Coordina respuestas y procesa estímulos',
            },
          },
          samplePartialOrWrongAnswer: {
            matches: {
              pair_1: 'Transforma los alimentos en nutrientes',
              pair_2: 'Intercambia oxígeno y dióxido de carbono',
              pair_3: 'Transporta oxígeno y nutrientes por la sangre',
              pair_4: 'Coordina respuestas y procesa estímulos',
            },
          },
        },
        {
          questionType: 'FILL_BLANKS',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText: 'Completa los espacios en blanco sobre los componentes de un ecosistema:',
          configJson: {
            templateText:
              'Un ecosistema está formado por factores vivos llamados [bióticos|bioticos] y factores no vivos como el agua y la luz llamados [abióticos|abioticos].',
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText:
            'Los factores bióticos incluyen a todos los seres vivos y los abióticos a los elementos físicos y químicos del ambiente.',
          defaultPoints: 15,
          tags: ['ejemplo', 'ecosistemas'],
          sampleCorrectAnswer: { values: ['bióticos', 'abióticos'] },
          samplePartialOrWrongAnswer: { values: ['bióticos', 'minerales'] },
        },
        {
          questionType: 'OPEN_ESSAY',
          difficulty: 'ADVANCED',
          scope: 'PERSONAL',
          promptText:
            'Explica con tus propias palabras dos consecuencias que sufriría un ecosistema si desaparecieran los polinizadores como las abejas, y propón una medida escolar para protegerlos.',
          configJson: {
            rubricHint:
              'Verificar que mencione impacto en reproducción de plantas/producción de alimentos (60%) y proponga una acción escolar concreta como jardines polinizadores o evitar pesticidas (40%).',
            maxWords: 200,
          },
          explanationText:
            'Las abejas y otros polinizadores permiten la reproducción de gran parte de las plantas con flor y cultivos alimentarios.',
          defaultPoints: 20,
          tags: ['ejemplo', 'biodiversidad', 'abierta'],
          sampleCorrectAnswer: {
            text: 'Si desaparecieran las abejas disminuiría la polinización de flores y árboles frutales, afectando la producción de alimentos y reduciendo el alimento de otras especies. En el colegio podríamos sembrar un jardín con flores nativas y evitar el uso de químicos dañinos.',
          },
          samplePartialOrWrongAnswer: {
            text: 'Si desaparecen las abejas habría menos flores y menos frutas para las personas y animales. Podemos cuidar las plantas del colegio.',
          },
        },
      ],
    };
  }

  if (
    norm.includes('matemat') ||
    norm.includes('geometr') ||
    norm.includes('estadist') ||
    norm.includes('calculo')
  ) {
    return {
      key: 'MATEMATICAS',
      assessmentTitle: '[Ejemplo] Evaluación en Línea: Fracciones, Proporciones y Geometría',
      draftAssessmentTitle: '[Ejemplo] Taller Borrador: Resolución de Problemas Tipo Saber',
      digitalTaskTitle: '[Ejemplo] Encuesta Familiar y Gráfica de Frecuencias (Entrega Digital)',
      digitalTaskDescription:
        'Aplica una encuesta rápida de 5 preguntas en casa o tu barrio sobre hábitos de lectura o deporte, construye la tabla de frecuencias y comparte 3 conclusiones matemáticas.',
      digitalTaskCriteria:
        'Conteo exacto (35%), interpretación porcentual o fraccionaria (40%) y claridad de conclusiones (25%).',
      instructions:
        'Lee cada problema con calma y realiza las operaciones en una hoja auxiliar si lo necesitas. Al enviar, conocerás tu calificación SIEE inmediatamente.',
      questions: [
        {
          questionType: 'MULTIPLE_CHOICE_SINGLE',
          difficulty: 'BASIC',
          scope: 'INSTITUTIONAL',
          promptText:
            'En una tienda escolar, 3 cuadernos iguales cuestan $13.500. ¿Cuánto costarán 5 cuadernos iguales?',
          configJson: {
            options: [
              { id: 'opt_a', text: '$20.000', isCorrect: false },
              { id: 'opt_b', text: '$22.500', isCorrect: true },
              { id: 'opt_c', text: '$24.000', isCorrect: false },
              { id: 'opt_d', text: '$18.500', isCorrect: false },
            ],
          },
          explanationText:
            'Cada cuaderno cuesta $13.500 ÷ 3 = $4.500. Por lo tanto, 5 cuadernos cuestan 5 × $4.500 = $22.500.',
          defaultPoints: 20,
          tags: ['ejemplo', 'proporcionalidad', 'saber'],
          sampleCorrectAnswer: { selectedOptionId: 'opt_b' },
          samplePartialOrWrongAnswer: { selectedOptionId: 'opt_a' },
        },
        {
          questionType: 'MULTIPLE_CHOICE_MULTI',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            'Marca TODAS las fracciones que son equivalentes a 1/2:',
          configJson: {
            options: [
              { id: 'opt_a', text: '2/4', isCorrect: true },
              { id: 'opt_b', text: '3/5', isCorrect: false },
              { id: 'opt_c', text: '4/8', isCorrect: true },
              { id: 'opt_d', text: '6/12', isCorrect: true },
            ],
          },
          explanationText:
            'Al simplificar 2/4, 4/8 y 6/12 se obtiene 1/2, mientras que 3/5 equivale a 0,6.',
          defaultPoints: 20,
          tags: ['ejemplo', 'fracciones'],
          sampleCorrectAnswer: { selectedOptionIds: ['opt_a', 'opt_c', 'opt_d'] },
          samplePartialOrWrongAnswer: { selectedOptionIds: ['opt_a', 'opt_c'] },
        },
        {
          questionType: 'TRUE_FALSE',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText:
            'El perímetro de un rectángulo de 8 cm de largo y 5 cm de ancho es igual a 26 cm.',
          configJson: { correctBoolean: true },
          explanationText:
            'Verdadero. Perímetro = 2 × (8 + 5) = 2 × 13 = 26 cm.',
          defaultPoints: 15,
          tags: ['ejemplo', 'geometria', 'perimetro'],
          sampleCorrectAnswer: { value: true },
          samplePartialOrWrongAnswer: { value: true },
        },
        {
          questionType: 'SHORT_ANSWER',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            '¿Cuál es el resultado de calcular el 25% de 200? (Escribe solo el número)',
          configJson: {
            acceptedAnswers: ['50', 'cincuenta'],
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText: 'El 25% corresponde a la cuarta parte: 200 ÷ 4 = 50.',
          defaultPoints: 15,
          tags: ['ejemplo', 'porcentajes'],
          sampleCorrectAnswer: { text: '50' },
          samplePartialOrWrongAnswer: { text: '50' },
        },
        {
          questionType: 'MATCHING',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            'Empareja cada figura geométrica con su número correcto de lados:',
          configJson: {
            pairs: [
              { id: 'pair_1', leftText: 'Triángulo', rightText: '3 lados' },
              { id: 'pair_2', leftText: 'Pentágono', rightText: '5 lados' },
              { id: 'pair_3', leftText: 'Hexágono', rightText: '6 lados' },
              { id: 'pair_4', leftText: 'Octágono', rightText: '8 lados' },
            ],
          },
          explanationText:
            'Los polígonos reciben su nombre según la cantidad de lados y ángulos que poseen.',
          defaultPoints: 15,
          tags: ['ejemplo', 'poligonos', 'geometria'],
          sampleCorrectAnswer: {
            matches: {
              pair_1: '3 lados',
              pair_2: '5 lados',
              pair_3: '6 lados',
              pair_4: '8 lados',
            },
          },
          samplePartialOrWrongAnswer: {
            matches: {
              pair_1: '3 lados',
              pair_2: '6 lados',
              pair_3: '5 lados',
              pair_4: '8 lados',
            },
          },
        },
        {
          questionType: 'FILL_BLANKS',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText: 'Completa la regla básica de la suma de ángulos y divisibilidad:',
          configJson: {
            templateText:
              'La suma de los ángulos internos de cualquier triángulo siempre es [180|ciento ochenta] grados, y un número es par si es divisible por [2|dos].',
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText:
            'En geometría euclidiana los ángulos internos de un triángulo suman 180°, y todo número par es múltiplo de 2.',
          defaultPoints: 15,
          tags: ['ejemplo', 'geometria', 'numeros'],
          sampleCorrectAnswer: { values: ['180', '2'] },
          samplePartialOrWrongAnswer: { values: ['180', '4'] },
        },
        {
          questionType: 'OPEN_ESSAY',
          difficulty: 'ADVANCED',
          scope: 'PERSONAL',
          promptText:
            'Un salón tiene 30 estudiantes y 2/5 de ellos participan en el club de robótica. Explica paso a paso cómo calculas cuántos estudiantes SÍ participan y cuántos NO participan.',
          configJson: {
            rubricHint:
              'Evaluar procedimiento claro (30 ÷ 5 = 6; 6 × 2 = 12 sí participan; 30 - 12 = 18 no participan) y explicación ordenada.',
            maxWords: 180,
          },
          explanationText:
            'Primero se divide 30 entre 5 (= 6) y se multiplica por 2 (= 12 participan). Restando 30 − 12 = 18 no participan.',
          defaultPoints: 20,
          tags: ['ejemplo', 'fracciones', 'abierta'],
          sampleCorrectAnswer: {
            text: 'Primero divido 30 entre 5 para saber cuánto vale un quinto, lo que da 6 estudiantes. Como son dos quintos, multiplico 6 por 2 y obtengo 12 estudiantes en robótica. Finalmente resto 30 menos 12 y encuentro que 18 estudiantes no participan.',
          },
          samplePartialOrWrongAnswer: {
            text: 'Divido 30 entre 5 y da 6, entonces 12 participan en el club.',
          },
        },
      ],
    };
  }

  if (
    norm.includes('lengua') ||
    norm.includes('castell') ||
    norm.includes('espanol') ||
    norm.includes('lectur')
  ) {
    return {
      key: 'LENGUA_CASTELLANA',
      assessmentTitle: '[Ejemplo] Evaluación en Línea: Comprensión Lectora y Ortografía',
      draftAssessmentTitle: '[Ejemplo] Quiz Borrador: Tipología Textual y Conectores',
      digitalTaskTitle: '[Ejemplo] Reseña Literaria o Crónica Escolar (Entrega Digital)',
      digitalTaskDescription:
        'Redacta una crónica o reseña breve de 2 párrafos sobre un cuento leído o una actividad cultural del colegio, cuidando coherencia, conectores y signos de puntuación.',
      digitalTaskCriteria:
        'Estructura narrativa (40%), uso correcto de puntuación y ortografía (35%) y creatividad (25%).',
      instructions:
        'Lee atentamente los enunciados de Lengua Castellana antes de seleccionar tu respuesta. Al finalizar recibirás tu puntaje y retroalimentación.',
      questions: [
        {
          questionType: 'MULTIPLE_CHOICE_SINGLE',
          difficulty: 'BASIC',
          scope: 'INSTITUTIONAL',
          promptText:
            '¿Cuál de las siguientes palabras es ESDRÚJULA y, por regla general, siempre debe llevar tilde?',
          configJson: {
            options: [
              { id: 'opt_a', text: 'Camino', isCorrect: false },
              { id: 'opt_b', text: 'Reloj', isCorrect: false },
              { id: 'opt_c', text: 'Brújula', isCorrect: true },
              { id: 'opt_d', text: 'Árbol', isCorrect: false },
            ],
          },
          explanationText:
            'Brújula (BRÚ-ju-la) tiene el acento en la antepenúltima sílaba, por lo que es esdrújula y siempre lleva tilde.',
          defaultPoints: 15,
          tags: ['ejemplo', 'ortografia', 'acentuacion'],
          sampleCorrectAnswer: { selectedOptionId: 'opt_c' },
          samplePartialOrWrongAnswer: { selectedOptionId: 'opt_d' },
        },
        {
          questionType: 'MULTIPLE_CHOICE_MULTI',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            'Selecciona los elementos propios de un texto narrativo (cuento o novela):',
          configJson: {
            options: [
              { id: 'opt_a', text: 'Personajes y narrador', isCorrect: true },
              { id: 'opt_b', text: 'Inicio, nudo y desenlace', isCorrect: true },
              { id: 'opt_c', text: 'Fórmulas químicas balanceadas', isCorrect: false },
              { id: 'opt_d', text: 'Tiempo y espacio donde ocurre la historia', isCorrect: true },
            ],
          },
          explanationText:
            'Todo texto narrativo se estructura con narrador, personajes, tiempo, espacio y secuencia de inicio, nudo y desenlace.',
          defaultPoints: 20,
          tags: ['ejemplo', 'narrativa'],
          sampleCorrectAnswer: { selectedOptionIds: ['opt_a', 'opt_b', 'opt_d'] },
          samplePartialOrWrongAnswer: { selectedOptionIds: ['opt_a', 'opt_b'] },
        },
        {
          questionType: 'TRUE_FALSE',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText:
            'El conector "sin embargo" se utiliza para introducir una idea de contraste u oposición frente a lo mencionado antes.',
          configJson: { correctBoolean: true },
          explanationText:
            'Verdadero. "Sin embargo", "pero" y "no obstante" son conectores adversativos o de contraste.',
          defaultPoints: 15,
          tags: ['ejemplo', 'conectores'],
          sampleCorrectAnswer: { value: true },
          samplePartialOrWrongAnswer: { value: true },
        },
        {
          questionType: 'SHORT_ANSWER',
          difficulty: 'BASIC',
          scope: 'INSTITUTIONAL',
          promptText:
            '¿Cómo se llama el recurso literario que consiste en atribuir cualidades humanas a animales u objetos inanimados?',
          configJson: {
            acceptedAnswers: ['personificacion', 'personificación', 'prosopopeya'],
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText:
            'La personificación (o prosopopeya) otorga acciones o sentimientos humanos a seres u objetos no humanos.',
          defaultPoints: 15,
          tags: ['ejemplo', 'figuras-literarias'],
          sampleCorrectAnswer: { text: 'Personificación' },
          samplePartialOrWrongAnswer: { text: 'Metáfora' },
        },
        {
          questionType: 'MATCHING',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            'Relaciona cada tipo de texto con su propósito comunicativo principal:',
          configJson: {
            pairs: [
              { id: 'pair_1', leftText: 'Texto narrativo', rightText: 'Relatar hechos reales o imaginarios' },
              { id: 'pair_2', leftText: 'Texto informativo', rightText: 'Presentar datos y noticias con objetividad' },
              { id: 'pair_3', leftText: 'Texto argumentativo', rightText: 'Defender una postura con razones' },
              { id: 'pair_4', leftText: 'Texto instructivo', rightText: 'Indicar pasos ordenados para hacer algo' },
            ],
          },
          explanationText:
            'Reconocer la intención comunicativa ayuda a comprender mejor cualquier texto escolar o cotidiano.',
          defaultPoints: 20,
          tags: ['ejemplo', 'tipologia-textual'],
          sampleCorrectAnswer: {
            matches: {
              pair_1: 'Relatar hechos reales o imaginarios',
              pair_2: 'Presentar datos y noticias con objetividad',
              pair_3: 'Defender una postura con razones',
              pair_4: 'Indicar pasos ordenados para hacer algo',
            },
          },
          samplePartialOrWrongAnswer: {
            matches: {
              pair_1: 'Relatar hechos reales o imaginarios',
              pair_2: 'Defender una postura con razones',
              pair_3: 'Presentar datos y noticias con objetividad',
              pair_4: 'Indicar pasos ordenados para hacer algo',
            },
          },
        },
        {
          questionType: 'FILL_BLANKS',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText: 'Completa la oración sobre las partes fundamentales de una oración simple:',
          configJson: {
            templateText:
              'En una oración, el [sujeto] indica quién realiza la acción y el [predicado] expresa lo que se dice o hace.',
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText:
            'Toda oración bimembre se compone de sujeto y predicado, cuyo núcleo es el verbo.',
          defaultPoints: 15,
          tags: ['ejemplo', 'gramatica'],
          sampleCorrectAnswer: { values: ['sujeto', 'predicado'] },
          samplePartialOrWrongAnswer: { values: ['sujeto', 'verbo'] },
        },
        {
          questionType: 'OPEN_ESSAY',
          difficulty: 'ADVANCED',
          scope: 'PERSONAL',
          promptText:
            'Redacta un párrafo argumentativo (4 a 6 líneas) explicando por qué leer libros impresos o digitales fortalece la expresión oral y escrita.',
          configJson: {
            rubricHint:
              'Revisar tesis clara (30%), al menos dos argumentos coherentes (40%), uso de conectores y ortografía adecuada (30%).',
            maxWords: 180,
          },
          explanationText:
            'La lectura frecuente enriquece el vocabulario, la comprensión crítica y el dominio de la ortografía.',
          defaultPoints: 20,
          tags: ['ejemplo', 'escritura', 'abierta'],
          sampleCorrectAnswer: {
            text: 'Leer con regularidad fortalece la expresión oral y escrita porque amplía nuestro vocabulario y nos enseña nuevas formas de organizar ideas. Además, al observar cómo escriben distintos autores mejoramos la ortografía y la puntuación sin darnos cuenta.',
          },
          samplePartialOrWrongAnswer: {
            text: 'Leer ayuda mucho porque aprendemos palabras nuevas y hablamos mejor en clase.',
          },
        },
      ],
    };
  }

  if (
    norm.includes('social') ||
    norm.includes('histor') ||
    norm.includes('geograf') ||
    norm.includes('ciudadan')
  ) {
    return {
      key: 'CIENCIAS_SOCIALES',
      assessmentTitle: '[Ejemplo] Evaluación en Línea: Regiones de Colombia y Constitución de 1991',
      draftAssessmentTitle: '[Ejemplo] Quiz Borrador: Gobierno Escolar y Convivencia Democrática',
      digitalTaskTitle: '[Ejemplo] Mapa Comentado de las Regiones Naturales de Colombia',
      digitalTaskDescription:
        'Describe dos características culturales y económicas de la región donde vives y compáralas con otra región natural de Colombia.',
      digitalTaskCriteria:
        'Precisión geográfica (40%), valoración de la diversidad cultural (35%) y redacción clara (25%).',
      instructions:
        'Responde cada pregunta sobre geografía de Colombia, historia y competencias ciudadanas. Tu nota se sincronizará con la planilla al finalizar.',
      questions: [
        {
          questionType: 'MULTIPLE_CHOICE_SINGLE',
          difficulty: 'BASIC',
          scope: 'INSTITUTIONAL',
          promptText:
            '¿Cuál es la región natural de Colombia que concentra la mayor parte de la población y las tres cordilleras?',
          configJson: {
            options: [
              { id: 'opt_a', text: 'Región Orinoquía', isCorrect: false },
              { id: 'opt_b', text: 'Región Andina', isCorrect: true },
              { id: 'opt_c', text: 'Región Amazónica', isCorrect: false },
              { id: 'opt_d', text: 'Región Insular', isCorrect: false },
            ],
          },
          explanationText:
            'La Región Andina alberga las cordilleras Occidental, Central y Oriental, y concentra más del 70% de la población colombiana.',
          defaultPoints: 15,
          tags: ['ejemplo', 'colombia', 'regiones'],
          sampleCorrectAnswer: { selectedOptionId: 'opt_b' },
          samplePartialOrWrongAnswer: { selectedOptionId: 'opt_a' },
        },
        {
          questionType: 'MULTIPLE_CHOICE_MULTI',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            '¿Cuáles de los siguientes son mecanismos de participación ciudadana establecidos en la Constitución Política de Colombia de 1991?',
          configJson: {
            options: [
              { id: 'opt_a', text: 'El voto', isCorrect: true },
              { id: 'opt_b', text: 'El plebiscito y el referendo', isCorrect: true },
              { id: 'opt_c', text: 'La consulta popular y el cabildo abierto', isCorrect: true },
              { id: 'opt_d', text: 'La censura previa de prensa', isCorrect: false },
            ],
          },
          explanationText:
            'El artículo 103 de la Constitución de 1991 reconoce el voto, el plebiscito, el referendo, la consulta popular, el cabildo abierto, la iniciativa legislativa y la revocatoria del mandato.',
          defaultPoints: 20,
          tags: ['ejemplo', 'constitucion-1991', 'democracia'],
          sampleCorrectAnswer: { selectedOptionIds: ['opt_a', 'opt_b', 'opt_c'] },
          samplePartialOrWrongAnswer: { selectedOptionIds: ['opt_a', 'opt_b'] },
        },
        {
          questionType: 'TRUE_FALSE',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText:
            'El personero estudiantil es elegido democráticamente por los estudiantes del colegio para promover el ejercicio de sus deberes y derechos.',
          configJson: { correctBoolean: true },
          explanationText:
            'Verdadero. Conforme a la Ley 115 de 1994 (Ley General de Educación), el personero promueve los derechos y deberes estudiantiles.',
          defaultPoints: 15,
          tags: ['ejemplo', 'gobierno-escolar'],
          sampleCorrectAnswer: { value: true },
          samplePartialOrWrongAnswer: { value: true },
        },
        {
          questionType: 'SHORT_ANSWER',
          difficulty: 'BASIC',
          scope: 'INSTITUTIONAL',
          promptText:
            '¿En qué año fue promulgada la actual Constitución Política de Colombia?',
          configJson: {
            acceptedAnswers: ['1991'],
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText:
            'La Constitución Política vigente en Colombia fue promulgada el 4 de julio de 1991.',
          defaultPoints: 15,
          tags: ['ejemplo', 'constitucion-1991'],
          sampleCorrectAnswer: { text: '1991' },
          samplePartialOrWrongAnswer: { text: '1886' },
        },
        {
          questionType: 'MATCHING',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText:
            'Relaciona cada rama del poder público en Colombia con su función principal:',
          configJson: {
            pairs: [
              { id: 'pair_1', leftText: 'Rama Legislativa', rightText: 'Elabora y reforma las leyes (Congreso)' },
              { id: 'pair_2', leftText: 'Rama Ejecutiva', rightText: 'Administra el Estado y ejecuta las leyes' },
              { id: 'pair_3', leftText: 'Rama Judicial', rightText: 'Administra justicia y resuelve conflictos' },
            ],
          },
          explanationText:
            'La separación de poderes garantiza el equilibrio democrático y el Estado Social de Derecho.',
          defaultPoints: 20,
          tags: ['ejemplo', 'ramas-poder'],
          sampleCorrectAnswer: {
            matches: {
              pair_1: 'Elabora y reforma las leyes (Congreso)',
              pair_2: 'Administra el Estado y ejecuta las leyes',
              pair_3: 'Administra justicia y resuelve conflictos',
            },
          },
          samplePartialOrWrongAnswer: {
            matches: {
              pair_1: 'Elabora y reforma las leyes (Congreso)',
              pair_2: 'Administra justicia y resuelve conflictos',
              pair_3: 'Administra el Estado y ejecuta las leyes',
            },
          },
        },
        {
          questionType: 'FILL_BLANKS',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText: 'Completa los datos geográficos de Colombia:',
          configJson: {
            templateText:
              'Colombia tiene costas sobre dos océanos: el océano [Atlántico|Atlantico|Caribe] al norte y el océano [Pacífico|Pacifico] al occidente.',
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText:
            'Colombia es el único país de Suramérica con costas en el océano Atlántico (Mar Caribe) y el océano Pacífico.',
          defaultPoints: 15,
          tags: ['ejemplo', 'geografia'],
          sampleCorrectAnswer: { values: ['Atlántico', 'Pacífico'] },
          samplePartialOrWrongAnswer: { values: ['Atlántico', 'Índico'] },
        },
        {
          questionType: 'OPEN_ESSAY',
          difficulty: 'ADVANCED',
          scope: 'PERSONAL',
          promptText:
            'Describe una situación de conflicto que pueda presentarse en el aula y explica cómo la resolverías usando el diálogo y los acuerdos de convivencia.',
          configJson: {
            rubricHint:
              'Valorar escucha activa, empatía, ausencia de agresión y propuesta concreta de acuerdo reparador.',
            maxWords: 180,
          },
          explanationText:
            'La mediación escolar y el diálogo respetuoso previenen la escalada de conflictos (Ley 1620).',
          defaultPoints: 20,
          tags: ['ejemplo', 'convivencia', 'abierta'],
          sampleCorrectAnswer: {
            text: 'Si dos compañeros discuten por el turno de exposición, propondría escuchar a ambos sin interrupciones, recordar las normas de respeto del salón y acordar un orden justo mediante sorteo o turnos equitativos.',
          },
          samplePartialOrWrongAnswer: {
            text: 'Hablar con respeto y llegar a un acuerdo entre todos.',
          },
        },
      ],
    };
  }

  if (norm.includes('ingles') || norm.includes('english') || norm.includes('extranjer')) {
    return {
      key: 'INGLES',
      assessmentTitle: '[Ejemplo] Online Assessment: Daily Routines, Vocabulary & Grammar',
      draftAssessmentTitle: '[Ejemplo] Draft Quiz: Reading Comprehension & Present Simple',
      digitalTaskTitle: '[Ejemplo] My Daily Routine Paragraph (Entrega Digital)',
      digitalTaskDescription:
        'Write 5 simple sentences in English describing your morning and afternoon school routine.',
      digitalTaskCriteria:
        'Correct Present Simple verbs (40%), vocabulary accuracy (35%) and punctuation/spelling (25%).',
      instructions:
        'Read each English question carefully. You have 25 minutes and your score will be graded automatically upon submission.',
      questions: [
        {
          questionType: 'MULTIPLE_CHOICE_SINGLE',
          difficulty: 'BASIC',
          scope: 'INSTITUTIONAL',
          promptText: 'Choose the correct sentence in Present Simple:',
          configJson: {
            options: [
              { id: 'opt_a', text: 'She go to school every day.', isCorrect: false },
              { id: 'opt_b', text: 'She goes to school every day.', isCorrect: true },
              { id: 'opt_c', text: 'She going to school every day.', isCorrect: false },
              { id: 'opt_d', text: 'She is go to school every day.', isCorrect: false },
            ],
          },
          explanationText:
            'With third-person singular (he, she, it) in Present Simple, verbs ending in -o add -es: goes.',
          defaultPoints: 20,
          tags: ['ejemplo', 'present-simple', 'english'],
          sampleCorrectAnswer: { selectedOptionId: 'opt_b' },
          samplePartialOrWrongAnswer: { selectedOptionId: 'opt_a' },
        },
        {
          questionType: 'MULTIPLE_CHOICE_MULTI',
          difficulty: 'BASIC',
          scope: 'INSTITUTIONAL',
          promptText: 'Select ALL the words that are school subjects (asignaturas escolares):',
          configJson: {
            options: [
              { id: 'opt_a', text: 'Science', isCorrect: true },
              { id: 'opt_b', text: 'Mathematics', isCorrect: true },
              { id: 'opt_c', text: 'Kitchen', isCorrect: false },
              { id: 'opt_d', text: 'History', isCorrect: true },
            ],
          },
          explanationText:
            'Science, Mathematics and History are school subjects; Kitchen is a room in a house.',
          defaultPoints: 20,
          tags: ['ejemplo', 'vocabulary'],
          sampleCorrectAnswer: { selectedOptionIds: ['opt_a', 'opt_b', 'opt_d'] },
          samplePartialOrWrongAnswer: { selectedOptionIds: ['opt_a', 'opt_b'] },
        },
        {
          questionType: 'TRUE_FALSE',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText: 'In English, the plural form of "child" is "children".',
          configJson: { correctBoolean: true },
          explanationText: 'True! "Child" has an irregular plural form: "children".',
          defaultPoints: 15,
          tags: ['ejemplo', 'grammar'],
          sampleCorrectAnswer: { value: true },
          samplePartialOrWrongAnswer: { value: true },
        },
        {
          questionType: 'SHORT_ANSWER',
          difficulty: 'BASIC',
          scope: 'INSTITUTIONAL',
          promptText: 'Write the English word for "biblioteca":',
          configJson: {
            acceptedAnswers: ['library', 'the library'],
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText: '"Library" means biblioteca (whereas "bookshop/bookstore" means librería).',
          defaultPoints: 15,
          tags: ['ejemplo', 'vocabulary'],
          sampleCorrectAnswer: { text: 'library' },
          samplePartialOrWrongAnswer: { text: 'librery' },
        },
        {
          questionType: 'MATCHING',
          difficulty: 'INTERMEDIATE',
          scope: 'INSTITUTIONAL',
          promptText: 'Match each English verb with its Spanish meaning:',
          configJson: {
            pairs: [
              { id: 'pair_1', leftText: 'To read', rightText: 'Leer' },
              { id: 'pair_2', leftText: 'To write', rightText: 'Escribir' },
              { id: 'pair_3', leftText: 'To listen', rightText: 'Escuchar' },
              { id: 'pair_4', leftText: 'To speak', rightText: 'Hablar' },
            ],
          },
          explanationText: 'These four verbs represent the core communicative language skills.',
          defaultPoints: 15,
          tags: ['ejemplo', 'verbs'],
          sampleCorrectAnswer: {
            matches: {
              pair_1: 'Leer',
              pair_2: 'Escribir',
              pair_3: 'Escuchar',
              pair_4: 'Hablar',
            },
          },
          samplePartialOrWrongAnswer: {
            matches: {
              pair_1: 'Leer',
              pair_2: 'Escuchar',
              pair_3: 'Escribir',
              pair_4: 'Hablar',
            },
          },
        },
        {
          questionType: 'FILL_BLANKS',
          difficulty: 'BASIC',
          scope: 'PERSONAL',
          promptText: 'Complete the sentence with the correct forms of the verb TO BE:',
          configJson: {
            templateText: 'I [am] a student and my friends [are] very kind.',
            ignoreAccents: true,
            caseSensitive: false,
          },
          explanationText: 'We use "am" with I, and "are" with plural subjects like "my friends".',
          defaultPoints: 15,
          tags: ['ejemplo', 'verb-to-be'],
          sampleCorrectAnswer: { values: ['am', 'are'] },
          samplePartialOrWrongAnswer: { values: ['am', 'is'] },
        },
        {
          questionType: 'OPEN_ESSAY',
          difficulty: 'INTERMEDIATE',
          scope: 'PERSONAL',
          promptText:
            'Write 3 short sentences in English about your favorite hobby and when you practice it.',
          configJson: {
            rubricHint: 'Check subject-verb agreement, clear vocabulary and basic punctuation.',
            maxWords: 100,
          },
          explanationText:
            'Example: "My favorite hobby is playing soccer. I practice on Saturdays with my friends. It is fun and healthy."',
          defaultPoints: 20,
          tags: ['ejemplo', 'writing', 'abierta'],
          sampleCorrectAnswer: {
            text: 'My favorite hobby is drawing. I draw animals and landscapes in my notebook every afternoon. I love using bright colors.',
          },
          samplePartialOrWrongAnswer: {
            text: 'I like soccer and play with friends.',
          },
        },
      ],
    };
  }

  // Fallback genérico adaptable para Tecnología, Artística, Ética, Ed. Física u otras asignaturas
  return {
    key: 'GENERICA',
    assessmentTitle: `[Ejemplo] Evaluación en Línea: Competencias de ${subjectName}`,
    draftAssessmentTitle: `[Ejemplo] Quiz Borrador: Saberes Clave de ${subjectName}`,
    digitalTaskTitle: `[Ejemplo] Evidencia Práctica de ${subjectName} (Entrega Digital)`,
    digitalTaskDescription: `Entrega una reflexión o evidencia práctica aplicando los conceptos fundamentales vistos en ${subjectName} durante el periodo.`,
    digitalTaskCriteria:
      'Apropiación conceptual (40%), aplicación práctica (35%) y orden y puntualidad (25%).',
    instructions: `Lee cuidadosamente cada pregunta de ${subjectName}. Al enviar tu evaluación obtendrás tu calificación automática SIEE.`,
    questions: [
      {
        questionType: 'MULTIPLE_CHOICE_SINGLE',
        difficulty: 'BASIC',
        scope: 'INSTITUTIONAL',
        promptText: `En ${subjectName}, ¿cuál es el primer paso recomendado al abordar un proyecto o reto escolar en equipo?`,
        configJson: {
          options: [
            { id: 'opt_a', text: 'Comprender el objetivo y planear roles y tareas', isCorrect: true },
            { id: 'opt_b', text: 'Entregar el trabajo sin revisar las instrucciones', isCorrect: false },
            { id: 'opt_c', text: 'Trabajar sin comunicarse con los compañeros', isCorrect: false },
            { id: 'opt_d', text: 'Omitir los criterios de evaluación', isCorrect: false },
          ],
        },
        explanationText:
          'Planear el objetivo, distribuir responsabilidades y revisar criterios asegura un resultado de calidad.',
        defaultPoints: 20,
        tags: ['ejemplo', 'proyectos'],
        sampleCorrectAnswer: { selectedOptionId: 'opt_a' },
        samplePartialOrWrongAnswer: { selectedOptionId: 'opt_b' },
      },
      {
        questionType: 'MULTIPLE_CHOICE_MULTI',
        difficulty: 'INTERMEDIATE',
        scope: 'INSTITUTIONAL',
        promptText: `Selecciona las buenas prácticas de aprendizaje y trabajo colaborativo en ${subjectName}:`,
        configJson: {
          options: [
            { id: 'opt_a', text: 'Escuchar activamente las ideas de los compañeros', isCorrect: true },
            { id: 'opt_b', text: 'Verificar fuentes confiables antes de citar información', isCorrect: true },
            { id: 'opt_c', text: 'Copiar el trabajo de otra persona sin dar crédito', isCorrect: false },
            { id: 'opt_d', text: 'Entregar evidencias con buena presentación y a tiempo', isCorrect: true },
          ],
        },
        explanationText:
          'La honestidad académica, el respeto mutuo y la verificación de fuentes son pilares de toda disciplina.',
        defaultPoints: 20,
        tags: ['ejemplo', 'colaboracion'],
        sampleCorrectAnswer: { selectedOptionIds: ['opt_a', 'opt_b', 'opt_d'] },
        samplePartialOrWrongAnswer: { selectedOptionIds: ['opt_a', 'opt_b'] },
      },
      {
        questionType: 'TRUE_FALSE',
        difficulty: 'BASIC',
        scope: 'PERSONAL',
        promptText:
          'La evaluación formativa permite identificar fortalezas y oportunidades de mejora antes del cierre definitivo del periodo.',
        configJson: { correctBoolean: true },
        explanationText:
          'Verdadero. La evaluación formativa orienta el aprendizaje continuo del estudiante (Decreto 1290).',
        defaultPoints: 15,
        tags: ['ejemplo', 'siee'],
        sampleCorrectAnswer: { value: true },
        samplePartialOrWrongAnswer: { value: true },
      },
      {
        questionType: 'SHORT_ANSWER',
        difficulty: 'BASIC',
        scope: 'INSTITUTIONAL',
        promptText:
          '¿Qué palabra describe la acción de presentar como propias las ideas o textos de otra persona sin citarla?',
        configJson: {
          acceptedAnswers: ['plagio', 'el plagio'],
          ignoreAccents: true,
          caseSensitive: false,
        },
        explanationText:
          'El plagio vulnera la integridad académica; siempre debemos citar y redactar con nuestras propias palabras.',
        defaultPoints: 15,
        tags: ['ejemplo', 'integridad'],
        sampleCorrectAnswer: { text: 'plagio' },
        samplePartialOrWrongAnswer: { text: 'copia' },
      },
      {
        questionType: 'MATCHING',
        difficulty: 'INTERMEDIATE',
        scope: 'INSTITUTIONAL',
        promptText: 'Relaciona cada fase de un proyecto escolar con su acción correspondiente:',
        configJson: {
          pairs: [
            { id: 'pair_1', leftText: 'Planeación', rightText: 'Definir meta, recursos y cronograma' },
            { id: 'pair_2', leftText: 'Ejecución', rightText: 'Desarrollar el producto o solución' },
            { id: 'pair_3', leftText: 'Socialización', rightText: 'Presentar resultados y recibir aportes' },
          ],
        },
        explanationText: 'Seguir las fases ordenadamente mejora la calidad del aprendizaje práctico.',
        defaultPoints: 15,
        tags: ['ejemplo', 'metodologia'],
        sampleCorrectAnswer: {
          matches: {
            pair_1: 'Definir meta, recursos y cronograma',
            pair_2: 'Desarrollar el producto o solución',
            pair_3: 'Presentar resultados y recibir aportes',
          },
        },
        samplePartialOrWrongAnswer: {
          matches: {
            pair_1: 'Definir meta, recursos y cronograma',
            pair_2: 'Presentar resultados y recibir aportes',
            pair_3: 'Desarrollar el producto o solución',
          },
        },
      },
      {
        questionType: 'FILL_BLANKS',
        difficulty: 'BASIC',
        scope: 'PERSONAL',
        promptText: 'Completa la frase sobre hábitos de estudio:',
        configJson: {
          templateText:
            'Organizar un [horario] de estudio y tomar [apuntes|notas] claras mejora la comprensión en clase.',
          ignoreAccents: true,
          caseSensitive: false,
        },
        explanationText: 'La planificación del tiempo y la toma activa de apuntes potencian la memoria.',
        defaultPoints: 15,
        tags: ['ejemplo', 'habitos'],
        sampleCorrectAnswer: { values: ['horario', 'apuntes'] },
        samplePartialOrWrongAnswer: { values: ['horario', 'fotos'] },
      },
      {
        questionType: 'OPEN_ESSAY',
        difficulty: 'INTERMEDIATE',
        scope: 'PERSONAL',
        promptText: `Describe brevemente qué aprendizaje de ${subjectName} consideras más útil para tu vida diaria y por qué.`,
        configJson: {
          rubricHint: 'Evaluar claridad de la reflexión y relación con una situación real.',
          maxWords: 150,
        },
        explanationText: 'Conectar lo aprendido en el aula con la vida cotidiana fortalece el aprendizaje significativo.',
        defaultPoints: 20,
        tags: ['ejemplo', 'reflexion', 'abierta'],
        sampleCorrectAnswer: {
          text: `Lo que más me sirve de ${subjectName} es organizar ideas con claridad y aplicarlas en trabajos prácticos del día a día.`,
        },
        samplePartialOrWrongAnswer: {
          text: 'Me sirve para aprender cosas útiles en el colegio.',
        },
      },
    ],
  };
}

function parseArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : undefined;
}

async function main() {
  const slugFilter = parseArg('slug') || 'demo';
  const replaceExamples = process.argv.includes('--replace');
  const masterPrisma = new MasterPrismaClient();

  try {
    const tenants = await masterPrisma.tenant.findMany({
      where: {
        status: 'ACTIVE',
        deletedAt: null,
        ...(slugFilter !== 'ALL' ? { slug: slugFilter } : {}),
      },
      orderBy: { slug: 'asc' },
    });

    if (tenants.length === 0) {
      console.error(`[seed-sample-assessments] No se encontró el colegio activo "${slugFilter}".`);
      process.exit(1);
    }

    for (const tenant of tenants) {
      if (!tenant.allowOnlineAssessments) {
        await masterPrisma.tenant.update({
          where: { id: tenant.id },
          data: { allowOnlineAssessments: true },
        });
        console.log(`[${tenant.slug}] Capacidad allow_online_assessments habilitada en db_cincod.`);
      }

      const dbPass = tenant.dbPasswordEncrypted
        ? decryptCompactSecret(tenant.dbPasswordEncrypted)
        : process.env.DB_PASSWORD || '';
      const host = tenant.dbHost || process.env.DB_HOST || 'localhost';
      const port = tenant.dbPort || Number(process.env.DB_PORT || 3306);
      const user = encodeURIComponent(tenant.dbUser || process.env.DB_USER || 'root');
      const auth = dbPass ? `${user}:${encodeURIComponent(dbPass)}` : user;
      const dbUrl = `mysql://${auth}@${host}:${port}/${tenant.dbName}`;

      const prisma = new TenantPrismaClient({ datasources: { db: { url: dbUrl } } });

      try {
        const activeYear =
          (await prisma.academicYear.findFirst({ where: { status: 'VIGENTE', deletedAt: null } })) ??
          (await prisma.academicYear.findFirst({ where: { isCurrent: true, deletedAt: null } }));
        if (!activeYear) {
          console.log(`[${tenant.slug}] Sin año lectivo vigente; omitido.`);
          continue;
        }

        const periods = await prisma.academicPeriod.findMany({
          where: { academicYearId: activeYear.id },
          orderBy: { periodNumber: 'asc' },
        });
        const targetPeriod = periods.find((p) => p.status === 'OPEN') ?? periods[0];
        if (!targetPeriod) {
          console.log(`[${tenant.slug}] Sin periodos académicos en ${activeYear.name}; omitido.`);
          continue;
        }

        const scaleRow =
          (await prisma.gradingScaleConfig.findFirst({
            where: { isActive: true },
            orderBy: { createdAt: 'asc' },
          })) ?? (await prisma.gradingScaleConfig.findFirst({ orderBy: { createdAt: 'asc' } }));

        const scaleConfig = {
          minScore: scaleRow ? Number(scaleRow.minScore) : 1,
          maxScore: scaleRow ? Number(scaleRow.maxScore) : 5,
          decimalPlaces: scaleRow?.decimalPlaces ?? 2,
          roundingMode: (scaleRow?.roundingMode ?? 'HALF_UP') as
            | 'HALF_UP'
            | 'TRUNCATE'
            | 'CEIL'
            | 'NONE',
        };

        if (replaceExamples) {
          const oldExampleActivities = await prisma.gradeActivity.findMany({
            where: { title: { startsWith: '[Ejemplo]' } },
            select: { id: true },
          });
          if (oldExampleActivities.length > 0) {
            await prisma.gradeActivity.deleteMany({
              where: { id: { in: oldExampleActivities.map((a) => a.id) } },
            });
          }

          const allBank = await prisma.questionBankItem.findMany({
            where: { deletedAt: null },
            select: { id: true, tagsJson: true },
          });
          const exampleBankIds = allBank
            .filter(
              (item) => Array.isArray(item.tagsJson) && item.tagsJson.includes('ejemplo'),
            )
            .map((item) => item.id);
          if (exampleBankIds.length > 0) {
            await prisma.questionBankItem.deleteMany({
              where: { id: { in: exampleBankIds } },
            });
          }
          console.log(
            `[${tenant.slug}] Limpieza --replace: ${oldExampleActivities.length} actividad(es) y ${exampleBankIds.length} pregunta(s) de ejemplo eliminadas.`,
          );
        }

        const [assignments, adminUser, globalComponents, enrollments] = await Promise.all([
          prisma.teacherAssignment.findMany({
            where: {
              isActive: true,
              academicGroup: { academicYearId: activeYear.id, deletedAt: null, isActive: true },
              teacher: { deletedAt: null, user: { status: 'ACTIVE', deletedAt: null } },
            },
            include: {
              teacher: { include: { user: true } },
              subject: { include: { area: true } },
              academicGroup: { include: { gradeLevel: true } },
            },
            orderBy: [
              { academicGroup: { gradeLevel: { sortOrder: 'asc' } } },
              { academicGroup: { code: 'asc' } },
              { subject: { name: 'asc' } },
            ],
          }),
          prisma.user.findFirst({
            where: {
              status: 'ACTIVE',
              deletedAt: null,
              userRoles: { some: { role: { code: { in: ['SCHOOL_ADMIN', 'RECTOR'] } } } },
            },
            select: { id: true, firstName: true, lastName: true },
          }),
          prisma.evaluationComponent.findMany({
            where: { scheme: { scopeType: 'GLOBAL', isActive: true } },
            orderBy: { sortOrder: 'asc' },
          }),
          prisma.enrollment.findMany({
            where: {
              academicYearId: activeYear.id,
              status: 'MATRICULADO',
              deletedAt: null,
            },
            include: {
              student: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  studentCode: true,
                  hasPiar: true,
                },
              },
            },
            orderBy: { enrolledAt: 'asc' },
          }),
        ]);

        if (assignments.length === 0) {
          console.log(`[${tenant.slug}] Sin cargas docentes activas; omitido.`);
          continue;
        }

        const enrollmentsByGroup = new Map<string, typeof enrollments>();
        for (const enr of enrollments) {
          const list = enrollmentsByGroup.get(enr.academicGroupId) ?? [];
          list.push(enr);
          enrollmentsByGroup.set(enr.academicGroupId, list);
        }

        // Priorizar cargas no-preescolar con estudiantes matriculados, y ordenar para incluir SEXTO y materias troncales
        const nonPreescolar = assignments.filter(
          (a) => a.academicGroup.gradeLevel.educationLevel !== 'PREESCOLAR',
        );
        const pool = nonPreescolar.length > 0 ? nonPreescolar : assignments;

        const priorityScore = (a: (typeof assignments)[number]): number => {
          const nSub = normalizeText(a.subject.name);
          const nGrade = normalizeText(a.academicGroup.gradeLevel.name);
          const hasStudents = (enrollmentsByGroup.get(a.academicGroupId)?.length ?? 0) > 0;
          let score = hasStudents ? 100 : 0;
          if (nGrade.includes('sexto')) score += 30;
          if (nSub.includes('cienc') && nSub.includes('natur')) score += 25;
          else if (nSub.includes('matemat')) score += 24;
          else if (nSub.includes('lengua') || nSub.includes('castell')) score += 23;
          else if (nSub.includes('social')) score += 22;
          else if (nSub.includes('ingles')) score += 21;
          else if (nSub.includes('tecnolog') || nSub.includes('inform')) score += 18;
          return score;
        };

        const sortedPool = [...pool].sort((a, b) => priorityScore(b) - priorityScore(a));

        // Seleccionar hasta 8 asignaturas distintas para poblar el Banco de Preguntas
        const representativeBySubject = new Map<string, (typeof assignments)[number]>();
        for (const load of sortedPool) {
          if (!representativeBySubject.has(load.subjectId) && representativeBySubject.size < 8) {
            representativeBySubject.set(load.subjectId, load);
          }
        }

        // =========================================================================
        // 1. POBLAR BANCO DE PREGUNTAS REUTILIZABLE (7 tipos x hasta 8 asignaturas)
        // =========================================================================
        let bankCreated = 0;
        let bankSkipped = 0;
        const bankBySubjectId = new Map<
          string,
          Array<{
            id: string;
            blueprint: SeedQuestionBlueprint;
          }>
        >();
        const bankByTypeCount: Record<string, number> = {};

        for (const [subjectId, repLoad] of representativeBySubject.entries()) {
          const catalog = getCatalogForSubject(repLoad.subject.name);
          const subjectBankEntries: Array<{ id: string; blueprint: SeedQuestionBlueprint }> = [];

          for (let qIdx = 0; qIdx < catalog.questions.length; qIdx += 1) {
            const q = catalog.questions[qIdx];
            // Las primeras 5 preguntas se asocian al grado representativo (ej. SEXTO);
            // las últimas 2 quedan abiertas a "cualquier grado" (gradeLevelId: null) para reutilizar en todos los grados.
            const targetGradeId = qIdx < 5 ? repLoad.academicGroup.gradeLevelId : null;
            const authorId =
              q.scope === 'INSTITUTIONAL' && adminUser ? adminUser.id : repLoad.teacher.userId;

            const existing = await prisma.questionBankItem.findFirst({
              where: {
                subjectId,
                promptText: q.promptText,
                deletedAt: null,
              },
              select: { id: true },
            });

            if (existing) {
              bankSkipped += 1;
              subjectBankEntries.push({ id: existing.id, blueprint: q });
              continue;
            }

            const createdQ = await prisma.questionBankItem.create({
              data: {
                subjectId,
                gradeLevelId: targetGradeId,
                authorUserId: authorId,
                scope: q.scope,
                questionType: q.questionType,
                difficulty: q.difficulty,
                promptText: q.promptText,
                configJson: q.configJson as unknown as Prisma.InputJsonValue,
                explanationText: q.explanationText,
                defaultPoints: q.defaultPoints,
                tagsJson: q.tags as unknown as Prisma.InputJsonValue,
                isActive: true,
              },
            });

            bankCreated += 1;
            bankByTypeCount[q.questionType] = (bankByTypeCount[q.questionType] ?? 0) + 1;
            subjectBankEntries.push({ id: createdQ.id, blueprint: q });
          }

          bankBySubjectId.set(subjectId, subjectBankEntries);
        }

        // =========================================================================
        // 2. CREAR EVALUACIONES EN LÍNEA (PUBLISHED + DRAFT) + ENTREGAS DIGITALES
        // =========================================================================
        const examComp =
          globalComponents.find((c) => c.isPeriodExam) ??
          globalComponents[globalComponents.length - 1] ??
          null;
        const regularComp =
          globalComponents.find((c) => !c.isPeriodExam) ?? globalComponents[0] ?? null;

        const now = new Date();
        const yesterday = new Date(now.getTime() - 24 * 3600 * 1000);
        const in21Days = new Date(now.getTime() + 21 * 24 * 3600 * 1000);
        const in14Days = new Date(now.getTime() + 14 * 24 * 3600 * 1000);

        // Elegir hasta 6 cargas variadas (distintas asignaturas) para evaluaciones PUBLISHED
        // y 2 adicionales para evaluaciones DRAFT
        const selectedForPublished: Array<(typeof assignments)[number]> = [];
        const selectedForDraft: Array<(typeof assignments)[number]> = [];
        const usedSubjectForPublished = new Set<string>();
        const usedLoadIds = new Set<string>();

        for (const load of sortedPool) {
          if (selectedForPublished.length >= 6) break;
          if (usedSubjectForPublished.has(load.subjectId)) continue;
          if (!bankBySubjectId.has(load.subjectId)) continue;
          usedSubjectForPublished.add(load.subjectId);
          usedLoadIds.add(load.id);
          selectedForPublished.push(load);
        }

        for (const load of sortedPool) {
          if (selectedForDraft.length >= 2) break;
          if (usedLoadIds.has(load.id)) continue;
          if (!bankBySubjectId.has(load.subjectId)) continue;
          usedLoadIds.add(load.id);
          selectedForDraft.push(load);
        }

        let assessmentsCreated = 0;
        let assessmentsSkipped = 0;
        let attemptsCreated = 0;
        let digitalSubmissionsCreated = 0;
        const createdSummaryLines: string[] = [];

        const createSampleAssessmentForLoad = async (
          load: (typeof assignments)[number],
          status: 'PUBLISHED' | 'DRAFT',
          includeOpenEssay: boolean,
          seedAttempts: boolean,
        ) => {
          const catalog = getCatalogForSubject(load.subject.name);
          const bankItems = bankBySubjectId.get(load.subjectId) ?? [];
          if (bankItems.length === 0) return;

          const title =
            status === 'PUBLISHED' ? catalog.assessmentTitle : catalog.draftAssessmentTitle;

          const existingAct = await prisma.gradeActivity.findFirst({
            where: {
              teacherAssignmentId: load.id,
              academicPeriodId: targetPeriod.id,
              title,
              deletedAt: null,
            },
            include: { onlineAssessment: true },
          });

          if (existingAct?.onlineAssessment) {
            assessmentsSkipped += 1;
            return;
          }

          // Seleccionar preguntas del banco para esta evaluación
          const autoQuestions = bankItems.filter((b) => b.blueprint.questionType !== 'OPEN_ESSAY');
          const essayQuestion = bankItems.find((b) => b.blueprint.questionType === 'OPEN_ESSAY');

          const pickedQuestions =
            status === 'DRAFT'
              ? autoQuestions.slice(0, 4)
              : includeOpenEssay && essayQuestion
                ? [...autoQuestions.slice(0, 4), essayQuestion]
                : autoQuestions.slice(0, 6);

          // Repartir exactamente 100 puntos
          const count = pickedQuestions.length;
          const basePts = Math.floor((100 / count) * 100) / 100;
          const pointsList = pickedQuestions.map((_, i) =>
            i === count - 1
              ? Number((100 - basePts * (count - 1)).toFixed(2))
              : Number(basePts.toFixed(2)),
          );
          const totalPoints = Number(pointsList.reduce((acc, p) => acc + p, 0).toFixed(2));

          // Buscar desempeños del periodo para vincular la actividad automáticamente
          const matchingPerfs = await prisma.learningPerformance.findMany({
            where: {
              academicPeriodId: targetPeriod.id,
              subjectId: load.subjectId,
              deletedAt: null,
              OR: [{ teacherAssignmentId: load.id }, { gradeLevelId: load.academicGroup.gradeLevelId }],
            },
            take: 2,
            select: { id: true },
          });

          const activity =
            existingAct ??
            (await prisma.gradeActivity.create({
              data: {
                teacherAssignmentId: load.id,
                academicPeriodId: targetPeriod.id,
                evaluationComponentId: examComp?.id ?? regularComp?.id ?? null,
                activityKind:
                  tenant.gradingProfile === 'PARTIAL_SIMPLE' ? 'PARTIAL' : 'COMPONENT_ACTIVITY',
                activityCategory: status === 'PUBLISHED' ? 'EVALUACION_PERIODO' : 'QUIZ_EVALUACION',
                deliveryMode: 'EVALUACION_EN_LINEA',
                isPeriodExam: status === 'PUBLISHED',
                title,
                description: catalog.instructions,
                evaluationCriteria:
                  'Conversión automática del puntaje obtenido (0–100 pts) a la escala institucional SIEE con sincronización directa a Planilla 5D.',
                piarAdaptationNote:
                  'Los estudiantes con PIAR reciben automáticamente +25% de tiempo adicional en la plataforma.',
                weightPct: 100,
                availableFrom: status === 'PUBLISHED' ? yesterday : null,
                dueDate: in21Days,
                isVisibleToStudents: true,
                orderIndex: status === 'PUBLISHED' ? 10 : 11,
              },
            }));

          if (matchingPerfs.length > 0) {
            await prisma.gradeActivityPerformanceLink.createMany({
              data: matchingPerfs.map((p) => ({
                activityId: activity.id,
                learningPerformanceId: p.id,
              })),
              skipDuplicates: true,
            });
          }

          const assessment = await prisma.onlineAssessment.create({
            data: {
              activityId: activity.id,
              status,
              instructions: catalog.instructions,
              opensAt: status === 'PUBLISHED' ? yesterday : null,
              closesAt: in21Days,
              timeLimitMinutes: status === 'PUBLISHED' ? 30 : 20,
              piarExtraTimePct: 25,
              maxAttempts: status === 'PUBLISHED' ? 2 : 1,
              attemptGradingRule: 'HIGHEST',
              scoreConversionMode: 'PROPORTIONAL_FLOOR',
              shuffleQuestions: true,
              shuffleOptions: true,
              feedbackMode: 'IMMEDIATE',
              autoSyncToGradebook: true,
              totalPoints,
              publishedAt: status === 'PUBLISHED' ? yesterday : null,
            },
          });

          const createdQuestions: Array<{
            id: string;
            points: number;
            blueprint: SeedQuestionBlueprint;
          }> = [];

          for (let i = 0; i < pickedQuestions.length; i += 1) {
            const item = pickedQuestions[i];
            const pts = pointsList[i];
            const createdAq = await prisma.onlineAssessmentQuestion.create({
              data: {
                assessmentId: assessment.id,
                sourceQuestionId: item.id,
                orderIndex: i + 1,
                points: pts,
                questionType: item.blueprint.questionType,
                promptText: item.blueprint.promptText,
                configJson: item.blueprint.configJson as unknown as Prisma.InputJsonValue,
                explanationText: item.blueprint.explanationText,
              },
            });
            createdQuestions.push({ id: createdAq.id, points: pts, blueprint: item.blueprint });
          }

          assessmentsCreated += 1;

          // Sembrar intentos de estudiantes reales en las primeras evaluaciones PUBLISHED
          let seededForThis = 0;
          if (seedAttempts && status === 'PUBLISHED') {
            const groupEnrollments = enrollmentsByGroup.get(load.academicGroupId) ?? [];
            const sampleEnrollments = groupEnrollments.slice(0, Math.min(3, groupEnrollments.length));

            for (let sIdx = 0; sIdx < sampleEnrollments.length; sIdx += 1) {
              const enr = sampleEnrollments[sIdx];
              const isHighScore = sIdx === 0;
              const isPendingOpenEssay = includeOpenEssay && sIdx === 2;

              const startedAt = new Date(now.getTime() - (6 - sIdx) * 3600 * 1000);
              const submittedAt = new Date(startedAt.getTime() + (12 + sIdx * 3) * 60 * 1000);

              let earnedPoints = 0;
              let hasPendingManual = false;

              const answerRecords: Array<{
                assessmentQuestionId: string;
                answerPayloadJson: Prisma.InputJsonValue;
                isCorrect: boolean | null;
                earnedPoints: number | null;
                maxPoints: number;
                autoGraded: boolean;
                manualFeedback: string | null;
              }> = [];

              for (const aq of createdQuestions) {
                const payload = isHighScore
                  ? aq.blueprint.sampleCorrectAnswer
                  : aq.blueprint.samplePartialOrWrongAnswer;
                const graded = gradeSingleQuestion(
                  aq.blueprint.questionType,
                  aq.blueprint.configJson,
                  payload,
                  aq.points,
                );

                if (!graded.autoGraded) {
                  if (isPendingOpenEssay) {
                    hasPendingManual = true;
                    answerRecords.push({
                      assessmentQuestionId: aq.id,
                      answerPayloadJson: payload as unknown as Prisma.InputJsonValue,
                      isCorrect: null,
                      earnedPoints: null,
                      maxPoints: aq.points,
                      autoGraded: false,
                      manualFeedback: null,
                    });
                  } else {
                    const manualPts = isHighScore
                      ? aq.points
                      : Number((aq.points * 0.8).toFixed(2));
                    earnedPoints += manualPts;
                    answerRecords.push({
                      assessmentQuestionId: aq.id,
                      answerPayloadJson: payload as unknown as Prisma.InputJsonValue,
                      isCorrect: isHighScore,
                      earnedPoints: manualPts,
                      maxPoints: aq.points,
                      autoGraded: false,
                      manualFeedback: isHighScore
                        ? 'Excelente argumentación, clara y completa.'
                        : 'Buena idea central; puedes profundizar con un ejemplo adicional.',
                    });
                  }
                } else {
                  earnedPoints += graded.earnedPoints ?? 0;
                  answerRecords.push({
                    assessmentQuestionId: aq.id,
                    answerPayloadJson: payload as unknown as Prisma.InputJsonValue,
                    isCorrect: graded.isCorrect,
                    earnedPoints: graded.earnedPoints,
                    maxPoints: aq.points,
                    autoGraded: true,
                    manualFeedback: null,
                  });
                }
              }

              earnedPoints = Number(earnedPoints.toFixed(2));
              const conv = convertPointsToSieeScale(
                earnedPoints,
                totalPoints,
                scaleConfig,
                'PROPORTIONAL_FLOOR',
              );

              const attemptStatus = hasPendingManual
                ? 'PENDING_MANUAL_REVIEW'
                : includeOpenEssay
                  ? 'GRADED'
                  : 'AUTO_GRADED';

              const attempt = await prisma.onlineAssessmentAttempt.create({
                data: {
                  assessmentId: assessment.id,
                  enrollmentId: enr.id,
                  attemptNumber: 1,
                  status: attemptStatus,
                  startedAt,
                  expiresAt: new Date(startedAt.getTime() + 30 * 60 * 1000),
                  submittedAt,
                  questionOrderJson: createdQuestions.map((q) => q.id) as unknown as Prisma.InputJsonValue,
                  earnedPoints,
                  maxPoints: totalPoints,
                  percentageScore: conv.percentage,
                  scaledScore: conv.scaledScore,
                  hasPendingManualReview: hasPendingManual,
                  gradedAt: hasPendingManual ? null : submittedAt,
                  gradedById: hasPendingManual ? null : load.teacher.userId,
                  teacherFeedback: hasPendingManual
                    ? null
                    : isHighScore
                      ? 'Excelente desempeño en la evaluación en línea.'
                      : 'Buen avance; repasa la retroalimentación de las preguntas con error.',
                  syncedToGradebookAt: hasPendingManual ? null : submittedAt,
                },
              });

              await prisma.onlineAssessmentAnswer.createMany({
                data: answerRecords.map((r) => ({
                  attemptId: attempt.id,
                  assessmentQuestionId: r.assessmentQuestionId,
                  answerPayloadJson: r.answerPayloadJson,
                  isCorrect: r.isCorrect,
                  earnedPoints: r.earnedPoints,
                  maxPoints: r.maxPoints,
                  autoGraded: r.autoGraded,
                  manualFeedback: r.manualFeedback,
                  answeredAt: submittedAt,
                })),
              });

              // Sincronizar calificación automática a Planilla 5D cuando no hay pregunta abierta pendiente
              if (!hasPendingManual) {
                await prisma.activityScore.upsert({
                  where: {
                    activityId_enrollmentId: {
                      activityId: activity.id,
                      enrollmentId: enr.id,
                    },
                  },
                  create: {
                    activityId: activity.id,
                    enrollmentId: enr.id,
                    score: conv.scaledScore,
                    observations: 'Sincronizado automáticamente desde Evaluación en Línea',
                    gradedById: load.teacher.userId,
                  },
                  update: {
                    score: conv.scaledScore,
                    observations: 'Sincronizado automáticamente desde Evaluación en Línea',
                    gradedById: load.teacher.userId,
                  },
                });
              }

              attemptsCreated += 1;
              seededForThis += 1;
            }
          }

          createdSummaryLines.push(
            `  + [${status.padEnd(9)}] ${load.academicGroup.gradeLevel.name} ${load.academicGroup.code} · ${load.subject.name} · ${createdQuestions.length} preg. (${totalPoints} pts)${includeOpenEssay ? ' [incluye abierta]' : ''}${seededForThis > 0 ? ` · ${seededForThis} intento(s)` : ''}`,
          );
        };

        for (let i = 0; i < selectedForPublished.length; i += 1) {
          const load = selectedForPublished[i];
          const includeOpenEssay = i === 1 || i === 3;
          const seedAttempts = i < 3;
          await createSampleAssessmentForLoad(load, 'PUBLISHED', includeOpenEssay, seedAttempts);
        }

        for (const load of selectedForDraft) {
          await createSampleAssessmentForLoad(load, 'DRAFT', false, false);
        }

        // =========================================================================
        // 3. COMPLETAR ACTIVIDADES EVALUACION_EN_LINEA HUÉRFANAS (DE PLANEACIONES)
        // =========================================================================
        const orphanOnlineActivities = await prisma.gradeActivity.findMany({
          where: {
            academicPeriodId: targetPeriod.id,
            deliveryMode: 'EVALUACION_EN_LINEA',
            deletedAt: null,
            onlineAssessment: null,
          },
          include: {
            teacherAssignment: {
              include: {
                subject: true,
                academicGroup: { include: { gradeLevel: true } },
              },
            },
          },
        });

        let orphansConfigured = 0;
        for (const orphan of orphanOnlineActivities) {
          const subjId = orphan.teacherAssignment.subjectId;
          const bankItems = bankBySubjectId.get(subjId);
          const catalog = getCatalogForSubject(orphan.teacherAssignment.subject.name);
          const sourceQuestions =
            bankItems && bankItems.length > 0
              ? bankItems
                  .filter((b) => b.blueprint.questionType !== 'OPEN_ESSAY')
                  .slice(0, 5)
                  .map((b) => ({ sourceId: b.id, bp: b.blueprint }))
              : catalog.questions
                  .filter((q) => q.questionType !== 'OPEN_ESSAY')
                  .slice(0, 5)
                  .map((bp) => ({ sourceId: null as string | null, bp }));

          const assessment = await prisma.onlineAssessment.create({
            data: {
              activityId: orphan.id,
              status: 'PUBLISHED',
              instructions: catalog.instructions,
              opensAt: yesterday,
              closesAt: in21Days,
              timeLimitMinutes: 30,
              piarExtraTimePct: 25,
              maxAttempts: 2,
              attemptGradingRule: 'HIGHEST',
              scoreConversionMode: 'PROPORTIONAL_FLOOR',
              shuffleQuestions: true,
              shuffleOptions: true,
              feedbackMode: 'IMMEDIATE',
              autoSyncToGradebook: true,
              totalPoints: 100,
              publishedAt: yesterday,
            },
          });

          for (let i = 0; i < sourceQuestions.length; i += 1) {
            const sq = sourceQuestions[i];
            await prisma.onlineAssessmentQuestion.create({
              data: {
                assessmentId: assessment.id,
                sourceQuestionId: sq.sourceId,
                orderIndex: i + 1,
                points: 20,
                questionType: sq.bp.questionType,
                promptText: sq.bp.promptText,
                configJson: sq.bp.configJson as unknown as Prisma.InputJsonValue,
                explanationText: sq.bp.explanationText,
              },
            });
          }
          orphansConfigured += 1;
          createdSummaryLines.push(
            `  + [PUBLISHED] (Planeación) ${orphan.teacherAssignment.academicGroup.gradeLevel.name} ${orphan.teacherAssignment.academicGroup.code} · ${orphan.teacherAssignment.subject.name} · ${sourceQuestions.length} preg. (100 pts)`,
          );
        }

        // =========================================================================
        // 4. SEMBRAR 2 ACTIVIDADES DE ENTREGA DIGITAL CON ENTREGAS DE EJEMPLO
        // =========================================================================
        for (let i = 0; i < Math.min(2, selectedForPublished.length); i += 1) {
          const load = selectedForPublished[i];
          const catalog = getCatalogForSubject(load.subject.name);

          const existsDigital = await prisma.gradeActivity.findFirst({
            where: {
              teacherAssignmentId: load.id,
              academicPeriodId: targetPeriod.id,
              title: catalog.digitalTaskTitle,
              deletedAt: null,
            },
            select: { id: true },
          });
          if (existsDigital) continue;

          const digitalAct = await prisma.gradeActivity.create({
            data: {
              teacherAssignmentId: load.id,
              academicPeriodId: targetPeriod.id,
              evaluationComponentId: regularComp?.id ?? null,
              activityKind:
                tenant.gradingProfile === 'PARTIAL_SIMPLE' ? 'PARTIAL' : 'COMPONENT_ACTIVITY',
              activityCategory: 'EXPOSICION_PROYECTO',
              deliveryMode: 'ENTREGA_DIGITAL',
              isPeriodExam: false,
              title: catalog.digitalTaskTitle,
              description: catalog.digitalTaskDescription,
              evaluationCriteria: catalog.digitalTaskCriteria,
              piarAdaptationNote:
                'Puede enviar resumen visual o respuesta breve en puntos numerados.',
              weightPct: 100,
              availableFrom: yesterday,
              dueDate: in14Days,
              allowLateSubmission: true,
              isVisibleToStudents: true,
              orderIndex: 12,
            },
          });

          const groupEnrollments = enrollmentsByGroup.get(load.academicGroupId) ?? [];
          for (let sIdx = 0; sIdx < Math.min(2, groupEnrollments.length); sIdx += 1) {
            const enr = groupEnrollments[sIdx];
            const isGraded = sIdx === 0;
            const submittedAt = new Date(now.getTime() - (sIdx + 1) * 5 * 3600 * 1000);

            await prisma.studentActivitySubmission.create({
              data: {
                activityId: digitalAct.id,
                enrollmentId: enr.id,
                status: isGraded ? 'GRADED' : 'SUBMITTED',
                textResponse: isGraded
                  ? `Entrega completa de ${enr.student.firstName}: desarrollé el análisis paso a paso incluyendo ejemplos concretos del entorno escolar y tres conclusiones claras.`
                  : `Entrega de ${enr.student.firstName}: adjunto mi respuesta con las observaciones realizadas en casa y el análisis solicitado para la actividad.`,
                submittedAt,
                gradedAt: isGraded ? now : null,
                gradedById: isGraded ? load.teacher.userId : null,
                teacherFeedback: isGraded
                  ? 'Excelente trabajo, muy organizado y con argumentos claros.'
                  : null,
              },
            });

            if (isGraded) {
              await prisma.activityScore.upsert({
                where: {
                  activityId_enrollmentId: {
                    activityId: digitalAct.id,
                    enrollmentId: enr.id,
                  },
                },
                create: {
                  activityId: digitalAct.id,
                  enrollmentId: enr.id,
                  score: Math.min(scaleConfig.maxScore, Number((scaleConfig.maxScore * 0.92).toFixed(2))),
                  observations: 'Calificada desde Entregas Digitales',
                  gradedById: load.teacher.userId,
                },
                update: {
                  score: Math.min(scaleConfig.maxScore, Number((scaleConfig.maxScore * 0.92).toFixed(2))),
                },
              });
            }
            digitalSubmissionsCreated += 1;
          }
        }

        const [totalBank, totalAssessments, totalAttempts] = await Promise.all([
          prisma.questionBankItem.count({ where: { deletedAt: null } }),
          prisma.onlineAssessment.count(),
          prisma.onlineAssessmentAttempt.count(),
        ]);

        console.log(`\n[${tenant.slug}] === Resumen de carga (${activeYear.yearCode} · ${targetPeriod.name}) ===`);
        console.log(
          `  Banco de preguntas: +${bankCreated} nuevas (${bankSkipped} ya existían) · Total activas: ${totalBank}`,
        );
        console.log('  Por tipo de pregunta creadas:', bankByTypeCount);
        console.log(
          `  Evaluaciones en línea: +${assessmentsCreated} nuevas + ${orphansConfigured} de planeaciones (${assessmentsSkipped} ya existían) · Total: ${totalAssessments}`,
        );
        console.log(
          `  Intentos de estudiantes: +${attemptsCreated} nuevos · Total: ${totalAttempts} · Entregas digitales ejemplo: +${digitalSubmissionsCreated}`,
        );
        if (createdSummaryLines.length > 0) {
          console.log('\nEvaluaciones configuradas:');
          for (const line of createdSummaryLines) console.log(line);
        }
      } finally {
        await prisma.$disconnect();
      }
    }
  } finally {
    await masterPrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[seed-sample-assessments] ERROR:', err);
  process.exit(1);
});
