import uiModule from './ui.js';
import * as Modals from './modalManager.js';
import {
  clearProjectContext,
  getProjectContext,
  setProjectContext,
  subscribeProjectContext,
} from './projectContext.js';
import { makeWindowDraggable } from './windowDrag.js';
import { snapModalToZone } from './tileManager.js';
import { mdToHtml } from './markdown.js';
import {
  actionBar,
  brainFilePicker,
  customSelect,
  emptyState,
  evidenceButton,
  projectCard as renderProjectCardComponent,
  runCard as renderRunCardComponent,
  statusPill,
  confirmDialog,
} from './projectCockpitComponents.js';
import {
  ensureCodeMirrorBundle,
} from './components/codeEditor.js';

const API = window.location.origin;
const PROJECT_TABS = ['overview', 'brain', 'queue', 'runs', 'intelligence'];
const CORE_BRAIN_FILES = [
  'state.md',
  'queue.md',
  'validation.md',
  'architecture.md',
  'decisions.md',
  'changelog.md',
  'instructions.md',
  'sources.md',
  'memory.md',
];

const STATE = {
  projects: [],
  selectedProjectId: null,
  selectedTab: 'overview',
  selectedBrainFile: 'state.md',
  brain: null,
  runs: [],
  selectedRunId: null,
  profiles: [],
  settings: null,
  health: null,
  intelligence: null,
  intelligenceError: null,
  queue: null,
  queueError: null,
  brainEditor: {
    fileName: 'state.md',
    view: 'preview',
    draft: '',
    dirty: false,
    saving: false,
    readOnly: false,
    lastLoaded: '',
    editor: null,
    mountToken: 0,
  },
  busy: false,
  projectFormOpen: false,
  projectSourceType: 'git_clone',
  projectModalActive: false,
  projectContextToken: 0,
  workspaceTab: 'overview',
  workspaceVisible: false,
  workspaceDrawer: null,
};

function esc(value) {
  const text = String(value ?? '');
  return uiModule?.esc
    ? uiModule.esc(text)
    : text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
}

async function fetchJSON(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.headers || {}),
      ...(options.body ? {} : {}),
    },
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const data = await res.json();
      if (data?.detail) {
        detail = typeof data.detail === 'string'
          ? data.detail
          : data.detail?.error || data.detail?.message || JSON.stringify(data.detail);
      }
      else if (data?.message) detail = data.message;
    } catch (_) {}
    throw new Error(detail);
  }
  return await res.json();
}

function modal(id = 'project-cockpit-modal') {
  return document.getElementById(id);
}

function dom(id) {
  return document.getElementById(id);
}

function workspaceView() {
  return dom('project-workspace-view');
}

function workspaceRoot() {
  return dom('project-workspace-root');
}

function selectedProject() {
  return STATE.projects.find((p) => p.id === STATE.selectedProjectId) || null;
}

function currentProjectContext() {
  try {
    return getProjectContext();
  } catch (_) {
    return { lens: 'all_projects', projectId: null, projectName: null };
  }
}

function isWorkspaceVisible() {
  return STATE.workspaceVisible;
}

function setWorkspaceVisible(visible) {
  STATE.workspaceVisible = !!visible;
  const workspace = workspaceView();
  const chat = dom('chat-container');
  document.body.classList.toggle('project-workspace-active', STATE.workspaceVisible);
  if (workspace) {
    workspace.hidden = !STATE.workspaceVisible;
    workspace.classList.toggle('hidden', !STATE.workspaceVisible);
  }
  if (chat) {
    chat.hidden = STATE.workspaceVisible;
    chat.classList.toggle('hidden', STATE.workspaceVisible);
  }
}

function leaveWorkspaceForChat() {
  setWorkspaceVisible(false);
  clearProjectContext();
}

function projectBackendPath(project) {
  return project?.container_path || project?.path || '';
}

function projectDisplayPath(project) {
  return project?.host_path_hint || project?.container_path || project?.path || '';
}

function projectPath(project) {
  return projectBackendPath(project);
}

function projectGitLabel(project) {
  const url = project?.git_url || '';
  const branch = project?.branch || '';
  if (!url && !branch) return 'No Git source';
  return [url || 'Git source unknown', branch ? `branch: ${branch}` : ''].filter(Boolean).join(' · ');
}

function projectSourceLabel(project) {
  switch ((project?.source_type || 'mounted_folder').toLowerCase()) {
    case 'git_clone':
      return 'Git clone';
    case 'demo':
      return 'Demo';
    default:
      return 'Mounted';
  }
}

function projectTypeLabel(project) {
  return String(project?.project_type || 'unknown').replace(/_/g, ' ');
}

function projectCapabilities(project) {
  return project?.capabilities || {};
}

function capabilityList(project) {
  const caps = projectCapabilities(project);
  return Object.keys(caps).map((key) => `${key}: ${caps[key] ? 'yes' : 'no'}`);
}

function isDemoProject(project) {
  return (project?.source_type || '').toLowerCase() === 'demo';
}

