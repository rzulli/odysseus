import uiModule from './ui.js';
import * as Modals from './modalManager.js';
import {
  clearProjectContext,
  getProjectContext,
  setProjectContext,
  subscribeProjectContext,
} from './projectContext.js';
import sessionModule from './sessions.js';
import { makeWindowDraggable } from './windowDrag.js';
import { snapModalToZone } from './tileManager.js';
import { applyRightDock, clearRightDock } from './modalSnap.js';
import { mdToHtml } from './markdown.js';
import {
  actionBar,
  brainFilePicker,
  customSelect,
  buildRunFacts,
  buildRunPresentation,
  emptyState,
  evidenceButton,
  projectCard as renderProjectCardComponent,
  runCard as renderRunCardComponent,
  runValidationDetail,
  runValidationLabel,
  runStatusLabel,
  runStatusTone,
  statusPill,
  confirmDialog,
} from './projectCockpitComponents.js';
import { icon } from './components/icons.js';
import {
  ensureCodeMirrorBundle,
  getLanguageForPath,
} from './components/codeEditor.js';
import {
  parseLineRangeHash,
} from './components/lineRange.js';
import {
  redactText,
} from './components/redaction.js';
import {
  getBrainFileContent,
  resolveBrainEditorValue,
  resolveBrainFileSelection,
} from './projectCockpitBrain.mjs';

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
  artifactViewer: {
    path: '',
    content: '',
    editor: null,
    mountToken: 0,
  },
  busy: false,
  projectFormOpen: false,
  projectSourceType: 'git_clone',
  projectModalActive: false,
  projectContextToken: 0,
  projectPickerQuery: '',
  workspaceTab: 'overview',
  workspaceVisible: false,
  workspaceDrawer: null,
  workspaceFiles: {
    projectId: null,
    files: [],
    counts: {},
    filter: 'all',
    includeRuntime: false,
    includeHidden: false,
  },
  projectCreationSourceChatId: null,
  codex: {
    busy: false,
    status: null,
    projectId: null,
  },
  smokeLab: {
    busy: false,
    loading: false,
    error: null,
    project: null,
    scenarios: [],
    runs: [],
    lastResult: null,
    lastScenarioId: null,
  },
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

function projectPickerModeActive() {
  return modal()?.dataset.projectSurface === 'picker';
}

function setProjectPickerMode(active) {
  const m = modal();
  if (!m) return;
  if (active) {
    m.dataset.projectSurface = 'picker';
  } else {
    delete m.dataset.projectSurface;
  }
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

function codexModal() {
  return dom('codex-run-modal');
}

function codexPrompt() {
  return dom('codex-run-prompt');
}

function codexMode() {
  return dom('codex-run-mode');
}

function codexTimeout() {
  return dom('codex-run-timeout');
}

function codexStatusLine() {
  return dom('codex-run-status-line');
}

function codexStatusDetails() {
  return dom('codex-run-status-details');
}

function codexHeaderNote() {
  return dom('codex-run-header-note');
}

function codexProjectLine() {
  return dom('codex-run-project-line');
}

function codexSubmitButton() {
  return dom('codex-run-submit-btn');
}

function codexSmokeButton() {
  return dom('codex-run-smoke-btn');
}

function projectCodexPathInput() {
  return dom('project-codex-path-input');
}

function projectCodexHomeInput() {
  return dom('project-codex-home-input');
}

function projectCodexSettingsMsg() {
  return dom('project-codex-settings-msg');
}

function statusIconName(status) {
  const value = String(status || '').toLowerCase();
  if (value === 'blocked_environment') return 'octagon-alert';
  if (value === 'blocked_sandbox') return 'shield-alert';
  if (value === 'blocked_permissions') return 'shield-alert';
  if (value === 'blocked_on_approval') return 'shield-alert';
  if (value === 'success_read_only' || value === 'success_changed') return 'check';
  if (value === 'success' || value === 'no_changes') return 'check';
  return 'circle-help';
}

function sandboxStateIcon(enabled, { bypassed = false } = {}) {
  if (bypassed) return 'shield-off';
  return enabled ? 'shield-check' : 'shield-alert';
}

function setCodexModalOpen(open) {
  const modalEl = codexModal();
  if (!modalEl) return;
  modalEl.classList.toggle('hidden', !open);
  modalEl.style.display = open ? 'flex' : '';
}

function setCodexStatus(message, tone = 'muted') {
  const el = codexStatusLine();
  if (!el) return;
  el.textContent = message;
  el.dataset.tone = tone;
}

function setCodexStatusDetails(lines = []) {
  const el = codexStatusDetails();
  if (!el) return;
  const values = Array.isArray(lines) ? lines : [lines];
  el.textContent = values.filter(Boolean).join('\n');
}

function setCodexHeaderNote(message = '', tone = 'muted') {
  const el = codexHeaderNote();
  if (!el) return;
  el.textContent = message;
  el.dataset.tone = tone;
}

function formatCodexStatusDetails(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const diagnostics = payload.diagnostics || {};
  const versionResult = payload.version_result || {};
  const workspaceAudit = payload.workspace_audit || {};
  const sandboxAudit = payload.sandbox_audit || {};
  const runtimeMode = payload.runtime_mode || {};
  const pathSample = Array.isArray(diagnostics.path_sample) ? diagnostics.path_sample.slice(0, 5) : [];
  return [
    `python: ${diagnostics.python_executable || 'n/a'}`,
    `cwd: ${diagnostics.cwd || 'n/a'}`,
    `PATH sample: ${pathSample.length ? pathSample.join(' | ') : 'n/a'}`,
    `ODYSSEUS_CODEX_PATH: ${payload.odysseus_codex_path || 'n/a'}`,
    `global codex path: ${payload.global_codex_path || 'n/a'}`,
    `saved codex path: ${payload.saved_codex_path || 'n/a'}`,
    `codex home: ${payload.codex_home || 'n/a'}`,
    `shutil.which("codex"): ${payload.shutil_which_codex || 'n/a'}`,
    `windows fallback codex path: ${payload.windows_fallback_codex_path || 'n/a'}`,
    `selected codex path: ${payload.selected_codex_path || payload.path || 'n/a'}`,
    `version result: ${versionResult.exit_code === undefined || versionResult.exit_code === null
      ? 'n/a'
      : `exit=${versionResult.exit_code}`}${versionResult.stdout ? ` | stdout=${String(versionResult.stdout).trim()}` : ''}${versionResult.stderr ? ` | stderr=${String(versionResult.stderr).trim()}` : ''}`,
    runtimeMode.requested_mode ? `requested mode: ${runtimeMode.requested_mode}` : null,
    runtimeMode.effective_mode ? `effective mode: ${runtimeMode.effective_mode}` : null,
    runtimeMode.effective_codex_sandbox ? `effective sandbox: ${runtimeMode.effective_codex_sandbox}` : null,
    runtimeMode.internal_sandbox_bypassed !== undefined ? `internal sandbox: ${runtimeMode.internal_sandbox_bypassed ? 'bypassed' : 'active'}` : null,
    runtimeMode.docker_external_sandbox !== undefined ? `docker external sandbox: ${runtimeMode.docker_external_sandbox ? 'active' : 'inactive'}` : null,
    workspaceAudit.ok === undefined ? null : `workspace audit: ${workspaceAudit.ok ? 'ok' : 'blocked'}${workspaceAudit.reason ? ` | ${workspaceAudit.reason}` : ''}`,
    sandboxAudit.internal_codex_sandbox_available === undefined ? null : `sandbox audit: ${sandboxAudit.internal_codex_sandbox_available ? 'available' : 'blocked'}${sandboxAudit.recommended_mode ? ` | recommended=${sandboxAudit.recommended_mode}` : ''}${sandboxAudit.recommendation ? ` | ${sandboxAudit.recommendation}` : ''}`,
    sandboxAudit.docker_sandbox_available === undefined ? null : `docker-safe probe: ${sandboxAudit.docker_sandbox_available ? 'available' : 'blocked'}`,
  ];
}

function projectCodexHomeDefault(project) {
  const id = String(project?.id || 'project').trim() || 'project';
  return `/app/data/codex/${id}`;
}

function projectCodexBinaryDefault() {
  return '/usr/local/bin/codex';
}

function looksLikeWindowsPath(value) {
  return /^[a-zA-Z]:[\\/]/.test(String(value || '').trim());
}

function projectCodexSettingsMessage(message = '', tone = 'muted') {
  const el = projectCodexSettingsMsg();
  if (!el) return;
  el.textContent = message;
  el.dataset.tone = tone;
}

function setProjectCodexDefaults() {
  const project = selectedProject();
  if (!project) return;
  const binaryInput = projectCodexPathInput();
  const homeInput = projectCodexHomeInput();
  if (binaryInput) binaryInput.value = projectCodexBinaryDefault();
  if (homeInput) homeInput.value = projectCodexHomeDefault(project);
  projectCodexSettingsMessage('Default Linux values filled in. Save them after you verify the path.', 'muted');
}

async function saveProjectCodexSettings({ clear = false } = {}) {
  const project = selectedProject();
  if (!project) return;
  const codexPath = clear ? '' : (projectCodexPathInput()?.value || '').trim();
  const codexHome = clear ? '' : (projectCodexHomeInput()?.value || '').trim();
  setBusy(true);
  projectCodexSettingsMessage(clear ? 'Removing Codex link from this project...' : 'Saving Codex settings...', 'muted');
  try {
    const updates = {};
    updates.codex_path = codexPath;
    updates.codex_home = codexHome;
    await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    await loadProjects(project.id);
    if (clear) {
      projectCodexSettingsMessage('Codex link removed from this project. The login files inside the old home directory stay on disk until you delete them manually.', 'success');
      return;
    }
    projectCodexSettingsMessage('Codex link saved. The project will reuse the account stored in codex_home every time Docker restarts, as long as the Linux home directory stays mounted.', 'success');
  } catch (err) {
    projectCodexSettingsMessage(`Save failed: ${err.message}`, 'danger');
  } finally {
    setBusy(false);
  }
}

function codexProjectSummary(project) {
  if (!project) return 'No active project selected.';
  const path = projectDisplayPath(project) || projectPath(project);
  const bits = [
    project.name || project.id,
    path ? `Workspace: ${path}` : '',
  ].filter(Boolean);
  return bits.join(' · ');
}

function projectPickerSearchInput() {
  return dom('project-picker-search-input');
}

function projectMatchesPickerQuery(project, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    project?.id,
    project?.name,
    project?.source_type,
    project?.source_label,
    project?.preferred_mode,
    projectDisplayPath(project),
    projectGitLabel(project),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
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
  clearWorkspaceDrawer();
  setProjectPickerMode(false);
  setWorkspaceVisible(false);
  document.body.classList.remove('project-workspace-active');
  const workspace = workspaceView();
  if (workspace) {
    workspace.hidden = true;
    workspace.classList.add('hidden');
  }
  const chat = dom('chat-container');
  if (chat) {
    chat.hidden = false;
    chat.classList.remove('hidden');
  }
  try {
    Modals.close('project-cockpit-modal');
  } catch {}
  setDetailModalVisible('project-evidence-modal', false);
  setDetailModalVisible('project-review-modal', false);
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
    case 'smoke_lab':
      return 'Smoke Lab';
    case 'blank':
      return 'Blank workspace';
    case 'from_chat':
      return 'Chat workspace';
    default:
      return 'Mounted';
  }
}

