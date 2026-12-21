/**
 * Hojas de estilo CSS para los paquetes oficiales de plantillas documentales (db_cincod.tpl_paquetes).
 * Todos los paquetes heredan dinámicamente las variables CSS White-Label del colegio:
 *   --brand-primary, --brand-secondary, --brand-accent, --brand-header-bg, --brand-header-text
 */

export const BASE_DOCUMENT_CSS = `
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif;
  color: #0f172a;
  background: #ffffff;
  font-size: 10.5px;
  line-height: 1.42;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}

.doc-page {
  width: 100%;
  page-break-after: always;
}
.doc-page:last-child {
  page-break-after: auto;
}

.doc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 12px;
  padding-bottom: 10px;
}

.doc-header-logo {
  width: 66px;
  height: 66px;
  object-fit: contain;
  border-radius: 8px;
  background: #ffffff;
  padding: 3px;
  border: 1px solid #e2e8f0;
  flex-shrink: 0;
}

.doc-header-logo-fallback {
  width: 60px;
  height: 60px;
  border-radius: 10px;
  background: var(--brand-primary);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 20px;
  flex-shrink: 0;
}

.doc-header-center {
  flex: 1;
  min-width: 0;
}

.doc-header-school {
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 0.2px;
  line-height: 1.2;
  color: #0f172a;
}

.doc-header-slogan {
  font-size: 9.5px;
  font-style: italic;
  color: #475569;
  margin-top: 2px;
}

.doc-header-meta {
  font-size: 8.6px;
  color: #475569;
  margin-top: 3px;
  line-height: 1.35;
}

.doc-header-badge {
  text-align: right;
  flex-shrink: 0;
  min-width: 150px;
}

.doc-badge-title {
  display: inline-block;
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  padding: 4px 10px;
  border-radius: 6px;
  background: var(--brand-primary);
  color: #ffffff;
}

.doc-badge-sub {
  font-size: 8.5px;
  color: #475569;
  margin-top: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.section-title {
  font-size: 9.5px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.55px;
  color: var(--brand-primary);
  margin: 12px 0 6px 0;
  padding-bottom: 3px;
  border-bottom: 1.5px solid var(--brand-primary);
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px 10px;
  padding: 8px 10px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #f8fafc;
}
.info-grid.cols-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.info-grid.cols-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.info-cell {
  min-width: 0;
}
.info-cell.span-2 {
  grid-column: span 2;
}
.info-cell.span-3 {
  grid-column: span 3;
}
.info-label {
  display: block;
  font-size: 7.8px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: #64748b;
}
.info-value {
  display: block;
  font-size: 10px;
  font-weight: 700;
  color: #0f172a;
  margin-top: 1px;
  word-break: break-word;
}
.info-value.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.kpi-strip {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin: 10px 0;
}
.kpi-box {
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 7px 10px;
  background: #ffffff;
}
.kpi-box-label {
  font-size: 7.8px;
  font-weight: 700;
  text-transform: uppercase;
  color: #64748b;
}
.kpi-box-value {
  font-size: 13px;
  font-weight: 800;
  color: var(--brand-primary);
  margin-top: 2px;
}
.kpi-box-sub {
  font-size: 8px;
  color: #64748b;
}

table.doc-table {
  width: 100%;
  border-collapse: collapse;
  margin-top: 6px;
  font-size: 9.2px;
}
table.doc-table thead th {
  background: var(--brand-primary);
  color: #ffffff;
  font-weight: 700;
  text-align: left;
  padding: 5.5px 6px;
  border: 1px solid var(--brand-primary);
  font-size: 8.4px;
  text-transform: uppercase;
  letter-spacing: 0.3px;
}
table.doc-table thead th.center,
table.doc-table tbody td.center {
  text-align: center;
}
table.doc-table thead th.right,
table.doc-table tbody td.right {
  text-align: right;
}
table.doc-table tbody td {
  padding: 5px 6px;
  border: 1px solid #cbd5e1;
  vertical-align: top;
}
table.doc-table tbody tr:nth-child(even) {
  background: #f8fafc;
}
table.doc-table tbody tr.area-row td {
  background: #e2e8f0;
  font-weight: 800;
  color: #0f172a;
  font-size: 9px;
  padding: 4.5px 6px;
}
table.doc-table tbody tr.indicator-row td {
  background: #ffffff;
  font-size: 8.4px;
  color: #334155;
  padding: 4px 8px 6px 14px;
}

.perf-badge {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 8px;
  font-weight: 800;
  color: #ffffff;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  white-space: nowrap;
}

.status-pill {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 8.2px;
  font-weight: 800;
  text-transform: uppercase;
}
.status-pass {
  background: #dcfce7;
  color: #166534;
  border: 1px solid #86efac;
}
.status-warn {
  background: #fef3c7;
  color: #92400e;
  border: 1px solid #fcd34d;
}
.status-fail {
  background: #fee2e2;
  color: #991b1b;
  border: 1px solid #fca5a5;
}

.legal-box {
  margin-top: 10px;
  padding: 8px 10px;
  border: 1px solid #cbd5e1;
  border-left: 3px solid var(--brand-secondary);
  border-radius: 5px;
  background: #f8fafc;
  font-size: 8.8px;
  color: #334155;
  line-height: 1.45;
}

.scale-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  padding: 6px 8px;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #f8fafc;
  font-size: 8.2px;
  color: #334155;
}
.scale-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.scale-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.certificate-banner {
  text-align: center;
  margin: 14px 0 12px 0;
  padding: 10px 14px;
  border-top: 2px solid var(--brand-primary);
  border-bottom: 2px solid var(--brand-primary);
  background: #f8fafc;
}
.certificate-kicker {
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 1.4px;
  color: var(--brand-secondary);
}
.certificate-title {
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: var(--brand-primary);
  margin-top: 3px;
}
.certificate-body {
  margin: 12px 0;
  font-size: 11px;
  line-height: 1.65;
  text-align: justify;
  color: #0f172a;
}
.certificate-body p {
  margin-bottom: 10px;
}

.signatures-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 24px;
  margin-top: 22px;
  page-break-inside: avoid;
}
.signatures-grid.cols-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}
.signature-block {
  text-align: center;
}
.signature-img-wrap {
  height: 52px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  margin-bottom: 4px;
}
.signature-img {
  max-height: 50px;
  max-width: 170px;
  object-fit: contain;
}
.signature-line {
  border-top: 1px solid #0f172a;
  margin: 0 auto 4px auto;
  width: 86%;
}
.signature-name {
  font-size: 9.5px;
  font-weight: 800;
  color: #0f172a;
}
.signature-role {
  font-size: 8.3px;
  color: #475569;
}

.qr-verify-bar {
  margin-top: 14px;
  padding: 8px 10px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #f8fafc;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  page-break-inside: avoid;
}
.qr-svg-wrap {
  width: 74px;
  height: 74px;
  flex-shrink: 0;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 3px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.qr-svg-wrap svg {
  width: 100%;
  height: 100%;
  display: block;
}
.qr-meta {
  flex: 1;
  min-width: 0;
}
.qr-title {
  font-size: 8.6px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--brand-primary);
}
.qr-code-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 800;
  color: #0f172a;
  margin-top: 2px;
}
.qr-url {
  font-size: 8px;
  color: #475569;
  margin-top: 2px;
  word-break: break-all;
}
.qr-note {
  font-size: 7.7px;
  color: #64748b;
  margin-top: 3px;
}

.doc-footer-note {
  margin-top: 8px;
  text-align: center;
  font-size: 7.8px;
  color: #64748b;
}

.roster-blank-cell {
  min-width: 20px;
  height: 19px;
}
`;

