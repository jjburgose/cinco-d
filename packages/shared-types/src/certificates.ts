export const INSTITUTION_CHARACTER_VALUES = [
  'OFICIAL',
  'PRIVADO',
  'OFICIAL_CONCESION',
] as const;
export type InstitutionCharacterCode = (typeof INSTITUTION_CHARACTER_VALUES)[number];

export const INSTITUTION_CHARACTER_LABELS: Record<InstitutionCharacterCode, string> = {
  OFICIAL: 'OFICIAL',
  PRIVADO: 'PRIVADO',
  OFICIAL_CONCESION: 'OFICIAL EN CONCESIÓN',
};

export const CERTIFICATE_NUMERIC_SCORE_MODES = ['AUTO', 'ALWAYS', 'NEVER'] as const;
export type CertificateNumericScoreMode = (typeof CERTIFICATE_NUMERIC_SCORE_MODES)[number];

export const CERTIFICATE_PREVIOUS_YEARS_FILTERS = [
  'PROMOTED_ONLY',
  'ALL_EXCEPT_CANCELLED',
] as const;
export type CertificatePreviousYearsFilter = (typeof CERTIFICATE_PREVIOUS_YEARS_FILTERS)[number];

export const CERTIFICATE_MARGIN_PRESETS = ['NARROW', 'NORMAL', 'WIDE'] as const;
export type CertificateMarginPreset = (typeof CERTIFICATE_MARGIN_PRESETS)[number];

export const CERTIFICATE_SIGNATURE_ANCHORS = ['BOTTOM', 'FLOW'] as const;
export type CertificateSignatureAnchor = (typeof CERTIFICATE_SIGNATURE_ANCHORS)[number];

export interface CertificatePrintLayoutSettings {
  fitToOnePage: boolean;
  marginPreset: CertificateMarginPreset;
  scalePct: number;
  fontSizePx: number;
  lineHeight: number;
  paragraphGapPx: number;
  tableCellPaddingY: number;
  signatureTopGapPx: number;
  framePaddingPx: number;
  signatureAnchor: CertificateSignatureAnchor;
}

export const DEFAULT_CERTIFICATE_PRINT_LAYOUT: CertificatePrintLayoutSettings = {
  fitToOnePage: true,
  marginPreset: 'NORMAL',
  scalePct: 100,
  fontSizePx: 11.5,
  lineHeight: 1.45,
  paragraphGapPx: 8,
  tableCellPaddingY: 4,
  signatureTopGapPx: 14,
  framePaddingPx: 12,
  signatureAnchor: 'BOTTOM',
};

export const SYSTEM_CERTIFICATE_CODES = [
  'CERTIFICADO_PROMOCION',
  'CONSTANCIA_MATRICULA',
  'CONSTANCIA_ANIOS_ANTERIORES',
  'CONSTANCIA_INTENSIDAD_HORARIA',
  'CERTIFICADO_UNIVERSIDAD',
] as const;
export type SystemCertificateCode = (typeof SYSTEM_CERTIFICATE_CODES)[number];

export const LEGACY_CERTIFICATE_DOCUMENT_KINDS = [
  'CERTIFICADO_ESTUDIO',
  'CERTIFICADO_NOTAS',
  'CERTIFICADO_MATRICULA',
] as const;
export type LegacyCertificateDocumentKindCode =
  (typeof LEGACY_CERTIFICATE_DOCUMENT_KINDS)[number];

export type CertificateVariableCategory =
  | 'INSTITUTION'
  | 'CAMPUS_GROUP'
  | 'STUDENT'
  | 'ENROLLMENT'
  | 'EXPEDITION'
  | 'PROMOTION_GRADES'
  | 'PREVIOUS_YEARS'
  | 'HOURLY_INTENSITY'
  | 'UNIVERSITY'
  | 'AUTHORITIES';

export const CERTIFICATE_VARIABLE_CATEGORY_LABELS: Record<CertificateVariableCategory, string> = {
  INSTITUTION: 'Institución y Ubicación',
  CAMPUS_GROUP: 'Sede y Grupo',
  STUDENT: 'Estudiante',
  ENROLLMENT: 'Matrícula y Fechas',
  EXPEDITION: 'Expedición y Trámite',
  PROMOTION_GRADES: 'Promoción, Notas y Escala',
  PREVIOUS_YEARS: 'Años Anteriores',
  HOURLY_INTENSITY: 'Intensidad Horaria',
  UNIVERSITY: 'Certificado Universidad',
  AUTHORITIES: 'Autoridades y Legal',
};

export interface CertificateVariableMeta {
  token: string;
  path: string;
  label: string;
  description: string;
  example: string;
  category: CertificateVariableCategory;
  scope?:
    | 'ROOT'
    | 'ASIGNATURAS'
    | 'RECUPERACIONES'
    | 'HISTORIAL_ANIOS'
    | 'INTENSIDAD_HORARIA'
    | 'ESCALA_NIVELES';
}

