import uiModule from './ui.js';
import { icon } from './components/icons.js';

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

export function emptyState(message, { large = false, action = '' } = {}) {
  return `
    <div class="project-empty${large ? ' project-empty-large' : ''}">
      <div class="project-empty-message">${esc(message)}</div>
      ${action ? `<div class="project-empty-action">${action}</div>` : ''}
    </div>
  `;
}

function _normalizeRunEffectItems(items = []) {
  return (Array.isArray(items) ? items : [])
    .map((item) => {
      if (!item) return null;
      if (typeof item === 'string') {
        return { path: item, kind: 'changed' };
      }
      if (typeof item === 'object') {
        const path = item.path || item.name || item.file || '';
        return path ? { ...item, path } : null;
      }
      return null;
    })
    .filter(Boolean);
}

function _fileEffectCount(fileEffects = {}) {
  return ['created', 'modified', 'deleted']
    .map((key) => Array.isArray(fileEffects?.[key]) ? fileEffects[key].length : 0)
    .reduce((total, count) => total + count, 0);
}

function _countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function _commandActivityLabel(commandSummary = {}) {
  const attempted = Number(commandSummary?.attempted || 0);
  const succeeded = Number(commandSummary?.succeeded || 0);
  const failed = Number(
    commandSummary?.blocking_failed || 0
  ) + Number(commandSummary?.non_blocking_failed || 0) + Number(commandSummary?.cancelled || 0) + Number(commandSummary?.blocked_on_approval || 0);
  if (attempted === 0) return 'No terminal commands used';
  const attemptedLabel = _countLabel(attempted, 'terminal command attempted', 'terminal commands attempted');
  const succeededLabel = `${succeeded} succeeded`;
  const failedLabel = failed ? ` · ${failed} failed` : '';
  return `${attemptedLabel} · ${succeededLabel}${failedLabel}`;
}

function _isSmokeValidationCommand(command = '') {
  const value = String(command || '').trim();
  return /(^|[\\/])scripts[\\/]validate\.py$/i.test(value) || /scripts[\\/]+validate\.py/i.test(value);
}

export function runValidationLabel(run = {}, validation = {}) {
  const command = validation.command || run?.validation?.command || '';
  const exitCode = validation.process_exit_code ?? validation.exit_code ?? run?.validation?.exit_code ?? null;
  const taskStatus = String(validation.task_status || run?.validation?.task_status || '').toLowerCase();
  const smokeValidation = _isSmokeValidationCommand(command);
  if (smokeValidation) {
    if (taskStatus === 'failed' || taskStatus.startsWith('failed_') || exitCode === 1) return 'Demo validation failed';
    if (taskStatus === 'pending' || taskStatus === 'running' || exitCode == null) return 'Demo validation pending';
    return 'Demo validation passed';
  }
  if (taskStatus === 'failed' || taskStatus.startsWith('failed_') || (exitCode != null && exitCode !== 0)) return 'Validation failed';
  if (taskStatus === 'pending' || taskStatus === 'running' || exitCode == null) return 'Validation pending';
  return 'Validation passed';
}

export function runValidationDetail(run = {}, validation = {}) {
  const command = validation.command || run?.validation?.command || '';
  const exitCode = validation.process_exit_code ?? validation.exit_code ?? run?.validation?.exit_code ?? null;
  if (_isSmokeValidationCommand(command)) {
    if (exitCode == null) {
      return 'Smoke validation script is queued or still running.';
    }
    if (exitCode === 0) {
      return 'Smoke validation script completed successfully.';
    }
    return 'Smoke validation script reported a failure.';
  }
  if (command) {
    return `Validation command: ${command}`;
  }
  return 'No validation command recorded.';
}