function normalizeWarnings(values = []) {
  const seen = new Set();
  const result = [];
  for (const value of values) {
    const text = String(value || '').trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

function projectHealthSummary(project) {
  const brain = project?.brain || {};
  const validationStatus = String(project?.last_validation?.status || 'unknown').toLowerCase();
  if (!brain.exists) return 'Health: brain missing';
  if (validationStatus === 'invalid') return 'Health: validation invalid';
  if (validationStatus === 'unknown') return 'Health: validation unknown';
  return 'Health: ready';
}

function projectCardBadges(project) {
  const brain = project?.brain || {};
  return [
    `Brain: ${brain.exists ? 'ready' : 'missing'}`,
    `Queue: ${brain.queue_count ?? 0}`,
    projectHealthSummary(project),
  ];
}

function projectHeaderSubtitle(project) {
  if (!project) return 'Overview, Brain, runs, and intelligence for the selected project appear here.';
  const bits = [
    projectSourceLabel(project),
    projectDisplayPath(project) ? `Path: ${projectDisplayPath(project)}` : '',
    `Brain: ${project?.brain?.exists ? 'ready' : 'missing'}`,
    `Queue: ${project?.brain?.queue_count ?? 0}`,
    latestRun()?.status ? `Last run: ${latestRun().status}` : 'Last run: none',
  ].filter(Boolean);
  return bits.join(' · ');
}

function setProjectHeader(project) {
  const title = dom('project-detail-title');
  const subtitle = dom('project-detail-subtitle');
  if (title) {
    title.textContent = project?.name || 'Select a project';
  }
  if (subtitle) {
    subtitle.textContent = projectHeaderSubtitle(project);
  }
}

function isProjectContextCurrent(token, projectId) {
  return token === STATE.projectContextToken && projectId === STATE.selectedProjectId;
}

function invalidateProjectContext() {
  STATE.projectContextToken += 1;
  return STATE.projectContextToken;
}

const EDITABLE_BRAIN_FILES = new Set([
  'state.md',
  'queue.md',
  'decisions.md',
  'architecture.md',
  'changelog.md',
  'instructions.md',
  'sources.md',
  'memory.md',
]);

function isEditableBrainFile(name) {
  return EDITABLE_BRAIN_FILES.has(String(name || ''));
}

function browserMarkdown(source) {
  return mdToHtml(String(source || ''));
}

function projectCockpitModal() {
  return dom('project-cockpit-modal');
}

function projectCockpitVisible() {
  const modal = projectCockpitModal();
  if (!modal) return false;
  return !modal.classList.contains('hidden');
}

function brainFilesGrouped(names = []) {
  const groups = {
    core: [],
    handoffs: [],
    reviews: [],
    intelligence: [],
    other: [],
  };
  for (const name of names) {
    if (CORE_BRAIN_FILES.includes(name)) {
      groups.core.push(name);
    } else if (String(name).startsWith('handoffs/')) {
      groups.handoffs.push(name);
    } else if (String(name).startsWith('reviews/')) {
      groups.reviews.push(name);
    } else if (String(name).startsWith('intelligence/')) {
      groups.intelligence.push(name);
    } else {
      groups.other.push(name);
    }
  }
  groups.core = CORE_BRAIN_FILES.filter((name) => groups.core.includes(name));
  return groups;
}

function currentBrainContent() {
  const selected = STATE.selectedBrainFile;
  return STATE.brain?.files?.[selected] || '';
}

function brainEditorState() {
  return STATE.brainEditor;
}

function brainEditorCanEdit() {
  return isEditableBrainFile(brainEditorState().fileName);
}

function brainEditorCurrentValue() {
  const state = brainEditorState();
  return state.editor?.getValue?.() ?? state.draft ?? currentBrainContent();
}

function destroyBrainEditor() {
  const state = brainEditorState();
  if (state.editor?.destroy) {
    try {
      state.editor.destroy();
    } catch (_) {}
  }
  state.editor = null;
  state.mountToken += 1;
}

function setBrainEditorView(view) {
  const state = brainEditorState();
  const nextView = ['preview', 'edit', 'raw'].includes(view) ? view : 'preview';
  state.view = nextView;
}

function syncBrainEditorStatus() {
  const state = brainEditorState();
  const scope = state.panelRoot instanceof HTMLElement ? state.panelRoot : document;
  const statusEl = scope.querySelector?.('[data-brain-status]') || document.querySelector('[data-brain-status]');
  if (statusEl) {
    statusEl.textContent = state.saving
      ? 'Saving...'
      : (state.dirty ? 'Unsaved changes' : 'Saved');
  }
  const metaEl = scope.querySelector?.('[data-brain-file-meta]') || document.querySelector('[data-brain-file-meta]');
  if (metaEl) {
    metaEl.textContent = `${brainEditorCanEdit() ? 'Editable file' : 'Read-only file'} · ${state.dirty ? 'Unsaved changes' : 'Saved'}`;
  }
}

function setBrainDraft(value) {
  const state = brainEditorState();
  state.draft = String(value ?? '');
  state.dirty = state.draft !== state.lastLoaded;
  syncBrainEditorStatus();
}

function commitBrainDraft(value) {
  const state = brainEditorState();
  state.lastLoaded = String(value ?? '');
  state.draft = state.lastLoaded;
  state.dirty = false;
  syncBrainEditorStatus();
}

function setBrainEditorFile(fileName, { force = false } = {}) {
  const state = brainEditorState();
  const nextFile = fileName || 'state.md';
  const isSame = state.fileName === nextFile;
  if (isSame && !force) return Promise.resolve(true);
  const applyFile = () => {
    state.fileName = nextFile;
    state.view = isEditableBrainFile(nextFile) ? state.view : 'preview';
    state.readOnly = !isEditableBrainFile(nextFile);
    state.dirty = false;
    state.lastLoaded = currentBrainContent();
    state.draft = state.lastLoaded;
    destroyBrainEditor();
    STATE.selectedBrainFile = nextFile;
    syncBrainEditorStatus();
    return true;
  };
  if (state.dirty && !force) {
    return confirmDialog('Discard unsaved Brain changes?', {
      confirmText: 'Discard',
      cancelText: 'Keep Editing',
      danger: true,
    }).then((ok) => {
      if (!ok) return false;
      applyFile();
      renderAllPanels();
      return true;
    });
  }
  applyFile();
  renderAllPanels();
  return Promise.resolve(true);
}

async function mountBrainEditorHost(host, { project, fileName, value, readOnly } = {}) {
  if (!(host instanceof HTMLElement)) return null;
  const state = brainEditorState();
  const mountToken = ++state.mountToken;
  if (state.editor) {
    destroyBrainEditor();
  }
  if (state.view !== 'edit' || !window.OdysseusCodeEditorLoader) {
    return null;
  }
  host.innerHTML = '<div class="project-empty project-empty-inline">Loading CodeMirror editor...</div>';
  console.debug('[ProjectCockpit] mounting CodeMirror editor', { projectId: project?.id, fileName, readOnly: !!readOnly });
  try {
    await ensureCodeMirrorBundle();
  } catch (err) {
    host.innerHTML = `<div class="project-empty project-empty-inline">CodeMirror failed to load: ${esc(err.message)}</div>`;
    return null;
  }
  if (mountToken !== state.mountToken || state.view !== 'edit' || !host.isConnected) return null;
  state.editor = window.OdysseusCodeEditor.mount({
    container: host,
    value: String(value ?? ''),
    path: fileName,
    readOnly: !!readOnly,
    onChange: ({ value: nextValue, dirty }) => {
      if (mountToken !== state.mountToken) return;
      state.draft = nextValue;
      state.dirty = !!dirty;
      syncBrainEditorStatus();
    },
  });
  state.editor.setLanguageByPath?.(fileName);
  state.editor.setReadOnly?.(!!readOnly);
  state.editor.focus?.();
  console.debug('[ProjectCockpit] CodeMirror editor ready', { projectId: project?.id, fileName, readOnly: !!readOnly });
  syncBrainEditorStatus();
  return state.editor;
}

async function saveBrainEditor() {
  const project = selectedProject();
  const state = brainEditorState();
  if (!project || !state.fileName || !isEditableBrainFile(state.fileName) || state.saving) return false;
  state.saving = true;
  syncBrainEditorStatus();
  try {
    const content = brainEditorCurrentValue();
    const payload = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/brain/file?name=${encodeURIComponent(state.fileName)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    commitBrainDraft(content);
    state.saving = false;
    if (payload?.project) {
      STATE.projects = STATE.projects.map((item) => item.id === payload.project.id ? payload.project : item);
    }
    await loadProjectBrain();
    return true;
  } catch (err) {
    state.saving = false;
    syncBrainEditorStatus();
    openEvidenceModal({ status: `error: ${err.message}` });
    return false;
  } finally {
    syncBrainEditorStatus();
  }
}

function projectValidationSummary(project) {
  const validation = project?.last_validation || {};
  return validation.status || 'unknown';
}

function projectQueueSummary(project) {
  const counts = STATE.brain?.queue?.counts || {};
  return `NEXT ${counts.NEXT ?? 0} · DOING ${counts.DOING ?? 0} · DONE ${counts.DONE ?? 0} · BLOCKED ${counts.BLOCKED ?? 0}`;
}

function queueHasNextTask() {
  return (STATE.queue?.counts?.NEXT ?? 0) > 0;
}

function updateRunNextButtons() {
  const disabled = !queueHasNextTask();
  const buttons = [
    dom('project-run-next-btn'),
    dom('project-run-next-btn-overview'),
  ].filter(Boolean);
  for (const button of buttons) {
    button.disabled = disabled;
    if (disabled) {
      button.title = 'No NEXT task available';
    } else {
      button.removeAttribute('title');
    }
  }
}

async function activateProject(projectId, projectName) {
  if (!projectId) return;
  STATE.selectedProjectId = projectId;
  STATE.selectedTab = 'overview';
  STATE.workspaceTab = 'overview';
  STATE.selectedBrainFile = 'state.md';
  clearWorkspaceDrawer();
  STATE.brain = null;
  STATE.runs = [];
  STATE.settings = null;
  STATE.health = null;
  STATE.intelligence = null;
  STATE.intelligenceError = null;
  STATE.queue = null;
  STATE.queueError = null;
  setProjectContext({
    lens: 'project',
    projectId,
    projectName: projectName || selectedProject()?.name || null,
  });
  const token = invalidateProjectContext();
  renderAllPanels();
  await loadProjectContext(token, projectId);
}

async function copyText(value) {
  const text = String(value ?? '');
  if (!text) return false;
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  const ok = document.execCommand('copy');
  textarea.remove();
  return ok;
}

function latestRun() {
  return STATE.runs[0] || null;
}

function upsertRunState(run) {
  if (!run?.id) return;
  const nextRuns = [run, ...STATE.runs.filter((item) => item.id !== run.id)];
  nextRuns.sort((a, b) => {
    const aTime = a.updated_at || a.created_at || '';
    const bTime = b.updated_at || b.created_at || '';
    return bTime.localeCompare(aTime);
  });
  STATE.runs = nextRuns;
}

function setBusy(on) {
  STATE.busy = !!on;
  const modalEl = projectCockpitModal();
  if (modalEl) {
    modalEl.setAttribute('aria-busy', STATE.busy ? 'true' : 'false');
  }
  const buttons = [
    dom('project-add-toggle-btn'),
    dom('project-add-submit-btn'),
    dom('project-add-cancel-btn'),
    dom('project-demo-btn'),
    dom('project-analyze-btn'),
    dom('project-run-next-btn'),
    dom('project-review-btn'),
    dom('project-refresh-intelligence-btn'),
    dom('queue-add-task-btn'),
    dom('queue-reload-btn'),
    dom('project-source-select'),
    dom('workspace-add-project-btn'),
    dom('workspace-create-demo-btn'),
    dom('workspace-refresh-btn'),
    dom('workspace-analyze-btn'),
    dom('workspace-run-next-btn'),
    dom('workspace-review-btn'),
    dom('workspace-refresh-intelligence-btn'),
    dom('workspace-exit-project-btn'),
  ].filter(Boolean);
  for (const btn of buttons) {
    btn.disabled = STATE.busy;
  }
}

function sortBrainFiles(files = []) {
  const core = [];
  const handoffs = [];
  const reviews = [];
  const rest = [];
  for (const file of files) {
    if (CORE_BRAIN_FILES.includes(file)) {
      core.push(file);
    } else if (String(file).startsWith('handoffs/')) {
      handoffs.push(file);
    } else if (String(file).startsWith('reviews/')) {
      reviews.push(file);
    } else {
      rest.push(file);
    }
  }
  const coreSorted = CORE_BRAIN_FILES.filter((name) => core.includes(name));
  return {
    core: coreSorted,
    handoffs,
    reviews,
    rest,
  };
}

function sectionText(content, heading) {
  const lines = String(content || '').split(/\r?\n/);
  const needle = `## ${heading}`.toLowerCase();
  let capture = false;
  const collected = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.toLowerCase() === needle) {
      capture = true;
      continue;
    }
    if (capture && /^##\s+/.test(trimmed)) {
      break;
    }
    if (capture) {
      collected.push(line);
    }
  }
  return collected.join('\n').trim();
}

function renderProjectList() {
  const list = dom('project-list');
  if (!list) return;
  if (!STATE.projects.length) {
    list.innerHTML = emptyState('No projects registered yet.');
    return;
  }
  list.innerHTML = STATE.projects.map((project) => {
    const active = project.id === STATE.selectedProjectId ? ' active' : '';
    return `
      ${renderProjectCardComponent({
        ...project,
        source_label: projectSourceLabel(project),
      }, {
        active,
        badges: projectCardBadges(project),
      })}
    `;
  }).join('');

  list.querySelectorAll('.project-card').forEach((button) => {
    button.addEventListener('click', () => {
      void activateProject(button.dataset.projectId, button.querySelector('strong')?.textContent || '');
    });
  });
}

function renderProjectMeta() {
  const meta = dom('project-project-meta');
  const project = selectedProject();
  if (!meta) return;
  if (!project) {
    meta.innerHTML = '';
    return;
  }
  const brain = project.brain || {};
  const validation = project.last_validation || {};
  const run = latestRun();
  const debugBits = [
    `<div class="project-meta-debug-row"><span>Type</span><code>${esc(projectTypeLabel(project))}</code></div>`,
    `<div class="project-meta-debug-row"><span>Backend path</span><code>${esc(projectBackendPath(project))}</code></div>`,
    project?.host_path_hint ? `<div class="project-meta-debug-row"><span>Host path</span><code>${esc(projectDisplayPath(project))}</code></div>` : '',
    `<div class="project-meta-debug-row"><span>Capabilities</span><code>${esc(capabilityList(project).join(' · ') || 'n/a')}</code></div>`,
    `<div class="project-meta-debug-row"><span>Last validation</span><code>${esc(validation.status || 'unknown')}</code></div>`,
    `<div class="project-meta-debug-row"><span>Executor</span><code>${esc(run?.executor || 'Smoke Runner')}</code></div>`,
  ].filter(Boolean);
  meta.innerHTML = [
    `<span>${esc(projectSourceLabel(project))}</span>`,
    `<span>Brain: ${brain.exists ? 'ready' : 'missing'}</span>`,
    `<span>Queue: ${brain.queue_count ?? 0}</span>`,
    `<span>Validation: ${esc(validation.status || 'unknown')}</span>`,
    `<details class="project-meta-drawer">
      <summary>Debug</summary>
      <div class="project-meta-drawer-body">${debugBits.join('')}</div>
    </details>`,
  ].join('');
}

function renderProjectHeader() {
  setProjectHeader(selectedProject());
}

function renderProjectTabs() {
  const tabButtons = dom('project-tab-nav');
  if (!tabButtons) return;
  tabButtons.querySelectorAll('[data-project-tab]').forEach((button) => {
    const active = button.dataset.projectTab === STATE.selectedTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  for (const tab of PROJECT_TABS) {
    const panel = dom(`project-${tab}-panel`);
    if (!panel) continue;
    panel.classList.toggle('hidden', tab !== STATE.selectedTab);
  }
}

function renderProjectForm() {
  const panel = dom('project-add-panel');
  const sourceSelectHost = dom('project-source-select-host');
  const sourceSelect = dom('project-source-select');
  const help = dom('project-source-help');
  const submit = dom('project-add-submit-btn');
  const modeHost = dom('project-mode-select-host');
  if (!panel || !sourceSelectHost || !help || !submit || !modeHost) return;

  sourceSelectHost.innerHTML = customSelect({
    id: 'project-source-select',
    label: 'Source',
    value: STATE.projectSourceType || sourceSelect?.value || 'git_clone',
    options: [
      { value: 'git_clone', label: 'Clone from Git URL' },
      { value: 'mounted_folder', label: 'Use mounted local folder' },
      { value: 'demo', label: 'Create Demo Project' },
    ],
    help: 'Choose where the project comes from.',
    ariaLabel: 'Project source',
  });
  modeHost.innerHTML = customSelect({
    id: 'project-mode-input',
    label: 'Preferred mode',
    value: dom('project-mode-input')?.value || STATE.projects.find((p) => p.id === STATE.selectedProjectId)?.preferred_mode || 'hobby',
    options: [
      { value: 'hobby', label: 'Hobby' },
      { value: 'professional', label: 'Professional' },
    ],
    help: 'Controls the default runner profile for this project.',
    ariaLabel: 'Preferred mode',
  });

  panel.classList.toggle('hidden', !STATE.projectFormOpen);
  if (!STATE.projectFormOpen) return;

  STATE.projectSourceType = dom('project-source-select')?.value || STATE.projectSourceType || 'git_clone';
  const blocks = panel.querySelectorAll('[data-source-fields]');
  blocks.forEach((block) => {
    block.classList.toggle('hidden', block.dataset.sourceFields !== STATE.projectSourceType);
  });

  if (STATE.projectSourceType === 'mounted_folder') {
    help.textContent = 'Use a container path inside the managed projects root or another allowed mount.';
    submit.textContent = 'Add Mounted Project';
  } else if (STATE.projectSourceType === 'demo') {
    help.textContent = 'Create a demo project with a preloaded Brain and smoke-runner validation.';
    submit.textContent = 'Create Demo Project';
  } else {
    help.textContent = 'Clone a repository into the managed projects root.';
    submit.textContent = 'Clone and Add Project';
  }
}

function renderOverviewPanel() {
  const panel = dom('project-overview-panel');
  const project = selectedProject();
  if (!panel) return;
  if (!project) {
    panel.innerHTML = '<div class="project-empty project-empty-large">Select a project to view its overview, Brain, and runs.</div>';
    return;
  }
  const brain = project.brain || {};
  const validation = project.last_validation || {};
  const run = latestRun();
  const settings = STATE.settings || project.settings || {};
  const health = STATE.health || {};
  const healthWarnings = normalizeWarnings(Array.isArray(health.warnings) ? health.warnings : [])
    .filter((warning) => !(warning.toLowerCase() === 'validation not configured' && !health.validation_configured));
  const queueSummary = projectQueueSummary(project);
  const managedSummary = isDemoProject(project)
    ? 'Demo project · Managed by Odysseus'
    : `Managed by Odysseus: ${project.managed_by_odysseus ? 'yes' : 'no'}`;
  panel.innerHTML = `
    <div class="project-overview-grid">
      <article class="project-overview-card">
        <div class="project-overview-kicker">Project</div>
        <div class="project-overview-value">${esc(project.name || project.id)}</div>
        <div class="project-overview-meta">
          ${esc(managedSummary)}
        </div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Paths</div>
        <div class="project-overview-value">Backend path</div>
        <div class="project-overview-meta">
          <div><code>${esc(projectBackendPath(project))}</code></div>
          ${project?.host_path_hint ? `<div>Host path: <code>${esc(projectDisplayPath(project))}</code></div>` : '<div>Host path: n/a</div>'}
        </div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Brain</div>
        <div class="project-overview-value">${brain.exists ? 'Ready' : 'Missing'}</div>
        <div class="project-overview-meta">Queue: ${esc(queueSummary)} · Last updated: ${esc(brain.last_updated_at || 'n/a')}</div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Settings</div>
        <div class="project-overview-value">${esc(settings.preferred_mode || project.preferred_mode || 'hobby')}</div>
        <div class="project-overview-meta">Default validation: ${esc(settings.default_validation || 'n/a')}</div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Source</div>
        <div class="project-overview-value">${esc(project.source_type || 'mounted_folder')}</div>
        <div class="project-overview-meta">${esc(projectGitLabel(project))}</div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Validation</div>
        <div class="project-overview-value">${esc(validation.status || 'unknown')}</div>
        <div class="project-overview-meta">${esc(validation.command || 'No validation command yet')}</div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Executor</div>
        <div class="project-overview-value">${esc(run?.executor || 'Smoke Runner')}</div>
        <div class="project-overview-meta">Mode: ${esc(run?.mode || project.preferred_mode || 'hobby')} · Latest run: ${esc(run?.status || 'none')}</div>
      </article>
    </div>
    <div class="project-overview-summary">
      <div class="project-overview-kicker">State summary</div>
      <div class="project-overview-summary-text">${esc(brain.state_summary || 'No state summary yet')}</div>
    </div>
    <div class="project-overview-summary">
      <div class="project-overview-kicker">Health</div>
      <div class="project-health-list">
        <div class="project-health-row"><span>${health.project_exists ? '✓' : '!'}</span><span>Project path exists</span></div>
        <div class="project-health-row"><span>${health.is_git_repo ? '✓' : '!'}</span><span>Git repo detected</span></div>
        <div class="project-health-row"><span>${health.brain_exists ? '✓' : '!'}</span><span>Brain ready</span></div>
        <div class="project-health-row"><span>${health.queue_parse_ok ? '✓' : '!'}</span><span>Queue parse OK</span></div>
        <div class="project-health-row"><span>${health.validation_configured ? '✓' : '!'}</span><span>${health.validation_configured ? 'Validation configured' : 'Validation not configured'}</span></div>
        ${health.last_run_status ? `<div class="project-health-row"><span>•</span><span>Last run: ${esc(health.last_run_status)}</span></div>` : ''}
        ${healthWarnings.map((warning) => `<div class="project-health-row"><span>!</span><span>${esc(warning)}</span></div>`).join('')}
      </div>
    </div>
    <div class="project-overview-actions">
      <button type="button" id="project-analyze-btn-overview" class="memory-toolbar-btn">Analyze</button>
      <button type="button" id="project-run-next-btn-overview" class="memory-toolbar-btn">Run Next</button>
      <button type="button" id="project-review-btn-overview" class="memory-toolbar-btn">Review</button>
      <button type="button" id="project-path-copy-btn" class="memory-toolbar-btn">Copy path</button>
      <button type="button" id="project-brain-open-btn" class="memory-toolbar-btn">Open Brain</button>
    </div>
  `;

  dom('project-analyze-btn-overview')?.addEventListener('click', () => runProjectAction('analyze'));
  dom('project-run-next-btn-overview')?.addEventListener('click', () => runProjectAction('run-next'));
  dom('project-review-btn-overview')?.addEventListener('click', () => runProjectAction('review'));
  dom('project-path-copy-btn')?.addEventListener('click', async () => {
    const copyValue = project?.host_path_hint || projectBackendPath(project);
    try {
      await copyText(copyValue);
    } catch (_) {}
  });
  dom('project-brain-open-btn')?.addEventListener('click', () => setActiveTab('brain'));
}

function renderBrainPanel() {
  const panel = dom('project-brain-panel');
  const project = selectedProject();
  if (!panel) return;
  if (!project) {
    panel.innerHTML = emptyState('Open Brain to edit project memory.', { large: true });
    return;
  }

  const files = STATE.brain?.files || {};
  const names = Object.keys(files);
  if (!names.length) {
    panel.innerHTML = emptyState('No Brain files yet. Bootstrap the Brain or run Analyze to create the first files.', { large: true });
    return;
  }

  if (!files[STATE.selectedBrainFile]) {
    STATE.selectedBrainFile = names.find((name) => name === 'state.md') || names[0];
  }

  const state = brainEditorState();
  if (state.fileName !== STATE.selectedBrainFile) {
    destroyBrainEditor();
    state.fileName = STATE.selectedBrainFile;
    state.lastLoaded = files[STATE.selectedBrainFile] || '';
    state.draft = state.lastLoaded;
    state.dirty = false;
    state.readOnly = !isEditableBrainFile(state.fileName);
  }
  setBrainEditorView(state.view || 'preview');
  state.readOnly = !isEditableBrainFile(state.fileName);
  const grouped = brainFilesGrouped(names);
  const fileGroups = [
    { title: 'Core', items: grouped.core.map((name) => ({ name, readOnly: !isEditableBrainFile(name) })), empty: 'No core files.' },
    { title: 'Handoffs', items: grouped.handoffs.map((name) => ({ name, readOnly: true })), empty: 'No handoffs yet.' },
    { title: 'Reviews', items: grouped.reviews.map((name) => ({ name, readOnly: true })), empty: 'No reviews yet.' },
    { title: 'Intelligence', items: grouped.intelligence.map((name) => ({ name, readOnly: true })), empty: 'No intelligence files yet.' },
    { title: 'Other files', items: grouped.other.map((name) => ({ name, readOnly: !isEditableBrainFile(name) })), empty: 'No other files.' },
  ].filter((group) => group.items.length || group.title === 'Core');
  const selectedContent = files[STATE.selectedBrainFile] || '';
  const activeContent = state.dirty ? state.draft : selectedContent;
  const previewHtml = browserMarkdown(activeContent);
  const canEdit = isEditableBrainFile(state.fileName);
  state.panelRoot = panel;
  destroyBrainEditor();
  panel.innerHTML = `
    <div class="project-brain-layout">
      ${brainFilePicker({
        groups: fileGroups,
        selected: STATE.selectedBrainFile,
      })}
      <section class="project-brain-view-shell">
        <div class="project-brain-view-head">
          <div>
            <div class="project-brain-view-kicker">Selected file</div>
            <div class="project-brain-view-title">${esc(STATE.selectedBrainFile)}</div>
            <div class="project-brain-view-meta">
              <span data-brain-file-meta>${canEdit ? 'Editable file' : 'Read-only file'} · ${state.dirty ? 'Unsaved changes' : 'Saved'}</span>
              <span class="project-brain-copy-feedback" data-brain-copy-feedback></span>
            </div>
          </div>
          ${actionBar([
            { id: 'brain-copy-btn', label: 'Copy', className: 'memory-toolbar-btn' },
            { id: 'brain-save-btn', label: state.saving ? 'Saving...' : 'Save', className: 'memory-toolbar-btn', disabled: state.saving || !canEdit },
            { id: 'brain-reload-btn', label: 'Reload', className: 'memory-toolbar-btn' },
          ])}
        </div>
        <div class="project-brain-file-viewer">
          <div class="project-brain-tabs" role="tablist" aria-label="Brain file view">
            <button type="button" class="project-brain-tab${state.view === 'preview' ? ' active' : ''}" data-brain-view="preview" aria-pressed="${state.view === 'preview' ? 'true' : 'false'}">Preview</button>
            <button type="button" class="project-brain-tab${state.view === 'edit' ? ' active' : ''}" data-brain-view="edit" aria-pressed="${state.view === 'edit' ? 'true' : 'false'}">Edit</button>
            <button type="button" class="project-brain-tab${state.view === 'raw' ? ' active' : ''}" data-brain-view="raw" aria-pressed="${state.view === 'raw' ? 'true' : 'false'}">Raw</button>
          </div>
          <div class="project-brain-stage">
            ${state.view === 'edit'
              ? `<div class="project-brain-editor-host" data-brain-editor-host aria-label="Brain markdown editor"></div>`
              : state.view === 'raw'
                ? `<pre class="project-brain-raw-view" data-brain-raw-view>${esc(activeContent || 'No content yet.')}</pre>`
                : `<div class="project-brain-preview">${previewHtml || '<p>No content yet.</p>'}</div>`
            }
          </div>
        </div>
      </section>
    </div>
  `;

  panel.querySelectorAll('[data-brain-file]').forEach((button) => {
    button.addEventListener('click', () => {
      void setBrainEditorFile(button.dataset.brainFile);
    });
  });

  panel.querySelectorAll('[data-brain-view]').forEach((button) => {
    button.addEventListener('click', () => {
      setBrainEditorView(button.dataset.brainView);
      renderBrainPanel();
    });
  });
  dom('brain-reload-btn')?.addEventListener('click', async () => {
    await loadProjectBrain();
    state.draft = currentBrainContent();
    state.lastLoaded = currentBrainContent();
    state.dirty = false;
    renderBrainPanel();
  });
  dom('brain-copy-btn')?.addEventListener('click', async () => {
    try {
      const value = state.view === 'edit'
        ? brainEditorCurrentValue()
        : (state.view === 'raw' ? activeContent : activeContent);
      await copyText(value);
      const feedback = panel.querySelector('[data-brain-copy-feedback]');
      if (feedback) {
        feedback.textContent = 'Copied';
        setTimeout(() => {
          if (feedback.isConnected) feedback.textContent = '';
        }, 1500);
      }
      uiModule.showToast?.('Copied');
    } catch (_) {}
  });
  dom('brain-save-btn')?.addEventListener('click', async () => {
    if (!canEdit) return;
    await saveBrainEditor();
  });
  const editorHost = panel.querySelector('[data-brain-editor-host]');
  if (editorHost) {
    void mountBrainEditorHost(editorHost, {
      project,
      fileName: state.fileName,
      value: activeContent,
      readOnly: !canEdit,
    });
  }
  syncBrainEditorStatus();
}

function renderRunsPanel() {
  const panel = dom('project-runs-panel');
  const project = selectedProject();
  if (!panel) return;
  if (!project) {
    panel.innerHTML = emptyState('No runs yet. Run Analyze to create the first run.', { large: true });
    return;
  }
  if (!STATE.runs.length) {
    panel.innerHTML = emptyState('No runs yet. Run Analyze to create the first run.', { large: true });
    return;
  }
  panel.innerHTML = `
    <div class="project-runs-panel-head">
      <div>
        <div class="project-runs-title">Latest Runs</div>
        <div class="project-runs-note">Compact cards for status, action, executor, mode, and validation.</div>
      </div>
    </div>
    <div id="project-runs" class="project-runs">
      ${STATE.runs.map((run) => {
        const active = run.id === STATE.selectedRunId ? ' active' : '';
        const statusClass = `status-${String(run.status || '').toLowerCase()}`;
        const validationStatus = run.validation?.exit_code == null
          ? 'pending'
          : (run.validation.exit_code === 0 ? 'passed' : 'failed');
        const title = run.task_title || run.task_id || run.action || run.id;
        return `
          <article class="project-run-item${active}">
            <div class="project-run-top">
              <div class="project-run-title">${esc(title)}</div>
              ${statusPill(run.status || 'created', { tone: statusClass })}
            </div>
            <div class="project-run-meta project-card-badges">
              <span>Action: ${esc(run.action || '')}</span>
              <span>Executor: ${esc(run.executor || 'Smoke Runner')}</span>
              <span>Mode: ${esc(run.mode || '')}</span>
            </div>
            <div class="project-run-meta project-card-badges">
              <span>Updated: ${esc(run.updated_at || run.created_at || '')}</span>
              <span>Validation: ${esc(validationStatus)}</span>
            </div>
            <div class="project-run-actions">
              <button type="button" data-run-id="${esc(run.id)}">Evidence</button>
              <button type="button" data-run-action="accept" data-run-id="${esc(run.id)}">Accept</button>
              <button type="button" data-run-action="revision" data-run-id="${esc(run.id)}">Revise</button>
              <button type="button" data-run-action="block" data-run-id="${esc(run.id)}">Block</button>
              ${run.review_path ? `<button type="button" data-review-path="${esc(run.review_path)}">Review</button>` : ''}
              ${run.handoff_path ? `<button type="button" data-handoff-path="${esc(run.handoff_path)}">Handoff</button>` : ''}
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;

  panel.querySelectorAll('[data-run-id]').forEach((button) => {
    button.addEventListener('click', () => {
      void openRunEvidence(button.dataset.runId);
    });
  });
  panel.querySelectorAll('[data-review-path]').forEach((button) => {
    button.addEventListener('click', () => {
      void openRunReview(button.dataset.reviewPath);
    });
  });
  panel.querySelectorAll('[data-run-action]').forEach((button) => {
    button.addEventListener('click', () => {
      void updateRunDecision(button.dataset.runId, button.dataset.runAction);
    });
  });
  panel.querySelectorAll('[data-handoff-path]').forEach((button) => {
    button.addEventListener('click', () => {
      openBrainFile(button.dataset.handoffPath);
    });
  });
}

function queueTaskCards(tasks = []) {
  if (!tasks.length) return emptyState('No tasks in this section.', { large: false });
  return tasks.map((task) => {
    const moves = ['NEXT', 'DOING', 'DONE', 'BLOCKED'].filter((section) => section !== task.section);
    return `
      <article class="project-queue-item">
        <div class="project-run-top">
          <div class="project-run-title">${esc(task.id)} — ${esc(task.title)}</div>
          ${statusPill(task.section, { tone: task.section?.toLowerCase() || 'default' })}
        </div>
        <div class="project-run-meta project-card-badges">
          ${task.mode ? `<span>Mode: ${esc(task.mode)}</span>` : ''}
          ${task.validation ? `<span>Validation: ${esc(task.validation)}</span>` : ''}
          ${task.risk ? `<span>Risk: ${esc(task.risk)}</span>` : ''}
        </div>
        <div class="project-run-meta">${esc(task.notes || '')}</div>
        <div class="project-run-actions">
          ${moves.map((section) => `<button type="button" data-queue-move="${esc(task.id)}" data-target-section="${esc(section)}">Move to ${esc(section)}</button>`).join('')}
        </div>
      </article>
    `;
  }).join('');
}

function renderQueuePanel() {
  const panel = dom('project-queue-panel');
  const project = selectedProject();
  if (!panel) return;
  if (!project) {
    panel.innerHTML = emptyState('Select a project to inspect its Queue.', { large: true });
    return;
  }
  const queue = STATE.queue || {};
  const sections = queue.sections || {};
  const tasks = queue.tasks || [];
  const groupNames = ['NEXT', 'DOING', 'DONE', 'BLOCKED'];
  const groupedTasks = groupNames.reduce((acc, section) => {
    acc[section] = tasks.filter((task) => task.section === section);
    return acc;
  }, {});
  const queueError = STATE.queueError ? `<div class="project-empty project-empty-inline">${esc(STATE.queueError)}</div>` : '';
  panel.innerHTML = `
    <div class="project-intelligence-header">
      <div class="project-intelligence-header-copy">
        <div class="project-intelligence-kicker">Queue</div>
        <div class="project-intelligence-header-title">Brain Queue</div>
        <div class="project-intelligence-header-meta">Markdown-first queue lens for ${esc(project.name || project.id)}</div>
      </div>
      ${actionBar([
        { id: 'queue-add-task-btn', label: 'Add Task', className: 'memory-toolbar-btn' },
        { id: 'queue-reload-btn', label: 'Reload', className: 'memory-toolbar-btn' },
        { id: 'queue-copy-path-btn', label: 'Copy path', className: 'memory-toolbar-btn' },
      ])}
    </div>
    <div class="project-queue-summary project-overview-summary">
      <div class="project-overview-kicker">Summary</div>
      <div class="project-overview-summary-text">
        NEXT ${esc(queue.counts?.NEXT ?? 0)} · DOING ${esc(queue.counts?.DOING ?? 0)} · DONE ${esc(queue.counts?.DONE ?? 0)} · BLOCKED ${esc(queue.counts?.BLOCKED ?? 0)}
      </div>
    </div>
    ${queueError}
    <div class="project-queue-grid">
      ${groupNames.map((section) => `
        <section class="project-queue-column">
          <div class="project-queue-column-head">
            <div class="project-queue-column-title">${esc(section)}</div>
            ${statusPill(String(groupedTasks[section]?.length || 0), { tone: 'muted' })}
          </div>
          <div class="project-queue-list">
            ${queueTaskCards(groupedTasks[section])}
          </div>
        </section>
      `).join('')}
    </div>
    <details class="project-detail-raw">
      <summary>Raw queue JSON</summary>
      <pre>${esc(JSON.stringify(queue, null, 2))}</pre>
    </details>
  `;

  panel.querySelectorAll('[data-queue-move]').forEach((button) => {
    button.addEventListener('click', () => {
      void moveQueueTask(button.dataset.queueMove, button.dataset.targetSection);
    });
  });
  dom('queue-add-task-btn')?.addEventListener('click', () => void addQueueTask());
  dom('queue-reload-btn')?.addEventListener('click', () => void loadProjectQueue());
  dom('queue-copy-path-btn')?.addEventListener('click', async () => {
    try {
      await copyText(projectBackendPath(project));
    } catch (_) {}
  });
}

function intelligenceFileForCard(card) {
  const mapping = {
    project_status: 'project_status.md',
    brain_health: 'brain_health.md',
    local_git: 'branch_map.md',
    branch_radar: 'branch_map.md',
    remote_radar: 'remote_radar.md',
    issue_radar: 'issue_radar.md',
    debt_radar: 'debt_radar.md',
    improvements: 'improvement_queue.md',
    review: 'intelligence_review.md',
  };
  return mapping[card] || 'intelligence_review.md';
}

function renderIntelligenceCard({ title, summary, warnings = [], fileKey, badge, raw = {} }, { diagnosticsIndex = null } = {}) {
  const warningHtml = warnings.length
    ? warnings.map((warning) => `<div class="project-intelligence-warning">! ${esc(warning)}</div>`).join('')
    : '<div class="project-intelligence-warning muted">No warnings.</div>';
  return `
    <article class="project-intelligence-card">
      <div class="project-intelligence-card-head">
        <div>
          <div class="project-intelligence-kicker">${esc(badge || 'Intelligence')}</div>
          <div class="project-intelligence-title">${esc(title)}</div>
        </div>
        <div class="project-intelligence-card-actions">
          <button type="button" class="memory-toolbar-btn project-intelligence-open-btn" data-intelligence-file="${esc(intelligenceFileForCard(fileKey))}">Open file</button>
          <button type="button" class="memory-toolbar-btn project-intelligence-diagnostics-btn" data-intelligence-diagnostics-key="${esc(fileKey)}"${diagnosticsIndex == null ? '' : ` data-intelligence-diagnostics-index="${esc(diagnosticsIndex)}"`}>Diagnostics</button>
        </div>
      </div>
      <div class="project-intelligence-summary">${esc(summary || 'n/a')}</div>
      <div class="project-intelligence-warnings">${warningHtml}</div>
    </article>
  `;
}

function renderIntelligencePanel() {
  const panel = dom('project-intelligence-panel');
  const project = selectedProject();
  if (!panel) return;
  if (!project) {
    panel.innerHTML = '<div class="project-empty project-empty-large">Select a project to inspect Project Intelligence.</div>';
    return;
  }

  const intelligence = STATE.intelligence || {};
  const snapshot = intelligence || {};
  const projectStatus = snapshot.project_status || {};
  const brainHealth = snapshot.brain_health || {};
  const git = snapshot.git || {};
  const remote = snapshot.remote || {};
  const issueRadar = snapshot.issue_radar || {};
  const debt = snapshot.debt || {};
  const improvements = snapshot.improvements || {};
  const warnings = Array.isArray(snapshot.warnings) ? snapshot.warnings : [];
  const caps = projectCapabilities(project);
  const showGit = !!caps.git;
  const showRemote = !!caps.github;
  const projectKind = String(project?.project_type || 'unknown').toLowerCase();
  const demoLike = isDemoProject(project) || projectKind === 'unknown';
  const intelligenceError = STATE.intelligenceError ? `<div class="project-empty project-empty-inline">${esc(STATE.intelligenceError)}</div>` : '';
  const diagnostics = [];

  const cards = [];
  cards.push(renderIntelligenceCard({
    title: 'Project Status',
    badge: 'Project',
    summary: `Exists: ${projectStatus.project_exists ? 'yes' : 'no'} · Brain: ${projectStatus.brain_exists ? 'yes' : 'no'} · Queue parse: ${projectStatus.queue_parse_ok ? 'ok' : 'fail'}`,
    warnings: projectStatus.warnings || [],
    fileKey: 'project_status',
    raw: projectStatus,
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Project Status',
    summary: `Exists: ${projectStatus.project_exists ? 'yes' : 'no'} · Brain: ${projectStatus.brain_exists ? 'yes' : 'no'} · Queue parse: ${projectStatus.queue_parse_ok ? 'ok' : 'fail'}`,
    raw: projectStatus,
    source: 'project_status',
    scope: `Project ${project.name || project.id}`,
  }) - 1 }));
  cards.push(renderIntelligenceCard({
    title: 'Brain Health',
    badge: 'Brain',
    summary: `Last updated: ${brainHealth.last_updated_at || 'n/a'} · NEXT: ${brainHealth.queue_count ?? 0} · BLOCKED: ${brainHealth.blocked_count ?? 0}`,
    warnings: brainHealth.warnings || [],
    fileKey: 'brain_health',
    raw: brainHealth,
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Brain Health',
    summary: `Last updated: ${brainHealth.last_updated_at || 'n/a'} · NEXT: ${brainHealth.queue_count ?? 0} · BLOCKED: ${brainHealth.blocked_count ?? 0}`,
    raw: brainHealth,
    source: 'brain_health',
    scope: `Project ${project.name || project.id}`,
  }) - 1 }));
  if (showGit) {
    cards.push(renderIntelligenceCard({
      title: 'Local Git Status',
      badge: 'Git',
      summary: `Branch: ${git.current_branch || 'n/a'} · Dirty: ${git.is_dirty ? 'yes' : 'no'} · Changed files: ${git.changed_files_count ?? 0}`,
      warnings: git.warnings || [],
      fileKey: 'local_git',
      raw: git,
    }, { diagnosticsIndex: diagnostics.push({
      title: 'Local Git Status',
      summary: `Branch: ${git.current_branch || 'n/a'} · Dirty: ${git.is_dirty ? 'yes' : 'no'} · Changed files: ${git.changed_files_count ?? 0}`,
      raw: git,
      source: 'local_git',
      scope: `Project ${project.name || project.id}`,
    }) - 1 }));
    cards.push(renderIntelligenceCard({
      title: 'Branch Radar',
      badge: 'Git',
      summary: `${Array.isArray(git.branches) ? git.branches.length : 0} branch entries collected`,
      warnings: git.warnings || [],
      fileKey: 'branch_radar',
      raw: { branches: git.branches || [] },
    }, { diagnosticsIndex: diagnostics.push({
      title: 'Branch Radar',
      summary: `${Array.isArray(git.branches) ? git.branches.length : 0} branch entries collected`,
      raw: { branches: git.branches || [] },
      source: 'branch_radar',
      scope: `Project ${project.name || project.id}`,
    }) - 1 }));
  } else {
    cards.push(renderIntelligenceCard({
      title: 'Local Git Status',
      badge: 'Git',
      summary: 'Git: not applicable for this project',
      warnings: [],
      fileKey: 'local_git',
      raw: { available: false, reason: 'not applicable' },
    }, { diagnosticsIndex: diagnostics.push({
      title: 'Local Git Status',
      summary: 'Git: not applicable for this project',
      raw: { available: false, reason: 'not applicable' },
      source: 'local_git',
      scope: `Project ${project.name || project.id}`,
    }) - 1 }));
  }
  if (showRemote) {
    cards.push(renderIntelligenceCard({
      title: 'Remote Radar',
      badge: 'Remote',
      summary: remote.status || 'Remote unavailable. Local intelligence still available.',
      warnings: remote.warnings || [],
      fileKey: 'remote_radar',
      raw: remote,
    }, { diagnosticsIndex: diagnostics.push({
      title: 'Remote Radar',
      summary: remote.status || 'Remote unavailable. Local intelligence still available.',
      raw: remote,
      source: 'remote_radar',
      scope: `Project ${project.name || project.id}`,
    }) - 1 }));
    cards.push(renderIntelligenceCard({
      title: 'Issue Radar',
      badge: 'Remote',
      summary: issueRadar.available ? `${Array.isArray(issueRadar.issues) ? issueRadar.issues.length : 0} issues matched` : 'Issue radar unavailable',
      warnings: issueRadar.warnings || [],
      fileKey: 'issue_radar',
      raw: issueRadar,
    }, { diagnosticsIndex: diagnostics.push({
      title: 'Issue Radar',
      summary: issueRadar.available ? `${Array.isArray(issueRadar.issues) ? issueRadar.issues.length : 0} issues matched` : 'Issue radar unavailable',
      raw: issueRadar,
      source: 'issue_radar',
      scope: `Project ${project.name || project.id}`,
    }) - 1 }));
  } else {
    cards.push(renderIntelligenceCard({
      title: 'Remote Radar',
      badge: 'Remote',
      summary: 'Remote: not configured',
      warnings: [],
      fileKey: 'remote_radar',
      raw: { available: false, reason: 'not configured' },
    }, { diagnosticsIndex: diagnostics.push({
      title: 'Remote Radar',
      summary: 'Remote: not configured',
      raw: { available: false, reason: 'not configured' },
      source: 'remote_radar',
      scope: `Project ${project.name || project.id}`,
    }) - 1 }));
    cards.push(renderIntelligenceCard({
      title: 'Issue Radar',
      badge: 'Remote',
      summary: 'Issue Radar is not applicable for this project',
      warnings: [],
      fileKey: 'issue_radar',
      raw: issueRadar,
    }, { diagnosticsIndex: diagnostics.push({
      title: 'Issue Radar',
      summary: 'Issue Radar is not applicable for this project',
      raw: issueRadar,
      source: 'issue_radar',
      scope: `Project ${project.name || project.id}`,
    }) - 1 }));
  }
  cards.push(renderIntelligenceCard({
    title: 'Debt Radar',
    badge: 'Debt',
    summary: demoLike && !showGit
      ? 'Debt Radar is limited for demo projects.'
      : `${Array.isArray(debt.findings) ? debt.findings.length : 0} findings across ${Array.isArray(debt.categories) ? debt.categories.length : 0} categories`,
    warnings: normalizeWarnings(debt.warnings || []),
    fileKey: 'debt_radar',
    raw: debt,
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Debt Radar',
    summary: demoLike && !showGit
      ? 'Debt Radar is limited for demo projects.'
      : `${Array.isArray(debt.findings) ? debt.findings.length : 0} findings across ${Array.isArray(debt.categories) ? debt.categories.length : 0} categories`,
    raw: debt,
    source: 'debt_radar',
    scope: `Project ${project.name || project.id}`,
  }) - 1 }));
  cards.push(renderIntelligenceCard({
    title: 'Suggested Improvements',
    badge: 'Queue',
    summary: `${Array.isArray(improvements.next) ? improvements.next.length : 0} suggestions in NEXT`,
    warnings: warnings.slice(0, 3),
    fileKey: 'improvements',
    raw: improvements,
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Suggested Improvements',
    summary: `${Array.isArray(improvements.next) ? improvements.next.length : 0} suggestions in NEXT`,
    raw: improvements,
    source: 'improvements',
    scope: `Project ${project.name || project.id}`,
  }) - 1 }));

  panel.innerHTML = `
    <div class="project-intelligence-header">
      <div class="project-intelligence-header-copy">
        <div class="project-intelligence-kicker">Project Intelligence</div>
        <div class="project-intelligence-header-title">${esc(project.name || project.id)}</div>
        <div class="project-intelligence-header-meta">
          Type: ${esc(projectTypeLabel(project))} · Capabilities: ${esc(capabilityList(project).join(' · ') || 'n/a')}
        </div>
        <div class="project-intelligence-header-meta">
          ${showGit ? `Branch: ${esc(git.current_branch || 'n/a')} · Dirty: ${git.is_dirty ? 'dirty' : 'clean'} · Changed files: ${esc(git.changed_files_count ?? 0)}` : 'Git: not applicable'}
          ${showRemote ? ` · Remote: ${esc(remote.status || 'n/a')}` : ' · Remote: not configured'}
        </div>
      </div>
      <button type="button" id="project-refresh-intelligence-panel-btn" class="memory-toolbar-btn">Refresh Intelligence</button>
    </div>
    ${intelligenceError}
    <div class="project-intelligence-grid">
      ${cards.join('')}
    </div>
    <div class="project-workspace-drawer-inline">
      <button type="button" id="project-intelligence-diagnostics-btn" class="memory-toolbar-btn">Diagnostics</button>
    </div>
  `;

  panel.querySelectorAll('[data-intelligence-file]').forEach((button) => {
    button.addEventListener('click', () => {
      openBrainFile(button.dataset.intelligenceFile);
    });
  });
  dom('project-refresh-intelligence-panel-btn')?.addEventListener('click', () => {
    void refreshProjectIntelligence();
  });
  panel.querySelectorAll('[data-intelligence-diagnostics-key]').forEach((button) => {
    button.addEventListener('click', () => {
      const payload = intelligenceDiagnosticsPayload(button.dataset.intelligenceDiagnosticsKey, project);
      if (!payload) return;
      openWorkspaceDiagnostics(payload);
    });
  });
  dom('project-intelligence-diagnostics-btn')?.addEventListener('click', () => {
    openWorkspaceDiagnostics({
      title: 'Project Intelligence Snapshot',
      summary: 'Full intelligence snapshot for this project.',
      raw: snapshot,
      source: 'intelligence',
      scope: `Project ${project.name || project.id}`,
    });
  });
}

