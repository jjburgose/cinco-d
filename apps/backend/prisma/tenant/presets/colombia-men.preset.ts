export interface PresetPerformanceLevel {
  nationalLevel: 'SUPERIOR' | 'ALTO' | 'BASICO' | 'BAJO';
  code: string;
  label: string;
  minScore: number;
  maxScore: number;
  isPassing: boolean;
  badgeColorHex: string;
  sortOrder: number;
}

export interface PresetEvaluationComponent {
  code: string;
  name: string;
  weightPct: number;
  sortOrder: number;
}

export interface NormativePresetDefinition {
  presetCode: 'COLOMBIA_MEN' | 'GENERIC_LATAM';
  normativeRulesJson: Record<string, boolean | string>;
  gradingScale: {
    name: string;
    minScore: number;
    maxScore: number;
    passingScore: number;
    decimalPlaces: number;
    roundingMode: 'HALF_UP' | 'TRUNCATE' | 'CEIL';
    evaluationModel: 'DIRECT_PERIOD_GRADE' | 'WEIGHTED_COMPONENTS' | 'ACHIEVEMENT_INDICATORS';
    periodsCount: number;
    maxFailedAreasToPromote: number;
    levels: PresetPerformanceLevel[];
    components: PresetEvaluationComponent[];
  };
  shifts: Array<{ code: string; name: string; simatCode?: string; startsTime?: string; endsTime?: string }>;
  grades: Array<{
    code: string;
    name: string;
    simatGradeCode?: string;
    educationLevel: string;
    educationMode: 'TRADITIONAL' | 'CLEI' | 'FLEXIBLE_MODEL' | 'OTHER';
    mediaCharacter: 'ACADEMIC' | 'TECHNICAL' | 'NOT_APPLICABLE';
    sortOrder: number;
  }>;
  areas: Array<{ code: string; name: string; isMandatory: boolean; sortOrder: number }>;
  withdrawalCauses: Array<{ simpadeCode: string; category: string; name: string }>;
}