function projectTypeLabel(project) {
  if (isSmokeLabProject(project)) {
    return 'smoke lab';
  }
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

function isSmokeLabProject(project) {
  return (project?.source_type || '').toLowerCase() === 'smoke_lab'
    || String(project?.project_kind || '').toLowerCase() === 'smoke_lab';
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
  if (!brain.exists) return 'Brain missing';
  if (validationStatus === 'invalid') return 'Validation needs attention';
  if (validationStatus === 'unknown') return 'Validation not configured';
  return 'Ready';
}

function projectQueueSnapshot() {
  return STATE.queue?.counts || {};
}

function queueSummaryText(project) {
  const counts = projectQueueSnapshot();
  const nextCount = counts.NEXT ?? 0;
  const blockedCount = counts.BLOCKED ?? 0;
  if (nextCount > 0) {
    return `${nextCount} queued task${nextCount === 1 ? '' : 's'}`;
  }
  if (blockedCount > 0) {
    return `${blockedCount} blocked task${blockedCount === 1 ? '' : 's'}`;
  }
  return 'No queued tasks';
}

function latestRunStatusLabel(run = latestRun()) {
  if (!run) return 'No runs yet';
  return `Latest run ${runStatusLabel(run.status)}`;
}

function projectPrimaryAction(project) {
  if (!project) {
    return {
      label: 'Select a project',
      iconName: 'folder',
      title: 'Choose a project to continue',
      kind: 'none',
      disabled: true,
    };
  }
  if (isSmokeLabProject(project)) {
    return {
      label: 'Refresh Smoke Lab',
      iconName: 'refresh-cw',
      title: 'Reload the Smoke Lab scenarios and latest evidence',
      kind: 'smoke-lab-refresh',
    };
  }
  const run = latestRun();
  const counts = projectQueueSnapshot();
  const nextCount = counts.NEXT ?? 0;
  const latestStatus = String(run?.status || '').toLowerCase();
  if (latestStatus === 'ready_for_review') {
    return {
      label: 'Review latest run',
      iconName: 'clipboard-check',
      title: 'Open the latest run review',
      kind: 'review',
    };
  }
  if (nextCount > 0) {
    return {
      label: 'Run next task',
      iconName: 'play',
      title: 'Run the next queued task',
      kind: 'run-next',
    };
  }
  if (project?.brain?.exists) {
    return {
      label: 'Analyze project',
      iconName: 'scan-search',
      title: 'Refresh project intelligence',
      kind: 'analyze',
    };
  }
  return {
    label: 'Bootstrap Brain',
    iconName: 'brain',
    title: 'Create the project Brain files',
    kind: 'bootstrap',
  };
}

function projectSecondaryActions(project) {
  if (!project) {
    return [
      {
        id: 'project-analyze-btn',
        label: 'Analyze project',
        iconName: 'scan-search',
        title: 'Select a project first',
        kind: 'analyze',
        disabled: true,
      },
      {
        id: 'project-run-next-btn',
        label: 'Run next task',
        iconName: 'play',
        title: 'Select a project first',
        disabled: true,
        kind: 'run-next',
      },
      {
        id: 'project-review-btn',
        label: 'Review latest run',
        iconName: 'clipboard-check',
        title: 'Select a project first',
        disabled: true,
        kind: 'review',
      },
      {
        id: 'project-refresh-intelligence-btn',
        label: 'Refresh brain context',
        iconName: 'refresh-cw',
        title: 'Select a project first',
        disabled: true,
        kind: 'refresh-intelligence',
      },
    ];
  }
  const counts = projectQueueSnapshot();
  const nextCount = counts.NEXT ?? 0;
  const latestStatus = String(latestRun()?.status || '').toLowerCase();
  return [
    {
      id: 'project-analyze-btn',
      label: 'Analyze project',
      iconName: 'scan-search',
      title: 'Refresh project intelligence',
      kind: 'analyze',
    },
    {
      id: 'project-run-next-btn',
      label: 'Run next task',
      iconName: 'play',
      title: nextCount > 0 ? 'Run the next queued task' : 'No next task available',
      disabled: nextCount <= 0,
      kind: 'run-next',
    },
    {
      id: 'project-review-btn',
      label: latestStatus === 'ready_for_review' ? 'Review latest run' : 'Review run',
      iconName: 'clipboard-check',
      title: latestStatus === 'ready_for_review'
        ? 'Open the latest run review'
        : 'Review the latest run',
      kind: 'review',
    },
    {
      id: 'project-refresh-intelligence-btn',
      label: 'Refresh brain context',
      iconName: 'refresh-cw',
      title: 'Refresh project intelligence from the current files',
      kind: 'refresh-intelligence',
    },
  ];
}

function projectActionMenuLabel() {
  return 'More';
}

function projectActionMenuTitle() {
  return 'Show more project actions';
}

function setActionMenuState(menuId, buttonId, open) {
  const menu = dom(menuId);
  const button = dom(buttonId);
  if (!menu || !button) return;
  menu.hidden = !open;
  button.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function toggleActionMenu(menuId, buttonId) {
  const menu = dom(menuId);
  const button = dom(buttonId);
  if (!menu || !button) return;
  setActionMenuState(menuId, buttonId, menu.hidden);
}

function handlePrimaryProjectAction(kind) {
  switch (kind) {
    case 'review':
      return runProjectAction('review');
    case 'run-next':
      return runProjectAction('run-next');
    case 'analyze':
      return runProjectAction('analyze');
    case 'smoke-lab-refresh':
      return loadSmokeLabSnapshot({ selectProject: true });
    case 'bootstrap':
      return bootstrapBrain();
    case 'none':
      return null;
    default:
      return runProjectAction('analyze');
  }
}

function projectCardBadges(project) {
  return projectListBadges(project);
}

function projectHeaderSubtitle(project) {
  if (!project) return 'Overview, Brain, runs, and intelligence for the selected project appear here.';
  if (isSmokeLabProject(project)) {
    return 'Dedicated Smoke Lab lens for repeatable Hermes, Codex, queue, Brain, and chat-to-project validation.';
  }
  const bits = [
    projectSourceLabel(project),
    projectDisplayPath(project) ? `Path: ${projectDisplayPath(project)}` : '',
    project?.brain?.exists ? 'Brain synced' : 'Brain missing',
    queueSummaryText(project),
    latestRunStatusLabel(),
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

function codexModalVisible() {
  const modal = codexModal();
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

function currentBrainContent(fileName = STATE.selectedBrainFile) {
  return getBrainFileContent(STATE.brain?.files || {}, fileName);
}

function brainFileViewerMarkup({
  project,
  state,
  files = {},
  selectedFile,
  activeContent = '',
  canEdit = false,
  groups = [],
  showSidebar = true,
  showActions = true,
  title = 'File',
  viewerClass = 'project-brain-view-shell',
  shellClass = 'project-brain-layout',
  idPrefix = '',
} = {}) {
  const previewHtml = browserMarkdown(activeContent);
  const fileName = selectedFile || state?.fileName || 'state.md';
  const view = state?.view || 'preview';
  const actionId = (name) => `${idPrefix}${name}`;
  return `
    <div class="${esc(shellClass)}">
      ${showSidebar ? brainFilePicker({
        groups,
        selected: fileName,
      }) : ''}
      <section class="${esc(viewerClass)}">
        <div class="project-brain-view-head">
          <div>
            ${title ? `<div class="project-brain-view-kicker">${esc(title)}</div>` : ''}
            <div class="project-brain-view-title">${esc(fileName)}</div>
            <div class="project-brain-view-meta">
              <span data-brain-file-meta>${canEdit ? 'Editable file' : 'Read-only file'} · ${state?.dirty ? 'Unsaved changes' : 'Saved'}</span>
              <span class="project-brain-copy-feedback" data-brain-copy-feedback></span>
            </div>
          </div>
          ${showActions ? actionBar([
            { id: actionId('brain-copy-btn'), label: 'Copy', iconName: 'copy', className: 'memory-toolbar-btn', title: 'Copy this Brain file' },
            { id: actionId('brain-save-btn'), label: state?.saving ? 'Saving...' : 'Save', iconName: 'check', className: 'memory-toolbar-btn', disabled: state?.saving || !canEdit, title: canEdit ? 'Save Brain changes' : 'This Brain file is read-only' },
            { id: actionId('brain-reload-btn'), label: 'Reload', iconName: 'refresh-cw', className: 'memory-toolbar-btn', title: 'Reload the file from disk' },
          ]) : ''}
        </div>
        <div class="project-brain-file-viewer">
          <div class="project-brain-tabs" role="tablist" aria-label="Brain file view">
            <button type="button" class="project-brain-tab${view === 'preview' ? ' active' : ''}" data-brain-view="preview" aria-pressed="${view === 'preview' ? 'true' : 'false'}">Preview</button>
            <button type="button" class="project-brain-tab${view === 'edit' ? ' active' : ''}" data-brain-view="edit" aria-pressed="${view === 'edit' ? 'true' : 'false'}">Edit</button>
            <button type="button" class="project-brain-tab${view === 'raw' ? ' active' : ''}" data-brain-view="raw" aria-pressed="${view === 'raw' ? 'true' : 'false'}">Raw</button>
          </div>
          <div class="project-brain-stage">
            ${view === 'edit'
              ? `<div class="project-brain-editor-host" data-brain-editor-host aria-label="Brain markdown editor"></div>`
              : view === 'raw'
                ? `<div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="${esc(fileName)}" data-artifact-content="${esc(activeContent || 'No content yet.')}"></div>`
                : `<div class="project-brain-preview">${previewHtml || '<p>No content yet.</p>'}</div>`
            }
          </div>
        </div>
      </section>
    </div>
  `;
}

function brainEditorState() {
  return STATE.brainEditor;
}

function artifactViewerState() {
  return STATE.artifactViewer;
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

function destroyArtifactViewer() {
  const state = artifactViewerState();
  state.path = '';
  state.content = '';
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
    STATE.selectedBrainFile = nextFile;
    state.lastLoaded = currentBrainContent(nextFile);
    state.draft = state.lastLoaded;
    destroyBrainEditor();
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
  if (state.view !== 'edit') return null;
  host.innerHTML = '<div class="project-empty project-empty-inline">Loading CodeMirror editor...</div>';
  try {
    if (!window.OdysseusCodeEditorLoader) {
      throw new Error('CodeMirror loader is unavailable.');
    }
    await ensureCodeMirrorBundle();
  } catch (err) {
    host.innerHTML = '<div class="project-empty project-empty-inline">CodeMirror failed to load. Check browser console for module/CSP errors.</div>';
    console.error('[BrainEditor] CodeMirror mount failed', { fileName, message: err?.message || String(err) });
    return null;
  }
  if (mountToken !== state.mountToken || state.view !== 'edit' || !host.isConnected) return null;
  host.innerHTML = '';
  const initialValue = String(value ?? '');
  const fallbackValue = !state.dirty ? currentBrainContent(fileName) : '';
  state.editor = window.OdysseusCodeEditor.mount({
    container: host,
    value: initialValue || fallbackValue,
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
  syncBrainEditorStatus();
  return state.editor;
}

async function mountReadOnlyCodeViewerHost(host, { path, value, lineRange } = {}) {
  if (!(host instanceof HTMLElement)) return null;
  host.innerHTML = '<div class="project-empty project-empty-inline">Loading artifact viewer...</div>';
  try {
    if (!window.OdysseusCodeEditorLoader) {
      throw new Error('CodeMirror loader is unavailable.');
    }
    await ensureCodeMirrorBundle();
  } catch (err) {
    host.innerHTML = '<div class="project-empty project-empty-inline">CodeMirror failed to load. Check browser console for module/CSP errors.</div>';
    console.error('[ArtifactViewer] CodeMirror mount failed', { path, message: err?.message || String(err) });
    return null;
  }
  if (!host.isConnected) return null;
  host.innerHTML = '';
  const initialValue = String(value ?? '');
  host.dataset.artifactLanguage = getLanguageForPath(path || 'artifact.txt');
  const editor = window.OdysseusCodeEditor.mount({
    container: host,
    value: initialValue || '(empty)',
    path: path || 'artifact.txt',
    readOnly: true,
  });
  if (lineRange) {
    if (lineRange.start === lineRange.end) {
      editor.goToLine?.(lineRange.start);
    } else {
      editor.goToLineRange?.(lineRange.start, lineRange.end);
    }
  }
  editor.setLanguageByPath?.(path || 'artifact.txt');
  editor.setReadOnly?.(true);
  editor.focus?.();
  return editor;
}

async function mountArtifactViewerHost(host, { path, value, lineRange } = {}) {
  const editor = await mountReadOnlyCodeViewerHost(host, { path, value, lineRange });
  const state = artifactViewerState();
  state.path = String(path || '');
  state.content = String(value ?? '');
  return editor;
}

async function mountArtifactViewerHosts(root = workspaceRoot()) {
  if (!(root instanceof HTMLElement)) return;
  const hosts = root.querySelectorAll?.('[data-artifact-viewer-host]') || [];
  const lineRange = parseLineRangeHash(window.location.hash);
  for (const host of hosts) {
    if (!(host instanceof HTMLElement)) continue;
    await mountReadOnlyCodeViewerHost(host, {
      path: host.dataset.artifactPath || '',
      value: host.dataset.artifactContent || '',
      lineRange,
    });
  }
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
  const counts = projectQueueSnapshot();
  const next = counts.NEXT ?? 0;
  const blocked = counts.BLOCKED ?? 0;
  if (next > 0) {
    return `${next} queued task${next === 1 ? '' : 's'}`;
  }
  if (blocked > 0) {
    return `${blocked} blocked task${blocked === 1 ? '' : 's'}`;
  }
  return 'No queued tasks';
}

function queueHasNextTask() {
  return (projectQueueSnapshot().NEXT ?? 0) > 0;
}

function updateRunNextButtons() {
  const disabled = !queueHasNextTask();
  const buttons = [
    dom('project-run-next-btn'),
    dom('project-run-next-btn-overview'),
  ].filter(Boolean);
  for (const button of buttons) {
    button.disabled = disabled;
    button.title = disabled ? 'No next task available yet' : 'Run the next queued task';
  }
}

async function activateProject(projectId, projectName) {
  if (!projectId) return;
  const project = STATE.projects.find((p) => p.id === projectId) || null;
  const smokeLab = isSmokeLabProject(project);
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
    lens: smokeLab ? 'smoke_lab' : 'project',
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

function runStatusText(run = latestRun()) {
  if (!run) return 'No runs yet';
  return `Latest run ${runStatusLabel(run.status)}`;
}

function projectListBadges(project, { active = false } = {}) {
  const brain = project?.brain || {};
  const run = project?.last_run || project?.run || null;
  const runStatus = project?.last_run_status ? { status: project.last_run_status } : run;
  const badges = [
    projectSourceLabel(project),
    brain.exists ? 'Brain synced' : 'Brain missing',
    queueSummaryText(project),
  ];
  if (runStatus?.status) {
    badges.push(runStatusText(runStatus));
  }
  if (project?.last_validation?.status) {
    badges.push(`Validation ${String(project.last_validation.status).replace(/_/g, ' ')}`);
  }
  if (active) {
    badges.unshift('Active project');
  }
  return badges;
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
    dom('project-primary-action-btn'),
    dom('workspace-primary-action-btn'),
    dom('project-picker-set-active-btn'),
    dom('project-picker-open-lens-btn'),
    dom('project-picker-create-btn'),
    dom('project-picker-continue-chat-btn'),
    dom('project-picker-close-btn'),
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
    dom('workspace-open-smoke-lab-btn'),
    dom('workspace-create-demo-btn'),
    dom('workspace-refresh-btn'),
    dom('workspace-analyze-btn'),
    dom('workspace-run-next-btn'),
    dom('workspace-review-btn'),
    dom('workspace-refresh-intelligence-btn'),
    dom('workspace-exit-project-btn'),
    dom('codex-run-submit-btn'),
    dom('codex-run-smoke-btn'),
  ].filter(Boolean);
  for (const btn of buttons) {
    btn.disabled = STATE.busy;
  }
}

async function refreshCodexStatus() {
  const statusEl = codexStatusLine();
  const modalEl = codexModal();
  if (!statusEl || !modalEl) return null;
  try {
    const project = selectedProject();
    const url = new URL(`${API}/api/codex/status`);
    if (project?.id) url.searchParams.set('project_id', project.id);
    const res = await fetch(url.toString(), {
      credentials: 'same-origin',
    });
    if (res.status === 404) {
      setCodexStatus('Codex status route not registered / backend not restarted.', 'danger');
      setCodexHeaderNote('Codex status route not registered / backend not restarted.', 'danger');
      setCodexStatusDetails([
        'The backend returned 404 for /api/codex/status.',
        'Restart the backend after deploying the Codex routes.',
      ]);
      codexSubmitButton()?.setAttribute('disabled', 'disabled');
      codexSmokeButton()?.setAttribute('disabled', 'disabled');
      return null;
    }
    if (!res.ok) {
      throw new Error(`${res.status} ${res.statusText}`);
    }
    const payload = await res.json();
    STATE.codex.status = payload;
    setCodexStatusDetails(formatCodexStatusDetails(payload));
    if (payload.workspace_audit && payload.workspace_audit.ok === false) {
      setCodexStatus('Codex workspace audit blocked.', 'danger');
      setCodexHeaderNote(payload.workspace_audit.reason || 'Codex workspace audit blocked.', 'danger');
      codexSubmitButton()?.setAttribute('disabled', 'disabled');
      codexSmokeButton()?.setAttribute('disabled', 'disabled');
      return payload;
    }
    if (payload.available) {
      const sandboxAudit = payload.sandbox_audit || {};
      if (sandboxAudit.internal_codex_sandbox_available === false && sandboxAudit.recommended_mode) {
        setCodexHeaderNote(`Codex internal sandbox unavailable. Recommended: ${sandboxAudit.recommended_mode}.`, 'warning');
      } else {
        setCodexHeaderNote('Codex CLI ready.', 'success');
      }
      setCodexStatus('Codex CLI ready.', 'success');
      codexSubmitButton()?.removeAttribute('disabled');
      codexSmokeButton()?.removeAttribute('disabled');
      return payload;
    }
    setCodexStatus('Codex CLI not found in backend environment.', 'danger');
    setCodexHeaderNote('Codex CLI not found in backend environment.', 'danger');
    if (!payload.selected_codex_path && !payload.shutil_which_codex && !payload.odysseus_codex_path && !payload.saved_codex_path) {
      setCodexStatusDetails([
        'No Codex executable was selected.',
        'Check ODYSSEUS_CODEX_PATH, the saved project setting, or backend PATH.',
      ]);
    }
    codexSubmitButton()?.setAttribute('disabled', 'disabled');
    codexSmokeButton()?.setAttribute('disabled', 'disabled');
    return payload;
  } catch (err) {
    if ((err?.message || '').includes('404')) {
      setCodexStatus('Codex status route not registered / backend not restarted.', 'danger');
      setCodexHeaderNote('Codex status route not registered / backend not restarted.', 'danger');
      setCodexStatusDetails([
        'The backend returned 404 for /api/codex/status.',
        'Restart the backend after deploying the Codex routes.',
      ]);
      codexSubmitButton()?.setAttribute('disabled', 'disabled');
      codexSmokeButton()?.setAttribute('disabled', 'disabled');
      return null;
    }
    setCodexStatus(`Could not check Codex status: ${err.message}`, 'warning');
    setCodexStatusDetails([]);
    return null;
  }
}

function syncCodexProjectFields(project) {
  const line = codexProjectLine();
  if (!line) return;
  line.textContent = codexProjectSummary(project);
  const prompt = codexPrompt();
  if (prompt && !prompt.value.trim()) {
    prompt.value = `Inspect the selected project and make the smallest safe improvement.`;
  }
  const timeout = codexTimeout();
  if (timeout && !timeout.value) {
    timeout.value = '300';
  }
  setCodexHeaderNote('', 'muted');
  setCodexStatusDetails([]);
}

async function openCodexRunModalCore(options = {}) {
  const project = selectedProject();
  if (!project) {
    uiModule.showToast('Create or choose a project before running Codex');
    return false;
  }
  STATE.codex.projectId = project.id;
  setCodexModalOpen(true);
  syncCodexProjectFields(project);
  const prompt = codexPrompt();
  if (prompt && options.prompt) {
    prompt.value = options.prompt;
  }
  const mode = codexMode();
  if (mode && options.mode) {
    mode.value = options.mode;
  } else if (mode && STATE.codex.status?.runtime_mode?.effective_mode) {
    mode.value = STATE.codex.status.runtime_mode.effective_mode;
  } else if (mode && STATE.codex.status?.sandbox_audit?.recommended_mode) {
    mode.value = STATE.codex.status.sandbox_audit.recommended_mode;
  }
  const timeout = codexTimeout();
  if (timeout && options.timeoutSeconds) {
    timeout.value = String(options.timeoutSeconds);
  }
  codexSubmitButton()?.removeAttribute('disabled');
  setCodexStatusDetails([]);
  setCodexHeaderNote('Codex availability will be checked when you click Run Codex.', 'muted');
  setCodexStatus('Ready to check Codex availability.', 'muted');
  const currentSessionId = sessionModule.getCurrentSessionId?.() || null;
  if (currentSessionId) {
    setCodexHeaderNote('Codex will use the current chat session when you click Run Codex.', 'muted');
  }
  requestAnimationFrame(() => codexPrompt()?.focus());
  return true;
}

async function submitCodexRun() {
  const project = selectedProject();
  const sessionId = sessionModule.getCurrentSessionId?.() || null;
  const prompt = codexPrompt()?.value.trim() || '';
  const mode = codexMode()?.value || 'safe_workspace';
  const timeoutSeconds = Number.parseInt(codexTimeout()?.value || '300', 10) || 300;
  if (!project) {
    uiModule.showError('Codex needs a project workspace.');
    return;
  }
  if (!prompt) {
    uiModule.showError('Enter a Codex prompt before running.');
    return;
  }
  if (STATE.codex.busy) return;

  STATE.codex.busy = true;
  setBusy(true);
  try {
    setCodexStatus('Checking Codex availability...', 'muted');
    const status = STATE.codex.status || null;
    if (status && status.available === false) {
      setCodexHeaderNote('Codex availability probe is unavailable, but Odysseus will still try the run.', 'warning');
    }
    setCodexStatus('Running Codex...', 'muted');
    setCodexModalOpen(false);
    const payload = await fetchJSON(`${API}/api/codex/project/${encodeURIComponent(project.id)}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project_id: project.id,
        session_id: sessionId,
        prompt,
        mode,
        timeout_seconds: timeoutSeconds,
        source: 'chat',
      }),
    });
    uiModule.showToast(`Codex ${payload.status || 'completed'}`);
    await sessionModule.loadSessions?.().catch(() => {});
    if (payload?.session_id) {
      await sessionModule.selectSession(payload.session_id, { keepSidebar: true });
    }
    await loadProjects(project.id);
    await loadProjectContext();
  } catch (err) {
    setCodexStatus(err.message, 'danger');
    uiModule.showError(`Codex run failed: ${err.message}`);
  } finally {
    STATE.codex.busy = false;
    setBusy(false);
  }
}

async function submitCodexSmokeTest() {
  const project = selectedProject();
  const sessionId = sessionModule.getCurrentSessionId?.() || null;
  const mode = codexMode()?.value || 'safe_workspace';
  const timeoutSeconds = Number.parseInt(codexTimeout()?.value || '300', 10) || 300;
  if (!project) {
    uiModule.showError('Codex needs a project workspace.');
    return;
  }
  if (STATE.codex.busy) return;

  STATE.codex.busy = true;
  setBusy(true);
  try {
    setCodexStatus('Checking Codex availability for smoke test...', 'muted');
    const status = await refreshCodexStatus();
    if (!status?.available) {
      return;
    }
    setCodexStatus('Running Codex integration smoke test...', 'muted');
    const payload = await fetchJSON(`${API}/api/codex/project/${encodeURIComponent(project.id)}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project_id: project.id,
        session_id: sessionId,
        mode,
        timeout_seconds: timeoutSeconds,
        source: 'smoke',
      }),
    });
    setCodexModalOpen(false);
    openEvidenceModal({
      status: payload?.task_status || payload?.status || 'completed',
      evidence: payload?.evidence || [],
      validation: payload?.classification || payload?.validation || {},
      run: payload?.run || null,
      project: payload?.project || project,
      summary: payload?.summary || '',
      smoke_test: payload?.smoke_test || null,
      parsed_events: payload?.parsed_events || [],
      workspace_audit: payload?.workspace_audit || null,
      sandbox_audit: payload?.sandbox_audit || null,
      changed_files: payload?.changed_files || [],
      artifact_dir: payload?.artifact_dir || '',
    });
    uiModule.showToast(`Codex smoke test ${payload?.task_status || payload?.status || 'completed'}`);
    await sessionModule.loadSessions?.().catch(() => {});
    if (payload?.session_id) {
      await sessionModule.selectSession(payload.session_id, { keepSidebar: true });
    }
    await loadProjects(project.id);
    await loadProjectContext();
  } catch (err) {
    setCodexStatus(err.message, 'danger');
    uiModule.showError(`Codex smoke test failed: ${err.message}`);
  } finally {
    STATE.codex.busy = false;
    setBusy(false);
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
  const query = STATE.projectPickerQuery || '';
  const projects = STATE.projects.filter((project) => projectMatchesPickerQuery(project, query));
  const pickerMode = projectPickerModeActive();
  const selected = selectedProject();
  if (!STATE.projects.length) {
    list.innerHTML = emptyState('No projects registered yet. Add one from the workspace or create a demo project to get started.');
    return;
  }
  if (!projects.length) {
    list.innerHTML = emptyState(
      `No projects match "${query}". Try a shorter project name, workspace path, or source label.`,
      {
        action: `<button type="button" class="memory-toolbar-btn" id="project-picker-clear-search-btn">Clear search</button>`,
      },
    );
    queueMicrotask(() => {
      dom('project-picker-clear-search-btn')?.addEventListener('click', () => {
        STATE.projectPickerQuery = '';
        const input = projectPickerSearchInput();
        if (input) input.value = '';
        renderAllPanels();
      });
    });
    return;
  }
  const selectedProjectMarkup = pickerMode && selected ? `
    <div class="project-picker-summary">
      <div class="project-picker-summary-copy">
        <div class="project-workspace-kicker">Selected project</div>
        <div class="project-picker-summary-title">${esc(selected.name || selected.id)}</div>
        <div class="project-picker-summary-meta">
          ${esc(projectDisplayPath(selected) || projectBackendPath(selected) || 'Managed workspace')}
          ${selected.source_label || selected.source_type ? ` · ${esc(projectSourceLabel(selected))}` : ''}
        </div>
      </div>
      <div class="project-picker-summary-actions">
        <button type="button" class="memory-toolbar-btn project-picker-summary-btn" id="project-picker-summary-use-btn" title="Use this project in Chat">Use project</button>
        <button type="button" class="memory-toolbar-btn project-picker-summary-btn" id="project-picker-summary-open-btn" title="Open the selected project lens">Open Lens</button>
      </div>
    </div>
  ` : '';
  list.innerHTML = `
    ${selectedProjectMarkup}
    <div class="project-picker-results-count">${projects.length} project${projects.length === 1 ? '' : 's'} matched${query ? ` for “${esc(query)}”` : ''}</div>
    ${projects.map((project) => {
    const active = project.id === STATE.selectedProjectId ? ' active' : '';
    return `
      ${renderProjectCardComponent({
        ...project,
        source_label: projectSourceLabel(project),
        workspace_label: projectDisplayPath(project) || projectBackendPath(project) || 'Managed workspace',
      }, {
        active,
        badges: projectListBadges(project, { active: project.id === STATE.selectedProjectId }),
      })}
    `;
  }).join('')}
  `;

  list.querySelectorAll('.project-card').forEach((button) => {
    button.addEventListener('click', () => {
      const projectId = button.dataset.projectId;
      const project = STATE.projects.find((item) => item.id === projectId) || null;
      if (projectPickerModeActive()) {
        STATE.selectedProjectId = projectId;
        renderAllPanels();
        return;
      }
      void activateProject(projectId, project?.name || button.querySelector('strong')?.textContent || '');
    });
  });
  dom('project-picker-summary-use-btn')?.addEventListener('click', () => {
    const project = selectedProject();
    if (!project) return;
    const modalEl = modal();
    if (modalEl) {
      modalEl.classList.add('hidden');
      modalEl.style.display = '';
    }
    setProjectPickerMode(false);
    Modals.close('project-cockpit-modal');
    void activateProject(project.id, project.name || project.id);
  });
  dom('project-picker-summary-open-btn')?.addEventListener('click', () => {
    const project = selectedProject();
    if (!project) return;
    const modalEl = modal();
    if (modalEl) {
      modalEl.classList.add('hidden');
      modalEl.style.display = '';
    }
    setProjectPickerMode(false);
    Modals.close('project-cockpit-modal');
    void activateProject(project.id, project.name || project.id);
    void openProjectCockpit();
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
    `<span>${brain.exists ? 'Brain synced' : 'Brain missing'}</span>`,
    `<span>${esc(queueSummaryText(project))}</span>`,
    `<span>${esc(runStatusText(run))}</span>`,
    `<span>Validation ${esc((validation.status || 'unknown').replace(/_/g, ' '))}</span>`,
    `<details class="project-meta-drawer">
      <summary>Technical details</summary>
      <div class="project-meta-drawer-body">${debugBits.join('')}</div>
    </details>`,
  ].join('');
}

function renderProjectHeader() {
  const project = selectedProject();
  setProjectHeader(project);
  const primary = projectPrimaryAction(project);
  const secondary = projectSecondaryActions(project);
  const primaryButtons = [dom('project-primary-action-btn'), dom('workspace-primary-action-btn')].filter(Boolean);
  for (const primaryButton of primaryButtons) {
    primaryButton.innerHTML = `${icon(primary.iconName, { size: 14 })}<span class="project-action-label">${esc(primary.label)}</span>`;
    primaryButton.title = primary.title;
    primaryButton.disabled = !!primary.disabled;
    primaryButton.dataset.primaryAction = primary.kind;
    if (primaryButton.dataset.primaryBound !== '1') {
      primaryButton.dataset.primaryBound = '1';
      primaryButton.addEventListener('click', () => {
        void handlePrimaryProjectAction(primaryButton.dataset.primaryAction || primary.kind);
      });
    }
  }
  const menuPairs = [
    { buttonId: 'project-actions-menu-toggle', menuId: 'project-actions-menu-panel' },
    { buttonId: 'workspace-actions-menu-toggle', menuId: 'workspace-actions-menu-panel' },
  ];
  for (const { buttonId, menuId } of menuPairs) {
    const button = dom(buttonId);
    const menu = dom(menuId);
    if (!button || !menu) continue;
    button.innerHTML = `${icon('more-horizontal', { size: 14 })}<span class="project-action-label">${esc(projectActionMenuLabel())}</span>`;
    button.title = projectActionMenuTitle();
    button.dataset.actionMenuToggle = menuId;
    if (button.dataset.actionMenuBound !== '1') {
      button.dataset.actionMenuBound = '1';
      button.addEventListener('click', () => {
        toggleActionMenu(menuId, buttonId);
      });
    }
  }
  if (!document.body.dataset.projectActionMenuBound) {
    document.body.dataset.projectActionMenuBound = '1';
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.project-action-menu')) return;
      setActionMenuState('project-actions-menu-panel', 'project-actions-menu-toggle', false);
      setActionMenuState('workspace-actions-menu-panel', 'workspace-actions-menu-toggle', false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        setActionMenuState('project-actions-menu-panel', 'project-actions-menu-toggle', false);
        setActionMenuState('workspace-actions-menu-panel', 'workspace-actions-menu-toggle', false);
      }
    });
  }
  const runNextButtons = [dom('project-run-next-btn'), dom('workspace-run-next-btn')].filter(Boolean);
  for (const button of runNextButtons) {
    button.hidden = !project || primary.kind === 'run-next';
  }
  for (const action of secondary) {
    for (const button of [dom(action.id), dom(action.id.replace('project-', 'workspace-'))].filter(Boolean)) {
      button.innerHTML = `${icon(action.iconName, { size: 14 })}<span class="project-action-label">${esc(action.label)}</span>`;
      button.title = action.title;
      button.disabled = !!action.disabled;
      button.dataset.projectAction = action.kind;
    }
  }
  const backChatBtn = dom('workspace-back-chat-btn');
  if (backChatBtn) {
    backChatBtn.innerHTML = `${icon('arrow-left', { size: 14 })}<span class="project-action-label">Continue in Chat</span>`;
  }
  const exitProjectBtn = dom('workspace-exit-project-btn');
  if (exitProjectBtn) {
    exitProjectBtn.innerHTML = `${icon('log-out', { size: 14 })}<span class="project-action-label">Leave project</span>`;
  }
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
      { value: 'blank', label: 'Blank project' },
      { value: 'from_chat', label: 'Create from this chat' },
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
  } else if (STATE.projectSourceType === 'blank' || STATE.projectSourceType === 'from_chat') {
    help.textContent = STATE.projectSourceType === 'from_chat'
      ? 'Create an empty workspace linked to this chat for artifacts, notes, and runs.'
      : 'Create an empty workspace for artifacts, notes, and runs.';
    submit.textContent = 'Create project';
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
    panel.innerHTML = '<div class="project-empty project-empty-large">No project selected yet. Create a blank project, choose an existing project, or keep chatting without linking one.</div>';
    return;
  }
  const brain = project.brain || {};
  const validation = project.last_validation || {};
  const run = latestRun();
  const settings = STATE.settings || project.settings || {};
  const health = STATE.health || {};
  const healthWarnings = normalizeWarnings(Array.isArray(health.warnings) ? health.warnings : [])
    .filter((warning) => !(warning.toLowerCase() === 'validation not configured' && !health.validation_configured));
  const managedSummary = isSmokeLabProject(project)
    ? 'Smoke Lab project · Managed by Odysseus'
    : isDemoProject(project)
      ? 'Demo project · Managed by Odysseus'
    : (project.managed_by_odysseus ? 'Managed by Odysseus' : 'Not managed by Odysseus');
  const primary = projectPrimaryAction(project);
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
        <div class="project-overview-value">${brain.exists ? 'Synced' : 'Missing'}</div>
        <div class="project-overview-meta">${esc(queueSummaryText(project))} · Updated: ${esc(brain.last_updated_at || 'n/a')}</div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Settings</div>
        <div class="project-overview-value">${esc((settings.preferred_mode || project.preferred_mode || 'hobby').replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()))}</div>
        <div class="project-overview-meta">Default validation: ${esc(settings.default_validation || 'n/a')}</div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Codex access</div>
        <div class="project-overview-value">Managed in Settings</div>
        <div class="project-overview-meta">The official Codex link now lives in Settings → Account. Cockpit is legacy and read-only.</div>
        <div class="project-overview-actions" style="margin-top:12px;">
          <button type="button" id="project-open-settings-codex-btn" class="memory-toolbar-btn" title="Open Settings → Account to manage the Codex link">Open Settings</button>
        </div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Source</div>
        <div class="project-overview-value">${esc(projectSourceLabel(project))}</div>
        <div class="project-overview-meta">${esc(projectGitLabel(project))}</div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Validation</div>
        <div class="project-overview-value">${esc((validation.status || 'unknown').replace(/_/g, ' '))}</div>
        <div class="project-overview-meta">${esc(validation.command || 'No validation command yet')}</div>
      </article>
      <article class="project-overview-card">
        <div class="project-overview-kicker">Next step</div>
        <div class="project-overview-value">${esc(primary.label)}</div>
        <div class="project-overview-meta">${esc(runStatusText(run))} · ${esc(queueSummaryText(project))}</div>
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
        <div class="project-health-row"><span>${health.brain_exists ? '✓' : '!'}</span><span>${health.brain_exists ? 'Brain synced' : 'Brain missing'}</span></div>
        <div class="project-health-row"><span>${health.queue_parse_ok ? '✓' : '!'}</span><span>${health.queue_parse_ok ? 'Queue readable' : 'Queue needs attention'}</span></div>
        <div class="project-health-row"><span>${health.validation_configured ? '✓' : '!'}</span><span>${health.validation_configured ? 'Validation configured' : 'Validation not configured'}</span></div>
        ${health.last_run_status ? `<div class="project-health-row"><span>•</span><span>Latest run: ${esc(runStatusLabel(health.last_run_status))}</span></div>` : ''}
        ${healthWarnings.map((warning) => `<div class="project-health-row"><span>!</span><span>${esc(warning)}</span></div>`).join('')}
      </div>
    </div>
    <div class="project-overview-actions">
      <button type="button" id="project-analyze-btn-overview" class="memory-toolbar-btn" title="Refresh project intelligence">${icon('scan-search', { size: 14 })}<span>Analyze project</span></button>
      <button type="button" id="project-run-next-btn-overview" class="memory-toolbar-btn" title="Run the next queued task">${icon('play', { size: 14 })}<span>Run next task</span></button>
      <button type="button" id="project-review-btn-overview" class="memory-toolbar-btn" title="Open the latest run review">${icon('clipboard-check', { size: 14 })}<span>Review latest run</span></button>
      <button type="button" id="project-path-copy-btn" class="memory-toolbar-btn" title="Copy the project path">${icon('copy', { size: 14 })}<span>Copy path</span></button>
      <button type="button" id="project-brain-open-btn" class="memory-toolbar-btn" title="Open the Brain tab">${icon('brain', { size: 14 })}<span>Open Brain</span></button>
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
  dom('project-open-settings-codex-btn')?.addEventListener('click', () => {
    if (window.settingsModule && typeof window.settingsModule.open === 'function') {
      window.settingsModule.open('account');
    }
  });
}

function renderBrainPanel() {
  const panel = dom('project-brain-panel');
  const project = selectedProject();
  if (!panel) return;
  if (!project) {
    panel.innerHTML = emptyState('Open Brain after selecting a project to inspect and edit its memory files.', { large: true });
    return;
  }

  const files = STATE.brain?.files || {};
  const names = Object.keys(files);
  if (!names.length) {
    const state = brainEditorState();
    const selected = STATE.selectedBrainFile || 'state.md';
    const grouped = brainFilesGrouped(names);
    const fileGroups = [
      { title: 'Core', items: grouped.core.map((name) => ({ name, readOnly: !isEditableBrainFile(name) })), empty: 'No core files yet.' },
      { title: 'Handoffs', items: grouped.handoffs.map((name) => ({ name, readOnly: true })), empty: 'No handoffs yet.' },
      { title: 'Reviews', items: grouped.reviews.map((name) => ({ name, readOnly: true })), empty: 'No reviews yet.' },
      { title: 'Intelligence', items: grouped.intelligence.map((name) => ({ name, readOnly: true })), empty: 'No intelligence files yet.' },
      { title: 'Other files', items: grouped.other.map((name) => ({ name, readOnly: !isEditableBrainFile(name) })), empty: 'No other files.' },
    ].filter((group) => group.items.length || group.title === 'Core');
    panel.innerHTML = brainFileViewerMarkup({
      project,
      state,
      files,
      selectedFile: selected,
      activeContent: '',
      canEdit: isEditableBrainFile(selected),
      groups: fileGroups,
    });
    void mountArtifactViewerHosts(panel);
    panel.querySelectorAll('[data-brain-view]').forEach((button) => {
      button.addEventListener('click', () => {
        setBrainEditorView(button.dataset.brainView);
        renderBrainPanel();
      });
    });
    return;
  }

  const selectedResolved = resolveBrainFileSelection(files, STATE.selectedBrainFile);
  STATE.selectedBrainFile = selectedResolved.fileName;
  const selectedContent = selectedResolved.content;

  const state = brainEditorState();
  if (state.fileName !== STATE.selectedBrainFile) {
    destroyBrainEditor();
    state.fileName = STATE.selectedBrainFile;
    state.lastLoaded = selectedContent;
    state.draft = state.lastLoaded;
    state.dirty = false;
    state.readOnly = !isEditableBrainFile(state.fileName);
  } else if (!state.dirty && state.lastLoaded !== selectedContent) {
    state.lastLoaded = selectedContent;
    state.draft = selectedContent;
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
  const activeContent = resolveBrainEditorValue({
    files,
    selectedFile: STATE.selectedBrainFile,
    dirty: state.dirty,
    draft: state.draft,
  });
  const canEdit = isEditableBrainFile(state.fileName);
  state.panelRoot = panel;
  destroyBrainEditor();
  const actionScope = panel;
  panel.innerHTML = `
    ${brainFileViewerMarkup({
      project,
      state,
      files,
      selectedFile: STATE.selectedBrainFile,
      activeContent,
      canEdit,
      groups: fileGroups,
      idPrefix: '',
    })}
  `;
  void mountArtifactViewerHosts(panel);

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
  actionScope.querySelector('#brain-reload-btn')?.addEventListener('click', async () => {
    await loadProjectBrain();
    state.draft = currentBrainContent();
    state.lastLoaded = currentBrainContent();
    state.dirty = false;
    renderBrainPanel();
  });
  actionScope.querySelector('#brain-copy-btn')?.addEventListener('click', async () => {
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
  actionScope.querySelector('#brain-save-btn')?.addEventListener('click', async () => {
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
    panel.innerHTML = emptyState('No runs yet. Run Analyze to create the first run and establish a baseline.', { large: true });
    return;
  }
  if (!STATE.runs.length) {
    panel.innerHTML = emptyState('No runs yet. Run Analyze to create the first run and establish a baseline.', { large: true });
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
        const semanticStatus = run.run_report?.outcome?.classification || run.validation?.semantic_classification || run.validation?.task_status || run.status;
        const statusClass = runStatusTone(semanticStatus);
        const validationStatus = runValidationLabel(run, run.validation || {});
        const title = run.task_title || run.task_id || run.action || run.id;
        return `
          <article class="project-run-item${active}">
            <div class="project-run-top">
              <div class="project-run-title">${esc(title)}</div>
              ${statusPill(runStatusLabel(semanticStatus || 'created'), { tone: statusClass })}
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
  if (!tasks.length) return emptyState('Nothing here yet.', { large: false });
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
    panel.innerHTML = emptyState('Select a project to see what is waiting to run and which task should move next.', { large: true });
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
        <div class="project-intelligence-header-title">Task queue</div>
        <div class="project-intelligence-header-meta">Queued work for ${esc(project.name || project.id)}</div>
      </div>
      ${actionBar([
        { id: 'queue-add-task-btn', label: 'Add Task', iconName: 'plus', className: 'memory-toolbar-btn', title: 'Add a new task to the queue' },
        { id: 'queue-reload-btn', label: 'Reload', iconName: 'refresh-cw', className: 'memory-toolbar-btn', title: 'Reload the queue from disk' },
        { id: 'queue-copy-path-btn', label: 'Copy path', iconName: 'copy', className: 'memory-toolbar-btn', title: 'Copy the queue path' },
      ])}
    </div>
    <div class="project-queue-summary project-overview-summary">
      <div class="project-overview-kicker">Summary</div>
      <div class="project-overview-summary-text">
        ${esc(queueSummaryText(project))} · Doing ${esc(queue.counts?.DOING ?? 0)} · Done ${esc(queue.counts?.DONE ?? 0)} · Blocked ${esc(queue.counts?.BLOCKED ?? 0)}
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
      <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="queue.json" data-artifact-content="${esc(JSON.stringify(queue, null, 2))}"></div>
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
          <button type="button" class="memory-toolbar-btn project-intelligence-open-btn" data-intelligence-file="${esc(intelligenceFileForCard(fileKey))}" title="Open the backing Brain file">Open file</button>
          <button type="button" class="memory-toolbar-btn project-intelligence-diagnostics-btn" data-intelligence-diagnostics-key="${esc(fileKey)}"${diagnosticsIndex == null ? '' : ` data-intelligence-diagnostics-index="${esc(diagnosticsIndex)}"`} title="Open diagnostics for this card">Diagnostics</button>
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
    panel.innerHTML = '<div class="project-empty project-empty-large">Select a project to inspect the intelligence cards and health signals that explain its current state.</div>';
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
  const demoLike = isDemoProject(project) || isSmokeLabProject(project) || projectKind === 'unknown';
  const intelligenceError = STATE.intelligenceError ? `<div class="project-empty project-empty-inline">${esc(STATE.intelligenceError)}</div>` : '';
  const diagnostics = [];

  const cards = [];
  cards.push(renderIntelligenceCard({
    title: 'Project state',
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
    title: 'Brain health',
    badge: 'Brain',
    summary: `Updated: ${brainHealth.last_updated_at || 'n/a'} · Next: ${brainHealth.queue_count ?? 0} · Blocked: ${brainHealth.blocked_count ?? 0}`,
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
      <button type="button" id="project-refresh-intelligence-panel-btn" class="memory-toolbar-btn" title="Refresh project intelligence from the current files">Refresh brain context</button>
    </div>
    ${intelligenceError}
    <div class="project-intelligence-grid">
      ${cards.join('')}
    </div>
    <div class="project-workspace-drawer-inline">
      <button type="button" id="project-intelligence-diagnostics-btn" class="memory-toolbar-btn" title="Open diagnostics for the current intelligence snapshot">Diagnostics</button>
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
  const primary = projectPrimaryAction(project);
  const secondary = projectSecondaryActions(project);
  return `
    <div class="project-workspace-header">
      <div class="project-workspace-header-top">
        <div class="project-workspace-header-copy">
          <div class="project-workspace-kicker">Project</div>
          <h2 class="project-workspace-title">${esc(project?.name || 'Project')}</h2>
          <div class="project-workspace-subtitle">
            ${esc(projectSourceLabel(project))} · ${project?.brain?.exists ? 'Brain synced' : 'Brain missing'} · ${esc(queueSummaryText(project))} · ${esc(latestRunStatusLabel(run))}
          </div>
        </div>
        <div class="project-workspace-actions">
          <div class="project-workspace-action-group project-workspace-action-group-primary">
            <button type="button" id="workspace-primary-action-btn" class="memory-toolbar-btn project-action-primary" data-workspace-action="${esc(primary.kind)}" title="${esc(primary.title)}">${icon(primary.iconName, { size: 14 })}<span class="project-action-label">${esc(primary.label)}</span></button>
            <div class="project-action-menu">
              <button type="button" id="workspace-actions-menu-toggle" class="memory-toolbar-btn project-action-menu-toggle" title="Show more project actions" aria-expanded="false" aria-controls="workspace-actions-menu-panel">${icon('more-horizontal', { size: 14 })}<span class="project-action-label">${esc(projectActionMenuLabel())}</span></button>
              <div id="workspace-actions-menu-panel" class="project-action-menu-panel" hidden>
                ${secondary.map((action) => {
                  const menuId = action.id === 'project-analyze-btn'
                    ? 'workspace-analyze-btn'
                    : action.id === 'project-review-btn'
                      ? 'workspace-review-btn'
                      : action.id === 'project-refresh-intelligence-btn'
                        ? 'workspace-refresh-intelligence-btn'
                        : action.id === 'project-run-next-btn'
                          ? 'workspace-run-next-btn'
                          : '';
                  if (!menuId) return '';
                  return `<button type="button" id="${menuId}" class="memory-toolbar-btn" data-workspace-action="${esc(action.kind)}"${action.disabled ? ' disabled' : ''} title="${esc(action.title)}">${icon(action.iconName, { size: 14 })}<span class="project-action-label">${esc(action.label)}</span></button>`;
                }).join('')}
              </div>
            </div>
          </div>
          <div class="project-workspace-action-group project-workspace-action-group-nav">
            <button type="button" id="workspace-back-chat-btn" class="memory-toolbar-btn" data-workspace-action="back-chat" title="Return to Chat without losing the project context">${icon('arrow-left', { size: 14 })}<span class="project-action-label">Continue in Chat</span></button>
            <button type="button" id="workspace-exit-project-btn" class="memory-toolbar-btn danger" data-workspace-action="exit-project" title="Leave the current project and clear the focus">${icon('log-out', { size: 14 })}<span class="project-action-label">Leave project</span></button>
          </div>
        </div>
      </div>
      ${hasNextTask ? '' : '<div class="project-workspace-helper">No next task is queued yet. Review the latest run or continue in Chat to create one.</div>'}
      <div class="project-workspace-tabs">
        ${PROJECT_TABS.map((tab) => workspaceTabButton(tab, tab[0].toUpperCase() + tab.slice(1), STATE.workspaceTab === tab)).join('')}
      </div>
    </div>
  `;
}

function smokeLabScenarios() {
  if (Array.isArray(STATE.smokeLab.scenarios) && STATE.smokeLab.scenarios.length) {
    return STATE.smokeLab.scenarios;
  }
  return [
    {
      id: 'hermes_only',
      title: 'Hermes only',
      description: 'Run a single chat turn and confirm the session writes evidence.',
      expected: 'Chat responds and session history persists.',
    },
    {
      id: 'hermes_codex',
      title: 'Hermes + Codex',
      description: 'Run Hermes first, then launch Codex inside the smoke workspace.',
      expected: 'Both chat and Codex produce evidence.',
    },
    {
      id: 'queue_lifecycle',
      title: 'Queue lifecycle',
      description: 'Create a task, move it through DOING, and close it via review.',
      expected: 'NEXT becomes DOING and then DONE.',
    },
    {
      id: 'brain_bootstrap',
      title: 'Brain bootstrap',
      description: 'Bootstrap the Brain in a scratch workspace and confirm the seed files.',
      expected: 'Brain files are created and summarized.',
    },
    {
      id: 'project_from_chat',
      title: 'Project from chat',
      description: 'Create a new project linked to the source chat session.',
      expected: 'A new blank project is created from chat.',
    },
  ];
}

function smokeLabScenarioStatus(scenario) {
  const last = STATE.smokeLab.lastResult;
  if (!last) {
    return { label: 'Ready', tone: 'muted' };
  }
  if (STATE.smokeLab.lastScenarioId !== scenario.id) {
    return { label: 'Ready', tone: 'muted' };
  }
  const status = String(last.status || 'completed').toLowerCase();
  return {
    label: runStatusLabel(status),
    tone: runStatusTone(status),
  };
}

function renderSmokeLabDashboard(project) {
  const last = STATE.smokeLab.lastResult;
  const queue = STATE.smokeLab.queue || STATE.queue || {};
  const scenarios = smokeLabScenarios();
  const statusText = last
    ? `${STATE.smokeLab.lastScenarioId || 'scenario'} · ${runStatusLabel(last.status || 'completed')}`
    : 'No scenario has run yet.';
  return `
    <div class="smoke-lab-dashboard">
      <div class="smoke-lab-hero">
        <div class="smoke-lab-hero-copy">
          <div class="smoke-lab-kicker">Smoke Lab</div>
          <h3 class="smoke-lab-title">Coordinated smoke tests for Hermes, Codex, queue, Brain, and chat-to-project flows.</h3>
          <p class="smoke-lab-subtitle">This lens stays separate from real projects so you can repeat the same checks and compare evidence across runs.</p>
        </div>
        <div class="smoke-lab-hero-summary">
          <div><strong>Queue</strong> NEXT ${esc(queue.counts?.NEXT ?? 0)} · DOING ${esc(queue.counts?.DOING ?? 0)} · DONE ${esc(queue.counts?.DONE ?? 0)} · BLOCKED ${esc(queue.counts?.BLOCKED ?? 0)}</div>
          <div><strong>Last run</strong> ${esc(statusText)}</div>
        </div>
      </div>
      <div class="smoke-lab-scenario-grid">
        ${scenarios.map((scenario) => {
          const status = smokeLabScenarioStatus(scenario);
          return `
            <article class="project-workspace-card smoke-scenario-card">
              <div class="project-workspace-card-title">
                <strong>${esc(scenario.title)}</strong>
                ${statusPill(status.label, { tone: status.tone })}
              </div>
              <div class="project-workspace-card-summary">${esc(scenario.description || '')}</div>
              <div class="project-workspace-card-summary smoke-scenario-expected">Expected: ${esc(scenario.expected || 'Evidence is written back to the Smoke Lab project.')}</div>
              <div class="smoke-scenario-actions">
                <button type="button" class="memory-toolbar-btn" data-smoke-scenario-run="${esc(scenario.id)}">Run scenario</button>
              </div>
            </article>
          `;
        }).join('')}
      </div>
      <div class="smoke-lab-results">
        <div class="project-workspace-card project-workspace-card-highlight">
          <div class="project-workspace-card-title"><strong>Latest smoke evidence</strong>${statusPill(last ? runStatusLabel(last.status || 'completed') : 'Idle', { tone: last ? runStatusTone(last.status) : 'muted' })}</div>
          <div class="project-workspace-card-summary">${esc(last?.summary || 'Run a scenario to populate evidence here.')}</div>
        </div>
        <div class="project-workspace-card">
          <div class="project-workspace-card-title"><strong>Smoke Lab project</strong>${statusPill(project?.name || 'Smoke Lab', { tone: 'clean' })}</div>
          <div class="project-workspace-card-summary">${esc(projectBackendPath(project))}</div>
        </div>
      </div>
    </div>
  `;
}

function workspaceExplorerFilterLabel(filter) {
  switch (filter) {
    case 'source':
      return 'Source';
    case 'config':
      return 'Config';
    case 'generated':
      return 'Generated';
    case 'hidden':
      return 'Hidden';
    case 'runtime':
      return 'Runtime';
    case 'all':
    default:
      return 'All';
  }
}

function workspaceExplorerFilteredFiles() {
  const explorer = STATE.workspaceFiles || {};
  const files = Array.isArray(explorer.files) ? explorer.files : [];
  const filter = String(explorer.filter || 'all');
  return files.filter((item) => filter === 'all' || item.category === filter);
}

function workspaceFileExplorer(project) {
  const explorer = STATE.workspaceFiles || {};
  const files = workspaceExplorerFilteredFiles();
  const counts = explorer.counts || {};
  const filters = ['all', 'source', 'config', 'generated', 'hidden', 'runtime'];
  const runtimeLabel = explorer.includeRuntime ? 'Hide runtime files' : 'Show runtime files';
  const hiddenLabel = explorer.includeHidden ? 'Hide hidden files' : 'Show hidden files';
  return `
    <section class="project-workspace-card project-workspace-card-highlight">
      <div class="project-workspace-card-title">
        <strong>Workspace Explorer</strong>
        ${statusPill(`${counts.total ?? files.length} files`, { tone: 'muted' })}
      </div>
      <div class="project-workspace-card-summary">Workspace root: <code>${esc(explorer.root || projectBackendPath(project) || 'n/a')}</code></div>
      <div class="project-run-actions" style="margin:10px 0 12px 0;">
        ${filters.map((filter) => `
          <button type="button" class="memory-toolbar-btn${String(explorer.filter || 'all') === filter ? ' active' : ''}" data-workspace-file-filter="${esc(filter)}">
            ${esc(workspaceExplorerFilterLabel(filter))}
          </button>
        `).join('')}
        <button type="button" class="memory-toolbar-btn" data-workspace-file-toggle="runtime">${esc(runtimeLabel)}</button>
        <button type="button" class="memory-toolbar-btn" data-workspace-file-toggle="hidden">${esc(hiddenLabel)}</button>
      </div>
      ${files.length ? `
        <ul class="project-detail-list">
          ${files.slice(0, 120).map((item) => `
            <li>
              <button type="button" class="memory-toolbar-btn" data-workspace-file-open="${esc(item.path)}">
                <code>${esc(item.path)}</code>
              </button>
              <button type="button" class="memory-toolbar-btn" style="margin-left:8px;" data-copy-text="${esc(item.path)}">Copy path</button>
              <span class="project-pill project-pill-muted" style="margin-left:8px;">${esc(item.category || 'other')}</span>
            </li>
          `).join('')}
        </ul>
      ` : '<div class="project-empty project-empty-inline">No workspace files found for the current filters.</div>'}
    </section>
  `;
}

function workspaceProjectOverview(project) {
  const run = latestRun();
  const brain = project?.brain || STATE.brain || {};
  const validation = project?.last_validation || {};
  const health = STATE.health || {};
  const primary = projectPrimaryAction(project);
  return `
    <div class="project-workspace-card-grid">
      <article class="project-workspace-card">
        <div class="project-workspace-card-title"><strong>${esc(project?.name || project?.id || 'Project')}</strong>${statusPill((project?.preferred_mode || 'hobby').toUpperCase(), { tone: 'mode' })}</div>
        <div class="project-workspace-card-meta">${esc(projectSourceLabel(project))} · ${esc(projectTypeLabel(project))}</div>
        <div class="project-workspace-card-summary">Brain ${brain.exists ? 'synced' : 'missing'} · ${esc(queueSummaryText(project))} · Validation ${esc((validation.status || 'unknown').replace(/_/g, ' '))}</div>
      </article>
      <article class="project-workspace-card">
        <div class="project-workspace-card-title"><strong>Health</strong>${statusPill(projectHealthSummary(project), { tone: 'muted' })}</div>
        <div class="project-workspace-card-summary">${esc(health.last_run_status ? `Latest run: ${runStatusLabel(health.last_run_status)}` : 'Health snapshot loaded from the project registry.')}</div>
      </article>
      <article class="project-workspace-card">
        <div class="project-workspace-card-title"><strong>Queue</strong>${statusPill(queueSummaryText(project), { tone: 'muted' })}</div>
        <div class="project-workspace-card-summary">NEXT ${esc(projectQueueSnapshot().NEXT ?? 0)} · DOING ${esc(projectQueueSnapshot().DOING ?? 0)} · DONE ${esc(projectQueueSnapshot().DONE ?? 0)} · BLOCKED ${esc(projectQueueSnapshot().BLOCKED ?? 0)}</div>
      </article>
      <article class="project-workspace-card">
        <div class="project-workspace-card-title"><strong>Latest run</strong>${statusPill(runStatusText(run), { tone: run ? runStatusTone(run.status) : 'muted' })}</div>
        <div class="project-workspace-card-summary">${esc(run ? `${run.action || 'run'} · ${run.executor || 'Smoke Runner'} · ${run.mode || ''}` : 'No run yet.')}</div>
      </article>
      <article class="project-workspace-card project-workspace-card-highlight">
        <div class="project-workspace-card-title"><strong>Next action</strong>${statusPill('Recommended', { tone: 'clean' })}</div>
        <div class="project-workspace-card-summary">${esc(primary.label)} · ${esc(primary.title)}</div>
      </article>
    </div>
    ${workspaceFileExplorer(project)}
  `;
}

function workspaceProjectBrain(project) {
  const brain = STATE.brain || {};
  const files = brain.files || {};
  const names = Object.keys(files);
  if (!names.length) {
    const selected = STATE.selectedBrainFile || 'state.md';
    const state = brainEditorState();
    const grouped = brainFilesGrouped(names);
    const fileGroups = [
      { title: 'Core', items: grouped.core.map((name) => ({ name, readOnly: !isEditableBrainFile(name) })), empty: 'No core files yet.' },
      { title: 'Handoffs', items: grouped.handoffs.map((name) => ({ name, readOnly: true })), empty: 'No handoffs yet.' },
      { title: 'Reviews', items: grouped.reviews.map((name) => ({ name, readOnly: true })), empty: 'No reviews yet.' },
      { title: 'Intelligence', items: grouped.intelligence.map((name) => ({ name, readOnly: true })), empty: 'No intelligence files yet.' },
      { title: 'Other files', items: grouped.other.map((name) => ({ name, readOnly: !isEditableBrainFile(name) })), empty: 'No other files.' },
    ].filter((group) => group.items.length || group.title === 'Core');
    return `
      <div class="project-brain-workspace">
        <div class="project-workspace-card-summary project-brain-workspace-summary">${esc(project?.name || project?.id || 'Project')} · No Brain files loaded yet · ${isEditableBrainFile(selected) ? 'Editable' : 'Read-only'}</div>
        ${brainFileViewerMarkup({
          project,
          state,
          files,
          selectedFile: selected,
          activeContent: '',
          canEdit: isEditableBrainFile(selected),
          groups: fileGroups,
        })}
        <div class="project-empty project-empty-inline">Analyze the project or bootstrap the Brain to create the first files.</div>
      </div>
    `;
  }
  const selectedResolved = resolveBrainFileSelection(files, STATE.selectedBrainFile);
  const selected = selectedResolved.fileName;
  const selectedContent = selectedResolved.content;
  STATE.selectedBrainFile = selected;
  const state = brainEditorState();
  if (state.fileName !== selected) {
    destroyBrainEditor();
    state.fileName = selected;
    state.lastLoaded = selectedContent;
    state.draft = state.lastLoaded;
    state.dirty = false;
    state.readOnly = !isEditableBrainFile(state.fileName);
  } else if (!state.dirty && state.lastLoaded !== selectedContent) {
    state.lastLoaded = selectedContent;
    state.draft = selectedContent;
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
  const activeContent = resolveBrainEditorValue({
    files,
    selectedFile: selected,
    dirty: state.dirty,
    draft: state.draft,
  });
  const canEdit = isEditableBrainFile(state.fileName);
  return `
    <div class="project-brain-workspace">
      <div class="project-workspace-card-summary project-brain-workspace-summary">${esc(project?.name || project?.id || 'Project')} · ${files[selected] ? 'Loaded' : 'Missing'} · ${canEdit ? 'Editable' : 'Read-only'}</div>
      ${brainFileViewerMarkup({
        project,
        state,
        files,
        selectedFile: selected,
        activeContent,
        canEdit,
        groups: fileGroups,
        viewerClass: 'project-brain-view-shell project-workspace-brain-shell',
        idPrefix: 'workspace-',
      })}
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
    return emptyState('No runs yet. Run Analyze to create the first run and establish a baseline.', { large: true });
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
  const demoLike = isDemoProject(project) || isSmokeLabProject(project) || String(project?.project_type || 'unknown').toLowerCase() === 'unknown';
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
  const activeProject = STATE.projects.find((item) => item.id === context.projectId) || null;
  const subtitleBits = [];
  if (activeProject) {
    subtitleBits.push(`Active project: ${activeProject.name || activeProject.id}`);
    const activeWorkspace = projectDisplayPath(activeProject);
    if (activeWorkspace) {
      subtitleBits.push(`Workspace: ${activeWorkspace}`);
    }
  }
  subtitleBits.push('Use this surface to switch projects, open a project focus, or create a demo project.');
  const workspaceSubtitle = subtitleBits.join(' · ');
  view.innerHTML = `
    <div class="project-workspace-shell">
      <div class="project-workspace-header">
          <div class="project-workspace-header-top">
          <div style="min-width:0;flex:1 1 auto;">
            <div class="project-workspace-kicker">All Projects</div>
            <h2 class="project-workspace-title">Project workspace overview</h2>
        <div class="project-workspace-subtitle">${esc(workspaceSubtitle)}</div>
        </div>
        <div class="project-workspace-actions">
          <button type="button" id="workspace-back-chat-btn" class="memory-toolbar-btn" data-workspace-action="back-chat" title="Return to Chat">Back to Chat</button>
          <button type="button" id="workspace-open-smoke-lab-btn" class="memory-toolbar-btn" data-workspace-action="open-smoke-lab" title="Open the dedicated Smoke Lab lens">Open Smoke Lab</button>
          <button type="button" id="workspace-add-project-btn" class="memory-toolbar-btn" data-workspace-action="add-project" title="Add an existing project to the workspace">Add Project</button>
          <button type="button" id="workspace-create-demo-btn" class="memory-toolbar-btn" data-workspace-action="demo-project" title="Create a demo project for testing">Create Demo Project</button>
          <button type="button" id="workspace-refresh-btn" class="memory-toolbar-btn" data-workspace-action="refresh-projects" title="Refresh the project list">Refresh</button>
        </div>
        </div>
      </div>
      <div class="project-workspace-content">
        ${projects.length ? `
          <div class="project-workspace-list">
            ${projects.map((project) => renderProjectCardComponent({
              ...project,
              source_label: projectSourceLabel(project),
              workspace_label: projectDisplayPath(project) || projectBackendPath(project) || 'Managed workspace',
            }, {
              active: context.projectId === project.id,
              badges: projectListBadges(project, { active: context.projectId === project.id }),
            })).join('')}
          </div>
        ` : emptyState('No projects registered yet. Add one from the workspace or create a demo project to get started.', { large: true })}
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
  view.querySelectorAll('[data-workspace-action="open-smoke-lab"]').forEach((button) => {
    button.addEventListener('click', () => {
      void openSmokeLab();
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
  void mountArtifactViewerHosts(view);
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
  const state = brainEditorState();
  const smokeLab = isSmokeLabProject(project);
  view.innerHTML = `
    <div class="project-workspace-shell${smokeLab ? ' smoke-lab-shell' : ''}">
      ${workspaceProjectHeader(project)}
      <div class="project-workspace-content${tab === 'brain' ? ' project-workspace-content-brain' : ''}">
        <section class="project-workspace-section${tab === 'overview' ? ' active' : ''}" data-workspace-section="overview">
          ${smokeLab ? renderSmokeLabDashboard(project) : workspaceProjectOverview(project)}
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
  state.panelRoot = view;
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
  const workspacePrimary = dom('workspace-primary-action-btn');
  if (workspacePrimary && workspacePrimary.dataset.workspacePrimaryBound !== '1') {
    workspacePrimary.dataset.workspacePrimaryBound = '1';
    workspacePrimary.addEventListener('click', () => {
      void handlePrimaryProjectAction(workspacePrimary.dataset.primaryAction || primary.kind);
    });
  }
  const workspaceMenuToggle = dom('workspace-actions-menu-toggle');
  if (workspaceMenuToggle && workspaceMenuToggle.dataset.actionMenuBound !== '1') {
    workspaceMenuToggle.dataset.actionMenuBound = '1';
    workspaceMenuToggle.addEventListener('click', () => {
      toggleActionMenu('workspace-actions-menu-panel', 'workspace-actions-menu-toggle');
    });
  }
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
  view.querySelectorAll('[data-workspace-file-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      const filter = button.dataset.workspaceFileFilter || 'all';
      STATE.workspaceFiles = {
        ...(STATE.workspaceFiles || {}),
        filter,
      };
      renderWorkspaceSurface();
    });
  });
  view.querySelectorAll('[data-workspace-file-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const toggle = button.dataset.workspaceFileToggle || '';
      if (!toggle) return;
      const explorer = STATE.workspaceFiles || {};
      const key = toggle === 'runtime' ? 'includeRuntime' : 'includeHidden';
      STATE.workspaceFiles = {
        ...explorer,
        [key]: !explorer[key],
      };
      void loadProjectWorkspaceFiles();
    });
  });
  view.querySelectorAll('[data-workspace-file-open]').forEach((button) => {
    button.addEventListener('click', () => {
      void openWorkspaceFilePreview(button.dataset.workspaceFileOpen || '');
    });
  });
  view.querySelectorAll('[data-brain-file]').forEach((button) => {
    button.addEventListener('click', () => {
      void setBrainEditorFile(button.dataset.brainFile, { force: true });
      STATE.workspaceTab = 'brain';
      renderWorkspaceSurface();
    });
  });
  view.querySelectorAll('[data-brain-view]').forEach((button) => {
    button.addEventListener('click', () => {
      setBrainEditorView(button.dataset.brainView);
      renderWorkspaceSurface();
    });
  });
  view.querySelector('#workspace-brain-reload-btn')?.addEventListener('click', async () => {
    await loadProjectBrain();
    const state = brainEditorState();
    state.draft = currentBrainContent();
    state.lastLoaded = currentBrainContent();
    state.dirty = false;
    renderWorkspaceSurface();
  });
  view.querySelector('#workspace-brain-copy-btn')?.addEventListener('click', async () => {
    try {
      const state = brainEditorState();
      const value = state.view === 'edit'
        ? brainEditorCurrentValue()
        : (state.view === 'raw' ? currentBrainContent() : currentBrainContent());
      await copyText(value);
      uiModule.showToast?.('Copied');
    } catch (_) {}
  });
  view.querySelector('#workspace-brain-save-btn')?.addEventListener('click', async () => {
    await saveBrainEditor();
  });
  const editorHost = view.querySelector('[data-brain-editor-host]');
  if (editorHost) {
    void mountBrainEditorHost(editorHost, {
      project,
      fileName: state.fileName,
      value: brainEditorCurrentValue(),
      readOnly: state.readOnly,
    });
  }
  void mountArtifactViewerHosts(view);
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
  if (smokeLab) {
    view.querySelectorAll('[data-smoke-scenario-run]').forEach((button) => {
      button.addEventListener('click', () => {
        const scenarioId = button.dataset.smokeScenarioRun;
        if (!scenarioId) return;
        void runSmokeScenario(scenarioId);
      });
    });
  }
  syncBrainEditorStatus();
}

function renderWorkspaceSurface() {
  const context = currentProjectContext();
  const view = workspaceView();
  if (!view) return;
  setWorkspaceVisible(true);
  setDetailModalVisible('project-evidence-modal', false);
  setDetailModalVisible('project-review-modal', false);
  if ((context.lens === 'project' || context.lens === 'smoke_lab') && selectedProject()) {
    renderWorkspaceProjectFocus();
  } else {
    renderWorkspaceAllProjects();
  }
}

function syncStateToProjectContext(context = currentProjectContext()) {
  const next = context?.lens === 'project' || context?.lens === 'smoke_lab'
    ? {
      lens: context.lens,
      projectId: context.projectId || null,
      projectName: context.projectName || null,
    }
    : {
      lens: 'all_projects',
      projectId: null,
      projectName: null,
  };
  if ((next.lens === 'project' || next.lens === 'smoke_lab') && next.projectId) {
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
  if (projectPickerModeActive() && !isWorkspaceVisible()) {
    renderProjectList();
    renderProjectForm();
    return;
  }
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
    case 'artifacts':
      return 'Artifact Explorer';
    case 'evidence':
      return 'Evidence';
    case 'review':
      return 'Review';
    case 'security':
      return 'Security Inspector';
    case 'diagnostics':
      return 'Diagnostics';
    default:
      return 'Details';
  }
}

function workspaceDrawerSummary(kind, payload = {}) {
  if (kind === 'artifacts') {
    const count = Array.isArray(payload?.artifacts) ? payload.artifacts.length : 0;
    return `${count} artifact${count === 1 ? '' : 's'} available for this run.`;
  }
  if (kind === 'evidence') {
    const run = payload?.run || {};
    return run.action === 'analyze'
      ? 'Analyze evidence and validation output.'
      : 'Run evidence, stdout, stderr, and validation output.';
  }
  if (kind === 'security') {
    return 'Execution isolation, workspace mounts, sandbox, and approval policy.';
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
  if (kind === 'artifacts') {
    const artifacts = Array.isArray(payload?.artifacts) ? payload.artifacts : [];
    const run = payload?.run || {};
    const viewer = payload?.artifact_viewer || null;
    return `
      <section class="project-detail-summary">
        <div class="project-detail-summary-row"><span>Run:</span><code>${esc(run.id || 'n/a')}</code></div>
        <div class="project-detail-summary-row"><span>Artifact dir:</span><code>${esc(run.artifact_dir || payload?.artifact_dir || 'n/a')}</code></div>
      </section>
      <section class="project-detail-block">
        <div class="project-detail-block-title">Artifacts</div>
        ${artifacts.length
          ? `<ul class="project-detail-list">${artifacts.map((item) => `<li><button type="button" class="memory-toolbar-btn" data-open-artifact-path="${esc(item.path)}"><code>${esc(item.path)}</code></button></li>`).join('')}</ul>`
          : '<div class="project-empty project-empty-inline">No artifacts found.</div>'}
      </section>
      ${viewer ? `
        <section class="project-detail-block">
          <div class="project-detail-block-title">Selected artifact</div>
          <div class="project-detail-summary-row"><span>Path:</span><code>${esc(viewer.path || 'n/a')}</code></div>
          <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="${esc(viewer.path || '')}" data-artifact-content="${esc(redactText(viewer.content || ''))}"></div>
        </section>
      ` : ''}
    `;
  }
  if (kind === 'security') {
    const runtimeMode = payload?.runtime_mode || {};
    const sandboxAudit = payload?.sandbox_audit || {};
    const transcriptSession = payload?.transcript_session || {};
    const runReport = payload?.run_report || {};
    const execution = runReport.execution || {};
    const environment = execution.environment || {};
    const run = payload?.run || {};
    return `
      <section class="project-detail-summary">
        <div class="project-detail-summary-row"><span>Host isolation:</span><strong>${esc(environment.container_isolation || 'n/a')}</strong></div>
        <div class="project-detail-summary-row"><span>Workspace mount:</span><code>${esc(run.workspace_path || execution.workspace_path || 'n/a')}</code></div>
        <div class="project-detail-summary-row"><span>Artifact store:</span><code>${esc(run.artifact_dir || execution.artifact_dir || payload?.artifact_dir || 'n/a')}</code></div>
        <div class="project-detail-summary-row"><span>Codex sandbox:</span><code>${esc(environment.codex_sandbox || runtimeMode.effective_codex_sandbox || 'n/a')}</code></div>
        <div class="project-detail-summary-row"><span>Approval policy:</span><code>${esc(environment.approval_policy || transcriptSession.approval || 'n/a')}</code></div>
        <div class="project-detail-summary-row"><span>Network:</span><code>${esc(environment.network_policy || 'unknown')}</code></div>
        <div class="project-detail-summary-row"><span>Sandbox recommendation:</span><code>${esc(sandboxAudit.recommended_mode || 'n/a')}</code></div>
      </section>
      <section class="project-detail-block">
        <div class="project-detail-block-title">Interpretation</div>
        <div class="project-empty project-empty-inline">${esc(environment.container_isolation === 'docker'
          ? 'The host is isolated by Docker, while Codex may still have broad permissions inside the container.'
          : 'Execution ran outside Docker or the isolation mode was not reported.')}</div>
      </section>
      <section class="project-detail-block">
        <div class="project-detail-block-title">Raw security JSON</div>
        <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="security.json" data-artifact-content="${esc(JSON.stringify({ execution, runtime_mode: runtimeMode, sandbox_audit: sandboxAudit, transcript_session: transcriptSession }, null, 2))}"></div>
      </section>
    `;
  }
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
      <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="diagnostics.json" data-artifact-content="${esc(JSON.stringify(raw, null, 2))}"></div>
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
  const demoLike = isDemoProject(project) || isSmokeLabProject(project) || String(project?.project_type || 'unknown').toLowerCase() === 'unknown';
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
  const artifacts = Array.isArray(payload?.artifacts) ? payload.artifacts : [];
  const runReport = payload?.run_report || run?.run_report || evidence[0]?.run_report || null;
  const artifactViewer = payload?.artifact_viewer || null;
  const evidenceQuality = payload?.evidence_quality || runReport?.evidence_quality || {};
  const workspaceObservation = payload?.workspace_observation || runReport?.workspace_observation || {};
  const primary = validation.command || evidence[0]?.command || payload?.command || '';
  const cwd = validation.cwd || evidence[0]?.cwd || run.workspace_path || '';
  const exitCode = validation.process_exit_code ?? validation.exit_code ?? evidence[0]?.exit_code ?? null;
  const stdout = redactText(validation.stdout || evidence[0]?.stdout || '');
  const stderr = redactText(validation.stderr || evidence[0]?.stderr || '');
  const classification = validation.task_status ? validation : (evidence[0]?.classification || payload?.classification || {});
  const outcome = runReport?.outcome || {};
  const semanticStatus = outcome.classification || classification.semantic_classification || classification.status || validation.status || run.status || payload?.status || 'unknown';
  const taskStatus = semanticStatus || 'unknown';
  const statusTone = ['success_read_only', 'success_changed', 'success', 'no_changes'].includes(String(taskStatus))
    ? 'clean'
    : (String(taskStatus).startsWith('blocked') || String(taskStatus).includes('failed') || String(taskStatus) === 'timeout' ? 'default' : 'muted');
  const artifactDir = run.artifact_dir || payload?.artifact_dir || validation.artifact_dir || '';
  const workspaceAudit = validation.workspace_audit || evidence[0]?.workspace_audit || payload?.workspace_audit || {};
  const sandboxAudit = validation.sandbox_audit || evidence[0]?.sandbox_audit || payload?.sandbox_audit || {};
  const runtimeMode = validation.runtime_mode || evidence[0]?.runtime_mode || payload?.runtime_mode || {};
  const transcriptSession = validation.transcript_session || evidence[0]?.transcript_session || payload?.transcript_session || {};
  const validationLabel = runValidationLabel(run, validation);
  const validationDetail = runValidationDetail(run, validation);
  const commandSummary = runReport?.command_summary || classification.command_summary || {};
  const facts = buildRunFacts({ metadata: payload, runReport, payload });
  const presentation = buildRunPresentation(facts);
  const fileEffects = facts.fileEffects;
  const runtimeGenerated = Array.isArray(runReport?.file_effects?.runtime_generated) ? runReport.file_effects.runtime_generated : [];
  const workspaceDrift = Array.isArray(runReport?.file_effects?.workspace_drift) ? runReport.file_effects.workspace_drift : [];
  const parsedEvents = Array.isArray(payload?.parsed_events)
    ? payload.parsed_events
    : Array.isArray(evidence[0]?.parsed_events)
      ? evidence[0].parsed_events
      : Array.isArray(payload?.parsed_transcript?.events)
        ? payload.parsed_transcript.events
        : Array.isArray(runReport?.timeline)
          ? runReport.timeline
          : [];
  const commandsAttempted = commandSummary.attempted ?? classification.commands_attempted ?? validation.commands_attempted ?? 0;
  const commandsSucceeded = commandSummary.succeeded ?? classification.commands_succeeded ?? validation.commands_succeeded ?? 0;
  const commandsFailed = commandSummary.blocking_failed ?? commandSummary.non_blocking_failed ?? classification.commands_failed ?? validation.commands_failed ?? 0;
  const changedFiles = facts.changedFiles;
  const directCreated = Array.isArray(fileEffects?.created) ? fileEffects.created : [];
  const directModified = Array.isArray(fileEffects?.modified) ? fileEffects.modified : [];
  const directDeleted = Array.isArray(fileEffects?.deleted) ? fileEffects.deleted : [];
  const diffArtifact = artifacts.find((item) => item?.path === 'diff.patch' || item?.path === 'workspace-diff.json' || item?.path === 'git-diff.patch') || null;
  const evidenceBasis = diffArtifact ? 'Workspace snapshot + diff.patch' : presentation.evidenceBasis;
  const healthChecks = [
    workspaceAudit.ok === true,
    sandboxAudit.internal_codex_sandbox_available !== false,
    commandsSucceeded > 0 || commandsAttempted === 0,
    changedFiles.length > 0 || taskStatus === 'no_changes' || taskStatus === 'blocked_sandbox' || presentation.fileSummary.changed_count > 0,
    classification.verified !== false,
  ];
  const healthScore = healthChecks.filter(Boolean).length;
  const outcomeSummary = redactText(outcome.summary || classification.semantic_summary || '');
  const statusDetail = outcomeSummary || classification.reason || validation.reason || '';
  const evidenceActions = `
    <div class="project-run-actions" style="margin:10px 0 14px 0;">
      <button type="button" class="memory-toolbar-btn" data-open-evidence-target="project">Open project</button>
      <button type="button" class="memory-toolbar-btn" data-open-evidence-target="workspace">Open workspace</button>
      <button type="button" class="memory-toolbar-btn" data-open-evidence-target="run">Open run</button>
      <button type="button" class="memory-toolbar-btn" data-open-evidence-target="artifacts">Open artifacts</button>
      <button type="button" class="memory-toolbar-btn" data-open-evidence-target="security">Open security</button>
    </div>
  `;
  const fixSuggestions = taskStatus === 'blocked_sandbox'
    ? [
        'Use safe_workspace_docker mode for this container.',
        'Enable unprivileged user namespaces on the host or container.',
        'Adjust Docker security options for bubblewrap.',
        'Run Codex outside Docker for comparison.',
      ]
    : taskStatus === 'blocked_environment'
      ? [
          'Verify Codex CLI support for --dangerously-bypass-approvals-and-sandbox or run a direct CLI smoke test.',
      ]
    : [];
  const humanSummary = (() => {
    if (run.action === 'analyze') {
      if (validation.status === 'not_applicable' || validation.command === 'n/a') {
        return 'Analyze completed. This project is not git-backed, so validation stayed informational.';
      }
      return 'Analyze completed and refreshed the project Brain.';
    }
    if (taskStatus === 'success_changed') return outcomeSummary || 'Codex completed successfully and changed files were detected.';
    if (taskStatus === 'success_read_only') return outcomeSummary || 'Codex completed without changing files.';
    if (taskStatus === 'success') return 'Codex completed successfully and changed files were detected.';
    if (taskStatus === 'no_changes') return 'Codex completed without changing files.';
    if (taskStatus === 'blocked_sandbox') return classification.reason || 'Codex sandbox was blocked before commands could run.';
    if (taskStatus === 'blocked_environment') return classification.reason || 'Codex requested Docker-safe mode, but the CLI still started its internal sandbox.';
    if (taskStatus === 'blocked_on_approval') return outcomeSummary || classification.reason || 'Codex was blocked on approval.';
    if (taskStatus === 'partial_success') return outcomeSummary || 'Codex completed with some command failures.';
    if (taskStatus === 'partial') return classification.reason || 'Codex completed with some command failures.';
    if (taskStatus === 'failed_codex') return classification.reason || 'Codex exited with an error.';
    if (taskStatus === 'ready_for_review') {
      return 'Run completed and is ready for review.';
    }
    if (taskStatus === 'bootstrapped') {
      return 'Brain bootstrap completed successfully.';
    }
    return `Run status: ${taskStatus}.`;
  })();
  const primaryFiles = presentation.fileSummary.primary_files || [];
  const openPrimaryFileButton = primaryFiles.length
    ? `<button type="button" class="memory-toolbar-btn" data-open-workspace-file="${esc(primaryFiles[0])}">Open file</button>`
    : '';
  const openDiffButton = presentation.actions.open_diff
    ? (diffArtifact
      ? `<button type="button" class="memory-toolbar-btn" data-open-artifact-path="${esc(diffArtifact.path)}">Open diff</button>`
      : `<button type="button" class="memory-toolbar-btn" data-open-evidence-target="diff">Open diff</button>`)
    : '';
  const openTranscriptButton = presentation.actions.open_transcript
    ? `<button type="button" class="memory-toolbar-btn" data-open-evidence-target="timeline">Open transcript</button>`
    : '';
  const runHeader = `
    <section class="project-detail-block project-evidence-intro" data-evidence-section="overview">
      <div class="project-detail-block-title">Run outcome</div>
      <div class="project-detail-summary-row"><span>Outcome:</span><strong>${esc(presentation.status.label)}</strong></div>
      <div class="project-detail-summary-row"><span>Status:</span>${statusPill(runStatusLabel(taskStatus), { tone: presentation.status.tone })}</div>
      <div class="project-detail-summary-row"><span>Validation:</span><strong>${esc(validationLabel)}</strong></div>
      <div class="project-detail-summary-row"><span>Validation detail:</span><span>${esc(validationDetail)}</span></div>
      <div class="project-detail-summary-row"><span>Direct effects:</span><span>${esc(presentation.directEffects)}</span></div>
      <div class="project-detail-summary-row"><span>Activity:</span><span>${esc(presentation.activity)}</span></div>
      <div class="project-detail-summary-row"><span>Evidence basis:</span><span>${esc(evidenceBasis)}</span></div>
      <div class="project-run-actions" style="margin:10px 0 14px 0;">
        ${openPrimaryFileButton}
        ${openDiffButton}
        ${openTranscriptButton}
        <button type="button" class="memory-toolbar-btn" data-open-evidence-target="workspace">Open workspace</button>
        <button type="button" class="memory-toolbar-btn" data-open-evidence-target="run">Open run</button>
      </div>
      ${evidenceActions}
    </section>
  `;
  const timelineItems = parsedEvents.length
    ? parsedEvents.map((event, index) => {
        if (event.type === 'exec') {
          const rawText = JSON.stringify(event, null, 2);
          return `
            <details class="project-evidence-item" ${index === 0 ? 'open' : ''}>
              <summary>${esc(index + 1)}. ${esc(event.command || '(unknown command)')} · exit ${esc(event.exit_code ?? 'n/a')}</summary>
              <div class="project-evidence-item-body">
                <div><strong>CWD:</strong> <code>${esc(event.cwd || cwd || '')}</code></div>
                <div><strong>Duration:</strong> ${esc(event.duration_ms ?? 'n/a')} ms</div>
              <div class="project-run-actions" style="margin:10px 0 8px 0;">
                  ${event.command ? `<button type="button" class="memory-toolbar-btn" data-copy-text="${esc(event.command)}">Copy command</button>` : ''}
                  ${event.stderr ? `<button type="button" class="memory-toolbar-btn" data-copy-text="${esc(event.stderr)}">Copy error</button>` : ''}
                  <button type="button" class="memory-toolbar-btn" data-show-raw-event="1">Show raw</button>
                </div>
                ${event.stdout ? `<div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="${esc(`timeline-${index + 1}-stdout.log`)}" data-artifact-content="${esc(event.stdout)}"></div>` : ''}
                ${event.stderr ? `<div class="project-artifact-viewer-host project-evidence-stderr" data-artifact-viewer-host data-artifact-path="${esc(`timeline-${index + 1}-stderr.log`)}" data-artifact-content="${esc(event.stderr)}"></div>` : ''}
                ${event.output && !event.stdout && !event.stderr ? `<div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="${esc(`timeline-${index + 1}-output.txt`)}" data-artifact-content="${esc(event.output)}"></div>` : ''}
                <details class="project-evidence-raw" hidden>
                  <summary>Raw event</summary>
                  <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="${esc(`timeline-${index + 1}.json`)}" data-artifact-content="${esc(rawText)}"></div>
                </details>
              </div>
            </details>
          `;
        }
        return `
          <details class="project-evidence-item" ${index === 0 ? 'open' : ''}>
            <summary>${esc(index + 1)}. ${esc(event.type || 'event')}</summary>
            <div class="project-evidence-item-body">
              <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="${esc(`timeline-${index + 1}.txt`)}" data-artifact-content="${esc(event.content || event.output || JSON.stringify(event, null, 2))}"></div>
            </div>
          </details>
        `;
      }).join('')
    : '<div class="project-empty project-empty-inline">No parsed timeline events were available.</div>';
  const artifactList = [
    'run-report.v2.json',
    'codex_run.json',
    'run.json',
    'classification.json',
    'parsed-events.json',
    'raw-events.jsonl',
    'final-message.md',
    'workspace_audit.json',
    'sandbox_audit.json',
    'preflight.json',
    'postflight.json',
    'stdout.log',
    'stderr.log',
    'git-status-before.txt',
    'git-status-after.txt',
    'diff.patch',
  ];
  const artifactItems = artifactList.map((name) => `<li><code>${esc(name)}</code></li>`).join('');
  const artifactLinks = artifacts.length
    ? artifacts.map((item) => `
        <li>
          <button type="button" class="memory-toolbar-btn" data-open-artifact-path="${esc(item.path)}">
            <code>${esc(item.path)}</code>
          </button>
        </li>
      `).join('')
    : '';
  const smokeTest = payload?.smoke_test || run?.smoke_test || null;
  const evidenceItems = evidence.length
    ? evidence.map((item) => `
        <details class="project-evidence-item">
          <summary>${esc(item.tool || 'tool')} · ${esc(item.command || '')} · exit ${esc(item.exit_code ?? '')}</summary>
          <div class="project-evidence-item-body">
            <div><strong>CWD:</strong> <code>${esc(item.cwd || '')}</code></div>
            ${item.classification ? `<div><strong>Status:</strong> ${esc(item.classification.status || 'n/a')}</div>` : ''}
            ${item.stdout ? `<div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="${esc(`${item.tool || 'tool'}-stdout.log`)}" data-artifact-content="${esc(item.stdout)}"></div>` : ''}
            ${item.stderr ? `<div class="project-artifact-viewer-host project-evidence-stderr" data-artifact-viewer-host data-artifact-path="${esc(`${item.tool || 'tool'}-stderr.log`)}" data-artifact-content="${esc(item.stderr)}"></div>` : ''}
          </div>
        </details>
      `).join('')
    : '<div class="project-empty project-empty-inline">No evidence yet.</div>';

  return `
    ${runHeader}
    <section class="project-detail-summary" data-evidence-section="summary">
      <div class="project-detail-summary-row"><span>Command:</span>${primary ? `<button type="button" class="memory-toolbar-btn" data-copy-text="${esc(primary)}"><code>${esc(primary)}</code></button>` : '<code>n/a</code>'}</div>
      <div class="project-detail-summary-row"><span>Exit code:</span>${exitCode != null ? `<button type="button" class="memory-toolbar-btn" data-copy-text="${esc(exitCode)}"><strong>${esc(exitCode)}</strong></button>` : '<strong>n/a</strong>'}</div>
      <div class="project-detail-summary-row"><span>Workspace:</span><button type="button" class="memory-toolbar-btn" data-open-evidence-target="workspace"><code>${esc(cwd || 'n/a')}</code></button></div>
      <div class="project-detail-summary-row"><span>Changed files:</span>${presentation.fileSummary.changed_count ? `<button type="button" class="memory-toolbar-btn" data-copy-text="${esc(primaryFiles.join(', ') || changedFiles.join(', '))}"><strong>${esc(presentation.fileSummary.changed_count)}</strong></button>` : '<strong>0</strong>'}</div>
      <div class="project-detail-summary-row"><span>Commands:</span><button type="button" class="memory-toolbar-btn" data-open-evidence-target="run"><strong>${esc(commandsAttempted)} attempted / ${esc(commandsSucceeded)} succeeded / ${esc(commandsFailed)} failed</strong></button></div>
      <div class="project-detail-summary-row"><span>${icon(statusIconName(taskStatus), { size: 12 })} Semantic classification:</span>${statusPill(runStatusLabel(taskStatus), { tone: presentation.status.tone })}</div>
      <div class="project-detail-summary-row"><span>Verified:</span><strong>${esc(classification.verified ? 'yes' : 'no')}</strong></div>
      <div class="project-detail-summary-row"><span>Artifacts:</span><button type="button" class="memory-toolbar-btn" data-open-evidence-target="artifacts"><code>${esc(artifactDir || 'n/a')}</code></button></div>
      <div class="project-detail-summary-row"><span>Health:</span><strong>${esc(`${healthScore}/5`)}</strong></div>
      ${evidenceQuality.level ? `<div class="project-detail-summary-row"><span>Evidence quality:</span><code>${esc(evidenceQuality.level)}</code></div>` : ''}
      ${evidenceQuality.parser_status ? `<div class="project-detail-summary-row"><span>Parser status:</span><code>${esc(evidenceQuality.parser_status)}</code></div>` : ''}
      ${Array.isArray(evidenceQuality.warnings) && evidenceQuality.warnings.length ? `<div class="project-detail-summary-row"><span>Evidence warnings:</span><span>${esc(evidenceQuality.warnings.join(' · '))}</span></div>` : ''}
      ${workspaceObservation.source_files_detected !== undefined ? `<div class="project-detail-summary-row"><span>Workspace sample:</span><strong>${esc(workspaceObservation.source_files_detected)} files observed</strong></div>` : ''}
      ${workspaceObservation.ignored_paths?.length ? `<div class="project-detail-summary-row"><span>Ignored paths:</span><span>${esc(workspaceObservation.ignored_paths.join(', '))}</span></div>` : ''}
      ${runtimeMode.requested_mode ? `<div class="project-detail-summary-row"><span>Mode requested:</span><code>${esc(runtimeMode.requested_mode)}</code></div>` : ''}
      ${runtimeMode.effective_mode ? `<div class="project-detail-summary-row"><span>Mode effective:</span><code>${esc(runtimeMode.effective_mode)}</code></div>` : ''}
      ${runtimeMode.effective_codex_sandbox ? `<div class="project-detail-summary-row"><span>Effective sandbox:</span><code>${esc(runtimeMode.effective_codex_sandbox)}</code></div>` : ''}
      ${runtimeMode.internal_sandbox_bypassed !== undefined ? `<div class="project-detail-summary-row"><span>${icon(sandboxStateIcon(true, { bypassed: runtimeMode.internal_sandbox_bypassed }), { size: 12 })} Codex internal sandbox:</span><strong>${esc(runtimeMode.internal_sandbox_bypassed ? 'expected bypassed' : 'active')}</strong></div>` : ''}
      ${runtimeMode.docker_external_sandbox !== undefined ? `<div class="project-detail-summary-row"><span>${icon(sandboxStateIcon(runtimeMode.docker_external_sandbox), { size: 12 })} Docker external sandbox:</span><strong>${esc(runtimeMode.docker_external_sandbox ? 'active' : 'inactive')}</strong></div>` : ''}
      ${runtimeMode.requested_mode && runtimeMode.effective_mode && runtimeMode.requested_mode !== runtimeMode.effective_mode ? `<div class="project-detail-summary-row"><span>Mode note:</span><strong>Auto-switched to ${esc(runtimeMode.effective_mode)} for this environment.</strong></div>` : ''}
      ${transcriptSession.sandbox ? `<div class="project-detail-summary-row"><span>Transcript sandbox:</span><code>${esc(transcriptSession.sandbox)}</code></div>` : ''}
      ${transcriptSession.approval ? `<div class="project-detail-summary-row"><span>Transcript approval:</span><code>${esc(transcriptSession.approval)}</code></div>` : ''}
      ${smokeTest?.smoke_file ? `<div class="project-detail-summary-row"><span>Smoke file:</span><code>${esc(smokeTest.smoke_file)}</code></div>` : ''}
      ${smokeTest?.verification_passed !== undefined ? `<div class="project-detail-summary-row"><span>Smoke verified:</span><strong>${esc(smokeTest.verification_passed ? 'yes' : 'no')}</strong></div>` : ''}
      ${workspaceAudit.ok !== undefined ? `<div class="project-detail-summary-row"><span>Workspace audit:</span><strong>${esc(workspaceAudit.ok ? 'ok' : 'blocked')}</strong></div>` : ''}
      ${sandboxAudit.internal_codex_sandbox_available !== undefined ? `<div class="project-detail-summary-row"><span>Sandbox audit:</span><strong>${esc(sandboxAudit.internal_codex_sandbox_available ? 'available' : 'blocked')}</strong></div>` : ''}
      ${sandboxAudit.recommended_mode ? `<div class="project-detail-summary-row"><span>Recommended mode:</span><code>${esc(sandboxAudit.recommended_mode)}</code></div>` : ''}
    </section>
    <section class="project-detail-block" data-evidence-section="timeline">
      <div class="project-detail-block-title">Timeline</div>
      ${timelineItems}
    </section>
    <section class="project-detail-block" data-evidence-section="artifacts">
      <div class="project-detail-block-title">Artifacts</div>
      ${artifactDir ? `<div class="project-run-actions" style="margin:0 0 10px 0;"><button type="button" class="memory-toolbar-btn" data-copy-text="${esc(artifactDir)}">Copy path</button></div>` : ''}
      <ul class="project-detail-list">${artifactItems}</ul>
      ${artifactLinks ? `<div class="project-detail-summary-row" style="margin-top:10px;"><span>Browsable artifacts:</span></div><ul class="project-detail-list">${artifactLinks}</ul>` : ''}
    </section>
    <section class="project-detail-block" data-evidence-section="changed-files">
      <div class="project-detail-block-title">Changed Files</div>
      ${changedFiles.length
        ? `<ul class="project-detail-list">${changedFiles.map((file) => `
            <li>
              <button type="button" class="memory-toolbar-btn" data-open-workspace-file="${esc(file)}">
                <code>${esc(file)}</code>
              </button>
            </li>
          `).join('')}</ul>`
        : `<div class="project-empty project-empty-inline">No files changed${taskStatus === 'blocked_sandbox' ? '. Reason: Codex could not execute commands due to the sandbox error.' : '.'}</div>`}
    </section>
    ${Object.keys(fileEffects).length ? `
      <section class="project-detail-block" data-evidence-section="diff">
        <div class="project-detail-block-title">File effects</div>
        <div class="project-detail-summary-row"><span>Created:</span><strong>${esc((fileEffects.created || []).length)}</strong></div>
        <div class="project-detail-summary-row"><span>Modified:</span><strong>${esc((fileEffects.modified || []).length)}</strong></div>
        <div class="project-detail-summary-row"><span>Deleted:</span><strong>${esc((fileEffects.deleted || []).length)}</strong></div>
      </section>
    ` : ''}
    ${(directCreated.length || directModified.length || directDeleted.length || diffArtifact) ? `
      <section class="project-detail-block" data-evidence-section="diff">
        <div class="project-detail-block-title">What changed</div>
        ${directCreated.length ? `<div class="project-detail-summary-row"><span>Created by Codex:</span><span>${esc(directCreated.map((item) => item.path).join(', '))}</span></div><ul class="project-detail-list">${directCreated.map((item) => `<li><button type="button" class="memory-toolbar-btn" data-open-workspace-file="${esc(item.path)}"><code>${esc(item.path)}</code></button></li>`).join('')}</ul>` : ''}
        ${directModified.length ? `<div class="project-detail-summary-row"><span>Modified by Codex:</span><span>${esc(directModified.map((item) => item.path).join(', '))}</span></div><ul class="project-detail-list">${directModified.map((item) => `<li><button type="button" class="memory-toolbar-btn" data-open-workspace-file="${esc(item.path)}"><code>${esc(item.path)}</code></button></li>`).join('')}</ul>` : ''}
        ${directDeleted.length ? `<div class="project-detail-summary-row"><span>Deleted by Codex:</span><span>${esc(directDeleted.map((item) => item.path).join(', '))}</span></div><ul class="project-detail-list">${directDeleted.map((item) => `<li><button type="button" class="memory-toolbar-btn" data-open-workspace-file="${esc(item.path)}"><code>${esc(item.path)}</code></button></li>`).join('')}</ul>` : ''}
        ${runtimeGenerated.length ? `<div class="project-detail-summary-row"><span>Runtime artifacts:</span><span>${esc(runtimeGenerated.map((item) => item.path).join(', '))}</span></div><ul class="project-detail-list">${runtimeGenerated.map((item) => `<li><code>${esc(item.path)}</code><span class="project-detail-meta"> · ${esc(item.scope || 'artifact')}</span></li>`).join('')}</ul>` : ''}
        ${workspaceDrift.length ? `<div class="project-detail-summary-row"><span>Workspace drift:</span><span>${esc(workspaceDrift.map((item) => item.path).join(', '))}</span></div><ul class="project-detail-list">${workspaceDrift.map((item) => `<li><code>${esc(item.path)}</code><span class="project-detail-meta"> · ${esc(item.classification || 'drift')}</span></li>`).join('')}</ul>` : ''}
        ${diffArtifact ? `<div class="project-run-actions" style="margin:10px 0 0 0;"><button type="button" class="memory-toolbar-btn" data-open-artifact-path="${esc(diffArtifact.path)}">Open diff</button></div>` : ''}
      </section>
    ` : ''}
    <section class="project-detail-block" data-evidence-section="security">
      <div class="project-detail-block-title">Security</div>
      <div class="project-detail-summary-row"><span>Workspace mount:</span><code>${esc(run.workspace_path || validation.cwd || cwd || 'n/a')}</code></div>
      <div class="project-detail-summary-row"><span>Requested mode:</span><code>${esc(runtimeMode.requested_mode || 'n/a')}</code></div>
      <div class="project-detail-summary-row"><span>Effective mode:</span><code>${esc(runtimeMode.effective_mode || 'n/a')}</code></div>
      <div class="project-detail-summary-row"><span>Codex sandbox:</span><code>${esc(runtimeMode.effective_codex_sandbox || 'n/a')}</code></div>
      <div class="project-detail-summary-row"><span>Docker sandbox:</span><strong>${esc(runtimeMode.docker_external_sandbox ? 'active' : 'inactive')}</strong></div>
      <div class="project-detail-summary-row"><span>Sandbox audit:</span><strong>${esc(sandboxAudit.internal_codex_sandbox_available === false ? 'blocked' : 'available')}</strong></div>
      <div class="project-detail-summary-row"><span>Transcript approval:</span><code>${esc(transcriptSession.approval || 'n/a')}</code></div>
    </section>
    ${smokeTest ? `
      <section class="project-detail-block">
        <div class="project-detail-block-title">Smoke Test</div>
        <div class="project-detail-summary-row"><span>Expected:</span><span>${esc(smokeTest.expected || 'n/a')}</span></div>
        <div class="project-detail-summary-row"><span>${icon(statusIconName(smokeTest.verification_passed ? 'success' : 'failed'), { size: 12 })} Verification:</span><strong>${esc(smokeTest.verification_passed ? 'passed' : 'failed')}</strong></div>
        ${smokeTest.requested_mode ? `<div class="project-detail-summary-row"><span>Mode requested:</span><code>${esc(smokeTest.requested_mode)}</code></div>` : ''}
        ${smokeTest.effective_codex_sandbox ? `<div class="project-detail-summary-row"><span>Effective sandbox:</span><code>${esc(smokeTest.effective_codex_sandbox)}</code></div>` : ''}
        ${smokeTest.internal_sandbox_bypassed !== undefined ? `<div class="project-detail-summary-row"><span>${icon(sandboxStateIcon(true, { bypassed: smokeTest.internal_sandbox_bypassed }), { size: 12 })} Codex internal sandbox:</span><strong>${esc(smokeTest.internal_sandbox_bypassed ? 'expected bypassed' : 'active')}</strong></div>` : ''}
        ${smokeTest.docker_external_sandbox !== undefined ? `<div class="project-detail-summary-row"><span>${icon(sandboxStateIcon(smokeTest.docker_external_sandbox), { size: 12 })} Docker external sandbox:</span><strong>${esc(smokeTest.docker_external_sandbox ? 'active' : 'inactive')}</strong></div>` : ''}
        ${smokeTest.transcript_sandbox ? `<div class="project-detail-summary-row"><span>Transcript sandbox:</span><code>${esc(smokeTest.transcript_sandbox)}</code></div>` : ''}
        ${smokeTest.smoke_file ? `<div class="project-detail-summary-row"><span>File:</span><code>${esc(smokeTest.smoke_file)}</code></div>` : ''}
        ${smokeTest.after ? `<details class="project-detail-raw"><summary>Smoke file after run</summary><div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="${esc(smokeTest.smoke_file || 'smoke.txt')}" data-artifact-content="${esc(smokeTest.after)}"></div></details>` : ''}
      </section>
    ` : ''}
    <section class="project-detail-block" data-evidence-section="evidence">
      <div class="project-detail-block-title">Evidence items</div>
      ${evidenceItems}
    </section>
    ${fixSuggestions.length ? `
      <section class="project-detail-block" data-evidence-section="validation">
        <div class="project-detail-block-title">Suggested fixes</div>
        <ul class="project-detail-list">${fixSuggestions.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
      </section>
    ` : ''}
    ${artifactViewer ? `
      <section class="project-detail-block" data-evidence-section="viewer">
        <div class="project-detail-block-title">Artifact Viewer</div>
        <div class="project-detail-summary-row"><span>Path:</span><code>${esc(artifactViewer.path || 'n/a')}</code></div>
        <div class="project-run-actions" style="margin:10px 0 12px 0;">
          <button type="button" class="memory-toolbar-btn" data-copy-text="${esc(window.location.href)}">Copy deep link</button>
        </div>
        <details class="project-detail-raw" open>
          <summary>Artifact content</summary>
          <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="${esc(artifactViewer.path || '')}" data-artifact-content="${esc(redactText(artifactViewer.content || ''))}"></div>
        </details>
      </section>
    ` : ''}
    <details class="project-detail-raw">
      <summary>Raw Log</summary>
      <div class="project-detail-block">
        <div class="project-detail-block-title">Stdout</div>
        <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="stdout.log" data-artifact-content="${esc(redactText(stdout || '(no stdout)'))}"></div>
      </div>
      ${stderr ? `
        <div class="project-detail-block">
          <div class="project-detail-block-title">Stderr</div>
          <div class="project-artifact-viewer-host project-evidence-stderr" data-artifact-viewer-host data-artifact-path="stderr.log" data-artifact-content="${esc(redactText(stderr))}"></div>
        </div>
      ` : ''}
      <div class="project-detail-block">
        <div class="project-detail-block-title">Raw JSON</div>
        <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="raw.json" data-artifact-content="${esc(JSON.stringify(payload || {}, null, 2))}"></div>
      </div>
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
      <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="review.md" data-artifact-content="${esc(content || '(no review content)')}"></div>
    </section>
    <details class="project-detail-raw">
      <summary>Raw JSON</summary>
      <div class="project-artifact-viewer-host" data-artifact-viewer-host data-artifact-path="review.json" data-artifact-content="${esc(JSON.stringify(payload || {}, null, 2))}"></div>
    </details>
  `;
}

function wireDetailWindow(modalId) {
  const modalEl = document.getElementById(modalId);
  if (!modalEl || modalEl.dataset.detailWired === '1') return;
  modalEl.dataset.detailWired = '1';

  const content = modalEl.querySelector('.modal-content');
  const header = modalEl.querySelector('.modal-header');
  if (content && header) {
    makeWindowDraggable(modalEl, {
      content,
      header,
      skipSelector: 'button, input, select, label',
      enableDock: true,
      enableLeftDock: true,
      onEnterFullscreen: () => {
        snapModalToZone(modalEl, {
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
}

function maximizeDetailWindow(modalId) {
  const modalEl = document.getElementById(modalId);
  if (!modalEl) return;
  clearRightDock(modalEl, null, null);
  snapModalToZone(modalEl, {
    name: 'fullscreen',
    rect: {
      left: 0,
      top: 0,
      width: window.innerWidth || document.documentElement.clientWidth || 0,
      height: window.innerHeight || document.documentElement.clientHeight || 0,
    },
  });
}

function toggleEvidenceDock() {
  const modalEl = document.getElementById('project-evidence-modal');
  const content = modalEl?.querySelector('.modal-content');
  if (!modalEl || !content) return;
  if (modalEl.classList.contains('modal-right-docked') || modalEl.classList.contains('modal-left-docked')) {
    const rect = content.getBoundingClientRect();
    clearRightDock(modalEl, rect.left + rect.width / 2, rect.top + rect.height / 2);
    return;
  }
  applyRightDock(modalEl);
}

function setDetailModalVisible(id, visible) {
  const el = modal(id);
  if (!el) return;
  el.classList.toggle('hidden', !visible);
}

function focusEvidenceSection(target = '') {
  const value = String(target || '').toLowerCase();
  if (!value) return;
  const modalRoot = document.getElementById('project-evidence-modal');
  const container = modalRoot?.querySelector('.project-detail-modal-body-inner')
    || document.querySelector('.project-workspace-drawer-body .project-detail-modal-body-inner');
  if (!container) return;
  const selector = value === 'project' || value === 'workspace' || value === 'overview' ? '[data-evidence-section="overview"]'
    : value === 'changed' ? '[data-evidence-section="changed-files"]'
    : value === 'diff' ? '[data-evidence-section="diff"]'
    : value === 'artifacts' ? '[data-evidence-section="artifacts"]'
    : value === 'timeline' ? '[data-evidence-section="timeline"]'
    : value === 'security' ? '[data-evidence-section="security"]'
    : value === 'run' ? '[data-evidence-section="timeline"]'
      : null;
  if (!selector) return;
  const targetEl = container.querySelector(selector);
  if (!targetEl) return;
  requestAnimationFrame(() => {
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function openEvidenceModal(payload) {
  if (isWorkspaceVisible() || currentProjectContext().lens === 'project') {
    setWorkspaceVisible(true);
    setWorkspaceDrawer('evidence', payload);
    renderWorkspaceSurface();
    focusEvidenceSection(payload?.focus);
    return;
  }
  const body = dom('project-evidence-modal-body');
  if (!body) return;
  body.innerHTML = evidenceModalBody(payload);
  setDetailModalVisible('project-evidence-modal', true);
  void mountArtifactViewerHosts(body);
  focusEvidenceSection(payload?.focus);
}

function openReviewModal(payload) {
  if (isWorkspaceVisible() || currentProjectContext().lens === 'project') {
    setWorkspaceVisible(true);
    setWorkspaceDrawer('review', payload);
    renderWorkspaceSurface();
    return;
  }
  const body = dom('project-review-modal-body');
  if (!body) return;
  body.innerHTML = reviewModalBody(payload);
  setDetailModalVisible('project-review-modal', true);
  void mountArtifactViewerHosts(body);
}

function openWorkspaceDiagnostics(payload) {
  if (isWorkspaceVisible() || currentProjectContext().lens === 'project') {
    setWorkspaceVisible(true);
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
  void mountArtifactViewerHosts(body);
}

async function loadProjects(selectId = null, { preferFirst = false } = {}) {
  const token = invalidateProjectContext();
  const projects = await fetchJSON(`${API}/api/projects`);
  if (!isProjectContextCurrent(token, STATE.selectedProjectId)) return STATE.projects;
  STATE.projects = projects;
  STATE.selectedProjectId = selectId || STATE.selectedProjectId || null;
  if (!STATE.projects.some((project) => project.id === STATE.selectedProjectId)) {
    STATE.selectedProjectId = null;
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

async function loadSmokeLabSnapshot({ selectProject = false } = {}) {
  STATE.smokeLab.loading = true;
  STATE.smokeLab.error = null;
  try {
    const snapshot = await fetchJSON(`${API}/api/projects/smoke-lab`);
    STATE.smokeLab.project = snapshot?.project || null;
    STATE.smokeLab.scenarios = Array.isArray(snapshot?.scenarios) ? snapshot.scenarios : [];
    STATE.smokeLab.queue = snapshot?.queue || null;
    STATE.smokeLab.runs = Array.isArray(snapshot?.runs) ? snapshot.runs : [];
    if (STATE.smokeLab.runs.length) {
      STATE.smokeLab.lastResult = STATE.smokeLab.runs[0] || null;
      STATE.smokeLab.lastScenarioId = STATE.smokeLab.runs[0]?.task_id || STATE.smokeLab.runs[0]?.action || STATE.smokeLab.lastScenarioId;
    }
    if (STATE.smokeLab.runs.length && (selectProject || !STATE.selectedRunId)) {
      STATE.selectedRunId = STATE.smokeLab.runs[0].id || null;
    }
    if (selectProject && snapshot?.project?.id) {
      STATE.selectedProjectId = snapshot.project.id;
    }
    renderAllPanels();
    return snapshot;
  } catch (err) {
    STATE.smokeLab.error = err.message;
    return null;
  } finally {
    STATE.smokeLab.loading = false;
  }
}

async function openSmokeLab() {
  wireOnce();
  wireProjectContext();
  setWorkspaceVisible(true);
  const snapshot = await loadSmokeLabSnapshot({ selectProject: true });
  const project = snapshot?.project || STATE.smokeLab.project || null;
  if (!project?.id) {
    uiModule.showError('Smoke Lab could not be loaded.');
    return false;
  }
  await loadProjects(project.id, { preferFirst: false });
  STATE.selectedProjectId = project.id;
  setProjectContext({
    lens: 'smoke_lab',
    projectId: project.id,
    projectName: project.name || 'Smoke Lab',
  });
  const token = invalidateProjectContext();
  renderAllPanels();
  await loadProjectContext(token, STATE.selectedProjectId);
  renderWorkspaceSurface();
  return true;
}

async function runSmokeScenario(scenarioId, { prompt = null } = {}) {
  const project = selectedProject() || STATE.smokeLab.project;
  if (!project?.id) {
    uiModule.showError('Open the Smoke Lab before running scenarios.');
    return null;
  }
  setBusy(true);
  STATE.smokeLab.busy = true;
  try {
    const payload = await fetchJSON(`${API}/api/projects/smoke-lab/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scenario_id: scenarioId,
        prompt,
        session_id: sessionModule.getCurrentSessionId?.() || null,
      }),
    });
    STATE.smokeLab.lastResult = payload;
    STATE.smokeLab.lastScenarioId = scenarioId;
    if (payload?.project) {
      STATE.smokeLab.project = payload.project;
    }
    if (payload?.run) {
      upsertRunState(payload.run);
      STATE.selectedRunId = payload.run.id;
    }
    await loadProjects(project.id, { preferFirst: false });
    await loadSmokeLabSnapshot({ selectProject: true });
    openEvidenceModal({
      status: payload?.status || 'completed',
      evidence: payload?.evidence || [],
      run: payload?.run || null,
      project: payload?.project || project,
      summary: payload?.summary || '',
    });
    uiModule.showToast(`Smoke Lab ${payload?.status || 'completed'}`);
    return payload;
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
    uiModule.showError(`Smoke Lab scenario failed: ${err.message}`);
    return null;
  } finally {
    STATE.smokeLab.busy = false;
    setBusy(false);
  }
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

async function loadProjectWorkspaceFiles(token = STATE.projectContextToken, projectId = STATE.selectedProjectId) {
  const project = selectedProject();
  if (!project) {
    STATE.workspaceFiles = {
      projectId: null,
      files: [],
      counts: {},
      filter: 'all',
      includeRuntime: false,
      includeHidden: false,
      root: '',
    };
    renderAllPanels();
    return null;
  }
  if (project.id !== projectId) return null;
  const explorer = STATE.workspaceFiles || {};
  try {
    const url = new URL(`${API}/api/projects/${encodeURIComponent(project.id)}/workspace/files`);
    if (explorer.includeRuntime) url.searchParams.set('include_runtime', 'true');
    if (explorer.includeHidden) url.searchParams.set('include_hidden', 'true');
    const payload = await fetchJSON(url.toString());
    STATE.workspaceFiles = {
      ...explorer,
      projectId: project.id,
      files: Array.isArray(payload?.files) ? payload.files : [],
      counts: payload?.counts || {},
      root: payload?.root || projectBackendPath(project),
    };
  } catch (_) {
    STATE.workspaceFiles = {
      ...explorer,
      projectId: project.id,
      files: [],
      counts: {},
      root: projectBackendPath(project),
    };
  }
  if (!isProjectContextCurrent(token, projectId)) return STATE.workspaceFiles;
  renderAllPanels();
  return STATE.workspaceFiles;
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
    loadProjectWorkspaceFiles(token, projectId),
    loadProjectSettings(token, projectId),
    loadProjectHealth(token, projectId),
    loadProjectIntelligence(token, projectId),
  ]);
  if (!isProjectContextCurrent(token, projectId)) return;
  renderAllPanels();
}

async function openRunEvidence(runId, options = {}) {
  const project = selectedProject();
  if (!project || !runId) return;
  const { focus = '' } = options || {};
  STATE.selectedRunId = runId;
  try {
    const [run, artifactsPayload] = await Promise.all([
      fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}`),
      fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}/artifacts`).catch(() => ({ artifacts: [] })),
    ]);
    openEvidenceModal({
      run,
      evidence: run.evidence || [],
      validation: run.validation || {},
      run_report: run.run_report || run.validation?.run_report || null,
      artifacts: Array.isArray(artifactsPayload?.artifacts) ? artifactsPayload.artifacts : [],
      focus,
    });
  } catch (err) {
    openEvidenceModal({ status: `error: ${err.message}` });
  }
  renderRunsPanel();
}

export async function openProjectRun(projectId, runId, projectName = null, options = {}) {
  if (!projectId) return false;
  const { openEvidence = true, focus = '' } = options || {};
  setProjectContext({
    lens: 'project',
    projectId,
    projectName: projectName || projectId,
    projectContextState: 'linked',
  });
  await openProjectCockpit();
  STATE.selectedRunId = runId || STATE.selectedRunId;
  renderRunsPanel();
  if (runId && openEvidence) {
    await openRunEvidence(runId, { focus });
  }
  return true;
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

async function openWorkspaceFilePreview(filePath) {
  const project = selectedProject();
  if (!project || !filePath) return;
  const payload = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/workspace/file?path=${encodeURIComponent(filePath)}`);
  openEvidenceModal({
    status: 'workspace-file',
    evidence: [],
    artifact_viewer: {
      path: payload.path || filePath,
      content: payload.content || '',
    },
    summary: `${payload.category || 'workspace'} file preview`,
  });
  return payload;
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
  const projectModal = projectCockpitModal();
  const codexModalEl = codexModal();
  const modals = [projectModal, codexModalEl].filter((modal) => modal && !modal.classList.contains('hidden'));
  if (!modals.length) return [];
  const focusables = modals.flatMap((modal) => [...modal.querySelectorAll([
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(','))]);
  return focusables.filter((el) => el.offsetParent !== null || el === document.activeElement);
}

function handleProjectCockpitKeydown(event) {
  if (!projectCockpitVisible() && !codexModalVisible()) return;
  const modal = projectCockpitVisible() ? projectCockpitModal() : codexModal();
  if (!modal) return;
  if (event.key === 'Escape') {
    if (codexModalVisible()) {
      setCodexModalOpen(false);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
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
  const descriptionInput = dom('project-description-input');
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
          description: descriptionInput?.value.trim() || null,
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
          ...(sourceType === 'mounted_folder' ? { container_path: containerInput?.value.trim() || '' } : {}),
          name: nameInput?.value.trim() || null,
          description: descriptionInput?.value.trim() || null,
          preferred_mode: modeInput?.value || 'hobby',
          use_existing: !!useExistingInput?.checked,
          host_path_hint: hostHintInput?.value.trim() || null,
          source_chat_id: STATE.projectCreationSourceChatId || null,
        }),
      });

    STATE.projectFormOpen = false;
    STATE.projectCreationSourceChatId = null;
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
    uiModule.showToast('No queued task is ready yet');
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
  wireDetailWindow('project-evidence-modal');
  wireDetailWindow('project-review-modal');

  if (!m.dataset.projectKeydownBound) {
    m.dataset.projectKeydownBound = '1';
    document.addEventListener('keydown', handleProjectCockpitKeydown, true);
  }

  dom('close-project-cockpit-modal')?.addEventListener('click', () => Modals.close('project-cockpit-modal'));
  dom('close-project-evidence-modal')?.addEventListener('click', () => setDetailModalVisible('project-evidence-modal', false));
  dom('project-evidence-maximize-btn')?.addEventListener('click', () => maximizeDetailWindow('project-evidence-modal'));
  dom('project-evidence-dock-btn')?.addEventListener('click', () => toggleEvidenceDock());
  dom('project-evidence-open-cockpit-btn')?.addEventListener('click', async () => {
    const project = selectedProject();
    if (!project) return;
    await openProjectCockpit();
    setWorkspaceVisible(true);
    renderAllPanels();
  });
  dom('close-project-review-modal')?.addEventListener('click', () => setDetailModalVisible('project-review-modal', false));
  dom('close-codex-run-modal')?.addEventListener('click', () => setCodexModalOpen(false));
  dom('project-picker-set-active-btn')?.addEventListener('click', () => {
    const project = selectedProject();
    if (!project) return;
    Modals.close('project-cockpit-modal');
    void activateProject(project.id, project.name || project.id);
  });
  dom('project-picker-open-lens-btn')?.addEventListener('click', () => {
    const project = selectedProject();
    if (!project) return;
    const modalEl = modal();
    if (modalEl) {
      modalEl.classList.add('hidden');
      modalEl.style.display = '';
    }
    setProjectPickerMode(false);
    Modals.close('project-cockpit-modal');
    void activateProject(project.id, project.name || project.id);
    void openProjectCockpit();
  });

  dom('project-picker-create-btn')?.addEventListener('click', () => {
    STATE.projectFormOpen = true;
    STATE.projectSourceType = STATE.projectCreationSourceChatId ? 'from_chat' : 'blank';
    renderProjectForm();
  });
  dom('project-picker-continue-chat-btn')?.addEventListener('click', () => {
    STATE.projectFormOpen = false;
    STATE.projectCreationSourceChatId = null;
    STATE.projectSourceType = 'git_clone';
    clearProjectContext();
    void leaveWorkspaceForChat();
    Modals.close('project-cockpit-modal');
  });
  dom('project-add-cancel-btn')?.addEventListener('click', () => {
    STATE.projectFormOpen = false;
    STATE.projectCreationSourceChatId = null;
    renderProjectForm();
  });
  dom('project-add-submit-btn')?.addEventListener('click', submitProjectForm);
  dom('project-picker-search-input')?.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    STATE.projectPickerQuery = target.value;
    renderAllPanels();
  });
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
  modal('codex-run-modal')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) {
      setCodexModalOpen(false);
    }
  });
  const copyHandler = async (event) => {
  const target = event.target instanceof Element ? event.target.closest('[data-copy-text]') : null;
  const rawToggle = event.target instanceof Element ? event.target.closest('[data-show-raw-event]') : null;
  const artifactToggle = event.target instanceof Element ? event.target.closest('[data-open-artifact-path]') : null;
  const workspaceFileToggle = event.target instanceof Element ? event.target.closest('[data-open-workspace-file]') : null;
  const drawerToggle = event.target instanceof Element ? event.target.closest('[data-open-workspace-drawer]') : null;
  if (rawToggle) {
      const item = rawToggle.closest('.project-evidence-item');
      const rawBlock = item?.querySelector('.project-evidence-raw');
      if (rawBlock instanceof HTMLDetailsElement) {
        rawBlock.hidden = !rawBlock.hidden;
        rawBlock.open = !rawBlock.hidden;
        rawToggle.textContent = rawBlock.hidden ? 'Show raw' : 'Hide raw';
      }
      event.preventDefault();
      return;
    }
    if (workspaceFileToggle) {
      const path = workspaceFileToggle.getAttribute('data-open-workspace-file') || '';
      if (!path) return;
      event.preventDefault();
      try {
        await openWorkspaceFilePreview(path);
      } catch (err) {
        const project = selectedProject();
        const runId = STATE.selectedRunId;
        if (project && runId) {
          try {
            const diffArtifact = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}/artifacts/file?path=${encodeURIComponent('diff.patch')}`);
            openEvidenceModal({
              run: await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}`),
              artifact_viewer: {
                path: 'diff.patch',
                content: diffArtifact.content || '',
              },
            });
          } catch (_) {}
        }
      }
      return;
    }
    if (drawerToggle) {
      const kind = drawerToggle.getAttribute('data-open-workspace-drawer') || '';
      if (!kind) return;
      event.preventDefault();
      const project = selectedProject();
      if (!project) return;
      try {
        const runId = STATE.selectedRunId;
        const [run, artifactsPayload] = await Promise.all([
          runId ? fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}`) : Promise.resolve(null),
          kind === 'artifacts' && runId
            ? fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}/artifacts`).catch(() => ({ artifacts: [] }))
            : Promise.resolve({ artifacts: [] }),
        ]);
        setWorkspaceVisible(true);
        setWorkspaceDrawer(kind, {
          run,
          artifacts: Array.isArray(artifactsPayload?.artifacts) ? artifactsPayload.artifacts : [],
          run_report: run?.run_report || null,
          runtime_mode: run?.runtime_mode || run?.validation?.runtime_mode || {},
          sandbox_audit: run?.validation?.sandbox_audit || run?.sandbox_audit || {},
          transcript_session: run?.validation?.transcript_session || run?.transcript_session || {},
        });
        renderWorkspaceSurface();
      } catch (err) {
        uiModule.showToast?.(`Inspector open failed: ${err.message}`);
      }
      return;
    }
    const evidenceToggle = event.target instanceof Element ? event.target.closest('[data-open-evidence-target]') : null;
    if (evidenceToggle) {
      const targetKind = evidenceToggle.getAttribute('data-open-evidence-target') || '';
    if (!targetKind) return;
    event.preventDefault();
    focusEvidenceSection(targetKind);
  }
  if (artifactToggle) {
      const path = artifactToggle.getAttribute('data-open-artifact-path') || '';
      if (!path) return;
      event.preventDefault();
      try {
        const project = selectedProject();
        const runId = STATE.selectedRunId;
        if (!project || !runId) return;
        const artifact = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}/artifacts/file?path=${encodeURIComponent(path)}`);
        const run = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}`);
        const artifactViewer = {
          path: artifact.path,
          content: artifact.content,
        };
        if (isWorkspaceVisible() || currentProjectContext().lens === 'project') {
          setWorkspaceVisible(true);
          setWorkspaceDrawer('artifacts', {
            run,
            artifacts: Array.isArray(STATE.workspaceDrawer?.payload?.artifacts) ? STATE.workspaceDrawer.payload.artifacts : [],
            run_report: run?.run_report || null,
            runtime_mode: run?.runtime_mode || run?.validation?.runtime_mode || {},
            sandbox_audit: run?.validation?.sandbox_audit || run?.sandbox_audit || {},
            transcript_session: run?.validation?.transcript_session || run?.transcript_session || {},
            artifact_viewer: artifactViewer,
          });
          renderWorkspaceSurface();
          return;
        }
        openEvidenceModal({
          run,
          evidence: [],
          artifacts: [],
          artifact_viewer: artifactViewer,
        });
      } catch (err) {
        uiModule.showToast?.(`Artifact open failed: ${err.message}`);
      }
      return;
    }
    if (!target) return;
    const text = target.getAttribute('data-copy-text') || '';
    if (!text) return;
    event.preventDefault();
    try {
      await copyText(text);
      uiModule.showToast?.('Copied');
    } catch (_) {}
  };
  modal('project-evidence-modal')?.addEventListener('click', copyHandler);
  workspaceRoot()?.addEventListener('click', copyHandler);
  dom('codex-run-cancel-btn')?.addEventListener('click', () => setCodexModalOpen(false));
  dom('codex-run-submit-btn')?.addEventListener('click', () => {
    void submitCodexRun();
  });
  dom('codex-run-smoke-btn')?.addEventListener('click', () => {
    void submitCodexSmokeTest();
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
  setProjectPickerMode(true);
  m.classList.remove('hidden');
  const context = currentProjectContext();
  syncStateToProjectContext(context);
  STATE.selectedProjectId = context.lens === 'project' ? context.projectId : null;
  await Promise.all([loadProfiles(), loadProjects(STATE.selectedProjectId || null, { preferFirst: false })]);
  if (!STATE.selectedProjectId && STATE.projects.length) {
    STATE.selectedProjectId = STATE.projects[0]?.id || null;
  }
  renderProjectForm();
  renderAllPanels();
  requestAnimationFrame(() => {
    const focusTarget = projectPickerSearchInput()
      || dom('project-picker-set-active-btn')
      || dom('project-picker-open-lens-btn')
      || projectCockpitFocusableElements()[0];
    focusTarget?.focus();
  });
}

export async function openProjectPicker(options = {}) {
  const { openCreateForm = false, sourceType = null, sourceChatId = null } = options || {};
  STATE.projectPickerQuery = '';
  STATE.projectFormOpen = !!openCreateForm;
  STATE.projectCreationSourceChatId = sourceChatId || null;
  if (sourceType) {
    STATE.projectSourceType = sourceType;
  } else if (STATE.projectCreationSourceChatId) {
    STATE.projectSourceType = 'from_chat';
  } else {
    STATE.projectSourceType = 'git_clone';
  }
  await openProjectCockpitModal();
  renderProjectForm();
  return true;
}

export async function createProjectFromChat(options = {}) {
  const sourceChatId = options?.sourceChatId || sessionModule.getCurrentSessionId?.() || null;
  return openProjectPicker({
    openCreateForm: true,
    sourceType: 'from_chat',
    sourceChatId,
  });
}

export async function openProjectCockpit() {
  wireOnce();
  wireProjectContext();
  STATE.projectFormOpen = false;
  STATE.projectCreationSourceChatId = null;
  STATE.projectSourceType = 'git_clone';
  Modals.close('project-cockpit-modal');
  setProjectPickerMode(false);
  const m = modal();
  if (m) {
    m.classList.add('hidden');
  }
  const context = currentProjectContext();
  syncStateToProjectContext(context);
  STATE.selectedProjectId = (context.lens === 'project' || context.lens === 'smoke_lab') ? context.projectId : null;
  setWorkspaceVisible(true);
  await Promise.all([loadProfiles(), loadProjects((context.lens === 'project' || context.lens === 'smoke_lab') ? context.projectId : null, { preferFirst: false })]);
  if ((context.lens === 'project' || context.lens === 'smoke_lab') && context.projectId && STATE.projects.some((project) => project.id === context.projectId)) {
    STATE.selectedProjectId = context.projectId;
    const token = invalidateProjectContext();
    renderAllPanels();
    await loadProjectContext(token, STATE.selectedProjectId);
    if (context.lens === 'smoke_lab') {
      await loadSmokeLabSnapshot({ selectProject: true });
    }
  } else {
    STATE.selectedProjectId = null;
    STATE.selectedTab = 'overview';
    STATE.workspaceTab = 'overview';
    STATE.selectedBrainFile = 'state.md';
    renderAllPanels();
  }
  renderWorkspaceSurface();
}

export function getSelectedProject() {
  return selectedProject();
}

export async function openSmokeLabLens() {
  return openSmokeLab();
}

export async function openCodexRunModal(options = {}) {
  wireOnce();
  const opened = await openCodexRunModalCore(options);
  return opened;
}

wireOnce();
wireProjectContext();

export default {
  openProjectCockpit,
  openSmokeLabLens,
  openProjectPicker,
  createProjectFromChat,
  openProjectCockpitModal,
  openProjectRun,
  openCodexRunModal,
  getSelectedProject,
  loadProjects,
  leaveWorkspaceForChat,
  toggleActionMenu,
};

window.ProjectCockpit = {
  openProjectCockpit,
  openSmokeLab: openSmokeLabLens,
  openProjectPicker,
  createProjectFromChat,
  openProjectCockpitModal,
  openProjectRun,
  openCodexRunModal,
  getSelectedProject,
  loadProjects,
  leaveWorkspaceForChat,
  toggleActionMenu,
};