export const CERTIFICATE_VARIABLE_CATALOG: readonly CertificateVariableMeta[] = [
  // INSTITUCIÓN Y UBICACIÓN
  { token: '{{colegio}}', path: 'colegio', label: 'Nombre oficial del colegio', description: 'Nombre institucional completo configurado en Datos de la Institución.', example: 'INSTITUCIÓN EDUCATIVA PÍO XII', category: 'INSTITUTION' },
  { token: '{{colegio_corto}}', path: 'colegio_corto', label: 'Nombre corto del colegio', description: 'Abreviatura o nombre corto del colegio.', example: 'I. E. PÍO XII', category: 'INSTITUTION' },
  { token: '{{lema}}', path: 'lema', label: 'Lema institucional', description: 'Lema registrado en la configuración del colegio.', example: 'Ciencia, Virtud y Liderazgo', category: 'INSTITUTION' },
  { token: '{{decreto_aprobacion}}', path: 'decreto_aprobacion', label: 'Decreto / Resolución de aprobación', description: 'Acto administrativo de reconocimiento oficial.', example: 'Resolución No. 1420 de 2018 - Secretaría de Educación', category: 'INSTITUTION' },
  { token: '{{nit}}', path: 'nit', label: 'NIT institucional', description: 'Número de identificación tributaria del colegio.', example: '891201442-8', category: 'INSTITUTION' },
  { token: '{{dane}}', path: 'dane', label: 'Código DANE institucional', description: 'Código DANE principal del establecimiento educativo.', example: '186001000175', category: 'INSTITUTION' },
  { token: '{{icfes}}', path: 'icfes', label: 'Código ICFES institucional', description: 'Registro ICFES configurado a nivel de institución.', example: '015420', category: 'INSTITUTION' },
  { token: '{{caracter_institucion}}', path: 'caracter_institucion', label: 'Carácter (mayúsculas)', description: 'Naturaleza jurídica: OFICIAL, PRIVADO u OFICIAL EN CONCESIÓN.', example: 'OFICIAL', category: 'INSTITUTION' },
  { token: '{{caracter_institucion_minuscula}}', path: 'caracter_institucion_minuscula', label: 'Carácter (minúsculas)', description: 'Naturaleza jurídica en minúsculas para redacción corrida.', example: 'oficial', category: 'INSTITUTION' },
  { token: '{{calendario}}', path: 'calendario', label: 'Calendario escolar', description: 'Calendario A, B o Personalizado del establecimiento.', example: 'A', category: 'INSTITUTION' },
  { token: '{{pais}}', path: 'pais', label: 'País', description: 'País de ubicación del colegio.', example: 'Colombia', category: 'INSTITUTION' },
  { token: '{{departamento}}', path: 'departamento', label: 'Departamento', description: 'Departamento donde funciona la institución.', example: 'Putumayo', category: 'INSTITUTION' },
  { token: '{{municipio}}', path: 'municipio', label: 'Municipio / Ciudad', description: 'Ciudad o municipio de expedición configurado en la institución.', example: 'Mocoa', category: 'INSTITUTION' },
  { token: '{{direccion_colegio}}', path: 'direccion_colegio', label: 'Dirección del colegio', description: 'Dirección física institucional.', example: 'Calle 7 No. 12-45 Centro', category: 'INSTITUTION' },
  { token: '{{telefono_colegio}}', path: 'telefono_colegio', label: 'Teléfono del colegio', description: 'Teléfono de contacto institucional.', example: '(608) 420-1234', category: 'INSTITUTION' },
  { token: '{{correo_colegio}}', path: 'correo_colegio', label: 'Correo del colegio', description: 'Correo electrónico institucional público.', example: 'secretaria@colegio.edu.co', category: 'INSTITUTION' },
  { token: '{{sitio_web}}', path: 'sitio_web', label: 'Sitio web institucional', description: 'Dirección web oficial del colegio.', example: 'https://demo.cincod.edu.co', category: 'INSTITUTION' },

  // SEDE Y GRUPO
  { token: '{{sede}}', path: 'sede', label: 'Nombre de la sede', description: 'Sede donde está matriculado el estudiante.', example: 'Sede Principal', category: 'CAMPUS_GROUP' },
  { token: '{{sede_codigo}}', path: 'sede_codigo', label: 'Código interno de sede', description: 'Código de la sede en CINCO D.', example: 'SEDE-01', category: 'CAMPUS_GROUP' },
  { token: '{{sede_dane}}', path: 'sede_dane', label: 'Código DANE de la sede', description: 'Código DANE propio de la sede (respaldo: DANE institucional).', example: '186001000175', category: 'CAMPUS_GROUP' },
  { token: '{{sede_icfes}}', path: 'sede_icfes', label: 'Código ICFES de la sede', description: 'Código ICFES propio de la sede (respaldo: ICFES institucional).', example: '015420', category: 'CAMPUS_GROUP' },
  { token: '{{jornada}}', path: 'jornada', label: 'Jornada', description: 'Jornada escolar del grupo (Mañana, Tarde, Única, Nocturna...).', example: 'Mañana', category: 'CAMPUS_GROUP' },
  { token: '{{grado}}', path: 'grado', label: 'Grado', description: 'Nombre del grado cursado o matriculado.', example: 'Undécimo', category: 'CAMPUS_GROUP' },
  { token: '{{grupo}}', path: 'grupo', label: 'Grupo', description: 'Etiqueta del grupo académico.', example: '01', category: 'CAMPUS_GROUP' },
  { token: '{{nivel_educativo}}', path: 'nivel_educativo', label: 'Nivel educativo', description: 'Nivel en texto legible: Preescolar, Básica Primaria, Básica Secundaria, Media o CLEI.', example: 'Media', category: 'CAMPUS_GROUP' },
  { token: '{{director_grupo}}', path: 'director_grupo', label: 'Director(a) de grupo', description: 'Nombre completo del director de grupo asignado.', example: 'Prof. Luis Fernando Gómez', category: 'CAMPUS_GROUP' },
  { token: '{{coordinador}}', path: 'coordinador', label: 'Coordinador(a) asignado', description: 'Coordinador académico o general asignado al grupo.', example: 'Esp. Claudia Patricia Ruiz', category: 'CAMPUS_GROUP' },

  // ESTUDIANTE
  { token: '{{estudiante}}', path: 'estudiante', label: 'Nombre completo (Nombres Apellidos)', description: 'Nombre completo natural del estudiante.', example: 'Sofía Valentina Morales Rojas', category: 'STUDENT' },
  { token: '{{estudiante_apellidos_nombres}}', path: 'estudiante_apellidos_nombres', label: 'Nombre completo (Apellidos Nombres)', description: 'Apellidos seguidos de nombres del estudiante.', example: 'Morales Rojas Sofía Valentina', category: 'STUDENT' },
  { token: '{{nombres}}', path: 'nombres', label: 'Nombres', description: 'Primer y segundo nombre del estudiante.', example: 'Sofía Valentina', category: 'STUDENT' },
  { token: '{{apellidos}}', path: 'apellidos', label: 'Apellidos', description: 'Primer y segundo apellido del estudiante.', example: 'Morales Rojas', category: 'STUDENT' },
  { token: '{{tipo_documento}}', path: 'tipo_documento', label: 'Tipo de documento (sigla)', description: 'Sigla oficial del documento (TI, CC, RC, PPT, CE...).', example: 'TI', category: 'STUDENT' },
  { token: '{{tipo_documento_nombre}}', path: 'tipo_documento_nombre', label: 'Tipo de documento (nombre completo)', description: 'Nombre completo del documento (Tarjeta de Identidad, Cédula de Ciudadanía...).', example: 'Tarjeta de Identidad', category: 'STUDENT' },
  { token: '{{numero_documento}}', path: 'numero_documento', label: 'Número de documento', description: 'Número de identificación del estudiante.', example: '1089456321', category: 'STUDENT' },
  { token: '{{documento}}', path: 'documento', label: 'Documento corto (Sigla + Número)', description: 'Combinación de sigla y número.', example: 'TI 1089456321', category: 'STUDENT' },
  { token: '{{documento_completo}}', path: 'documento_completo', label: 'Documento formal completo', description: 'Nombre completo del documento + Nro. + número.', example: 'Tarjeta de Identidad Nro. 1089456321', category: 'STUDENT' },
  { token: '{{codigo_estudiante}}', path: 'codigo_estudiante', label: 'Código del estudiante', description: 'Código institucional interno del estudiante.', example: 'EST-2026-0142', category: 'STUDENT' },
  { token: '{{fecha_nacimiento}}', path: 'fecha_nacimiento', label: 'Fecha de nacimiento', description: 'Fecha de nacimiento del estudiante (dd/mm/aaaa).', example: '14/05/2010', category: 'STUDENT' },
  { token: '{{sexo}}', path: 'sexo', label: 'Sexo biológico', description: 'Descripción del sexo registrado en SIMAT.', example: 'Femenino', category: 'STUDENT' },
  { token: '{{direccion_estudiante}}', path: 'direccion_estudiante', label: 'Dirección de residencia', description: 'Dirección del estudiante.', example: 'Carrera 9 # 14-22', category: 'STUDENT' },
  { token: '{{celular_estudiante}}', path: 'celular_estudiante', label: 'Teléfono / Celular', description: 'Teléfono registrado del estudiante o acudiente.', example: '312 456 7890', category: 'STUDENT' },
  { token: '{{correo_estudiante}}', path: 'correo_estudiante', label: 'Correo del estudiante', description: 'Correo electrónico del estudiante.', example: 'sofia.morales@correo.com', category: 'STUDENT' },
  { token: '{{acudiente_principal}}', path: 'acudiente_principal', label: 'Acudiente principal', description: 'Nombre completo del acudiente principal registrado.', example: 'Andrea Rojas Mendoza', category: 'STUDENT' },

  // MATRÍCULA Y FECHAS
  { token: '{{codigo_matricula}}', path: 'codigo_matricula', label: 'Código de matrícula', description: 'Número o código único de la matrícula.', example: 'MAT-2026-000142', category: 'ENROLLMENT' },
  { token: '{{anio}}', path: 'anio', label: 'Año lectivo (texto)', description: 'Año lectivo de la matrícula (ej. 2026).', example: '2026', category: 'ENROLLMENT' },
  { token: '{{anio_nombre}}', path: 'anio_nombre', label: 'Nombre completo del año lectivo', description: 'Etiqueta larga del año lectivo.', example: 'Año Lectivo 2026', category: 'ENROLLMENT' },
  { token: '{{estado_matricula}}', path: 'estado_matricula', label: 'Estado de matrícula (código)', description: 'Estado registrado en la matrícula (MATRICULADO, PROMOVIDO, RETIRADO...).', example: 'PROMOVIDO', category: 'ENROLLMENT' },
  { token: '{{estado_certificado}}', path: 'estado_certificado', label: 'Etiqueta oficial de estado', description: 'Texto configurado en el catálogo de estados para certificados.', example: 'PROMOVIDO(A)', category: 'ENROLLMENT' },
  { token: '{{estado_matricula_constancia}}', path: 'estado_matricula_constancia', label: 'Estado para Constancia de Matrícula', description: 'Estado con género inclusivo (ej. MATRICULADO(A), RETIRADO(A)).', example: 'MATRICULADO(A)', category: 'ENROLLMENT' },
  { token: '{{estado_promocion_prefijo}}', path: 'estado_promocion_prefijo', label: 'Prefijo de estado (Promoción)', description: 'Conector previo del verbo (ej. "se encuentra", "se", "fue" o vacío).', example: '', category: 'ENROLLMENT' },
  { token: '{{estado_promocion_verbo}}', path: 'estado_promocion_verbo', label: 'Verbo de estado (Promoción)', description: 'Acción principal: CURSÓ y APROBÓ, CURSANDO, CURSÓ y REPROBÓ, RETIRÓ, GRADUÓ.', example: 'CURSÓ y APROBÓ', category: 'ENROLLMENT' },
  { token: '{{es_graduado}}', path: 'es_graduado', label: '¿Es graduado? (condicional)', description: 'Bandera booleana para usar con {{#if es_graduado}}...{{/if}}.', example: 'false', category: 'ENROLLMENT' },
  { token: '{{estado_universidad}}', path: 'estado_universidad', label: 'Estado para Certificado Universidad', description: 'Texto adaptado: CURSÓ y APROBÓ, CURSA, CURSÓ y REPROBÓ, SE GRADUÓ.', example: 'CURSÓ y APROBÓ', category: 'ENROLLMENT' },
  { token: '{{fecha_matricula}}', path: 'fecha_matricula', label: 'Fecha de matrícula (dd/mm/aaaa)', description: 'Fecha corta de matrícula.', example: '15/01/2026', category: 'ENROLLMENT' },
  { token: '{{fecha_matricula_larga}}', path: 'fecha_matricula_larga', label: 'Fecha de matrícula en letras', description: 'Formato institucional: "15 de Enero de 2026".', example: '15 de Enero de 2026', category: 'ENROLLMENT' },
  { token: '{{fecha_retiro}}', path: 'fecha_retiro', label: 'Fecha de retiro (dd/mm/aaaa)', description: 'Fecha corta de retiro (solo si el estudiante está retirado/cancelado).', example: '20/08/2026', category: 'ENROLLMENT' },
  { token: '{{fecha_retiro_larga}}', path: 'fecha_retiro_larga', label: 'Fecha de retiro en letras', description: 'Fecha de retiro formateada en texto largo (vacía si no aplica).', example: '20 de Agosto de 2026', category: 'ENROLLMENT' },
  { token: '{{tiene_fecha_retiro}}', path: 'tiene_fecha_retiro', label: '¿Tiene fecha de retiro? (condicional)', description: 'Bandera booleana para {{#if tiene_fecha_retiro}}.', example: 'false', category: 'ENROLLMENT' },
  { token: '{{texto_fecha_matricula}}', path: 'texto_fecha_matricula', label: 'Línea lista de Fecha de Matrícula', description: 'Imprime "Fecha de Matrícula: ..." (o "Fecha de retiro: ..." si está retirado sin fecha separada).', example: 'Fecha de Matrícula: 15 de Enero de 2026.', category: 'ENROLLMENT' },
  { token: '{{texto_fecha_retiro}}', path: 'texto_fecha_retiro', label: 'Línea lista de Fecha de Retiro', description: 'Imprime "Fecha de retiro: ..." cuando corresponde.', example: '', category: 'ENROLLMENT' },

  // EXPEDICIÓN, CONSECUTIVO Y TRÁMITE
  { token: '{{consecutivo}}', path: 'consecutivo', label: 'Número consecutivo anual', description: 'Consecutivo automático por año asignado al emitir el certificado.', example: '124', category: 'EXPEDITION' },
  { token: '{{codigo_verificacion}}', path: 'codigo_verificacion', label: 'Código de verificación QR', description: 'Código único criptográfico del documento emitido.', example: 'CD-2026-8F4A2C91', category: 'EXPEDITION' },
  { token: '{{dia_expedicion}}', path: 'dia_expedicion', label: 'Día de expedición (01–31)', description: 'Número del día de emisión con dos dígitos.', example: '31', category: 'EXPEDITION' },
  { token: '{{dia_expedicion_letras}}', path: 'dia_expedicion_letras', label: 'Día de la semana', description: 'Nombre del día de la semana de expedición.', example: 'Jueves', category: 'EXPEDITION' },
  { token: '{{mes_expedicion}}', path: 'mes_expedicion', label: 'Mes de expedición (01–12)', description: 'Número del mes de expedición.', example: '12', category: 'EXPEDITION' },
  { token: '{{mes_expedicion_letras}}', path: 'mes_expedicion_letras', label: 'Mes de expedición en letras', description: 'Nombre del mes en español (Enero..Diciembre).', example: 'Diciembre', category: 'EXPEDITION' },
  { token: '{{anio_expedicion}}', path: 'anio_expedicion', label: 'Año de expedición', description: 'Año calendario de expedición del certificado.', example: '2026', category: 'EXPEDITION' },
  { token: '{{fecha}}', path: 'fecha', label: 'Fecha corta de expedición', description: 'Fecha de expedición dd/mm/aaaa.', example: '31/12/2026', category: 'EXPEDITION' },
  { token: '{{fecha_larga}}', path: 'fecha_larga', label: 'Fecha larga de expedición', description: 'Fecha de expedición completa en español.', example: '31 de diciembre de 2026', category: 'EXPEDITION' },
  { token: '{{fecha_emision_hora}}', path: 'fecha_emision_hora', label: 'Fecha y hora de emisión', description: 'Marca de tiempo de expedición.', example: '31/12/2026 09:30 a. m.', category: 'EXPEDITION' },
  { token: '{{ciudad_expedicion}}', path: 'ciudad_expedicion', label: 'Ciudad de expedición', description: 'Ciudad configurada para la firma del certificado (o municipio del colegio).', example: 'Mocoa', category: 'EXPEDITION' },
  { token: '{{usuario_emisor}}', path: 'usuario_emisor', label: 'Usuario emisor', description: 'Nombre del funcionario que expide el certificado.', example: 'Secretaría Académica', category: 'EXPEDITION' },
  { token: '{{proposito}}', path: 'proposito', label: 'Propósito / Fines', description: 'Motivo o entidad opcional ingresada al emitir.', example: 'para trámites de caja de compensación familiar', category: 'EXPEDITION' },
  { token: '{{observaciones}}', path: 'observaciones', label: 'Observaciones adicionales', description: 'Notas aclaratorias opcionales ingresadas al emitir.', example: 'Sin novedades disciplinarias.', category: 'EXPEDITION' },

  // PROMOCIÓN, CALIFICACIONES Y ESCALA
  { token: '{{mostrar_columna_nota}}', path: 'mostrar_columna_nota', label: '¿Mostrar columna NOTA? (condicional)', description: 'Controla si la tabla muestra nota numérica o solo Escala Nacional.', example: 'true', category: 'PROMOTION_GRADES' },
  { token: '{{tabla_colspan}}', path: 'tabla_colspan', label: 'Colspan de tabla de asignaturas', description: 'Retorna 5 cuando hay columna NOTA o 4 cuando solo hay Escala Nacional.', example: '5', category: 'PROMOTION_GRADES' },
  { token: '{{tiene_asignaturas}}', path: 'tiene_asignaturas', label: '¿Tiene asignaturas? (condicional)', description: 'Bandera booleana para validar si existen asignaturas registradas.', example: 'true', category: 'PROMOTION_GRADES' },
  { token: '{{promedio_general}}', path: 'promedio_general', label: 'Promedio general', description: 'Promedio aritmético de asignaturas evaluadas.', example: '4,4', category: 'PROMOTION_GRADES' },
  { token: '{{estado_promocion}}', path: 'estado_promocion', label: 'Concepto de promoción', description: 'Resultado consolidado (APROBADO / PROMOVIDO, PENDIENTE NIVELACIÓN, NO PROMOVIDO).', example: 'APROBADO / PROMOVIDO', category: 'PROMOTION_GRADES' },
  { token: '{{escala_convencion}}', path: 'escala_convencion', label: 'Convención de escala en línea', description: 'Resumen de rangos SIEE (ej. * SUPERIOR(S) 4.6 a 5.0 * ALTO(A) ...).', example: '* SUPERIOR(S) 4.6 a 5.0 * ALTO(A) 4.0 a 4.5 * BÁSICO(BS) 3.0 a 3.9 * BAJO(BJ) 1.0 a 2.9', category: 'PROMOTION_GRADES' },
  { token: '{{tiene_recuperaciones}}', path: 'tiene_recuperaciones', label: '¿Tiene recuperaciones fin de año?', description: 'Bandera booleana para mostrar observaciones de habilitación/recuperación.', example: 'true', category: 'PROMOTION_GRADES' },
  { token: '{{#each asignaturas}}...{{/each}}', path: 'asignaturas', label: 'Ciclo: Listado de asignaturas', description: 'Itera cada asignatura del grado con {{@index}}, {{area}}, {{asignatura}}, {{ihs}}, {{nota}}, {{desempeno}}.', example: 'Bloque repetitivo', category: 'PROMOTION_GRADES', scope: 'ASIGNATURAS' },
  { token: '{{asignatura}}', path: 'asignatura', label: 'Nombre de asignatura (en ciclo)', description: 'Usar dentro de {{#each asignaturas}} o {{#each recuperaciones}}.', example: 'Matemáticas', category: 'PROMOTION_GRADES', scope: 'ASIGNATURAS' },
  { token: '{{area}}', path: 'area', label: 'Nombre de área (en ciclo)', description: 'Usar dentro de {{#each asignaturas}}.', example: 'Matemáticas', category: 'PROMOTION_GRADES', scope: 'ASIGNATURAS' },
  { token: '{{ihs}}', path: 'ihs', label: 'Intensidad horaria semanal (en ciclo)', description: 'Horas semanales de la asignatura en la malla curricular.', example: '5', category: 'PROMOTION_GRADES', scope: 'ASIGNATURAS' },
  { token: '{{nota}}', path: 'nota', label: 'Nota definitiva (en ciclo)', description: 'Calificación numérica formateada.', example: '4,5', category: 'PROMOTION_GRADES', scope: 'ASIGNATURAS' },
  { token: '{{desempeno}}', path: 'desempeno', label: 'Escala Nacional (en ciclo)', description: 'Nivel de desempeño (SUPERIOR, ALTO, BÁSICO, BAJO).', example: 'ALTO', category: 'PROMOTION_GRADES', scope: 'ASIGNATURAS' },
  { token: '{{#each recuperaciones}}...{{/each}}', path: 'recuperaciones', label: 'Ciclo: Recuperaciones fin de año', description: 'Itera áreas/asignaturas recuperadas con {{asignatura}}, {{nota_recuperacion}} y {{desempeno_recuperacion}}.', example: 'Bloque repetitivo', category: 'PROMOTION_GRADES', scope: 'RECUPERACIONES' },
  { token: '{{#each escala_niveles}}...{{/each}}', path: 'escala_niveles', label: 'Ciclo: Niveles de escala SIEE', description: 'Itera cada nivel de desempeño con {{sigla}}, {{nombre}}, {{min}} y {{max}}.', example: 'Bloque repetitivo', category: 'PROMOTION_GRADES', scope: 'ESCALA_NIVELES' },

  // AÑOS ANTERIORES
  { token: '{{tiene_historial_anios}}', path: 'tiene_historial_anios', label: '¿Tiene matrículas anteriores?', description: 'Bandera booleana para mostrar tabla o mensaje vacío.', example: 'true', category: 'PREVIOUS_YEARS' },
  { token: '{{total_anios_cursados}}', path: 'total_anios_cursados', label: 'Total años en historial', description: 'Cantidad de años listados en el historial.', example: '5', category: 'PREVIOUS_YEARS' },
  { token: '{{#each historial_anios}}...{{/each}}', path: 'historial_anios', label: 'Ciclo: Historial de años anteriores', description: 'Itera matrículas históricas con {{anio}}, {{fecha_matricula}}, {{sede}}, {{jornada}}, {{grado}}, {{grupo}}, {{estado_certificado}}, {{promedio}}.', example: 'Bloque repetitivo', category: 'PREVIOUS_YEARS', scope: 'HISTORIAL_ANIOS' },

  // INTENSIDAD HORARIA
  { token: '{{total_horas_semanales}}', path: 'total_horas_semanales', label: 'Total horas semanales (IHS)', description: 'Suma total de horas semanales del plan de estudios del grado.', example: '30', category: 'HOURLY_INTENSITY' },
  { token: '{{semanas_lectivas}}', path: 'semanas_lectivas', label: 'Semanas lectivas anuales', description: 'Número de semanas lectivas configurado (predeterminado 40).', example: '40', category: 'HOURLY_INTENSITY' },
  { token: '{{total_horas_anuales}}', path: 'total_horas_anuales', label: 'Total horas anuales', description: 'Producto de horas semanales × semanas lectivas.', example: '1200', category: 'HOURLY_INTENSITY' },
  { token: '{{tiene_intensidad_horaria}}', path: 'tiene_intensidad_horaria', label: '¿Tiene detalle de malla?', description: 'Bandera booleana para tabla opcional de intensidad horaria.', example: 'true', category: 'HOURLY_INTENSITY' },
  { token: '{{#each intensidad_horaria}}...{{/each}}', path: 'intensidad_horaria', label: 'Ciclo: Desglose intensidad horaria', description: 'Itera asignaturas de la malla con {{@index}}, {{area}}, {{asignatura}}, {{horas_semanales}}, {{horas_anuales}}.', example: 'Bloque repetitivo', category: 'HOURLY_INTENSITY', scope: 'INTENSIDAD_HORARIA' },

  // CERTIFICADO UNIVERSIDAD
  { token: '{{universidad}}', path: 'universidad', label: 'Universidad / Entidad destinataria', description: 'Nombre de la universidad o entidad ingresada al emitir.', example: 'Universidad Nacional de Colombia', category: 'UNIVERSITY' },
  { token: '{{valor_matricula_numero}}', path: 'valor_matricula_numero', label: 'Valor matrícula (número)', description: 'Valor numérico ingresado (0 para colegios oficiales gratuitos).', example: '0', category: 'UNIVERSITY' },
  { token: '{{valor_matricula_formateado}}', path: 'valor_matricula_formateado', label: 'Valor matrícula formateado', description: 'Valor en formato moneda colombiana.', example: '$0.oo', category: 'UNIVERSITY' },
  { token: '{{valor_matricula_letras}}', path: 'valor_matricula_letras', label: 'Valor matrícula en letras', description: 'Conversión automática del monto a palabras en español.', example: 'CERO PESOS', category: 'UNIVERSITY' },
  { token: '{{valor_matricula_texto}}', path: 'valor_matricula_texto', label: 'Valor completo MDA/CTE', description: 'Texto oficial: "CERO PESOS ($0.oo) MDA/CTE," o monto en letras y cifras.', example: 'CERO PESOS ($0.oo) MDA/CTE,', category: 'UNIVERSITY' },
  { token: '{{es_gratuito}}', path: 'es_gratuito', label: '¿Aplica gratuidad? (condicional)', description: 'Verdadero cuando valor_matricula <= 0.', example: 'true', category: 'UNIVERSITY' },
  { token: '{{texto_decreto_gratuidad}}', path: 'texto_decreto_gratuidad', label: 'Cláusula Decreto 4807 de 2011', description: 'Agrega automáticamente el texto del Decreto 4807 de 2011 cuando el valor es 0 (o "." si es > 0).', example: ', según decreto de gratuidad educativa Nro. 4807 del 2011...', category: 'UNIVERSITY' },

  // AUTORIDADES Y LEGAL
  { token: '{{rector}}', path: 'rector', label: 'Nombre del Rector(a)', description: 'Nombre completo del Rector(a) configurado en el colegio.', example: 'Mg. James Nolberto Meza Sevillano', category: 'AUTHORITIES' },
  { token: '{{secretaria}}', path: 'secretaria', label: 'Nombre del Secretario(a)', description: 'Nombre completo del Secretario(a) Académico(a).', example: 'María Fernanda López', category: 'AUTHORITIES' },
  { token: '{{nota_firma_mecanica}}', path: 'nota_firma_mecanica', label: 'Nota legal Decreto 2150 de 1995', description: 'Texto legal de validez de firma mecánica/digital.', example: 'De conformidad con el Decreto 2150 de 1995, la firma mecánica aquí plasmada tiene la misma validez legal.', category: 'AUTHORITIES' },
] as const;

