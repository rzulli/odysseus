import uiModule from './ui.js';
import * as Modals from './modalManager.js';
import { makeWindowDraggable } from './windowDrag.js';
import { snapModalToZone } from './tileManager.js';

const API = window.location.origin;
const STATE = {
  projects: [],
  selectedProjectId: null,
  selectedFile: 'state.md',
  brain: null,
  runs: [],
  selectedRunId: null,
  profiles: [],
  busy: false,
};

function esc(value) {
  return uiModule?.esc ? uiModule.esc(String(value ?? '')) : String(value ?? '')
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
      if (data?.detail) detail = data.detail;
      else if (data?.message) detail = data.message;
    } catch (_) {}
    throw new Error(detail);
  }
  return await res.json();
}

function modal() {
  return document.getElementById('project-cockpit-modal');
}

function dom(id) {
  return document.getElementById(id);
}

function setBusy(on) {
  STATE.busy = !!on;
  const buttons = [
    dom('project-add-btn'),
    dom('project-bootstrap-btn'),
    dom('project-demo-btn'),
    dom('project-analyze-btn'),
    dom('project-run-next-btn'),
    dom('project-review-btn'),
  ].filter(Boolean);
  for (const btn of buttons) btn.disabled = STATE.busy;
}

function evidenceHTML(items) {
  if (!Array.isArray(items) || !items.length) return '';
  return items.map((item) => {
    const stdout = esc((item.stdout || '').slice(0, 1200));
    const stderr = esc((item.stderr || '').slice(0, 1200));
    return `
      <details class="project-evidence-item" open>
        <summary>${esc(item.tool || 'tool')} · ${esc(item.command || '')} · exit ${esc(item.exit_code ?? '')}</summary>
        <div class="project-evidence-meta"><code>${esc(item.cwd || '')}</code></div>
        <pre>${stdout || '(no stdout)'}</pre>
        ${stderr ? `<pre class="project-evidence-stderr">${stderr}</pre>` : ''}
      </details>
    `;
  }).join('');
}

function renderProfiles() {
  const el = dom('project-detail-subtitle');
  if (!el) return;
  const project = selectedProject();
  if (!project) return;
  const codex = STATE.profiles.find((p) => p.id === 'developer_professional');
  if (codex && codex.available === false) {
    const text = el.textContent || `${project.path || ''}`;
    if (!/Professional mode is available/.test(text)) {
      el.textContent = `${text} · Professional mode is available in the UI, but Codex/OpenAI is not configured yet.`;
    }
  }
}

function selectedProject() {
  return STATE.projects.find((p) => p.id === STATE.selectedProjectId) || null;
}

function renderProjectList() {
  const list = dom('project-list');
  if (!list) return;
  if (!STATE.projects.length) {
    list.innerHTML = '<div class="project-empty">No projects registered yet.</div>';
    return;
  }
  list.innerHTML = STATE.projects.map((project) => {
    const active = project.id === STATE.selectedProjectId ? ' active' : '';
    const brain = project.brain || {};
    const validation = project.last_validation || {};
    return `
      <button type="button" class="project-card${active}" data-project-id="${esc(project.id)}">
        <div class="project-card-top">
          <strong>${esc(project.name || project.id)}</strong>
          <span class="project-pill">${esc((project.preferred_mode || 'hobby').toUpperCase())}</span>
        </div>
        <div class="project-card-path">${esc(project.path || '')}</div>
        <div class="project-card-meta">
          <span>Brain: ${brain.exists ? 'ready' : 'missing'}</span>
          <span>Queue: ${brain.queue_count ?? 0}</span>
          <span>Blocked: ${brain.blocked_count ?? 0}</span>
        </div>
        <div class="project-card-meta">
          <span>${esc(brain.state_summary || 'No state summary yet')}</span>
        </div>
        <div class="project-card-meta">
          <span>Validation: ${esc(validation.status || 'unknown')}</span>
        </div>
      </button>
    `;
  }).join('');

  list.querySelectorAll('.project-card').forEach((button) => {
    button.addEventListener('click', () => {
      STATE.selectedProjectId = button.dataset.projectId;
      STATE.selectedFile = 'state.md';
      renderProjectList();
      loadProjectBrain();
    });
  });
}

