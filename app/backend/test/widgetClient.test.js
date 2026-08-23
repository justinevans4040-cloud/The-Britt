import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChatRequest, buildApprovalRequest, pendingActionLabels } from '../src/widgetClient.js';

test('widget always enables execution for operator requests', () => {
  assert.deepEqual(buildChatRequest('scope', 'check health', []), { prompt: 'scopecheck health', history: [], autoExecute: true, role: 'chat' });
});

test('approval replay contains only exact pending calls', () => {
  const pending = [{ name: 'delete_file', args: { path: 'C:/proof.txt' } }];
  assert.deepEqual(buildApprovalRequest(pending), { toolCalls: pending, approved: true });
  assert.deepEqual(pendingActionLabels(pending), ['delete_file: {"path":"C:/proof.txt"}']);
});