export interface CertificateSnippetMeta {
  code: string;
  name: string;
  description: string;
  category: CertificateVariableCategory;
  html: string;
}

export const CERTIFICATE_SNIPPET_CATALOG: readonly CertificateSnippetMeta[] = [
  {
    code: 'TABLA_ASIGNATURAS_PROMOCION',
    name: 'Tabla de Asignaturas y Recuperaciones',
    description: 'Tabla oficial con #, Asignatura, I.H.S, Nota condicional, Escala Nacional y observaciones de recuperación.',
    category: 'PROMOTION_GRADES',
    html: `<table class="cert-table">
  <thead>
    <tr>
      <th class="center" style="width:6%;">#</th>
      <th class="left">ASIGNATURAS</th>
      <th class="center" style="width:12%;">I.H.S</th>
      {{#if mostrar_columna_nota}}<th class="center" style="width:12%;">NOTA</th>{{/if}}
      <th class="center" style="width:22%;">ESCALA NACIONAL</th>
    </tr>
  </thead>
  <tbody>
    {{#each asignaturas}}
      <tr>
        <td class="center"><strong>{{@index}}</strong></td>
        <td class="left">{{asignatura}}</td>
        <td class="center">{{ihs}}</td>
        {{#if mostrar_columna_nota}}<td class="center"><strong>{{nota}}</strong></td>{{/if}}
        <td class="center">{{desempeno}}</td>
      </tr>
    {{else}}
      <tr>
        <td colspan="{{tabla_colspan}}" class="center cert-empty-row">No se registran asignaturas cursadas para esta matrícula.</td>
      </tr>
    {{/each}}
    {{#if tiene_recuperaciones}}
      <tr>
        <td colspan="{{tabla_colspan}}" class="cert-recovery-row">
          <strong>OBSERVACIÓN:</strong><br/>
          {{#each recuperaciones}}
            Recuperó el área de {{asignatura}} con una nota de {{nota_recuperacion}} equivalente a desempeño {{desempeno_recuperacion}}.<br/>
          {{/each}}
        </td>
      </tr>
    {{/if}}
  </tbody>
</table>`,
  },
  {
    code: 'TABLA_ANIOS_ANTERIORES',
    name: 'Tabla de Años Anteriores',
    description: 'Tabla histórica de matrículas con Año, Fecha de Matrícula, Sede, Jornada y Grado.',
    category: 'PREVIOUS_YEARS',
    html: `<table class="cert-table">
  <thead>
    <tr>
      <th class="center" style="width:12%;">AÑO</th>
      <th class="center" style="width:18%;">FECH. MATRÍCULA</th>
      <th class="left" style="width:36%;">SEDE</th>
      <th class="center" style="width:16%;">JORNADA</th>
      <th class="center" style="width:18%;">GRADO</th>
    </tr>
  </thead>
  <tbody>
    {{#each historial_anios}}
      <tr>
        <td class="center"><strong>{{anio}}</strong></td>
        <td class="center">{{fecha_matricula}}</td>
        <td class="left">{{sede}}</td>
        <td class="center">{{jornada}}</td>
        <td class="center">{{grado}}</td>
      </tr>
    {{else}}
      <tr>
        <td colspan="5" class="center cert-empty-row">No registra matrículas anteriores.</td>
      </tr>
    {{/each}}
  </tbody>
</table>`,
  },
  {
    code: 'TABLA_INTENSIDAD_HORARIA',
    name: 'Tabla de Intensidad Horaria por Asignatura',
    description: 'Desglose opcional de áreas, asignaturas, horas semanales y horas anuales desde la malla curricular.',
    category: 'HOURLY_INTENSITY',
    html: `<table class="cert-table">
  <thead>
    <tr>
      <th class="center" style="width:6%;">#</th>
      <th class="left">ÁREA</th>
      <th class="left">ASIGNATURA</th>
      <th class="center" style="width:14%;">I.H. SEM.</th>
      <th class="center" style="width:16%;">I.H. ANUAL</th>
    </tr>
  </thead>
  <tbody>
    {{#each intensidad_horaria}}
      <tr>
        <td class="center">{{@index}}</td>
        <td class="left">{{area}}</td>
        <td class="left"><strong>{{asignatura}}</strong></td>
        <td class="center">{{horas_semanales}}</td>
        <td class="center">{{horas_anuales}}</td>
      </tr>
    {{else}}
      <tr>
        <td colspan="5" class="center cert-empty-row">Sin plan de estudios configurado para el grado.</td>
      </tr>
    {{/each}}
    <tr>
      <td colspan="3" class="left"><strong>TOTAL INTENSIDAD HORARIA ({{semanas_lectivas}} semanas lectivas)</strong></td>
      <td class="center"><strong>{{total_horas_semanales}} h</strong></td>
      <td class="center"><strong>{{total_horas_anuales}} h</strong></td>
    </tr>
  </tbody>
</table>`,
  },
  {
    code: 'BLOQUE_ESCALA_CONVENCION',
    name: 'Convención de Escala de Valoración SIEE',
    description: 'Franja discreta con los rangos institucionales de Superior, Alto, Básico y Bajo.',
    category: 'PROMOTION_GRADES',
    html: `<div class="cert-scale-strip">
  <strong>Escala de valoración:</strong> {{escala_convencion}}
</div>`,
  },
  {
    code: 'BLOQUE_FECHAS_MOVIMIENTO',
    name: 'Fechas de Matrícula y Retiro',
    description: 'Bloque condicional que imprime fecha de matrícula y fecha de retiro si aplica.',
    category: 'ENROLLMENT',
    html: `<div class="cert-paragraph">
  {{#if texto_fecha_matricula}}{{texto_fecha_matricula}}{{/if}}
  {{#if texto_fecha_retiro}}<br/>{{texto_fecha_retiro}}{{/if}}
</div>`,
  },
  {
    code: 'BLOQUE_OBSERVACIONES',
    name: 'Bloque Condicional de Observaciones',
    description: 'Muestra una caja formal solo si el funcionario escribió observaciones al emitir.',
    category: 'EXPEDITION',
    html: `{{#if observaciones}}
<div class="cert-obs-box">
  <strong>Observaciones:</strong> {{observaciones}}
</div>
{{/if}}`,
  },
] as const;