export function buildRunFacts({ metadata = {}, runReport = null, payload = null } = {}) {
  const report = runReport || metadata?.run_report || payload?.run_report || null;
  const projection = report?.presentation || metadata?.presentation || payload?.presentation || null;
  const commandSummary = report?.command_summary || metadata?.command_summary || payload?.command_summary || {};
  const direct = report?.file_effects?.agent_direct || metadata?.file_effects?.agent_direct || payload?.file_effects?.agent_direct || {};
  const directCreated = _normalizeRunEffectItems(direct.created);
  const directModified = _normalizeRunEffectItems(direct.modified);
  const directDeleted = _normalizeRunEffectItems(direct.deleted);
  const changedFiles = _normalizeRunEffectItems(
    report?.changed_files
      || metadata?.changed_files
      || metadata?.run?.changed_files
      || payload?.changed_files
      || payload?.run?.changed_files
      || []
  );
  const directChangeCount = directCreated.length + directModified.length + directDeleted.length;
  const changedFileCount = directChangeCount > 0 ? directChangeCount : changedFiles.length;
  const primaryFiles = directCreated.length
    ? directCreated
    : (directModified.length ? directModified : (directDeleted.length ? directDeleted : changedFiles));
  const diffArtifacts = _normalizeRunEffectItems(report?.file_effects?.runtime_generated || [])
    .filter((item) => ['diff.patch', 'workspace-diff.json', 'git-diff.patch'].includes(item.path));
  const commandActivity = _commandActivityLabel(commandSummary);
  const terminalCommands = Number(commandSummary?.attempted || 0);
  const fileWritesOrPatches = directChangeCount;
  const statusKey = String(metadata?.status || metadata?.codex_run_status || report?.outcome?.classification || metadata?.task_status || payload?.status || 'running').toLowerCase();
  if (projection) {
    const fileSummary = projection.file_summary || {};
    return {
      statusKey: projection.status?.key || statusKey,
      statusLabel: projection.status?.label || runStatusLabel(statusKey),
      statusTone: projection.status?.tone || runStatusTone(statusKey),
      headline: projection.headline || '',
      detail: projection.detail || '',
      commandActivity: projection.activity || commandActivity,
      activitySummary: {
        shell_commands: terminalCommands,
        patches_or_writes: fileWritesOrPatches,
        total_file_effects: directChangeCount,
      },
      fileSummary: {
        created_count: Number(fileSummary.created_count || directCreated.length),
        modified_count: Number(fileSummary.modified_count || directModified.length),
        deleted_count: Number(fileSummary.deleted_count || directDeleted.length),
        changed_count: Number(fileSummary.changed_count || changedFileCount),
        primary_files: Array.isArray(fileSummary.primary_files) ? fileSummary.primary_files : primaryFiles.map((item) => item.path),
      },
      fileEffects: {
        created: directCreated,
        modified: directModified,
        deleted: directDeleted,
      },
      changedFiles,
      diffAvailable: !!(projection.actions?.open_diff || diffArtifacts.length > 0 || directChangeCount > 0),
      diffArtifacts,
      actions: projection.actions || {
        open_file: primaryFiles.length > 0,
        open_diff: diffArtifacts.length > 0 || directChangeCount > 0,
        open_transcript: true,
        open_cockpit: true,
      },
    };
  }
  return {
    statusKey,
    statusLabel: runStatusLabel(statusKey),
    statusTone: runStatusTone(statusKey),
    headline: primaryFiles.length === 1
      ? `${directCreated.length ? 'Created' : directModified.length ? 'Modified' : directDeleted.length ? 'Deleted' : 'Changed'} ${primaryFiles[0].path}`
      : (changedFileCount > 0 ? `${_countLabel(changedFileCount, 'file')} changed` : runStatusLabel(statusKey)),
    detail: directChangeCount > 0
      ? `${_countLabel(changedFileCount, 'file')} changed · ${commandActivity}`
      : commandActivity,
    commandActivity,
    activitySummary: {
      shell_commands: terminalCommands,
      patches_or_writes: fileWritesOrPatches,
      total_file_effects: directChangeCount,
    },
    fileSummary: {
      created_count: directCreated.length,
      modified_count: directModified.length,
      deleted_count: directDeleted.length,
      changed_count: changedFileCount,
      primary_files: primaryFiles.map((item) => item.path),
    },
    fileEffects: {
      created: directCreated,
      modified: directModified,
      deleted: directDeleted,
    },
    changedFiles,
    diffAvailable: diffArtifacts.length > 0 || directChangeCount > 0,
    diffArtifacts,
    actions: {
      open_file: primaryFiles.length > 0,
      open_diff: diffArtifacts.length > 0 || directChangeCount > 0,
      open_transcript: true,
      open_cockpit: true,
    },
  };
}

