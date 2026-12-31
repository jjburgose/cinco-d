import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CERTIFICATE_VARIABLE_CATALOG,
  DEFAULT_CERTIFICATE_PRINT_LAYOUT,
  DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES,
  evaluateCertificateEnrollmentEligibility,
} from '@cincod/shared-types';
import {
  resolveCertificatePrintLayout,
  resolveCertificateTemplateOptions,
  resolveEffectiveCertificateGovernance,
} from '@cincod/shared-validation';
import {
  formatCalendarCertificateLabel,
  formatSpanishDateParts,
  formatUniversityTuitionValues,
  getDocumentTypeFullName,
  getEducationLevelCertificateLabel,
  numberToSpanishPesos,
  resolveCertificateStatusTexts,
} from '../certificate-formatters';
import {
  renderSafeMustacheHtml,
  sanitizeCustomCssTemplate,
  sanitizeCustomHtmlTemplate,
  validateSafeTemplateSyntax,
} from '../safe-template-engine';

describe('safe-template-engine (nested Mustache + sanitization)', () => {
  it('evaluates nested #if inside #each with parent scope lookup and #each else', () => {
    const tpl = `{{#each asignaturas}}<tr><td>{{@index}}</td><td>{{asignatura}}</td>{{#if mostrar_columna_nota}}<td>{{nota}}</td>{{/if}}<td>{{desempeno}}</td></tr>{{else}}<tr><td colspan="{{tabla_colspan}}">Vacío</td></tr>{{/each}}`;

    const withScore = renderSafeMustacheHtml(tpl, {
      mostrar_columna_nota: true,
      tabla_colspan: 5,
      asignaturas: [
        { asignatura: 'Matemáticas', nota: '4,5', desempeno: 'ALTO' },
        { asignatura: 'Lengua <Castellana>', nota: '4,8', desempeno: 'SUPERIOR' },
      ],
    });
    assert.ok(withScore.includes('<td>1</td><td>Matemáticas</td><td>4,5</td><td>ALTO</td>'));
    assert.ok(withScore.includes('Lengua &lt;Castellana&gt;'));

    const withoutScore = renderSafeMustacheHtml(tpl, {
      mostrar_columna_nota: false,
      tabla_colspan: 4,
      asignaturas: [{ asignatura: 'Preescolar', nota: '4,5', desempeno: 'ALCANZADO' }],
    });
    assert.ok(!withoutScore.includes('4,5'));
    assert.ok(withoutScore.includes('<td>ALCANZADO</td>'));

    const empty = renderSafeMustacheHtml(tpl, {
      mostrar_columna_nota: false,
      tabla_colspan: 4,
      asignaturas: [],
    });
    assert.equal(empty, '<tr><td colspan="4">Vacío</td></tr>');
  });

  it('evaluates nested #if inside #if cleanly', () => {
    const tpl = `{{#if es_graduado}}GRADUADO{{else}}{{#if prefijo}}{{prefijo}} {{/if}}{{verbo}}{{/if}}`;
    assert.equal(
      renderSafeMustacheHtml(tpl, { es_graduado: false, prefijo: 'se encuentra', verbo: 'CURSANDO' }),
      'se encuentra CURSANDO',
    );
    assert.equal(
      renderSafeMustacheHtml(tpl, { es_graduado: false, prefijo: '', verbo: 'CURSÓ y APROBÓ' }),
      'CURSÓ y APROBÓ',
    );
    assert.equal(
      renderSafeMustacheHtml(tpl, { es_graduado: true, prefijo: 'se', verbo: 'GRADUÓ' }),
      'GRADUADO',
    );
  });

  it('strips dangerous HTML/CSS and reports validation issues cleanly', () => {
    const dirtyHtml = `<div onclick="alert(1)"><script>evil()</script><p>{{estudiante}}</p>{{#if ok}}ok`;
    const cleanHtml = sanitizeCustomHtmlTemplate(dirtyHtml);
    assert.ok(!cleanHtml.includes('<script'));
    assert.ok(!cleanHtml.includes('onclick'));

    const dirtyCss = `@import url("https://evil.test/x.css"); .a { background: url(https://evil.test/a.png); color: red; }`;
    const cleanCss = sanitizeCustomCssTemplate(dirtyCss);
    assert.ok(!cleanCss.includes('@import'));
    assert.ok(!cleanCss.includes('https://evil.test'));
    assert.ok(cleanCss.includes('color: red'));

    const known = new Set(CERTIFICATE_VARIABLE_CATALOG.map((v) => v.path));
    const issues = validateSafeTemplateSyntax(dirtyHtml, dirtyCss, known);
    assert.ok(issues.some((i) => i.severity === 'error' && i.message.includes('no fue cerrado')));
    assert.ok(issues.some((i) => i.severity === 'warning' && i.message.includes('<script>')));
    assert.ok(issues.some((i) => i.severity === 'warning' && i.message.includes('@import')));
  });

  it('validates all 5 system certificate templates have zero syntax errors', () => {
    for (const tpl of DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES) {
      const issues = validateSafeTemplateSyntax(tpl.htmlTemplate, tpl.cssTemplate);
      const errors = issues.filter((i) => i.severity === 'error');
      assert.equal(
        errors.length,
        0,
        `Template ${tpl.code} has syntax errors: ${errors.map((e) => e.message).join('; ')}`,
      );
    }
  });
});