export const DEFAULT_CERTIFICATE_BASE_CSS = `.cert-authority-intro {
  font-family: "Bookman Old Style", Georgia, serif;
  font-size: calc(var(--cert-font-size, 11.5px) + 1.2px);
  font-weight: 700;
  text-align: center;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  line-height: 1.35;
  color: #0f172a;
  margin: calc(var(--cert-paragraph-gap, 8px) * 0.8) 0 4px;
}
.cert-title-main {
  font-family: "Bookman Old Style", Georgia, serif;
  font-size: 20px;
  letter-spacing: 5px;
  font-weight: 700;
  text-align: center;
  color: var(--brand-primary);
  margin: 4px 0 2px;
  text-transform: uppercase;
}
.cert-consecutive-line {
  font-size: 12px;
  text-align: right;
  margin-bottom: var(--cert-paragraph-gap, 8px);
  color: #0f172a;
}
.cert-paragraph {
  font-family: "Bookman Old Style", Georgia, serif;
  font-size: var(--cert-font-size, 11.5px);
  line-height: var(--cert-line-height, 1.45);
  text-align: justify;
  color: #0f172a;
  margin-bottom: var(--cert-paragraph-gap, 8px);
}
.cert-meta-list {
  font-family: "Bookman Old Style", Georgia, serif;
  font-size: calc(var(--cert-font-size, 11.5px) - 0.3px);
  line-height: var(--cert-line-height, 1.45);
  margin: var(--cert-paragraph-gap, 8px) 0 calc(var(--cert-paragraph-gap, 8px) + 2px);
  color: #0f172a;
}
.cert-amount-highlight {
  font-size: calc(var(--cert-font-size, 11.5px) + 2px);
  color: #0f172a;
}
.cert-table {
  width: 100%;
  border-collapse: collapse;
  margin: var(--cert-paragraph-gap, 8px) 0 calc(var(--cert-paragraph-gap, 8px) + 2px);
  font-family: Arial, sans-serif;
  font-size: calc(var(--cert-font-size, 11.5px) - 1.3px);
  color: #1e293b;
  border: 1px solid #cbd5e1;
}
.cert-table thead th {
  background-color: var(--brand-primary);
  color: #ffffff;
  font-size: calc(var(--cert-font-size, 11.5px) - 1.7px);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  padding: calc(var(--cert-table-cell-py, 4px) + 1px) 7px;
  border: 1px solid var(--brand-primary);
}
.cert-table tbody tr:nth-child(even) {
  background-color: #f8fafc;
}
.cert-table tbody td {
  padding: var(--cert-table-cell-py, 4px) 7px;
  border: 1px solid #cbd5e1;
  line-height: 1.28;
}
.cert-table .center { text-align: center; }
.cert-table .left { text-align: left; }
.cert-empty-row {
  padding: 8px !important;
  color: #64748b;
  font-style: italic;
}
.cert-recovery-row {
  background-color: #f1f5f9 !important;
  font-size: calc(var(--cert-font-size, 11.5px) - 1.7px);
  line-height: 1.35;
  padding: calc(var(--cert-table-cell-py, 4px) + 2px) 9px !important;
}
.cert-scale-strip {
  margin: 6px 0 var(--cert-paragraph-gap, 8px);
  padding: 5px 8px;
  border: 1px solid #cbd5e1;
  border-radius: 4px;
  background-color: #f8fafc;
  font-family: Arial, sans-serif;
  font-size: 8.8px;
  color: #334155;
  text-align: center;
}
.cert-obs-box {
  margin: var(--cert-paragraph-gap, 8px) 0;
  padding: 6px 9px;
  border: 1px solid #cbd5e1;
  border-left: 3px solid var(--brand-primary);
  border-radius: 4px;
  background-color: #f8fafc;
  font-size: 9.8px;
  color: #1e293b;
}`;