export function buildRunPresentation(facts = {}) {
  const primaryFiles = Array.isArray(facts?.fileSummary?.primary_files) ? facts.fileSummary.primary_files : [];
  const createdCount = Number(facts?.fileSummary?.created_count || 0);
  const modifiedCount = Number(facts?.fileSummary?.modified_count || 0);
  const deletedCount = Number(facts?.fileSummary?.deleted_count || 0);
  const changedCount = Number(facts?.fileSummary?.changed_count || 0);
  const directEffects = [];
  if (createdCount) {
    directEffects.push(createdCount === 1
      ? `+ ${primaryFiles[0] || 'created file'}`
      : `+ ${createdCount} files created`);
  }
  if (modifiedCount) directEffects.push(modifiedCount === 1 ? '+ 1 file modified' : `+ ${modifiedCount} files modified`);
  if (deletedCount) directEffects.push(deletedCount === 1 ? '- 1 file deleted' : `- ${deletedCount} files deleted`);
  const directEffectsLabel = directEffects.length
    ? directEffects.join(' · ')
    : 'No direct file changes';
  const patchCount = Number(facts?.activitySummary?.patches_or_writes || 0);
  const patchLabel = _countLabel(patchCount, 'file write / patch', 'file writes / patches');
  const activityLabel = facts?.activitySummary?.shell_commands === 0
    ? (patchCount > 0 ? `${patchLabel} · No terminal commands used` : 'No direct file changes · No terminal commands used')
    : (patchCount > 0
      ? `${patchLabel} · ${facts?.commandActivity || _commandActivityLabel({ attempted: facts?.activitySummary?.shell_commands || 0 })}`
      : facts?.commandActivity || _commandActivityLabel({ attempted: facts?.activitySummary?.shell_commands || 0 }));
  const createdOnly = createdCount === 1 && modifiedCount === 0 && deletedCount === 0;
  return {
    status: {
      key: facts?.statusKey || 'running',
      label: facts?.statusLabel || runStatusLabel(facts?.statusKey || 'running'),
      tone: facts?.statusTone || runStatusTone(facts?.statusKey || 'running'),
    },
    headline: facts?.headline || (primaryFiles.length ? `Changed ${primaryFiles[0]}` : runStatusLabel(facts?.statusKey || 'running')),
    detail: createdOnly
      ? `1 file created · ${facts?.activitySummary?.shell_commands === 0 ? 'No terminal commands used' : facts?.commandActivity || _commandActivityLabel({ attempted: facts?.activitySummary?.shell_commands || 0 })}`
      : (directEffects.length ? `${directEffectsLabel} · ${activityLabel}` : activityLabel),
    directEffects: directEffectsLabel,
    activity: activityLabel,
    fileSummary: {
      created_count: createdCount,
      modified_count: modifiedCount,
      deleted_count: deletedCount,
      changed_count: changedCount,
      primary_files: primaryFiles,
    },
    actions: facts?.actions || {},
    evidenceBasis: facts?.diffAvailable
      ? 'Workspace snapshot + diff.patch'
      : 'Workspace snapshot',
    technicalEvidence: {
      commandActivity: facts?.commandActivity || '',
      activitySummary: facts?.activitySummary || {},
      fileEffects: facts?.fileEffects || {},
      diffAvailable: !!facts?.diffAvailable,
      diffArtifacts: facts?.diffArtifacts || [],
      changedFiles: facts?.changedFiles || [],
    },
  };
}