export const COLOMBIA_MEN_PRESET: NormativePresetDefinition = {
  presetCode: 'COLOMBIA_MEN',
  normativeRulesJson: {
    decreto1290_2009: true,
    ley115_1994: true,
    decreto1421_2017_piar: true,
    ley1620_2013_convivencia: true,
    ley1581_2012_habeas_data: true,
    simatInteroperability: true,
    simpadeInteroperability: true,
    requireDaneOptional: false,
  },
  gradingScale: {
    name: 'Escala Nacional 5D — Decreto 1290 de 2009',
    minScore: 1.0,
    maxScore: 5.0,
    passingScore: 3.0,
    decimalPlaces: 2,
    roundingMode: 'HALF_UP',
    evaluationModel: 'WEIGHTED_COMPONENTS',
    periodsCount: 4,
    maxFailedAreasToPromote: 2,
    levels: [
      { nationalLevel: 'SUPERIOR', code: 'SUPERIOR', label: 'Desempeño Superior', minScore: 4.6, maxScore: 5.0, isPassing: true, badgeColorHex: '#15803D', sortOrder: 1 },
      { nationalLevel: 'ALTO', code: 'ALTO', label: 'Desempeño Alto', minScore: 4.0, maxScore: 4.59, isPassing: true, badgeColorHex: '#1D4ED8', sortOrder: 2 },
      { nationalLevel: 'BASICO', code: 'BASICO', label: 'Desempeño Básico', minScore: 3.0, maxScore: 3.99, isPassing: true, badgeColorHex: '#D97706', sortOrder: 3 },
      { nationalLevel: 'BAJO', code: 'BAJO', label: 'Desempeño Bajo', minScore: 1.0, maxScore: 2.99, isPassing: false, badgeColorHex: '#DC2626', sortOrder: 4 },
    ],
    components: [
      { code: 'COGNITIVO', name: 'Componente Cognitivo (Evaluaciones)', weightPct: 50.0, sortOrder: 1 },
      { code: 'PROCEDIMENTAL', name: 'Componente Procedimental (Talleres y Tareas)', weightPct: 30.0, sortOrder: 2 },
      { code: 'ACTITUDINAL', name: 'Componente Actitudinal y Autoevaluación', weightPct: 20.0, sortOrder: 3 },
    ],
  },
  shifts: [
    { code: 'COMPLETA', name: 'Jornada Completa / Única', simatCode: '1', startsTime: '07:00', endsTime: '15:00' },
    { code: 'MANANA', name: 'Jornada Mañana', simatCode: '2', startsTime: '06:30', endsTime: '12:30' },
    { code: 'TARDE', name: 'Jornada Tarde', simatCode: '3', startsTime: '12:30', endsTime: '18:30' },
    { code: 'NOCTURNA', name: 'Jornada Nocturna', simatCode: '4', startsTime: '18:30', endsTime: '22:00' },
    { code: 'FIN_SEMANA', name: 'Fin de Semana', simatCode: '5', startsTime: '07:00', endsTime: '17:00' },
  ],
  grades: [
    { code: 'TRANSICION', name: 'Transición', simatGradeCode: '0', educationLevel: 'PREESCOLAR', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 0 },
    { code: 'GRADO_01', name: 'Primero (1°)', simatGradeCode: '1', educationLevel: 'BASICA_PRIMARIA', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 1 },
    { code: 'GRADO_02', name: 'Segundo (2°)', simatGradeCode: '2', educationLevel: 'BASICA_PRIMARIA', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 2 },
    { code: 'GRADO_03', name: 'Tercero (3°)', simatGradeCode: '3', educationLevel: 'BASICA_PRIMARIA', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 3 },
    { code: 'GRADO_04', name: 'Cuarto (4°)', simatGradeCode: '4', educationLevel: 'BASICA_PRIMARIA', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 4 },
    { code: 'GRADO_05', name: 'Quinto (5°)', simatGradeCode: '5', educationLevel: 'BASICA_PRIMARIA', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 5 },
    { code: 'GRADO_06', name: 'Sexto (6°)', simatGradeCode: '6', educationLevel: 'BASICA_SECUNDARIA', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 6 },
    { code: 'GRADO_07', name: 'Séptimo (7°)', simatGradeCode: '7', educationLevel: 'BASICA_SECUNDARIA', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 7 },
    { code: 'GRADO_08', name: 'Octavo (8°)', simatGradeCode: '8', educationLevel: 'BASICA_SECUNDARIA', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 8 },
    { code: 'GRADO_09', name: 'Noveno (9°)', simatGradeCode: '9', educationLevel: 'BASICA_SECUNDARIA', educationMode: 'TRADITIONAL', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 9 },
    { code: 'GRADO_10', name: 'Décimo (10°)', simatGradeCode: '10', educationLevel: 'MEDIA', educationMode: 'TRADITIONAL', mediaCharacter: 'ACADEMIC', sortOrder: 10 },
    { code: 'GRADO_11', name: 'Undécimo (11°)', simatGradeCode: '11', educationLevel: 'MEDIA', educationMode: 'TRADITIONAL', mediaCharacter: 'ACADEMIC', sortOrder: 11 },
    { code: 'CLEI_1', name: 'CLEI I (Ciclo 1)', simatGradeCode: '21', educationLevel: 'CLEI', educationMode: 'CLEI', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 21 },
    { code: 'CLEI_2', name: 'CLEI II (Ciclo 2)', simatGradeCode: '22', educationLevel: 'CLEI', educationMode: 'CLEI', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 22 },
    { code: 'CLEI_3', name: 'CLEI III (Ciclo 3)', simatGradeCode: '23', educationLevel: 'CLEI', educationMode: 'CLEI', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 23 },
    { code: 'CLEI_4', name: 'CLEI IV (Ciclo 4)', simatGradeCode: '24', educationLevel: 'CLEI', educationMode: 'CLEI', mediaCharacter: 'NOT_APPLICABLE', sortOrder: 24 },
    { code: 'CLEI_5', name: 'CLEI V (Ciclo 5)', simatGradeCode: '25', educationLevel: 'CLEI', educationMode: 'CLEI', mediaCharacter: 'ACADEMIC', sortOrder: 25 },
    { code: 'CLEI_6', name: 'CLEI VI (Ciclo 6)', simatGradeCode: '26', educationLevel: 'CLEI', educationMode: 'CLEI', mediaCharacter: 'ACADEMIC', sortOrder: 26 },
  ],
  areas: [
    { code: 'MAT', name: 'Matemáticas', isMandatory: true, sortOrder: 1 },
    { code: 'HUM', name: 'Humanidades, Lengua Castellana e Idiomas Extranjeros', isMandatory: true, sortOrder: 2 },
    { code: 'CNA', name: 'Ciencias Naturales y Educación Ambiental', isMandatory: true, sortOrder: 3 },
    { code: 'CSO', name: 'Ciencias Sociales, Historia, Geografía y Constitución', isMandatory: true, sortOrder: 4 },
    { code: 'ART', name: 'Educación Artística y Cultural', isMandatory: true, sortOrder: 5 },
    { code: 'ETI', name: 'Educación Ética y en Valores Humanos', isMandatory: true, sortOrder: 6 },
    { code: 'EFI', name: 'Educación Física, Recreación y Deportes', isMandatory: true, sortOrder: 7 },
    { code: 'REL', name: 'Educación Religiosa', isMandatory: true, sortOrder: 8 },
    { code: 'TEC', name: 'Tecnología e Informática', isMandatory: true, sortOrder: 9 },
  ],
  withdrawalCauses: [
    { simpadeCode: 'SIMPADE_01', category: 'FAMILIAR', name: 'Cambio de domicilio o traslado de ciudad' },
    { simpadeCode: 'SIMPADE_02', category: 'ECONOMICA', name: 'Dificultades económicas del núcleo familiar' },
    { simpadeCode: 'SIMPADE_03', category: 'SALUD', name: 'Enfermedad o calamidad médica del estudiante' },
    { simpadeCode: 'SIMPADE_04', category: 'ACADEMICA', name: 'Bajo rendimiento académico o repitencia reiterada' },
    { simpadeCode: 'SIMPADE_05', category: 'CONVIVENCIA', name: 'Situación de convivencia escolar o acoso' },
    { simpadeCode: 'SIMPADE_06', category: 'INSTITUCIONAL', name: 'Traslado voluntario a otra institución educativa' },
    { simpadeCode: 'SIMPADE_07', category: 'LABORAL', name: 'Vinculación laboral temprana o responsabilidades del hogar' },
    { simpadeCode: 'SIMPADE_99', category: 'OTRA', name: 'Otra causa tipificada por secretaría académica' },
  ],
};
