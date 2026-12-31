import {
  DEFAULT_CERTIFICATE_PRINT_LAYOUT,
  normalizeCertificateLayoutCode,
  type CertificatePrintLayoutSettings,
  type DocumentKindCode,
  type FooterPresetCode,
  type HeaderPresetCode,
  type PdfOrientationCode,
  type PdfPageFormatCode,
  type SignatureLayoutMode,
  type SignatureRenderMode,
  type TemplateEducationLevelCode,
} from '@cincod/shared-types';
import {
  formatAcademicGroupShortLabel,
  type DocumentContentOptions,
  type DocumentFooterConfig,
  type DocumentHeaderConfig,
} from '@cincod/shared-validation';
import {
  DOCUMENT_KIND_LABELS,
  type AnnualReportCardTemplateData,
  type AttendanceRosterTemplateData,
  type CertificateTemplateData,
  type DocumentBrandingContext,
  type EnrollmentSheetTemplateData,
  type GradesRosterTemplateData,
  type PeriodReportCardTemplateData,
  type StudentListTemplateData,
  type VerificationStampContext,
} from './document-templates.builder';
import { BASE_DOCUMENT_CSS, resolvePackageThemeCss } from './document-templates.themes';
import { escapeHtml, sanitizeHexColor } from './pdf-renderer.service';
import {
  renderSafeEditableParagraphs,
  renderSafeMustacheHtml,
  sanitizeCustomCssTemplate,
} from './safe-template-engine';

export interface ResolvedSignatureSlot {
  fullName: string;
  roleLabel: string;
  subtitle?: string | null;
  documentText?: string | null;
  signatureDataUri?: string | null;
  mode: SignatureRenderMode;
}

export interface ModularDocumentSpec {
  documentKind: DocumentKindCode;
  educationLevel: TemplateEducationLevelCode;
  layoutCode: string;
  renderEngine: 'BUILTIN_TS' | 'CUSTOM_MUSTACHE_SAFE';
  customHtmlTemplate?: string | null;
  customCssTemplate?: string | null;
  themeStyleCode: string;
  headerPreset: HeaderPresetCode | 'NONE';
  headerConfig: DocumentHeaderConfig;
  footerPreset: FooterPresetCode | 'NONE';
  footerConfig: DocumentFooterConfig;
  pageFormat: PdfPageFormatCode;
  orientation: PdfOrientationCode;
  signaturesEnabled: boolean;
  signaturesLayout: SignatureLayoutMode;
  signatures: ResolvedSignatureSlot[];
  contentOptions: DocumentContentOptions;
  secondaryLogoDataUri?: string | null;
  headerBannerDataUri?: string | null;
}

export interface ModularPeriodHistoryMap {
  // key: `${enrollmentId}::${subjectCode}` -> array of { periodNumber, score }
  periodNumbers: number[];
  scoresByKey: Record<string, Record<number, number | null>>;
}

export const MODULAR_EXTRA_CSS = `
/* === BLOQUE 2: COMPOSICIÓN MODULAR DE ENCABEZADOS, PIES, FIRMAS Y VARIANTES === */
.doc-header.hdr-double-crest {
  display: grid;
  grid-template-columns: 72px 1fr 72px;
  align-items: center;
  gap: 10px;
  border-bottom: 2.5px double var(--brand-primary);
  padding-bottom: 10px;
  margin-bottom: 10px;
}
.doc-header.hdr-double-crest .doc-header-center { text-align: center; }
.doc-header.hdr-double-crest .hdr-sub-badge-bar {
  grid-column: 1 / -1;
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 6px;
  padding: 4px 10px;
  background: #f1f5f9;
  border-left: 3px solid var(--brand-primary);
  border-radius: 4px;
  font-size: 8.6px;
  font-weight: 700;
  color: #0f172a;
}

.doc-header.hdr-modern-left {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 2px solid #e2e8f0;
  padding-bottom: 10px;
  margin-bottom: 12px;
}
.doc-header.hdr-modern-left .doc-header-center { text-align: left; }
.doc-header.hdr-modern-left .doc-badge-title { border-radius: 999px; background: var(--brand-secondary); }

.doc-header.hdr-executive-banner {
  background: var(--brand-header-bg);
  color: var(--brand-header-text);
  padding: 12px 14px;
  border-radius: 8px;
  border-bottom: 4px solid var(--brand-accent);
  margin-bottom: 12px;
}
.doc-header.hdr-executive-banner .doc-header-school { color: var(--brand-header-text); }
.doc-header.hdr-executive-banner .doc-header-slogan,
.doc-header.hdr-executive-banner .doc-header-meta,
.doc-header.hdr-executive-banner .doc-badge-sub { color: rgba(255,255,255,0.86); }
.doc-header.hdr-executive-banner .doc-badge-title { background: var(--brand-accent); color: #fff; }

.doc-header.hdr-image-letterhead {
  display: block;
  padding-bottom: 6px;
  margin-bottom: 10px;
  border-bottom: 1.5px solid var(--brand-primary);
}
.doc-header.hdr-image-letterhead img.letterhead-banner {
  width: 100%;
  object-fit: contain;
  display: block;
  margin: 0 auto;
}
.doc-header.hdr-image-letterhead .letterhead-meta-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 6px;
  font-size: 8.5px;
  color: #334155;
}

.doc-header.hdr-compact-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 5px 8px;
  margin-bottom: 8px;
  background: #f8fafc;
  border: 1px solid #cbd5e1;
  border-left: 4px solid var(--brand-primary);
  border-radius: 5px;
}
.doc-header.hdr-compact-line .doc-header-logo { width: 34px; height: 34px; padding: 2px; }
.doc-header.hdr-compact-line .doc-header-school { font-size: 11.5px; }
.doc-header.hdr-compact-line .doc-header-meta { font-size: 7.8px; margin-top: 1px; }

.signatures-grid.cols-1 { grid-template-columns: minmax(200px, 280px); justify-content: center; }
.signatures-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.signatures-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.signatures-grid.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.signature-subtitle { font-size: 7.7px; color: #64748b; margin-top: 1px; }

.qr-verify-bar.compact-qr {
  margin-top: 10px;
  padding: 6px 8px;
  gap: 8px;
}
.qr-verify-bar.compact-qr .qr-svg-wrap { width: 52px; height: 52px; padding: 2px; }
.qr-verify-bar.compact-qr .qr-code-value { font-size: 9.2px; }

.footer-legal-strip {
  margin-top: 10px;
  padding-top: 6px;
  border-top: 1px solid #cbd5e1;
  text-align: center;
  font-size: 8px;
  color: #475569;
  line-height: 1.4;
}

/* Variantes estructurales de Boletín y Documentos */
.compact-table tbody td, .compact-table thead th {
  padding: 3px 5px !important;
  font-size: 8.4px !important;
}
.score-bar-track {
  width: 68px;
  height: 7px;
  background: #e2e8f0;
  border-radius: 999px;
  overflow: hidden;
  display: inline-block;
  vertical-align: middle;
}
.score-bar-fill {
  height: 100%;
  border-radius: 999px;
}

.preschool-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 8px;
}
.preschool-card {
  border: 1px solid #cbd5e1;
  border-top: 3px solid var(--brand-primary);
  border-radius: 8px;
  padding: 8px 10px;
  background: #ffffff;
  page-break-inside: avoid;
}
.preschool-card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  margin-bottom: 5px;
  padding-bottom: 4px;
  border-bottom: 1px dashed #e2e8f0;
}
.preschool-card-title {
  font-size: 9.8px;
  font-weight: 800;
  color: var(--brand-primary);
}
.preschool-card ul {
  margin: 4px 0 0 14px;
  font-size: 8.6px;
  color: #334155;
  line-height: 1.45;
}
.preschool-card li { margin-bottom: 3px; }

.observation-box {
  margin-top: 10px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 8px 10px;
  background: #ffffff;
  min-height: 54px;
  page-break-inside: avoid;
}
.observation-box-title {
  font-size: 8.4px;
  font-weight: 800;
  text-transform: uppercase;
  color: var(--brand-primary);
  margin-bottom: 4px;
}

.solemn-frame {
  border: 3px double var(--brand-primary);
  padding: 14px 16px;
  border-radius: 4px;
}

.contract-box {
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid #94a3b8;
  border-left: 4px solid var(--brand-primary);
  border-radius: 6px;
  background: #f8fafc;
  font-size: 8.9px;
  line-height: 1.5;
  text-align: justify;
  color: #1e293b;
}
.contract-box p { margin-bottom: 6px; }
.contract-box p:last-child { margin-bottom: 0; }

.promo-verdict-banner {
  margin: 10px 0;
  padding: 10px 14px;
  border-radius: 8px;
  border: 1.5px solid var(--brand-primary);
  background: #f8fafc;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

/* === CERTIFICADOS EDITABLES POR INSTITUCIÓN (cfg_certificados_plantillas) === */
.cert-editable-page {
  --cert-font-size: 11.5px;
  --cert-line-height: 1.45;
  --cert-paragraph-gap: 8px;
  --cert-cell-pad-y: 4px;
  --cert-sig-top-gap: 14px;
  --cert-frame-pad-y: 12px;
  --cert-frame-pad-x: 18px;
  display: block;
  box-sizing: border-box;
  page-break-after: always;
  break-after: page;
}
.cert-editable-page:last-child {
  page-break-after: auto;
  break-after: auto;
}
.cert-editable-page .cert-double-frame {
  display: block;
  border: 4px double var(--brand-primary);
  border-radius: 4px;
  padding: var(--cert-frame-pad-y) var(--cert-frame-pad-x);
  box-sizing: border-box;
}
.cert-editable-page.cert-anchor-bottom {
  display: flex;
  flex-direction: column;
}
.cert-editable-page.cert-anchor-bottom .cert-double-frame {
  flex: 1;
  display: flex;
  flex-direction: column;
}
.cert-editable-page.cert-anchor-bottom .cert-body-wrap {
  flex: 1 0 auto;
}
.cert-editable-page.cert-anchor-bottom .cert-bottom-sticky {
  margin-top: auto;
}
.cert-editable-page .doc-header {
  margin-bottom: 8px;
  padding-bottom: 7px;
}
.cert-editable-page .doc-header-logo {
  width: 58px;
  height: 58px;
}
.cert-decree-bar {
  text-align: justify;
  font-size: 8.8px;
  color: #475569;
  line-height: 1.35;
  margin: 0 0 8px;
}
.cert-body-wrap {
  font-size: var(--cert-font-size);
  line-height: var(--cert-line-height);
}
.cert-editable-page .cert-body-wrap .cert-body,
.cert-editable-page .cert-body-wrap .cert-p,
.cert-editable-page .cert-body-wrap p {
  font-size: var(--cert-font-size) !important;
  line-height: var(--cert-line-height) !important;
}
.cert-editable-page .cert-body-wrap p,
.cert-editable-page .cert-body-wrap .cert-p,
.cert-editable-page .cert-body-wrap .cert-expedition,
.cert-editable-page .cert-body-wrap .cert-authority-intro,
.cert-editable-page .cert-body-wrap .cert-heading-main {
  margin-bottom: var(--cert-paragraph-gap) !important;
}
.cert-editable-page .cert-body-wrap .cert-table {
  font-size: calc(var(--cert-font-size) - 1.5px);
}
.cert-editable-page .cert-body-wrap .cert-table th,
.cert-editable-page .cert-body-wrap .cert-table td,
.cert-editable-page .cert-body-wrap table th,
.cert-editable-page .cert-body-wrap table td {
  padding-top: var(--cert-cell-pad-y) !important;
  padding-bottom: var(--cert-cell-pad-y) !important;
}
.cert-bottom-sticky {
  padding-top: var(--cert-sig-top-gap);
  width: 100%;
  page-break-inside: avoid;
  break-inside: avoid;
}
.cert-editable-page .cert-bottom-sticky .signatures-grid {
  margin-top: 0;
}
.cert-editable-page .cert-bottom-sticky .signature-img-wrap {
  height: 44px;
}
.cert-editable-page .cert-bottom-sticky .signature-img {
  max-height: 42px;
}
.cert-editable-page .cert-bottom-sticky .qr-verify-bar {
  margin-top: 8px;
  padding: 6px 8px;
}
.cert-decree-2150-note {
  text-align: center;
  font-size: 8px;
  color: #475569;
  font-style: italic;
  margin: 4px auto 2px;
  max-width: 480px;
  line-height: 1.25;
}
`;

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

function isHexLightColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