export const CLASSIC_INSTITUTIONAL_CSS = `
/* Paquete: Clásico Institucional (STARTER / Default) */
body.pkg-classic_institutional {
  font-family: Georgia, 'Times New Roman', serif;
}
body.pkg-classic_institutional .doc-header {
  border-bottom: 3px double var(--brand-primary);
  padding-bottom: 12px;
}
body.pkg-classic_institutional .doc-header-center {
  text-align: center;
}
body.pkg-classic_institutional .doc-header-school {
  font-size: 16px;
  text-transform: uppercase;
  color: var(--brand-primary);
}
body.pkg-classic_institutional .section-title {
  border-bottom: 1.5px solid #334155;
  color: #0f172a;
}
body.pkg-classic_institutional .info-grid {
  border-radius: 2px;
  border: 1px solid #94a3b8;
  background: #ffffff;
}
body.pkg-classic_institutional table.doc-table thead th {
  background: var(--brand-primary);
  border-color: #334155;
}
body.pkg-classic_institutional table.doc-table tbody td {
  border-color: #94a3b8;
}
body.pkg-classic_institutional .certificate-banner {
  border-top: 3px double var(--brand-primary);
  border-bottom: 3px double var(--brand-primary);
  background: #ffffff;
}
body.pkg-classic_institutional .qr-verify-bar {
  border-radius: 2px;
  border: 1px solid #94a3b8;
}
`;

