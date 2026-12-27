import 'dotenv/config';
import type { Prisma } from '../apps/backend/node_modules/@prisma/client-tenant';
import { PrismaClient as MasterPrismaClient } from '../apps/backend/node_modules/@prisma/client-master';
import { PrismaClient as TenantPrismaClient } from '../apps/backend/node_modules/@prisma/client-tenant';
import { extractPerformanceCodeSortOrder } from '@cincod/shared-validation';
import { decryptCompactSecret } from './lib/crypto-helper';

interface PlanBlueprint {
  unitTitle: string;
  standardsDba: string;
  learningObjectives: string;
  thematicUnits: string;
  methodology: string;
  resources: string;
  evaluationCriteria: string;
  piarStrategies: string;
  performances: Array<{
    code: string;
    title: string;
    description: string;
    dimension: string;
    isPiarAdapted?: boolean;
    piarNotes?: string;
  }>;
  activities: Array<{
    title: string;
    activityCategory:
      | 'TAREA'
      | 'TRABAJO_CLASE'
      | 'EXPOSICION_PROYECTO'
      | 'QUIZ_EVALUACION'
      | 'EVALUACION_PERIODO'
      | 'NIVELACION';
    deliveryMode: 'PRESENCIAL_FISICA' | 'ENTREGA_DIGITAL' | 'EVALUACION_EN_LINEA';
    isPeriodExam?: boolean;
    description: string;
    evaluationCriteria: string;
    piarAdaptationNote?: string;
    linkedCodes: string[];
  }>;
}

