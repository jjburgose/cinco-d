import 'dotenv/config';
import { PrismaClient as MasterPrismaClient } from '../apps/backend/node_modules/@prisma/client-master';
import { PrismaClient as TenantPrismaClient } from '../apps/backend/node_modules/@prisma/client-tenant';
import { extractPerformanceCodeSortOrder } from '@cincod/shared-validation';
import { decryptCompactSecret } from './lib/crypto-helper';
import { syncTenantGradingPhase5B } from './lib/sync-grading-phase5b';

interface PerformanceTemplate {
  dimension: string;
  title: string;
  description: string;
}

interface PiarTemplate extends PerformanceTemplate {
  piarNotes: string;
}

const SUBJECT_TEMPLATES: Record<string, Record<string, PerformanceTemplate[]>> = {
  AYC: {
    PREESCOLAR: [
      {
        dimension: 'CORPORAL',
        title: 'Coordinación motriz fina y gruesa en actividades lúdicas',
        description:
          'Demuestra dominio progresivo de su esquema corporal, equilibrio y motricidad fina al rasgar, recortar, trazar y participar en rondas y juegos motores.',
      },
      {
        dimension: 'ESTETICO',
        title: 'Expresión artística y creatividad con diversos materiales',
        description:
          'Explora colores, texturas, música y modelado para representar experiencias de su entorno con iniciativa, sensibilidad estética y disfrute creativo.',
      },
      {
        dimension: 'SOCIOAFECTIVO',
        title: 'Autonomía y disfrute en el juego compartido',
        description:
          'Participa activamente en juegos colaborativos respetando turnos, cuidando los materiales del aula y fortaleciendo la confianza en sus propias capacidades.',
      },
    ],
  },
  CIC: {
    PREESCOLAR: [
      {
        dimension: 'COGNITIVO',
        title: 'Clasificación, conteo y relaciones espaciales',
        description:
          'Compara, clasifica y ordena objetos según tamaño, forma y color; reconoce nociones espaciales y realiza conteos cotidianos en situaciones significativas.',
      },
      {
        dimension: 'COGNITIVO',
        title: 'Exploración curiosa del entorno natural y social',
        description:
          'Formula preguntas sobre los seres vivos, los fenómenos cotidianos y su comunidad, observando cambios y proponiendo explicaciones sencillas.',
      },
      {
        dimension: 'SOCIOAFECTIVO',
        title: 'Acuerdos de convivencia y cuidado del entorno',
        description:
          'Reconoce normas básicas de convivencia escolar, practica el cuidado del agua y la naturaleza y asume pequeñas responsabilidades dentro del grupo.',
      },
    ],
  },
  PYC: {
    PREESCOLAR: [
      {
        dimension: 'COMUNICATIVO',
        title: 'Expresión oral clara y escucha atenta',
        description:
          'Expresa ideas, emociones y relatos cotidianos con vocabulario en expansión, escuchando con respeto las intervenciones de sus compañeros y docentes.',
      },
      {
        dimension: 'COMUNICATIVO',
        title: 'Acercamiento lúdico a la lectura y escritura inicial',
        description:
          'Interpreta imágenes, cuentos y portadores de texto, reconoce vocales y su nombre propio y realiza producciones gráficas con intención comunicativa.',
      },
      {
        dimension: 'COGNITIVO',
        title: 'Comprensión de secuencias narrativas e instrucciones',
        description:
          'Sigue indicaciones de dos o más pasos y reconstruye el inicio, desarrollo y final de historias leídas o escuchadas en clase.',
      },
    ],
  },
  EYS: {
    PREESCOLAR: [
      {
        dimension: 'ETICO',
        title: 'Reconocimiento de valores, empatía y buen trato',
        description:
          'Manifiesta gestos de solidaridad, gratitud y respeto hacia sus compañeros, familia y docentes, identificando acciones que favorecen la armonía.',
      },
      {
        dimension: 'SOCIOAFECTIVO',
        title: 'Identidad personal, autoestima y manejo emocional',
        description:
          'Reconoce sus cualidades y emociones básicas, expresándolas de forma asertiva y buscando soluciones pacíficas con apoyo del adulto.',
      },
      {
        dimension: 'ETICO',
        title: 'Sentido de pertenencia y valoración de la diversidad',
        description:
          'Valora las costumbres de su familia y comunidad, respetando las diferencias individuales y participando con alegría en celebraciones escolares.',
      },
    ],
  },
  MAT: {
    PRIMARIA_BAJA: [
      {
        dimension: 'COGNITIVO',
        title: 'Comprensión del sistema numérico y valor posicional',
        description:
          'Reconoce, lee, escribe y compara números naturales identificando su valor posicional y estableciendo relaciones de orden y equivalencia.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Resolución de problemas aditivos y multiplicativos cotidianos',
        description:
          'Resuelve situaciones problema de su entorno aplicando estrategias de cálculo mental y algoritmos de suma, resta o multiplicación con claridad.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Orden, verificación y participación en actividades matemáticas',
        description:
          'Presenta sus procedimientos de forma organizada, verifica sus resultados con material concreto y demuestra perseverancia ante los retos numéricos.',
      },
    ],
    PRIMARIA_ALTA: [
      {
        dimension: 'COGNITIVO',
        title: 'Propiedades de operaciones, fracciones y números decimales',
        description:
          'Interpreta y compara fracciones, números decimales y múltiplos o divisores, estableciendo relaciones entre distintas representaciones numéricas.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Planteamiento y resolución de problemas geométricos y métricos',
        description:
          'Calcula perímetros, áreas y conversiones de unidades de medida para modelar y resolver situaciones cotidianas de manera precisa.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Argumentación de estrategias y trabajo colaborativo',
        description:
          'Explica con claridad los pasos seguidos para hallar una solución, escucha los métodos de sus compañeros y cumple oportunamente con sus talleres.',
      },
    ],
    SECUNDARIA: [
      {
        dimension: 'COGNITIVO',
        title: 'Pensamiento numérico, variacional y algebraico',
        description:
          'Comprende propiedades de los conjuntos numéricos, expresiones algebraicas y relaciones proporcionales o funcionales para interpretar fenómenos reales.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Modelación matemática y resolución de ecuaciones',
        description:
          'Plantea y resuelve ecuaciones, problemas de proporcionalidad y representaciones gráficas justificando cada transformación paso a paso.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Rigor analítico y responsabilidad en el aprendizaje autónomo',
        description:
          'Mantiene rigor en la notación matemática, revisa sus errores de forma constructiva y participa activamente en la socialización de soluciones.',
      },
    ],
    MEDIA: [
      {
        dimension: 'COGNITIVO',
        title: 'Análisis de funciones trigonométricas, algebraicas y cálculo',
        description:
          'Analiza propiedades, gráficas, límites o razones trigonométricas en funciones reales, relacionando representaciones analíticas y geométricas.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Modelación y optimización de problemas complejos',
        description:
          'Aplica modelos funcionales, identidades y métodos de resolución para abordar problemas interdisciplinares de ciencia, economía e ingeniería.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Pensamiento crítico, precisión y compromiso académico',
        description:
          'Sustenta sus demostraciones y conjeturas con argumentos lógicos sólidos, demostrando autonomía y cumplimiento sistemático en clase.',
      },
    ],
  },
  LEN: {
    PRIMARIA_BAJA: [
      {
        dimension: 'COMUNICATIVO',
        title: 'Comprensión lectora de textos narrativos e informativos',
        description:
          'Lee en voz alta con fluidez progresiva e identifica personajes, ideas principales y secuencias temporales en cuentos, fábulas y notas breves.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Producción escrita coherente con normas básicas de ortografía',
        description:
          'Redacta oraciones y párrafos cortos con sentido completo, empleando mayúsculas, punto final y adecuada segmentación de palabras.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Escucha respetuosa y gusto por la lectura compartida',
        description:
          'Participa en conversaciones respetando la palabra de los demás y muestra interés por explorar libros y compartir sus creaciones.',
      },
    ],
    PRIMARIA_ALTA: [
      {
        dimension: 'COMUNICATIVO',
        title: 'Lectura inferencial y análisis de tipologías textuales',
        description:
          'Distingue estructura e intención comunicativa en textos narrativos, expositivos e instructivos, realizando inferencias a partir del contexto.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Planeación, redacción y revisión de textos escritos',
        description:
          'Produce textos organizados en párrafos con conectores adecuados, aplicando reglas de acentuación, puntuación y concordancia gramatical.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Expresión oral asertiva y valoración de la literatura',
        description:
          'Expone sus ideas frente al grupo con entonación clara y actitud respetuosa, valorando la riqueza cultural del lenguaje.',
      },
    ],
    SECUNDARIA: [
      {
        dimension: 'COMUNICATIVO',
        title: 'Lectura crítica e interpretación de obras literarias y discursos',
        description:
          'Analiza recursos literarios, puntos de vista e intención argumentativa en textos narrativos, periodísticos y ensayísticos de diversas épocas.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Producción de textos expositivos y argumentativos estructurados',
        description:
          'Escribe reseñas, crónicas o ensayos breves con tesis clara, cohesión textual, ortografía normativa y citación básica de fuentes.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Debate respetuoso y ética comunicativa',
        description:
          'Argumenta sus posturas en mesas redondas y exposiciones valorando el diálogo constructivo y la diversidad lingüística.',
      },
    ],
    MEDIA: [
      {
        dimension: 'COMUNICATIVO',
        title: 'Análisis crítico de movimientos literarios y discursos contemporáneos',
        description:
          'Interpreta críticamente obras literarias y textos académicos estableciendo relaciones intertextuales con su contexto histórico y sociocultural.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Escritura académica y argumentación rigurosa',
        description:
          'Construye ensayos argumentativos e informes con estructura lógica, vocabulario preciso, cohesión discursiva y manejo ético de referencias.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Comunicación asertiva y participación crítica en seminarios',
        description:
          'Defiende puntos de vista fundamentados con respeto intelectual, escucha activa y responsabilidad en sus compromisos académicos.',
      },
    ],
  },
  CIN: {
    PRIMARIA_BAJA: [
      {
        dimension: 'COGNITIVO',
        title: 'Reconocimiento de seres vivos, hábitats y estados de la materia',
        description:
          'Identifica características de plantas, animales y del cuerpo humano, reconociendo sus necesidades básicas y cambios observables en el entorno.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Observación guiada y registro de experiencias sencillas',
        description:
          'Realiza observaciones directas, clasifica elementos naturales y registra hallazgos mediante dibujos, tablas simples y descripciones orales.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Hábitos de autocuidado y protección de la naturaleza',
        description:
          'Practica hábitos saludables de higiene y alimentación, demostrando respeto y cuidado por los seres vivos y los recursos de su escuela.',
      },
    ],
    PRIMARIA_ALTA: [
      {
        dimension: 'COGNITIVO',
        title: 'Sistemas del cuerpo humano, ecosistemas y mezclas',
        description:
          'Explica el funcionamiento básico de los sistemas orgánicos, las relaciones alimentarias en los ecosistemas y las propiedades de la materia.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Indagación escolar y experimentación controlada',
        description:
          'Formula preguntas investigables, ejecuta prácticas de laboratorio sencillas y analiza resultados para elaborar conclusiones fundamentadas.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Conciencia ambiental y trabajo seguro en equipo',
        description:
          'Promueve acciones de reciclaje y uso racional de la energía, siguiendo normas de seguridad y colaboración durante las prácticas.',
      },
    ],
    SECUNDARIA: [
      {
        dimension: 'COGNITIVO',
        title: 'Procesos celulares, transformación de la materia y energía',
        description:
          'Relaciona estructura celular, metabolismo, tabla periódica y principios físicos básicos para explicar fenómenos biológicos y fisicoquímicos.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Diseño experimental e interpretación de datos científicos',
        description:
          'Aplica el método científico en prácticas de laboratorio, interpreta gráficas y tablas de datos y redacta informes técnicos claros.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Compromiso socioambiental y rigor científico',
        description:
          'Asume una postura crítica frente al impacto ambiental de las actividades humanas y actúa con responsabilidad durante el trabajo experimental.',
      },
    ],
    MEDIA: [
      {
        dimension: 'COGNITIVO',
        title: 'Integración de procesos bioquímicos, genéticos y ecológicos',
        description:
          'Explica mecanismos moleculares, ciclos biogeoquímicos y equilibrios dinámicos en sistemas naturales con fundamento científico actualizado.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Investigación escolar y análisis cuantitativo de variables',
        description:
          'Diseña experimentos, procesa datos cuantitativos y comunica conclusiones científicas contrastando hipótesis con evidencia empírica.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Ética científica y sostenibilidad ambiental',
        description:
          'Valora la ciencia como herramienta para el bienestar colectivo y participa con responsabilidad en proyectos ambientales institucionales.',
      },
    ],
  },
  CIS: {
    DEFAULT: [
      {
        dimension: 'COGNITIVO',
        title: 'Comprensión histórica, geográfica y ciudadana del contexto',
        description:
          'Analiza procesos históricos, características geográficas y normas constitucionales relacionándolas con su comunidad y el país.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Interpretación de mapas, líneas de tiempo y fuentes sociales',
        description:
          'Ubica información relevante en mapas y documentos históricos, sintetizando causas y consecuencias de los acontecimientos estudiados.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Participación democrática, cultura de paz y respeto a la diversidad',
        description:
          'Ejerce ciudadanía respetuosa en el aula, promueve la solución dialogada de conflictos y valora la pluralidad cultural.',
      },
    ],
  },
  ING: {
    DEFAULT: [
      {
        dimension: 'COMUNICATIVO',
        title: 'Comprensión auditiva y lectora de expresiones y textos en inglés',
        description:
          'Identifica vocabulario, ideas principales e intención comunicativa en audios, diálogos y lecturas acordes a su grado escolar.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Producción oral y escrita con estructuras gramaticales del periodo',
        description:
          'Construye mensajes escritos y participa en intercambios orales empleando pronunciación comprensible y gramática pertinente.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Disposición comunicativa y valoración intercultural',
        description:
          'Participa con confianza en actividades en lengua extranjera, respeta a sus compañeros y demuestra interés por otras culturas.',
      },
    ],
  },
  EDA: {
    DEFAULT: [
      {
        dimension: 'ESTETICO',
        title: 'Apreciación estética y elementos del lenguaje artístico',
        description:
          'Identifica y valora elementos visuales, rítmicos y escénicos como línea, color, composición y armonía en obras propias y culturales.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Creación plástica, musical o escénica con técnica adecuada',
        description:
          'Aplica técnicas artísticas y recursos expresivos en la elaboración de proyectos creativos que comunican ideas y emociones.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Sensibilidad creativa, cuidado de materiales y respeto estético',
        description:
          'Cuida su espacio y los materiales artísticos, respetando y valorando la originalidad de las producciones de sus compañeros.',
      },
    ],
  },
  EDF: {
    DEFAULT: [
      {
        dimension: 'CORPORAL',
        title: 'Desarrollo de capacidades físicas, coordinación y expresión motriz',
        description:
          'Ejecuta patrones básicos de movimiento, coordinación, ritmo y fundamentos predeportivos o deportivos con control corporal progresivo.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Aplicación de reglas de juego, calentamiento y hábitos saludables',
        description:
          'Realiza adecuadamente fases de calentamiento y recuperación, aplicando normas técnicas y tácticas en juegos y deportes escolares.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Juego limpio, autocuidado y trabajo en equipo',
        description:
          'Demuestra respeto por el reglamento, solidaridad con su equipo y cuidado de su salud física durante las sesiones prácticas.',
      },
    ],
  },
  ETI: {
    DEFAULT: [
      {
        dimension: 'ETICO',
        title: 'Reflexión moral, dignidad humana y proyecto de vida',
        description:
          'Reconoce valores éticos fundamentales, la importancia de las decisiones responsables y el respeto por la dignidad propia y ajena.',
      },
      {
        dimension: 'SOCIOAFECTIVO',
        title: 'Gestión asertiva de emociones y resolución pacífica de conflictos',
        description:
          'Aplica estrategias de diálogo, empatía y mediación para afrontar dilemas cotidianos y fortalecer la convivencia escolar.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Coherencia actitudinal, honestidad y compromiso comunitario',
        description:
          'Evidencia en su trato diario honestidad, respeto por la diferencia y responsabilidad frente a sus acuerdos institucionales.',
      },
    ],
  },
  REL: {
    DEFAULT: [
      {
        dimension: 'ETICO',
        title: 'Comprensión de la dimensión trascendente y valores espirituales',
        description:
          'Reflexiona sobre el sentido de la vida, la fraternidad y los principios espirituales que orientan la convivencia y el servicio.',
      },
      {
        dimension: 'COGNITIVO',
        title: 'Interpretación respetuosa de textos, símbolos y tradiciones religiosas',
        description:
          'Identifica el significado de celebraciones, valores comunitarios y enseñanzas éticas presentes en las tradiciones culturales.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Respeto por la libertad de conciencia y solidaridad escolar',
        description:
          'Practica la tolerancia religiosa, la empatía y la solidaridad en su relación cotidiana con compañeros, familia y entorno.',
      },
    ],
  },
  TIC: {
    DEFAULT: [
      {
        dimension: 'COGNITIVO',
        title: 'Apropiación tecnológica, sistemas digitales y ciudadanía digital',
        description:
          'Comprende el funcionamiento de herramientas digitales, algoritmos y prácticas seguras de uso de la tecnología en su entorno.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Creación de productos digitales, lógica y resolución técnica',
        description:
          'Utiliza aplicaciones ofimáticas, pensamiento computacional o recursos multimedia para resolver tareas académicas con precisión.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Ética digital, cuidado de equipos y colaboración',
        description:
          'Respeta las normas de seguridad digital, protege sus datos personales y cuida responsablemente los recursos tecnológicos.',
      },
    ],
  },
  GEO: {
    DEFAULT: [
      {
        dimension: 'COGNITIVO',
        title: 'Propiedades de figuras planas, ángulos y cuerpos geométricos',
        description:
          'Clasifica polígonos, ángulos, transformaciones rígidas y sólidos geométricos reconociendo sus teoremas y relaciones métricas.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Construcción geométrica y cálculo de áreas y volúmenes',
        description:
          'Utiliza instrumentos de trazo o software geométrico y aplica fórmulas de perímetro, área y volumen en problemas de contexto.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Precisión gráfica y sustentación de razonamientos espaciales',
        description:
          'Elabora representaciones geométricas limpias y ordenadas, justificando sus conjeturas con vocabulario matemático apropiado.',
      },
    ],
  },
  EST: {
    DEFAULT: [
      {
        dimension: 'COGNITIVO',
        title: 'Medidas estadísticas, distribuciones y nociones de probabilidad',
        description:
          'Interpreta variables estadísticas, medidas de tendencia central y dispersión, así como probabilidad de eventos.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Recolección, tabulación y representación gráfica de datos',
        description:
          'Organiza datos reales en tablas de frecuencia y construye diagramas pertinentes para inferir conclusiones informadas.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Lectura crítica de información cuantitativa y objetividad',
        description:
          'Evalúa con criterio la validez de encuestas y gráficos difundidos en medios, presentando sus análisis con rigor y orden.',
      },
    ],
  },
  BIOL: {
    DEFAULT: [
      {
        dimension: 'COGNITIVO',
        title: 'Genética molecular, evolución y homeostasis de los sistemas vivos',
        description:
          'Explica mecanismos de expresión génica, herencia biológica, selección natural y regulación fisiológica en organismos complejos.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Experimentación biológica, microscopía y análisis de casos',
        description:
          'Aplica protocolos de laboratorio y analiza estudios de caso sobre biotecnología, salud pública y conservación.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Bioética y compromiso con la conservación de la biodiversidad',
        description:
          'Asume posturas éticas argumentadas frente a dilemas bioéticos y promueve el cuidado responsable de la vida y del territorio.',
      },
    ],
  },
  FIS: {
    DEFAULT: [
      {
        dimension: 'COGNITIVO',
        title: 'Leyes de la mecánica clásica, ondas y conservación de la energía',
        description:
          'Comprende principios de cinemática, dinámica, trabajo, energía y fenómenos ondulatorios o electromagnéticos en sistemas físicos.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Modelación vectorial, resolución de problemas y laboratorio',
        description:
          'Resuelve problemas cuantitativos con análisis dimensional y ejecuta mediciones experimentales evaluando gráficas y margen de error.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Rigor experimental y curiosidad por los fenómenos físicos',
        description:
          'Demuestra precisión en el registro de datos, respeto por las normas de laboratorio y perseverancia frente a retos analíticos.',
      },
    ],
  },
  QUI: {
    DEFAULT: [
      {
        dimension: 'COGNITIVO',
        title: 'Estructura atómica, enlace químico, estequiometría y reacciones',
        description:
          'Relaciona estructura de la materia con nomenclatura, balanceo de ecuaciones, disoluciones y compuestos orgánicos o inorgánicos.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Cálculos estequiométricos y experimentación química segura',
        description:
          'Realiza cálculos de concentración y rendimiento de reacciones ejecutando prácticas bajo normas de bioseguridad.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Responsabilidad ambiental en el manejo de sustancias químicas',
        description:
          'Evalúa el impacto ecológico de procesos industriales y actúa con disciplina, orden y precaución durante el laboratorio.',
      },
    ],
  },
  FIL: {
    DEFAULT: [
      {
        dimension: 'COGNITIVO',
        title: 'Problemas filosóficos clásicos: epistemología, ética y política',
        description:
          'Analiza planteamientos de pensadores clásicos y contemporáneos sobre el conocimiento, la libertad, la justicia y la condición humana.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Argumentación lógica, análisis de textos filosóficos y disertación',
        description:
          'Elabora comentarios filosóficos y participa en debates identificando premisas, falacias y argumentos válidos con rigor conceptual.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Actitud dialógica, pensamiento autónomo y apertura crítica',
        description:
          'Cuestiona prejuicios con respeto intelectual, escucha activamente posturas diversas y reflexiona éticamente sobre su realidad.',
      },
    ],
  },
  CECOP: {
    DEFAULT: [
      {
        dimension: 'COGNITIVO',
        title: 'Fundamentos de economía, Estado social de derecho y políticas públicas',
        description:
          'Comprende conceptos de oferta, demanda, inflación, presupuesto público, democracia y modelos de desarrollo económico.',
      },
      {
        dimension: 'PROCEDIMENTAL',
        title: 'Análisis de indicadores económicos y coyuntura sociopolítica',
        description:
          'Interpreta gráficos macroeconómicos, noticias y documentos constitucionales para elaborar análisis críticos fundamentados.',
      },
      {
        dimension: 'ACTITUDINAL',
        title: 'Responsabilidad ciudadana, pensamiento crítico y conciencia social',
        description:
          'Participa constructivamente en debates sobre equidad, transparencia y sostenibilidad con respeto y compromiso democrático.',
      },
    ],
  },
};