function workspaceTabButton(tab, label, active) {
  return `<button type="button" class="project-workspace-tab${active ? ' active' : ''}" data-workspace-tab="${esc(tab)}">${esc(label)}</button>`;
}

function workspaceProjectHeader(project) {
  const queue = STATE.queue || {};
  const run = latestRun();
  const hasNextTask = queueHasNextTask();
  return `
    <div class="project-workspace-header">
      <div class="project-workspace-header-top">
        <div style="min-width:0;flex:1 1 auto;">
          <div class="project-workspace-kicker">Project</div>
          <h2 class="project-workspace-title">${esc(project?.name || 'Project')}</h2>
          <div class="project-workspace-subtitle">
            ${esc(projectSourceLabel(project))} · Brain ${project?.brain?.exists ? 'ready' : 'missing'} · Queue ${esc(queue.counts?.NEXT ?? 0)} · Last run ${esc(run?.status || 'none')}
          </div>
        </div>
        <div class="project-workspace-actions">
          <button type="button" id="workspace-analyze-btn" class="memory-toolbar-btn" data-workspace-action="analyze">Analyze</button>
          <button type="button" id="workspace-run-next-btn" class="memory-toolbar-btn" data-workspace-action="run-next"${hasNextTask ? '' : ' disabled title="No NEXT task available"'}>Run Next</button>
          <button type="button" id="workspace-review-btn" class="memory-toolbar-btn" data-workspace-action="review">Review</button>
          <button type="button" id="workspace-refresh-intelligence-btn" class="memory-toolbar-btn" data-workspace-action="refresh-intelligence">Refresh Intelligence</button>
          <button type="button" id="workspace-back-chat-btn" class="memory-toolbar-btn" data-workspace-action="back-chat">Back to Chat</button>
          <button type="button" id="workspace-exit-project-btn" class="memory-toolbar-btn" data-workspace-action="exit-project">Exit Project</button>
        </div>
      </div>
      ${hasNextTask ? '' : '<div class="project-workspace-helper">No NEXT task available</div>'}
      <div class="project-workspace-tabs">
        ${PROJECT_TABS.map((tab) => workspaceTabButton(tab, tab[0].toUpperCase() + tab.slice(1), STATE.workspaceTab === tab)).join('')}
      </div>
    </div>
  `;
}

