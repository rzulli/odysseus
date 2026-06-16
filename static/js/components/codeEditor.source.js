import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';

console.debug('[CodeEditor] loading');

function getLanguageForPath(path) {
  const lower = String(path || '').toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.txt') || lower.endsWith('.log')) return 'plain';
  // TODO: add richer support for .gd, .tscn, .tres, .godot, and .import.
  return 'plain';
}

function languageExtensionForPath(path) {
  switch (getLanguageForPath(path)) {
    case 'markdown':
      return markdown();
    case 'json':
      return json();
    default:
      return [];
  }
}

function codeEditorTheme() {
  return EditorView.theme({
    '&': {
      height: '100%',
      minHeight: '0',
      backgroundColor: 'transparent',
      color: 'var(--fg)',
      fontFamily: '\'Fira Code\', monospace',
    },
    '.cm-scroller': {
      fontFamily: '\'Fira Code\', monospace',
      lineHeight: '1.55',
      overflow: 'auto',
    },
    '.cm-gutters': {
      backgroundColor: 'color-mix(in srgb, var(--bg) 90%, var(--panel) 10%)',
      color: 'color-mix(in srgb, var(--fg) 55%, transparent)',
      border: 'none',
      borderRight: '1px solid var(--border)',
      minHeight: '100%',
    },
    '.cm-gutterElement': {
      paddingLeft: '10px',
      paddingRight: '10px',
    },
    '.cm-content': {
      padding: '12px 0',
      caretColor: 'var(--fg)',
    },
    '.cm-line': {
      paddingLeft: '12px',
      paddingRight: '12px',
    },
    '.cm-focused': {
      outline: 'none',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--fg)',
    },
    '.cm-activeLine': {
      backgroundColor: 'color-mix(in srgb, var(--red) 8%, transparent)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'color-mix(in srgb, var(--red) 10%, transparent)',
      color: 'var(--fg)',
    },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
      backgroundColor: 'color-mix(in srgb, var(--red) 24%, transparent) !important',
    },
  }, { dark: false });
}

const editorTheme = codeEditorTheme();

function destroyState(state) {
  if (!state?.view) return;
  state.view.destroy();
  state.view = null;
  if (state.container) {
    state.container.innerHTML = '';
    state.container.classList.remove('odysseus-code-editor-host');
  }
}

function createEditorState({
  container,
  value = '',
  path = '',
  readOnly = false,
  onChange,
} = {}) {
  const languageCompartment = new Compartment();
  const readOnlyCompartment = new Compartment();
  const editableCompartment = new Compartment();
  const state = {
    view: null,
    container,
    onChange: typeof onChange === 'function' ? onChange : null,
    lastCommittedValue: String(value ?? ''),
    suppressNextChange: false,
    languageCompartment,
    readOnlyCompartment,
    editableCompartment,
  };

  const extensions = [
    editorTheme,
    lineNumbers(),
    highlightActiveLineGutter(),
    history(),
    drawSelection(),
    dropCursor(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    keymap.of([
      ...defaultKeymap,
      ...historyKeymap,
      indentWithTab,
    ]),
    editableCompartment.of(EditorView.editable.of(!readOnly)),
    EditorView.lineWrapping,
    languageCompartment.of(languageExtensionForPath(path)),
    readOnlyCompartment.of(EditorState.readOnly.of(!!readOnly)),
    EditorView.updateListener.of((update) => {
      if (!update.docChanged || !state.view) return;
      if (state.suppressNextChange) {
        state.suppressNextChange = false;
        return;
      }
      const nextValue = update.state.doc.toString();
      state.onChange?.({
        value: nextValue,
        dirty: nextValue !== state.lastCommittedValue,
      });
    }),
  ];

  const initialState = EditorState.create({
    doc: String(value ?? ''),
    extensions,
  });

  const view = new EditorView({
    state: initialState,
    parent: container,
  });

  state.view = view;
  state.container.classList.add('odysseus-code-editor-host');

  return state;
}

function mount(options = {}) {
  const container = options.container;
  if (!(container instanceof HTMLElement)) {
    throw new Error('OdysseusCodeEditor.mount requires a container element.');
  }
  const existing = container.__odysseusCodeEditorState || null;
  if (existing) {
    destroyState(existing);
  }
  const state = createEditorState(options);
  container.__odysseusCodeEditorState = state;
  return {
    destroy() {
      if (container.__odysseusCodeEditorState === state) {
        delete container.__odysseusCodeEditorState;
      }
      destroyState(state);
    },
    getValue() {
      return state.view ? state.view.state.doc.toString() : state.lastCommittedValue;
    },
    setValue(nextValue = '') {
      if (!state.view) return;
      const valueText = String(nextValue ?? '');
      state.lastCommittedValue = valueText;
      state.suppressNextChange = true;
      state.view.dispatch({
        changes: { from: 0, to: state.view.state.doc.length, insert: valueText },
      });
    },
    setReadOnly(readOnly) {
      if (!state.view) return;
      state.view.dispatch({
        effects: [
          state.readOnlyCompartment.reconfigure(EditorState.readOnly.of(!!readOnly)),
          state.editableCompartment.reconfigure(EditorView.editable.of(!readOnly)),
        ],
      });
    },
    setLanguageByPath(nextPath) {
      if (!state.view) return;
      state.view.dispatch({
        effects: state.languageCompartment.reconfigure(languageExtensionForPath(nextPath)),
      });
    },
    focus() {
      state.view?.focus();
    },
    commit(value = null) {
      state.lastCommittedValue = value == null ? (state.view ? state.view.state.doc.toString() : state.lastCommittedValue) : String(value);
    },
  };
}

function destroy(instance) {
  instance?.destroy?.();
}

function getValue(instance) {
  return instance?.getValue?.() ?? '';
}

function setValue(instance, value) {
  instance?.setValue?.(value);
}

function setReadOnly(instance, readOnly) {
  instance?.setReadOnly?.(readOnly);
}

function setLanguageByPath(instance, path) {
  instance?.setLanguageByPath?.(path);
}

function focus(instance) {
  instance?.focus?.();
}

window.OdysseusCodeEditor = {
  mount,
  destroy,
  getValue,
  setValue,
  setReadOnly,
  setLanguageByPath,
  focus,
  getLanguageForPath,
};

console.debug('[CodeEditor] ready');
