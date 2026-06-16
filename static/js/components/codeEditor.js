let bundlePromise = null;

function loadCodeEditorModule() {
  return import('./codeEditor.source.js').then(() => {
    if (!window.OdysseusCodeEditor) {
      throw new Error('CodeMirror module loaded without registering the editor API.');
    }
    return window.OdysseusCodeEditor;
  });
}

export function ensureCodeMirrorBundle() {
  if (window.OdysseusCodeEditor) return Promise.resolve(window.OdysseusCodeEditor);
  if (!bundlePromise) {
    bundlePromise = loadCodeEditorModule().catch((error) => {
      bundlePromise = null;
      throw error;
    });
  }
  return bundlePromise;
}

export function getLanguageForPath(path) {
  const lower = String(path || '').toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.txt') || lower.endsWith('.log')) return 'plain';
  // TODO: add richer support for .gd, .tscn, .tres, .godot, and .import.
  return 'plain';
}

export async function mount(options) {
  await ensureCodeMirrorBundle();
  return window.OdysseusCodeEditor.mount(options);
}

export async function destroy(instance) {
  await ensureCodeMirrorBundle();
  return window.OdysseusCodeEditor.destroy(instance);
}

export async function getValue(instance) {
  await ensureCodeMirrorBundle();
  return window.OdysseusCodeEditor.getValue(instance);
}

export async function setValue(instance, value) {
  await ensureCodeMirrorBundle();
  return window.OdysseusCodeEditor.setValue(instance, value);
}

export async function setReadOnly(instance, readOnly) {
  await ensureCodeMirrorBundle();
  return window.OdysseusCodeEditor.setReadOnly(instance, readOnly);
}

export async function setLanguageByPath(instance, path) {
  await ensureCodeMirrorBundle();
  return window.OdysseusCodeEditor.setLanguageByPath(instance, path);
}

export async function focus(instance) {
  await ensureCodeMirrorBundle();
  return window.OdysseusCodeEditor.focus(instance);
}

window.OdysseusCodeEditorLoader = {
  ensureCodeMirrorBundle,
  getLanguageForPath,
  mount,
  destroy,
  getValue,
  setValue,
  setReadOnly,
  setLanguageByPath,
  focus,
};

export default window.OdysseusCodeEditorLoader;
