'use client';

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo as cmRedo,
  undo as cmUndo,
} from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html, htmlLanguage } from '@codemirror/lang-html';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import {
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from '@codemirror/search';
import { Compartment, EditorState, RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CornerDownLeft,
  Italic,
  List,
  Moon,
  Pilcrow,
  Redo2,
  Search,
  Sparkles,
  Sun,
  Table2,
  Underline,
  Undo2,
} from 'lucide-react';
import type { CertificateVariableMeta } from '@cincod/shared-types';

export interface CertificateCodeEditorHandle {
  insertAtCursor: (snippet: string) => void;
  wrapSelection: (before: string, after: string, placeholder?: string) => void;
  openSearch: () => void;
  formatCode: () => void;
  focus: () => void;
}

interface CertificateCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  language: 'html' | 'css';
  variables?: readonly CertificateVariableMeta[];
  readOnly?: boolean;
  showToolbar?: boolean;
  minHeight?: string;
  maxHeight?: string;
}

const MUSTACHE_REGEX = /\{\{[^}]+\}\}/g;
const mustacheBlockDeco = Decoration.mark({ class: 'cm-mustache-block' });
const mustacheVarDeco = Decoration.mark({ class: 'cm-mustache-var' });

function buildMustacheDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.doc.sliceString(from, to);
    MUSTACHE_REGEX.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = MUSTACHE_REGEX.exec(text)) !== null) {
      const start = from + m.index;
      const end = start + m[0].length;
      const isBlock = /^\{\{\s*(#|\/|else\b)/.test(m[0]);
      builder.add(start, end, isBlock ? mustacheBlockDeco : mustacheVarDeco);
    }
  }
  return builder.finish();
}

const mustacheHighlighterPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildMustacheDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildMustacheDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const lightHighlightStyle = HighlightStyle.define([
  { tag: [t.angleBracket, t.punctuation], color: '#475569' },
  { tag: t.tagName, color: '#0369a1', fontWeight: '700' },
  { tag: t.attributeName, color: '#7c3aed', fontWeight: '600' },
  { tag: [t.attributeValue, t.string], color: '#15803d' },
  { tag: t.comment, color: '#64748b', fontStyle: 'italic' },
  { tag: [t.propertyName, t.variableName], color: '#0369a1' },
  { tag: [t.className, t.labelName], color: '#7c3aed', fontWeight: '600' },
  { tag: [t.keyword, t.definitionKeyword], color: '#b45309', fontWeight: '700' },
  { tag: [t.number, t.unit, t.color], color: '#be123c' },
]);

const darkHighlightStyle = HighlightStyle.define([
  { tag: [t.angleBracket, t.punctuation], color: '#94a3b8' },
  { tag: t.tagName, color: '#38bdf8', fontWeight: '700' },
  { tag: t.attributeName, color: '#c084fc', fontWeight: '600' },
  { tag: [t.attributeValue, t.string], color: '#4ade80' },
  { tag: t.comment, color: '#64748b', fontStyle: 'italic' },
  { tag: [t.propertyName, t.variableName], color: '#7dd3fc' },
  { tag: [t.className, t.labelName], color: '#c084fc', fontWeight: '600' },
  { tag: [t.keyword, t.definitionKeyword], color: '#fbbf24', fontWeight: '700' },
  { tag: [t.number, t.unit, t.color], color: '#fb7185' },
]);

function buildLightTheme(minHeight: string, maxHeight: string) {
  return EditorView.theme(
    {
      '&': {
        fontSize: '13px',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        overflow: 'hidden',
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-scroller': {
        minHeight,
        maxHeight,
        overflow: 'auto',
        lineHeight: '1.65',
      },
      '.cm-content': {
        padding: '12px 6px',
        caretColor: '#1d4ed8',
      },
      '.cm-gutters': {
        backgroundColor: '#f8fafc',
        color: '#94a3b8',
        borderRight: '1px solid #e2e8f0',
        paddingRight: '4px',
      },
      '.cm-activeLineGutter': {
        backgroundColor: '#e2e8f0',
        color: '#0f172a',
        fontWeight: '600',
      },
      '.cm-activeLine': {
        backgroundColor: 'rgba(59, 130, 246, 0.06)',
      },
      '.cm-selectionBackground, ::selection': {
        backgroundColor: 'rgba(59, 130, 246, 0.22) !important',
      },
      '.cm-cursor': {
        borderLeftColor: '#1d4ed8',
        borderLeftWidth: '2px',
      },
      '.cm-mustache-var': {
        backgroundColor: '#e0f2fe',
        color: '#0369a1',
        borderRadius: '4px',
        padding: '1px 3px',
        fontWeight: '700',
      },
      '.cm-mustache-block': {
        backgroundColor: '#fef3c7',
        color: '#b45309',
        borderRadius: '4px',
        padding: '1px 3px',
        fontWeight: '700',
      },
      '.cm-tooltip.cm-tooltip-autocomplete': {
        backgroundColor: '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        color: '#0f172a',
        boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
      },
      '.cm-tooltip-autocomplete ul li[aria-selected]': {
        backgroundColor: '#1e3a8a',
        color: '#ffffff',
      },
      '.cm-completionDetail': {
        color: '#64748b',
        fontSize: '11px',
        marginLeft: '8px',
      },
      '.cm-tooltip-autocomplete ul li[aria-selected] .cm-completionDetail': {
        color: '#dbeafe',
      },
      '.cm-panels': {
        backgroundColor: '#f8fafc',
        color: '#0f172a',
        borderBottom: '1px solid #e2e8f0',
      },
      '.cm-search input, .cm-search button': {
        fontSize: '11.5px',
        borderRadius: '6px',
      },
    },
    { dark: false },
  );
}

function buildDarkTheme(minHeight: string, maxHeight: string) {
  return EditorView.theme(
    {
      '&': {
        fontSize: '13px',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        backgroundColor: '#0f172a',
        color: '#e2e8f0',
        overflow: 'hidden',
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-scroller': {
        minHeight,
        maxHeight,
        overflow: 'auto',
        lineHeight: '1.65',
      },
      '.cm-content': {
        padding: '12px 6px',
        caretColor: '#38bdf8',
      },
      '.cm-gutters': {
        backgroundColor: '#020617',
        color: '#64748b',
        borderRight: '1px solid #1e293b',
        paddingRight: '4px',
      },
      '.cm-activeLineGutter': {
        backgroundColor: '#1e293b',
        color: '#f8fafc',
      },
      '.cm-activeLine': {
        backgroundColor: 'rgba(56, 189, 248, 0.08)',
      },
      '.cm-selectionBackground, ::selection': {
        backgroundColor: 'rgba(56, 189, 248, 0.28) !important',
      },
      '.cm-cursor': {
        borderLeftColor: '#38bdf8',
        borderLeftWidth: '2px',
      },
      '.cm-mustache-var': {
        backgroundColor: 'rgba(56, 189, 248, 0.2)',
        color: '#7dd3fc',
        borderRadius: '4px',
        padding: '1px 3px',
        fontWeight: '700',
      },
      '.cm-mustache-block': {
        backgroundColor: 'rgba(251, 191, 36, 0.2)',
        color: '#fcd34d',
        borderRadius: '4px',
        padding: '1px 3px',
        fontWeight: '700',
      },
      '.cm-tooltip.cm-tooltip-autocomplete': {
        backgroundColor: '#0f172a',
        border: '1px solid #334155',
        borderRadius: '8px',
        color: '#f8fafc',
        boxShadow: '0 10px 25px rgba(0,0,0,0.45)',
      },
      '.cm-tooltip-autocomplete ul li[aria-selected]': {
        backgroundColor: '#1e3a8a',
        color: '#ffffff',
      },
      '.cm-completionDetail': {
        color: '#94a3b8',
        fontSize: '11px',
        marginLeft: '8px',
      },
      '.cm-panels': {
        backgroundColor: '#1e293b',
        color: '#f8fafc',
      },
      '.cm-search input, .cm-search button': {
        fontSize: '11.5px',
        borderRadius: '6px',
      },
    },
    { dark: true },
  );
}

const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function formatHtmlWithMustache(raw: string): string {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .replace(/>\s*</g, '>\n<')
    .split('\n')
    .map((l) => l.trim());

  let indent = 0;
  const formatted: string[] = [];

  for (const line of lines) {
    if (!line) {
      if (formatted.length > 0 && formatted[formatted.length - 1] !== '') {
        formatted.push('');
      }
      continue;
    }

    const startsWithClosingTag = /^<\/[a-zA-Z]/.test(line);
    const startsWithClosingMustache = /^\{\{\s*(\/|else\b)/.test(line);

    if (startsWithClosingTag || startsWithClosingMustache) {
      indent = Math.max(0, indent - 1);
    }

    formatted.push(`${'  '.repeat(indent)}${line}`);

    const opensMustache =
      /^\{\{\s*(#|else\b)/.test(line) && !/\{\{\s*\/[^}]+\}\}\s*$/.test(line);
    const openTagMatch = line.match(/^<([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/);
    const opensHtmlBlock =
      Boolean(openTagMatch) &&
      !VOID_HTML_TAGS.has((openTagMatch?.[1] ?? '').toLowerCase()) &&
      !/\/>$/.test(line) &&
      !new RegExp(`</${openTagMatch?.[1]}\\s*>$`, 'i').test(line);

    if (opensMustache || opensHtmlBlock) {
      indent += 1;
    }
  }

  return formatted.join('\n').trim();
}

export const CertificateCodeEditor = forwardRef<
  CertificateCodeEditorHandle,
  CertificateCodeEditorProps
>(function CertificateCodeEditor(
  {
    value,
    onChange,
    language,
    variables = [],
    readOnly = false,
    showToolbar = true,
    minHeight = '480px',
    maxHeight = '660px',
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const variablesRef = useRef(variables);
  const readOnlyCompartment = useRef(new Compartment());
  const languageCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const isInternalChangeRef = useRef(false);

  const [themeMode, setThemeMode] = useState<'light' | 'dark'>('light');

  onChangeRef.current = onChange;
  variablesRef.current = variables;

  const insertAtCursor = (snippet: string) => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: snippet },
      selection: { anchor: from + snippet.length },
      scrollIntoView: true,
    });
    view.focus();
  };

  const wrapSelection = (before: string, after: string, placeholder = 'texto') => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, to);
    const inner = selected || placeholder;
    const inserted = `${before}${inner}${after}`;
    view.dispatch({
      changes: { from, to, insert: inserted },
      selection: {
        anchor: from + before.length,
        head: from + before.length + inner.length,
      },
      scrollIntoView: true,
    });
    view.focus();
  };

  const handleOpenSearch = () => {
    const view = viewRef.current;
    if (!view) return;
    openSearchPanel(view);
    view.focus();
  };

  const handleFormatCode = () => {
    const view = viewRef.current;
    if (!view || readOnly || language !== 'html') return;
    const current = view.state.doc.toString();
    const formatted = formatHtmlWithMustache(current);
    if (formatted !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: formatted },
      });
    }
    view.focus();
  };

  useImperativeHandle(
    ref,
    () => ({
      insertAtCursor,
      wrapSelection,
      openSearch: handleOpenSearch,
      formatCode: handleFormatCode,
      focus() {
        viewRef.current?.focus();
      },
    }),
    [readOnly, language],
  );

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    const mustacheCompletions = (context: CompletionContext): CompletionResult | null => {
      const before = context.matchBefore(/\{\{[a-zA-Z0-9_#./-]*$/);
      if (!before) return null;
      const vars = variablesRef.current;
      if (!vars || vars.length === 0) return null;

      const options: Completion[] = vars.map((v) => ({
        label: v.token,
        detail: v.label,
        info: `${v.description} (Ej: ${v.example})`,
        type: v.token.startsWith('{{#') ? 'keyword' : 'variable',
        apply: v.token,
      }));

      return {
        from: before.from,
        options,
        validFor: /^\{\{[a-zA-Z0-9_#./-]*$/,
      };
    };

    const langExt =
      language === 'css'
        ? css()
        : [
            html({ autoCloseTags: true, matchClosingTags: true }),
            htmlLanguage.data.of({ autocomplete: mustacheCompletions }),
          ];

    const initialThemeExt =
      themeMode === 'dark'
        ? [buildDarkTheme(minHeight, maxHeight), syntaxHighlighting(darkHighlightStyle)]
        : [buildLightTheme(minHeight, maxHeight), syntaxHighlighting(lightHighlightStyle)];

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        foldGutter(),
        indentOnInput(),
        bracketMatching(),
        highlightSelectionMatches(),
        search({ top: true }),
        EditorView.lineWrapping,
        languageCompartment.current.of(langExt),
        themeCompartment.current.of(initialThemeExt),
        readOnlyCompartment.current.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        ...(language === 'html'
          ? [
              mustacheHighlighterPlugin,
              autocompletion({
                activateOnTyping: true,
                maxRenderedOptions: 40,
              }),
            ]
          : [autocompletion()]),
        keymap.of([
          ...defaultKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...searchKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            isInternalChangeRef.current = true;
            onChangeRef.current(update.state.doc.toString());
            isInternalChangeRef.current = false;
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, minHeight, maxHeight]);

  // Actualizar tema claro/oscuro en caliente sin perder historial ni cursor
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const nextThemeExt =
      themeMode === 'dark'
        ? [buildDarkTheme(minHeight, maxHeight), syntaxHighlighting(darkHighlightStyle)]
        : [buildLightTheme(minHeight, maxHeight), syntaxHighlighting(lightHighlightStyle)];
    view.dispatch({
      effects: themeCompartment.current.reconfigure(nextThemeExt),
    });
  }, [themeMode, minHeight, maxHeight]);

  // Sincronizar cambios externos (ej. cambio de plantilla o restaurar predeterminado)
  useEffect(() => {
    const view = viewRef.current;
    if (!view || isInternalChangeRef.current) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  // Sincronizar modo solo lectura
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartment.current.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  const toolbarBtnClass =
    'inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-200/80 hover:text-slate-950 disabled:opacity-40';

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15">
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <div className="flex flex-wrap items-center gap-0.5">
            {language === 'html' ? (
              <>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => viewRef.current && cmUndo(viewRef.current)}
                  className={toolbarBtnClass}
                  title="Deshacer (Ctrl+Z)"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => viewRef.current && cmRedo(viewRef.current)}
                  className={toolbarBtnClass}
                  title="Rehacer (Ctrl+Y)"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>

                <span className="mx-1 h-4 w-px bg-slate-300" />

                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => wrapSelection('<strong>', '</strong>', 'texto en negrita')}
                  className={toolbarBtnClass}
                  title="Negrita (<strong>)"
                >
                  <Bold className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => wrapSelection('<em>', '</em>', 'texto en cursiva')}
                  className={toolbarBtnClass}
                  title="Cursiva (<em>)"
                >
                  <Italic className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => wrapSelection('<u>', '</u>', 'texto subrayado')}
                  className={toolbarBtnClass}
                  title="Subrayado (<u>)"
                >
                  <Underline className="h-3.5 w-3.5" />
                </button>

                <span className="mx-1 h-4 w-px bg-slate-300" />

                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    wrapSelection('<div class="cert-paragraph">\n  ', '\n</div>', 'Contenido del párrafo...')
                  }
                  className={toolbarBtnClass}
                  title="Párrafo institucional (<div class='cert-paragraph'>)"
                >
                  <Pilcrow className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Párrafo</span>
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => insertAtCursor('<br/>\n')}
                  className={toolbarBtnClass}
                  title="Salto de línea (<br/>)"
                >
                  <CornerDownLeft className="h-3.5 w-3.5" />
                </button>

                <span className="mx-1 h-4 w-px bg-slate-300" />

                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    wrapSelection('<div style="text-align: left;">', '</div>', 'Texto alineado')
                  }
                  className={toolbarBtnClass}
                  title="Alinear a la izquierda"
                >
                  <AlignLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    wrapSelection('<div style="text-align: center;">', '</div>', 'Texto centrado')
                  }
                  className={toolbarBtnClass}
                  title="Centrar texto"
                >
                  <AlignCenter className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    wrapSelection('<div style="text-align: right;">', '</div>', 'Texto a la derecha')
                  }
                  className={toolbarBtnClass}
                  title="Alinear a la derecha"
                >
                  <AlignRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    wrapSelection('<div style="text-align: justify;">', '</div>', 'Texto justificado')
                  }
                  className={toolbarBtnClass}
                  title="Justificar texto"
                >
                  <AlignJustify className="h-3.5 w-3.5" />
                </button>

                <span className="mx-1 h-4 w-px bg-slate-300" />

                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    insertAtCursor(
                      '\n<ul style="margin: 8px 0 12px 22px; font-size: 12px;">\n  <li>Elemento 1</li>\n  <li>Elemento 2</li>\n</ul>\n',
                    )
                  }
                  className={toolbarBtnClass}
                  title="Insertar lista HTML (<ul>)"
                >
                  <List className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    insertAtCursor(
                      '\n<table class="cert-table">\n  <thead>\n    <tr>\n      <th class="left">Columna 1</th>\n      <th class="center">Columna 2</th>\n    </tr>\n  </thead>\n  <tbody>\n    <tr>\n      <td class="left">Dato 1</td>\n      <td class="center">Dato 2</td>\n    </tr>\n  </tbody>\n</table>\n',
                    )
                  }
                  className={toolbarBtnClass}
                  title="Insertar tabla HTML (<table class='cert-table'>)"
                >
                  <Table2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Tabla</span>
                </button>

                <span className="mx-1 h-4 w-px bg-slate-300" />

                <button
                  type="button"
                  disabled={readOnly}
                  onClick={handleFormatCode}
                  className={toolbarBtnClass}
                  title="Formatear e indentar código HTML"
                >
                  <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                  <span className="hidden md:inline">Formatear HTML</span>
                </button>
              </>
            ) : (
              <span className="px-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                Editor CSS
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleOpenSearch}
              className={toolbarBtnClass}
              title="Buscar y reemplazar (Ctrl+F)"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Buscar</span>
            </button>
            <button
              type="button"
              onClick={() => setThemeMode((prev) => (prev === 'light' ? 'dark' : 'light'))}
              className={toolbarBtnClass}
              title={themeMode === 'light' ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro'}
            >
              {themeMode === 'light' ? (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Oscuro</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-600" />
                  <span className="hidden sm:inline">Claro</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <div ref={containerRef} className="w-full" />
    </div>
  );
});
