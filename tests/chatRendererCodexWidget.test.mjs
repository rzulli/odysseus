import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('codex-adjacent chat contracts stay aligned with the current streaming UI', async () => {
  const chatRendererSource = await readFile(new URL('../static/js/chatRenderer.js', import.meta.url), 'utf8');
  const chatSource = await readFile(new URL('../static/js/chat.js', import.meta.url), 'utf8');

  assert.match(chatRendererSource, /\/backend-api\/codex/);
  assert.match(chatRendererSource, /_appendContinuePrompt\(container\)/);
  assert.match(chatSource, /spinnerModule\.create\('Generating response', 'right', 'wave'\)/);
  assert.match(chatSource, /spinnerModule\.create\('Generating response\.\.\.', 'right'\)/);
  assert.match(chatSource, /spinnerModule\.create\('Response streaming in background', 'right'\)/);
  assert.match(chatSource, /resumeStream\(sessionId\)/);
});
