import type { DocumentKindCode } from '@cincod/shared-types';
import {
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  type TemplateOverridesConfig,
} from '@cincod/shared-validation';
import { BASE_DOCUMENT_CSS, resolvePackageThemeCss } from './document-templates.themes';
import { escapeHtml, sanitizeHexColor } from './pdf-renderer.service';

export const DOCUMENT_KIND_LABELS: Record<DocumentKindCode, string> = {
  FICHA_MATRICULA: 'Ficha Oficial de Matrícula',
  BOLETIN_PERIODO: 'Boletín Académico 5D por Periodo',
  BOLETIN_ANUAL: 'Informe Final Anual 5D',
  CERTIFICADO_PROMOCION: 'Certificado de Promoción',
  CONSTANCIA_MATRICULA: 'Constancia de Matrícula',
  CONSTANCIA_ANIOS_ANTERIORES: 'Constancia Años Anteriores',
  CONSTANCIA_INTENSIDAD_HORARIA: 'Constancia Intensidad Horaria',
  CERTIFICADO_UNIVERSIDAD: 'Certificado Universidad',
  CERTIFICADO_PERSONALIZADO: 'Certificado Institucional Personalizado',
  CERTIFICADO_ESTUDIO: 'Certificado de Estudio',
  CERTIFICADO_NOTAS: 'Certificado Oficial de Calificaciones',
  CERTIFICADO_MATRICULA: 'Constancia de Matrícula',
  PLANILLA_NOTAS: 'Planilla de Calificaciones 5D',
  PLANILLA_ASISTENCIA: 'Planilla de Control de Asistencia',
  LISTA_ESTUDIANTES: 'Lista Oficial de Estudiantes',
};

export interface DocumentBrandingContext {
  officialName: string;
  shortName: string;
  slogan: string | null;
  daneCode: string | null;
  nit: string | null;
  approvalResolution: string | null;
  icfesCode: string | null;
  address: string | null;
  cityName: string | null;
  departmentName: string | null;
  phone: string | null;
  publicEmail: string | null;
  websiteUrl: string | null;
  rectorName: string | null;
  secretaryName: string | null;
  brandPrimaryHex: string;
  brandSecondaryHex: string;
  brandAccentHex: string;
  brandHeaderBgHex: string;
  brandHeaderTextHex: string;
  logoDataUri: string | null;
  rectorSignatureDataUri: string | null;
  secretarySignatureDataUri: string | null;
  packageCode: string;
  packageName: string;
  dbCssTemplate?: string | null;
  overrides: TemplateOverridesConfig;
}

export interface VerificationStampContext {
  verificationCode: string;
  verifyUrl: string;
  qrSvg: string;
  issuedAt: Date;
  issuedByName?: string | null;
}

export interface EnrollmentSheetTemplateData {
  enrollmentCode: string;
  status: string;
  enrolledAt: Date;
  academicYear: { yearCode: number; name: string };
  campus: { code: string; name: string; address?: string | null };
  shift: { code: string; name: string };
  gradeLevel: { code: string; name: string; educationLevel?: string | null };
  group: { code: string; name: string | null; homeroomTeacherName?: string | null };
  simatExternalId: string | null;
  isRepeating: boolean;
  isOverAge: boolean;
  receivesPae: boolean;
  usesSchoolTransport: boolean;
  previousInstitution: string | null;
  student: {
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
    birthDate: Date;
    biologicalSex: string;
    residenceAddress: string | null;
    residenceZone: string | null;
    stratum: number | null;
    sisbenGroup: string | null;
    epsName: string | null;
    bloodType: string | null;
    ethnicGroup: string | null;
    disabilityType: string | null;
    exceptionalAbility: string | null;
    conflictVictim: boolean;
    hasPiar: boolean;
  };
  primaryGuardian: {
    fullName: string;
    documentType: string;
    documentNumber: string;
    relationship: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    occupation: string | null;
  } | null;
  otherGuardians: Array<{
    fullName: string;
    documentType: string;
    documentNumber: string;
    relationship: string;
    phone: string | null;
    canPickUp: boolean;
  }>;
  observations?: string | null;
}

export interface ScaleLevelDisplay {
  code: string;
  label: string;
  minScore: number;
  maxScore: number;
  isPassing: boolean;
  badgeColorHex: string;
}

export interface PeriodReportCardStudentData {
  enrollmentId: string;
  enrollmentCode: string;
  student: {
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
  averageScore: number | null;
  groupRank: number | null;
  groupSize: number;
  passedSubjectsCount: number;
  failedSubjectsCount: number;
  totalAbsences: number;
  areas: Array<{
    areaName: string;
    areaAverage: number | null;
    subjects: Array<{
      subjectCode: string;
      subjectName: string;
      weeklyHours: number;
      teacherName: string | null;
      numericScore: number | null;
      recoveryScore: number | null;
      finalPeriodScore: number | null;
      performanceLabel: string | null;
      performanceColorHex: string | null;
      absencesCount: number;
      teacherComments: string | null;
      indicators: Array<{ code: string; description: string }>;
    }>;
  }>;
}

export interface PeriodReportCardTemplateData {
  academicYear: { yearCode: number; name: string };
  period: { periodNumber: number; name: string; weightPct: number; status: string };
  campus: { name: string };
  shift: { name: string };
  gradeLevel: { name: string };
  group: { code: string; name: string | null; homeroomTeacherName: string | null };
  scale: {
    name: string;
    minScore: number;
    maxScore: number;
    passingScore: number;
    decimalPlaces: number;
    levels: ScaleLevelDisplay[];
  };
  showIndicators: boolean;
  showSignatures: boolean;
  observations?: string | null;
  students: PeriodReportCardStudentData[];
}

export interface AnnualReportCardStudentData {
  enrollmentId: string;
  enrollmentCode: string;
  student: {
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
  generalAverage: number | null;
  groupRank: number | null;
  groupSize: number;
  failedAreasCount: number;
  totalAbsences: number;
  promotionStatus: 'SIN_NOTAS' | 'PROMOVIBLE' | 'EN_RIESGO_NIVELACION' | 'NO_PROMOVIBLE';
  areas: Array<{
    areaName: string;
    areaScore: number | null;
    areaPassed: boolean | null;
    subjects: Array<{
      subjectName: string;
      weeklyHours: number;
      areaWeightPct: number;
      periodScores: Array<number | null>;
      accumulatedScore: number | null;
      yearEndRecovery: number | null;
      finalScore: number | null;
      performanceLabel: string | null;
      performanceColorHex: string | null;
      isPassed: boolean | null;
      absencesCount: number;
    }>;
  }>;
}

export interface AnnualReportCardTemplateData {
  academicYear: { yearCode: number; name: string };
  periods: Array<{ id: string; periodNumber: number; name: string; weightPct: number }>;
  campus: { name: string };
  shift: { name: string };
  gradeLevel: { name: string };
  group: { code: string; name: string | null; homeroomTeacherName: string | null };
  scale: {
    name: string;
    minScore: number;
    maxScore: number;
    passingScore: number;
    decimalPlaces: number;
    maxFailedAreasToPromote: number;
    levels: ScaleLevelDisplay[];
  };
  showSignatures: boolean;
  observations?: string | null;
  students: AnnualReportCardStudentData[];
}

export interface CertificateTemplateData {
  kind: 'CERTIFICADO_ESTUDIO' | 'CERTIFICADO_NOTAS' | 'CERTIFICADO_MATRICULA';
  enrollmentCode: string;
  enrollmentStatus: string;
  enrollmentCertificateLabel: string;
  enrolledAt: Date;
  academicYear: { yearCode: number; name: string; isClosed: boolean };
  campus: { name: string };
  shift: { name: string };
  gradeLevel: { name: string; educationLevel: string };
  group: { code: string; name: string | null };
  student: {
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
  primaryGuardianName?: string | null;
  purpose: string | null;
  observations: string | null;
  scale?: {
    name: string;
    minScore: number;
    maxScore: number;
    passingScore: number;
    decimalPlaces: number;
    levels: ScaleLevelDisplay[];
  };
  gradesRows?: Array<{
    areaName: string;
    subjectName: string;
    weeklyHours: number;
    finalScore: number | null;
    performanceLabel: string | null;
    isPassed: boolean | null;
  }>;
  generalAverage?: number | null;
  promotionStatus?: string | null;
}

export interface GradesRosterTemplateData {
  academicYear: { yearCode: number; name: string };
  period: { periodNumber: number; name: string; weightPct: number; status: string };
  campus: { name: string };
  shift: { name: string };
  gradeLevel: { name: string };
  group: { code: string; name: string | null };
  subject: { code: string; name: string; areaName: string };
  teacherName: string | null;
  scale: { minScore: number; maxScore: number; passingScore: number; decimalPlaces: number };
  activities: Array<{ id: string; title: string; weightPct: number }>;
  rows: Array<{
    index: number;
    studentCode: string;
    documentNumber: string;
    fullName: string;
    activityScores: Record<string, number | null>;
    numericScore: number | null;
    recoveryScore: number | null;
    finalPeriodScore: number | null;
    performanceCode: string | null;
    absencesCount: number;
  }>;
  includeBlankRows: number;
}

export interface AttendanceRosterTemplateData {
  academicYear: { yearCode: number; name: string };
  period: { periodNumber: number; name: string; startsAt: Date; endsAt: Date };
  campus: { name: string };
  shift: { name: string };
  gradeLevel: { name: string };
  group: { code: string; name: string | null; homeroomTeacherName: string | null };
  subjectName: string | null;
  teacherName: string | null;
  rows: Array<{
    index: number;
    studentCode: string;
    documentNumber: string;
    fullName: string;
    presentCount: number;
    absentCount: number;
    lateCount: number;
    excusedCount: number;
  }>;
  includeBlankRows: number;
}

export interface StudentListTemplateData {
  academicYear: { yearCode: number; name: string };
  campus: { name: string };
  shift: { name: string };
  gradeLevel: { name: string };
  group: { code: string; name: string | null; homeroomTeacherName: string | null; maxCapacity: number };
  rows: Array<{
    index: number;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
    biologicalSex: string;
    birthDate: Date;
    status: string;
    guardianName: string | null;
    guardianPhone: string | null;
  }>;
  includeBlankRows: number;
}

function formatDateEs(date: Date | string | null | undefined, long = false): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-CO', {
    year: 'numeric',
    month: long ? 'long' : '2-digit',
    day: '2-digit',
    timeZone: 'America/Bogota',
  });
}