export interface DefaultCertificateTemplateOptions {
  showDoubleBorder: boolean;
  showApprovalDecreeBlock: boolean;
  showDecree2150Note: boolean;
  decree2150NoteText: string;
  fallbackToEnrollmentIfWithdrawn: boolean;
  showNumericScoreColumnMode: CertificateNumericScoreMode;
  previousYearsStatusFilter: CertificatePreviousYearsFilter;
  weeksPerYear: number;
  enableUniversityFields: boolean;
  enableGradesData: boolean;
  enablePreviousYearsData: boolean;
  enableHourlyIntensityData: boolean;
  showCityOnCertificates: boolean;
  cityExpedition: string | null;
  defaultPurpose: string | null;
  printLayout: CertificatePrintLayoutSettings;
}

export interface DefaultSystemCertificateSeed {
  code: SystemCertificateCode;
  sortOrder: number;
  name: string;
  description: string;
  htmlTemplate: string;
  cssTemplate: string;
  options: DefaultCertificateTemplateOptions;
}

const BASE_OPTIONS: DefaultCertificateTemplateOptions = {
  showDoubleBorder: true,
  showApprovalDecreeBlock: true,
  showDecree2150Note: true,
  decree2150NoteText:
    'De conformidad con el Decreto 2150 de 1995, la firma mecánica aquí plasmada tiene la misma validez legal.',
  fallbackToEnrollmentIfWithdrawn: false,
  showNumericScoreColumnMode: 'AUTO',
  previousYearsStatusFilter: 'PROMOTED_ONLY',
  weeksPerYear: 40,
  enableUniversityFields: false,
  enableGradesData: false,
  enablePreviousYearsData: false,
  enableHourlyIntensityData: false,
  showCityOnCertificates: true,
  cityExpedition: null,
  defaultPurpose: null,
  printLayout: { ...DEFAULT_CERTIFICATE_PRINT_LAYOUT },
};

