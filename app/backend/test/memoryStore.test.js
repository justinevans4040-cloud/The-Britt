import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMemoryContext } from '../src/memoryStore.js';

test('retrieved memory context stays within the model execution budget', () => {
  const { contextText } = buildMemoryContext('system info execute tool', 8);
  assert.ok(contextText.length <= 6000, `memory context was ${contextText.length} characters`);
});
