import { getEnrollmentCertificateLabel } from '@cincod/shared-types';

const SPANISH_MONTHS = [
  '',
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

const SPANISH_WEEKDAYS = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

export interface SpanishDateParts {
  day: string;
  dayName: string;
  month: string;
  monthName: string;
  year: string;
  shortDate: string;
  longDate: string;
  longDateLower: string;
  dateTime: string;
}

export function formatSpanishDateParts(
  input: Date | string | null | undefined,
  timeZone = 'America/Bogota',
): SpanishDateParts | null {
  if (!input) return null;
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return null;

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(date);

  const getPart = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = getPart('day').padStart(2, '0');
  const month = getPart('month').padStart(2, '0');
  const year = getPart('year');
  const monthIdx = Math.max(1, Math.min(12, Number.parseInt(month, 10) || 1));
  const monthName = SPANISH_MONTHS[monthIdx];

  const weekdayShort = getPart('weekday').toLowerCase();
  const weekdayMap: Record<string, number> = {
    sun: 0,
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
  };
  const dayName = SPANISH_WEEKDAYS[weekdayMap[weekdayShort.slice(0, 3)] ?? 0];

  const dateTime = date.toLocaleString('es-CO', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  return {
    day,
    dayName,
    month,
    monthName,
    year,
    shortDate: `${day}/${month}/${year}`,
    longDate: `${day} de ${monthName} de ${year}`,
    longDateLower: `${day} de ${monthName.toLowerCase()} de ${year}`,
    dateTime,
  };
}

export function getDocumentTypeFullName(code: string | null | undefined): string {
  switch ((code ?? '').trim().toUpperCase()) {
    case 'RC':
      return 'Registro Civil';
    case 'TI':
      return 'Tarjeta de Identidad';
    case 'CC':
      return 'Cédula de Ciudadanía';
    case 'CE':
      return 'Cédula de Extranjería';
    case 'PPT':
      return 'Permiso por Protección Temporal';
    case 'NES':
      return 'Número Establecido por la Secretaría';
    case 'PASAPORTE':
      return 'Pasaporte';
    case 'OTHER':
      return 'Documento de Identidad';
    default:
      return (code ?? '').trim() || 'Documento de Identidad';
  }
}

export function getEducationLevelCertificateLabel(code: string | null | undefined): string {
  switch ((code ?? '').trim().toUpperCase()) {
    case 'PREESCOLAR':
      return 'Preescolar';
    case 'BASICA_PRIMARIA':
      return 'Básica Primaria';
    case 'BASICA_SECUNDARIA':
      return 'Básica Secundaria';
    case 'MEDIA':
      return 'Media';
    case 'CLEI':
      return 'Educación por Ciclos (CLEI)';
    case 'OTRO':
      return 'Escolar';
    default:
      return (code ?? '').trim() || 'Escolar';
  }
}

export function getBiologicalSexLabel(code: string | null | undefined): string {
  switch ((code ?? '').trim().toUpperCase()) {
    case 'M':
      return 'Masculino';
    case 'F':
      return 'Femenino';
    case 'INTERSEX':
      return 'Intersexual';
    default:
      return 'No especificado';
  }
}

export function formatCalendarCertificateLabel(calendarType: string | null | undefined): string {
  const raw = (calendarType ?? '').trim().toUpperCase();
  if (!raw) return 'A';
  if (raw === 'CALENDAR_A' || raw === 'CALENDARIO_A' || raw === 'A') return 'A';
  if (raw === 'CALENDAR_B' || raw === 'CALENDARIO_B' || raw === 'B') return 'B';
  if (raw === 'CUSTOM') return 'Personalizado';
  return raw.replace(/^CALENDAR_|^CALENDARIO_/, '');
}

export function formatInstitutionCharacterLabel(character: string | null | undefined): {
  upper: string;
  lower: string;
} {
  const raw = (character ?? 'OFICIAL').trim().toUpperCase();
  if (raw === 'PRIVADO') return { upper: 'PRIVADO', lower: 'privado' };
  if (raw === 'OFICIAL_CONCESION') {
    return { upper: 'OFICIAL EN CONCESIÓN', lower: 'oficial en concesión' };
  }
  return { upper: 'OFICIAL', lower: 'oficial' };
}

// =============================================================================
// CONVERSIÓN DE NÚMERO A LETRAS EN ESPAÑOL (PESOS COLOMBIANOS)
// =============================================================================

const UNITS = [
  '',
  'UNO',
  'DOS',
  'TRES',
  'CUATRO',
  'CINCO',
  'SEIS',
  'SIETE',
  'OCHO',
  'NUEVE',
];

const TEENS = [
  'DIEZ',
  'ONCE',
  'DOCE',
  'TRECE',
  'CATORCE',
  'QUINCE',
  'DIECISÉIS',
  'DIECISIETE',
  'DIECIOCHO',
  'DIECINUEVE',
];

const TENS = [
  '',
  'DIEZ',
  'VEINTE',
  'TREINTA',
  'CUARENTA',
  'CINCUENTA',
  'SESENTA',
  'SETENTA',
  'OCHENTA',
  'NOVENTA',
];

const HUNDREDS = [
  '',
  'CIENTO',
  'DOSCIENTOS',
  'TRESCIENTOS',
  'CUATROCIENTOS',
  'QUINIENTOS',
  'SEISCIENTOS',
  'SETECIENTOS',
  'OCHOCIENTOS',
  'NOVECIENTOS',
];

function convertGroupUnder1000(n: number, apocopateOne: boolean): string {
  if (n <= 0) return '';
  if (n === 100) return 'CIEN';

  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;

  if (h > 0) parts.push(HUNDREDS[h]);

  if (rem >= 10 && rem <= 19) {
    parts.push(TEENS[rem - 10]);
  } else if (rem >= 21 && rem <= 29) {
    const u = rem - 20;
    if (u === 1) parts.push(apocopateOne ? 'VEINTIÚN' : 'VEINTIUNO');
    else if (u === 2) parts.push('VEINTIDÓS');
    else if (u === 3) parts.push('VEINTITRÉS');
    else if (u === 6) parts.push('VEINTISÉIS');
    else parts.push(`VEINTI${UNITS[u]}`);
  } else if (rem === 20) {
    parts.push('VEINTE');
  } else {
    const t = Math.floor(rem / 10);
    const u = rem % 10;
    if (t > 0 && u > 0) {
      parts.push(`${TENS[t]} Y ${u === 1 && apocopateOne ? 'UN' : UNITS[u]}`);
    } else if (t > 0) {
      parts.push(TENS[t]);
    } else if (u > 0) {
      parts.push(u === 1 && apocopateOne ? 'UN' : UNITS[u]);
    }
  }

  return parts.join(' ').trim();
}

export function numberToSpanishWords(rawAmount: number): string {
  const n = Math.floor(Math.max(0, Number.isFinite(rawAmount) ? rawAmount : 0));
  if (n === 0) return 'CERO';

  const sections: string[] = [];
  const billions = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const remainder = n % 1_000;

  if (billions > 0) {
    sections.push(
      billions === 1 ? 'MIL' : `${convertGroupUnder1000(billions, true)} MIL`,
    );
  }

  if (millions > 0) {
    if (billions === 0 && millions === 1) {
      sections.push('UN MILLÓN');
    } else {
      sections.push(`${convertGroupUnder1000(millions, true)} MILLONES`);
    }
  } else if (billions > 0) {
    sections.push('DE MILLONES');
  }

  if (thousands > 0) {
    sections.push(
      thousands === 1 ? 'MIL' : `${convertGroupUnder1000(thousands, true)} MIL`,
    );
  }

  if (remainder > 0) {
    sections.push(convertGroupUnder1000(remainder, true));
  }

  return sections.join(' ').replace(/\s+/g, ' ').trim();
}

export function numberToSpanishPesos(rawAmount: number): string {
  const n = Math.floor(Math.max(0, Number.isFinite(rawAmount) ? rawAmount : 0));
  if (n === 0) return 'CERO PESOS';
  if (n === 1) return 'UN PESO';
  const words = numberToSpanishWords(n);
  const needsDe = n >= 1_000_000 && n % 1_000_000 === 0;
  return `${words}${needsDe ? ' DE' : ''} PESOS`;
}

export function formatUniversityTuitionValues(rawAmount: number | null | undefined): {
  valor_matricula_numero: number;
  valor_matricula_formateado: string;
  valor_matricula_letras: string;
  valor_matricula_texto: string;
  es_gratuito: boolean;
  texto_decreto_gratuidad: string;
} {
  const amount =
    typeof rawAmount === 'number' && Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 0;

  if (amount <= 0) {
    return {
      valor_matricula_numero: 0,
      valor_matricula_formateado: '$0.oo',
      valor_matricula_letras: 'CERO PESOS',
      valor_matricula_texto: 'CERO PESOS ($0.oo) MDA/CTE,',
      es_gratuito: true,
      texto_decreto_gratuidad:
        ', según decreto de gratuidad educativa Nro. 4807 del 2011 expedido por la Presidencia de la República para todos los planteles educativos oficiales.',
    };
  }

  const rounded = Math.round(amount);
  const formattedNumber = rounded.toLocaleString('es-CO');
  const formattedCurrency = `$${formattedNumber}`;
  const letras = numberToSpanishPesos(rounded);

  return {
    valor_matricula_numero: rounded,
    valor_matricula_formateado: formattedCurrency,
    valor_matricula_letras: letras,
    valor_matricula_texto: `${letras} (${formattedCurrency}) MDA/CTE,`,
    es_gratuito: false,
    texto_decreto_gratuidad: '.',
  };
}

export interface CertificateStatusTexts {
  estado_matricula: string;
  estado_certificado: string;
  estado_matricula_constancia: string;
  estado_promocion_prefijo: string;
  estado_promocion_verbo: string;
  es_graduado: boolean;
  estado_universidad: string;
}

export function resolveCertificateStatusTexts(
  status: string,
  catalogCertificateLabel?: string | null,
): CertificateStatusTexts {
  const normalized = (status || 'MATRICULADO').trim().toUpperCase();
  const certLabel = catalogCertificateLabel?.trim() || getEnrollmentCertificateLabel(normalized);

  const constanciaMap: Record<string, string> = {
    MATRICULADO: 'MATRICULADO(A)',
    PROMOVIDO: 'PROMOVIDO(A)',
    REPROBADO: 'REPROBADO(A)',
    RETIRADO: 'RETIRADO(A)',
    GRADUADO: 'GRADUADO(A)',
    INSCRITO: 'INSCRITO(A)',
    SANCIONADO: 'SANCIONADO(A)',
    CANCELADO: 'CANCELADO(A)',
  };

  let prefijo = 'se encuentra';
  let verbo = certLabel;
  let esGraduado = false;
  let estadoUniversidad = certLabel;

  switch (normalized) {
    case 'MATRICULADO':
      prefijo = 'se encuentra';
      verbo = 'CURSANDO';
      estadoUniversidad = 'CURSA';
      break;
    case 'PROMOVIDO':
      prefijo = '';
      verbo = 'CURSÓ y APROBÓ';
      estadoUniversidad = 'CURSÓ y APROBÓ';
      break;
    case 'REPROBADO':
      prefijo = '';
      verbo = 'CURSÓ y REPROBÓ';
      estadoUniversidad = 'CURSÓ y REPROBÓ';
      break;
    case 'RETIRADO':
      prefijo = 'se';
      verbo = 'RETIRÓ';
      estadoUniversidad = 'SE RETIRÓ DE';
      break;
    case 'GRADUADO':
      prefijo = 'se';
      verbo = 'GRADUÓ';
      esGraduado = true;
      estadoUniversidad = 'CURSÓ, APROBÓ Y SE GRADUÓ EN';
      break;
    case 'SANCIONADO':
      prefijo = 'fue';
      verbo = 'SANCIONADO(A)';
      estadoUniversidad = 'FUE SANCIONADO(A) EN';
      break;
    default:
      prefijo = 'se encuentra';
      verbo = certLabel;
      estadoUniversidad = certLabel;
      break;
  }

  return {
    estado_matricula: normalized,
    estado_certificado: certLabel,
    estado_matricula_constancia: constanciaMap[normalized] ?? certLabel,
    estado_promocion_prefijo: prefijo,
    estado_promocion_verbo: verbo,
    es_graduado: esGraduado,
    estado_universidad: estadoUniversidad,
  };
}