export function wrapModularHtmlDocument(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  title: string,
  bodyHtml: string,
): string {
  const pkgCode =
    spec.themeStyleCode && spec.themeStyleCode !== 'INHERIT'
      ? spec.themeStyleCode
      : branding.packageCode;
  const safePkg = pkgCode.replace(/[^a-z0-9_-]/gi, '');
  const themeCss = resolvePackageThemeCss(pkgCode, branding.dbCssTemplate);
  const customCss = spec.customCssTemplate ? sanitizeCustomCssTemplate(spec.customCssTemplate) : '';

  const reportAccentHex =
    branding.overrides.reportAccentBgHex && /^#[0-9A-Fa-f]{6}$/.test(branding.overrides.reportAccentBgHex)
      ? branding.overrides.reportAccentBgHex
      : null;
  const reportAccentCss = reportAccentHex
    ? (() => {
        const fg = isHexLightColor(reportAccentHex) ? '#0f172a' : '#ffffff';
        return `
.doc-table thead th,
.doc-table tr.area-row td,
.info-grid .info-cell,
.summary-strip,
.certificate-banner,
.preschool-card-head {
  background-color: ${reportAccentHex} !important;
  color: ${fg} !important;
}
.info-grid .info-cell .info-label,
.certificate-banner .certificate-kicker,
.certificate-banner .certificate-title {
  color: ${fg} !important;
}`;
      })()
    : '';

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
${MODULAR_EXTRA_CSS}
${reportAccentCss}
${customCss}
  </style>
</head>
<body class="pkg-${safePkg}">
${bodyHtml}
</body>
</html>`;
}

export function renderModularHeaderHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  badgeTitle: string,
  badgeSub: string,
): string {
  if (spec.headerPreset === 'NONE') return '';

  const hc = spec.headerConfig;
  const logoHtml = hc.showLogo
    ? branding.logoDataUri
      ? `<img class="doc-header-logo" src="${branding.logoDataUri}" alt="Escudo ${escapeHtml(branding.shortName)}" />`
      : `<div class="doc-header-logo-fallback">5D</div>`
    : '';

  const secondaryLogoHtml =
    spec.secondaryLogoDataUri
      ? `<img class="doc-header-logo" src="${spec.secondaryLogoDataUri}" alt="Escudo secundario" />`
      : `<div class="doc-header-logo-fallback" style="background:var(--brand-secondary);font-size:12px;">${escapeHtml(branding.shortName.slice(0, 3).toUpperCase())}</div>`;

  const metaParts: string[] = [];
  if (hc.showDaneCode && branding.daneCode) metaParts.push(`DANE: ${escapeHtml(branding.daneCode)}`);
  if (hc.showNit && branding.nit) metaParts.push(`NIT: ${escapeHtml(branding.nit)}`);
  if (hc.showIcfesCode && branding.icfesCode) metaParts.push(`ICFES: ${escapeHtml(branding.icfesCode)}`);

  const locationParts = [branding.address, branding.cityName, branding.departmentName]
    .filter(Boolean)
    .map(escapeHtml);
  const contactParts = [
    branding.phone ? `Tel: ${escapeHtml(branding.phone)}` : '',
    branding.publicEmail ? escapeHtml(branding.publicEmail) : '',
  ].filter(Boolean);

  const noteText = hc.headerNote ?? branding.overrides.headerNote ?? null;

  if (spec.headerPreset === 'IMAGE_LETTERHEAD' && spec.headerBannerDataUri) {
    return `
    <header class="doc-header hdr-image-letterhead">
      <img class="letterhead-banner" style="max-height:${hc.bannerMaxHeightPx || 100}px;" src="${spec.headerBannerDataUri}" alt="Membrete ${escapeHtml(branding.officialName)}" />
      ${
        hc.showDocumentBadge || noteText
          ? `<div class="letterhead-meta-bar">
              <span>${noteText ? escapeHtml(noteText) : escapeHtml(branding.officialName)}</span>
              ${
                hc.showDocumentBadge
                  ? `<span><strong class="doc-badge-title" style="padding:2px 8px;font-size:8.5px;">${escapeHtml(badgeTitle)}</strong> <span class="doc-badge-sub" style="margin-left:6px;">${escapeHtml(badgeSub)}</span></span>`
                  : ''
              }
            </div>`
          : ''
      }
    </header>`;
  }

  const effectiveDoubleCrest =
    spec.headerPreset === 'DOUBLE_CREST' ||
    (spec.headerPreset === 'CLASSIC_CENTERED' &&
      (hc.showSecondaryLogo || Boolean(branding.overrides.showSecondaryLogo)) &&
      Boolean(spec.secondaryLogoDataUri));

  if (effectiveDoubleCrest) {
    return `
    <header class="doc-header hdr-double-crest">
      <div>${logoHtml}</div>
      <div class="doc-header-center">
        <div class="doc-header-school">${escapeHtml(branding.officialName)}</div>
        ${hc.showSlogan && branding.slogan ? `<div class="doc-header-slogan">"${escapeHtml(branding.slogan)}"</div>` : ''}
        ${hc.showApprovalResolution && branding.approvalResolution ? `<div class="doc-header-meta">${escapeHtml(branding.approvalResolution)}</div>` : ''}
        ${metaParts.length > 0 ? `<div class="doc-header-meta">${metaParts.join(' · ')}</div>` : ''}
        ${hc.showAddressContact && (locationParts.length > 0 || contactParts.length > 0) ? `<div class="doc-header-meta">${[...locationParts, ...contactParts].join(' · ')}</div>` : ''}
        ${noteText ? `<div class="doc-header-meta">${escapeHtml(noteText)}</div>` : ''}
      </div>
      <div style="text-align:right;">${hc.showSecondaryLogo || spec.secondaryLogoDataUri ? secondaryLogoHtml : ''}</div>
      ${
        hc.showDocumentBadge
          ? `<div class="hdr-sub-badge-bar">
              <span>${escapeHtml(badgeTitle)}</span>
              <span style="font-family:ui-monospace,Consolas,monospace;color:#475569;">${escapeHtml(badgeSub)}</span>
            </div>`
          : ''
      }
    </header>`;
  }

  if (spec.headerPreset === 'COMPACT_ONE_LINE') {
    return `
    <header class="doc-header hdr-compact-line">
      ${logoHtml}
      <div class="doc-header-center">
        <div class="doc-header-school">${escapeHtml(branding.officialName)}</div>
        <div class="doc-header-meta">${[...metaParts, noteText ? escapeHtml(noteText) : ''].filter(Boolean).join(' · ')}</div>
      </div>
      ${
        hc.showDocumentBadge
          ? `<div class="doc-header-badge">
              <div class="doc-badge-title" style="padding:3px 8px;font-size:8.6px;">${escapeHtml(badgeTitle)}</div>
              <div class="doc-badge-sub">${escapeHtml(badgeSub)}</div>
            </div>`
          : ''
      }
    </header>`;
  }

  const presetClass =
    spec.headerPreset === 'EXECUTIVE_BANNER'
      ? ' hdr-executive-banner'
      : spec.headerPreset === 'MODERN_LEFT'
        ? ' hdr-modern-left'
        : '';

  return `
  <header class="doc-header${presetClass}">
    ${logoHtml}
    <div class="doc-header-center" style="${spec.headerPreset === 'CLASSIC_CENTERED' ? 'text-align:center;' : ''}">
      <div class="doc-header-school">${escapeHtml(branding.officialName)}</div>
      ${hc.showSlogan && branding.slogan ? `<div class="doc-header-slogan">"${escapeHtml(branding.slogan)}"</div>` : ''}
      ${hc.showApprovalResolution && branding.approvalResolution ? `<div class="doc-header-meta">${escapeHtml(branding.approvalResolution)}</div>` : ''}
      ${metaParts.length > 0 ? `<div class="doc-header-meta">${metaParts.join(' · ')}</div>` : ''}
      ${hc.showAddressContact && (locationParts.length > 0 || contactParts.length > 0) ? `<div class="doc-header-meta">${[...locationParts, ...contactParts].join(' · ')}</div>` : ''}
      ${noteText ? `<div class="doc-header-meta">${escapeHtml(noteText)}</div>` : ''}
    </div>
    ${
      hc.showDocumentBadge
        ? `<div class="doc-header-badge">
            <div class="doc-badge-title">${escapeHtml(badgeTitle)}</div>
            <div class="doc-badge-sub">${escapeHtml(badgeSub)}</div>
          </div>`
        : ''
    }
  </header>`;
}

export function renderModularSignaturesHtml(spec: ModularDocumentSpec): string {
  if (!spec.signaturesEnabled || spec.signatures.length === 0) return '';

  const blocks = spec.signatures.map((slot) => {
    const imgHtml =
      slot.mode === 'DIGITAL_IMAGE' && slot.signatureDataUri
        ? `<img class="signature-img" src="${slot.signatureDataUri}" alt="Firma ${escapeHtml(slot.roleLabel)}" />`
        : '';
    return `
      <div class="signature-block">
        <div class="signature-img-wrap">${imgHtml}</div>
        <div class="signature-line"></div>
        <div class="signature-name">${escapeHtml(slot.fullName)}</div>
        <div class="signature-role">${escapeHtml(slot.roleLabel)}</div>
        ${slot.documentText ? `<div class="signature-subtitle">${escapeHtml(slot.documentText)}</div>` : ''}
        ${slot.subtitle ? `<div class="signature-subtitle">${escapeHtml(slot.subtitle)}</div>` : ''}
      </div>`;
  });

  let cols = blocks.length;
  if (spec.signaturesLayout === '2') cols = Math.min(2, blocks.length);
  else if (spec.signaturesLayout === '3') cols = Math.min(3, blocks.length);
  else if (spec.signaturesLayout === '4') cols = Math.min(4, blocks.length);
  else {
    cols = blocks.length === 1 ? 1 : blocks.length === 2 ? 2 : blocks.length === 4 ? 2 : 3;
  }

  return `<div class="signatures-grid cols-${cols}">${blocks.join('')}</div>`;
}

export function buildModularPageFooterText(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  extra?: { issuedByName?: string | null },
): { line1: string | null; line2: string | null } | null {
  const issuedByLine = extra?.issuedByName?.trim()
    ? `Expedido por: ${extra.issuedByName.trim()}`
    : null;

  if (spec.footerPreset === 'NONE' || spec.footerPreset === 'MINIMAL_NONE') {
    return issuedByLine ? { line1: issuedByLine, line2: null } : null;
  }
  const fc = spec.footerConfig;
  const footerNote = (fc.footerNote ?? branding.overrides.footerNote ?? '').trim() || null;
  const contactLine = fc.showContactLine
    ? [
        branding.address,
        branding.cityName,
        branding.phone ? `Tel: ${branding.phone}` : '',
        branding.websiteUrl || branding.publicEmail,
      ]
        .filter(Boolean)
        .join(' · ')
        .trim() || null
    : null;

  if (!contactLine && !footerNote && !issuedByLine) return null;

  if (contactLine) {
    const second = [footerNote, issuedByLine].filter(Boolean).join(' · ') || null;
    return { line1: contactLine, line2: second };
  }
  if (footerNote) {
    return { line1: footerNote, line2: issuedByLine };
  }
  return { line1: issuedByLine, line2: null };
}

export function renderModularFooterHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  stamp: VerificationStampContext,
  qrLabel = 'Verificación Oficial de Autenticidad Documental (QR)',
): string {
  if (
    spec.footerPreset === 'NONE' ||
    spec.footerPreset === 'MINIMAL_NONE' ||
    spec.footerPreset === 'LEGAL_ONLY'
  ) {
    return '';
  }

  const fc = spec.footerConfig;
  if (!fc.showQrCode) {
    return '';
  }

  const isCompact = spec.footerPreset === 'COMPACT_QR';
  const issuerPrefix = stamp.issuedByName?.trim()
    ? `Expedido por: <strong>${escapeHtml(stamp.issuedByName.trim())}</strong> · `
    : '';
  return `
  <section class="qr-verify-bar${isCompact ? ' compact-qr' : ''}">
    <div class="qr-svg-wrap">${stamp.qrSvg}</div>
    <div class="qr-meta">
      <div class="qr-title">${escapeHtml(qrLabel)}</div>
      <div class="qr-code-value">Código: ${escapeHtml(stamp.verificationCode)}</div>
      <div class="qr-url">Validar en línea: ${escapeHtml(stamp.verifyUrl)}</div>
      ${
        fc.showVerificationMetadata
          ? `<div class="qr-note">${issuerPrefix}Emitido el ${escapeHtml(formatDateTimeEs(stamp.issuedAt))} · Integridad SHA-256 verificada en CINCO D (5D).</div>`
          : stamp.issuedByName?.trim()
            ? `<div class="qr-note">Expedido por: <strong>${escapeHtml(stamp.issuedByName.trim())}</strong></div>`
            : ''
      }
    </div>
  </section>`;
}

// =============================================================================
// 1. BOLETÍN DE PERIODO (4 VARIANTES + CUSTOM MUSTACHE)
// =============================================================================

export function buildModularPeriodReportCardHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  data: PeriodReportCardTemplateData,
  stamp: VerificationStampContext,
  history?: ModularPeriodHistoryMap,
): string {
  const groupShort = formatAcademicGroupShortLabel(data.group);
  const opts = spec.contentOptions;
  const showInd =
    spec.layoutCode === 'boletin_compacto_1p'
      ? false
      : data.showIndicators && opts.showIndicators !== false;
  const showAbs = opts.showAbsences !== false;
  const showRank = opts.showStudentRanking !== false && spec.layoutCode !== 'boletin_preescolar_cualitativo';
  const showAreaAvg = opts.showAreaSummary !== false;
  const showNumeric =
    spec.layoutCode === 'boletin_preescolar_cualitativo'
      ? opts.showNumericScore === true && false
      : opts.showNumericScore !== false;

  const pages = data.students.map((st) => {
    const headerHtml = renderModularHeaderHtml(
      branding,
      spec,
      spec.layoutCode === 'boletin_preescolar_cualitativo'
        ? 'INFORME CUALITATIVO PREESCOLAR'
        : 'BOLETÍN ACADÉMICO 5D',
      `${data.academicYear.name} · ${data.period.name}`,
    );

    if (spec.renderEngine === 'CUSTOM_MUSTACHE_SAFE' && spec.customHtmlTemplate) {
      const ctx: Record<string, unknown> = {
        colegio: branding.officialName,
        anio: data.academicYear.name,
        periodo: data.period.name,
        sede: data.campus.name,
        jornada: data.shift.name,
        grado: data.gradeLevel.name,
        grupo: groupShort,
        directorGrupo: data.group.homeroomTeacherName || 'Por asignar',
        estudiante: st.student.fullName,
        documento: `${st.student.documentType} ${st.student.documentNumber}`,
        codigoEstudiante: st.student.studentCode,
        promedio: formatScore(st.averageScore, data.scale.decimalPlaces),
        puesto: st.groupRank ? `${st.groupRank} / ${st.groupSize}` : '—',
        fallas: st.totalAbsences,
        areas: st.areas.map((a) => ({
          nombre: a.areaName,
          promedio: formatScore(a.areaAverage, data.scale.decimalPlaces),
          asignaturas: a.subjects.map((sub) => ({
            nombre: sub.subjectName,
            ih: sub.weeklyHours,
            docente: sub.teacherName || '',
            nota: formatScore(sub.finalPeriodScore, data.scale.decimalPlaces),
            nivelacion: formatScore(sub.recoveryScore, data.scale.decimalPlaces),
            desempeno: sub.performanceLabel || '—',
            fallas: sub.absencesCount,
            observacion: sub.teacherComments || '',
            logros: sub.indicators.map((ind) => `${ind.code}: ${ind.description}`),
          })),
        })),
        observaciones: data.observations || '',
      };
      const customBody = renderSafeMustacheHtml(spec.customHtmlTemplate, ctx);
      return `<article class="doc-page">${headerHtml}${customBody}${renderModularSignaturesHtml(spec)}${renderModularFooterHtml(branding, spec, stamp)}</article>`;
    }

    const studentInfoHtml = `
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
          <span class="info-label">Sede / Jornada</span>
          <span class="info-value">${escapeHtml(data.campus.name)} · ${escapeHtml(data.shift.name)}</span>
        </div>
        <div class="info-cell">
          <span class="info-label">Grado / Grupo</span>
          <span class="info-value">${escapeHtml(data.gradeLevel.name)} — ${escapeHtml(groupShort)}</span>
        </div>
        <div class="info-cell">
          <span class="info-label">Periodo</span>
          <span class="info-value">${escapeHtml(data.period.name)} (${data.period.weightPct}%)</span>
        </div>
        <div class="info-cell">
          <span class="info-label">Director(a) de Grupo</span>
          <span class="info-value">${escapeHtml(data.group.homeroomTeacherName || 'Por asignar')}</span>
        </div>
      </div>`;

    let bodySection = '';

    // VARIANTE D: PREESCOLAR / CUALITATIVO POR DIMENSIONES
    if (spec.layoutCode === 'boletin_preescolar_cualitativo') {
      const cards = st.areas
        .map((area) => {
          const allIndicators = area.subjects.flatMap((s) =>
            s.indicators.map((i) => ({
              label: s.subjectName,
              text: `${i.code}: ${i.description}`,
            })),
          );
          const comments = area.subjects
            .map((s) => s.teacherComments)
            .filter((c): c is string => Boolean(c));
          const perfSub = area.subjects.find((s) => s.performanceLabel);
          const badgeHtml = perfSub?.performanceLabel
            ? `<span class="perf-badge" style="background:${sanitizeHexColor(perfSub.performanceColorHex, '#1E3A8A')}">${escapeHtml(perfSub.performanceLabel)}</span>`
            : '';

          return `
            <div class="preschool-card">
              <div class="preschool-card-head">
                <span class="preschool-card-title">${escapeHtml(area.areaName)}</span>
                ${badgeHtml}
              </div>
              ${
                allIndicators.length > 0
                  ? `<ul>${allIndicators
                      .map((item) => `<li>${escapeHtml(item.text)}</li>`)
                      .join('')}</ul>`
                  : `<p style="font-size:8.5px;color:#475569;">Avanza satisfactoriamente en los procesos pedagógicos propuestos para esta dimensión durante el ${escapeHtml(data.period.name)}.</p>`
              }
              ${
                opts.showTeacherComments !== false && comments.length > 0
                  ? `<p style="margin-top:5px;font-size:8.2px;color:#334155;font-style:italic;"><strong>Observación:</strong> ${escapeHtml(comments.join(' · '))}</p>`
                  : ''
              }
            </div>`;
        })
        .join('');

      bodySection = `
        <div class="section-title">Valoración Cualitativa por Dimensiones del Desarrollo</div>
        <div class="preschool-grid">${cards}</div>
        ${
          showAbs
            ? `<div class="legal-box" style="margin-top:8px;"><strong>Asistencia en el periodo:</strong> ${st.totalAbsences} inasistencia(s) registrada(s).</div>`
            : ''
        }`;
    } else if (spec.layoutCode === 'boletin_historico_periodos') {
      // VARIANTE C: HISTÓRICO ACUMULADO P1..Pn + BARRAS 5D
      const pNums =
        history && history.periodNumbers.length > 0
          ? history.periodNumbers
          : [1, 2, 3, 4].filter((n) => n <= Math.max(data.period.periodNumber, 4));
      const maxScale = Math.max(0.1, data.scale.maxScore);
      const colSpan = 4 + pNums.length + (showAbs ? 1 : 0);

      const rowsHtml = st.areas
        .map((area) => {
          const areaRow = showAreaAvg
            ? `<tr class="area-row">
                <td colspan="${colSpan - 2}">${escapeHtml(area.areaName)}</td>
                <td class="center" colspan="2">Prom. Área: ${formatScore(area.areaAverage, data.scale.decimalPlaces)}</td>
              </tr>`
            : '';

          const subRows = area.subjects
            .map((sub) => {
              const histMap = history?.scoresByKey[`${st.enrollmentId}::${sub.subjectCode}`] ?? {};
              const pct =
                sub.finalPeriodScore !== null
                  ? Math.max(0, Math.min(100, Math.round((sub.finalPeriodScore / maxScale) * 100)))
                  : 0;
              const barColor = sanitizeHexColor(sub.performanceColorHex, '#1E3A8A');
              const pCells = pNums
                .map((pn) => {
                  const val =
                    pn === data.period.periodNumber ? sub.finalPeriodScore : (histMap[pn] ?? null);
                  return `<td class="center" style="${pn === data.period.periodNumber ? 'font-weight:800;background:#eff6ff;' : ''}">${formatScore(val, data.scale.decimalPlaces)}</td>`;
                })
                .join('');
              const badge = sub.performanceLabel
                ? `<span class="perf-badge" style="background:${barColor}">${escapeHtml(sub.performanceLabel)}</span>`
                : '—';

              const indRow =
                showInd && (sub.indicators.length > 0 || (opts.showTeacherComments !== false && sub.teacherComments))
                  ? `<tr class="indicator-row"><td colspan="${colSpan}">
                      ${sub.indicators.map((ind) => `<div><strong>${escapeHtml(ind.code)}:</strong> ${escapeHtml(ind.description)}</div>`).join('')}
                      ${opts.showTeacherComments !== false && sub.teacherComments ? `<div style="margin-top:2px;font-style:italic;"><strong>Observación:</strong> ${escapeHtml(sub.teacherComments)}</div>` : ''}
                    </td></tr>`
                  : '';

              return `
                <tr>
                  <td><strong>${escapeHtml(sub.subjectName)}</strong>${sub.teacherName ? `<div style="font-size:7.6px;color:#64748b;">${escapeHtml(sub.teacherName)}</div>` : ''}</td>
                  <td class="center">${sub.weeklyHours}</td>
                  ${pCells}
                  <td class="center">
                    <span class="score-bar-track"><span class="score-bar-fill" style="width:${pct}%;background:${barColor};"></span></span>
                  </td>
                  <td class="center">${badge}</td>
                  ${showAbs ? `<td class="center">${sub.absencesCount}</td>` : ''}
                </tr>${indRow}`;
            })
            .join('');

          return `${areaRow}${subRows}`;
        })
        .join('');

      bodySection = `
        <div class="kpi-strip">
          <div class="kpi-box"><div class="kpi-box-label">Promedio Periodo</div><div class="kpi-box-value">${formatScore(st.averageScore, data.scale.decimalPlaces)}</div></div>
          <div class="kpi-box"><div class="kpi-box-label">Puesto Grupo</div><div class="kpi-box-value">${showRank && st.groupRank ? `${st.groupRank} / ${st.groupSize}` : '—'}</div></div>
          <div class="kpi-box"><div class="kpi-box-label">Aprobadas / Perdidas</div><div class="kpi-box-value">${st.passedSubjectsCount} / ${st.failedSubjectsCount}</div></div>
          <div class="kpi-box"><div class="kpi-box-label">Fallas Totales</div><div class="kpi-box-value">${showAbs ? st.totalAbsences : '—'}</div></div>
        </div>
        <table class="doc-table">
          <thead>
            <tr>
              <th>Asignatura / Docente</th>
              <th class="center">IH</th>
              ${pNums.map((n) => `<th class="center">P${n}</th>`).join('')}
              <th class="center">Progreso</th>
              <th class="center">Desempeño</th>
              ${showAbs ? '<th class="center">Fallas</th>' : ''}
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    } else {
      // VARIANTE A (CLÁSICO ÁREAS Y LOGROS) Y VARIANTE B (COMPACTO 1 HOJA)
      const isCompact = spec.layoutCode === 'boletin_compacto_1p';
      const colSpan = 3 + (showNumeric ? 2 : 0) + (showAbs ? 1 : 0);

      const rowsHtml = st.areas
        .map((area) => {
          const areaRow = showAreaAvg
            ? `<tr class="area-row">
                <td colspan="${Math.max(1, colSpan - 2)}">${escapeHtml(area.areaName)}</td>
                <td class="center" colspan="2">${showNumeric ? `Promedio Área: ${formatScore(area.areaAverage, data.scale.decimalPlaces)}` : ''}</td>
              </tr>`
            : '';

          const subRows = area.subjects
            .map((sub) => {
              const badge = sub.performanceLabel
                ? `<span class="perf-badge" style="background:${sanitizeHexColor(sub.performanceColorHex, '#1E3A8A')}">${escapeHtml(sub.performanceLabel)}</span>`
                : '—';
              const indRow =
                showInd &&
                (sub.indicators.length > 0 || (opts.showTeacherComments !== false && sub.teacherComments))
                  ? `<tr class="indicator-row"><td colspan="${colSpan}">
                      ${sub.indicators.map((ind) => `<div><strong>${escapeHtml(ind.code)}:</strong> ${escapeHtml(ind.description)}</div>`).join('')}
                      ${opts.showTeacherComments !== false && sub.teacherComments ? `<div style="margin-top:2px;font-style:italic;"><strong>Observación docente:</strong> ${escapeHtml(sub.teacherComments)}</div>` : ''}
                    </td></tr>`
                  : '';

              return `
                <tr>
                  <td><strong>${escapeHtml(sub.subjectName)}</strong>${!isCompact && sub.teacherName ? `<div style="font-size:7.8px;color:#64748b;">Docente: ${escapeHtml(sub.teacherName)}</div>` : ''}</td>
                  <td class="center">${sub.weeklyHours}</td>
                  ${showNumeric ? `<td class="center">${formatScore(sub.numericScore, data.scale.decimalPlaces)}${sub.recoveryScore !== null ? `<div style="font-size:7.4px;color:#0f766e;">Niv: ${formatScore(sub.recoveryScore, data.scale.decimalPlaces)}</div>` : ''}</td>` : ''}
                  ${showNumeric ? `<td class="center"><strong>${formatScore(sub.finalPeriodScore, data.scale.decimalPlaces)}</strong></td>` : ''}
                  <td class="center">${badge}</td>
                  ${showAbs ? `<td class="center">${sub.absencesCount}</td>` : ''}
                </tr>${indRow}`;
            })
            .join('');
          return `${areaRow}${subRows}`;
        })
        .join('');

      bodySection = `
        <div class="kpi-strip" style="${isCompact ? 'margin:6px 0;gap:6px;' : ''}">
          <div class="kpi-box"><div class="kpi-box-label">Promedio General</div><div class="kpi-box-value">${formatScore(st.averageScore, data.scale.decimalPlaces)}</div></div>
          <div class="kpi-box"><div class="kpi-box-label">Puesto en Grupo</div><div class="kpi-box-value">${showRank && st.groupRank ? `${st.groupRank} / ${st.groupSize}` : '—'}</div></div>
          <div class="kpi-box"><div class="kpi-box-label">Asignaturas Aprob. / Repr.</div><div class="kpi-box-value">${st.passedSubjectsCount} / ${st.failedSubjectsCount}</div></div>
          <div class="kpi-box"><div class="kpi-box-label">Inasistencias</div><div class="kpi-box-value">${showAbs ? st.totalAbsences : '—'}</div></div>
        </div>
        <table class="doc-table${isCompact ? ' compact-table' : ''}">
          <thead>
            <tr>
              <th>Área / Asignatura</th>
              <th class="center">IH</th>
              ${showNumeric ? '<th class="center">Nota</th><th class="center">Def.</th>' : ''}
              <th class="center">Desempeño</th>
              ${showAbs ? '<th class="center">Fallas</th>' : ''}
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    }

    const scaleHtml =
      opts.showScaleLegend !== false
        ? `<div class="scale-legend"><strong>Escala 5D (${escapeHtml(data.scale.name)} · Aprueba ≥ ${formatScore(data.scale.passingScore, data.scale.decimalPlaces)}):</strong> ${data.scale.levels
            .map(
              (l) =>
                `<span class="scale-legend-item"><span class="scale-dot" style="background:${sanitizeHexColor(l.badgeColorHex, '#1E3A8A')}"></span><strong>${escapeHtml(l.label)}</strong> (${formatScore(l.minScore, data.scale.decimalPlaces)}–${formatScore(l.maxScore, data.scale.decimalPlaces)})</span>`,
            )
            .join('')}</div>`
        : '';

    const obsBoxHtml =
      opts.showHomeroomObservationBox !== false || data.observations
        ? `<div class="observation-box">
            <div class="observation-box-title">Observaciones de Dirección de Grupo / Recomendaciones</div>
            <div style="font-size:8.8px;color:#334155;">${data.observations ? escapeHtml(data.observations) : '&nbsp;'}</div>
          </div>`
        : '';

    return `
      <article class="doc-page">
        ${headerHtml}
        ${studentInfoHtml}
        ${bodySection}
        ${scaleHtml}
        ${obsBoxHtml}
        ${data.showSignatures ? renderModularSignaturesHtml(spec) : ''}
        ${renderModularFooterHtml(branding, spec, stamp)}
      </article>`;
  });

  return wrapModularHtmlDocument(
    branding,
    spec,
    `${DOCUMENT_KIND_LABELS.BOLETIN_PERIODO} — ${data.period.name}`,
    pages.join('\n'),
  );
}

// =============================================================================
// 2. INFORME FINAL ANUAL (2 VARIANTES + CUSTOM MUSTACHE)
// =============================================================================

export function buildModularAnnualReportCardHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  data: AnnualReportCardTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupShort = formatAcademicGroupShortLabel(data.group);
  const opts = spec.contentOptions;
  const showRank = opts.showStudentRanking !== false;
  const showAbs = opts.showAbsences !== false;

  const promoLabel = (status: AnnualReportCardTemplateData['students'][number]['promotionStatus']) => {
    switch (status) {
      case 'PROMOVIBLE':
        return { text: 'PROMOVIDO(A)', cls: 'status-pass' };
      case 'EN_RIESGO_NIVELACION':
        return { text: 'PENDIENTE / NIVELACIÓN', cls: 'status-warn' };
      case 'NO_PROMOVIBLE':
        return { text: 'NO PROMOVIDO(A)', cls: 'status-fail' };
      default:
        return { text: 'SIN DEFINITIVAS COMPLETAS', cls: 'status-warn' };
    }
  };

  const pages = data.students.map((st) => {
    const headerHtml = renderModularHeaderHtml(
      branding,
      spec,
      'INFORME FINAL ANUAL 5D',
      `${data.academicYear.name} · ${data.gradeLevel.name} ${groupShort}`,
    );

    const promo = promoLabel(st.promotionStatus);

    if (spec.renderEngine === 'CUSTOM_MUSTACHE_SAFE' && spec.customHtmlTemplate) {
      const ctx: Record<string, unknown> = {
        colegio: branding.officialName,
        anio: data.academicYear.name,
        sede: data.campus.name,
        jornada: data.shift.name,
        grado: data.gradeLevel.name,
        grupo: groupShort,
        estudiante: st.student.fullName,
        documento: `${st.student.documentType} ${st.student.documentNumber}`,
        promedio: formatScore(st.generalAverage, data.scale.decimalPlaces),
        puesto: st.groupRank ? `${st.groupRank} / ${st.groupSize}` : '—',
        areasReprobadas: st.failedAreasCount,
        conceptoPromocion: promo.text,
        areas: st.areas.map((a) => ({
          nombre: a.areaName,
          nota: formatScore(a.areaScore, data.scale.decimalPlaces),
          aprobada: a.areaPassed ? 'Aprobada' : 'Reprobada',
        })),
      };
      return `<article class="doc-page">${headerHtml}${renderSafeMustacheHtml(spec.customHtmlTemplate, ctx)}${renderModularSignaturesHtml(spec)}${renderModularFooterHtml(branding, spec, stamp)}</article>`;
    }

    const infoGrid = `
      <div class="info-grid">
        <div class="info-cell span-2"><span class="info-label">Estudiante</span><span class="info-value">${escapeHtml(st.student.fullName)}</span></div>
        <div class="info-cell"><span class="info-label">Documento</span><span class="info-value mono">${escapeHtml(st.student.documentType)} ${escapeHtml(st.student.documentNumber)}</span></div>
        <div class="info-cell"><span class="info-label">Matrícula</span><span class="info-value mono">${escapeHtml(st.enrollmentCode)}</span></div>
        <div class="info-cell"><span class="info-label">Sede / Jornada</span><span class="info-value">${escapeHtml(data.campus.name)} · ${escapeHtml(data.shift.name)}</span></div>
        <div class="info-cell"><span class="info-label">Grado / Grupo</span><span class="info-value">${escapeHtml(data.gradeLevel.name)} — ${escapeHtml(groupShort)}</span></div>
        <div class="info-cell"><span class="info-label">Promedio Anual</span><span class="info-value">${formatScore(st.generalAverage, data.scale.decimalPlaces)}</span></div>
        <div class="info-cell"><span class="info-label">Puesto / Áreas Repr.</span><span class="info-value">${showRank && st.groupRank ? `${st.groupRank}/${st.groupSize}` : '—'} · ${st.failedAreasCount} área(s)</span></div>
      </div>`;

    let mainTable = '';
    if (spec.layoutCode === 'anual_resumen_ejecutivo') {
      const areaRows = st.areas
        .map(
          (a) => `
          <tr>
            <td><strong>${escapeHtml(a.areaName)}</strong><div style="font-size:8px;color:#64748b;">${a.subjects.map((s) => `${escapeHtml(s.subjectName)} (${formatScore(s.finalScore, data.scale.decimalPlaces)})`).join(' · ')}</div></td>
            <td class="center"><strong>${formatScore(a.areaScore, data.scale.decimalPlaces)}</strong></td>
            <td class="center"><span class="status-pill ${a.areaPassed === true ? 'status-pass' : a.areaPassed === false ? 'status-fail' : 'status-warn'}">${a.areaPassed === true ? 'APROBADA' : a.areaPassed === false ? 'REPROBADA' : 'PENDIENTE'}</span></td>
          </tr>`,
        )
        .join('');

      mainTable = `
        <div class="promo-verdict-banner">
          <div>
            <div style="font-size:8.5px;font-weight:700;text-transform:uppercase;color:#64748b;">Dictamen Oficial de Cierre de Año Lectivo ${data.academicYear.yearCode}</div>
            <div style="font-size:13px;font-weight:800;color:var(--brand-primary);margin-top:2px;">${escapeHtml(promo.text)}</div>
          </div>
          <span class="status-pill ${promo.cls}" style="font-size:9.5px;padding:4px 12px;">${escapeHtml(promo.text)}</span>
        </div>
        <table class="doc-table">
          <thead><tr><th>Área Académica y Asignaturas</th><th class="center">Definitiva Área</th><th class="center">Estado</th></tr></thead>
          <tbody>${areaRows}</tbody>
        </table>`;
    } else {
      const rows = st.areas
        .map((a) => {
          const areaHead = `<tr class="area-row"><td colspan="${data.periods.length + (showAbs ? 5 : 4)}">${escapeHtml(a.areaName)}</td><td class="center">${formatScore(a.areaScore, data.scale.decimalPlaces)}</td></tr>`;
          const subRows = a.subjects
            .map((s) => {
              const badge = s.performanceLabel
                ? `<span class="perf-badge" style="background:${sanitizeHexColor(s.performanceColorHex, '#1E3A8A')}">${escapeHtml(s.performanceLabel)}</span>`
                : '—';
              return `
                <tr>
                  <td>${escapeHtml(s.subjectName)}</td>
                  <td class="center">${s.weeklyHours}</td>
                  ${data.periods.map((_, idx) => `<td class="center">${formatScore(s.periodScores[idx] ?? null, data.scale.decimalPlaces)}</td>`).join('')}
                  <td class="center">${formatScore(s.yearEndRecovery, data.scale.decimalPlaces)}</td>
                  <td class="center"><strong>${formatScore(s.finalScore, data.scale.decimalPlaces)}</strong></td>
                  <td class="center">${badge}</td>
                  ${showAbs ? `<td class="center">${s.absencesCount}</td>` : ''}
                </tr>`;
            })
            .join('');
          return `${areaHead}${subRows}`;
        })
        .join('');

      mainTable = `
        <div class="promo-verdict-banner">
          <div><strong>Concepto de Promoción:</strong> <span class="status-pill ${promo.cls}">${escapeHtml(promo.text)}</span></div>
          <div style="font-size:8.6px;color:#475569;">Máximo áreas reprobadas para promover: <strong>${data.scale.maxFailedAreasToPromote}</strong> · Reprobadas: <strong>${st.failedAreasCount}</strong></div>
        </div>
        <table class="doc-table compact-table">
          <thead>
            <tr>
              <th>Área / Asignatura</th>
              <th class="center">IH</th>
              ${data.periods.map((p) => `<th class="center">P${p.periodNumber}</th>`).join('')}
              <th class="center">Niv.</th>
              <th class="center">Def.</th>
              <th class="center">Desempeño</th>
              ${showAbs ? '<th class="center">Fallas</th>' : ''}
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>`;
    }

    return `
      <article class="doc-page">
        ${headerHtml}
        ${infoGrid}
        ${mainTable}
        ${data.observations ? `<div class="legal-box"><strong>Observaciones:</strong> ${escapeHtml(data.observations)}</div>` : ''}
        ${data.showSignatures ? renderModularSignaturesHtml(spec) : ''}
        ${renderModularFooterHtml(branding, spec, stamp)}
      </article>`;
  });

  return wrapModularHtmlDocument(
    branding,
    spec,
    `${DOCUMENT_KIND_LABELS.BOLETIN_ANUAL} — ${data.academicYear.name}`,
    pages.join('\n'),
  );
}

// =============================================================================
// 3. FICHA DE MATRÍCULA (2 VARIANTES + CUSTOM MUSTACHE)
// =============================================================================

const DEFAULT_COMMITMENT_CLAUSE =
  'Como padre de familia, madre o acudiente legal y estudiante de {{colegio}}, declaramos que la información suministrada en esta ficha de matrícula para el año lectivo {{anio}} es veraz y autorizamos su tratamiento conforme a la Ley 1581 de 2012 (Habeas Data). Así mismo, conocemos y aceptamos el Proyecto Educativo Institucional (PEI), el Sistema Institucional de Evaluación de Estudiantes (SIEE) y el Manual de Convivencia Escolar vigentes.';

export function buildModularEnrollmentSheetHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  data: EnrollmentSheetTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupShort = formatAcademicGroupShortLabel(data.group);
  const yesNo = (v: boolean) => (v ? 'Sí' : 'No');
  const headerHtml = renderModularHeaderHtml(
    branding,
    spec,
    spec.layoutCode === 'ficha_contrato_compromiso'
      ? 'FICHA Y COMPROMISO DE MATRÍCULA'
      : 'FICHA OFICIAL DE MATRÍCULA',
    `${data.enrollmentCode} · ${data.academicYear.name}`,
  );

  if (spec.renderEngine === 'CUSTOM_MUSTACHE_SAFE' && spec.customHtmlTemplate) {
    const ctx: Record<string, unknown> = {
      colegio: branding.officialName,
      codigoMatricula: data.enrollmentCode,
      estado: data.status,
      anio: data.academicYear.name,
      sede: data.campus.name,
      jornada: data.shift.name,
      grado: data.gradeLevel.name,
      grupo: groupShort,
      estudiante: data.student.fullName,
      documento: `${data.student.documentType} ${data.student.documentNumber}`,
      acudiente: data.primaryGuardian?.fullName || 'No registrado',
      telefonoAcudiente: data.primaryGuardian?.phone || '—',
      observaciones: data.observations || '',
    };
    const body = `<article class="doc-page">${headerHtml}${renderSafeMustacheHtml(spec.customHtmlTemplate, ctx)}${renderModularSignaturesHtml(spec)}${renderModularFooterHtml(branding, spec, stamp)}</article>`;
    return wrapModularHtmlDocument(branding, spec, `Ficha de Matrícula — ${data.student.fullName}`, body);
  }

  const clauseHtml =
    spec.layoutCode === 'ficha_contrato_compromiso'
      ? `<div class="section-title">Compromiso y Aceptación Institucional</div>
         <div class="contract-box">${renderSafeEditableParagraphs(
           spec.contentOptions.commitmentClauseText || DEFAULT_COMMITMENT_CLAUSE,
           {
             colegio: branding.officialName,
             anio: data.academicYear.name,
             estudiante: data.student.fullName,
             documento: `${data.student.documentType} ${data.student.documentNumber}`,
             grado: data.gradeLevel.name,
             grupo: groupShort,
             sede: data.campus.name,
             jornada: data.shift.name,
             acudiente: data.primaryGuardian?.fullName || 'El acudiente',
           },
         )}</div>`
      : `<div class="legal-box"><strong>Declaración Habeas Data (Ley 1581 de 2012):</strong> La información consignada en esta ficha se utiliza exclusivamente para gestión académica, convivencia, reportes oficiales SIMAT/SIMPADE y comunicación institucional de ${escapeHtml(branding.officialName)}.</div>`;

  const bodyHtml = `
    <article class="doc-page">
      ${headerHtml}
      <div class="section-title">1. Datos de la Matrícula y Ubicación Académica</div>
      <div class="info-grid">
        <div class="info-cell"><span class="info-label">Código Matrícula</span><span class="info-value mono">${escapeHtml(data.enrollmentCode)}</span></div>
        <div class="info-cell"><span class="info-label">Estado</span><span class="info-value">${escapeHtml(data.status)}</span></div>
        <div class="info-cell"><span class="info-label">Año Lectivo</span><span class="info-value">${escapeHtml(data.academicYear.name)}</span></div>
        <div class="info-cell"><span class="info-label">Fecha Registro</span><span class="info-value">${escapeHtml(formatDateEs(data.enrolledAt))}</span></div>
        <div class="info-cell"><span class="info-label">Sede Educativa</span><span class="info-value">${escapeHtml(data.campus.name)}</span></div>
        <div class="info-cell"><span class="info-label">Jornada</span><span class="info-value">${escapeHtml(data.shift.name)}</span></div>
        <div class="info-cell"><span class="info-label">Grado / Grupo</span><span class="info-value">${escapeHtml(data.gradeLevel.name)} — ${escapeHtml(groupShort)}</span></div>
        <div class="info-cell"><span class="info-label">Director(a) de Grupo</span><span class="info-value">${escapeHtml(data.group.homeroomTeacherName || 'Por asignar')}</span></div>
      </div>

      <div class="section-title">2. Identificación Integral del Estudiante (SIMAT / Decreto 1421)</div>
      <div class="info-grid">
        <div class="info-cell span-2"><span class="info-label">Nombre Completo</span><span class="info-value">${escapeHtml(data.student.fullName)}</span></div>
        <div class="info-cell"><span class="info-label">Documento</span><span class="info-value mono">${escapeHtml(data.student.documentType)} ${escapeHtml(data.student.documentNumber)}</span></div>
        <div class="info-cell"><span class="info-label">Código Interno</span><span class="info-value mono">${escapeHtml(data.student.studentCode)}</span></div>
        <div class="info-cell"><span class="info-label">Nacimiento / Sexo</span><span class="info-value">${escapeHtml(formatDateEs(data.student.birthDate))} · ${escapeHtml(data.student.biologicalSex)}</span></div>
        <div class="info-cell"><span class="info-label">EPS / RH</span><span class="info-value">${escapeHtml(data.student.epsName || '—')} · ${escapeHtml(data.student.bloodType || '—')}</span></div>
        <div class="info-cell"><span class="info-label">Estrato / SISBÉN</span><span class="info-value">${data.student.stratum ?? '—'} · ${escapeHtml(data.student.sisbenGroup || '—')}</span></div>
        <div class="info-cell"><span class="info-label">Zona / Dirección</span><span class="info-value">${escapeHtml([data.student.residenceZone, data.student.residenceAddress].filter(Boolean).join(' · ') || '—')}</span></div>
        <div class="info-cell"><span class="info-label">Repitente / Extraedad</span><span class="info-value">${yesNo(data.isRepeating)} / ${yesNo(data.isOverAge)}</span></div>
        <div class="info-cell"><span class="info-label">PAE / Transporte</span><span class="info-value">${yesNo(data.receivesPae)} / ${yesNo(data.usesSchoolTransport)}</span></div>
        <div class="info-cell"><span class="info-label">Discapacidad / PIAR</span><span class="info-value">${escapeHtml(data.student.disabilityType || 'Ninguna')} · PIAR: ${yesNo(data.student.hasPiar)}</span></div>
        <div class="info-cell"><span class="info-label">Institución Anterior</span><span class="info-value">${escapeHtml(data.previousInstitution || '—')}</span></div>
      </div>

      <div class="section-title">3. Acudiente Principal y Familia</div>
      ${
        data.primaryGuardian
          ? `<div class="info-grid cols-3">
              <div class="info-cell span-2"><span class="info-label">Nombre Completo</span><span class="info-value">${escapeHtml(data.primaryGuardian.fullName)}</span></div>
              <div class="info-cell"><span class="info-label">Documento / Parentesco</span><span class="info-value mono">${escapeHtml(data.primaryGuardian.documentType)} ${escapeHtml(data.primaryGuardian.documentNumber)} (${escapeHtml(data.primaryGuardian.relationship)})</span></div>
              <div class="info-cell"><span class="info-label">Teléfono</span><span class="info-value">${escapeHtml(data.primaryGuardian.phone || '—')}</span></div>
              <div class="info-cell"><span class="info-label">Correo</span><span class="info-value">${escapeHtml(data.primaryGuardian.email || '—')}</span></div>
              <div class="info-cell"><span class="info-label">Dirección / Ocupación</span><span class="info-value">${escapeHtml([data.primaryGuardian.address, data.primaryGuardian.occupation].filter(Boolean).join(' · ') || '—')}</span></div>
            </div>`
          : `<div class="legal-box">Esta matrícula aún no registra un acudiente principal vinculado.</div>`
      }

      ${
        data.observations
          ? `<div class="section-title">4. Observaciones de la Matrícula</div><div class="legal-box">${escapeHtml(data.observations)}</div>`
          : ''
      }
      ${clauseHtml}
      ${renderModularSignaturesHtml(spec)}
      ${renderModularFooterHtml(branding, spec, stamp)}
    </article>`;

  return wrapModularHtmlDocument(
    branding,
    spec,
    `Ficha Oficial de Matrícula — ${data.student.fullName}`,
    bodyHtml,
  );
}

// =============================================================================
// 4. CERTIFICADOS OFICIALES (ESTUDIO / NOTAS / MATRÍCULA — REDACCIÓN EDITABLE)
// =============================================================================

function defaultCertificateTemplateText(
  kind: CertificateTemplateData['kind'],
  showCity = true,
): string {
  const placeClause = showCity ? 'en {{ciudad}}, el {{fecha}}.' : 'el {{fecha}}.';
  switch (kind) {
    case 'CERTIFICADO_MATRICULA':
      return `Que el(la) estudiante {{estudiante}}, identificado(a) con {{documento}}, se encuentra oficialmente {{estado_certificado}} en esta institución educativa para el año lectivo {{anio}}, en el grado {{grado}} (grupo {{grupo}}), sede {{sede}}, jornada {{jornada}}, bajo el registro de matrícula número {{codigo_matricula}}.\n\nLa presente constancia se expide a solicitud de la parte interesada {{proposito}} ${placeClause}`;
    case 'CERTIFICADO_NOTAS':
      return `Que el(la) estudiante {{estudiante}}, identificado(a) con {{documento}}, cursó el grado {{grado}} (grupo {{grupo}}) durante el año lectivo {{anio}} en la sede {{sede}}, jornada {{jornada}} (estado: {{estado_certificado}}), obteniendo las calificaciones definitivas relacionadas a continuación conforme al Sistema Institucional de Evaluación de Estudiantes (SIEE).\n\nEl presente certificado se expide {{proposito}} ${placeClause}`;
    case 'CERTIFICADO_ESTUDIO':
    default:
      return `Que el(la) estudiante {{estudiante}}, identificado(a) con {{documento}}, se encuentra {{estado_certificado}} en {{colegio}} para el año lectivo {{anio}}, en el grado {{grado}} (grupo {{grupo}}), sede {{sede}}, jornada {{jornada}}, con intensidad horaria acorde al plan de estudios institucional aprobado.\n\nEl presente certificado se expide a solicitud de la parte interesada {{proposito}} ${placeClause}`;
  }
}

export function buildModularCertificateHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  data: CertificateTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupShort = formatAcademicGroupShortLabel(data.group);
  const titleLabel = DOCUMENT_KIND_LABELS[data.kind];
  const city =
    spec.contentOptions.cityExpedition ||
    branding.overrides.cityExpedition ||
    branding.cityName ||
    'Colombia';
  const purposeRaw =
    data.purpose ||
    spec.contentOptions.certificatePurposeDefault ||
    branding.overrides.certificatePurposeDefault ||
    '';
  const purposePhrase = purposeRaw ? `para fines de ${purposeRaw}` : 'para los fines pertinentes';

  const vars: Record<string, string> = {
    colegio: branding.officialName,
    estudiante: data.student.fullName,
    documento: `${data.student.documentType} ${data.student.documentNumber}`,
    codigo_estudiante: data.student.studentCode,
    codigo_matricula: data.enrollmentCode,
    estado_certificado: data.enrollmentCertificateLabel,
    anio: data.academicYear.name,
    grado: data.gradeLevel.name,
    grupo: groupShort,
    sede: data.campus.name,
    jornada: data.shift.name,
    proposito: purposePhrase,
    ciudad: city,
    fecha: formatDateEs(stamp.issuedAt, true),
  };

  const headerHtml = renderModularHeaderHtml(
    branding,
    spec,
    titleLabel,
    `${data.academicYear.name} · ${stamp.verificationCode}`,
  );

  if (spec.renderEngine === 'CUSTOM_MUSTACHE_SAFE' && spec.customHtmlTemplate) {
    const customCtx: Record<string, unknown> = {
      ...vars,
      notas: (data.gradesRows ?? []).map((r) => ({
        area: r.areaName,
        asignatura: r.subjectName,
        ih: r.weeklyHours,
        nota: formatScore(r.finalScore, data.scale?.decimalPlaces ?? 2),
        desempeno: r.performanceLabel || '—',
      })),
    };
    const body = `<article class="doc-page">${headerHtml}${renderSafeMustacheHtml(spec.customHtmlTemplate, customCtx)}${renderModularSignaturesHtml(spec)}${renderModularFooterHtml(branding, spec, stamp)}</article>`;
    return wrapModularHtmlDocument(branding, spec, `${titleLabel} — ${data.student.fullName}`, body);
  }

  const normalizedCertCode = normalizeCertificateLayoutCode(spec.layoutCode);
  const isModern = normalizedCertCode === 'cert_formato_02' || spec.layoutCode.includes('moderno');
  const showCity = spec.contentOptions.showCityOnCertificates !== false;
  const rawBodyText =
    spec.contentOptions.certificateBodyTemplate?.trim() ||
    defaultCertificateTemplateText(data.kind, showCity);
  const bodyParagraphs = renderSafeEditableParagraphs(rawBodyText, vars);

  const gradesTableHtml =
    data.kind === 'CERTIFICADO_NOTAS' && data.gradesRows && data.gradesRows.length > 0
      ? `
      <table class="doc-table" style="margin:12px 0;">
        <thead>
          <tr>
            <th>Área</th>
            <th>Asignatura</th>
            <th class="center">IH</th>
            <th class="center">Definitiva</th>
            <th class="center">Desempeño</th>
          </tr>
        </thead>
        <tbody>
          ${data.gradesRows
            .map(
              (r) => `
              <tr>
                <td>${escapeHtml(r.areaName)}</td>
                <td><strong>${escapeHtml(r.subjectName)}</strong></td>
                <td class="center">${r.weeklyHours}</td>
                <td class="center"><strong>${formatScore(r.finalScore, data.scale?.decimalPlaces ?? 2)}</strong></td>
                <td class="center">${escapeHtml(r.performanceLabel || '—')}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
      : '';

  const modernCardHtml = isModern
    ? `
    <div class="info-grid" style="margin:10px 0;">
      <div class="info-cell span-2"><span class="info-label">Estudiante</span><span class="info-value">${escapeHtml(data.student.fullName)}</span></div>
      <div class="info-cell"><span class="info-label">Documento</span><span class="info-value mono">${escapeHtml(data.student.documentType)} ${escapeHtml(data.student.documentNumber)}</span></div>
      <div class="info-cell"><span class="info-label">Estado Oficial</span><span class="info-value">${escapeHtml(data.enrollmentCertificateLabel)}</span></div>
      <div class="info-cell"><span class="info-label">Año Lectivo</span><span class="info-value">${escapeHtml(data.academicYear.name)}</span></div>
      <div class="info-cell"><span class="info-label">Grado / Grupo</span><span class="info-value">${escapeHtml(data.gradeLevel.name)} — ${escapeHtml(groupShort)}</span></div>
      <div class="info-cell"><span class="info-label">Sede / Jornada</span><span class="info-value">${escapeHtml(data.campus.name)} · ${escapeHtml(data.shift.name)}</span></div>
      <div class="info-cell"><span class="info-label">Registro Matrícula</span><span class="info-value mono">${escapeHtml(data.enrollmentCode)}</span></div>
    </div>`
    : '';

  const innerContent = `
    ${headerHtml}
    <div class="certificate-banner">
      <div class="certificate-kicker">La Rectoría y Secretaría Académica de ${escapeHtml(branding.officialName)}</div>
      <div class="certificate-title">${escapeHtml(titleLabel)}</div>
    </div>
    ${modernCardHtml}
    <div class="certificate-body">
      <p style="text-align:center;font-weight:800;letter-spacing:1.2px;margin-bottom:10px;">HACEN CONSTAR:</p>
      ${bodyParagraphs}
    </div>
    ${gradesTableHtml}
    ${data.observations ? `<div class="legal-box"><strong>Observaciones:</strong> ${escapeHtml(data.observations)}</div>` : ''}
    ${renderModularSignaturesHtml(spec)}
    ${renderModularFooterHtml(branding, spec, stamp)}
  `;

  const wrappedPage = isModern
    ? `<article class="doc-page">${innerContent}</article>`
    : `<article class="doc-page"><div class="solemn-frame">${innerContent}</div></article>`;

  return wrapModularHtmlDocument(
    branding,
    spec,
    `${titleLabel} — ${data.student.fullName}`,
    wrappedPage,
  );
}

export interface EditableCertificateRenderItem {
  titleLabel: string;
  badgeSub: string;
  htmlTemplate: string;
  context: Record<string, unknown>;
  spec: ModularDocumentSpec;
  stamp: VerificationStampContext;
  showDoubleBorder: boolean;
  showApprovalDecreeBlock: boolean;
  showDecree2150Note: boolean;
  decree2150NoteText: string;
  printLayout?: Partial<CertificatePrintLayoutSettings>;
}

export function renderEditableCertificatePageHtml(
  branding: DocumentBrandingContext,
  item: EditableCertificateRenderItem,
): string {
  const pl: CertificatePrintLayoutSettings = {
    ...DEFAULT_CERTIFICATE_PRINT_LAYOUT,
    ...(item.printLayout ?? {}),
  };
  const framePadX = Math.round(pl.framePaddingPx + 6);
  const inlineVars = [
    `--cert-font-size:${pl.fontSizePx}px`,
    `--cert-line-height:${pl.lineHeight}`,
    `--cert-paragraph-gap:${pl.paragraphGapPx}px`,
    `--cert-cell-pad-y:${pl.tableCellPaddingY}px`,
    `--cert-sig-top-gap:${pl.signatureTopGapPx}px`,
    `--cert-frame-pad-y:${pl.framePaddingPx}px`,
    `--cert-frame-pad-x:${framePadX}px`,
  ].join(';');

  const anchorClass = pl.fitToOnePage && pl.signatureAnchor === 'BOTTOM' ? ' cert-anchor-bottom' : '';
  const dataAttrs = `data-fit-one-page="${pl.fitToOnePage ? '1' : '0'}" data-manual-scale="${pl.scalePct}" data-signature-anchor="${pl.signatureAnchor}" style="${inlineVars}"`;

  const headerHtml = renderModularHeaderHtml(
    branding,
    item.spec,
    item.titleLabel,
    item.badgeSub,
  );
  const decreeHtml =
    item.showApprovalDecreeBlock && branding.approvalResolution
      ? `<div class="cert-decree-bar">${escapeHtml(branding.approvalResolution)}</div>`
      : '';
  const bodyContentHtml = renderSafeMustacheHtml(item.htmlTemplate, item.context);
  const signaturesHtml = renderModularSignaturesHtml(item.spec);
  const decree2150Html =
    item.showDecree2150Note && item.spec.signaturesEnabled && item.spec.signatures.length > 0 && item.decree2150NoteText.trim()
      ? `<div class="cert-decree-2150-note">${escapeHtml(item.decree2150NoteText.trim())}</div>`
      : '';
  const footerHtml = renderModularFooterHtml(branding, item.spec, item.stamp);
  const fallbackIssuerHtml =
    !footerHtml && item.stamp.issuedByName?.trim()
      ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid #cbd5e1;font-size:8.5px;color:#475569;">Expedido por: <strong>${escapeHtml(item.stamp.issuedByName.trim())}</strong></div>`
      : '';

  const inner = `
    ${headerHtml}
    ${decreeHtml}
    <div class="cert-body-wrap">
      ${bodyContentHtml}
    </div>
    <div class="cert-bottom-sticky">
      ${signaturesHtml}
      ${decree2150Html}
      ${footerHtml || fallbackIssuerHtml}
    </div>
  `;

  return item.showDoubleBorder
    ? `<article class="doc-page cert-editable-page${anchorClass}" ${dataAttrs}><div class="cert-double-frame">${inner}</div></article>`
    : `<article class="doc-page cert-editable-page${anchorClass}" ${dataAttrs}>${inner}</article>`;
}

export function composeEditableCertificatesDocumentHtml(
  branding: DocumentBrandingContext,
  primarySpec: ModularDocumentSpec,
  documentTitle: string,
  items: EditableCertificateRenderItem[],
): string {
  const pagesHtml = items.map((item) => renderEditableCertificatePageHtml(branding, item)).join('\n');
  return wrapModularHtmlDocument(branding, primarySpec, documentTitle, pagesHtml);
}

// =============================================================================
// 5. PLANILLAS Y LISTAS (ESTÁNDAR / COMPACTA + CUSTOM MUSTACHE)
// =============================================================================

export function buildModularGradesRosterHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  data: GradesRosterTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupShort = formatAcademicGroupShortLabel(data.group);
  const isCompact = spec.layoutCode === 'planilla_notas_compacta';
  const headerHtml = renderModularHeaderHtml(
    branding,
    spec,
    'PLANILLA DE CALIFICACIONES 5D',
    `${data.gradeLevel.name} ${groupShort} · ${data.subject.name}`,
  );

  const blankRows = Array.from({ length: data.includeBlankRows }, (_, i) => {
    const idx = data.rows.length + i + 1;
    return `<tr>
      <td class="center">${idx}</td>
      <td></td>
      <td></td>
      ${data.activities.map(() => '<td class="roster-blank-cell"></td>').join('')}
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
      <td class="roster-blank-cell"></td>
    </tr>`;
  }).join('');

  const bodyHtml = `
    <article class="doc-page">
      ${headerHtml}
      <div class="info-grid">
        <div class="info-cell"><span class="info-label">Año / Periodo</span><span class="info-value">${escapeHtml(data.academicYear.name)} · ${escapeHtml(data.period.name)}</span></div>
        <div class="info-cell"><span class="info-label">Sede / Jornada</span><span class="info-value">${escapeHtml(data.campus.name)} · ${escapeHtml(data.shift.name)}</span></div>
        <div class="info-cell"><span class="info-label">Grado / Grupo</span><span class="info-value">${escapeHtml(data.gradeLevel.name)} — ${escapeHtml(groupShort)}</span></div>
        <div class="info-cell"><span class="info-label">Asignatura / Docente</span><span class="info-value">${escapeHtml(data.subject.name)} · ${escapeHtml(data.teacherName || 'Sin asignar')}</span></div>
      </div>
      <table class="doc-table${isCompact ? ' compact-table' : ''}">
        <thead>
          <tr>
            <th class="center">#</th>
            <th>Documento</th>
            <th>Estudiante</th>
            ${data.activities.map((a) => `<th class="center">${escapeHtml(a.title.slice(0, 14))} (${a.weightPct}%)</th>`).join('')}
            <th class="center">Nota</th>
            <th class="center">Niv.</th>
            <th class="center">Def.</th>
            <th class="center">Des.</th>
            <th class="center">Fallas</th>
          </tr>
        </thead>
        <tbody>
          ${data.rows
            .map(
              (r) => `
              <tr>
                <td class="center">${r.index}</td>
                <td class="mono">${escapeHtml(r.documentNumber)}</td>
                <td><strong>${escapeHtml(r.fullName)}</strong></td>
                ${data.activities.map((a) => `<td class="center">${formatScore(r.activityScores[a.id], data.scale.decimalPlaces)}</td>`).join('')}
                <td class="center">${formatScore(r.numericScore, data.scale.decimalPlaces)}</td>
                <td class="center">${formatScore(r.recoveryScore, data.scale.decimalPlaces)}</td>
                <td class="center"><strong>${formatScore(r.finalPeriodScore, data.scale.decimalPlaces)}</strong></td>
                <td class="center">${escapeHtml(r.performanceCode || '—')}</td>
                <td class="center">${r.absencesCount}</td>
              </tr>`,
            )
            .join('')}
          ${blankRows}
        </tbody>
      </table>
      ${renderModularSignaturesHtml(spec)}
      ${renderModularFooterHtml(branding, spec, stamp)}
    </article>`;

  return wrapModularHtmlDocument(
    branding,
    spec,
    `Planilla de Calificaciones — ${data.subject.name}`,
    bodyHtml,
  );
}

export function buildModularAttendanceRosterHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  data: AttendanceRosterTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupShort = formatAcademicGroupShortLabel(data.group);
  const isCompact = spec.layoutCode === 'planilla_asistencia_compacta';
  const blankCols = isCompact ? 18 : 12;
  const headerHtml = renderModularHeaderHtml(
    branding,
    spec,
    'PLANILLA DE ASISTENCIA',
    `${data.gradeLevel.name} ${groupShort} · ${data.period.name}`,
  );

  const bodyHtml = `
    <article class="doc-page">
      ${headerHtml}
      <div class="info-grid">
        <div class="info-cell"><span class="info-label">Año / Periodo</span><span class="info-value">${escapeHtml(data.academicYear.name)} · ${escapeHtml(data.period.name)}</span></div>
        <div class="info-cell"><span class="info-label">Sede / Jornada</span><span class="info-value">${escapeHtml(data.campus.name)} · ${escapeHtml(data.shift.name)}</span></div>
        <div class="info-cell"><span class="info-label">Grado / Grupo</span><span class="info-value">${escapeHtml(data.gradeLevel.name)} — ${escapeHtml(groupShort)}</span></div>
        <div class="info-cell"><span class="info-label">Contexto / Responsable</span><span class="info-value">${escapeHtml(data.subjectName || 'Asistencia Diaria')} · ${escapeHtml(data.teacherName || data.group.homeroomTeacherName || '—')}</span></div>
      </div>
      <table class="doc-table${isCompact ? ' compact-table' : ''}">
        <thead>
          <tr>
            <th class="center">#</th>
            <th>Estudiante</th>
            <th class="center">P</th>
            <th class="center">F</th>
            <th class="center">T</th>
            <th class="center">E</th>
            ${Array.from({ length: blankCols }, (_, i) => `<th class="center">${i + 1}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${data.rows
            .map(
              (r) => `
              <tr>
                <td class="center">${r.index}</td>
                <td><strong>${escapeHtml(r.fullName)}</strong></td>
                <td class="center">${r.presentCount}</td>
                <td class="center">${r.absentCount}</td>
                <td class="center">${r.lateCount}</td>
                <td class="center">${r.excusedCount}</td>
                ${Array.from({ length: blankCols }, () => '<td class="roster-blank-cell"></td>').join('')}
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
      ${renderModularSignaturesHtml(spec)}
      ${renderModularFooterHtml(branding, spec, stamp)}
    </article>`;

  return wrapModularHtmlDocument(
    branding,
    spec,
    `Planilla de Asistencia — ${data.gradeLevel.name} ${groupShort}`,
    bodyHtml,
  );
}

export function buildModularStudentListHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  data: StudentListTemplateData,
  stamp: VerificationStampContext,
): string {
  const groupShort = formatAcademicGroupShortLabel(data.group);
  const isCompact = spec.layoutCode === 'lista_estudiantes_compacta';
  const headerHtml = renderModularHeaderHtml(
    branding,
    spec,
    isCompact ? 'LISTA DE CONTROL Y FIRMAS' : 'LISTA OFICIAL DE ESTUDIANTES',
    `${data.gradeLevel.name} ${groupShort} · ${data.academicYear.name}`,
  );

  const bodyHtml = `
    <article class="doc-page">
      ${headerHtml}
      <div class="info-grid">
        <div class="info-cell"><span class="info-label">Año Lectivo</span><span class="info-value">${escapeHtml(data.academicYear.name)}</span></div>
        <div class="info-cell"><span class="info-label">Sede / Jornada</span><span class="info-value">${escapeHtml(data.campus.name)} · ${escapeHtml(data.shift.name)}</span></div>
        <div class="info-cell"><span class="info-label">Grado / Grupo</span><span class="info-value">${escapeHtml(data.gradeLevel.name)} — ${escapeHtml(groupShort)} (${data.rows.length}/${data.group.maxCapacity})</span></div>
        <div class="info-cell"><span class="info-label">Director(a) de Grupo</span><span class="info-value">${escapeHtml(data.group.homeroomTeacherName || 'Por asignar')}</span></div>
      </div>
      <table class="doc-table${isCompact ? ' compact-table' : ''}">
        <thead>
          <tr>
            <th class="center">#</th>
            <th>Documento</th>
            <th>Estudiante</th>
            ${isCompact ? '<th>Acudiente / Teléfono</th><th style="width:150px;">Firma / Observación</th>' : '<th class="center">Sexo</th><th class="center">Nacimiento</th><th>Estado</th><th>Acudiente / Teléfono</th>'}
          </tr>
        </thead>
        <tbody>
          ${data.rows
            .map(
              (r) => `
              <tr>
                <td class="center">${r.index}</td>
                <td class="mono">${escapeHtml(r.documentType)} ${escapeHtml(r.documentNumber)}</td>
                <td><strong>${escapeHtml(r.fullName)}</strong></td>
                ${
                  isCompact
                    ? `<td>${escapeHtml([r.guardianName, r.guardianPhone].filter(Boolean).join(' · ') || '—')}</td><td class="roster-blank-cell"></td>`
                    : `<td class="center">${escapeHtml(r.biologicalSex)}</td><td class="center">${escapeHtml(formatDateEs(r.birthDate))}</td><td>${escapeHtml(r.status)}</td><td>${escapeHtml([r.guardianName, r.guardianPhone].filter(Boolean).join(' · ') || '—')}</td>`
                }
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
      ${renderModularSignaturesHtml(spec)}
      ${renderModularFooterHtml(branding, spec, stamp)}
    </article>`;

  return wrapModularHtmlDocument(
    branding,
    spec,
    `Lista de Estudiantes — ${data.gradeLevel.name} ${groupShort}`,
    bodyHtml,
  );
}

// =============================================================================
// 6. DATOS DE MUESTRA REALISTAS PARA VISTA PREVIA PDF SIN ENSUCIAR doc_emitidos
// =============================================================================

export function buildSamplePreviewHtml(
  branding: DocumentBrandingContext,
  spec: ModularDocumentSpec,
  stamp: VerificationStampContext,
): string {
  const isPreschool =
    spec.educationLevel === 'PREESCOLAR' || spec.layoutCode === 'boletin_preescolar_cualitativo';
  const gradeLabel = isPreschool
    ? 'Transición'
    : spec.educationLevel === 'BASICA_PRIMARIA'
      ? 'Quinto (5°)'
      : spec.educationLevel === 'MEDIA'
        ? 'Undécimo (11°)'
        : 'Octavo (8°)';

  const sampleLevels = [
    { code: 'S', label: 'Superior', minScore: 4.6, maxScore: 5.0, isPassing: true, badgeColorHex: '#15803d' },
    { code: 'A', label: 'Alto', minScore: 4.0, maxScore: 4.59, isPassing: true, badgeColorHex: '#1d4ed8' },
    { code: 'Bs', label: 'Básico', minScore: 3.0, maxScore: 3.99, isPassing: true, badgeColorHex: '#b45309' },
    { code: 'Bj', label: 'Bajo', minScore: 1.0, maxScore: 2.99, isPassing: false, badgeColorHex: '#b91c1c' },
  ];

  switch (spec.documentKind) {
    case 'FICHA_MATRICULA':
      return buildModularEnrollmentSheetHtml(
        branding,
        spec,
        {
          enrollmentCode: 'MAT-2026-000142',
          status: 'MATRICULADO',
          enrolledAt: new Date(),
          academicYear: { yearCode: 2026, name: 'Año Lectivo 2026' },
          campus: { code: 'SEDE-01', name: 'Sede Principal' },
          shift: { code: 'MANANA', name: 'Mañana' },
          gradeLevel: { code: '08', name: gradeLabel, educationLevel: spec.educationLevel },
          group: { code: '01', name: null, homeroomTeacherName: 'Prof. Andrea Carolina Méndez' },
          simatExternalId: 'SIMAT-8829104',
          isRepeating: false,
          isOverAge: false,
          receivesPae: true,
          usesSchoolTransport: false,
          previousInstitution: 'I.E. Ejemplo Central',
          student: {
            studentCode: 'EST-2026-0142',
            documentType: 'TI',
            documentNumber: '1089456321',
            fullName: 'Sofía Valentina Morales Rojas',
            birthDate: new Date('2013-05-14'),
            biologicalSex: 'F',
            residenceAddress: 'Calle 14 # 8-45 Barrio Centro',
            residenceZone: 'URBANA',
            stratum: 2,
            sisbenGroup: 'B4',
            epsName: 'Nueva EPS',
            bloodType: 'O+',
            ethnicGroup: null,
            disabilityType: null,
            exceptionalAbility: null,
            conflictVictim: false,
            hasPiar: false,
          },
          primaryGuardian: {
            fullName: 'Carlos Andrés Morales Gómez',
            documentType: 'CC',
            documentNumber: '79845123',
            relationship: 'PADRE',
            phone: '310 555 0198',
            email: 'acudiente.muestra@ejemplo.edu.co',
            address: 'Calle 14 # 8-45 Barrio Centro',
            occupation: 'Comerciante independiente',
          },
          otherGuardians: [],
          observations: 'Documento de vista previa con datos de muestra. Paz y salvo completo.',
        },
        stamp,
      );

    case 'BOLETIN_ANUAL':
      return buildModularAnnualReportCardHtml(
        branding,
        spec,
        {
          academicYear: { yearCode: 2026, name: 'Año Lectivo 2026' },
          periods: [
            { id: 'p1', periodNumber: 1, name: 'Periodo 1', weightPct: 25 },
            { id: 'p2', periodNumber: 2, name: 'Periodo 2', weightPct: 25 },
            { id: 'p3', periodNumber: 3, name: 'Periodo 3', weightPct: 25 },
            { id: 'p4', periodNumber: 4, name: 'Periodo 4', weightPct: 25 },
          ],
          campus: { name: 'Sede Principal' },
          shift: { name: 'Mañana' },
          gradeLevel: { name: gradeLabel },
          group: { code: '01', name: null, homeroomTeacherName: 'Prof. Andrea Carolina Méndez' },
          scale: {
            name: 'Escala Nacional 1.0 - 5.0',
            minScore: 1,
            maxScore: 5,
            passingScore: 3,
            decimalPlaces: 2,
            maxFailedAreasToPromote: 2,
            levels: sampleLevels,
          },
          showSignatures: true,
          observations: 'Estudiante destacada por su compromiso académico y convivencia ejemplar.',
          students: [
            {
              enrollmentId: 'sample-1',
              enrollmentCode: 'MAT-2026-000142',
              student: {
                studentCode: 'EST-2026-0142',
                documentType: 'TI',
                documentNumber: '1089456321',
                fullName: 'Sofía Valentina Morales Rojas',
              },
              generalAverage: 4.42,
              groupRank: 3,
              groupSize: 32,
              failedAreasCount: 0,
              totalAbsences: 2,
              promotionStatus: 'PROMOVIBLE',
              areas: [
                {
                  areaName: 'Matemáticas',
                  areaScore: 4.5,
                  areaPassed: true,
                  subjects: [
                    {
                      subjectName: 'Álgebra y Geometría',
                      weeklyHours: 5,
                      areaWeightPct: 100,
                      periodScores: [4.3, 4.5, 4.6, 4.6],
                      accumulatedScore: 4.5,
                      yearEndRecovery: null,
                      finalScore: 4.5,
                      performanceLabel: 'Alto',
                      performanceColorHex: '#1d4ed8',
                      isPassed: true,
                      absencesCount: 1,
                    },
                  ],
                },
                {
                  areaName: 'Humanidades',
                  areaScore: 4.65,
                  areaPassed: true,
                  subjects: [
                    {
                      subjectName: 'Lengua Castellana',
                      weeklyHours: 4,
                      areaWeightPct: 100,
                      periodScores: [4.5, 4.6, 4.7, 4.8],
                      accumulatedScore: 4.65,
                      yearEndRecovery: null,
                      finalScore: 4.65,
                      performanceLabel: 'Superior',
                      performanceColorHex: '#15803d',
                      isPassed: true,
                      absencesCount: 0,
                    },
                  ],
                },
                {
                  areaName: 'Ciencias Naturales',
                  areaScore: 4.1,
                  areaPassed: true,
                  subjects: [
                    {
                      subjectName: 'Biología y Química',
                      weeklyHours: 4,
                      areaWeightPct: 100,
                      periodScores: [3.9, 4.1, 4.2, 4.2],
                      accumulatedScore: 4.1,
                      yearEndRecovery: null,
                      finalScore: 4.1,
                      performanceLabel: 'Alto',
                      performanceColorHex: '#1d4ed8',
                      isPassed: true,
                      absencesCount: 1,
                    },
                  ],
                },
              ],
            },
          ],
        },
        stamp,
      );

    case 'CERTIFICADO_ESTUDIO':
    case 'CERTIFICADO_NOTAS':
    case 'CERTIFICADO_MATRICULA':
      return buildModularCertificateHtml(
        branding,
        spec,
        {
          kind: spec.documentKind,
          enrollmentCode: 'MAT-2026-000142',
          enrollmentStatus: 'MATRICULADO',
          enrollmentCertificateLabel: 'CURSANDO',
          enrolledAt: new Date(),
          academicYear: { yearCode: 2026, name: 'Año Lectivo 2026', isClosed: false },
          campus: { name: 'Sede Principal' },
          shift: { name: 'Mañana' },
          gradeLevel: { name: gradeLabel, educationLevel: spec.educationLevel },
          group: { code: '01', name: null },
          student: {
            studentCode: 'EST-2026-0142',
            documentType: 'TI',
            documentNumber: '1089456321',
            fullName: 'Sofía Valentina Morales Rojas',
          },
          purpose: 'trámites de caja de compensación familiar',
          observations: null,
          scale: {
            name: 'Escala Nacional 1.0 - 5.0',
            minScore: 1,
            maxScore: 5,
            passingScore: 3,
            decimalPlaces: 2,
            levels: sampleLevels,
          },
          gradesRows:
            spec.documentKind === 'CERTIFICADO_NOTAS'
              ? [
                  { areaName: 'Matemáticas', subjectName: 'Matemáticas', weeklyHours: 5, finalScore: 4.5, performanceLabel: 'Alto', isPassed: true },
                  { areaName: 'Humanidades', subjectName: 'Lengua Castellana', weeklyHours: 4, finalScore: 4.7, performanceLabel: 'Superior', isPassed: true },
                  { areaName: 'Ciencias Naturales', subjectName: 'Ciencias Naturales', weeklyHours: 4, finalScore: 4.2, performanceLabel: 'Alto', isPassed: true },
                ]
              : undefined,
        },
        stamp,
      );

    case 'PLANILLA_NOTAS':
      return buildModularGradesRosterHtml(
        branding,
        spec,
        {
          academicYear: { yearCode: 2026, name: 'Año Lectivo 2026' },
          period: { periodNumber: 2, name: 'Periodo 2', weightPct: 25, status: 'OPEN' },
          campus: { name: 'Sede Principal' },
          shift: { name: 'Mañana' },
          gradeLevel: { name: gradeLabel },
          group: { code: '01', name: null },
          subject: { code: 'MAT', name: 'Matemáticas', areaName: 'Matemáticas' },
          teacherName: 'Prof. Luis Fernando Gómez',
          scale: { minScore: 1, maxScore: 5, passingScore: 3, decimalPlaces: 2 },
          activities: [
            { id: 'a1', title: 'Taller 1', weightPct: 30 },
            { id: 'a2', title: 'Evaluación', weightPct: 40 },
            { id: 'a3', title: 'Proyecto', weightPct: 30 },
          ],
          rows: [
            { index: 1, studentCode: 'EST-001', documentNumber: '1089456321', fullName: 'Morales Rojas Sofía Valentina', activityScores: { a1: 4.5, a2: 4.6, a3: 4.8 }, numericScore: 4.63, recoveryScore: null, finalPeriodScore: 4.63, performanceCode: 'S', absencesCount: 0 },
            { index: 2, studentCode: 'EST-002', documentNumber: '1089456998', fullName: 'Ramírez Castro Mateo Alejandro', activityScores: { a1: 3.8, a2: 4.0, a3: 4.2 }, numericScore: 4.0, recoveryScore: null, finalPeriodScore: 4.0, performanceCode: 'A', absencesCount: 1 },
          ],
          includeBlankRows: 3,
        },
        stamp,
      );

    case 'PLANILLA_ASISTENCIA':
      return buildModularAttendanceRosterHtml(
        branding,
        spec,
        {
          academicYear: { yearCode: 2026, name: 'Año Lectivo 2026' },
          period: { periodNumber: 2, name: 'Periodo 2', startsAt: new Date(), endsAt: new Date() },
          campus: { name: 'Sede Principal' },
          shift: { name: 'Mañana' },
          gradeLevel: { name: gradeLabel },
          group: { code: '01', name: null, homeroomTeacherName: 'Prof. Andrea Carolina Méndez' },
          subjectName: null,
          teacherName: 'Prof. Andrea Carolina Méndez',
          rows: [
            { index: 1, studentCode: 'EST-001', documentNumber: '1089456321', fullName: 'Morales Rojas Sofía Valentina', presentCount: 38, absentCount: 0, lateCount: 1, excusedCount: 1 },
            { index: 2, studentCode: 'EST-002', documentNumber: '1089456998', fullName: 'Ramírez Castro Mateo Alejandro', presentCount: 36, absentCount: 2, lateCount: 2, excusedCount: 0 },
          ],
          includeBlankRows: 3,
        },
        stamp,
      );

    case 'LISTA_ESTUDIANTES':
      return buildModularStudentListHtml(
        branding,
        spec,
        {
          academicYear: { yearCode: 2026, name: 'Año Lectivo 2026' },
          campus: { name: 'Sede Principal' },
          shift: { name: 'Mañana' },
          gradeLevel: { name: gradeLabel },
          group: { code: '01', name: null, homeroomTeacherName: 'Prof. Andrea Carolina Méndez', maxCapacity: 35 },
          rows: [
            { index: 1, studentCode: 'EST-001', documentType: 'TI', documentNumber: '1089456321', fullName: 'Morales Rojas Sofía Valentina', biologicalSex: 'F', birthDate: new Date('2013-05-14'), status: 'MATRICULADO', guardianName: 'Carlos Morales', guardianPhone: '310 555 0198' },
            { index: 2, studentCode: 'EST-002', documentType: 'TI', documentNumber: '1089456998', fullName: 'Ramírez Castro Mateo Alejandro', biologicalSex: 'M', birthDate: new Date('2013-08-22'), status: 'MATRICULADO', guardianName: 'Laura Castro', guardianPhone: '315 555 0244' },
          ],
          includeBlankRows: 2,
        },
        stamp,
      );

    case 'BOLETIN_PERIODO':
    default:
      return buildModularPeriodReportCardHtml(
        branding,
        spec,
        {
          academicYear: { yearCode: 2026, name: 'Año Lectivo 2026' },
          period: { periodNumber: 2, name: 'Periodo 2', weightPct: 25, status: 'OPEN' },
          campus: { name: 'Sede Principal' },
          shift: { name: 'Mañana' },
          gradeLevel: { name: gradeLabel },
          group: { code: '01', name: null, homeroomTeacherName: 'Prof. Andrea Carolina Méndez' },
          scale: {
            name: 'Escala Nacional 1.0 - 5.0',
            minScore: 1,
            maxScore: 5,
            passingScore: 3,
            decimalPlaces: 2,
            levels: sampleLevels,
          },
          showIndicators: true,
          showSignatures: true,
          observations: 'Felicitaciones por tu esfuerzo constante, participación en clase y excelente convivencia.',
          students: [
            {
              enrollmentId: 'sample-1',
              enrollmentCode: 'MAT-2026-000142',
              student: {
                studentCode: 'EST-2026-0142',
                documentType: 'TI',
                documentNumber: '1089456321',
                fullName: 'Sofía Valentina Morales Rojas',
              },
              averageScore: 4.55,
              groupRank: 2,
              groupSize: 32,
              passedSubjectsCount: 3,
              failedSubjectsCount: 0,
              totalAbsences: 1,
              areas: isPreschool
                ? [
                    {
                      areaName: 'Dimensión Cognitiva',
                      areaAverage: 4.7,
                      subjects: [
                        {
                          subjectCode: 'DIM_COG',
                          subjectName: 'Pensamiento Lógico',
                          weeklyHours: 5,
                          teacherName: 'Prof. Andrea Carolina Méndez',
                          numericScore: 4.7,
                          recoveryScore: null,
                          finalPeriodScore: 4.7,
                          performanceLabel: 'Superior',
                          performanceColorHex: '#15803d',
                          absencesCount: 0,
                          teacherComments: 'Clasifica, compara y resuelve retos cotidianos con gran curiosidad.',
                          indicators: [
                            { code: 'L01', description: 'Reconoce patrones numéricos y espaciales en actividades lúdicas.' },
                            { code: 'L02', description: 'Formula preguntas y explica con claridad sus descubrimientos.' },
                          ],
                        },
                      ],
                    },
                    {
                      areaName: 'Dimensión Comunicativa',
                      areaAverage: 4.6,
                      subjects: [
                        {
                          subjectCode: 'DIM_COM',
                          subjectName: 'Expresión y Lenguaje',
                          weeklyHours: 5,
                          teacherName: 'Prof. Andrea Carolina Méndez',
                          numericScore: 4.6,
                          recoveryScore: null,
                          finalPeriodScore: 4.6,
                          performanceLabel: 'Superior',
                          performanceColorHex: '#15803d',
                          absencesCount: 0,
                          teacherComments: 'Se expresa con fluidez y disfruta la lectura de cuentos.',
                          indicators: [
                            { code: 'L03', description: 'Narra historias manteniendo secuencia lógica y vocabulario enriquecido.' },
                          ],
                        },
                      ],
                    },
                    {
                      areaName: 'Dimensión Socioafectiva',
                      areaAverage: 4.5,
                      subjects: [
                        {
                          subjectCode: 'DIM_SOC',
                          subjectName: 'Convivencia y Autonomía',
                          weeklyHours: 4,
                          teacherName: 'Prof. Andrea Carolina Méndez',
                          numericScore: 4.5,
                          recoveryScore: null,
                          finalPeriodScore: 4.5,
                          performanceLabel: 'Alto',
                          performanceColorHex: '#1d4ed8',
                          absencesCount: 1,
                          teacherComments: 'Comparte con respeto y colabora con sus compañeros.',
                          indicators: [
                            { code: 'L04', description: 'Practica normas de convivencia y expresa emociones de manera asertiva.' },
                          ],
                        },
                      ],
                    },
                    {
                      areaName: 'Dimensión Corporal y Estética',
                      areaAverage: 4.8,
                      subjects: [
                        {
                          subjectCode: 'DIM_COR',
                          subjectName: 'Motricidad y Arte',
                          weeklyHours: 4,
                          teacherName: 'Prof. Andrea Carolina Méndez',
                          numericScore: 4.8,
                          recoveryScore: null,
                          finalPeriodScore: 4.8,
                          performanceLabel: 'Superior',
                          performanceColorHex: '#15803d',
                          absencesCount: 0,
                          teacherComments: null,
                          indicators: [
                            { code: 'L05', description: 'Demuestra coordinación motriz fina y creatividad en trabajos artísticos.' },
                          ],
                        },
                      ],
                    },
                  ]
                : [
                    {
                      areaName: 'Matemáticas',
                      areaAverage: 4.55,
                      subjects: [
                        {
                          subjectCode: 'MAT',
                          subjectName: 'Matemáticas',
                          weeklyHours: 5,
                          teacherName: 'Prof. Luis Fernando Gómez',
                          numericScore: 4.55,
                          recoveryScore: null,
                          finalPeriodScore: 4.55,
                          performanceLabel: 'Alto',
                          performanceColorHex: '#1d4ed8',
                          absencesCount: 0,
                          teacherComments: 'Excelente razonamiento lógico en resolución de problemas.',
                          indicators: [
                            { code: 'M2-01', description: 'Resuelve ecuaciones y situaciones problema aplicando propiedades algebraicas.' },
                          ],
                        },
                      ],
                    },
                    {
                      areaName: 'Humanidades',
                      areaAverage: 4.75,
                      subjects: [
                        {
                          subjectCode: 'ESP',
                          subjectName: 'Lengua Castellana',
                          weeklyHours: 4,
                          teacherName: 'Prof. María Elena Ríos',
                          numericScore: 4.75,
                          recoveryScore: null,
                          finalPeriodScore: 4.75,
                          performanceLabel: 'Superior',
                          performanceColorHex: '#15803d',
                          absencesCount: 0,
                          teacherComments: 'Destacada comprensión lectora y redacción argumentativa.',
                          indicators: [
                            { code: 'L2-01', description: 'Produce textos coherentes con adecuado manejo ortográfico y citación.' },
                          ],
                        },
                      ],
                    },
                    {
                      areaName: 'Ciencias Naturales',
                      areaAverage: 4.35,
                      subjects: [
                        {
                          subjectCode: 'BIO',
                          subjectName: 'Biología y Entorno',
                          weeklyHours: 4,
                          teacherName: 'Prof. Julián David Herrera',
                          numericScore: 4.35,
                          recoveryScore: null,
                          finalPeriodScore: 4.35,
                          performanceLabel: 'Alto',
                          performanceColorHex: '#1d4ed8',
                          absencesCount: 1,
                          teacherComments: null,
                          indicators: [
                            { code: 'C2-01', description: 'Analiza ecosistemas e interpreta resultados experimentales en laboratorio.' },
                          ],
                        },
                      ],
                    },
                  ],
            },
          ],
        },
        stamp,
        {
          periodNumbers: [1, 2, 3, 4],
          scoresByKey: {
            'sample-1::MAT': { 1: 4.35, 2: 4.55 },
            'sample-1::ESP': { 1: 4.6, 2: 4.75 },
            'sample-1::BIO': { 1: 4.15, 2: 4.35 },
          },
        },
      );
  }
}