export function runStatusLabel(status) {
  const value = String(status || '').toLowerCase();
  switch (value) {
    case 'success_read_only':
      return 'Read-only success';
    case 'success_changed':
      return 'Changes completed';
    case 'partial_success':
      return 'Completed with limitations';
    case 'blocked_on_approval':
      return 'Awaiting approval';
    case 'parser_degraded':
      return 'Completed, evidence parsing limited';
    case 'success':
      return 'success';
    case 'ready_for_review':
      return 'ready for review';
    case 'running':
      return 'running';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'timeout':
      return 'timed out';
    case 'login_required':
      return 'login required';
    case 'blocked_sandbox':
      return 'Blocked sandbox';
    case 'blocked_environment':
      return 'Blocked environment';
    case 'blocked_permissions':
      return 'Blocked permissions';
    case 'failed_codex':
      return 'Run failed';
    case 'failed_timeout':
      return 'timed out';
    case 'failed_schema':
      return 'schema failed';
    case 'no_changes':
      return 'Read-only success';
    default:
      return value.replace(/_/g, ' ') || 'unknown';
  }
}

export function runStatusTone(status) {
  const value = String(status || '').toLowerCase();
  if (value.startsWith('blocked_') || value === 'failed' || value.startsWith('failed_') || value === 'timeout') {
    return 'default';
  }
  if (value === 'completed' || value === 'success' || value === 'success_read_only' || value === 'success_changed' || value === 'ready_for_review') {
    return 'clean';
  }
  if (value === 'running' || value === 'created') {
    return 'muted';
  }
  if (value === 'partial' || value === 'partial_success' || value === 'no_changes' || value === 'parser_degraded') {
    return 'muted';
  }
  return 'default';
}

export function statusPill(label, { tone = 'default', title = '' } = {}) {
  return `<span class="project-pill project-pill-${esc(tone)}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</span>`;
}

export function actionBar(buttons = []) {
  return `
    <div class="project-action-bar">
      ${buttons.map((button) => {
        if (!button) return '';
        const hasIcon = !!(button.iconName || button.icon);
        const iconMarkup = button.icon || (hasIcon ? icon(button.iconName, { size: button.iconSize || 14 }) : '');
        const labelMarkup = button.label ? `<span class="project-action-label">${esc(button.label)}</span>` : '';
        const attrs = [
          `type="${esc(button.type || 'button')}"`,
          button.id ? `id="${esc(button.id)}"` : '',
          button.className ? `class="${esc(button.className)}${hasIcon ? ' project-action-button' : ''}"` : `class="memory-toolbar-btn${hasIcon ? ' project-action-button' : ''}"`,
          button.label ? '' : `aria-label="${esc(button.ariaLabel || button.title || 'Action')}"`,
          button.disabled ? 'disabled' : '',
          button.title ? `title="${esc(button.title)}"` : '',
        ].filter(Boolean).join(' ');
        return `<button ${attrs}>${iconMarkup}${labelMarkup}</button>`;
      }).join('')}
    </div>
  `;
}

export function customSelect({ id, label, value = '', options = [], help = '', ariaLabel = '', disabled = false } = {}) {
  return `
    <label class="project-select-field" for="${esc(id)}">
      <span class="project-field-label">${esc(label)}</span>
      <div class="project-select-wrap">
        <select id="${esc(id)}" ${ariaLabel ? `aria-label="${esc(ariaLabel)}"` : ''} ${disabled ? 'disabled' : ''}>
          ${options.map((option) => {
            const optionValue = typeof option === 'object' ? option.value : option;
            const optionLabel = typeof option === 'object' ? option.label : option;
            const selected = String(optionValue) === String(value) ? ' selected' : '';
            return `<option value="${esc(optionValue)}"${selected}>${esc(optionLabel)}</option>`;
          }).join('')}
        </select>
      </div>
      ${help ? `<div class="project-source-help">${esc(help)}</div>` : ''}
    </label>
  `;
}

