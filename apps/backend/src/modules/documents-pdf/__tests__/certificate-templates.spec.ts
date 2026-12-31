import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CERTIFICATE_VARIABLE_CATALOG,
  DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES,
} from '@cincod/shared-types';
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