function workspaceProjectOverview(project) {
  const run = latestRun();
  const brain = project?.brain || STATE.brain || {};
  const validation = project?.last_validation || {};
  const health = STATE.health || {};
  return `
    <div class="project-workspace-card-grid">
      <article class="project-workspace-card">
        <div class="project-workspace-card-title"><strong>${esc(project?.name || project?.id || 'Project')}</strong>${statusPill((project?.preferred_mode || 'hobby').toUpperCase(), { tone: 'mode' })}</div>
        <div class="project-workspace-card-meta">${esc(projectSourceLabel(project))} · ${esc(projectTypeLabel(project))}</div>
        <div class="project-workspace-card-summary">Brain ${brain.exists ? 'ready' : 'missing'} · Queue ${esc(brain.queue_count ?? 0)} · Validation ${esc(validation.status || 'unknown')}</div>
      </article>
      <article class="project-workspace-card">
        <div class="project-workspace-card-title"><strong>Health</strong>${statusPill(projectHealthSummary(project).replace('Health: ', ''), { tone: 'muted' })}</div>
        <div class="project-workspace-card-summary">${esc(health.last_run_status ? `Last run: ${health.last_run_status}` : 'Health snapshot loaded from the project registry.')}</div>
      </article>
      <article class="project-workspace-card">
        <div class="project-workspace-card-title"><strong>Queue</strong>${statusPill(String(STATE.queue?.counts?.NEXT ?? 0), { tone: 'muted' })}</div>
        <div class="project-workspace-card-summary">NEXT ${esc(STATE.queue?.counts?.NEXT ?? 0)} · DOING ${esc(STATE.queue?.counts?.DOING ?? 0)} · DONE ${esc(STATE.queue?.counts?.DONE ?? 0)} · BLOCKED ${esc(STATE.queue?.counts?.BLOCKED ?? 0)}</div>
      </article>
      <article class="project-workspace-card">
        <div class="project-workspace-card-title"><strong>Latest run</strong>${statusPill(run?.status || 'none', { tone: `status-${String(run?.status || '').toLowerCase()}` })}</div>
        <div class="project-workspace-card-summary">${esc(run ? `${run.action || 'run'} · ${run.executor || 'Smoke Runner'} · ${run.mode || ''}` : 'No run yet.')}</div>
      </article>
    </div>
  `;
}