export function brainFilePicker({ groups = [], selected = '', onActionLabel = 'Open file' } = {}) {
  return `
    <aside class="project-brain-sidebar">
      ${groups.map((group) => `
        <details class="project-brain-group" ${group.open === false ? '' : 'open'}>
          <summary class="project-brain-group-title">${esc(group.title)}</summary>
          <div class="project-brain-file-list">
            ${(group.items || []).length
              ? group.items.map((item) => `
                <button type="button" class="project-brain-file-btn${item.name === selected ? ' active' : ''}" data-brain-file="${esc(item.name)}">
                  <span>${esc(item.name)}</span>
                  ${item.readOnly ? statusPill('RO', { tone: 'muted', title: 'Read-only file' }) : ''}
                </button>
              `).join('')
              : `<div class="project-empty project-empty-inline">${esc(group.empty || 'No items yet.')}</div>`
            }
          </div>
        </details>
      `).join('')}
    </aside>
  `;
}

export function projectCard(project, { active = false, badges = [] } = {}) {
  const title = project.name || project.id;
  return `
    <button type="button" class="project-card${active ? ' active' : ''}" data-project-id="${esc(project.id)}" title="${esc(active ? `Active project: ${title}` : `Open ${title}`)}" aria-pressed="${active ? 'true' : 'false'}">
      <div class="project-card-top">
        <strong>${esc(title)}</strong>
        ${statusPill((project.preferred_mode || 'hobby').toUpperCase(), { tone: 'mode' })}
      </div>
      ${project.workspace_label ? `<div class="project-card-path">${esc(project.workspace_label)}</div>` : ''}
      <div class="project-card-meta project-card-badges">
        <span>${esc(project.source_label || project.source_type || 'mounted_folder')}</span>
        ${active ? statusPill('Active', { tone: 'clean' }) : ''}
        ${(badges || []).map((badge) => `<span>${esc(badge)}</span>`).join('')}
      </div>
    </button>
  `;
}

export function runCard(run, { active = false } = {}) {
  const semanticStatus = run.run_report?.outcome?.classification || run.validation?.semantic_classification || run.validation?.task_status || run.status;
  const statusClass = runStatusTone(semanticStatus);
  const validationStatus = runValidationLabel(run, run.validation || {});
  const title = run.task_title || run.task_id || run.action || run.id;
  return `
    <article class="project-run-item${active ? ' active' : ''}">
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
    </article>
  `;
}

export function evidenceButton(label, attrs = {}) {
  const parts = [
    'type="button"',
    `class="${esc(attrs.className || 'memory-toolbar-btn')}"`,
    attrs.id ? `id="${esc(attrs.id)}"` : '',
    attrs.title ? `title="${esc(attrs.title)}"` : '',
    attrs.label ? `aria-label="${esc(attrs.label)}"` : '',
    attrs.dataset ? Object.entries(attrs.dataset).map(([key, value]) => `data-${esc(key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`))}="${esc(value)}"`).join(' ') : '',
  ].filter(Boolean).join(' ');
  return `<button ${parts}>${esc(label)}</button>`;
}

export function confirmDialog(message, { confirmText = 'Confirm', cancelText = 'Cancel', danger = false } = {}) {
  return uiModule.styledConfirm(message, { confirmText, cancelText, danger });
}

export default {
  emptyState,
  runStatusLabel,
  runStatusTone,
  statusPill,
  actionBar,
  customSelect,
  brainFilePicker,
  projectCard,
  runCard,
  evidenceButton,
  confirmDialog,
};