const PIAR_TEMPLATES: Record<string, PiarTemplate> = {
  PYC: {
    dimension: 'COMUNICATIVO',
    title: 'PIAR · Comunicación funcional con apoyos visuales y pictogramas',
    description:
      'Expresa necesidades, ideas e historias breves apoyándose en pictogramas, láminas secuenciadas o mediación verbal guiada, evidenciando progreso comunicativo.',
    piarNotes:
      'Decreto 1421: permitir respuestas orales o mediante tableros de imágenes, instrucciones segmentadas en pasos cortos y tiempo adicional.',
  },
  AYC: {
    dimension: 'CORPORAL',
    title: 'PIAR · Participación motriz y artística con materiales adaptados',
    description:
      'Participa en actividades plásticas y motrices usando herramientas ergonómicas y acompañamiento cercano, fortaleciendo coordinación y disfrute.',
    piarNotes:
      'Decreto 1421: utilizar materiales de agarre grueso, pausas sensoriales activas y valoración del avance individual sin comparación normativa.',
  },
  MAT: {
    dimension: 'PROCEDIMENTAL',
    title: 'PIAR · Resolución de situaciones matemáticas con apoyo concreto',
    description:
      'Resuelve ejercicios numéricos y problemas cotidianos esenciales utilizando material manipulativo, esquemas visuales o calculadora como ajuste razonable.',
    piarNotes:
      'Decreto 1421: reducir densidad de ejercicios por guía, proveer ejemplos resueltos paso a paso, material concreto y tiempo flexible en evaluaciones.',
  },
  LEN: {
    dimension: 'COMUNICATIVO',
    title: 'PIAR · Comprensión y expresión de ideas centrales con apoyo multimodal',
    description:
      'Identifica ideas principales de textos adaptados y expresa su comprensión de forma oral, gráfica o escrita breve con acompañamiento pedagógico.',
    piarNotes:
      'Decreto 1421: ofrecer textos con lectura fácil o apoyo auditivo, evaluar comprensión mediante preguntas directas/orales y valorar avances progresivos.',
  },
  CIN: {
    dimension: 'COGNITIVO',
    title: 'PIAR · Reconocimiento de conceptos científicos clave con apoyos gráficos',
    description:
      'Identifica fenómenos naturales esenciales mediante mapas visuales, demostraciones prácticas y esquemas guiados relacionados con su vida cotidiana.',
    piarNotes:
      'Decreto 1421: priorizar aprendizaje experiencial, fichas visuales con vocabulario simplificado y evaluación práctica u oral.',
  },
};

