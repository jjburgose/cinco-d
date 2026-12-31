'use client';

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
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
import type { CertificateVariableMeta } from '@cincod/shared-types';

export interface CertificateCodeEditorHandle {
  insertAtCursor: (snippet: string) => void;
  focus: () => void;
}

interface CertificateCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  language: 'html' | 'css';
  variables?: readonly CertificateVariableMeta[];
  readOnly?: boolean;
  minHeight?: string;
  maxHeight?: string;
  placeholder?: string;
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

function buildEditorTheme(minHeight: string, maxHeight: string) {
  return EditorView.theme({
    '&': {
      fontSize: '12.5px',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      backgroundColor: '#0f172a',
      color: '#e2e8f0',
      borderRadius: '0.75rem',
      border: '1px solid #1e293b',
      overflow: 'hidden',
    },
    '&.cm-focused': {
      outline: '2px solid var(--brand-primary, #1e3a8a)',
      outlineOffset: '1px',
    },
    '.cm-scroller': {
      minHeight,
      maxHeight,
      overflow: 'auto',
      lineHeight: '1.6',
    },
    '.cm-content': {
      padding: '10px 4px',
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
      color: '#e2e8f0',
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
      backgroundColor: 'rgba(56, 189, 248, 0.18)',
      color: '#7dd3fc',
      borderRadius: '3px',
      padding: '0 2px',
      fontWeight: '600',
    },
    '.cm-mustache-block': {
      backgroundColor: 'rgba(251, 191, 36, 0.18)',
      color: '#fcd34d',
      borderRadius: '3px',
      padding: '0 2px',
      fontWeight: '700',
    },
    '.cm-tooltip.cm-tooltip-autocomplete': {
      backgroundColor: '#0f172a',
      border: '1px solid #334155',
      borderRadius: '8px',
      color: '#f8fafc',
      boxShadow: '0 10px 25px rgba(0,0,0,0.4)',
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
      fontSize: '11px',
      borderRadius: '4px',
    },
  }, { dark: true });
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
    minHeight = '420px',
    maxHeight = '620px',
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const variablesRef = useRef(variables);
  const readOnlyCompartment = useRef(new Compartment());
  const languageCompartment = useRef(new Compartment());
  const isInternalChangeRef = useRef(false);

  onChangeRef.current = onChange;
  variablesRef.current = variables;

  useImperativeHandle(
    ref,
    () => ({
      insertAtCursor(snippet: string) {
        const view = viewRef.current;
        if (!view || readOnly) return;
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: snippet },
          selection: { anchor: from + snippet.length },
          scrollIntoView: true,
        });
        view.focus();
      },
      focus() {
        viewRef.current?.focus();
      },
    }),
    [readOnly],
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

    const langExt = language === 'css' ? css() : html({ autoCloseTags: true });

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
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        languageCompartment.current.of(langExt),
        readOnlyCompartment.current.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        ...(language === 'html'
          ? [
              mustacheHighlighterPlugin,
              autocompletion({
                override: [mustacheCompletions],
                activateOnTyping: true,
                maxRenderedOptions: 40,
              }),
            ]
          : []),
        keymap.of([
          ...defaultKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...searchKeymap,
          indentWithTab,
        ]),
        buildEditorTheme(minHeight, maxHeight),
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
    // Recrear solo si cambia el lenguaje o dimensiones estructurales
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, minHeight, maxHeight]);

  // Sincronizar cambios externos de `value` (al elegir otra plantilla o restaurar)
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

  return <div ref={containerRef} className="w-full" />;
});