function renderBrainTabs() {
  const tabs = dom('project-brain-tabs');
  const view = dom('project-brain-view');
  if (!tabs || !view) return;
  const brain = STATE.brain;
  const files = brain?.files || {};
  const names = Object.keys(files);
  if (!names.length) {
    tabs.innerHTML = '';
    view.textContent = 'Create or bootstrap a .brain/ to see files here.';
    return;
  }
  if (!files[STATE.selectedFile]) STATE.selectedFile = names[0];
  tabs.innerHTML = names.map((name) => {
    const active = name === STATE.selectedFile ? ' active' : '';
    return `<button type="button" class="project-brain-tab${active}" data-file="${esc(name)}">${esc(name)}</button>`;
  }).join('');
  tabs.querySelectorAll('.project-brain-tab').forEach((button) => {
    button.addEventListener('click', () => {
      STATE.selectedFile = button.dataset.file;
      renderBrainTabs();
    });
  });
  view.textContent = files[STATE.selectedFile] || '';
}

function renderRuns() {
  const box = dom('project-runs');
  if (!box) return;
  if (!STATE.runs.length) {
    box.innerHTML = '<div class="project-empty">No runs yet. Analyze or run the next task to create one.</div>';
    return;
  }
  box.innerHTML = STATE.runs.map((run) => {
    const active = run.id === STATE.selectedRunId ? ' active' : '';
    const statusClass = `status-${String(run.status || '').toLowerCase()}`;
    const title = run.task_title || run.task_id || run.action || run.id;
    return `
      <div class="project-run-item${active}">
        <div class="project-run-top">
          <div class="project-run-title">${esc(title)}</div>
          <span class="project-run-pill ${statusClass}">${esc(run.status || 'created')}</span>
        </div>
        <div class="project-run-meta">
          <span>Action: ${esc(run.action || '')}</span>
          <span>Profile: ${esc(run.profile || '')}</span>
          <span>Executor: ${esc(run.executor || 'Smoke Runner')}</span>
          <span>Mode: ${esc(run.mode || '')}</span>
          <span>Task: ${esc(run.task_id || 'n/a')}</span>
        </div>
        <div class="project-run-meta">
          <span>Updated: ${esc(run.updated_at || run.created_at || '')}</span>
        </div>
        <div class="project-run-actions">
          <button type="button" data-run-id="${esc(run.id)}">Open Evidence</button>
          ${run.review_path ? `<button type="button" data-review-path="${esc(run.review_path)}" style="margin-left:6px;">Open Review</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
  box.querySelectorAll('button[data-run-id]').forEach((button) => {
    button.addEventListener('click', () => {
      void openRunEvidence(button.dataset.runId);
    });
  });
  box.querySelectorAll('button[data-review-path]').forEach((button) => {
    button.addEventListener('click', () => {
      void openRunReview(button.dataset.reviewPath);
    });
  });
}

function renderEvidence(payload) {
  const box = dom('project-evidence');
  if (!box) return;
  const chunks = [];
  if (payload?.run) {
    const run = payload.run;
    chunks.push(`<div class="project-status-line">Run: <strong>${esc(run.id || '')}</strong></div>`);
    chunks.push(`<div class="project-status-line">Action: <strong>${esc(run.action || '')}</strong> · Profile: <strong>${esc(run.profile || '')}</strong> · Executor: <strong>${esc(run.executor || 'Smoke Runner')}</strong> · Mode: <strong>${esc(run.mode || '')}</strong></div>`);
    chunks.push(`<div class="project-status-line">Status: <strong>${esc(run.status || '')}</strong> · Task: <strong>${esc(run.task_id || 'n/a')}</strong></div>`);
    if (run.workspace_path) chunks.push(`<div class="project-status-line">Workspace: <code>${esc(run.workspace_path)}</code></div>`);
    if (run.handoff_path) chunks.push(`<div class="project-status-line">Handoff: <code>${esc(run.handoff_path)}</code></div>`);
    if (run.review_path) chunks.push(`<div class="project-status-line">Review: <code>${esc(run.review_path)}</code></div>`);
    if (run.summary) chunks.push(`<div class="project-status-line">Summary: ${esc(run.summary)}</div>`);
    if (run.validation?.command) chunks.push(`<div class="project-status-line">Validation: <code>${esc(run.validation.command)}</code></div>`);
  }
  if (payload?.status) chunks.push(`<div class="project-status-line">Status: <strong>${esc(payload.status)}</strong></div>`);
  if (payload?.mode) chunks.push(`<div class="project-status-line">Mode: <strong>${esc(payload.mode)}</strong></div>`);
  if (payload?.task?.id) chunks.push(`<div class="project-status-line">Task: <strong>${esc(payload.task.id)}</strong> ${esc(payload.task.title || '')}</div>`);
  if (payload?.handoff?.handoff_file) chunks.push(`<div class="project-status-line">Handoff: <code>${esc(payload.handoff.handoff_file)}</code></div>`);
  if (payload?.review?.review_file) chunks.push(`<div class="project-status-line">Review: <code>${esc(payload.review.review_file)}</code></div>`);
  if (payload?.review?.content) chunks.push(`<pre>${esc(payload.review.content)}</pre>`);
  if (payload?.evidence) chunks.push(evidenceHTML(payload.evidence));
  if (payload?.review?.evidence) chunks.push(evidenceHTML([payload.review.evidence]));
  if (payload?.run?.validation) chunks.push(evidenceHTML([payload.run.validation]));
  box.innerHTML = chunks.join('') || '<div class="project-empty">No evidence yet.</div>';
}

async function loadProjects(selectId = null) {
  STATE.projects = await fetchJSON(`${API}/api/projects`);
  STATE.selectedProjectId = selectId || STATE.selectedProjectId || STATE.projects[0]?.id || null;
  renderProjectList();
  if (STATE.selectedProjectId) {
    await loadProjectBrain();
  } else {
    renderBrainTabs();
  }
}

async function loadProfiles() {
  try {
    STATE.profiles = await fetchJSON(`${API}/api/agent-profiles`);
  } catch (_) {
    STATE.profiles = [];
  }
  renderProfiles();
}

async function loadProjectBrain() {
  const project = selectedProject();
  const title = dom('project-detail-title');
  const subtitle = dom('project-detail-subtitle');
  if (!project) {
    if (title) title.textContent = 'Select a project';
    if (subtitle) subtitle.textContent = 'Your project Brain, queue, and reviews will appear here.';
    STATE.brain = null;
    renderBrainTabs();
    return;
  }
  if (title) title.textContent = project.name || project.id;
  if (subtitle) {
    subtitle.textContent = `${project.path || ''} · ${project.brain?.exists ? 'Brain ready' : 'Brain missing'}`;
  }
  try {
    STATE.brain = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/brain`);
  } catch (err) {
    STATE.brain = { files: {} };
    if (subtitle) subtitle.textContent = `Could not load Brain: ${err.message}`;
  }
  renderBrainTabs();
  await loadProjectRuns();
  renderEvidence({});
}

async function loadProjectRuns() {
  const project = selectedProject();
  if (!project) {
    STATE.runs = [];
    STATE.selectedRunId = null;
    renderRuns();
    return;
  }
  try {
    const payload = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs`);
    STATE.runs = Array.isArray(payload?.runs) ? payload.runs : [];
    STATE.selectedRunId = STATE.runs[0]?.id || null;
  } catch (err) {
    STATE.runs = [];
    STATE.selectedRunId = null;
  }
  renderRuns();
}

async function openRunEvidence(runId) {
  const project = selectedProject();
  if (!project || !runId) return;
  STATE.selectedRunId = runId;
  renderRuns();
  try {
    const run = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/runs/${encodeURIComponent(runId)}`);
    renderEvidence({ run, evidence: run.evidence || [] });
  } catch (err) {
    renderEvidence({ status: `error: ${err.message}` });
  }
}

async function openRunReview(reviewPath) {
  const project = selectedProject();
  if (!project || !reviewPath) return;
  try {
    const payload = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/brain/file?name=${encodeURIComponent(reviewPath)}`);
    renderEvidence({
      status: 'review-opened',
      review: { review_file: reviewPath, content: payload.content || '' },
    });
    const brain = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/brain`);
    STATE.brain = brain;
    const names = Object.keys(brain?.files || {});
    if (names.includes(reviewPath)) {
      STATE.selectedFile = reviewPath;
      renderBrainTabs();
    }
  } catch (err) {
    renderEvidence({ status: `error: ${err.message}` });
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
    await loadProjectRuns();
    renderEvidence({ status: 'bootstrapped', evidence: [{ tool: 'bootstrap-brain', cwd: project.path, command: '.brain bootstrap', exit_code: 0, stdout: JSON.stringify(payload.result, null, 2), stderr: '' }] });
  } catch (err) {
    renderEvidence({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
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
    await loadProjectRuns();
    renderEvidence({
      status: 'demo-ready',
      evidence: [{
        tool: 'demo-project',
        cwd: project.path,
        command: 'POST /api/projects/demo-project',
        exit_code: 0,
        stdout: JSON.stringify(project, null, 2),
        stderr: '',
      }],
    });
  } catch (err) {
    renderEvidence({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

async function addProject() {
  const pathInput = dom('project-path-input');
  const nameInput = dom('project-name-input');
  const modeInput = dom('project-mode-input');
  if (!pathInput) return;
  setBusy(true);
  try {
    const payload = await fetchJSON(`${API}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path: pathInput.value.trim(),
        name: nameInput?.value.trim() || null,
        preferred_mode: modeInput?.value || 'hobby',
      }),
    });
    pathInput.value = '';
    if (nameInput) nameInput.value = '';
    await loadProjects(payload.id);
    await loadProjectRuns();
    renderEvidence({
      status: 'registered',
      evidence: [{
        tool: 'project-registry',
        cwd: payload.path,
        command: 'POST /api/projects',
        exit_code: 0,
        stdout: JSON.stringify(payload, null, 2),
        stderr: '',
      }],
    });
  } catch (err) {
    renderEvidence({ status: `error: ${err.message}` });
  } finally {
    setBusy(false);
  }
}

