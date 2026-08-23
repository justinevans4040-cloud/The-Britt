import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUbuntuDiskHealthCommand, executeUbuntuCommand } from '../src/ubuntu.js';

test('Ubuntu disk health is read-only and discovers actual block devices', () => {
  const command = buildUbuntuDiskHealthCommand();
  assert.match(command, /lsblk/);
  assert.match(command, /smartctl/);
  assert.doesNotMatch(command, /fsck|mount|apt|sudo|rm\s/);
});

test('Ubuntu execution rejects hosts outside the allowlist before spawning SSH', async () => {
  let spawned = false;
  const result = await executeUbuntuCommand({ host: 'attacker', command: 'uname -a' }, { exec: async () => { spawned = true; } });
  assert.equal(result.ok, false);
  assert.match(result.error, /not configured/i);
  assert.equal(spawned, false);
});

test('Ubuntu execution returns exact SSH evidence', async () => {
  let invokedArgs = [];
  const result = await executeUbuntuCommand({ host: 'ichabodcrane', command: 'uname -a' }, { exec: async (file, args) => { invokedArgs = args; return { stdout: `${file} ${args.join(' ')}`, stderr: '' }; } });
  assert.equal(result.ok, true);
  assert.equal(result.host, 'ichabodcrane');
  assert.match(result.stdout, /^ssh/);
  assert.ok(invokedArgs.includes('StrictHostKeyChecking=accept-new'));
  assert.ok(invokedArgs.some(value => value.startsWith('UserKnownHostsFile=')));
});

test('Ubuntu SSH failures remain failures with stderr evidence', async () => {
  const result = await executeUbuntuCommand({ host: 'ichabodcrane', command: 'false' }, { exec: async () => { const error = new Error('exit 1'); error.stderr = 'failed'; throw error; } });
  assert.equal(result.ok, false);
  assert.equal(result.stderr, 'failed');
  assert.match(result.error, /exit 1/);
});