const PIAR_KEY_SUBJECTS = new Set(['PYC', 'AYC', 'MAT', 'LEN', 'CIN']);

function resolveCycle(gradeCode: string, educationLevel: string): string {
  if (educationLevel === 'PREESCOLAR') return 'PREESCOLAR';
  if (['G01', 'G02', 'G03', '1', '2', '3'].includes(gradeCode)) return 'PRIMARIA_BAJA';
  if (['G04', 'G05', '4', '5'].includes(gradeCode)) return 'PRIMARIA_ALTA';
  if (educationLevel === 'BASICA_SECUNDARIA') return 'SECUNDARIA';
  return 'MEDIA';
}

function getTemplatesFor(
  subjectCode: string,
  gradeCode: string,
  educationLevel: string,
  subjectName: string,
): PerformanceTemplate[] {
  const entry = SUBJECT_TEMPLATES[subjectCode.toUpperCase()];
  if (entry) {
    const cycle = resolveCycle(gradeCode.toUpperCase(), educationLevel);
    if (entry[cycle]) return entry[cycle];
    if (entry.DEFAULT) return entry.DEFAULT;
  }
  return [
    {
      dimension: 'COGNITIVO',
      title: `Comprensión conceptual fundamental en ${subjectName}`,
      description: `Comprende y explica los conceptos esenciales de ${subjectName} correspondientes al periodo académico, relacionándolos con su contexto.`,
    },
    {
      dimension: 'PROCEDIMENTAL',
      title: `Aplicación práctica y talleres en ${subjectName}`,
      description: `Desarrolla actividades, ejercicios y proyectos de ${subjectName} demostrando apropiación metodológica y precisión en sus evidencias.`,
    },
    {
      dimension: 'ACTITUDINAL',
      title: 'Compromiso, participación y trabajo colaborativo',
      description: `Asume una actitud responsable, respetuosa y participativa durante las sesiones de ${subjectName}, cumpliendo oportunamente sus acuerdos.`,
    },
  ];
}

