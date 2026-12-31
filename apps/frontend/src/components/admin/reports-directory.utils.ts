import { REPORT_CATEGORIES } from '@cincod/shared-types';
import type { TenantReportItem } from './tenant-reports-config-manager';

const FAVORITES_STORAGE_PREFIX = 'cincod:favorite-reports:v1:';

function buildFavoritesKey(scopeKey: string): string {
  const clean = scopeKey.trim() || 'default';
  return `${FAVORITES_STORAGE_PREFIX}${clean}`;
}

export function normalizeReportSearchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Filtra informes por múltiples términos de búsqueda (insensible a acentos y mayúsculas),
 * verificando coincidencia contra nombre, código, categoría, módulo y ambas descripciones.
 */
export function filterReportsByQuery(
  reports: TenantReportItem[],
  query: string,
): TenantReportItem[] {
  const normalized = normalizeReportSearchText(query);
  if (!normalized) return reports;
  const terms = normalized.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return reports;

  return reports.filter((r) => {
    const haystack = normalizeReportSearchText(
      [
        r.name,
        r.code,
        r.category,
        r.categoryLabel,
        r.moduleName,
        r.moduleCode ?? '',
        r.systemDescription,
        r.customDescription ?? '',
      ].join(' '),
    );
    return terms.every((term) => haystack.includes(term));
  });
}

export interface ReportCategoryGroup {
  category: string;
  label: string;
  sortOrder: number;
  items: TenantReportItem[];
}

/**
 * Agrupa los informes por categoría respetando el orden canónico de `REPORT_CATEGORIES`
 * y el `sortOrder` interno de cada informe.
 */
export function groupReportsByCategory(reports: TenantReportItem[]): ReportCategoryGroup[] {
  const orderMap = new Map<string, number>();
  for (const cat of REPORT_CATEGORIES) {
    orderMap.set(cat.code, cat.sortOrder);
  }

  const map = new Map<string, ReportCategoryGroup>();
  for (const rep of reports) {
    const existing = map.get(rep.category);
    if (existing) {
      existing.items.push(rep);
    } else {
      map.set(rep.category, {
        category: rep.category,
        label: rep.categoryLabel || rep.category,
        sortOrder: orderMap.get(rep.category) ?? 999,
        items: [rep],
      });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'es'))
    .map((g) => ({
      ...g,
      items: [...g.items].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'),
      ),
    }));
}

export function readFavoriteReports(scopeKey: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(buildFavoritesKey(scopeKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c): c is string => typeof c === 'string' && c.length > 0);
  } catch {
    return [];
  }
}

export function saveFavoriteReports(scopeKey: string, codes: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(buildFavoritesKey(scopeKey), JSON.stringify(codes));
  } catch {
    // Ignorar errores de cuota o modo privado
  }
}

export function toggleFavoriteReportCode(current: string[], code: string): string[] {
  if (current.includes(code)) {
    return current.filter((c) => c !== code);
  }
  return [...current, code];
}