export const DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES: readonly DefaultSystemCertificateSeed[] = [
  {
    code: 'CERTIFICADO_PROMOCION',
    sortOrder: 1,
    name: 'Certificado de Promoción',
    description:
      'Certifica el estado académico y la relación de asignaturas, intensidad horaria semanal (I.H.S), valoración numérica/Escala Nacional y recuperaciones de fin de año.',
    htmlTemplate: `<div class="cert-authority-intro">EL RECTOR DE LA {{colegio}}</div>
<div class="cert-title-main">CERTIFICA:</div>
<div class="cert-consecutive-line"><strong>Nro:</strong> {{consecutivo}}</div>

<div class="cert-paragraph">
  Que, <strong>{{estudiante}}</strong>, identificado(a) con el <strong>Nro. {{numero_documento}}</strong>, {{#if es_graduado}}se <strong>GRADUÓ</strong> en este establecimiento, año <strong>{{anio}}</strong>{{else}}{{#if estado_promocion_prefijo}}{{estado_promocion_prefijo}} {{/if}}<strong>{{estado_promocion_verbo}}</strong> en este establecimiento educativo en el grado <strong>{{grado}}</strong> de educación <strong>{{nivel_educativo}}</strong>, año lectivo <strong>{{anio}}</strong>{{/if}}, obteniendo las siguientes valoraciones y con la intensidad horaria que se detallan a continuación:
</div>

<table class="cert-table">
  <thead>
    <tr>
      <th class="center" style="width:6%;">#</th>
      <th class="left">ASIGNATURAS</th>
      <th class="center" style="width:12%;">I.H.S</th>
      {{#if mostrar_columna_nota}}<th class="center" style="width:12%;">NOTA</th>{{/if}}
      <th class="center" style="width:22%;">ESCALA NACIONAL</th>
    </tr>
  </thead>
  <tbody>
    {{#each asignaturas}}
      <tr>
        <td class="center"><strong>{{@index}}</strong></td>
        <td class="left">{{asignatura}}</td>
        <td class="center">{{ihs}}</td>
        {{#if mostrar_columna_nota}}<td class="center"><strong>{{nota}}</strong></td>{{/if}}
        <td class="center">{{desempeno}}</td>
      </tr>
    {{else}}
      <tr>
        <td colspan="{{tabla_colspan}}" class="center cert-empty-row">No se registran asignaturas cursadas para esta matrícula.</td>
      </tr>
    {{/each}}
    {{#if tiene_recuperaciones}}
      <tr>
        <td colspan="{{tabla_colspan}}" class="cert-recovery-row">
          <strong>OBSERVACIÓN:</strong><br/>
          {{#each recuperaciones}}
            Recuperó el área de {{asignatura}} con una nota de {{nota_recuperacion}} equivalente a desempeño {{desempeno_recuperacion}}.<br/>
          {{/each}}
        </td>
      </tr>
    {{/if}}
  </tbody>
</table>

{{#if escala_convencion}}
<div class="cert-scale-strip">
  <strong>Escala de valoración:</strong> {{escala_convencion}}
</div>
{{/if}}

{{#if observaciones}}
<div class="cert-obs-box">
  <strong>Observaciones:</strong> {{observaciones}}
</div>
{{/if}}

<div class="cert-paragraph" style="margin-top: 14px;">
  Se expide a petición del interesado(a){{#if proposito}} {{proposito}}{{/if}}, en la ciudad de {{ciudad_expedicion}}, el día ({{dia_expedicion}}) del mes de {{mes_expedicion_letras}} del año {{anio_expedicion}}.
</div>`,
    cssTemplate: DEFAULT_CERTIFICATE_BASE_CSS,
    options: {
      ...BASE_OPTIONS,
      fallbackToEnrollmentIfWithdrawn: true,
      enableGradesData: true,
      showNumericScoreColumnMode: 'AUTO',
    },
  },
  {
    code: 'CONSTANCIA_MATRICULA',
    sortOrder: 2,
    name: 'Constancia de Matrícula',
    description:
      'Constancia oficial del estado de matrícula, grado, nivel educativo, jornada, año lectivo y fechas de matrícula o retiro del estudiante.',
    htmlTemplate: `<div class="cert-authority-intro">EL RECTOR DE LA {{colegio}}</div>
<div class="cert-title-main">HACE CONSTAR:</div>
<div class="cert-consecutive-line"><strong>Nro:</strong> {{consecutivo}}</div>

<div class="cert-paragraph">
  Que, <strong>{{estudiante}}</strong>, identificado(a) con <strong>{{tipo_documento_nombre}} Nro. {{numero_documento}}</strong>, se encuentra <strong>{{estado_matricula_constancia}}</strong> en el grado <strong>{{grado}}</strong> de educación <strong>{{nivel_educativo}}</strong>, en esta institución educativa, jornada <strong>{{jornada}}</strong>, año lectivo <strong>{{anio}}</strong>.
</div>

{{#if texto_fecha_matricula}}
<div class="cert-paragraph">
  {{texto_fecha_matricula}}{{#if texto_fecha_retiro}}<br/>{{texto_fecha_retiro}}{{/if}}
</div>
{{/if}}

{{#if observaciones}}
<div class="cert-obs-box">
  <strong>Observaciones:</strong> {{observaciones}}
</div>
{{/if}}

<div class="cert-paragraph" style="margin-top: 16px;">
  Se expide a petición del interesado{{#if proposito}} {{proposito}}{{/if}}.
</div>
<div class="cert-paragraph">
  Para constancia se firma en la ciudad de {{ciudad_expedicion}}, el día ({{dia_expedicion}}) del mes de {{mes_expedicion_letras}} del año {{anio_expedicion}}.
</div>`,
    cssTemplate: DEFAULT_CERTIFICATE_BASE_CSS,
    options: {
      ...BASE_OPTIONS,
    },
  },
  {
    code: 'CONSTANCIA_ANIOS_ANTERIORES',
    sortOrder: 3,
    name: 'Constancia Años Anteriores',
    description:
      'Relaciona el historial de matrículas de años lectivos anteriores cursados por el estudiante (año, fecha de matrícula, sede, jornada y grado).',
    htmlTemplate: `<div class="cert-authority-intro">EL RECTOR DE LA {{colegio}}</div>
<div class="cert-title-main">HACE CONSTAR:</div>
<div class="cert-consecutive-line"><strong>Nro:</strong> {{consecutivo}}</div>

<div class="cert-paragraph">
  Que, <strong>{{estudiante}}</strong>, identificado(a) con <strong>{{tipo_documento_nombre}} Nro. {{numero_documento}}</strong>, aparece en los registros de matrícula de los años que se relacionan a continuación:
</div>

<table class="cert-table">
  <thead>
    <tr>
      <th class="center" style="width:12%;">AÑO</th>
      <th class="center" style="width:18%;">FECH. MATRÍCULA</th>
      <th class="left" style="width:36%;">SEDE</th>
      <th class="center" style="width:16%;">JORNADA</th>
      <th class="center" style="width:18%;">GRADO</th>
    </tr>
  </thead>
  <tbody>
    {{#each historial_anios}}
      <tr>
        <td class="center"><strong>{{anio}}</strong></td>
        <td class="center">{{fecha_matricula}}</td>
        <td class="left">{{sede}}</td>
        <td class="center">{{jornada}}</td>
        <td class="center">{{grado}}</td>
      </tr>
    {{else}}
      <tr>
        <td colspan="5" class="center cert-empty-row">No registra matrículas anteriores.</td>
      </tr>
    {{/each}}
  </tbody>
</table>

{{#if observaciones}}
<div class="cert-obs-box">
  <strong>Observaciones:</strong> {{observaciones}}
</div>
{{/if}}

<div class="cert-paragraph" style="margin-top: 16px;">
  Se expide a petición del interesado{{#if proposito}} {{proposito}}{{/if}}.
</div>
<div class="cert-paragraph">
  Para constancia se firma en la ciudad de {{ciudad_expedicion}}, el día ({{dia_expedicion}}) del mes de {{mes_expedicion_letras}} del año {{anio_expedicion}}.
</div>`,
    cssTemplate: DEFAULT_CERTIFICATE_BASE_CSS,
    options: {
      ...BASE_OPTIONS,
      enablePreviousYearsData: true,
      previousYearsStatusFilter: 'PROMOTED_ONLY',
    },
  },
  {
    code: 'CONSTANCIA_INTENSIDAD_HORARIA',
    sortOrder: 4,
    name: 'Constancia Intensidad Horaria',
    description:
      'Acredita la matrícula del estudiante, la sede con su código DANE, la jornada y la intensidad horaria semanal del plan de estudios del grado.',
    htmlTemplate: `<div class="cert-authority-intro">EL RECTOR DE LA {{colegio}}</div>
<div class="cert-title-main">HACE CONSTAR:</div>
<div class="cert-consecutive-line"><strong>Nro:</strong> {{consecutivo}}</div>

<div class="cert-paragraph">
  Que, <strong>{{estudiante}}</strong>, identificado(a) con <strong>{{tipo_documento_nombre}} Nro. {{numero_documento}}</strong>, se encuentra en los registros de matrícula del año lectivo <strong>{{anio}}</strong>, cursando el grado <strong>{{grado}}</strong> en la sede <strong>{{sede}}</strong>, código <strong>DANE {{sede_dane}}</strong>, jornada <strong>{{jornada}}</strong>, con una intensidad horaria de <strong>{{total_horas_semanales}}</strong> horas semanales.
</div>

{{#if observaciones}}
<div class="cert-obs-box">
  <strong>Observaciones:</strong> {{observaciones}}
</div>
{{/if}}

<div class="cert-paragraph" style="margin-top: 16px;">
  Se expide a petición del interesado{{#if proposito}} {{proposito}}{{/if}}.
</div>
<div class="cert-paragraph">
  Para constancia se firma en la ciudad de {{ciudad_expedicion}}, el día ({{dia_expedicion}}) del mes de {{mes_expedicion_letras}} del año {{anio_expedicion}}.
</div>`,
    cssTemplate: DEFAULT_CERTIFICATE_BASE_CSS,
    options: {
      ...BASE_OPTIONS,
      enableHourlyIntensityData: true,
      weeksPerYear: 40,
    },
  },
  {
    code: 'CERTIFICADO_UNIVERSIDAD',
    sortOrder: 5,
    name: 'Certificado Universidad',
    description:
      'Certificado oficial para trámites de admisión o liquidación de matrícula universitaria con código ICFES, carácter, calendario, valor pagado en letras y Decreto 4807 de 2011.',
    htmlTemplate: `<div class="cert-authority-intro">EL RECTOR DE LA {{colegio}}</div>
<div class="cert-title-main">CERTIFICA:</div>
<div class="cert-consecutive-line"><strong>Nro:</strong> {{consecutivo}}</div>

<div class="cert-paragraph">
  Que, <strong>{{estudiante}}</strong>, identificado(a) con Nro <strong>{{numero_documento}}</strong>, <strong>{{estado_universidad}}</strong> el grado <strong>{{grado}}</strong> de bachillerato en este plantel educativo de carácter {{caracter_institucion_minuscula}}, jornada <strong>{{jornada}}</strong>, año lectivo <strong>{{anio}}</strong>.
</div>

<div class="cert-meta-list">
  <strong>CÓDIGO ICFES:</strong> <i>{{sede_icfes}}</i><br/>
  <strong>CARÁCTER:</strong> <i>{{caracter_institucion}}</i><br/>
  <strong>JORNADA:</strong> <i>{{jornada}}</i><br/>
  <strong>CALENDARIO:</strong> <i>{{calendario}}</i>
</div>

<div class="cert-paragraph">
  Canceló el valor de <span class="cert-amount-highlight"><strong>{{valor_matricula_texto}}</strong></span> por concepto de matrícula, pensión mensual o derechos académicos{{texto_decreto_gratuidad}}
</div>

{{#if observaciones}}
<div class="cert-obs-box">
  <strong>Observaciones:</strong> {{observaciones}}
</div>
{{/if}}

<div class="cert-paragraph" style="margin-top: 14px;">
  Se expide a petición del interesado(a) para trámites ante la <strong>{{universidad}}</strong>, en la ciudad de {{ciudad_expedicion}}, el día {{dia_expedicion}} de {{mes_expedicion_letras}} del año {{anio_expedicion}}.
</div>`,
    cssTemplate: DEFAULT_CERTIFICATE_BASE_CSS,
    options: {
      ...BASE_OPTIONS,
      enableUniversityFields: true,
    },
  },
] as const;

