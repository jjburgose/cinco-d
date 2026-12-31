import { escapeHtml } from './pdf-renderer.service';

/**
 * Sanitiza HTML de plantillas personalizadas (CUSTOM_MUSTACHE_SAFE y Certificados Editables)
 * eliminando scripts, iframes, manejadores inline (on*) y esquemas ejecutables.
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

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function lookupPath(scopes: Array<Record<string, unknown>>, rawPath: string): unknown {
  let path = rawPath.trim();
  if (path === '.' || path === 'this') {
    const top = scopes[scopes.length - 1];
    return top && Object.prototype.hasOwnProperty.call(top, '.') ? top['.'] : top;
  }

  // Soporte opcional para prefijo "../" (buscar en ámbito padre explícito)
  let maxScopeIdx = scopes.length - 1;
  while (path.startsWith('../') && maxScopeIdx > 0) {
    path = path.slice(3);
    maxScopeIdx -= 1;
  }

  const parts = path.split('.').filter(Boolean);
  if (parts.length === 0 || parts.some((p) => FORBIDDEN_KEYS.has(p))) {
    return undefined;
  }

  for (let i = maxScopeIdx; i >= 0; i -= 1) {
    let cur: unknown = scopes[i];
    let found = true;
    for (const part of parts) {
      if (
        cur !== null &&
        cur !== undefined &&
        typeof cur === 'object' &&
        Object.prototype.hasOwnProperty.call(cur, part)
      ) {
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

type AstNode =
  | { type: 'text'; value: string }
  | { type: 'var'; path: string }
  | {
      type: 'block';
      kind: 'if' | 'unless' | 'each';
      path: string;
      children: AstNode[];
      elseChildren: AstNode[];
    };

export interface TemplateValidationIssue {
  severity: 'error' | 'warning';
  message: string;
}

const TAG_REGEX = /\{\{\s*(#(if|unless|each)\s+([@a-zA-Z0-9_./-]+)|\/(if|unless|each)|else|([@a-zA-Z0-9_./-]+))\s*\}\}/g;

function parseMustacheAst(template: string): {
  nodes: AstNode[];
  issues: TemplateValidationIssue[];
  referencedPaths: Set<string>;
} {
  const root: AstNode[] = [];
  const issues: TemplateValidationIssue[] = [];
  const referencedPaths = new Set<string>();

  type StackFrame = {
    node: Extract<AstNode, { type: 'block' }>;
    inElse: boolean;
  };
  const stack: StackFrame[] = [];

  const currentList = (): AstNode[] => {
    if (stack.length === 0) return root;
    const top = stack[stack.length - 1];
    return top.inElse ? top.node.elseChildren : top.node.children;
  };

  let lastIndex = 0;
  TAG_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TAG_REGEX.exec(template)) !== null) {
    if (match.index > lastIndex) {
      currentList().push({ type: 'text', value: template.slice(lastIndex, match.index) });
    }
    lastIndex = TAG_REGEX.lastIndex;

    const fullTag = match[1].trim();
    const openKind = match[2] as 'if' | 'unless' | 'each' | undefined;
    const openPath = match[3];
    const closeKind = match[4] as 'if' | 'unless' | 'each' | undefined;
    const varPath = match[5];

    if (openKind && openPath) {
      referencedPaths.add(openPath);
      const blockNode: Extract<AstNode, { type: 'block' }> = {
        type: 'block',
        kind: openKind,
        path: openPath,
        children: [],
        elseChildren: [],
      };
      currentList().push(blockNode);
      stack.push({ node: blockNode, inElse: false });
    } else if (fullTag === 'else') {
      if (stack.length === 0) {
        issues.push({
          severity: 'error',
          message: 'Se encontró {{else}} fuera de un bloque {{#if}}, {{#unless}} o {{#each}}.',
        });
      } else if (stack[stack.length - 1].inElse) {
        issues.push({
          severity: 'error',
          message: `Bloque {{#${stack[stack.length - 1].node.kind} ${stack[stack.length - 1].node.path}}} tiene más de un {{else}}.`,
        });
      } else {
        stack[stack.length - 1].inElse = true;
      }
    } else if (closeKind) {
      if (stack.length === 0) {
        issues.push({
          severity: 'error',
          message: `Se encontró cierre inesperado {{/${closeKind}}} sin bloque abierto.`,
        });
      } else {
        const top = stack[stack.length - 1];
        if (top.node.kind !== closeKind) {
          issues.push({
            severity: 'error',
            message: `Cierre incorrecto {{/${closeKind}}}: se esperaba {{/${top.node.kind}}} para ${top.node.path}.`,
          });
        } else {
          stack.pop();
        }
      }
    } else if (varPath) {
      referencedPaths.add(varPath);
      currentList().push({ type: 'var', path: varPath });
    }
  }

  if (lastIndex < template.length) {
    currentList().push({ type: 'text', value: template.slice(lastIndex) });
  }

  while (stack.length > 0) {
    const unclosed = stack.pop()!;
    issues.push({
      severity: 'error',
      message: `Bloque {{#${unclosed.node.kind} ${unclosed.node.path}}} no fue cerrado con {{/${unclosed.node.kind}}}.`,
    });
  }

  return { nodes: root, issues, referencedPaths };
}

function evaluateAst(
  nodes: AstNode[],
  scopes: Array<Record<string, unknown>>,
  depth = 0,
): string {
  if (depth > 16) return '';
  let out = '';

  for (const node of nodes) {
    if (node.type === 'text') {
      out += node.value;
    } else if (node.type === 'var') {
      const val = lookupPath(scopes, node.path);
      if (val !== null && val !== undefined && typeof val !== 'object') {
        out += escapeHtml(String(val));
      }
    } else if (node.type === 'block') {
      const val = lookupPath(scopes, node.path);
      if (node.kind === 'if') {
        out += isTruthy(val)
          ? evaluateAst(node.children, scopes, depth + 1)
          : evaluateAst(node.elseChildren, scopes, depth + 1);
      } else if (node.kind === 'unless') {
        out += !isTruthy(val)
          ? evaluateAst(node.children, scopes, depth + 1)
          : evaluateAst(node.elseChildren, scopes, depth + 1);
      } else if (node.kind === 'each') {
        if (Array.isArray(val) && val.length > 0) {
          for (let i = 0; i < val.length; i += 1) {
            const item = val[i];
            const itemScope: Record<string, unknown> =
              item && typeof item === 'object' && !Array.isArray(item)
                ? {
                    ...(item as Record<string, unknown>),
                    '@index': i + 1,
                    '@index0': i,
                    '@first': i === 0,
                    '@last': i === val.length - 1,
                    '.': item,
                  }
                : {
                    '.': item,
                    '@index': i + 1,
                    '@index0': i,
                    '@first': i === 0,
                    '@last': i === val.length - 1,
                  };
            out += evaluateAst(node.children, [...scopes, itemScope], depth + 1);
          }
        } else {
          out += evaluateAst(node.elseChildren, scopes, depth + 1);
        }
      }
    }
  }

  return out;
}

/**
 * Evalúa una plantilla segura estilo Mustache sobre un contexto JSON tipado,
 * soportando bloques anidados ({{#if}}, {{#unless}}, {{#each}}, {{else}}),
 * escapando automáticamente todas las interpolaciones y sanitizando el HTML resultante.
 */