function workspaceProjectBrain(project) {
  const brain = STATE.brain || {};
  const files = brain.files || {};
  const names = Object.keys(files);
  if (!names.length) {
    return emptyState('No Brain files loaded yet.', { large: true });
  }
  const selected = STATE.selectedBrainFile && files[STATE.selectedBrainFile] ? STATE.selectedBrainFile : (names.includes('state.md') ? 'state.md' : names[0]);
  const coreFiles = CORE_BRAIN_FILES.filter((name) => names.includes(name));
  return `
    <div class="project-workspace-grid-2">
      <div class="project-workspace-focus-panel">
        <h3>Brain files</h3>
        <div class="project-workspace-list">
          ${coreFiles.map((name) => `
            <button type="button" class="project-card${name === selected ? ' active' : ''}" data-workspace-brain-file="${esc(name)}">
              <div class="project-card-top"><strong>${esc(name)}</strong>${statusPill(name === selected ? 'Selected' : 'Open', { tone: name === selected ? 'mode' : 'muted' })}</div>
              <div class="project-card-meta">Brain file</div>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="project-workspace-focus-panel">
        <h3>${esc(selected)}</h3>
        <div class="project-workspace-card-summary">${esc(project?.name || project?.id || 'Project')} · ${files[selected] ? 'Loaded' : 'Missing'} · ${isEditableBrainFile(selected) ? 'Editable' : 'Read-only'}</div>
        <details class="project-brain-raw" open>
          <summary>Preview</summary>
          <div class="project-brain-preview">${browserMarkdown(files[selected] || '') || '<p>No content yet.</p>'}</div>
        </details>
        <details class="project-brain-raw">
          <summary>Raw markdown</summary>
          <pre class="project-brain-view">${esc(files[selected] || 'No content yet.')}</pre>
        </details>
      </div>
    </div>
  `;
}

function workspaceProjectQueue() {
  const queue = STATE.queue || {};
  const tasks = queue.tasks || [];
  const sections = ['NEXT', 'DOING', 'DONE', 'BLOCKED'];
  const grouped = sections.reduce((acc, section) => {
    acc[section] = tasks.filter((task) => task.section === section);
    return acc;
  }, {});
  return `
    <div class="project-workspace-focus-panel">
      <div class="project-workspace-card-summary">NEXT ${esc(queue.counts?.NEXT ?? 0)} · DOING ${esc(queue.counts?.DOING ?? 0)} · DONE ${esc(queue.counts?.DONE ?? 0)} · BLOCKED ${esc(queue.counts?.BLOCKED ?? 0)}</div>
    </div>
    <div class="project-queue-grid">
      ${sections.map((section) => `
        <section class="project-queue-column">
          <div class="project-queue-column-head">
            <div class="project-queue-column-title">${esc(section)}</div>
            ${statusPill(String(grouped[section].length), { tone: 'muted' })}
          </div>
          <div class="project-queue-list">${queueTaskCards(grouped[section])}</div>
        </section>
      `).join('')}
    </div>
    <div class="project-workspace-drawer-inline">
      <button type="button" class="memory-toolbar-btn" data-workspace-diagnostics="queue">Diagnostics</button>
    </div>
  `;
}

function workspaceProjectRuns() {
  if (!STATE.runs.length) {
    return emptyState('No runs yet. Run Analyze to create the first run.', { large: true });
  }
  return `
    <div class="project-workspace-list">
      ${STATE.runs.map((run) => renderRunCardComponent(run, { active: run.id === STATE.selectedRunId })).join('')}
    </div>
  `;
}

function workspaceProjectIntelligence(project) {
  const intelligence = STATE.intelligence || {};
  const projectStatus = intelligence.project_status || {};
  const brainHealth = intelligence.brain_health || {};
  const git = intelligence.git || {};
  const remote = intelligence.remote || {};
  const issueRadar = intelligence.issue_radar || {};
  const debt = intelligence.debt || {};
  const improvements = intelligence.improvements || {};
  const warnings = Array.isArray(intelligence.warnings) ? intelligence.warnings : [];
  const caps = projectCapabilities(project);
  const showGit = !!caps.git;
  const showRemote = !!caps.github;
  const demoLike = isDemoProject(project) || String(project?.project_type || 'unknown').toLowerCase() === 'unknown';
  const diagnostics = [];
  const cards = [];
  cards.push(renderIntelligenceCard({
    title: 'Project Status',
    badge: 'Project',
    summary: `Exists: ${projectStatus.project_exists ? 'yes' : 'no'} · Brain: ${projectStatus.brain_exists ? 'yes' : 'no'} · Queue parse: ${projectStatus.queue_parse_ok ? 'ok' : 'fail'}`,
    warnings: projectStatus.warnings || [],
    fileKey: 'project_status',
    raw: projectStatus,
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Project Status',
    summary: `Exists: ${projectStatus.project_exists ? 'yes' : 'no'} · Brain: ${projectStatus.brain_exists ? 'yes' : 'no'} · Queue parse: ${projectStatus.queue_parse_ok ? 'ok' : 'fail'}`,
    raw: projectStatus,
    source: 'project_status',
    scope: `Project ${project?.name || project?.id || 'Project'}`,
  }) - 1 }));
  cards.push(renderIntelligenceCard({
    title: 'Brain Health',
    badge: 'Brain',
    summary: `Last updated: ${brainHealth.last_updated_at || 'n/a'} · NEXT: ${brainHealth.queue_count ?? 0} · BLOCKED: ${brainHealth.blocked_count ?? 0}`,
    warnings: brainHealth.warnings || [],
    fileKey: 'brain_health',
    raw: brainHealth,
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Brain Health',
    summary: `Last updated: ${brainHealth.last_updated_at || 'n/a'} · NEXT: ${brainHealth.queue_count ?? 0} · BLOCKED: ${brainHealth.blocked_count ?? 0}`,
    raw: brainHealth,
    source: 'brain_health',
    scope: `Project ${project?.name || project?.id || 'Project'}`,
  }) - 1 }));
  cards.push(renderIntelligenceCard({
    title: 'Local Git Status',
    badge: 'Git',
    summary: showGit ? `Branch: ${git.current_branch || 'n/a'} · Dirty: ${git.is_dirty ? 'yes' : 'no'}` : 'Git: not applicable for this project',
    warnings: showGit ? git.warnings || [] : [],
    fileKey: 'local_git',
    raw: showGit ? git : { available: false, reason: 'not applicable' },
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Local Git Status',
    summary: showGit ? `Branch: ${git.current_branch || 'n/a'} · Dirty: ${git.is_dirty ? 'yes' : 'no'}` : 'Git: not applicable for this project',
    raw: showGit ? git : { available: false, reason: 'not applicable' },
    source: 'local_git',
    scope: `Project ${project?.name || project?.id || 'Project'}`,
  }) - 1 }));
  cards.push(renderIntelligenceCard({
    title: 'Remote Radar',
    badge: 'Remote',
    summary: showRemote ? (remote.status || 'Remote unavailable. Local intelligence still available.') : 'Remote: not configured',
    warnings: showRemote ? remote.warnings || [] : [],
    fileKey: 'remote_radar',
    raw: showRemote ? remote : { available: false, reason: 'not configured' },
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Remote Radar',
    summary: showRemote ? (remote.status || 'Remote unavailable. Local intelligence still available.') : 'Remote: not configured',
    raw: showRemote ? remote : { available: false, reason: 'not configured' },
    source: 'remote_radar',
    scope: `Project ${project?.name || project?.id || 'Project'}`,
  }) - 1 }));
  cards.push(renderIntelligenceCard({
    title: 'Issue Radar',
    badge: 'Remote',
    summary: showRemote ? `${Array.isArray(issueRadar.issues) ? issueRadar.issues.length : 0} issues matched` : 'Issue Radar is not applicable for this project',
    warnings: issueRadar.warnings || [],
    fileKey: 'issue_radar',
    raw: issueRadar,
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Issue Radar',
    summary: showRemote ? `${Array.isArray(issueRadar.issues) ? issueRadar.issues.length : 0} issues matched` : 'Issue Radar is not applicable for this project',
    raw: issueRadar,
    source: 'issue_radar',
    scope: `Project ${project?.name || project?.id || 'Project'}`,
  }) - 1 }));
  cards.push(renderIntelligenceCard({
    title: 'Debt Radar',
    badge: 'Debt',
    summary: demoLike && !showGit
      ? 'Debt Radar is limited for demo projects.'
      : `${Array.isArray(debt.findings) ? debt.findings.length : 0} findings across ${Array.isArray(debt.categories) ? debt.categories.length : 0} categories`,
    warnings: normalizeWarnings(debt.warnings || []),
    fileKey: 'debt_radar',
    raw: debt,
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Debt Radar',
    summary: demoLike && !showGit
      ? 'Debt Radar is limited for demo projects.'
      : `${Array.isArray(debt.findings) ? debt.findings.length : 0} findings across ${Array.isArray(debt.categories) ? debt.categories.length : 0} categories`,
    raw: debt,
    source: 'debt_radar',
    scope: `Project ${project?.name || project?.id || 'Project'}`,
  }) - 1 }));
  cards.push(renderIntelligenceCard({
    title: 'Suggested Improvements',
    badge: 'Queue',
    summary: `${Array.isArray(improvements.next) ? improvements.next.length : 0} suggestions in NEXT`,
    warnings: warnings.slice(0, 3),
    fileKey: 'improvements',
    raw: improvements,
  }, { diagnosticsIndex: diagnostics.push({
    title: 'Suggested Improvements',
    summary: `${Array.isArray(improvements.next) ? improvements.next.length : 0} suggestions in NEXT`,
    raw: improvements,
    source: 'improvements',
    scope: `Project ${project?.name || project?.id || 'Project'}`,
  }) - 1 }));
  return `
    <div class="project-workspace-focus-panel">
      <div class="project-workspace-card-summary">
        ${showGit ? `Branch: ${esc(git.current_branch || 'n/a')} · Dirty: ${git.is_dirty ? 'dirty' : 'clean'}` : 'Git: not applicable'}
        ${showRemote ? ` · Remote: ${esc(remote.status || 'n/a')}` : ' · Remote: not configured'}
      </div>
    </div>
    <div class="project-intelligence-grid">
      ${cards.join('')}
    </div>
  `;
}

function renderWorkspaceAllProjects() {
  const view = workspaceRoot();
  if (!view) return;
  const context = currentProjectContext();
  const projects = STATE.projects || [];
  view.innerHTML = `
    <div class="project-workspace-shell">
      <div class="project-workspace-header">
          <div class="project-workspace-header-top">
          <div style="min-width:0;flex:1 1 auto;">
            <div class="project-workspace-kicker">All Projects</div>
            <h2 class="project-workspace-title">Project workspace overview</h2>
          <div class="project-workspace-subtitle">Use this surface to browse projects, jump into a project focus, or create a demo project.</div>
        </div>
        <div class="project-workspace-actions">
          <button type="button" id="workspace-back-chat-btn" class="memory-toolbar-btn" data-workspace-action="back-chat">Back to Chat</button>
          <button type="button" id="workspace-add-project-btn" class="memory-toolbar-btn" data-workspace-action="add-project">Add Project</button>
          <button type="button" id="workspace-create-demo-btn" class="memory-toolbar-btn" data-workspace-action="demo-project">Create Demo Project</button>
          <button type="button" id="workspace-refresh-btn" class="memory-toolbar-btn" data-workspace-action="refresh-projects">Refresh</button>
        </div>
        </div>
      </div>
      <div class="project-workspace-content">
        ${projects.length ? `
          <div class="project-workspace-list">
            ${projects.map((project) => renderProjectCardComponent({
              ...project,
              source_label: projectSourceLabel(project),
            }, {
              active: context.projectId === project.id,
              badges: [
                projectSourceLabel(project),
                `Brain ${project?.brain?.exists ? 'ready' : 'missing'}`,
                `Queue ${project?.brain?.queue_count ?? 0}`,
              ],
            })).join('')}
          </div>
        ` : emptyState('No projects registered yet.', { large: true })}
      </div>
    </div>
  `;

  view.querySelectorAll('.project-card').forEach((button) => {
    button.addEventListener('click', () => {
      const projectId = button.dataset.projectId;
      const project = STATE.projects.find((item) => item.id === projectId);
      void activateProject(projectId, project?.name || '');
    });
  });
  view.querySelectorAll('[data-workspace-action="add-project"]').forEach((button) => {
    button.addEventListener('click', () => {
      void openProjectCockpitModal();
    });
  });
  view.querySelectorAll('[data-workspace-action="demo-project"]').forEach((button) => {
    button.addEventListener('click', () => {
      void createDemoProject();
    });
  });
  view.querySelectorAll('[data-workspace-action="refresh-projects"]').forEach((button) => {
    button.addEventListener('click', () => {
      void loadProjects(STATE.selectedProjectId || null);
    });
  });
}

function renderWorkspaceProjectFocus() {
  const view = workspaceRoot();
  const project = selectedProject();
  if (!view) return;
  if (!project) {
    renderWorkspaceAllProjects();
    return;
  }
  const tab = STATE.workspaceTab || 'overview';
  view.innerHTML = `
    <div class="project-workspace-shell">
      ${workspaceProjectHeader(project)}
      <div class="project-workspace-content">
        <section class="project-workspace-section${tab === 'overview' ? ' active' : ''}" data-workspace-section="overview">
          ${workspaceProjectOverview(project)}
        </section>
        <section class="project-workspace-section${tab === 'brain' ? ' active' : ''}" data-workspace-section="brain">
          ${workspaceProjectBrain(project)}
        </section>
        <section class="project-workspace-section${tab === 'queue' ? ' active' : ''}" data-workspace-section="queue">
          ${workspaceProjectQueue()}
        </section>
        <section class="project-workspace-section${tab === 'runs' ? ' active' : ''}" data-workspace-section="runs">
          ${workspaceProjectRuns()}
        </section>
        <section class="project-workspace-section${tab === 'intelligence' ? ' active' : ''}" data-workspace-section="intelligence">
          ${workspaceProjectIntelligence(project)}
        </section>
      </div>
      ${renderWorkspaceDrawer()}
    </div>
  `;

  view.querySelectorAll('[data-workspace-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      STATE.workspaceTab = button.dataset.workspaceTab || 'overview';
      renderWorkspaceSurface();
    });
  });
  view.querySelectorAll('[data-workspace-action="analyze"]').forEach((button) => {
    button.addEventListener('click', () => void runProjectAction('analyze'));
  });
  view.querySelectorAll('[data-workspace-action="run-next"]').forEach((button) => {
    button.addEventListener('click', () => void runProjectAction('run-next'));
  });
  view.querySelectorAll('[data-workspace-action="review"]').forEach((button) => {
    button.addEventListener('click', () => void runProjectAction('review'));
  });
  view.querySelectorAll('[data-workspace-action="refresh-intelligence"]').forEach((button) => {
    button.addEventListener('click', () => void refreshProjectIntelligence());
  });
  view.querySelectorAll('[data-workspace-action="back-chat"]').forEach((button) => {
    button.addEventListener('click', () => {
      leaveWorkspaceForChat();
    });
  });
  view.querySelectorAll('[data-workspace-action="exit-project"]').forEach((button) => {
    button.addEventListener('click', () => {
      clearProjectContext();
    });
  });
  dom('workspace-drawer-close-btn')?.addEventListener('click', () => {
    clearWorkspaceDrawer();
    renderWorkspaceSurface();
  });
  view.querySelectorAll('[data-workspace-diagnostics="queue"]').forEach((button) => {
    button.addEventListener('click', () => {
      openWorkspaceDiagnostics({
        title: 'Queue Diagnostics',
        summary: 'Raw queue JSON and section counts.',
        raw: STATE.queue || {},
        source: 'queue',
        scope: `Project ${project.name || project.id}`,
      });
    });
  });
  view.querySelectorAll('[data-workspace-brain-file]').forEach((button) => {
    button.addEventListener('click', () => {
      void setBrainEditorFile(button.dataset.workspaceBrainFile, { force: true });
      STATE.workspaceTab = 'brain';
      renderWorkspaceSurface();
    });
  });
  view.querySelectorAll('[data-run-id]').forEach((button) => {
    button.addEventListener('click', () => void openRunEvidence(button.dataset.runId));
  });
  view.querySelectorAll('[data-review-path]').forEach((button) => {
    button.addEventListener('click', () => void openRunReview(button.dataset.reviewPath));
  });
  view.querySelectorAll('[data-run-action]').forEach((button) => {
    button.addEventListener('click', () => void updateRunDecision(button.dataset.runId, button.dataset.runAction));
  });
  view.querySelectorAll('[data-handoff-path]').forEach((button) => {
    button.addEventListener('click', () => openBrainFile(button.dataset.handoffPath));
  });
  view.querySelectorAll('[data-queue-move]').forEach((button) => {
    button.addEventListener('click', () => void moveQueueTask(button.dataset.queueMove, button.dataset.targetSection));
  });
  view.querySelectorAll('[data-intelligence-file]').forEach((button) => {
    button.addEventListener('click', () => openBrainFile(button.dataset.intelligenceFile));
  });
  view.querySelectorAll('[data-intelligence-diagnostics-key]').forEach((button) => {
    button.addEventListener('click', () => {
      const payload = intelligenceDiagnosticsPayload(button.dataset.intelligenceDiagnosticsKey, project);
      if (payload) {
        openWorkspaceDiagnostics(payload);
      }
    });
  });
}

function renderWorkspaceSurface() {
  const context = currentProjectContext();
  const view = workspaceView();
  if (!view) return;
  setWorkspaceVisible(true);
  if (context.lens === 'project' && selectedProject()) {
    renderWorkspaceProjectFocus();
  } else {
    renderWorkspaceAllProjects();
  }
}

function syncStateToProjectContext(context = currentProjectContext()) {
  const next = context?.lens === 'project'
    ? {
      lens: 'project',
      projectId: context.projectId || null,
      projectName: context.projectName || null,
    }
    : {
      lens: 'all_projects',
      projectId: null,
      projectName: null,
    };
  if (next.lens === 'project' && next.projectId) {
    STATE.selectedProjectId = next.projectId;
    if (next.projectName) {
      const match = STATE.projects.find((project) => project.id === next.projectId);
      if (match && !next.projectName) next.projectName = match.name || null;
    }
  } else if (next.lens === 'all_projects') {
    STATE.selectedProjectId = null;
    STATE.selectedTab = 'overview';
    STATE.workspaceTab = 'overview';
    STATE.selectedBrainFile = 'state.md';
    clearWorkspaceDrawer();
  }
}

function renderAllPanels() {
  renderProjectHeader();
  renderProjectMeta();
  renderProjectTabs();
  renderProjectForm();
  renderOverviewPanel();
  renderBrainPanel();
  renderQueuePanel();
  renderRunsPanel();
  renderIntelligencePanel();
  updateRunNextButtons();
  if (isWorkspaceVisible()) {
    renderWorkspaceSurface();
  }
}

function updateAddFormFields() {
  const nameInput = dom('project-name-input');
  const branchInput = dom('project-branch-input');
  const containerInput = dom('project-container-path-input');
  const hostHintInput = dom('project-host-path-input');
  const gitUrlInput = dom('project-git-url-input');
  const useExistingInput = dom('project-use-existing-input');
  if (STATE.projectSourceType === 'mounted_folder') {
    if (!containerInput?.value) {
      containerInput.value = '/app/data/projects/my-project';
    }
    if (!nameInput?.value) {
      nameInput.value = '';
    }
  } else if (STATE.projectSourceType === 'git_clone') {
    if (!branchInput?.value) branchInput.value = 'main';
    if (!gitUrlInput?.value) gitUrlInput.placeholder = 'https://github.com/user/repo.git';
  }
  if (STATE.projectSourceType === 'demo') {
    useExistingInput.checked = false;
  }
  if (hostHintInput && !hostHintInput.value) {
    hostHintInput.placeholder = 'C:\\Users\\...\\odysseus-data\\projects\\my-project';
  }
}

function setActiveTab(tab) {
  if (!PROJECT_TABS.includes(tab)) return;
  STATE.selectedTab = tab;
  renderProjectTabs();
}

function openBrainFile(fileName) {
  if (!fileName) return;
  STATE.selectedBrainFile = fileName;
  STATE.selectedTab = 'brain';
  renderAllPanels();
  const brain = STATE.brain;
  if (brain?.files && !brain.files[fileName]) {
    void loadProjectBrain();
  }
}

function setWorkspaceDrawer(kind, payload = null) {
  STATE.workspaceDrawer = kind ? { kind, payload } : null;
}

function clearWorkspaceDrawer() {
  STATE.workspaceDrawer = null;
}

function workspaceDrawerLabel(kind) {
  switch (kind) {
    case 'evidence':
      return 'Evidence';
    case 'review':
      return 'Review';
    case 'diagnostics':
      return 'Diagnostics';
    default:
      return 'Details';
  }
}

function workspaceDrawerSummary(kind, payload = {}) {
  if (kind === 'evidence') {
    const run = payload?.run || {};
    return run.action === 'analyze'
      ? 'Analyze evidence and validation output.'
      : 'Run evidence, stdout, stderr, and validation output.';
  }
  if (kind === 'review') {
    return 'Review summary, recommendation, and raw markdown.';
  }
  if (kind === 'diagnostics') {
    return payload?.summary || 'Structured diagnostics and raw payload.';
  }
  return 'Workspace details.';
}

function workspaceDrawerBody(drawer) {
  if (!drawer) return '';
  const { kind, payload } = drawer;
  if (kind === 'evidence') {
    return evidenceModalBody(payload);
  }
  if (kind === 'review') {
    return reviewModalBody(payload);
  }
  const raw = payload?.raw ?? payload ?? {};
  const summaryBits = Array.isArray(payload?.summaryBits) ? payload.summaryBits : [];
  return `
    <section class="project-detail-summary">
      <div class="project-detail-summary-row"><span>Summary:</span><span>${esc(payload?.summary || 'Structured diagnostics')}</span></div>
      ${payload?.source ? `<div class="project-detail-summary-row"><span>Source:</span><code>${esc(payload.source)}</code></div>` : ''}
      ${payload?.scope ? `<div class="project-detail-summary-row"><span>Scope:</span><span>${esc(payload.scope)}</span></div>` : ''}
      ${summaryBits.length ? `<div class="project-detail-summary-row"><span>Notes:</span><span>${esc(summaryBits.join(' · '))}</span></div>` : ''}
    </section>
    <section class="project-detail-block">
      <div class="project-detail-block-title">Raw JSON</div>
      <pre class="project-diagnostics-pre">${esc(JSON.stringify(raw, null, 2))}</pre>
    </section>
  `;
}

function renderWorkspaceDrawer() {
  const drawer = STATE.workspaceDrawer;
  if (!drawer) return '';
  return `
    <section class="project-workspace-drawer">
      <div class="project-workspace-drawer-head">
        <div>
          <div class="project-workspace-kicker">${esc(workspaceDrawerLabel(drawer.kind))}</div>
          <h3 class="project-workspace-drawer-title">${esc(drawer.payload?.title || workspaceDrawerLabel(drawer.kind))}</h3>
          <div class="project-workspace-drawer-subtitle">${esc(workspaceDrawerSummary(drawer.kind, drawer.payload))}</div>
        </div>
        <button type="button" id="workspace-drawer-close-btn" class="memory-toolbar-btn">Close</button>
      </div>
      <div class="project-workspace-drawer-body">
        ${workspaceDrawerBody(drawer)}
      </div>
    </section>
  `;
}

function intelligenceDiagnosticsPayload(fileKey, project = selectedProject()) {
  const intelligence = STATE.intelligence || {};
  const projectStatus = intelligence.project_status || {};
  const brainHealth = intelligence.brain_health || {};
  const git = intelligence.git || {};
  const remote = intelligence.remote || {};
  const issueRadar = intelligence.issue_radar || {};
  const debt = intelligence.debt || {};
  const improvements = intelligence.improvements || {};
  const caps = projectCapabilities(project);
  const showGit = !!caps.git;
  const showRemote = !!caps.github;
  const demoLike = isDemoProject(project) || String(project?.project_type || 'unknown').toLowerCase() === 'unknown';
  const projectLabel = project?.name || project?.id || 'Project';
  const mapping = {
    project_status: {
      title: 'Project Status',
      summary: `Exists: ${projectStatus.project_exists ? 'yes' : 'no'} · Brain: ${projectStatus.brain_exists ? 'yes' : 'no'} · Queue parse: ${projectStatus.queue_parse_ok ? 'ok' : 'fail'}`,
      raw: projectStatus,
      source: 'project_status',
      scope: `Project ${projectLabel}`,
    },
    brain_health: {
      title: 'Brain Health',
      summary: `Last updated: ${brainHealth.last_updated_at || 'n/a'} · NEXT: ${brainHealth.queue_count ?? 0} · BLOCKED: ${brainHealth.blocked_count ?? 0}`,
      raw: brainHealth,
      source: 'brain_health',
      scope: `Project ${projectLabel}`,
    },
    local_git: {
      title: 'Local Git Status',
      summary: showGit ? `Branch: ${git.current_branch || 'n/a'} · Dirty: ${git.is_dirty ? 'yes' : 'no'} · Changed files: ${git.changed_files_count ?? 0}` : 'Git: not applicable for this project',
      raw: showGit ? git : { available: false, reason: 'not applicable' },
      source: 'local_git',
      scope: `Project ${projectLabel}`,
    },
    branch_radar: {
      title: 'Branch Radar',
      summary: `${Array.isArray(git.branches) ? git.branches.length : 0} branch entries collected`,
      raw: { branches: git.branches || [] },
      source: 'branch_radar',
      scope: `Project ${projectLabel}`,
    },
    remote_radar: {
      title: 'Remote Radar',
      summary: showRemote ? (remote.status || 'Remote unavailable. Local intelligence still available.') : 'Remote: not configured',
      raw: showRemote ? remote : { available: false, reason: 'not configured' },
      source: 'remote_radar',
      scope: `Project ${projectLabel}`,
    },
    issue_radar: {
      title: 'Issue Radar',
      summary: showRemote
        ? `${Array.isArray(issueRadar.issues) ? issueRadar.issues.length : 0} issues matched`
        : 'Issue Radar is not applicable for this project',
      raw: issueRadar,
      source: 'issue_radar',
      scope: `Project ${projectLabel}`,
    },
    debt_radar: {
      title: 'Debt Radar',
      summary: demoLike && !showGit
        ? 'Debt Radar is limited for demo projects.'
        : `${Array.isArray(debt.findings) ? debt.findings.length : 0} findings across ${Array.isArray(debt.categories) ? debt.categories.length : 0} categories`,
      raw: debt,
      source: 'debt_radar',
      scope: `Project ${projectLabel}`,
    },
    improvements: {
      title: 'Suggested Improvements',
      summary: `${Array.isArray(improvements.next) ? improvements.next.length : 0} suggestions in NEXT`,
      raw: improvements,
      source: 'improvements',
      scope: `Project ${projectLabel}`,
    },
    queue: {
      title: 'Queue Diagnostics',
      summary: 'Raw queue JSON and section counts.',
      raw: STATE.queue || {},
      source: 'queue',
      scope: `Project ${projectLabel}`,
    },
  };
  return mapping[fileKey] || null;
}

function evidenceModalBody(payload) {
  const run = payload?.run || {};
  const validation = run.validation || payload?.validation || {};
  const evidence = Array.isArray(payload?.evidence) ? payload.evidence : [];
  const primary = validation.command || evidence[0]?.command || payload?.command || '';
  const cwd = validation.cwd || evidence[0]?.cwd || run.workspace_path || '';
  const exitCode = validation.exit_code ?? evidence[0]?.exit_code ?? null;
  const stdout = validation.stdout || evidence[0]?.stdout || '';
  const stderr = validation.stderr || evidence[0]?.stderr || '';
  const summary = payload?.status || run.status || 'unknown';
  const validationLabel = exitCode == null ? 'pending' : (exitCode === 0 ? 'passed' : 'failed');
  const humanSummary = (() => {
    if (run.action === 'analyze') {
      if (validation.status === 'not_applicable' || validation.command === 'n/a') {
        return 'Analyze completed. This project is not git-backed, so validation stayed informational.';
      }
      return 'Analyze completed and refreshed the project Brain.';
    }
    if (summary === 'ready_for_review') {
      return 'Run completed and is ready for review.';
    }
    if (summary === 'bootstrapped') {
      return 'Brain bootstrap completed successfully.';
    }
    return `Run status: ${summary}.`;
  })();
  const evidenceItems = evidence.length
    ? evidence.map((item) => `
        <details class="project-evidence-item">
          <summary>${esc(item.tool || 'tool')} · ${esc(item.command || '')} · exit ${esc(item.exit_code ?? '')}</summary>
          <div class="project-evidence-item-body">
            <div><strong>CWD:</strong> <code>${esc(item.cwd || '')}</code></div>
            <pre>${esc(item.stdout || '(no stdout)')}</pre>
            ${item.stderr ? `<pre class="project-evidence-stderr">${esc(item.stderr)}</pre>` : ''}
          </div>
        </details>
      `).join('')
    : '<div class="project-empty project-empty-inline">No evidence yet.</div>';

  return `
    <section class="project-detail-summary">
      <div class="project-detail-summary-row"><span>Summary:</span><span>${esc(humanSummary)}</span></div>
      <div class="project-detail-summary-row"><span>Command:</span><code>${esc(primary || 'n/a')}</code></div>
      <div class="project-detail-summary-row"><span>Exit code:</span><strong>${esc(exitCode ?? 'n/a')}</strong></div>
      <div class="project-detail-summary-row"><span>Validation:</span><strong>${esc(validationLabel)}</strong></div>
      <div class="project-detail-summary-row"><span>CWD:</span><code>${esc(cwd || 'n/a')}</code></div>
      <div class="project-detail-summary-row"><span>Status:</span><strong>${esc(summary)}</strong></div>
    </section>
    <section class="project-detail-block">
      <div class="project-detail-block-title">Stdout</div>
      <pre>${esc(stdout || '(no stdout)')}</pre>
    </section>
    ${stderr ? `
      <section class="project-detail-block">
        <div class="project-detail-block-title">Stderr</div>
        <pre class="project-evidence-stderr">${esc(stderr)}</pre>
      </section>
    ` : ''}
    <section class="project-detail-block">
      <div class="project-detail-block-title">Evidence items</div>
      ${evidenceItems}
    </section>
    <details class="project-detail-raw">
      <summary>Raw JSON</summary>
      <pre>${esc(JSON.stringify(payload || {}, null, 2))}</pre>
    </details>
  `;
}

function reviewModalBody(payload) {
  const review = payload?.review || {};
  const content = review.content || '';
  const recommendation = review.recommendation || sectionText(content, 'Recommendation') || 'n/a';
  const summary = sectionText(content, 'Summary') || review.summary || 'n/a';
  const risks = sectionText(content, 'Risks') || 'n/a';
  const validation = sectionText(content, 'Validation evidence') || 'n/a';
  return `
    <section class="project-detail-summary">
      <div class="project-detail-summary-row"><span>Recommendation:</span><strong>${esc(recommendation)}</strong></div>
      <div class="project-detail-summary-row"><span>Summary:</span><span>${esc(summary)}</span></div>
      <div class="project-detail-summary-row"><span>Risks:</span><span>${esc(risks)}</span></div>
      <div class="project-detail-summary-row"><span>Validation:</span><span>${esc(validation)}</span></div>
    </section>
    <section class="project-detail-block">
      <div class="project-detail-block-title">Raw markdown</div>
      <pre>${esc(content || '(no review content)')}</pre>
    </section>
    <details class="project-detail-raw">
      <summary>Raw JSON</summary>
      <pre>${esc(JSON.stringify(payload || {}, null, 2))}</pre>
    </details>
  `;
}

function setDetailModalVisible(id, visible) {
  const el = modal(id);
  if (!el) return;
  el.classList.toggle('hidden', !visible);
}

function openEvidenceModal(payload) {
  if (isWorkspaceVisible()) {
    setWorkspaceDrawer('evidence', payload);
    renderWorkspaceSurface();
    return;
  }
  const body = dom('project-evidence-modal-body');
  if (!body) return;
  body.innerHTML = evidenceModalBody(payload);
  setDetailModalVisible('project-evidence-modal', true);
}

function openReviewModal(payload) {
  if (isWorkspaceVisible()) {
    setWorkspaceDrawer('review', payload);
    renderWorkspaceSurface();
    return;
  }
  const body = dom('project-review-modal-body');
  if (!body) return;
  body.innerHTML = reviewModalBody(payload);
  setDetailModalVisible('project-review-modal', true);
}

function openWorkspaceDiagnostics(payload) {
  if (isWorkspaceVisible()) {
    setWorkspaceDrawer('diagnostics', payload);
    renderWorkspaceSurface();
    return;
  }
  const project = selectedProject();
  const body = dom('project-evidence-modal-body');
  if (!body) return;
  body.innerHTML = evidenceModalBody({
    status: payload?.title || 'diagnostics',
    evidence: [{
      tool: payload?.source || 'diagnostics',
      cwd: project ? projectBackendPath(project) : '',
      command: payload?.summary || 'diagnostics',
      exit_code: 0,
      stdout: JSON.stringify(payload?.raw || {}, null, 2),
      stderr: '',
    }],
  });
  setDetailModalVisible('project-evidence-modal', true);
}

async function loadProjects(selectId = null, { preferFirst = false } = {}) {
  const token = invalidateProjectContext();
  const projects = await fetchJSON(`${API}/api/projects`);
  if (!isProjectContextCurrent(token, STATE.selectedProjectId)) return STATE.projects;
  STATE.projects = projects;
  STATE.selectedProjectId = selectId || STATE.selectedProjectId || null;
  if (!STATE.selectedProjectId && preferFirst) {
    STATE.selectedProjectId = STATE.projects[0]?.id || null;
  }
  if (!STATE.projects.some((project) => project.id === STATE.selectedProjectId)) {
    STATE.selectedProjectId = preferFirst ? (STATE.projects[0]?.id || null) : null;
  }
  if (!STATE.selectedProjectId) {
    STATE.settings = null;
    STATE.health = null;
    STATE.intelligence = null;
  }
  renderProjectList();
  renderAllPanels();
  if (STATE.selectedProjectId) {
    await loadProjectContext(token, STATE.selectedProjectId);
  } else {
    STATE.brain = null;
    STATE.runs = [];
    STATE.settings = null;
    STATE.health = null;
    STATE.intelligence = null;
    renderAllPanels();
  }
  return STATE.projects;
}

async function loadProfiles() {
  try {
    STATE.profiles = await fetchJSON(`${API}/api/agent-profiles`);
  } catch (_) {
    STATE.profiles = [];
  }
}

async function loadProjectBrain(token = STATE.projectContextToken, projectId = STATE.selectedProjectId) {
  const project = selectedProject();
  if (!project) {
    STATE.brain = null;
    renderAllPanels();
    return null;
  }
  if (project.id !== projectId) return null;
  try {
    STATE.brain = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/brain`);
  } catch (err) {
    STATE.brain = { files: {} };
  }
  if (!isProjectContextCurrent(token, projectId)) return STATE.brain;
  renderAllPanels();
  return STATE.brain;
}