export const NEW_CUSTOM_CERTIFICATE_STARTER_HTML = `<div class="cert-authority-intro">EL RECTOR DE LA {{colegio}}</div>
<div class="cert-title-main">HACE CONSTAR:</div>
<div class="cert-consecutive-line"><strong>Nro:</strong> {{consecutivo}}</div>

<div class="cert-paragraph">
  Que, <strong>{{estudiante}}</strong>, identificado(a) con <strong>{{tipo_documento_nombre}} Nro. {{numero_documento}}</strong>, se encuentra <strong>{{estado_matricula_constancia}}</strong> en el grado <strong>{{grado}}</strong> (grupo <strong>{{grupo}}</strong>) de educación <strong>{{nivel_educativo}}</strong>, sede <strong>{{sede}}</strong>, jornada <strong>{{jornada}}</strong>, año lectivo <strong>{{anio}}</strong>.
</div>

{{#if observaciones}}
<div class="cert-obs-box">
  <strong>Observaciones:</strong> {{observaciones}}
</div>
{{/if}}

<div class="cert-paragraph" style="margin-top: 16px;">
  Se expide a petición del interesado(a){{#if proposito}} {{proposito}}{{/if}}, en la ciudad de {{ciudad_expedicion}}, el día ({{dia_expedicion}}) del mes de {{mes_expedicion_letras}} del año {{anio_expedicion}}.
</div>`;

export const NEW_CUSTOM_CERTIFICATE_STARTER_CSS = DEFAULT_CERTIFICATE_BASE_CSS;

// =============================================================================
// GOBERNANZA DE CERTIFICADOS POR PLAN SAAS (SuperAdmin -> Tenant)
// =============================================================================