function getBlueprintForSubject(subjectName: string, gradeName: string): PlanBlueprint {
  const norm = subjectName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (norm.includes('matemat') || norm.includes('geometr') || norm.includes('estadist') || norm.includes('calculo')) {
    return {
      unitTitle: `Pensamiento Numérico, Variacional y Resolución de Problemas — ${gradeName}`,
      standardsDba:
        'DBA MEN Matemáticas: Interpreta, formula y resuelve problemas en contextos cotidianos y escolares utilizando operaciones, propiedades numéricas, representaciones gráficas y razonamiento lógico-matemático.',
      learningObjectives:
        '1. Modelar situaciones reales mediante expresiones numéricas y gráficas.\n2. Justificar procedimientos de cálculo y validar resultados con sentido crítico.\n3. Fortalecer la autonomía en la resolución de problemas de varios pasos.',
      thematicUnits:
        '• Semana 1–3: Operaciones, propiedades y estimación en contexto.\n• Semana 4–6: Proporcionalidad, relaciones y patrones de variación.\n• Semana 7–8: Representación de datos, tablas y gráficos estadísticos.\n• Semana 9–10: Proyecto integrador y evaluación acumulativa de periodo.',
      methodology:
        'Aprendizaje basado en problemas (ABP), trabajo cooperativo en estaciones de cálculo, uso de material concreto/visual y retroalimentación formativa continua en aula.',
      resources:
        'Guías impresas MEN, cuaderno de trabajo, regla, material manipulativo, plataforma CINCO D y talleres interactivos.',
      evaluationCriteria:
        'Se valora el planteamiento del problema (35%), la precisión del procedimiento (35%), la argumentación de respuestas (15%) y la participación y entrega oportuna (15%).',
      piarStrategies:
        'Guías con enunciados fragmentados en pasos numerados, apoyo de tabla de fórmulas visuales, reducción controlada de ítems repetitivos y 25% de tiempo adicional en evaluaciones (Decreto 1421).',
      performances: [
        {
          code: 'DES-01',
          title: 'Planteamiento y solución de problemas matemáticos en contexto',
          description:
            'Formula y resuelve problemas cotidianos seleccionando estrategias de cálculo pertinentes y verificando la coherencia de los resultados obtenidos.',
          dimension: 'COGNITIVO',
        },
        {
          code: 'DES-02',
          title: 'Representación gráfica y análisis de relaciones numéricas',
          description:
            'Construye e interpreta tablas, esquemas y representaciones numéricas para comunicar procedimientos matemáticos con claridad y orden.',
          dimension: 'PROCEDIMENTAL',
        },
        {
          code: 'PIAR-01',
          title: 'Resolución guiada de situaciones numéricas cotidianas (PIAR)',
          description:
            'Resuelve situaciones numéricas de un paso con apoyo visual, ejemplos modelados y acompañamiento docente en contextos familiares.',
          dimension: 'COGNITIVO',
          isPiarAdapted: true,
          piarNotes: 'Evaluación con apoyo gráfico, ejemplos paso a paso y tiempo extendido.',
        },
      ],
      activities: [
        {
          title: 'Taller aplicado: Problemas de la vida cotidiana',
          activityCategory: 'TRABAJO_CLASE',
          deliveryMode: 'PRESENCIAL_FISICA',
          description:
            'En parejas, resolver los 5 retos de compras, medidas y tiempos en el cuaderno, explicando paso a paso la estrategia elegida.',
          evaluationCriteria: 'Comprensión del enunciado, procedimiento ordenado y respuesta con unidades.',
          piarAdaptationNote: 'Resolver los puntos 1 al 3 con plantilla guiada de pasos.',
          linkedCodes: ['DES-01'],
        },
        {
          title: 'Guía de análisis de gráficas y tablas (Entrega digital)',
          activityCategory: 'TAREA',
          deliveryMode: 'ENTREGA_DIGITAL',
          description:
            'Realizar una encuesta corta en casa sobre hábitos de lectura o deporte, elaborar la tabla de frecuencias y subir foto o PDF con 3 conclusiones.',
          evaluationCriteria: 'Exactitud en el conteo, claridad gráfica y pertinencia de las conclusiones.',
          linkedCodes: ['DES-02'],
        },
        {
          title: 'Evaluación Acumulativa de Periodo en Línea',
          activityCategory: 'EVALUACION_PERIODO',
          deliveryMode: 'EVALUACION_EN_LINEA',
          isPeriodExam: true,
          description:
            'Prueba tipo Saber con preguntas de selección múltiple, relación y respuesta corta sobre los contenidos del periodo.',
          evaluationCriteria: 'Calificación automática SIEE según porcentaje de aciertos.',
          piarAdaptationNote: 'Cuenta automáticamente con +25% de tiempo adicional en plataforma.',
          linkedCodes: ['DES-01', 'DES-02'],
        },
      ],
    };
  }

  if (norm.includes('lengua') || norm.includes('espanol') || norm.includes('castell') || norm.includes('lectur')) {
    return {
      unitTitle: `Comprensión Lectora Crítica y Producción Textual — ${gradeName}`,
      standardsDba:
        'DBA MEN Lenguaje: Comprende diversos tipos de texto (narrativos, informativos y argumentativos) identificando intención comunicativa, ideas principales y recursos del lenguaje; produce textos coherentes aplicando normas ortográficas.',
      learningObjectives:
        '1. Fortalecer la lectura inferencial y crítica de textos escolares y literarios.\n2. Planear, redactar y revisar textos breves con cohesión y buena ortografía.\n3. Expresar ideas oralmente con claridad y respeto en debates de aula.',
      thematicUnits:
        '• Semana 1–3: Estrategias de lectura literal, inferencial y crítica.\n• Semana 4–6: Tipología textual: crónica, texto informativo y reseña.\n• Semana 7–8: Ortografía aplicada, signos de puntuación y conectores.\n• Semana 9–10: Socialización oral de producciones y evaluación de periodo.',
      methodology:
        'Talleres de lectura compartida, escritura por procesos (planeación, borrador, revisión y versión final), círculos de lectura y rúbricas de coevaluación.',
      resources:
        'Antología literaria escolar, diccionario, biblioteca institucional, fichas de lectura y plataforma CINCO D.',
      evaluationCriteria:
        'Coherencia y estructura textual (40%), comprensión lectora demostrada (30%), ortografía y presentación (15%) y participación respetuosa en clase (15%).',
      piarStrategies:
        'Lecturas con tipografía ampliada y glosario ilustrado, posibilidad de sustentación oral complementaria y organizadores gráficos para estructurar párrafos.',
      performances: [
        {
          code: 'DES-01',
          title: 'Comprensión literal e inferencial de textos diversos',
          description:
            'Identifica la estructura, intención comunicativa e ideas principales de textos narrativos e informativos respondiendo preguntas inferenciales con argumentos.',
          dimension: 'COMUNICATIVO',
        },
        {
          code: 'DES-02',
          title: 'Producción escrita coherente con uso adecuado de ortografía',
          description:
            'Redacta textos propios respetando el proceso de planeación y revisión, empleando conectores, puntuación y ortografía acordes a su grado.',
          dimension: 'PROCEDIMENTAL',
        },
      ],
      activities: [
        {
          title: 'Taller de lectura crítica y mapa de ideas',
          activityCategory: 'TRABAJO_CLASE',
          deliveryMode: 'PRESENCIAL_FISICA',
          description:
            'Leer el texto asignado en clase, subrayar ideas clave y elaborar un mapa conceptual con los argumentos del autor.',
          evaluationCriteria: 'Identificación acertada de tesis, argumentos y vocabulario clave.',
          linkedCodes: ['DES-01'],
        },
        {
          title: 'Crónica o reseña escrita (Entrega digital)',
          activityCategory: 'EXPOSICION_PROYECTO',
          deliveryMode: 'ENTREGA_DIGITAL',
          description:
            'Redactar una reseña o crónica de 1 página sobre un evento cultural o libro leído y subir el documento o fotografía nítida a la plataforma.',
          evaluationCriteria: 'Estructura completa (título, inicio, desarrollo, cierre) y corrección ortográfica.',
          linkedCodes: ['DES-02'],
        },
        {
          title: 'Quiz de Comprensión Lectora y Ortografía',
          activityCategory: 'EVALUACION_PERIODO',
          deliveryMode: 'EVALUACION_EN_LINEA',
          isPeriodExam: true,
          description:
            'Cuestionario interactivo de comprensión lectora y uso correcto de signos de puntuación y acentuación.',
          evaluationCriteria: 'Conversión automática a escala SIEE institucional.',
          linkedCodes: ['DES-01', 'DES-02'],
        },
      ],
    };
  }

  if (norm.includes('cienc') || norm.includes('biolog') || norm.includes('quimic') || norm.includes('fisic') || norm.includes('natur')) {
    return {
      unitTitle: `Indagación Científica, Ecosistemas y Sostenibilidad — ${gradeName}`,
      standardsDba:
        'DBA MEN Ciencias Naturales: Formula preguntas investigables, realiza observaciones experimentales, analiza evidencias y explica fenómenos naturales y el cuidado responsable de los ecosistemas.',
      learningObjectives:
        '1. Aplicar pasos del método científico en prácticas sencillas de observación.\n2. Relacionar la estructura y función de sistemas vivos o físicos del entorno.\n3. Promover hábitos de cuidado ambiental y uso sostenible del agua y la energía.',
      thematicUnits:
        '• Semana 1–3: Observación científica, hipótesis y registro de evidencias.\n• Semana 4–6: Interacciones en los ecosistemas y ciclos naturales.\n• Semana 7–8: Materia, energía y transformaciones cotidianas.\n• Semana 9–10: Feria de mini-experimentos y evaluación de periodo.',
      methodology:
        'Indagación guiada, prácticas de laboratorio o experimentación segura con materiales cotidianos, bitácora científica y análisis de casos ambientales de Colombia.',
      resources:
        'Laboratorio escolar, guías de práctica, infografías ambientales, videos educativos y plataforma CINCO D.',
      evaluationCriteria:
        'Rigor en el registro experimental (35%), explicación conceptual (35%), trabajo en equipo y bioseguridad (15%) y compromiso ambiental (15%).',
      piarStrategies:
        'Esquemas visuales rotulados, guías de práctica con pictogramas de seguridad y valoración mediante exposición oral o maqueta cuando se requiera.',
      performances: [
        {
          code: 'DES-01',
          title: 'Explicación científica de fenómenos naturales del entorno',
          description:
            'Explica con vocabulario científico básico los procesos biológicos, físicos o químicos abordados durante el periodo relacionándolos con su entorno.',
          dimension: 'COGNITIVO',
        },
        {
          code: 'DES-02',
          title: 'Indagación experimental y registro ordenado de evidencias',
          description:
            'Desarrolla prácticas guiadas siguiendo normas de seguridad, registra observaciones en tablas y formula conclusiones basadas en evidencias.',
          dimension: 'PROCEDIMENTAL',
        },
      ],
      activities: [
        {
          title: 'Práctica guiada y bitácora de observación',
          activityCategory: 'TRABAJO_CLASE',
          deliveryMode: 'PRESENCIAL_FISICA',
          description:
            'Ejecutar la práctica experimental en equipos de 3 estudiantes y diligenciar la bitácora con hipótesis, resultados y conclusiones.',
          evaluationCriteria: 'Cumplimiento del protocolo, calidad del registro y conclusiones coherentes.',
          linkedCodes: ['DES-02'],
        },
        {
          title: 'Infografía ambiental: Cuidado de los páramos y fuentes hídricas',
          activityCategory: 'EXPOSICION_PROYECTO',
          deliveryMode: 'ENTREGA_DIGITAL',
          description:
            'Diseñar una infografía (a mano o digital) explicando 4 acciones concretas para proteger el agua en la comunidad y subir la evidencia.',
          evaluationCriteria: 'Rigor científico, creatividad visual y mensaje claro.',
          linkedCodes: ['DES-01'],
        },
        {
          title: 'Evaluación Acumulativa de Ciencias Naturales',
          activityCategory: 'EVALUACION_PERIODO',
          deliveryMode: 'EVALUACION_EN_LINEA',
          isPeriodExam: true,
          description:
            'Evaluación en línea con preguntas de análisis de casos, emparejamiento de conceptos y verdadero/falso.',
          evaluationCriteria: 'Autocalificación en línea sincronizada a la planilla.',
          linkedCodes: ['DES-01', 'DES-02'],
        },
      ],
    };
  }

  if (norm.includes('social') || norm.includes('histor') || norm.includes('geograf') || norm.includes('ciudadan') || norm.includes('filosof')) {
    return {
      unitTitle: `Territorio, Memoria Histórica y Convivencia Democrática — ${gradeName}`,
      standardsDba:
        'DBA MEN Ciencias Sociales: Analiza relaciones entre territorio, cultura, historia y ciudadanía democrática, reconociendo derechos, deberes y mecanismos de participación escolar y comunitaria.',
      learningObjectives:
        '1. Ubicar procesos históricos y geográficos relevantes de Colombia y el mundo.\n2. Analizar fuentes históricas e infografías con pensamiento crítico.\n3. Practicar la resolución pacífica de conflictos y el respeto a la diversidad.',
      thematicUnits:
        '• Semana 1–3: Cartografía, regiones y dinámicas territoriales.\n• Semana 4–6: Procesos históricos y transformación social.\n• Semana 7–8: Constitución Política, derechos humanos y gobierno escolar.\n• Semana 9–10: Foro ciudadano y evaluación de periodo.',
      methodology:
        'Análisis de fuentes primarias, líneas de tiempo colaborativas, cartografía social y debates estructurados sobre convivencia democrática.',
      resources:
        'Atlas geográfico, Constitución Política de Colombia, mapas mudos, prensa escolar y plataforma CINCO D.',
      evaluationCriteria:
        'Argumentación histórica y crítica (40%), ubicación geográfica y manejo de fuentes (30%), respeto y escucha en debates (30%).',
      piarStrategies:
        'Líneas de tiempo con apoyo pictográfico, resúmenes estructurados con palabras clave resaltadas y evaluación flexible oral/escrita.',
      performances: [
        {
          code: 'DES-01',
          title: 'Comprensión de procesos históricos y geográficos',
          description:
            'Interpreta mapas, líneas de tiempo y fuentes para explicar causas y consecuencias de los hechos sociales estudiados en el periodo.',
          dimension: 'COGNITIVO',
        },
        {
          code: 'DES-02',
          title: 'Participación ciudadana y convivencia respetuosa',
          description:
            'Aplica principios democráticos, valora la diversidad cultural y propone acuerdos pacíficos en situaciones del entorno escolar.',
          dimension: 'ACTITUDINAL',
        },
      ],
      activities: [
        {
          title: 'Línea de tiempo y análisis cartográfico',
          activityCategory: 'TRABAJO_CLASE',
          deliveryMode: 'PRESENCIAL_FISICA',
          description:
            'Construir la línea de tiempo ilustrada del tema central de la unidad y ubicar los lugares clave en el mapa.',
          evaluationCriteria: 'Orden cronológico, precisión geográfica y síntesis.',
          linkedCodes: ['DES-01'],
        },
        {
          title: 'Ensayo breve sobre derechos y convivencia escolar',
          activityCategory: 'TAREA',
          deliveryMode: 'ENTREGA_DIGITAL',
          description:
            'Escribir una reflexión de 2 párrafos sobre cómo fortalecer el buen trato y la participación en el grupo.',
          evaluationCriteria: 'Claridad argumentativa, pertinencia y ejemplos cotidianos.',
          linkedCodes: ['DES-02'],
        },
        {
          title: 'Evaluación Acumulativa de Ciencias Sociales',
          activityCategory: 'EVALUACION_PERIODO',
          deliveryMode: 'EVALUACION_EN_LINEA',
          isPeriodExam: true,
          description: 'Cuestionario interactivo sobre territorio, historia y competencias ciudadanas.',
          evaluationCriteria: 'Calificación automática SIEE.',
          linkedCodes: ['DES-01', 'DES-02'],
        },
      ],
    };
  }

  if (norm.includes('ingles') || norm.includes('english') || norm.includes('extranjer')) {
    return {
      unitTitle: `Communicative Competence & Everyday English — ${gradeName}`,
      standardsDba:
        'DBA MEN Inglés (Estándares Básicos de Competencias en Lenguas Extranjeras): Comprende y produce mensajes orales y escritos breves sobre rutinas, entorno escolar, gustos y experiencias cotidianas.',
      learningObjectives:
        '1. Ampliar el vocabulario funcional del entorno escolar y familiar.\n2. Comprender lecturas cortas y diálogos sencillos en inglés.\n3. Producir oraciones y descripciones breves con estructura gramatical adecuada.',
      thematicUnits:
        '• Weeks 1–3: Everyday vocabulary, greetings and personal routines.\n• Weeks 4–6: Reading short stories and identifying key information.\n• Weeks 7–8: Guided writing & speaking role-plays in pairs.\n• Weeks 9–10: Mini-poster presentation and online period quiz.',
      methodology:
        'Enfoque comunicativo (CLT), juegos de rol en parejas, tarjetas visuales de vocabulario, canciones y práctica guiada en plataforma.',
      resources:
        'Flashcards, audios educativos, guías de trabajo MEN Way to Go / Bunny Bonita y plataforma CINCO D.',
      evaluationCriteria:
        'Comprensión de lectura y vocabulario (35%), producción escrita/oral (35%), pronunciación y participación activa (30%).',
      piarStrategies:
        'Banco visual de vocabulario con imágenes, oraciones modelo para completar y opción de evaluación oral apoyada en tarjetas.',
      performances: [
        {
          code: 'DES-01',
          title: 'Comprensión de textos breves y vocabulario cotidiano en inglés',
          description:
            'Identifica vocabulario, expresiones frecuentes e información específica en lecturas cortas y diálogos sencillos en inglés.',
          dimension: 'COMUNICATIVO',
        },
        {
          code: 'DES-02',
          title: 'Producción oral y escrita de mensajes básicos en inglés',
          description:
            'Construye oraciones y diálogos cortos sobre sus rutinas, intereses y entorno escolar usando las estructuras trabajadas en clase.',
          dimension: 'PROCEDIMENTAL',
        },
      ],
      activities: [
        {
          title: 'Role-play en parejas: My Daily Routine',
          activityCategory: 'EXPOSICION_PROYECTO',
          deliveryMode: 'PRESENCIAL_FISICA',
          description:
            'Presentar en parejas un diálogo corto de 6 intervenciones describiendo actividades diarias y horarios.',
          evaluationCriteria: 'Vocabulario pertinente, pronunciación comprensible y trabajo colaborativo.',
          linkedCodes: ['DES-02'],
        },
        {
          title: 'Worksheet: Reading & Vocabulary Practice',
          activityCategory: 'TAREA',
          deliveryMode: 'ENTREGA_DIGITAL',
          description:
            'Completar la guía de comprensión lectora y subir evidencia con 5 oraciones propias ilustradas.',
          evaluationCriteria: 'Comprensión de preguntas y estructura gramatical correcta.',
          linkedCodes: ['DES-01', 'DES-02'],
        },
        {
          title: 'Online English Period Assessment',
          activityCategory: 'EVALUACION_PERIODO',
          deliveryMode: 'EVALUACION_EN_LINEA',
          isPeriodExam: true,
          description:
            'Evaluación interactiva en línea de vocabulario, completar espacios y selección múltiple.',
          evaluationCriteria: 'Autocalificación inmediata sincronizada a planilla.',
          linkedCodes: ['DES-01'],
        },
      ],
    };
  }

  return {
    unitTitle: `Desarrollo Integral y Competencias de ${subjectName} — ${gradeName}`,
    standardsDba: `Lineamientos Curriculares MEN — ${subjectName}: Desarrolla habilidades conceptuales, procedimentales y actitudinales propias del área, aplicando el aprendizaje en proyectos significativos del entorno escolar.`,
    learningObjectives: `1. Apropiar los conceptos fundamentales de ${subjectName} correspondientes al periodo.\n2. Aplicar estrategias prácticas y creativas en talleres individuales y grupales.\n3. Demostrar responsabilidad, respeto y trabajo colaborativo en el aula.`,
    thematicUnits:
      '• Semana 1–3: Fundamentación conceptual y exploración diagnóstica.\n• Semana 4–6: Talleres prácticos de aplicación guiada.\n• Semana 7–8: Proyecto o producto integrador del periodo.\n• Semana 9–10: Socialización, retroalimentación y evaluación de periodo.',
    methodology:
      'Aprendizaje activo, talleres prácticos guiados, evaluación formativa con rúbricas claras y trabajo cooperativo.',
    resources:
      'Guías pedagógicas institucionales, materiales propios del área, recursos audiovisuales y plataforma CINCO D.',
    evaluationCriteria:
      'Apropiación conceptual (35%), desempeño práctico y producto (40%), actitud, puntualidad y trabajo en equipo (25%).',
    piarStrategies:
      'Consignas claras paso a paso, apoyo visual, flexibilidad en el formato de entrega y seguimiento personalizado conforme al Decreto 1421.',
    performances: [
      {
        code: 'DES-01',
        title: `Comprensión de conceptos clave de ${subjectName}`,
        description: `Reconoce y explica los saberes fundamentales de ${subjectName} desarrollados durante el periodo, relacionándolos con situaciones prácticas.`,
        dimension: 'COGNITIVO',
      },
      {
        code: 'DES-02',
        title: `Aplicación práctica y responsabilidad en ${subjectName}`,
        description: `Ejecuta talleres, prácticas y productos del área con creatividad, orden, puntualidad y actitud colaborativa.`,
        dimension: 'PROCEDIMENTAL',
      },
    ],
    activities: [
      {
        title: `Taller práctico en clase — ${subjectName}`,
        activityCategory: 'TRABAJO_CLASE',
        deliveryMode: 'PRESENCIAL_FISICA',
        description:
          'Desarrollar la guía práctica en el aula aplicando los conceptos vistos y socializar resultados con el grupo.',
        evaluationCriteria: 'Calidad del desarrollo, participación y cumplimiento de indicaciones.',
        linkedCodes: ['DES-01', 'DES-02'],
      },
      {
        title: `Producto integrador de periodo (Entrega digital)`,
        activityCategory: 'EXPOSICION_PROYECTO',
        deliveryMode: 'ENTREGA_DIGITAL',
        description:
          'Entregar evidencia fotográfica o PDF del proyecto práctico del periodo con una breve reflexión personal.',
        evaluationCriteria: 'Creatividad, dominio del tema y presentación ordenada.',
        linkedCodes: ['DES-02'],
      },
      {
        title: `Evaluación de Periodo — ${subjectName}`,
        activityCategory: 'EVALUACION_PERIODO',
        deliveryMode: 'EVALUACION_EN_LINEA',
        isPeriodExam: true,
        description:
          'Valoración acumulativa en línea con preguntas claras y calificación automática.',
        evaluationCriteria: 'Conversión automática a escala institucional SIEE.',
        linkedCodes: ['DES-01'],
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
      console.error(`[seed-sample-lesson-plans] No se encontró el colegio activo "${slugFilter}".`);
      process.exit(1);
    }

    for (const tenant of tenants) {
      // Asegurar que allowLessonPlans esté activo para que las planeaciones sean visibles en /admin y /docente
      if (!tenant.allowLessonPlans) {
        await masterPrisma.tenant.update({
          where: { id: tenant.id },
          data: { allowLessonPlans: true },
        });
        console.log(`[${tenant.slug}] Capacidad allow_lesson_plans habilitada en db_cincod.`);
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

        // Cargar asignaciones docentes del año vigente (priorizando grupos con coordinador y distintos docentes/asignaturas)
        const [assignments, coordAssignments, adminUser, globalComponents] = await Promise.all([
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
          prisma.groupCoordinatorAssignment.findMany({
            where: { academicYearId: activeYear.id, isActive: true },
            include: { user: { select: { id: true, firstName: true, lastName: true } } },
          }),
          prisma.user.findFirst({
            where: {
              status: 'ACTIVE',
              deletedAt: null,
              userRoles: { some: { role: { code: { in: ['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR'] } } } },
            },
            select: { id: true, firstName: true, lastName: true },
          }),
          prisma.evaluationComponent.findMany({
            where: { scheme: { scopeType: 'GLOBAL', isActive: true } },
            orderBy: { sortOrder: 'asc' },
          }),
        ]);

        if (assignments.length === 0) {
          console.log(`[${tenant.slug}] Sin cargas docentes activas; omitido.`);
          continue;
        }

        const coordByGroupId = new Map<string, { id: string; name: string }>();
        for (const ca of coordAssignments) {
          if (!coordByGroupId.has(ca.academicGroupId)) {
            coordByGroupId.set(ca.academicGroupId, {
              id: ca.user.id,
              name: `${ca.user.firstName} ${ca.user.lastName}`.trim(),
            });
          }
        }

        if (replaceExamples) {
          const oldExamples = await prisma.lessonPlan.findMany({
            where: { title: { startsWith: '[Ejemplo]' } },
            select: {
              id: true,
              activities: { select: { id: true } },
              performances: { select: { id: true } },
            },
          });
          for (const ex of oldExamples) {
            const actIds = ex.activities.map((a) => a.id);
            const perfIds = ex.performances.map((p) => p.id);
            if (actIds.length > 0) {
              await prisma.gradeActivity.deleteMany({
                where: { lessonPlanActivityId: { in: actIds } },
              });
            }
            if (perfIds.length > 0) {
              await prisma.learningPerformance.deleteMany({
                where: { lessonPlanPerformanceId: { in: perfIds } },
              });
            }
            await prisma.lessonPlan.delete({ where: { id: ex.id } });
          }
          if (oldExamples.length > 0) {
            console.log(`[${tenant.slug}] Reemplazando ${oldExamples.length} planeaciones de ejemplo previas...`);
          }
        }

        // Seleccionar hasta 12 asignaciones diversas cubriendo distintos grados (Primaria/Secundaria/Media),
        // distintas asignaturas (Matemáticas, Lengua, Ciencias, Sociales, Inglés, etc.) y distintos grupos
        const nonPreescolar = assignments.filter(
          (a) => a.academicGroup.gradeLevel.educationLevel !== 'PREESCOLAR',
        );
        const pool = nonPreescolar.length >= 6 ? nonPreescolar : assignments;

        // Agrupar por grado para distribuir equitativamente entre todos los grados disponibles
        const byGrade = new Map<string, typeof assignments>();
        for (const a of pool) {
          const arr = byGrade.get(a.academicGroup.gradeLevelId) ?? [];
          arr.push(a);
          byGrade.set(a.academicGroup.gradeLevelId, arr);
        }
        const gradeBuckets = Array.from(byGrade.values());

        const selectedLoads: typeof assignments = [];
        const usedPair = new Set<string>();
        const usedSubjectCount = new Map<string, number>();
        const usedGroupIds = new Set<string>();

        // Ronda 1: 1 asignación por grado distinto, maximizando variedad de asignaturas y priorizando grupos con coordinador
        let round = 0;
        while (selectedLoads.length < 12 && round < 6) {
          let addedThisRound = false;
          for (const bucket of gradeBuckets) {
            if (selectedLoads.length >= 12) break;
            const candidate = bucket.find((a) => {
              const pairKey = `${a.academicGroupId}|${a.subjectId}`;
              if (usedPair.has(pairKey)) return false;
              const subjCount = usedSubjectCount.get(a.subjectId) ?? 0;
              if (round === 0 && subjCount >= 1) return false;
              if (round === 1 && subjCount >= 2) return false;
              if (round === 0 && usedGroupIds.has(a.academicGroupId)) return false;
              return true;
            });
            if (candidate) {
              usedPair.add(`${candidate.academicGroupId}|${candidate.subjectId}`);
              usedSubjectCount.set(
                candidate.subjectId,
                (usedSubjectCount.get(candidate.subjectId) ?? 0) + 1,
              );
              usedGroupIds.add(candidate.academicGroupId);
              selectedLoads.push(candidate);
              addedThisRound = true;
            }
          }
          if (!addedThisRound && round >= 2) break;
          round += 1;
        }

        // Distribución realista de estados para probar todos los flujos de inmediato
        const targetStatuses: Array<
          'SUBMITTED' | 'DRAFT' | 'CHANGES_REQUESTED' | 'APPROVED' | 'PUBLISHED'
        > = [
          'SUBMITTED',
          'SUBMITTED',
          'PUBLISHED',
          'APPROVED',
          'CHANGES_REQUESTED',
          'DRAFT',
          'SUBMITTED',
          'PUBLISHED',
          'APPROVED',
          'CHANGES_REQUESTED',
          'DRAFT',
          'SUBMITTED',
        ];

        const examComp = globalComponents.find((c) => c.isPeriodExam) ?? globalComponents[globalComponents.length - 1] ?? null;
        const primaryComp = globalComponents.find((c) => !c.isPeriodExam) ?? globalComponents[0] ?? null;
        const secondComp =
          globalComponents.filter((c) => !c.isPeriodExam)[1] ?? primaryComp;

        let created = 0;
        let skipped = 0;
        const countsByStatus: Record<string, number> = {};

        for (let idx = 0; idx < selectedLoads.length; idx += 1) {
          const load = selectedLoads[idx];
          const status = targetStatuses[idx % targetStatuses.length];
          const blueprint = getBlueprintForSubject(
            load.subject.name,
            load.academicGroup.gradeLevel.name,
          );
          const targetScope: 'TEACHING_LOAD' | 'GRADE_SUBJECT' =
            idx % 3 === 2 ? 'GRADE_SUBJECT' : 'TEACHING_LOAD';

          const title = `[Ejemplo] ${blueprint.unitTitle}`;
          const exists = await prisma.lessonPlan.findFirst({
            where: {
              academicYearId: activeYear.id,
              academicPeriodId: targetPeriod.id,
              subjectId: load.subjectId,
              gradeLevelId: load.academicGroup.gradeLevelId,
              teacherProfileId: load.teacherId,
              title,
              deletedAt: null,
            },
            select: { id: true },
          });
          if (exists) {
            skipped += 1;
            continue;
          }

          const reviewer = coordByGroupId.get(load.academicGroupId) ?? {
            id: adminUser?.id ?? load.teacher.userId,
            name: adminUser
              ? `${adminUser.firstName} ${adminUser.lastName}`.trim()
              : 'Coordinación Académica',
          };

          const now = new Date();
          const twoDaysAgo = new Date(now.getTime() - 48 * 3600 * 1000);
          const oneDayAgo = new Date(now.getTime() - 24 * 3600 * 1000);

          await prisma.$transaction(async (tx) => {
            const plan = await tx.lessonPlan.create({
              data: {
                academicYearId: activeYear.id,
                academicPeriodId: targetPeriod.id,
                subjectId: load.subjectId,
                gradeLevelId: load.academicGroup.gradeLevelId,
                teacherProfileId: load.teacherId,
                targetScope,
                teacherAssignmentId: load.id,
                title,
                standardsDba: blueprint.standardsDba,
                learningObjectives: blueprint.learningObjectives,
                thematicUnits: blueprint.thematicUnits,
                methodology: blueprint.methodology,
                resources: blueprint.resources,
                evaluationCriteria: blueprint.evaluationCriteria,
                piarStrategies: blueprint.piarStrategies,
                estimatedWeeks: 10,
                status,
                version: status === 'CHANGES_REQUESTED' ? 2 : 1,
                submittedAt: status !== 'DRAFT' ? twoDaysAgo : null,
                reviewedAt:
                  status === 'CHANGES_REQUESTED' || status === 'APPROVED' || status === 'PUBLISHED'
                    ? oneDayAgo
                    : null,
                reviewedById:
                  status === 'CHANGES_REQUESTED' || status === 'APPROVED' || status === 'PUBLISHED'
                    ? reviewer.id
                    : null,
                reviewNotes:
                  status === 'CHANGES_REQUESTED'
                    ? 'Por favor especificar el peso porcentual de la actividad digital y detallar el ajuste razonable PIAR para los estudiantes del grupo.'
                    : status === 'APPROVED' || status === 'PUBLISHED'
                      ? 'Planeación clara, completa y alineada con los DBA del MEN y el SIEE institucional. Aprobada.'
                      : null,
                publishedAt: status === 'PUBLISHED' ? now : null,
                publishedById: status === 'PUBLISHED' ? reviewer.id : null,
              },
            });

            // 1. Crear desempeños de la planeación
            const planPerfIdByCode = new Map<string, string>();
            const createdPlanPerfs: Array<{
              id: string;
              code: string;
              title: string;
              description: string;
              dimension: string;
              isPiarAdapted: boolean;
              piarNotes: string | null;
              sortOrder: number;
            }> = [];

            for (let pIdx = 0; pIdx < blueprint.performances.length; pIdx += 1) {
              const p = blueprint.performances[pIdx];
              const sortOrder = extractPerformanceCodeSortOrder(p.code, pIdx + 1);
              const createdP = await tx.lessonPlanPerformance.create({
                data: {
                  lessonPlanId: plan.id,
                  code: p.code,
                  title: p.title,
                  description: p.description,
                  dimension: p.dimension,
                  isPiarAdapted: Boolean(p.isPiarAdapted),
                  piarNotes: p.piarNotes ?? null,
                  sortOrder,
                },
              });
              planPerfIdByCode.set(p.code, createdP.id);
              createdPlanPerfs.push({
                id: createdP.id,
                code: p.code,
                title: p.title,
                description: p.description,
                dimension: p.dimension,
                isPiarAdapted: Boolean(p.isPiarAdapted),
                piarNotes: p.piarNotes ?? null,
                sortOrder,
              });
            }

            // 2. Crear actividades de la planeación y vínculos duales
            const createdPlanActs: Array<{
              id: string;
              compId: string | null;
              spec: PlanBlueprint['activities'][number];
              orderIndex: number;
              dueDate: Date;
            }> = [];

            for (let aIdx = 0; aIdx < blueprint.activities.length; aIdx += 1) {
              const act = blueprint.activities[aIdx];
              const comp = act.isPeriodExam
                ? examComp
                : aIdx === 0
                  ? primaryComp
                  : secondComp;
              const dueDate = new Date(now.getTime() + (aIdx + 1) * 7 * 24 * 3600 * 1000);
              const createdAct = await tx.lessonPlanActivity.create({
                data: {
                  lessonPlanId: plan.id,
                  evaluationComponentId: comp?.id ?? null,
                  componentCode: comp?.code ?? null,
                  activityCategory: act.activityCategory,
                  deliveryMode: act.deliveryMode,
                  isPeriodExam: Boolean(act.isPeriodExam),
                  title: act.title,
                  description: act.description,
                  evaluationCriteria: act.evaluationCriteria,
                  piarAdaptationNote: act.piarAdaptationNote ?? null,
                  weightPct: 100,
                  plannedDueDate: dueDate,
                  orderIndex: aIdx + 1,
                },
              });

              const linkedPerfIds = act.linkedCodes
                .map((c) => planPerfIdByCode.get(c))
                .filter((id): id is string => Boolean(id));
              if (linkedPerfIds.length > 0) {
                await tx.lessonPlanActivityPerformance.createMany({
                  data: linkedPerfIds.map((lessonPlanPerformanceId) => ({
                    lessonPlanActivityId: createdAct.id,
                    lessonPlanPerformanceId,
                  })),
                  skipDuplicates: true,
                });
              }

              createdPlanActs.push({
                id: createdAct.id,
                compId: comp?.id ?? null,
                spec: act,
                orderIndex: aIdx + 1,
                dueDate,
              });
            }

            // 3. Historial de revisión realista
            if (status !== 'DRAFT') {
              await tx.lessonPlanReviewLog.create({
                data: {
                  lessonPlanId: plan.id,
                  actorUserId: load.teacher.userId,
                  action: 'SUBMITTED',
                  fromStatus: 'DRAFT',
                  toStatus: 'SUBMITTED',
                  version: 1,
                  notes: 'Planeación enviada a Coordinación Académica para revisión.',
                  createdAt: twoDaysAgo,
                },
              });
            }
            if (status === 'CHANGES_REQUESTED') {
              await tx.lessonPlanReviewLog.create({
                data: {
                  lessonPlanId: plan.id,
                  actorUserId: reviewer.id,
                  action: 'CHANGES_REQUESTED',
                  fromStatus: 'SUBMITTED',
                  toStatus: 'CHANGES_REQUESTED',
                  version: 1,
                  notes:
                    'Por favor especificar el peso porcentual de la actividad digital y detallar el ajuste razonable PIAR para los estudiantes del grupo.',
                  createdAt: oneDayAgo,
                },
              });
            }
            if (status === 'APPROVED' || status === 'PUBLISHED') {
              await tx.lessonPlanReviewLog.create({
                data: {
                  lessonPlanId: plan.id,
                  actorUserId: reviewer.id,
                  action: 'APPROVED',
                  fromStatus: 'SUBMITTED',
                  toStatus: 'APPROVED',
                  version: 1,
                  notes: 'Planeación aprobada por Coordinación Académica.',
                  createdAt: oneDayAgo,
                },
              });
            }

            // 4. Si es PUBLISHED, materializar también desempeños y actividades reales en planilla
            if (status === 'PUBLISHED') {
              const publishedPerfByCode = new Map<string, string>();
              let matPerfs = 0;
              let matActs = 0;
              let matLinks = 0;

              for (const pp of createdPlanPerfs) {
                const existingLp = await tx.learningPerformance.findFirst({
                  where: {
                    academicPeriodId: targetPeriod.id,
                    subjectId: load.subjectId,
                    gradeLevelId: load.academicGroup.gradeLevelId,
                    teacherAssignmentId: targetScope === 'TEACHING_LOAD' ? load.id : null,
                    code: pp.code,
                    deletedAt: null,
                  },
                });
                const savedLp = existingLp
                  ? existingLp
                  : await tx.learningPerformance.create({
                      data: {
                        academicYearId: activeYear.id,
                        academicPeriodId: targetPeriod.id,
                        subjectId: load.subjectId,
                        gradeLevelId: load.academicGroup.gradeLevelId,
                        teacherAssignmentId: targetScope === 'TEACHING_LOAD' ? load.id : null,
                        code: pp.code,
                        title: pp.title,
                        description: pp.description,
                        dimension: pp.dimension,
                        isPiarAdapted: pp.isPiarAdapted,
                        piarNotes: pp.piarNotes,
                        sortOrder: pp.sortOrder,
                        isActive: true,
                        lessonPlanPerformanceId: pp.id,
                        createdById: reviewer.id,
                      },
                    });
                publishedPerfByCode.set(pp.code, savedLp.id);
                matPerfs += 1;
              }

              for (const pa of createdPlanActs) {
                const savedAct = await tx.gradeActivity.create({
                  data: {
                    teacherAssignmentId: load.id,
                    academicPeriodId: targetPeriod.id,
                    evaluationComponentId: pa.compId,
                    activityKind:
                      tenant.gradingProfile === 'PARTIAL_SIMPLE' ? 'PARTIAL' : 'COMPONENT_ACTIVITY',
                    activityCategory: pa.spec.activityCategory,
                    deliveryMode: pa.spec.deliveryMode,
                    isPeriodExam: Boolean(pa.spec.isPeriodExam),
                    title: pa.spec.title,
                    description: pa.spec.description,
                    evaluationCriteria: pa.spec.evaluationCriteria,
                    piarAdaptationNote: pa.spec.piarAdaptationNote ?? null,
                    weightPct: 100,
                    dueDate: pa.dueDate,
                    orderIndex: pa.orderIndex,
                    isVisibleToStudents: true,
                    lessonPlanActivityId: pa.id,
                  },
                });
                matActs += 1;

                const lpIds = pa.spec.linkedCodes
                  .map((c) => publishedPerfByCode.get(c))
                  .filter((id): id is string => Boolean(id));
                if (lpIds.length > 0) {
                  await tx.gradeActivityPerformanceLink.createMany({
                    data: lpIds.map((learningPerformanceId) => ({
                      activityId: savedAct.id,
                      learningPerformanceId,
                    })),
                    skipDuplicates: true,
                  });
                  matLinks += lpIds.length;
                }
              }

              const summary = {
                profile: tenant.gradingProfile,
                createdPerformances: matPerfs,
                updatedPerformances: 0,
                createdActivities: matActs,
                updatedActivities: 0,
                linkedCount: matLinks,
                targetGroups: [
                  {
                    assignmentId: load.id,
                    groupCode: load.academicGroup.code,
                    gradeName: load.academicGroup.gradeLevel.name,
                  },
                ],
                publishedAt: now.toISOString(),
              };

              await tx.lessonPlan.update({
                where: { id: plan.id },
                data: { publishedSummaryJson: summary as unknown as Prisma.InputJsonValue },
              });

              await tx.lessonPlanReviewLog.create({
                data: {
                  lessonPlanId: plan.id,
                  actorUserId: reviewer.id,
                  action: 'PUBLISHED',
                  fromStatus: 'APPROVED',
                  toStatus: 'PUBLISHED',
                  version: 1,
                  notes: `Publicada en planilla (${tenant.gradingProfile}): ${matPerfs} desempeño(s), ${matActs} actividad(es) en grupo ${load.academicGroup.code}.`,
                  createdAt: now,
                },
              });
            }
          });

          created += 1;
          countsByStatus[status] = (countsByStatus[status] ?? 0) + 1;
          console.log(
            `  + [${status.padEnd(17)}] ${load.academicGroup.gradeLevel.name} ${load.academicGroup.code} · ${load.subject.name} (${load.teacher.user.firstName} ${load.teacher.user.lastName})`,
          );
        }

        const total = await prisma.lessonPlan.count({ where: { deletedAt: null } });
        console.log(
          `\n[${tenant.slug}] Listo (${activeYear.yearCode} · ${targetPeriod.name}): +${created} planeaciones creadas (${skipped} ya existían) · total activas=${total}`,
        );
        console.log('Distribución creada:', countsByStatus);
      } finally {
        await prisma.$disconnect();
      }
    }
  } finally {
    await masterPrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[seed-sample-lesson-plans] ERROR:', err);
  process.exit(1);
});