describe('certificate-formatters (pesos, dates, statuses, labels)', () => {
  it('converts numbers to Spanish pesos accurately', () => {
    assert.equal(numberToSpanishPesos(0), 'CERO PESOS');
    assert.equal(numberToSpanishPesos(1), 'UN PESO');
    assert.equal(numberToSpanishPesos(16), 'DIECISÉIS PESOS');
    assert.equal(numberToSpanishPesos(100), 'CIEN PESOS');
    assert.equal(numberToSpanishPesos(125000), 'CIENTO VEINTICINCO MIL PESOS');
    assert.equal(numberToSpanishPesos(1000000), 'UN MILLÓN DE PESOS');
    assert.equal(numberToSpanishPesos(1450000), 'UN MILLÓN CUATROCIENTOS CINCUENTA MIL PESOS');
  });

  it('applies Decreto 4807 when tuitionAmount is 0 and formats paid amount when > 0', () => {
    const free = formatUniversityTuitionValues(0);
    assert.equal(free.es_gratuito, true);
    assert.equal(free.valor_matricula_texto, 'CERO PESOS ($0.oo) MDA/CTE,');
    assert.ok(free.texto_decreto_gratuidad.includes('4807'));

    const paid = formatUniversityTuitionValues(1200000);
    assert.equal(paid.es_gratuito, false);
    assert.ok(paid.valor_matricula_letras.includes('UN MILLÓN DOSCIENTOS MIL PESOS'));
    assert.equal(paid.texto_decreto_gratuidad, '.');
  });

  it('formats dates, document types, education levels, calendars and enrollment statuses', () => {
    const parts = formatSpanishDateParts('2026-02-15T15:00:00.000Z');
    assert.ok(parts);
    assert.equal(parts.day, '15');
    assert.equal(parts.monthName, 'Febrero');
    assert.equal(parts.year, '2026');
    assert.equal(parts.shortDate, '15/02/2026');
    assert.equal(parts.longDate, '15 de Febrero de 2026');

    assert.equal(getDocumentTypeFullName('TI'), 'Tarjeta de Identidad');
    assert.equal(getDocumentTypeFullName('CC'), 'Cédula de Ciudadanía');
    assert.equal(getEducationLevelCertificateLabel('BASICA_SECUNDARIA'), 'Básica Secundaria');
    assert.equal(formatCalendarCertificateLabel('CALENDAR_A'), 'A');

    const promoted = resolveCertificateStatusTexts('PROMOVIDO');
    assert.equal(promoted.estado_promocion_verbo, 'CURSÓ y APROBÓ');
    assert.equal(promoted.estado_universidad, 'CURSÓ y APROBÓ');
    assert.equal(promoted.es_graduado, false);

    const graduated = resolveCertificateStatusTexts('GRADUADO');
    assert.equal(graduated.es_graduado, true);
  });
});