export function renderSafeMustacheHtml(
  rawTemplate: string,
  context: Record<string, unknown>,
): string {
  const sanitized = sanitizeCustomHtmlTemplate(rawTemplate);
  const { nodes } = parseMustacheAst(sanitized);
  return evaluateAst(nodes, [context], 0);
}

/**
 * Analiza una plantilla HTML/CSS antes de guardar o previsualizar para advertir sobre
 * bloques sin cerrar, etiquetas bloqueadas por seguridad o variables desconocidas.
 */
export function validateSafeTemplateSyntax(
  rawHtml: string,
  rawCss = '',
  knownVariablePaths?: ReadonlySet<string>,
): TemplateValidationIssue[] {
  const issues: TemplateValidationIssue[] = [];

  if (/<(script|iframe|object|embed|link|meta)\b/i.test(rawHtml)) {
    issues.push({
      severity: 'warning',
      message:
        'Por seguridad se eliminarán automáticamente etiquetas <script>, <iframe>, <object>, <embed>, <link> o <meta>.',
    });
  }
  if (/\son[a-z]+\s*=/i.test(rawHtml) || /(href|src)\s*=\s*["']\s*(?:javascript|vbscript):/i.test(rawHtml)) {
    issues.push({
      severity: 'warning',
      message: 'Los eventos inline (onclick, onerror, etc.) y enlaces javascript: se bloquean automáticamente.',
    });
  }
  if (/@import\b|url\(\s*['"]?\s*https?:\/\/|expression\s*\(/i.test(rawCss)) {
    issues.push({
      severity: 'warning',
      message: 'Las directivas @import, expression() y URLs externas en CSS se bloquean por seguridad.',
    });
  }

  const sanitized = sanitizeCustomHtmlTemplate(rawHtml);
  const { issues: parseIssues, referencedPaths } = parseMustacheAst(sanitized);
  issues.push(...parseIssues);

  if (knownVariablePaths) {
    const builtins = new Set(['@index', '@index0', '@first', '@last', '.', 'this']);
    for (const ref of referencedPaths) {
      const normalized = ref.replace(/^(\.\.\/)+/, '');
      if (builtins.has(normalized)) continue;
      if (!knownVariablePaths.has(normalized)) {
        issues.push({
          severity: 'warning',
          message: `Variable "{{${ref}}}" no figura en el catálogo estándar (se renderizará vacía si no existe en el contexto).`,
        });
      }
    }
  }

  return issues;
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