function formatDateTimeEs(date: Date): string {
  return date.toLocaleString('es-CO', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Bogota',
  });
}

function formatScore(score: number | null | undefined, decimals: number): string {
  if (score === null || score === undefined || Number.isNaN(score)) return '—';
  return score.toFixed(Math.max(0, Math.min(2, decimals)));
}

function wrapHtmlDocument(
  branding: DocumentBrandingContext,
  title: string,
  bodyHtml: string,
): string {
  const safePkg = branding.packageCode.replace(/[^a-z0-9_-]/gi, '');
  const themeCss = resolvePackageThemeCss(branding.packageCode, branding.dbCssTemplate);

  const brandVars = `
:root {
  --brand-primary: ${sanitizeHexColor(branding.brandPrimaryHex, '#1E3A8A')};
  --brand-secondary: ${sanitizeHexColor(branding.brandSecondaryHex, '#0F766E')};
  --brand-accent: ${sanitizeHexColor(branding.brandAccentHex, '#D97706')};
  --brand-header-bg: ${sanitizeHexColor(branding.brandHeaderBgHex, '#0F172A')};
  --brand-header-text: ${sanitizeHexColor(branding.brandHeaderTextHex, '#FFFFFF')};
}`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
${brandVars}
${BASE_DOCUMENT_CSS}
${themeCss}
  </style>
</head>
<body class="pkg-${safePkg}">
${bodyHtml}
</body>
</html>`;
}

function renderHeaderHtml(
  branding: DocumentBrandingContext,
  badgeTitle: string,
  badgeSub: string,
): string {
  const showLogo = branding.overrides.showLogo !== false;
  const logoHtml = showLogo
    ? branding.logoDataUri
      ? `<img class="doc-header-logo" src="${branding.logoDataUri}" alt="Escudo ${escapeHtml(branding.shortName)}" />`
      : `<div class="doc-header-logo-fallback">5D</div>`
    : '';

  const metaParts: string[] = [];
  if (branding.daneCode) metaParts.push(`DANE: ${escapeHtml(branding.daneCode)}`);
  if (branding.nit) metaParts.push(`NIT: ${escapeHtml(branding.nit)}`);
  if (branding.icfesCode) metaParts.push(`ICFES: ${escapeHtml(branding.icfesCode)}`);
  const locationParts = [branding.address, branding.cityName, branding.departmentName]
    .filter(Boolean)
    .map(escapeHtml);
  const contactParts = [branding.phone ? `Tel: ${escapeHtml(branding.phone)}` : '', branding.publicEmail ? escapeHtml(branding.publicEmail) : ''].filter(Boolean);

  return `
  <header class="doc-header">
    ${logoHtml}
    <div class="doc-header-center">
      <div class="doc-header-school">${escapeHtml(branding.officialName)}</div>
      ${branding.slogan ? `<div class="doc-header-slogan">"${escapeHtml(branding.slogan)}"</div>` : ''}
      ${branding.approvalResolution ? `<div class="doc-header-meta">${escapeHtml(branding.approvalResolution)}</div>` : ''}
      ${metaParts.length > 0 ? `<div class="doc-header-meta">${metaParts.join(' · ')}</div>` : ''}
      ${locationParts.length > 0 || contactParts.length > 0 ? `<div class="doc-header-meta">${[...locationParts, ...contactParts].join(' · ')}</div>` : ''}
      ${branding.overrides.headerNote ? `<div class="doc-header-meta">${escapeHtml(branding.overrides.headerNote)}</div>` : ''}
    </div>
    <div class="doc-header-badge">
      <div class="doc-badge-title">${escapeHtml(badgeTitle)}</div>
      <div class="doc-badge-sub">${escapeHtml(badgeSub)}</div>
    </div>
  </header>`;
}

function renderInstitutionalSignaturesHtml(
  branding: DocumentBrandingContext,
  options: {
    showRector?: boolean;
    showSecretary?: boolean;
    extraBlock?: { title: string; name: string; subtitle?: string };
  } = {},
): string {
  const blocks: string[] = [];

  if (options.showRector !== false && branding.overrides.showRectorSignature !== false) {
    const sigImg = branding.rectorSignatureDataUri
      ? `<img class="signature-img" src="${branding.rectorSignatureDataUri}" alt="Firma Rectoría" />`
      : '';
    blocks.push(`
      <div class="signature-block">
        <div class="signature-img-wrap">${sigImg}</div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(branding.rectorName || 'Rectoría Institucional')}</div>
        <div class="signature-role">Rector(a)</div>
      </div>`);
  }

  if (options.extraBlock) {
    blocks.push(`
      <div class="signature-block">
        <div class="signature-img-wrap"></div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(options.extraBlock.name)}</div>
        <div class="signature-role">${escapeHtml(options.extraBlock.title)}${options.extraBlock.subtitle ? ` · ${escapeHtml(options.extraBlock.subtitle)}` : ''}</div>
      </div>`);
  }

  if (options.showSecretary !== false && branding.overrides.showSecretarySignature !== false) {
    const sigImg = branding.secretarySignatureDataUri
      ? `<img class="signature-img" src="${branding.secretarySignatureDataUri}" alt="Firma Secretaría" />`
      : '';
    blocks.push(`
      <div class="signature-block">
        <div class="signature-img-wrap">${sigImg}</div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(branding.secretaryName || 'Secretaría Académica')}</div>
        <div class="signature-role">Secretario(a) Académico(a)</div>
      </div>`);
  }

  if (blocks.length === 0) return '';
  const colsClass = blocks.length >= 3 ? ' cols-3' : '';
  return `<div class="signatures-grid${colsClass}">${blocks.join('')}</div>`;
}

function renderQrVerificationBar(
  branding: DocumentBrandingContext,
  stamp: VerificationStampContext,
  label = 'Verificación Oficial de Autenticidad Documental (QR)',
): string {
  if (branding.overrides.showQrCode === false) {
    return branding.overrides.footerNote
      ? `<div class="doc-footer-note">${escapeHtml(branding.overrides.footerNote)}</div>`
      : '';
  }

  return `
  <section class="qr-verify-bar">
    <div class="qr-svg-wrap">${stamp.qrSvg}</div>
    <div class="qr-meta">
      <div class="qr-title">${escapeHtml(label)}</div>
      <div class="qr-code-value">Código de Verificación: ${escapeHtml(stamp.verificationCode)}</div>
      <div class="qr-url">Validar en línea: ${escapeHtml(stamp.verifyUrl)}</div>
      <div class="qr-note">
        Emitido el ${escapeHtml(formatDateTimeEs(stamp.issuedAt))} · Plantilla: ${escapeHtml(branding.packageName)} · Documento con integridad verificada SHA-256 en CINCO D (5D).
      </div>
    </div>
  </section>
  ${branding.overrides.footerNote ? `<div class="doc-footer-note">${escapeHtml(branding.overrides.footerNote)}</div>` : ''}`;
}

function renderScaleLegendHtml(scale: {
  name: string;
  minScore: number;
  maxScore: number;
  passingScore: number;
  decimalPlaces: number;
  levels: ScaleLevelDisplay[];
}): string {
  const items = scale.levels
    .map(
      (l) => `
      <span class="scale-legend-item">
        <span class="scale-dot" style="background:${sanitizeHexColor(l.badgeColorHex, '#1E3A8A')}"></span>
        <strong>${escapeHtml(l.label)}</strong> (${formatScore(l.minScore, scale.decimalPlaces)} – ${formatScore(l.maxScore, scale.decimalPlaces)})
      </span>`,
    )
    .join('');

  return `
  <div class="scale-legend">
    <strong>Escala 5D (${escapeHtml(scale.name)} · Aprueba ≥ ${formatScore(scale.passingScore, scale.decimalPlaces)}):</strong>
    ${items}
  </div>`;
}

// =============================================================================
// 1. FICHA OFICIAL DE MATRÍCULA
// =============================================================================

export function buildEnrollmentSheetHtml(
  branding: DocumentBrandingContext,
  data: EnrollmentSheetTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupShort = formatAcademicGroupShortLabel(data.group);
  const yesNo = (v: boolean) => (v ? 'Sí' : 'No');

  const guardianHtml = data.primaryGuardian
    ? `
    <div class="info-grid cols-3">
      <div class="info-cell span-2">
        <span class="info-label">Nombre Completo del Acudiente Principal</span>
        <span class="info-value">${escapeHtml(data.primaryGuardian.fullName)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Documento / Parentesco</span>
        <span class="info-value mono">${escapeHtml(data.primaryGuardian.documentType)} ${escapeHtml(data.primaryGuardian.documentNumber)} (${escapeHtml(data.primaryGuardian.relationship)})</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Teléfono de Contacto</span>
        <span class="info-value">${escapeHtml(data.primaryGuardian.phone || '—')}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Correo Electrónico</span>
        <span class="info-value">${escapeHtml(data.primaryGuardian.email || '—')}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Ocupación / Dirección</span>
        <span class="info-value">${escapeHtml([data.primaryGuardian.occupation, data.primaryGuardian.address].filter(Boolean).join(' · ') || '—')}</span>
      </div>
    </div>`
    : `<div class="legal-box"><strong>Aviso:</strong> Esta matrícula aún no registra un acudiente principal vinculado en el sistema.</div>`;

  const otherGuardiansHtml =
    data.otherGuardians.length > 0
      ? `
    <table class="doc-table">
      <thead>
        <tr>
          <th>Otro Acudiente / Contacto</th>
          <th>Documento</th>
          <th>Parentesco</th>
          <th>Teléfono</th>
          <th class="center">Autorizado Recoger</th>
        </tr>
      </thead>
      <tbody>
        ${data.otherGuardians
          .map(
            (g) => `
          <tr>
            <td><strong>${escapeHtml(g.fullName)}</strong></td>
            <td>${escapeHtml(g.documentType)} ${escapeHtml(g.documentNumber)}</td>
            <td>${escapeHtml(g.relationship)}</td>
            <td>${escapeHtml(g.phone || '—')}</td>
            <td class="center">${yesNo(g.canPickUp)}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>`
      : '';

  const secretarySig =
    branding.overrides.showSecretarySignature !== false && branding.secretarySignatureDataUri
      ? `<img class="signature-img" src="${branding.secretarySignatureDataUri}" alt="Firma Secretaría" />`
      : '';

  const pageHtml = `
  <div class="doc-page">
    ${renderHeaderHtml(branding, 'Ficha de Matrícula', `${data.enrollmentCode} · Año ${data.academicYear.yearCode}`)}

    <div class="section-title">1. Ubicación Académica y Vigencia</div>
    <div class="info-grid">
      <div class="info-cell">
        <span class="info-label">Año Lectivo</span>
        <span class="info-value">${escapeHtml(data.academicYear.name)} (${data.academicYear.yearCode})</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Sede Educativa</span>
        <span class="info-value">${escapeHtml(data.campus.name)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Jornada</span>
        <span class="info-value">${escapeHtml(data.shift.name)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Grado / Grupo</span>
        <span class="info-value">${escapeHtml(data.gradeLevel.name)} · ${escapeHtml(groupShort)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Código de Matrícula</span>
        <span class="info-value mono">${escapeHtml(data.enrollmentCode)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Estado de Matrícula</span>
        <span class="info-value">${escapeHtml(data.status)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Fecha de Matrícula</span>
        <span class="info-value">${escapeHtml(formatDateEs(data.enrolledAt, true))}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Director de Grupo</span>
        <span class="info-value">${escapeHtml(data.group.homeroomTeacherName || 'Por asignar')}</span>
      </div>
    </div>

    <div class="section-title">2. Identificación Integral del Estudiante (SIMAT / Decreto 1421)</div>
    <div class="info-grid cols-3">
      <div class="info-cell span-2">
        <span class="info-label">Nombres y Apellidos Completos</span>
        <span class="info-value">${escapeHtml(data.student.fullName)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Documento de Identidad</span>
        <span class="info-value mono">${escapeHtml(data.student.documentType)} ${escapeHtml(data.student.documentNumber)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Código Estudiantil</span>
        <span class="info-value mono">${escapeHtml(data.student.studentCode)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Fecha de Nacimiento / Sexo</span>
        <span class="info-value">${escapeHtml(formatDateEs(data.student.birthDate))} · ${escapeHtml(data.student.biologicalSex)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">EPS / Grupo Sanguíneo RH</span>
        <span class="info-value">${escapeHtml(data.student.epsName || '—')} · ${escapeHtml(data.student.bloodType || '—')}</span>
      </div>
      <div class="info-cell span-2">
        <span class="info-label">Dirección de Residencia y Zona</span>
        <span class="info-value">${escapeHtml(data.student.residenceAddress || 'Pendiente por registrar')}${data.student.residenceZone ? ` (${escapeHtml(data.student.residenceZone)})` : ''}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Estrato / SISBÉN</span>
        <span class="info-value">${data.student.stratum ?? '—'} · ${escapeHtml(data.student.sisbenGroup || '—')}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Etnia / Víctima Conflicto</span>
        <span class="info-value">${escapeHtml(data.student.ethnicGroup || 'No aplica')} · ${yesNo(data.student.conflictVictim)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Inclusión / PIAR (Decreto 1421)</span>
        <span class="info-value">${yesNo(data.student.hasPiar)}${data.student.disabilityType ? ` (${escapeHtml(data.student.disabilityType)})` : ''}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Condiciones Matrícula</span>
        <span class="info-value">Repitente: ${yesNo(data.isRepeating)} · PAE: ${yesNo(data.receivesPae)} · Transp.: ${yesNo(data.usesSchoolTransport)}</span>
      </div>
    </div>

    <div class="section-title">3. Acudiente Principal / Responsable Legal</div>
    ${guardianHtml}
    ${otherGuardiansHtml}

    ${data.observations ? `<div class="legal-box"><strong>Observaciones de Matrícula:</strong> ${escapeHtml(data.observations)}</div>` : ''}

    <div class="legal-box">
      <strong>Compromiso Institucional y Autorización de Tratamiento de Datos (Ley 1581 de 2012):</strong>
      Al suscribir esta ficha de matrícula, el estudiante y su acudiente aceptan el Proyecto Educativo Institucional (PEI), el Manual de Convivencia, el Sistema Institucional de Evaluación de Estudiantes (SIEE) y autorizan el tratamiento de datos personales y académicos para fines educativos y reporte oficial ante el Ministerio de Educación Nacional (SIMAT / SIMPADE).
    </div>

    <div class="signatures-grid cols-3">
      <div class="signature-block">
        <div class="signature-img-wrap"></div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(data.student.fullName)}</div>
        <div class="signature-role">Firma del Estudiante · ${escapeHtml(data.student.documentType)} ${escapeHtml(data.student.documentNumber)}</div>
      </div>
      <div class="signature-block">
        <div class="signature-img-wrap"></div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(data.primaryGuardian?.fullName || 'Acudiente Principal')}</div>
        <div class="signature-role">Firma del Acudiente${data.primaryGuardian ? ` · ${escapeHtml(data.primaryGuardian.documentType)} ${escapeHtml(data.primaryGuardian.documentNumber)}` : ''}</div>
      </div>
      <div class="signature-block">
        <div class="signature-img-wrap">${secretarySig}</div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(branding.secretaryName || 'Secretaría Académica')}</div>
        <div class="signature-role">Vo. Bo. Secretaría Académica</div>
      </div>
    </div>

    ${renderQrVerificationBar(branding, stamp, 'Verificación Oficial — Ficha de Matrícula')}
  </div>`;

  return wrapHtmlDocument(
    branding,
    `Ficha de Matrícula ${data.enrollmentCode}`,
    pageHtml,
  );
}

// =============================================================================
// 2. BOLETÍN ACADÉMICO 5D POR PERIODO (INDIVIDUAL O GRUPAL)
// =============================================================================

export function buildPeriodReportCardHtml(
  branding: DocumentBrandingContext,
  data: PeriodReportCardTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupFull = formatAcademicGroupLabel({
    code: data.group.code,
    name: data.group.name,
    gradeName: data.gradeLevel.name,
  });
  const dec = data.scale.decimalPlaces;
  const showAbsences = branding.overrides.showAbsences !== false;
  const showRanking = branding.overrides.showStudentRanking !== false;
  const showAreaSummary = branding.overrides.showAreaSummary !== false;

  const pagesHtml = data.students
    .map((st) => {
      const rowsHtml: string[] = [];
      for (const area of st.areas) {
        if (showAreaSummary) {
          rowsHtml.push(`
            <tr class="area-row">
              <td colspan="${showAbsences ? 6 : 5}">ÁREA: ${escapeHtml(area.areaName)}</td>
              <td class="center">${area.areaAverage !== null ? `Prom. Área: ${formatScore(area.areaAverage, dec)}` : '—'}</td>
            </tr>`);
        }

        for (const subj of area.subjects) {
          const perfBadge = subj.performanceLabel
            ? `<span class="perf-badge" style="background:${sanitizeHexColor(subj.performanceColorHex, '#1E3A8A')}">${escapeHtml(subj.performanceLabel)}</span>`
            : '—';

          rowsHtml.push(`
            <tr>
              <td>
                <strong>${escapeHtml(subj.subjectName)}</strong>
                ${subj.teacherName ? `<div style="font-size:8px;color:#64748b">Docente: ${escapeHtml(subj.teacherName)}</div>` : ''}
              </td>
              <td class="center">${subj.weeklyHours}</td>
              <td class="center">${formatScore(subj.numericScore, dec)}</td>
              <td class="center">${subj.recoveryScore !== null ? formatScore(subj.recoveryScore, dec) : '—'}</td>
              <td class="center"><strong>${formatScore(subj.finalPeriodScore, dec)}</strong></td>
              <td class="center">${perfBadge}</td>
              ${showAbsences ? `<td class="center">${subj.absencesCount}</td>` : ''}
            </tr>`);

          if (data.showIndicators && (subj.indicators.length > 0 || subj.teacherComments)) {
            const indItems = subj.indicators
              .map((ind) => `<div>• <strong>${escapeHtml(ind.code)}:</strong> ${escapeHtml(ind.description)}</div>`)
              .join('');
            const commentItem = subj.teacherComments
              ? `<div style="margin-top:2px;font-style:italic;color:#1e293b"><strong>Observación:</strong> ${escapeHtml(subj.teacherComments)}</div>`
              : '';
            rowsHtml.push(`
              <tr class="indicator-row">
                <td colspan="${showAbsences ? 7 : 6}">${indItems}${commentItem}</td>
              </tr>`);
          }
        }
      }

      return `
      <div class="doc-page">
        ${renderHeaderHtml(
          branding,
          `Boletín 5D · ${data.period.name}`,
          `Año ${data.academicYear.yearCode} · Peso ${data.period.weightPct}%`,
        )}

        <div class="info-grid">
          <div class="info-cell span-2">
            <span class="info-label">Estudiante</span>
            <span class="info-value">${escapeHtml(st.student.fullName)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Documento / Código</span>
            <span class="info-value mono">${escapeHtml(st.student.documentType)} ${escapeHtml(st.student.documentNumber)} · ${escapeHtml(st.student.studentCode)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Matrícula</span>
            <span class="info-value mono">${escapeHtml(st.enrollmentCode)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Sede Educativa</span>
            <span class="info-value">${escapeHtml(data.campus.name)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Jornada</span>
            <span class="info-value">${escapeHtml(data.shift.name)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Grado y Grupo</span>
            <span class="info-value">${escapeHtml(groupFull)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Director de Grupo</span>
            <span class="info-value">${escapeHtml(data.group.homeroomTeacherName || 'Por asignar')}</span>
          </div>
        </div>

        <div class="kpi-strip">
          <div class="kpi-box">
            <div class="kpi-box-label">Promedio Periodo</div>
            <div class="kpi-box-value">${formatScore(st.averageScore, dec)}</div>
            <div class="kpi-box-sub">Escala ${data.scale.minScore} – ${data.scale.maxScore}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-box-label">${showRanking ? 'Puesto en el Grupo' : 'Periodo Evaluado'}</div>
            <div class="kpi-box-value">${showRanking ? (st.groupRank !== null ? `#${st.groupRank} / ${st.groupSize}` : '—') : escapeHtml(data.period.name)}</div>
            <div class="kpi-box-sub">${showRanking ? `Sobre ${st.groupSize} estudiantes` : `Peso anual ${data.period.weightPct}%`}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-box-label">Asignaturas Aprob. / Reprob.</div>
            <div class="kpi-box-value">${st.passedSubjectsCount} / ${st.failedSubjectsCount}</div>
            <div class="kpi-box-sub">Aprueba desde ${formatScore(data.scale.passingScore, dec)}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-box-label">Inasistencias Periodo</div>
            <div class="kpi-box-value">${st.totalAbsences}</div>
            <div class="kpi-box-sub">Faltas acumuladas</div>
          </div>
        </div>

        <table class="doc-table">
          <thead>
            <tr>
              <th style="width:42%">Área / Asignatura</th>
              <th class="center" style="width:7%">IHS</th>
              <th class="center" style="width:10%">Nota</th>
              <th class="center" style="width:10%">Nivelac.</th>
              <th class="center" style="width:10%">Definitiva</th>
              <th class="center" style="width:14%">Desempeño 5D</th>
              ${showAbsences ? '<th class="center" style="width:7%">Faltas</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${
              rowsHtml.length > 0
                ? rowsHtml.join('')
                : `<tr><td colspan="${showAbsences ? 7 : 6}" class="center">Sin calificaciones registradas en este periodo.</td></tr>`
            }
          </tbody>
        </table>

        ${renderScaleLegendHtml(data.scale)}

        ${
          data.observations
            ? `<div class="legal-box"><strong>Observaciones Institucionales:</strong> ${escapeHtml(data.observations)}</div>`
            : ''
        }

        ${
          data.showSignatures
            ? renderInstitutionalSignaturesHtml(branding, {
                showRector: true,
                showSecretary: false,
                extraBlock: {
                  title: 'Director(a) de Grupo',
                  name: data.group.homeroomTeacherName || 'Director(a) de Grupo',
                },
              })
            : ''
        }

        ${renderQrVerificationBar(branding, stamp, 'Verificación Oficial — Boletín Académico 5D')}
      </div>`;
    })
    .join('');

  return wrapHtmlDocument(
    branding,
    `Boletín 5D ${data.period.name} — ${groupFull}`,
    pagesHtml,
  );
}

// =============================================================================
// 3. INFORME FINAL ANUAL 5D (INDIVIDUAL O GRUPAL)
// =============================================================================

function formatPromotionConcept(status: AnnualReportCardStudentData['promotionStatus']): {
  label: string;
  cls: string;
} {
  switch (status) {
    case 'PROMOVIBLE':
      return { label: 'PROMOVIDO / APROBADO', cls: 'status-pass' };
    case 'EN_RIESGO_NIVELACION':
      return { label: 'PENDIENTE NIVELACIÓN / PROMOCIÓN CONDICIONAL', cls: 'status-warn' };
    case 'NO_PROMOVIBLE':
      return { label: 'NO PROMOVIDO', cls: 'status-fail' };
    default:
      return { label: 'SIN DEFINITIVA ANUAL COMPLETA', cls: 'status-warn' };
  }
}

export function buildAnnualReportCardHtml(
  branding: DocumentBrandingContext,
  data: AnnualReportCardTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupFull = formatAcademicGroupLabel({
    code: data.group.code,
    name: data.group.name,
    gradeName: data.gradeLevel.name,
  });
  const dec = data.scale.decimalPlaces;
  const periodHeaders = data.periods
    .map((p) => `<th class="center">P${p.periodNumber}</th>`)
    .join('');

  const totalCols = 5 + data.periods.length + 1;

  const pagesHtml = data.students
    .map((st) => {
      const promo = formatPromotionConcept(st.promotionStatus);
      const rowsHtml: string[] = [];

      for (const area of st.areas) {
        rowsHtml.push(`
          <tr class="area-row">
            <td colspan="${totalCols - 2}">ÁREA: ${escapeHtml(area.areaName)}</td>
            <td class="center">${area.areaScore !== null ? formatScore(area.areaScore, dec) : '—'}</td>
            <td class="center">${area.areaPassed === null ? '—' : area.areaPassed ? 'APROBADA' : 'REPROBADA'}</td>
          </tr>`);

        for (const subj of area.subjects) {
          const pCells = subj.periodScores
            .map((sc) => `<td class="center">${formatScore(sc, dec)}</td>`)
            .join('');
          const badge = subj.performanceLabel
            ? `<span class="perf-badge" style="background:${sanitizeHexColor(subj.performanceColorHex, '#1E3A8A')}">${escapeHtml(subj.performanceLabel)}</span>`
            : '—';
          rowsHtml.push(`
            <tr>
              <td><strong>${escapeHtml(subj.subjectName)}</strong></td>
              <td class="center">${subj.weeklyHours}</td>
              ${pCells}
              <td class="center">${formatScore(subj.accumulatedScore, dec)}</td>
              <td class="center">${subj.yearEndRecovery !== null ? formatScore(subj.yearEndRecovery, dec) : '—'}</td>
              <td class="center"><strong>${formatScore(subj.finalScore, dec)}</strong></td>
              <td class="center">${badge}</td>
            </tr>`);
        }
      }

      return `
      <div class="doc-page">
        ${renderHeaderHtml(
          branding,
          'Informe Final Anual 5D',
          `Año Lectivo ${data.academicYear.yearCode}`,
        )}

        <div class="info-grid">
          <div class="info-cell span-2">
            <span class="info-label">Estudiante</span>
            <span class="info-value">${escapeHtml(st.student.fullName)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Documento / Código</span>
            <span class="info-value mono">${escapeHtml(st.student.documentType)} ${escapeHtml(st.student.documentNumber)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Matrícula</span>
            <span class="info-value mono">${escapeHtml(st.enrollmentCode)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Sede / Jornada</span>
            <span class="info-value">${escapeHtml(data.campus.name)} · ${escapeHtml(data.shift.name)}</span>
          </div>
          <div class="info-cell">
            <span class="info-label">Grado y Grupo</span>
            <span class="info-value">${escapeHtml(groupFull)}</span>
          </div>
          <div class="info-cell span-2">
            <span class="info-label">Concepto Final de Promoción</span>
            <span class="info-value"><span class="status-pill ${promo.cls}">${escapeHtml(promo.label)}</span></span>
          </div>
        </div>

        <div class="kpi-strip">
          <div class="kpi-box">
            <div class="kpi-box-label">Promedio Definitivo Anual</div>
            <div class="kpi-box-value">${formatScore(st.generalAverage, dec)}</div>
            <div class="kpi-box-sub">Aprueba ≥ ${formatScore(data.scale.passingScore, dec)}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-box-label">Puesto Anual en el Grupo</div>
            <div class="kpi-box-value">${st.groupRank !== null ? `#${st.groupRank} / ${st.groupSize}` : '—'}</div>
            <div class="kpi-box-sub">Estudiantes evaluados</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-box-label">Áreas Reprobadas</div>
            <div class="kpi-box-value">${st.failedAreasCount}</div>
            <div class="kpi-box-sub">Máx. permitido SIEE: ${data.scale.maxFailedAreasToPromote}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-box-label">Inasistencias del Año</div>
            <div class="kpi-box-value">${st.totalAbsences}</div>
            <div class="kpi-box-sub">Total acumulado anual</div>
          </div>
        </div>

        <table class="doc-table">
          <thead>
            <tr>
              <th>Área / Asignatura</th>
              <th class="center">IHS</th>
              ${periodHeaders}
              <th class="center">Acum.</th>
              <th class="center">Niv. Fin</th>
              <th class="center">Definitiva</th>
              <th class="center">Desempeño</th>
            </tr>
          </thead>
          <tbody>
            ${
              rowsHtml.length > 0
                ? rowsHtml.join('')
                : `<tr><td colspan="${totalCols}" class="center">Sin calificaciones finales registradas en el año lectivo.</td></tr>`
            }
          </tbody>
        </table>

        ${renderScaleLegendHtml(data.scale)}

        ${
          data.observations
            ? `<div class="legal-box"><strong>Observaciones de Comisión de Evaluación y Promoción:</strong> ${escapeHtml(data.observations)}</div>`
            : ''
        }

        ${
          data.showSignatures
            ? renderInstitutionalSignaturesHtml(branding, {
                showRector: true,
                showSecretary: true,
              })
            : ''
        }

        ${renderQrVerificationBar(branding, stamp, 'Verificación Oficial — Informe Final Anual 5D')}
      </div>`;
    })
    .join('');

  return wrapHtmlDocument(
    branding,
    `Informe Final Anual ${data.academicYear.yearCode} — ${groupFull}`,
    pagesHtml,
  );
}

// =============================================================================
// 4. CERTIFICADOS Y CONSTANCIAS OFICIALES CON QR
// =============================================================================

export function buildCertificateHtml(
  branding: DocumentBrandingContext,
  data: CertificateTemplateData,
  stamp: VerificationStampContext,
): string {
  const titleMap = {
    CERTIFICADO_ESTUDIO: 'CERTIFICADO DE ESTUDIO',
    CERTIFICADO_NOTAS: 'CERTIFICADO OFICIAL DE CALIFICACIONES',
    CERTIFICADO_MATRICULA: 'CONSTANCIA OFICIAL DE MATRÍCULA',
  } as const;

  const groupShort = formatAcademicGroupShortLabel(data.group);
  const city = branding.overrides.cityExpedition || branding.cityName || 'Colombia';
  const expeditionDate = formatDateEs(stamp.issuedAt, true);
  const purposeText =
    data.purpose?.trim() ||
    branding.overrides.certificatePurposeDefault?.trim() ||
    'a solicitud de la parte interesada para los fines legales y administrativos pertinentes';

  let mainBodyHtml = '';
  if (data.kind === 'CERTIFICADO_ESTUDIO') {
    mainBodyHtml = `
      <p>
        Que <strong>${escapeHtml(data.student.fullName)}</strong>, identificado(a) con documento
        <strong>${escapeHtml(data.student.documentType)} N.° ${escapeHtml(data.student.documentNumber)}</strong>
        y código estudiantil <strong>${escapeHtml(data.student.studentCode)}</strong>, se encuentra
        registrado(a) en esta institución educativa con matrícula N.° <strong>${escapeHtml(data.enrollmentCode)}</strong>
        en estado <strong>${escapeHtml(data.enrollmentCertificateLabel)}</strong>, en el grado
        <strong>${escapeHtml(data.gradeLevel.name)}</strong> (${escapeHtml(groupShort)}),
        jornada <strong>${escapeHtml(data.shift.name)}</strong>, sede <strong>${escapeHtml(data.campus.name)}</strong>,
        correspondiente al año lectivo <strong>${escapeHtml(data.academicYear.name)} (${data.academicYear.yearCode})</strong>.
      </p>`;
  } else if (data.kind === 'CERTIFICADO_MATRICULA') {
    mainBodyHtml = `
      <p>
        Que <strong>${escapeHtml(data.student.fullName)}</strong>, identificado(a) con documento
        <strong>${escapeHtml(data.student.documentType)} N.° ${escapeHtml(data.student.documentNumber)}</strong>
        y código estudiantil <strong>${escapeHtml(data.student.studentCode)}</strong>, formalizó
        matrícula oficial el día <strong>${escapeHtml(formatDateEs(data.enrolledAt, true))}</strong> bajo el registro
        <strong>${escapeHtml(data.enrollmentCode)}</strong> (estado: <strong>${escapeHtml(data.enrollmentCertificateLabel)}</strong>)
        para el año lectivo <strong>${escapeHtml(data.academicYear.name)}</strong> en el grado
        <strong>${escapeHtml(data.gradeLevel.name)}</strong> (${escapeHtml(groupShort)}),
        jornada <strong>${escapeHtml(data.shift.name)}</strong>, sede <strong>${escapeHtml(data.campus.name)}</strong>.
      </p>
      ${
        data.primaryGuardianName
          ? `<p>Figura registrado(a) como acudiente y responsable legal principal: <strong>${escapeHtml(data.primaryGuardianName)}</strong>.</p>`
          : ''
      }`;
  } else {
    const dec = data.scale?.decimalPlaces ?? 2;
    const rows = data.gradesRows ?? [];
    mainBodyHtml = `
      <p>
        Que <strong>${escapeHtml(data.student.fullName)}</strong>, identificado(a) con documento
        <strong>${escapeHtml(data.student.documentType)} N.° ${escapeHtml(data.student.documentNumber)}</strong>
        y matrícula N.° <strong>${escapeHtml(data.enrollmentCode)}</strong> (estado: <strong>${escapeHtml(data.enrollmentCertificateLabel)}</strong>), cursó en esta institución el grado
        <strong>${escapeHtml(data.gradeLevel.name)}</strong> (${escapeHtml(groupShort)}),
        jornada <strong>${escapeHtml(data.shift.name)}</strong>, sede <strong>${escapeHtml(data.campus.name)}</strong>,
        durante el año lectivo <strong>${escapeHtml(data.academicYear.name)} (${data.academicYear.yearCode})</strong>,
        obteniendo las siguientes valoraciones definitivas según el Sistema Institucional de Evaluación (SIEE):
      </p>
      <table class="doc-table">
        <thead>
          <tr>
            <th>Área Fundamental / Optativa</th>
            <th>Asignatura</th>
            <th class="center">IHS</th>
            <th class="center">Definitiva</th>
            <th class="center">Desempeño</th>
            <th class="center">Concepto</th>
          </tr>
        </thead>
        <tbody>
          ${
            rows.length > 0
              ? rows
                  .map(
                    (r) => `
                  <tr>
                    <td>${escapeHtml(r.areaName)}</td>
                    <td><strong>${escapeHtml(r.subjectName)}</strong></td>
                    <td class="center">${r.weeklyHours}</td>
                    <td class="center"><strong>${formatScore(r.finalScore, dec)}</strong></td>
                    <td class="center">${escapeHtml(r.performanceLabel || '—')}</td>
                    <td class="center">${r.isPassed === null ? '—' : r.isPassed ? 'APROBADA' : 'NO APROBADA'}</td>
                  </tr>`,
                  )
                  .join('')
              : '<tr><td colspan="6" class="center">Sin calificaciones consolidadas para este año lectivo.</td></tr>'
          }
        </tbody>
      </table>
      ${data.scale ? renderScaleLegendHtml(data.scale) : ''}
      ${
        data.generalAverage !== null && data.generalAverage !== undefined
          ? `<p style="margin-top:8px">Promedio general consolidado: <strong>${formatScore(data.generalAverage, dec)}</strong>${data.promotionStatus ? ` · Estado de promoción: <strong>${escapeHtml(data.promotionStatus)}</strong>` : ''}.</p>`
          : ''
      }`;
  }

  const pageHtml = `
  <div class="doc-page">
    ${renderHeaderHtml(
      branding,
      'Certificación Oficial',
      `Folio ${stamp.verificationCode}`,
    )}

    <div class="certificate-banner">
      <div class="certificate-kicker">La Rectoría y la Secretaría Académica de ${escapeHtml(branding.officialName)}</div>
      <div class="certificate-title">${titleMap[data.kind]}</div>
    </div>

    <div class="certificate-body">
      <p style="text-align:center;font-weight:800;letter-spacing:1.2px;margin-bottom:12px">CERTIFICAN:</p>
      ${mainBodyHtml}
      ${
        data.observations
          ? `<p><strong>Observaciones:</strong> ${escapeHtml(data.observations)}</p>`
          : ''
      }
      <p>
        Se expide el presente documento ${escapeHtml(purposeText)}, en
        <strong>${escapeHtml(city)}</strong>, el <strong>${escapeHtml(expeditionDate)}</strong>.
      </p>
    </div>

    ${renderInstitutionalSignaturesHtml(branding, { showRector: true, showSecretary: true })}

    ${renderQrVerificationBar(
      branding,
      stamp,
      'Sello Digital de Autenticidad — Escanee el código QR para verificar vigencia',
    )}
  </div>`;

  return wrapHtmlDocument(
    branding,
    `${titleMap[data.kind]} — ${data.student.fullName}`,
    pageHtml,
  );
}

// =============================================================================
// 5. PLANILLA DE CALIFICACIONES 5D (LANDSCAPE)
// =============================================================================

export function buildGradesRosterHtml(
  branding: DocumentBrandingContext,
  data: GradesRosterTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupFull = formatAcademicGroupLabel({
    code: data.group.code,
    name: data.group.name,
    gradeName: data.gradeLevel.name,
  });
  const dec = data.scale.decimalPlaces;

  const hasActivities = data.activities.length > 0;
  const visibleActivities = data.activities.slice(0, 6);
  const blankScoreCols = hasActivities ? 0 : 4;

  const actHeaders = hasActivities
    ? visibleActivities
        .map(
          (a) =>
            `<th class="center" style="max-width:74px">${escapeHtml(a.title.slice(0, 22))}<br/><span style="font-weight:400;font-size:7px">${a.weightPct}%</span></th>`,
        )
        .join('')
    : Array.from({ length: blankScoreCols }, (_, idx) => `<th class="center">Act ${idx + 1}</th>`).join('');

  const dataRowsHtml = data.rows
    .map((r) => {
      const actCells = hasActivities
        ? visibleActivities
            .map((a) => `<td class="center">${formatScore(r.activityScores[a.id], dec)}</td>`)
            .join('')
        : Array.from({ length: blankScoreCols }, () => '<td class="roster-blank-cell"></td>').join('');

      return `
        <tr>
          <td class="center">${r.index}</td>
          <td class="mono">${escapeHtml(r.documentNumber)}</td>
          <td><strong>${escapeHtml(r.fullName)}</strong></td>
          ${actCells}
          <td class="center">${formatScore(r.numericScore, dec)}</td>
          <td class="center">${r.recoveryScore !== null ? formatScore(r.recoveryScore, dec) : ''}</td>
          <td class="center"><strong>${formatScore(r.finalPeriodScore, dec)}</strong></td>
          <td class="center">${escapeHtml(r.performanceCode || '')}</td>
          <td class="center">${r.absencesCount || ''}</td>
        </tr>`;
    })
    .join('');

  const extraBlankRowsHtml = Array.from({ length: data.includeBlankRows }, (_, idx) => {
    const emptyActCells = Array.from(
      { length: hasActivities ? visibleActivities.length : blankScoreCols },
      () => '<td class="roster-blank-cell"></td>',
    ).join('');
    return `
      <tr>
        <td class="center">${data.rows.length + idx + 1}</td>
        <td class="roster-blank-cell"></td>
        <td class="roster-blank-cell"></td>
        ${emptyActCells}
        <td class="roster-blank-cell"></td>
        <td class="roster-blank-cell"></td>
        <td class="roster-blank-cell"></td>
        <td class="roster-blank-cell"></td>
        <td class="roster-blank-cell"></td>
      </tr>`;
  }).join('');

  const pageHtml = `
  <div class="doc-page">
    ${renderHeaderHtml(
      branding,
      'Planilla de Calificaciones 5D',
      `${data.period.name} · Año ${data.academicYear.yearCode}`,
    )}

    <div class="info-grid">
      <div class="info-cell">
        <span class="info-label">Grado y Grupo</span>
        <span class="info-value">${escapeHtml(groupFull)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Asignatura / Área</span>
        <span class="info-value">${escapeHtml(data.subject.name)} (${escapeHtml(data.subject.areaName)})</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Docente Responsable</span>
        <span class="info-value">${escapeHtml(data.teacherName || 'Sin asignar')}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Sede / Jornada / Periodo</span>
        <span class="info-value">${escapeHtml(data.campus.name)} · ${escapeHtml(data.shift.name)} · ${escapeHtml(data.period.name)}</span>
      </div>
    </div>

    <table class="doc-table">
      <thead>
        <tr>
          <th class="center" style="width:4%">N°</th>
          <th style="width:11%">Documento</th>
          <th style="width:27%">Apellidos y Nombres</th>
          ${actHeaders}
          <th class="center" style="width:7%">Nota</th>
          <th class="center" style="width:7%">Niv.</th>
          <th class="center" style="width:7%">Def.</th>
          <th class="center" style="width:9%">Desemp.</th>
          <th class="center" style="width:5%">Falt.</th>
        </tr>
      </thead>
      <tbody>
        ${dataRowsHtml}
        ${extraBlankRowsHtml}
      </tbody>
    </table>

    <div class="signatures-grid">
      <div class="signature-block">
        <div class="signature-img-wrap"></div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(data.teacherName || 'Docente Titular')}</div>
        <div class="signature-role">Firma Docente · ${escapeHtml(data.subject.name)}</div>
      </div>
      <div class="signature-block">
        <div class="signature-img-wrap"></div>
        <div class="signature-line"></div>
        <div class="signature-name">Coordinación Académica</div>
        <div class="signature-role">Vo. Bo. Revisión de Planilla</div>
      </div>
    </div>

    ${renderQrVerificationBar(branding, stamp, 'Control Documental — Planilla 5D')}
  </div>`;

  return wrapHtmlDocument(
    branding,
    `Planilla 5D ${data.subject.code} ${groupFull}`,
    pageHtml,
  );
}

// =============================================================================
// 6. PLANILLA DE CONTROL DE ASISTENCIA (LANDSCAPE)
// =============================================================================

export function buildAttendanceRosterHtml(
  branding: DocumentBrandingContext,
  data: AttendanceRosterTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupFull = formatAcademicGroupLabel({
    code: data.group.code,
    name: data.group.name,
    gradeName: data.gradeLevel.name,
  });

  const CHECK_COLS = 16;
  const checkHeaders = Array.from({ length: CHECK_COLS }, (_, i) => `<th class="center" style="width:2.6%">${i + 1}</th>`).join('');
  const emptyChecks = Array.from({ length: CHECK_COLS }, () => '<td class="roster-blank-cell"></td>').join('');

  const rowsHtml = data.rows
    .map(
      (r) => `
      <tr>
        <td class="center">${r.index}</td>
        <td>${escapeHtml(r.documentNumber)}</td>
        <td><strong>${escapeHtml(r.fullName)}</strong></td>
        ${emptyChecks}
        <td class="center">${r.presentCount}</td>
        <td class="center">${r.absentCount}</td>
        <td class="center">${r.lateCount}</td>
        <td class="center">${r.excusedCount}</td>
      </tr>`,
    )
    .join('');

  const extraRowsHtml = Array.from({ length: data.includeBlankRows }, (_, idx) => `
    <tr>
      <td class="center">${data.rows.length + idx + 1}</td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      ${emptyChecks}
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
    </tr>`).join('');

  const pageHtml = `
  <div class="doc-page">
    ${renderHeaderHtml(
      branding,
      'Planilla de Asistencia',
      `${data.period.name} · Año ${data.academicYear.yearCode}`,
    )}

    <div class="info-grid">
      <div class="info-cell">
        <span class="info-label">Grado y Grupo</span>
        <span class="info-value">${escapeHtml(groupFull)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Modalidad / Asignatura</span>
        <span class="info-value">${escapeHtml(data.subjectName || 'Asistencia Diaria General')}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Responsable</span>
        <span class="info-value">${escapeHtml(data.teacherName || data.group.homeroomTeacherName || 'Por asignar')}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Sede / Jornada</span>
        <span class="info-value">${escapeHtml(data.campus.name)} · ${escapeHtml(data.shift.name)}</span>
      </div>
    </div>

    <table class="doc-table">
      <thead>
        <tr>
          <th class="center" style="width:3.5%">N°</th>
          <th style="width:10%">Documento</th>
          <th style="width:27%">Apellidos y Nombres</th>
          ${checkHeaders}
          <th class="center" style="width:4%">P</th>
          <th class="center" style="width:4%">A</th>
          <th class="center" style="width:4%">R</th>
          <th class="center" style="width:4%">E</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        ${extraRowsHtml}
      </tbody>
    </table>

    <div class="scale-legend">
      <strong>Convenciones de Control:</strong>
      <span><strong>P</strong> = Presente</span>
      <span><strong>A</strong> = Ausente sin excusa</span>
      <span><strong>R</strong> = Retardo</span>
      <span><strong>E</strong> = Ausencia con excusa justificada</span>
      <span>· Las columnas P/A/R/E reflejan el acumulado registrado en el periodo ${escapeHtml(data.period.name)}.</span>
    </div>

    <div class="signatures-grid">
      <div class="signature-block">
        <div class="signature-img-wrap"></div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(data.teacherName || data.group.homeroomTeacherName || 'Docente / Director de Grupo')}</div>
        <div class="signature-role">Firma Docente Responsable</div>
      </div>
      <div class="signature-block">
        <div class="signature-img-wrap"></div>
        <div class="signature-line"></div>
        <div class="signature-name">Coordinación de Convivencia / Académica</div>
        <div class="signature-role">Vo. Bo. Control de Asistencia</div>
      </div>
    </div>

    ${renderQrVerificationBar(branding, stamp, 'Control Documental — Planilla de Asistencia')}
  </div>`;

  return wrapHtmlDocument(
    branding,
    `Planilla de Asistencia — ${groupFull}`,
    pageHtml,
  );
}

// =============================================================================
// 7. LISTA OFICIAL DE ESTUDIANTES (PORTRAIT)
// =============================================================================

export function buildStudentListHtml(
  branding: DocumentBrandingContext,
  data: StudentListTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupFull = formatAcademicGroupLabel({
    code: data.group.code,
    name: data.group.name,
    gradeName: data.gradeLevel.name,
  });

  const rowsHtml = data.rows
    .map(
      (r) => `
      <tr>
        <td class="center">${r.index}</td>
        <td>${escapeHtml(r.documentType)} ${escapeHtml(r.documentNumber)}</td>
        <td><strong>${escapeHtml(r.fullName)}</strong></td>
        <td class="center">${escapeHtml(r.biologicalSex)}</td>
        <td class="center">${escapeHtml(formatDateEs(r.birthDate))}</td>
        <td>${escapeHtml(r.guardianName || '—')}</td>
        <td>${escapeHtml(r.guardianPhone || '—')}</td>
        <td class="roster-blank-cell"></td>
      </tr>`,
    )
    .join('');

  const extraRowsHtml = Array.from({ length: data.includeBlankRows }, (_, idx) => `
    <tr>
      <td class="center">${data.rows.length + idx + 1}</td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
    </tr>`).join('');

  const pageHtml = `
  <div class="doc-page">
    ${renderHeaderHtml(
      branding,
      'Lista Oficial de Curso',
      `Año ${data.academicYear.yearCode} · ${data.rows.length} estudiantes`,
    )}

    <div class="info-grid">
      <div class="info-cell">
        <span class="info-label">Grado y Grupo</span>
        <span class="info-value">${escapeHtml(groupFull)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Sede Educativa</span>
        <span class="info-value">${escapeHtml(data.campus.name)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Jornada</span>
        <span class="info-value">${escapeHtml(data.shift.name)}</span>
      </div>
      <div class="info-cell">
        <span class="info-label">Director de Grupo / Cupo</span>
        <span class="info-value">${escapeHtml(data.group.homeroomTeacherName || 'Por asignar')} (${data.rows.length}/${data.group.maxCapacity})</span>
      </div>
    </div>

    <table class="doc-table">
      <thead>
        <tr>
          <th class="center" style="width:5%">N°</th>
          <th style="width:15%">Documento</th>
          <th style="width:27%">Apellidos y Nombres</th>
          <th class="center" style="width:6%">Sexo</th>
          <th class="center" style="width:11%">Nacimiento</th>
          <th style="width:16%">Acudiente Principal</th>
          <th style="width:11%">Teléfono</th>
          <th class="center" style="width:9%">Firma / Obs.</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        ${extraRowsHtml}
      </tbody>
    </table>

    <div class="signatures-grid">
      <div class="signature-block">
        <div class="signature-img-wrap"></div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(data.group.homeroomTeacherName || 'Director(a) de Grupo')}</div>
        <div class="signature-role">Director(a) de Grupo</div>
      </div>
      <div class="signature-block">
        <div class="signature-img-wrap"></div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(branding.secretaryName || 'Secretaría Académica')}</div>
        <div class="signature-role">Secretaría Académica</div>
      </div>
    </div>

    ${renderQrVerificationBar(branding, stamp, 'Control Documental — Lista Oficial de Estudiantes')}
  </div>`;

  return wrapHtmlDocument(
    branding,
    `Lista de Estudiantes — ${groupFull}`,
    pageHtml,
  );
}