async function loadProjectRuns(token = STATE.projectContextToken, projectId = STATE.selectedProjectId) {
  const project = selectedProject();
  if (!project) {
    STATE.runs = [];
    STATE.selectedRunId = null;
    renderAllPanels();
    return [];
  }
  if (project.id !== projectId) return [];
  try {
    const payload = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs`);
    STATE.runs = Array.isArray(payload?.runs) ? payload.runs : [];
    STATE.selectedRunId = STATE.selectedRunId && STATE.runs.some((run) => run.id === STATE.selectedRunId)
      ? STATE.selectedRunId
      : STATE.runs[0]?.id || null;
  } catch (_) {
    STATE.runs = [];
    STATE.selectedRunId = null;
  }
  if (!isProjectContextCurrent(token, projectId)) return STATE.runs;
  renderAllPanels();
  return STATE.runs;
}

async function loadProjectSettings(token = STATE.projectContextToken, projectId = STATE.selectedProjectId) {
  const project = selectedProject();
  if (!project) {
    STATE.settings = null;
    renderAllPanels();
    return null;
  }
  if (project.id !== projectId) return null;
  try {
    const payload = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/settings`);
    STATE.settings = payload?.settings || null;
  } catch (_) {
    STATE.settings = project.settings || null;
  }
  if (!isProjectContextCurrent(token, projectId)) return STATE.settings;
  renderAllPanels();
  return STATE.settings;
}