async function runProjectAction(kind) {
  const project = selectedProject();
  if (!project) return;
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
    await loadProjectRuns();
    renderEvidence(res);
    if (res?.run?.id) {
      STATE.selectedRunId = res.run.id;
      renderRuns();
    }
    if (res?.handoff?.content || res?.review?.content || res?.run?.id) {
      STATE.brain = await fetchJSON(`${API}/api/projects/${encodeURIComponent(project.id)}/brain`);
      renderBrainTabs();
    }
  } catch (err) {
    renderEvidence({ status: `error: ${err.message}` });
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

  dom('close-project-cockpit-modal')?.addEventListener('click', () => Modals.close('project-cockpit-modal'));
  dom('project-add-btn')?.addEventListener('click', addProject);
  dom('project-bootstrap-btn')?.addEventListener('click', bootstrapBrain);
  dom('project-demo-btn')?.addEventListener('click', createDemoProject);
  dom('project-analyze-btn')?.addEventListener('click', () => runProjectAction('analyze'));
  dom('project-run-next-btn')?.addEventListener('click', () => runProjectAction('run-next'));
  dom('project-review-btn')?.addEventListener('click', () => runProjectAction('review'));
  dom('rail-projects')?.addEventListener('click', async (e) => {
    e.preventDefault();
    await openProjectCockpit();
  });
  dom('tool-projects-btn')?.addEventListener('click', async () => {
    await openProjectCockpit();
  });

  Modals.register('project-cockpit-modal', {
    railBtnId: 'rail-projects',
    sidebarBtnId: 'tool-projects-btn',
    restoreFn: () => {
      void loadProjects(STATE.selectedProjectId);
    },
    closeFn: () => {
      const modalEl = modal();
      if (modalEl) modalEl.classList.add('hidden');
    },
  });
}

export async function openProjectCockpit() {
  wireOnce();
  const m = modal();
  if (!m) return;
  m.classList.remove('hidden');
  await Promise.all([loadProfiles(), loadProjects()]);
}

wireOnce();

export default {
  openProjectCockpit,
  loadProjects,
};
