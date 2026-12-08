import { faChevronDown, faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { useEffect, useRef, type MutableRefObject } from "react";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import {
  bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, syntaxHighlighting, syntaxTree,
} from "@codemirror/language";
import { linter, lintKeymap } from "@codemirror/lint";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec, type Extension } from "@codemirror/state";
import {
  Decoration, drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers, MatchDecorator,
  placeholder as placeholderText, ViewPlugin, type DecorationSet, type ViewUpdate,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { maskPlaceholders } from "../json";
import type { RawLang } from "../types";
import type { VarMap } from "../variables";

const LANGS: Record<RawLang, () => Extension> = {
  json: () => json(),
  xml: () => xml(),
  html: () => html(),
  javascript: () => javascript(),
  text: () => [],
};

// Colors are CSS variables, so light and dark follow the app theme.
const highlight = HighlightStyle.define([
  { tag: [t.propertyName, t.attributeName], color: "var(--syn-key)" },
  { tag: [t.string, t.attributeValue], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null], color: "var(--syn-number)" },
  { tag: [t.keyword, t.tagName], color: "var(--syn-keyword)" },
  { tag: t.comment, color: "var(--text-muted)", fontStyle: "italic" },
]);

/** Font Awesome chevron for the fold gutter. */
function foldMarker(open: boolean): HTMLElement {
  const [width, height, , , path] = (open ? faChevronDown : faChevronRight).icon;
  const el = document.createElement("span");
  el.title = open ? "Collapse" : "Expand";
  el.innerHTML = `<svg class="cm-chevron" viewBox="0 0 ${width} ${height}"><path fill="currentColor" d="${String(path)}"/></svg>`;
  return el;
}

const jsonLinter = linter((view) => {
  const text = view.state.doc.toString();
  if (!text.trim()) return [];
  const masked = maskPlaceholders(text);
  try {
    JSON.parse(masked);
    return [];
  } catch (e) {
    let from = -1;
    syntaxTree(view.state).iterate({
      enter: (n) => {
        if (from < 0 && n.type.isError) from = n.from;
      },
    });
    if (from < 0) from = Number(/position (\d+)/.exec(String(e))?.[1] ?? 0);
    from = Math.max(0, Math.min(from, text.length - 1));
    return [{ from, to: from + 1, severity: "error", message: e instanceof Error ? e.message : String(e) }];
  }
});

/** Colors every `{{name}}` by whether it has a value. Values are never shown. */
function variableMarks(vars: VarMap): Extension {
  const matcher = new MatchDecorator({
    regexp: /\{\{\s*([^{}]+?)\s*\}\}/g,
    decoration: (m) => {
      const known = m[1] in vars;
      return Decoration.mark({
        class: known ? "cm-var" : "cm-var cm-var-missing",
        attributes: { title: known ? "Variable" : "Variable not set" },
      });
    },
  });
  return ViewPlugin.fromClass(
    class {
      marks: DecorationSet;
      constructor(view: EditorView) {
        this.marks = matcher.createDeco(view);
      }
      update(u: ViewUpdate) {
        this.marks = matcher.updateDeco(u, this.marks);
      }
    },
    { decorations: (p) => p.marks },
  );
}

/** Suggests variable names after `{{`. */
const completeVariables = (vars: MutableRefObject<VarMap | undefined>) => (ctx: CompletionContext) => {
  const open = ctx.matchBefore(/\{\{\s*[^{}\s]*/);
  if (!open || !vars.current) return null;
  const from = open.from + /^\{\{\s*/.exec(open.text)![0].length;
  return {
    from,
    options: Object.keys(vars.current).map((name) => ({
      label: name,
      type: "variable",
      apply: (view: EditorView, _c: unknown, start: number, end: number) => {
        // Reuse braces that auto-closing already typed.
        const have = /^\}{0,2}/.exec(view.state.sliceDoc(end, end + 2))![0].length;
        view.dispatch({
          changes: { from: start, to: end + have, insert: `${name}}}` },
          selection: { anchor: start + name.length + 2 },
          userEvent: "input.complete",
        });
      },
    })),
  };
};

interface Props {
  value: string;
  lang: RawLang;
  /** Omit to make the editor read-only. */
  onChange?: (value: string) => void;
  /** Enables `{{variable}}` suggestions and highlighting. */
  vars?: VarMap;
  placeholder?: string;
  wrap?: boolean;
  /** Receives the editor instance, for toolbar actions such as folding. */
  viewRef?: MutableRefObject<EditorView | null>;
}

/** Large documents are shown as plain text to stay responsive. */
const HIGHLIGHT_LIMIT = 2_000_000;

export function CodeEditor({ value, lang, onChange, vars, placeholder, wrap, viewRef }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const varsRef = useRef(vars);
  varsRef.current = vars;
  const parts = useRef({ lang: new Compartment(), vars: new Compartment(), wrap: new Compartment() }).current;
  const readOnly = !onChange;

  const langExt = (): Extension =>
    value.length > HIGHLIGHT_LIMIT ? [] : [LANGS[lang](), lang === "json" && !readOnly ? jsonLinter : []];

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          // Ctrl+Enter is "send" for the app, so the editor must not insert a line.
          Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => true }])),
          lineNumbers(),
          foldGutter({ markerDOM: foldMarker }),
          drawSelection(),
          bracketMatching(),
          highlightSelectionMatches(),
          search({ top: true }),
          syntaxHighlighting(highlight),
          parts.lang.of(langExt()),
          parts.vars.of(vars ? variableMarks(vars) : []),
          parts.wrap.of(wrap ? EditorView.lineWrapping : []),
          readOnly
            ? [EditorState.readOnly.of(true)]
            : [
                history(),
                indentOnInput(),
                closeBrackets(),
                highlightActiveLine(),
                autocompletion({ override: [completeVariables(varsRef)] }),
                placeholder ? placeholderText(placeholder) : [],
              ],
          keymap.of([
            ...closeBracketsKeymap, ...completionKeymap, ...searchKeymap, ...foldKeymap,
            ...lintKeymap, ...historyKeymap, ...defaultKeymap, ...(readOnly ? [] : [indentWithTab]),
          ]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) changeRef.current?.(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    if (viewRef) viewRef.current = v;
    return () => {
      v.destroy();
      view.current = null;
      if (viewRef) viewRef.current = null;
    };
    // The editor is created once; later prop changes are applied below.
  }, []);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value)
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: parts.lang.reconfigure(langExt()) });
  }, [lang]);

  useEffect(() => {
    view.current?.dispatch({ effects: parts.vars.reconfigure(vars ? variableMarks(vars) : []) });
  }, [vars]);

  useEffect(() => {
    view.current?.dispatch({ effects: parts.wrap.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap]);

  return <div className="code-editor" ref={host} />;
}
