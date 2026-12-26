import { escapeHtml } from './pdf-renderer.service';

/**
 * Sanitiza HTML de plantillas personalizadas (CUSTOM_MUSTACHE_SAFE) eliminando
 * scripts, iframes, manejadores inline (on*) y esquemas ejecutables.
 */
export function sanitizeCustomHtmlTemplate(rawHtml: string): string {
  return rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
    .replace(/<embed\b[^>]*>/gi, '')
    .replace(/<link\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript):[^"']*\2/gi, '$1="#"');
}

/**
 * Sanitiza CSS de plantillas personalizadas bloqueando @import externo y URLs HTTP remotas.
 */
export function sanitizeCustomCssTemplate(rawCss: string): string {
  return rawCss
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/url\(\s*['"]?\s*https?:\/\/[^)]*\)/gi, 'none')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/behavior\s*:[^;]+;?/gi, '');
}

function lookupPath(scopes: Array<Record<string, unknown>>, rawPath: string): unknown {
  const path = rawPath.trim();
  if (path === '.' || path === 'this') {
    const top = scopes[scopes.length - 1];
    return top && '.' in top ? top['.'] : top;
  }
  const parts = path.split('.');
  for (let i = scopes.length - 1; i >= 0; i -= 1) {
    let cur: unknown = scopes[i];
    let found = true;
    for (const part of parts) {
      if (cur !== null && cur !== undefined && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[part];
      } else {
        found = false;
        break;
      }
    }
    if (found) return cur;
  }
  return undefined;
}

function isTruthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === '' || value === 0) {
    return false;
  }
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function renderBlock(template: string, scopes: Array<Record<string, unknown>>, depth = 0): string {
  if (depth > 8) return template;

  // 1. {{#each path}}...{{/each}}
  let output = template.replace(
    /\{\{#each\s+([a-zA-Z0-9_.-]+)\s*\}\}([\s\S]*?)\{\{\/each\}\}/g,
    (_m, path: string, inner: string) => {
      const val = lookupPath(scopes, path);
      if (!Array.isArray(val) || val.length === 0) return '';
      return val
        .map((item, index) => {
          const itemScope: Record<string, unknown> =
            item && typeof item === 'object' && !Array.isArray(item)
              ? { ...(item as Record<string, unknown>), '@index': index + 1, '.': item }
              : { '.': item, '@index': index + 1 };
          return renderBlock(inner, [...scopes, itemScope], depth + 1);
        })
        .join('');
    },
  );

  // 2. {{#if path}}...{{else}}...{{/if}} y {{#if path}}...{{/if}}
  output = output.replace(
    /\{\{#if\s+([a-zA-Z0-9_.-]+)\s*\}\}([\s\S]*?)\{\{\/if\}\}/g,
    (_m, path: string, inner: string) => {
      const val = lookupPath(scopes, path);
      const parts = inner.split(/\{\{else\}\}/);
      const branch = isTruthy(val) ? parts[0] : (parts[1] ?? '');
      return renderBlock(branch, scopes, depth + 1);
    },
  );

  // 3. {{#unless path}}...{{/unless}}
  output = output.replace(
    /\{\{#unless\s+([a-zA-Z0-9_.-]+)\s*\}\}([\s\S]*?)\{\{\/unless\}\}/g,
    (_m, path: string, inner: string) => {
      const val = lookupPath(scopes, path);
      return !isTruthy(val) ? renderBlock(inner, scopes, depth + 1) : '';
    },
  );

  // 4. Variables escapadas {{path}}
  output = output.replace(/\{\{\s*([@a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, path: string) => {
    const val = lookupPath(scopes, path);
    if (val === null || val === undefined) return '';
    if (typeof val === 'object') return '';
    return escapeHtml(String(val));
  });

  return output;
}

/**
 * Evalúa una plantilla segura estilo Mustache sobre un contexto JSON tipado,
 * escapando automáticamente todas las interpolaciones y sanitizando el HTML resultante.
 */
export function renderSafeMustacheHtml(
  rawTemplate: string,
  context: Record<string, unknown>,
): string {
  const sanitized = sanitizeCustomHtmlTemplate(rawTemplate);
  return renderBlock(sanitized, [context], 0);
}

/**
 * Reemplaza variables {{clave}} en párrafos de texto plano editables (certificados, cláusulas),
 * escapando los valores y convirtiendo saltos de línea en párrafos HTML seguros.
 */
export function renderSafeEditableParagraphs(
  rawText: string,
  variables: Record<string, string | number | null | undefined>,
): string {
  const interpolated = rawText.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, key: string) => {
    const val = variables[key];
    return val === null || val === undefined ? '' : String(val);
  });

  return interpolated
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\r?\n/g, '<br/>')}</p>`)
    .join('\n');
}