export type CertificatePlanCode = 'STARTER' | 'STANDARD' | 'PREMIUM' | 'ENTERPRISE';

export interface CertificateGovernanceLimits {
  allowEditHtml: boolean;
  allowCustomCss: boolean;
  /** 0 = sin personalizados, >0 = tope exacto, null = ilimitados */
  maxCustomCertificates: number | null;
  allowBatchEmission: boolean;
  /** Máximo de estudiantes por lote (1 cuando allowBatchEmission = false) */
  maxBatchSize: number;
  allowCustomHeaderFooter: boolean;
  allowCustomBankSignatories: boolean;
  maxSignatories: number;
}

export const CERTIFICATE_PLAN_DEFAULTS: Record<CertificatePlanCode, CertificateGovernanceLimits> = {
  STARTER: {
    allowEditHtml: false,
    allowCustomCss: false,
    maxCustomCertificates: 0,
    allowBatchEmission: false,
    maxBatchSize: 1,
    allowCustomHeaderFooter: false,
    allowCustomBankSignatories: false,
    maxSignatories: 2,
  },
  STANDARD: {
    allowEditHtml: true,
    allowCustomCss: false,
    maxCustomCertificates: 3,
    allowBatchEmission: true,
    maxBatchSize: 50,
    allowCustomHeaderFooter: false,
    allowCustomBankSignatories: true,
    maxSignatories: 3,
  },
  PREMIUM: {
    allowEditHtml: true,
    allowCustomCss: true,
    maxCustomCertificates: 15,
    allowBatchEmission: true,
    maxBatchSize: 200,
    allowCustomHeaderFooter: true,
    allowCustomBankSignatories: true,
    maxSignatories: 8,
  },
  ENTERPRISE: {
    allowEditHtml: true,
    allowCustomCss: true,
    maxCustomCertificates: null,
    allowBatchEmission: true,
    maxBatchSize: 500,
    allowCustomHeaderFooter: true,
    allowCustomBankSignatories: true,
    maxSignatories: 8,
  },
};

export interface EffectiveCertificateGovernance {
  subscriptionPlan: CertificatePlanCode;
  isOverridden: boolean;
  familyEditable: boolean;
  planDefaults: CertificateGovernanceLimits;
  effective: CertificateGovernanceLimits;
}

// =============================================================================
// REGLAS DE ELEGIBILIDAD ENTRE TIPO DE CERTIFICADO Y MATRÍCULA
// =============================================================================

export interface CertificateEligibilityInput {
  certificateCode: string;
  enrollmentStatus: string;
  simatGradeCode: string | null | undefined;
  gradeName: string;
  academicYearCode: number;
  weeklyHoursTotal?: number | null;
  eligiblePreviousYearsCount?: number | null;
  previousYearsFilter?: CertificatePreviousYearsFilter;
  templateOptions?: {
    enableUniversityFields?: boolean;
    enableGradesData?: boolean;
    enablePreviousYearsData?: boolean;
    enableHourlyIntensityData?: boolean;
  };
}

export interface CertificateEligibilityResult {
  eligible: boolean;
  blockReason: string | null;
}

export const ENROLLMENT_STATUS_DISPLAY_LABELS: Record<string, string> = {
  INSCRITO: 'INSCRITO',
  MATRICULADO: 'MATRICULADO (CURSANDO)',
  PROMOVIDO: 'PROMOVIDO',
  REPROBADO: 'REPROBADO',
  RETIRADO: 'RETIRADO',
  GRADUADO: 'GRADUADO',
  SANCIONADO: 'SANCIONADO',
  CANCELADO: 'CANCELADO',
};

export function isGrade11OrClei6(
  simatGradeCode: string | null | undefined,
  gradeName?: string | null,
): boolean {
  const code = String(simatGradeCode ?? '')
    .trim()
    .replace(/^0+/, '');
  if (code === '11' || code === '26') return true;
  const normalized = String(gradeName ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return (
    normalized.includes('UNDECIMO') ||
    normalized.includes('GRADO 11') ||
    normalized === '11' ||
    normalized.includes('CICLO 6') ||
    normalized.includes('CLEI 6') ||
    normalized.includes('CLEI VI')
  );
}

/**
 * Evalúa si una matrícula específica es elegible para expedir un tipo de certificado/documento.
 * Fuente única de verdad compartida entre Backend (validación) y Frontend (bloqueo visual en select).
 */
export function evaluateCertificateEnrollmentEligibility(
  input: CertificateEligibilityInput,
): CertificateEligibilityResult {
  const code = String(input.certificateCode || '').trim().toUpperCase();
  const status = String(input.enrollmentStatus || '').trim().toUpperCase();
  const statusLabel = ENROLLMENT_STATUS_DISPLAY_LABELS[status] ?? status;

  if (status === 'CANCELADO') {
    return {
      eligible: false,
      blockReason: 'Matrícula CANCELADA: no permite expedir documentos oficiales.',
    };
  }

  // Ficha de Matrícula admite todos los estados salvo CANCELADO (incluye INSCRITO)
  if (code === 'FICHA_MATRICULA') {
    return { eligible: true, blockReason: null };
  }

  if (status === 'INSCRITO') {
    return {
      eligible: false,
      blockReason: 'Estado INSCRITO: el estudiante aún no tiene matrícula formalizada.',
    };
  }

  const isUniversity =
    code === 'CERTIFICADO_UNIVERSIDAD' || Boolean(input.templateOptions?.enableUniversityFields);
  if (isUniversity) {
    if (!isGrade11OrClei6(input.simatGradeCode, input.gradeName)) {
      return {
        eligible: false,
        blockReason: `Solo aplica para grado 11° (o Ciclo 6); esta matrícula corresponde a ${input.gradeName}.`,
      };
    }
    if (status !== 'GRADUADO' && status !== 'PROMOVIDO') {
      return {
        eligible: false,
        blockReason: `Solo aplica para grado 11° culminado y aprobado (GRADUADO o PROMOVIDO); estado actual: ${statusLabel}.`,
      };
    }
    return { eligible: true, blockReason: null };
  }

  const isPromotion =
    code === 'CERTIFICADO_PROMOCION' || Boolean(input.templateOptions?.enableGradesData);
  if (isPromotion) {
    if (status === 'MATRICULADO') {
      return {
        eligible: false,
        blockReason:
          'Año lectivo en curso (MATRICULADO): el Certificado de Promoción requiere cierre con estado Promovido, Reprobado o Graduado.',
      };
    }
    if (status === 'RETIRADO') {
      return {
        eligible: false,
        blockReason:
          'Estudiante RETIRADO: no aplica Certificado de Promoción (expide Constancia de Matrícula).',
      };
    }
    if (!['PROMOVIDO', 'REPROBADO', 'GRADUADO', 'SANCIONADO'].includes(status)) {
      return {
        eligible: false,
        blockReason: `Estado ${statusLabel} no habilitado para Certificado de Promoción.`,
      };
    }
    return { eligible: true, blockReason: null };
  }

  const isHourly =
    code === 'CONSTANCIA_INTENSIDAD_HORARIA' ||
    Boolean(input.templateOptions?.enableHourlyIntensityData);
  if (isHourly) {
    if (
      input.weeklyHoursTotal !== undefined &&
      input.weeklyHoursTotal !== null &&
      input.weeklyHoursTotal <= 0
    ) {
      return {
        eligible: false,
        blockReason: `El grado ${input.gradeName} del año ${input.academicYearCode} no tiene horas semanales configuradas en la malla curricular.`,
      };
    }
    return { eligible: true, blockReason: null };
  }

  const isPreviousYears =
    code === 'CONSTANCIA_ANIOS_ANTERIORES' ||
    Boolean(input.templateOptions?.enablePreviousYearsData);
  if (isPreviousYears) {
    if (
      input.eligiblePreviousYearsCount !== undefined &&
      input.eligiblePreviousYearsCount !== null &&
      input.eligiblePreviousYearsCount <= 0
    ) {
      return {
        eligible: false,
        blockReason:
          input.previousYearsFilter === 'ALL_EXCEPT_CANCELLED'
            ? 'El estudiante no registra matrículas formalizadas en el historial.'
            : 'El estudiante no registra años anteriores aprobados (Promovido/Graduado) para relacionar en esta constancia.',
      };
    }
    return { eligible: true, blockReason: null };
  }

  // CONSTANCIA_MATRICULA y certificados personalizados estándar: cualquier matrícula formalizada
  return { eligible: true, blockReason: null };
}