describe('certificate-governance (plan defaults, overrides and invariants)', () => {
  it('resolves canonical limits for STARTER, STANDARD, PREMIUM and ENTERPRISE', () => {
    const starter = resolveEffectiveCertificateGovernance('STARTER', {
      editableFamilies: ['CERTIFICADOS'],
    });
    assert.equal(starter.effective.allowEditHtml, false);
    assert.equal(starter.effective.allowCustomCss, false);
    assert.equal(starter.effective.maxCustomCertificates, 0);
    assert.equal(starter.effective.allowBatchEmission, false);
    assert.equal(starter.effective.maxBatchSize, 1);
    assert.equal(starter.effective.allowCustomBankSignatories, false);
    assert.equal(starter.effective.maxSignatories, 2);

    const standard = resolveEffectiveCertificateGovernance('STANDARD', {
      editableFamilies: ['CERTIFICADOS'],
    });
    assert.equal(standard.effective.allowEditHtml, true);
    assert.equal(standard.effective.allowCustomCss, false);
    assert.equal(standard.effective.maxCustomCertificates, 3);
    assert.equal(standard.effective.allowBatchEmission, true);
    assert.equal(standard.effective.maxBatchSize, 50);
    assert.equal(standard.effective.allowCustomHeaderFooter, false);
    assert.equal(standard.effective.allowCustomBankSignatories, true);
    assert.equal(standard.effective.maxSignatories, 3);

    const premium = resolveEffectiveCertificateGovernance('PREMIUM', {
      editableFamilies: ['CERTIFICADOS'],
    });
    assert.equal(premium.effective.allowEditHtml, true);
    assert.equal(premium.effective.allowCustomCss, true);
    assert.equal(premium.effective.maxCustomCertificates, 15);
    assert.equal(premium.effective.maxBatchSize, 200);
    assert.equal(premium.effective.allowCustomHeaderFooter, true);
    assert.equal(premium.effective.maxSignatories, 8);

    const enterprise = resolveEffectiveCertificateGovernance('ENTERPRISE', {
      editableFamilies: ['CERTIFICADOS'],
    });
    assert.equal(enterprise.effective.maxCustomCertificates, null);
    assert.equal(enterprise.effective.maxBatchSize, 500);
  });

  it('applies SuperAdmin per-tenant overrides and enforces safety invariants', () => {
    const customStarter = resolveEffectiveCertificateGovernance('STARTER', {
      editableFamilies: ['CERTIFICADOS'],
      certificateGovernance: {
        usePlanDefaults: false,
        allowEditHtml: true,
        allowCustomCss: false,
        maxCustomCertificates: 5,
        allowBatchEmission: true,
        maxBatchSize: 40,
      },
    });
    assert.equal(customStarter.isOverridden, true);
    assert.equal(customStarter.effective.allowEditHtml, true);
    assert.equal(customStarter.effective.maxCustomCertificates, 5);
    assert.equal(customStarter.effective.maxBatchSize, 40);

    // Master lock on family CERTIFICADOS disables HTML/CSS/custom even on ENTERPRISE while keeping batch emission
    const lockedEnterprise = resolveEffectiveCertificateGovernance('ENTERPRISE', {
      editableFamilies: ['BOLETIN_PERIODO'],
    });
    assert.equal(lockedEnterprise.familyEditable, false);
    assert.equal(lockedEnterprise.effective.allowEditHtml, false);
    assert.equal(lockedEnterprise.effective.allowCustomCss, false);
    assert.equal(lockedEnterprise.effective.maxCustomCertificates, 0);
    assert.equal(lockedEnterprise.effective.allowBatchEmission, true);
    assert.equal(lockedEnterprise.effective.maxBatchSize, 500);
  });
});