async function loadProjectHealth(token = STATE.projectContextToken, projectId = STATE.selectedProjectId) {
  const project = selectedProject();
  if (!project) {
    STATE.health = null;
    renderAllPanels();
    return null;
  }
  if (project.id !== projectId) return null;
  try {
    STATE.health = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/health`);
  } catch (_) {
    STATE.health = null;
  }
  if (!isProjectContextCurrent(token, projectId)) return STATE.health;
  renderAllPanels();
  return STATE.health;
}

async function loadProjectQueue(token = STATE.projectContextToken, projectId = STATE.selectedProjectId) {
  const project = selectedProject();
  if (!project) {
    STATE.queue = null;
    STATE.queueError = null;
    renderAllPanels();
    return null;
  }
  if (project.id !== projectId) return null;
  try {
    STATE.queue = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/queue`);
    STATE.queueError = null;
  } catch (err) {
    STATE.queue = null;
    STATE.queueError = err?.message || 'Queue load failed';
  }
  if (!isProjectContextCurrent(token, projectId)) return STATE.queue;
  renderAllPanels();
  return STATE.queue;
}

async function loadProjectIntelligence(token = STATE.projectContextToken, projectId = STATE.selectedProjectId) {
  const project = selectedProject();
  if (!project) {
    STATE.intelligence = null;
    STATE.intelligenceError = null;
    renderAllPanels();
    return null;
  }
  if (project.id !== projectId) return null;
  try {
    STATE.intelligence = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/intelligence`);
    STATE.intelligenceError = null;
  } catch (err) {
    STATE.intelligence = null;
    STATE.intelligenceError = err?.message || 'Intelligence load failed';
  }
  if (!isProjectContextCurrent(token, projectId)) return STATE.intelligence;
  renderAllPanels();
  return STATE.intelligence;
}

async function loadProjectContext(token = STATE.projectContextToken, projectId = STATE.selectedProjectId) {
  await Promise.allSettled([
    loadProjectBrain(token, projectId),
    loadProjectQueue(token, projectId),
    loadProjectRuns(token, projectId),
    loadProjectSettings(token, projectId),
    loadProjectHealth(token, projectId),
    loadProjectIntelligence(token, projectId),
  ]);
  if (!isProjectContextCurrent(token, projectId)) return;
  renderAllPanels();
}

async function openRunEvidence(runId) {
  const project = selectedProject();
  if (!project || !runId) return;
  STATE.selectedRunId = runId;
  try {
    const run = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}`);
    openEvidenceModal({ run, evidence: run.evidence || [], validation: run.validation || {} });
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  }
  renderRunsPanel();
}

