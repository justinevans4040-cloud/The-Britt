import test from 'node:test';
import assert from 'node:assert/strict';
import { finalizeExecutionResponse, shouldStoreMemoryCandidates } from '../src/execution.js';
import { chooseModelForRequest } from '../src/llm.js';

test('execution response exposes only exact blocked calls for approval replay', async () => {
  const calls = [
    { name: 'system_info', args: {} },
    { name: 'delete_file', args: { path: 'C:/Users/justi/TheBritt/workspace/a.txt' } }
  ];
  const response = await finalizeExecutionResponse({ assistantMessage: 'Doing it.', toolCalls: calls, execute: async call => call.name === 'delete_file'
    ? { ok: false, approvalRequired: true, reason: 'Deletion' }
    : { ok: true, hostname: 'test-host' } });
  assert.equal(response.needsApproval, true);
  assert.deepEqual(response.pendingApprovalCalls, [calls[1]]);
  assert.match(response.assistant, /system_info: success/);
  assert.match(response.assistant, /delete_file: approval required/);
});

test('operational keywords do not silently force the tiny coder model', () => {
  assert.equal(chooseModelForRequest({ role: 'chat', prompt: 'SSH to Ubuntu and run node tests' }), 'llama3.2');
  assert.equal(chooseModelForRequest({ role: 'coder', prompt: 'write a function' }), 'qwen2.5-coder:1.5b');
});

test('malformed action output is reported as not executed', async () => {
  const response = await finalizeExecutionResponse({ assistantMessage: 'Run this yourself', toolCalls: [], actionRequested: true, execute: async () => ({ ok: true }) });
  assert.equal(response.mode, 'not_executed');
  assert.match(response.assistant, /did not produce an executable tool call/i);
});

test('model memory candidates require an explicit operator memory request', () => {
  assert.equal(shouldStoreMemoryCandidates('Use system_info now'), false);
  assert.equal(shouldStoreMemoryCandidates('Remember that I prefer concise reports'), true);
});