export const MODERN_MINIMAL_CSS = `
/* Paquete: Moderno Minimalista (STANDARD) */
body.pkg-modern_minimal {
  font-family: 'Segoe UI', Inter, -apple-system, BlinkMacSystemFont, sans-serif;
}
body.pkg-modern_minimal .doc-header {
  border-bottom: 2px solid #e2e8f0;
  padding-bottom: 12px;
}
body.pkg-modern_minimal .doc-header-school {
  color: var(--brand-primary);
  letter-spacing: -0.2px;
}
body.pkg-modern_minimal .doc-badge-title {
  border-radius: 999px;
  background: var(--brand-secondary);
}
body.pkg-modern_minimal .section-title {
  border-bottom: 1px solid #e2e8f0;
  color: var(--brand-secondary);
  padding-left: 8px;
  border-left: 3px solid var(--brand-primary);
}
body.pkg-modern_minimal .info-grid {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f8fafc;
}
body.pkg-modern_minimal .kpi-box {
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
}
body.pkg-modern_minimal table.doc-table {
  border-radius: 8px;
  overflow: hidden;
}
body.pkg-modern_minimal table.doc-table thead th {
  background: #f1f5f9;
  color: var(--brand-primary);
  border: 1px solid #e2e8f0;
  border-bottom: 2px solid var(--brand-primary);
}
body.pkg-modern_minimal table.doc-table tbody td {
  border: 1px solid #e2e8f0;
}
body.pkg-modern_minimal table.doc-table tbody tr.area-row td {
  background: #f1f5f9;
  color: var(--brand-primary);
}
body.pkg-modern_minimal .qr-verify-bar {
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  border-left: 4px solid var(--brand-accent);
}
`;

export const EXECUTIVE_CSS = `
/* Paquete: Ejecutivo (PREMIUM) */
body.pkg-executive {
  font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif;
}
body.pkg-executive .doc-header {
  background: var(--brand-header-bg);
  color: var(--brand-header-text);
  padding: 12px 14px;
  border-radius: 8px;
  border-bottom: 4px solid var(--brand-accent);
  margin-bottom: 14px;
}
body.pkg-executive .doc-header-school {
  color: var(--brand-header-text);
  font-size: 15.5px;
}
body.pkg-executive .doc-header-slogan,
body.pkg-executive .doc-header-meta,
body.pkg-executive .doc-badge-sub {
  color: rgba(255, 255, 255, 0.84);
}
body.pkg-executive .doc-badge-title {
  background: var(--brand-accent);
  color: #ffffff;
}
body.pkg-executive .section-title {
  background: var(--brand-primary);
  color: #ffffff;
  padding: 4.5px 9px;
  border-radius: 4px;
  border-bottom: none;
}
body.pkg-executive .kpi-box {
  border-top: 3px solid var(--brand-accent);
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
}
body.pkg-executive table.doc-table thead th {
  background: var(--brand-header-bg);
  color: var(--brand-header-text);
  border-color: var(--brand-header-bg);
}
body.pkg-executive table.doc-table tbody tr.area-row td {
  background: #e2e8f0;
  border-left: 3px solid var(--brand-accent);
}
body.pkg-executive .certificate-banner {
  background: var(--brand-header-bg);
  color: var(--brand-header-text);
  border: none;
  border-bottom: 3px solid var(--brand-accent);
  border-radius: 6px;
}
body.pkg-executive .certificate-kicker {
  color: var(--brand-accent);
}
body.pkg-executive .certificate-title {
  color: var(--brand-header-text);
}
body.pkg-executive .qr-verify-bar {
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid #0f172a;
  border-left: 4px solid var(--brand-accent);
}
body.pkg-executive .qr-title {
  color: var(--brand-accent);
}
body.pkg-executive .qr-code-value {
  color: #ffffff;
}
body.pkg-executive .qr-url,
body.pkg-executive .qr-note {
  color: #cbd5e1;
}
`;

export const PACKAGE_TEMPLATE_CSS_BY_CODE: Record<string, string> = {
  classic_institutional: CLASSIC_INSTITUTIONAL_CSS,
  modern_minimal: MODERN_MINIMAL_CSS,
  executive: EXECUTIVE_CSS,
};

export function resolvePackageThemeCss(packageCode: string, dbCssTemplate?: string | null): string {
  const builtin =
    PACKAGE_TEMPLATE_CSS_BY_CODE[packageCode] ?? PACKAGE_TEMPLATE_CSS_BY_CODE.classic_institutional;
  const trimmedDb = (dbCssTemplate ?? '').trim();
  const hasRealDbCss =
    trimmedDb.length > 0 && trimmedDb !== ':root { --brand-primary: #1E3A8A; }';
  return hasRealDbCss ? `${builtin}\n${trimmedDb}` : builtin;
}
