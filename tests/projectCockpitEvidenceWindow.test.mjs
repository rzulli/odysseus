import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('evidence window keeps the current draggable cockpit and validation summary contracts', async () => {
  const projectCockpit = await readFile(new URL('../static/js/projectCockpit.js', import.meta.url), 'utf8');
  const components = await readFile(new URL('../static/js/projectCockpitComponents.js', import.meta.url), 'utf8');
  const indexHtml = await readFile(new URL('../static/index.html', import.meta.url), 'utf8');
  const styleCss = await readFile(new URL('../static/style.css', import.meta.url), 'utf8');

  assert.match(projectCockpit, /import \{ applyRightDock, clearRightDock \} from '\.\/modalSnap\.js';/);
  assert.match(projectCockpit, /function wireDetailWindow\(modalId\)/);
  assert.match(projectCockpit, /maximizeDetailWindow\(modalId\)/);
  assert.match(projectCockpit, /toggleEvidenceDock\(\)/);
  assert.match(projectCockpit, /openProjectRun\(projectId, runId, projectName = null, options = \{\}\)/);
  assert.match(projectCockpit, /const \{ openEvidence = true, focus = '' \} = options \|\| \{\};/);
  assert.match(projectCockpit, /wireDetailWindow\('project-evidence-modal'\);/);
  assert.match(projectCockpit, /project-evidence-intro/);
  assert.match(projectCockpit, /Run outcome/);
  assert.match(projectCockpit, /Validation:/);
  assert.match(projectCockpit, /Validation detail:/);
  assert.match(projectCockpit, /Direct effects/);
  assert.match(projectCockpit, /Evidence basis/);
  assert.match(projectCockpit, /runValidationLabel/);
  assert.match(projectCockpit, /runValidationDetail/);
  assert.match(components, /export function runValidationLabel\(run = \{\}, validation = \{\}\)/);
  assert.match(components, /export function runValidationDetail\(run = \{\}, validation = \{\}\)/);
  assert.match(components, /Demo validation passed/);
  assert.match(components, /Smoke validation script completed successfully\./);
  assert.match(indexHtml, /project-evidence-open-cockpit-btn/);
  assert.match(indexHtml, /project-evidence-dock-btn/);
  assert.match(indexHtml, /project-evidence-maximize-btn/);
  assert.match(styleCss, /\.project-evidence-modal \{/);
  assert.match(styleCss, /\.project-detail-modal-header-actions/);
  assert.match(styleCss, /\.project-evidence-modal \.project-detail-summary,/);
});
