import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterReportsByQuery,
  groupReportsByCategory,
  readFavoriteReports,
  saveFavoriteReports,
  toggleFavoriteReportCode,
} from '../reports-directory.utils';
import type { TenantReportItem } from '../tenant-reports-config-manager';

function makeReport(overrides: Partial<TenantReportItem>): TenantReportItem {
  return {
    code: 'REP_BASE',
    name: 'Informe Base',
    category: 'BOLETINES',
    categoryLabel: 'Boletines 5D',
    moduleCode: 'grades_5d',
    moduleName: 'Calificaciones 5D',
    moduleEnabledInTenant: true,
    systemDescription: 'Descripción estándar del informe.',
    customDescription: null,
    documentKind: 'BOLETIN_PERIODO',
    targetTab: 'REPORT_CARDS',
    isImplemented: true,
    isEnabled: true,
    effectivelyVisible: true,
    sortOrder: 1,
    ...overrides,
  };
}

describe('reports-directory.utils', () => {
  const sampleReports: TenantReportItem[] = [
    makeReport({
      code: 'PLANILLA_ASISTENCIA',
      name: 'Planilla de Asistencia',
      category: 'PLANILLAS',
      categoryLabel: 'Planillas Docentes',
      systemDescription: 'Listado diario de asistencia por grupo.',
      sortOrder: 2,
    }),
    makeReport({
      code: 'BOLETIN_PERIODO',
      name: 'Boletín 5D por Periodo',
      category: 'BOLETINES',
      categoryLabel: 'Boletines 5D',
      systemDescription: 'Informe académico valorativo por desempeño.',
      customDescription: 'Entregar en reunión de padres de familia.',
      sortOrder: 1,
    }),
    makeReport({
      code: 'CERTIFICADO_ESTUDIO',
      name: 'Certificado de Estudio QR',
      category: 'CERTIFICADOS',
      categoryLabel: 'Certificados y Constancias',
      systemDescription: 'Constancia oficial con código QR verificable.',
      sortOrder: 1,
    }),
  ];

  it('filtra por múltiples términos sin distinguir tildes ni mayúsculas incluyendo nota institucional', () => {
    const byAccent = filterReportsByQuery(sampleReports, 'boletin desempeno');
    assert.deepEqual(
      byAccent.map((r) => r.code),
      ['BOLETIN_PERIODO'],
    );

    const byCustomDesc = filterReportsByQuery(sampleReports, 'reunion padres');
    assert.deepEqual(
      byCustomDesc.map((r) => r.code),
      ['BOLETIN_PERIODO'],
    );

    const byCodeAndCategory = filterReportsByQuery(sampleReports, 'qr constancias');
    assert.deepEqual(
      byCodeAndCategory.map((r) => r.code),
      ['CERTIFICADO_ESTUDIO'],
    );

    assert.equal(filterReportsByQuery(sampleReports, '   ').length, 3);
  });

  it('agrupa por categoría en orden canónico de REPORT_CATEGORIES', () => {
    const groups = groupReportsByCategory(sampleReports);
    assert.deepEqual(
      groups.map((g) => g.category),
      ['BOLETINES', 'CERTIFICADOS', 'PLANILLAS'],
    );
    assert.equal(groups[0]?.items[0]?.code, 'BOLETIN_PERIODO');
  });

  it('alterna y persiste favoritos aislados por usuario/colegio en localStorage', () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };

    try {
      const scopeA = 'demo:user1';
      const scopeB = 'demo:user2';

      let favs = toggleFavoriteReportCode([], 'BOLETIN_PERIODO');
      favs = toggleFavoriteReportCode(favs, 'CERTIFICADO_ESTUDIO');
      saveFavoriteReports(scopeA, favs);

      assert.deepEqual(readFavoriteReports(scopeA), ['BOLETIN_PERIODO', 'CERTIFICADO_ESTUDIO']);
      assert.deepEqual(readFavoriteReports(scopeB), []);

      favs = toggleFavoriteReportCode(favs, 'BOLETIN_PERIODO');
      saveFavoriteReports(scopeA, favs);
      assert.deepEqual(readFavoriteReports(scopeA), ['CERTIFICADO_ESTUDIO']);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});
