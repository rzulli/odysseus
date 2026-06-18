import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('codex run renderer keeps the current cockpit and reply contracts', async () => {
  const source = await readFile(new URL('../static/js/chatRenderer.js', import.meta.url), 'utf8');
  const chatSource = await readFile(new URL('../static/js/chat.js', import.meta.url), 'utf8');

  assert.match(source, /Generating response/);
  assert.match(source, /Needs your input/);
  assert.match(source, /Reply to Codex/);
  assert.match(source, /Open in Project Cockpit/);
  assert.match(source, /View evidence/);
  assert.match(source, /Open file/);
  assert.match(source, /Open diff/);
  assert.match(source, /Open transcript/);
  assert.match(source, /Technical evidence/);
  assert.match(source, /buildRunFacts/);
  assert.match(source, /buildRunPresentation/);
  assert.match(source, /_codexRunHeadline/);
  assert.match(source, /_codexRunDetail/);
  assert.match(source, /mountCodexRunWidgetExtras/);
  assert.match(source, /setCodexReplyTarget/);
  assert.match(source, /codex-prompt-message/);
  assert.match(chatSource, /kind: isCodexReply \? 'codex_reply' : 'codex_prompt'/);
  assert.match(chatSource, /clearCodexReplyTarget/);
});