async function openRunReview(reviewPath) {
  const project = selectedProject();
  if (!project || !reviewPath) return;
  try {
    const payload = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/brain/file?name=${encodeURIComponent(reviewPath)}`);
    openReviewModal({
      review: {
        review_file: reviewPath,
        content: payload.content || '',
      },
    });
    const brain = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/brain`);
    STATE.brain = brain;
    const names = Object.keys(brain?.files || {});
    if (names.includes(reviewPath)) {
      STATE.selectedBrainFile = reviewPath;
    }
    renderAllPanels();
  } catch (err) {
    openReviewModal({ review: { content: `error: ${err.message}` } });
  }
}

async function bootstrapBrain() {
  const project = selectedProject();
  if (!project) return;
  setBusy(true);
  try {
    const payload = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/bootstrap-brain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await loadProjects(project.id);
    openEvidenceModal({
      status: 'bootstrapped',
      evidence: [{
        tool: 'bootstrap-brain',
        cwd: projectPath(project),
        command: '.brain bootstrap',
        exit_code: 0,
        stdout: JSON.stringify(payload.result, null, 2),
        stderr: '',
      }],
    });
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

async function refreshProjectIntelligence() {
  const project = selectedProject();
  if (!project) return;
  setBusy(true);
  try {
    const payload = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/intelligence/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    STATE.intelligence = payload?.snapshot || payload || null;
    await loadProjects(project.id);
    await loadProjectContext();
    openEvidenceModal({
      status: 'intelligence-refreshed',
      evidence: Array.isArray(payload?.evidence) ? payload.evidence : [],
      run: payload?.run || null,
    });
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

async function addQueueTask() {
  const project = selectedProject();
  if (!project) return;
  const taskTitle = await uiModule.styledPrompt('Task title', {
    title: 'Add Queue Task',
    defaultValue: '',
    placeholder: 'Describe the task',
    confirmText: 'Add',
    cancelText: 'Cancel',
  });
  if (!taskTitle) return;
  setBusy(true);
  try {
    await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/queue/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: taskTitle,
      }),
    });
    await loadProjectQueue();
    await loadProjectBrain();
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

async function moveQueueTask(taskId, targetSection) {
  const project = selectedProject();
  if (!project || !taskId || !targetSection) return;
  setBusy(true);
  try {
    await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/queue/tasks/${encodeURIComponent(taskId)}/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_section: targetSection }),
    });
    await loadProjectQueue();
    await loadProjectBrain();
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

function projectCockpitFocusableElements() {
  const modal = projectCockpitModal();
  if (!modal || modal.classList.contains('hidden')) return [];
  return [...modal.querySelectorAll([
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(','))].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

function handleProjectCockpitKeydown(event) {
  if (!projectCockpitVisible()) return;
  const modal = projectCockpitModal();
  if (!modal) return;
  if (event.key === 'Escape') {
    const state = brainEditorState();
    if (STATE.projectFormOpen) {
      STATE.projectFormOpen = false;
      renderProjectForm();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (state.dirty && state.view === 'edit') {
      event.preventDefault();
      event.stopPropagation();
      void setBrainEditorFile(state.fileName, { force: true });
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    Modals.close('project-cockpit-modal');
    return;
  }
  if (event.key !== 'Tab') return;
  const focusables = projectCockpitFocusableElements();
  if (!focusables.length) return;
  const currentIndex = focusables.indexOf(document.activeElement);
  const nextIndex = event.shiftKey
    ? (currentIndex <= 0 ? focusables.length - 1 : currentIndex - 1)
    : (currentIndex < 0 || currentIndex === focusables.length - 1 ? 0 : currentIndex + 1);
  focusables[nextIndex]?.focus();
  event.preventDefault();
  event.stopPropagation();
}

async function createDemoProject() {
  setBusy(true);
  try {
    const project = await fetchJSON(`${API}/api/projects/demo-project`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await loadProjects(project.id);
    openEvidenceModal({
      status: 'demo-ready',
      evidence: [{
        tool: 'demo-project',
        cwd: projectPath(project),
        command: 'POST /api/projects/demo-project',
        exit_code: 0,
        stdout: JSON.stringify(project, null, 2),
        stderr: '',
      }],
    });
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

async function submitProjectForm() {
  const sourceSelect = dom('project-source-select');
  const nameInput = dom('project-name-input');
  const modeInput = dom('project-mode-input');
  const gitUrlInput = dom('project-git-url-input');
  const branchInput = dom('project-branch-input');
  const containerInput = dom('project-container-path-input');
  const hostHintInput = dom('project-host-path-input');
  const useExistingInput = dom('project-use-existing-input');
  if (!sourceSelect) return;

  const sourceType = sourceSelect.value || 'git_clone';
  if (sourceType === 'demo') {
    await createDemoProject();
    return;
  }

  setBusy(true);
  try {
    const payload = sourceType === 'git_clone'
      ? await fetchJSON(`${API}/api/projects/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_type: sourceType,
          git_url: gitUrlInput?.value.trim() || '',
          branch: branchInput?.value.trim() || null,
          name: nameInput?.value.trim() || null,
          preferred_mode: modeInput?.value || 'hobby',
          use_existing: !!useExistingInput?.checked,
          host_path_hint: hostHintInput?.value.trim() || null,
        }),
      })
      : await fetchJSON(`${API}/api/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_type: sourceType,
          container_path: containerInput?.value.trim() || '',
          name: nameInput?.value.trim() || null,
          preferred_mode: modeInput?.value || 'hobby',
          use_existing: !!useExistingInput?.checked,
          host_path_hint: hostHintInput?.value.trim() || null,
        }),
      });

    STATE.projectFormOpen = false;
    renderProjectForm();
    await loadProjects(payload.id);
    openEvidenceModal({
      status: 'registered',
      evidence: [{
        tool: 'project-registry',
        cwd: projectPath(payload),
        command: sourceType === 'git_clone' ? 'POST /api/projects/clone' : 'POST /api/projects',
        exit_code: 0,
        stdout: JSON.stringify(payload, null, 2),
        stderr: '',
      }],
    });
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

async function runProjectAction(kind) {
  const project = selectedProject();
  if (!project) return;
  if (kind === 'run-next' && !queueHasNextTask()) {
    uiModule.showToast('No NEXT task available');
    return;
  }
  setBusy(true);
  try {
    const mode = project.preferred_mode || 'hobby';
    const executor = kind === 'run-next' ? 'Smoke Runner' : 'Safe Analyzer';
    const res = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/${kind}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, executor }),
    });
    await loadProjects(project.id);
    if (kind === 'review') {
      openReviewModal(res);
    } else {
      openEvidenceModal(res);
    }
    if (res?.run?.id) {
      upsertRunState(res.run);
      STATE.selectedRunId = res.run.id;
    }
    if (res?.review?.content) {
      STATE.selectedBrainFile = res.review.review_file || STATE.selectedBrainFile;
    }
    await loadProjectContext();
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

async function updateRunDecision(runId, decision) {
  const project = selectedProject();
  if (!project || !runId || !decision) return;
  const endpointMap = {
    accept: 'accept',
    revision: 'request-revision',
    block: 'block',
    reject: 'reject',
  };
  const endpoint = endpointMap[decision];
  if (!endpoint) return;
  setBusy(true);
  try {
    const result = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: '' }),
    });
    if (result?.id) {
      upsertRunState(result);
      STATE.selectedRunId = result.id;
    }
    await loadProjectContext();
    openEvidenceModal({
      status: `run-${decision}`,
      evidence: [{
        tool: `run-${decision}`,
        cwd: projectBackendPath(project),
        command: `${endpoint} ${runId}`,
        exit_code: 0,
        stdout: JSON.stringify(result, null, 2),
        stderr: '',
      }],
    });
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

function wireOnce() {
  const m = modal();
  if (!m || m.dataset.wired === '1') return;
  m.dataset.wired = '1';

  const content = m.querySelector('.modal-content');
  const header = m.querySelector('.modal-header');
  if (content && header) {
    makeWindowDraggable(m, {
      content,
      header,
      skipSelector: 'button, input, select, label',
      enableDock: true,
      enableLeftDock: true,
      onEnterFullscreen: () => {
        snapModalToZone(m, {
          name: 'fullscreen',
          rect: {
            left: 0,
            top: 0,
            width: window.innerWidth || document.documentElement.clientWidth || 0,
            height: window.innerHeight || document.documentElement.clientHeight || 0,
          },
        });
      },
    });
  }

  if (!m.dataset.projectKeydownBound) {
    m.dataset.projectKeydownBound = '1';
    document.addEventListener('keydown', handleProjectCockpitKeydown, true);
  }

  dom('close-project-cockpit-modal')?.addEventListener('click', () => Modals.close('project-cockpit-modal'));
  dom('close-project-evidence-modal')?.addEventListener('click', () => setDetailModalVisible('project-evidence-modal', false));
  dom('close-project-review-modal')?.addEventListener('click', () => setDetailModalVisible('project-review-modal', false));

  dom('project-add-toggle-btn')?.addEventListener('click', () => {
    STATE.projectFormOpen = !STATE.projectFormOpen;
    renderProjectForm();
  });
  dom('project-add-cancel-btn')?.addEventListener('click', () => {
    STATE.projectFormOpen = false;
    renderProjectForm();
  });
  dom('project-add-submit-btn')?.addEventListener('click', submitProjectForm);
  dom('project-demo-btn')?.addEventListener('click', createDemoProject);
  dom('project-add-panel')?.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.id === 'project-source-select') {
      STATE.projectSourceType = target.value;
      updateAddFormFields();
      renderProjectForm();
    }
  });

  dom('project-analyze-btn')?.addEventListener('click', () => runProjectAction('analyze'));
  dom('project-run-next-btn')?.addEventListener('click', () => runProjectAction('run-next'));
  dom('project-review-btn')?.addEventListener('click', () => runProjectAction('review'));
  dom('project-refresh-intelligence-btn')?.addEventListener('click', () => refreshProjectIntelligence());
  dom('project-tab-nav')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-project-tab]');
    if (!button) return;
    setActiveTab(button.dataset.projectTab);
  });

  dom('rail-projects')?.addEventListener('click', async (e) => {
    e.preventDefault();
    await openProjectCockpit();
  });
  dom('tool-projects-btn')?.addEventListener('click', async () => {
    await openProjectCockpit();
  });

  modal('project-evidence-modal')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) {
      setDetailModalVisible('project-evidence-modal', false);
    }
  });
  modal('project-review-modal')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) {
      setDetailModalVisible('project-review-modal', false);
    }
  });

  Modals.register('project-cockpit-modal', {
    railBtnId: 'rail-projects',
    sidebarBtnId: 'tool-projects-btn',
    restoreFn: () => {
      void openProjectCockpitModal();
    },
    closeFn: () => {
      const modalEl = modal();
      if (modalEl) modalEl.classList.add('hidden');
    },
  });
}

let _projectContextWired = false;
function wireProjectContext() {
  if (_projectContextWired) return;
  _projectContextWired = true;
  subscribeProjectContext((context) => {
    syncStateToProjectContext(context);
    if (isWorkspaceVisible()) {
      renderWorkspaceSurface();
    } else if (!modal()?.classList.contains('hidden')) {
      renderAllPanels();
    }
  });
}

export async function openProjectCockpitModal() {
  wireOnce();
  wireProjectContext();
  const m = modal();
  if (!m) return;
  clearWorkspaceDrawer();
  setWorkspaceVisible(false);
  m.classList.remove('hidden');
  const context = currentProjectContext();
  syncStateToProjectContext(context);
  await Promise.all([loadProfiles(), loadProjects(STATE.selectedProjectId || null, { preferFirst: true })]);
  if (!STATE.selectedProjectId && STATE.projects[0]) {
    STATE.selectedProjectId = STATE.projects[0].id;
    const token = invalidateProjectContext();
    renderAllPanels();
    await loadProjectContext(token, STATE.selectedProjectId);
  }
  renderAllPanels();
  requestAnimationFrame(() => {
    const focusables = projectCockpitFocusableElements();
    focusables[0]?.focus();
  });
}

export async function openProjectCockpit() {
  wireOnce();
  wireProjectContext();
  const context = currentProjectContext();
  syncStateToProjectContext(context);
  setWorkspaceVisible(true);
  await Promise.all([loadProfiles(), loadProjects(context.lens === 'project' ? context.projectId : null, { preferFirst: false })]);
  if (context.lens === 'project' && context.projectId && STATE.projects.some((project) => project.id === context.projectId)) {
    STATE.selectedProjectId = context.projectId;
    const token = invalidateProjectContext();
    renderAllPanels();
    await loadProjectContext(token, STATE.selectedProjectId);
  } else {
    STATE.selectedProjectId = null;
    STATE.selectedTab = 'overview';
    STATE.workspaceTab = 'overview';
    STATE.selectedBrainFile = 'state.md';
    renderAllPanels();
  }
  renderWorkspaceSurface();
}

wireOnce();
wireProjectContext();
const _bootProjectContext = currentProjectContext();
if (_bootProjectContext.lens === 'project') {
  queueMicrotask(() => {
    void openProjectCockpit();
  });
}

export default {
  openProjectCockpit,
  openProjectCockpitModal,
  loadProjects,
  leaveWorkspaceForChat,
};

window.ProjectCockpit = {
  openProjectCockpit,
  openProjectCockpitModal,
  loadProjects,
  leaveWorkspaceForChat,
};