describe('certificate-enrollment eligibility rules', () => {
  it('restricts CERTIFICADO_UNIVERSIDAD to grade 11 / CLEI 6 with GRADUADO or PROMOVIDO status', () => {
    const okGrad = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CERTIFICADO_UNIVERSIDAD',
      enrollmentStatus: 'GRADUADO',
      simatGradeCode: '11',
      gradeName: 'UNDECIMO',
      academicYearCode: 2026,
    });
    assert.equal(okGrad.eligible, true);

    const okProm11 = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CERTIFICADO_UNIVERSIDAD',
      enrollmentStatus: 'PROMOVIDO',
      simatGradeCode: '11',
      gradeName: 'UNDECIMO',
      academicYearCode: 2025,
    });
    assert.equal(okProm11.eligible, true);

    const blockedGrade10 = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CERTIFICADO_UNIVERSIDAD',
      enrollmentStatus: 'PROMOVIDO',
      simatGradeCode: '10',
      gradeName: 'DECIMO',
      academicYearCode: 2025,
    });
    assert.equal(blockedGrade10.eligible, false);
    assert.match(blockedGrade10.blockReason || '', /grado 11/i);

    const blockedActive11 = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CERTIFICADO_UNIVERSIDAD',
      enrollmentStatus: 'MATRICULADO',
      simatGradeCode: '11',
      gradeName: 'UNDECIMO',
      academicYearCode: 2026,
    });
    assert.equal(blockedActive11.eligible, false);
    assert.match(blockedActive11.blockReason || '', /GRADUADO|PROMOVIDO/i);
  });

  it('enforces promotion, enrollment, previous years and hourly intensity eligibility', () => {
    const promoActive = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CERTIFICADO_PROMOCION',
      enrollmentStatus: 'MATRICULADO',
      simatGradeCode: '08',
      gradeName: 'OCTAVO',
      academicYearCode: 2026,
    });
    assert.equal(promoActive.eligible, false);

    const promoRetired = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CERTIFICADO_PROMOCION',
      enrollmentStatus: 'RETIRADO',
      simatGradeCode: '08',
      gradeName: 'OCTAVO',
      academicYearCode: 2026,
    });
    assert.equal(promoRetired.eligible, false);

    const matRetired = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CONSTANCIA_MATRICULA',
      enrollmentStatus: 'RETIRADO',
      simatGradeCode: '08',
      gradeName: 'OCTAVO',
      academicYearCode: 2026,
    });
    assert.equal(matRetired.eligible, true);

    const matInscrito = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CONSTANCIA_MATRICULA',
      enrollmentStatus: 'INSCRITO',
      simatGradeCode: '08',
      gradeName: 'OCTAVO',
      academicYearCode: 2026,
    });
    assert.equal(matInscrito.eligible, false);

    const ihsZero = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CONSTANCIA_INTENSIDAD_HORARIA',
      enrollmentStatus: 'MATRICULADO',
      simatGradeCode: '08',
      gradeName: 'OCTAVO',
      academicYearCode: 2026,
      weeklyHoursTotal: 0,
    });
    assert.equal(ihsZero.eligible, false);

    const prevZero = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'CONSTANCIA_ANIOS_ANTERIORES',
      enrollmentStatus: 'MATRICULADO',
      simatGradeCode: '08',
      gradeName: 'OCTAVO',
      academicYearCode: 2026,
      eligiblePreviousYearsCount: 0,
      previousYearsFilter: 'PROMOTED_ONLY',
    });
    assert.equal(prevZero.eligible, false);

    const fichaInscrito = evaluateCertificateEnrollmentEligibility({
      certificateCode: 'FICHA_MATRICULA',
      enrollmentStatus: 'INSCRITO',
      simatGradeCode: '06',
      gradeName: 'SEXTO',
      academicYearCode: 2027,
    });
    assert.equal(fichaInscrito.eligible, true);
  });
});

describe('certificate-print-layout (defaults, bounds and nested template options)', () => {
  it('resolves canonical defaults and preserves valid custom printLayout values', () => {
    const def = resolveCertificatePrintLayout(undefined);
    assert.deepEqual(def, DEFAULT_CERTIFICATE_PRINT_LAYOUT);

    const custom = resolveCertificatePrintLayout({
      fitToOnePage: false,
      marginPreset: 'NARROW',
      scalePct: 88,
      fontSizePx: 10.5,
      lineHeight: 1.25,
      paragraphGapPx: 4,
      tableCellPaddingY: 2,
      signatureTopGapPx: 8,
      framePaddingPx: 8,
      signatureAnchor: 'FLOW',
    });
    assert.equal(custom.fitToOnePage, false);
    assert.equal(custom.marginPreset, 'NARROW');
    assert.equal(custom.scalePct, 88);
    assert.equal(custom.fontSizePx, 10.5);
    assert.equal(custom.tableCellPaddingY, 2);
    assert.equal(custom.signatureAnchor, 'FLOW');
  });

  it('falls back safely when out-of-range values are supplied and nests cleanly inside template options', () => {
    const invalid = resolveCertificatePrintLayout({ scalePct: 20, fontSizePx: 99 });
    assert.deepEqual(invalid, DEFAULT_CERTIFICATE_PRINT_LAYOUT);

    const opts = resolveCertificateTemplateOptions({
      showDoubleBorder: true,
      printLayout: {
        marginPreset: 'NARROW',
        fontSizePx: 10,
        paragraphGapPx: 5,
        signatureAnchor: 'FLOW',
      },
    });
    assert.equal(opts.showDoubleBorder, true);
    assert.equal(opts.printLayout.marginPreset, 'NARROW');
    assert.equal(opts.printLayout.fontSizePx, 10);
    assert.equal(opts.printLayout.paragraphGapPx, 5);
    assert.equal(opts.printLayout.signatureAnchor, 'FLOW');
    assert.equal(opts.printLayout.fitToOnePage, true);
    assert.equal(opts.printLayout.scalePct, 100);
  });
});