async function main(): Promise<void> {
  const slugArg = process.argv.find((a) => a.startsWith('--slug='))?.split('=')[1]?.trim();
  const setProfilePerformanceOnly = process.argv.includes('--set-profile-performance-only');

  const masterPrisma = new MasterPrismaClient();
  try {
    const tenants = await masterPrisma.tenant.findMany({
      where: {
        status: 'ACTIVE',
        deletedAt: null,
        ...(slugArg ? { slug: slugArg } : {}),
      },
      orderBy: { slug: 'asc' },
    });

    if (tenants.length === 0) {
      console.log(`[seed-sample-performances] No se encontraron colegios activos${slugArg ? ` con slug="${slugArg}"` : ''}.`);
      return;
    }

    for (const tenant of tenants) {
      if (setProfilePerformanceOnly) {
        await masterPrisma.tenant.update({
          where: { id: tenant.id },
          data: {
            gradingProfile: 'PERFORMANCE_ONLY',
            allowQualitativeLevels: true,
            allowPiarAdjustments: true,
          },
        });
      }

      const plainPass = decryptCompactSecret(tenant.dbPasswordEncrypted);
      const tenantUrl = `mysql://${encodeURIComponent(tenant.dbUser)}:${encodeURIComponent(plainPass)}@${tenant.dbHost}:${tenant.dbPort}/${tenant.dbName}`;
      const prisma = new TenantPrismaClient({ datasources: { db: { url: tenantUrl } } });

      try {
        await syncTenantGradingPhase5B(prisma);

        const activeYear =
          (await prisma.academicYear.findFirst({
            where: { deletedAt: null, OR: [{ status: 'VIGENTE' }, { isCurrent: true }] },
            orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
          })) ??
          (await prisma.academicYear.findFirst({
            where: { deletedAt: null },
            orderBy: { yearCode: 'desc' },
          }));

        if (!activeYear) {
          console.log(`[${tenant.slug}] Sin año lectivo configurado; omitido.`);
          continue;
        }

        const periods = await prisma.academicPeriod.findMany({
          where: { academicYearId: activeYear.id },
          orderBy: { periodNumber: 'asc' },
        });
        const targetPeriod =
          periods.find((p) => p.status === 'OPEN') ?? periods[periods.length - 1] ?? null;
        const prevPeriod =
          targetPeriod && periods.length > 1
            ? periods.find((p) => p.periodNumber === targetPeriod.periodNumber - 1) ??
              periods.find((p) => p.id !== targetPeriod.id) ??
              null
            : null;

        if (!targetPeriod) {
          console.log(`[${tenant.slug}] Sin periodos en ${activeYear.name}; omitido.`);
          continue;
        }

        const adminUser = await prisma.user.findFirst({
          where: {
            deletedAt: null,
            userRoles: { some: { role: { code: { in: ['SCHOOL_ADMIN', 'RECTOR'] } } } },
          },
          select: { id: true },
        });

        // Unión de pares (gradeLevel, subject) desde malla curricular + carga docente vigente
        const [curriculumRows, assignmentRows] = await Promise.all([
          prisma.curriculumPlan.findMany({
            where: { academicYearId: activeYear.id },
            include: {
              gradeLevel: {
                select: { id: true, code: true, name: true, educationLevel: true, sortOrder: true },
              },
              subject: { select: { id: true, code: true, name: true } },
            },
          }),
          prisma.teacherAssignment.findMany({
            where: {
              isActive: true,
              academicGroup: { academicYearId: activeYear.id, isActive: true, deletedAt: null },
            },
            include: {
              academicGroup: {
                include: {
                  gradeLevel: {
                    select: { id: true, code: true, name: true, educationLevel: true, sortOrder: true },
                  },
                },
              },
              subject: { select: { id: true, code: true, name: true } },
            },
          }),
        ]);

        const pairMap = new Map<
          string,
          {
            gradeLevel: { id: string; code: string; name: string; educationLevel: string; sortOrder: number };
            subject: { id: string; code: string; name: string };
          }
        >();

        for (const r of curriculumRows) {
          pairMap.set(`${r.gradeLevelId}|${r.subjectId}`, {
            gradeLevel: r.gradeLevel,
            subject: r.subject,
          });
        }
        for (const a of assignmentRows) {
          const key = `${a.academicGroup.gradeLevelId}|${a.subjectId}`;
          if (!pairMap.has(key)) {
            pairMap.set(key, {
              gradeLevel: a.academicGroup.gradeLevel,
              subject: a.subject,
            });
          }
        }

        const pairs = Array.from(pairMap.values()).sort(
          (a, b) =>
            a.gradeLevel.sortOrder - b.gradeLevel.sortOrder ||
            a.subject.name.localeCompare(b.subject.name, 'es'),
        );

        let createdStd = 0;
        let createdPiar = 0;
        let createdPrev = 0;
        let skipped = 0;

        async function ensurePerf(data: {
          academicYearId: string;
          academicPeriodId: string;
          subjectId: string;
          gradeLevelId: string;
          code: string;
          title: string;
          description: string;
          dimension: string;
          isPiarAdapted: boolean;
          piarNotes: string | null;
        }): Promise<boolean> {
          const exists = await prisma.learningPerformance.findFirst({
            where: {
              academicPeriodId: data.academicPeriodId,
              subjectId: data.subjectId,
              gradeLevelId: data.gradeLevelId,
              teacherAssignmentId: null,
              code: data.code,
              deletedAt: null,
            },
            select: { id: true },
          });
          if (exists) {
            skipped += 1;
            return false;
          }
          await prisma.learningPerformance.create({
            data: {
              ...data,
              teacherAssignmentId: null,
              weightPct: null,
              sortOrder: extractPerformanceCodeSortOrder(data.code, 1),
              isActive: true,
              createdById: adminUser?.id ?? null,
            },
          });
          return true;
        }

        const prevSampleGrades = new Set<string>();
        for (const p of pairs) {
          if (prevSampleGrades.size < 4) prevSampleGrades.add(p.gradeLevel.id);
        }

        for (const { gradeLevel: g, subject: s } of pairs) {
          const templates = getTemplatesFor(s.code, g.code, g.educationLevel, s.name);

          for (let i = 0; i < templates.length; i += 1) {
            const tpl = templates[i];
            const inserted = await ensurePerf({
              academicYearId: activeYear.id,
              academicPeriodId: targetPeriod.id,
              subjectId: s.id,
              gradeLevelId: g.id,
              code: `DES-0${i + 1}`,
              title: tpl.title,
              description: tpl.description,
              dimension: tpl.dimension,
              isPiarAdapted: false,
              piarNotes: null,
            });
            if (inserted) createdStd += 1;
          }

          if (PIAR_KEY_SUBJECTS.has(s.code.toUpperCase()) && PIAR_TEMPLATES[s.code.toUpperCase()]) {
            const piar = PIAR_TEMPLATES[s.code.toUpperCase()];
            const inserted = await ensurePerf({
              academicYearId: activeYear.id,
              academicPeriodId: targetPeriod.id,
              subjectId: s.id,
              gradeLevelId: g.id,
              code: 'PIAR-01',
              title: piar.title,
              description: piar.description,
              dimension: piar.dimension,
              isPiarAdapted: true,
              piarNotes: piar.piarNotes,
            });
            if (inserted) createdPiar += 1;
          }

          if (
            prevPeriod &&
            prevSampleGrades.has(g.id) &&
            PIAR_KEY_SUBJECTS.has(s.code.toUpperCase())
          ) {
            for (let i = 0; i < 2; i += 1) {
              const tpl = templates[i];
              const inserted = await ensurePerf({
                academicYearId: activeYear.id,
                academicPeriodId: prevPeriod.id,
                subjectId: s.id,
                gradeLevelId: g.id,
                code: `DES-P${prevPeriod.periodNumber}-0${i + 1}`,
                title: `[P${prevPeriod.periodNumber}] ${tpl.title}`,
                description: `${tpl.description} (Ejemplo del periodo ${prevPeriod.periodNumber} para probar clonación).`,
                dimension: tpl.dimension,
                isPiarAdapted: false,
                piarNotes: null,
              });
              if (inserted) createdPrev += 1;
            }
          }
        }

        const totalActive = await prisma.learningPerformance.count({ where: { deletedAt: null } });
        console.log(
          `[${tenant.slug}] OK (${activeYear.yearCode} · ${targetPeriod.name}${setProfilePerformanceOnly ? ' · perfil=PERFORMANCE_ONLY' : ''}): +${createdStd} estándar, +${createdPiar} PIAR, +${createdPrev} periodo previo (${skipped} existentes) · total activos=${totalActive}`,
        );
      } finally {
        await prisma.$disconnect();
      }
    }
  } finally {
    await masterPrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[seed-sample-performances] ERROR:', err);
  process.exit(1);
});
