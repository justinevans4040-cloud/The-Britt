import test from 'node:test';
import assert from 'node:assert/strict';
import { executeSchedule } from '../src/automation.js';

test('scheduled command execution returns real stdout evidence', async () => {
  const result = await executeSchedule({ id: 'one', name: 'proof', command: 'Get-Date' }, { exec: async command => ({ stdout: `ran ${command}`, stderr: '' }) });
  assert.equal(result.ok, true);
  assert.equal(result.stdout, 'ran Get-Date');
  assert.equal(result.scheduleId, 'one');
});

test('schedule without a command fails instead of claiming it ran', async () => {
  const result = await executeSchedule({ id: 'empty', name: 'empty' }, { exec: async () => ({ stdout: '', stderr: '' }) });
  assert.equal(result.ok, false);
  assert.match(result.error, /command is required/i);
});
