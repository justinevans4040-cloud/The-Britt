import test from 'node:test';
import assert from 'node:assert/strict';
import { createUbuntuToolHandlers, quoteBash } from '../src/ubuntuTools.js';

test('remote paths and content are shell-quoted without command injection', () => {
  assert.equal(quoteBash("a'b; rm -rf /"), "'a'\"'\"'b; rm -rf /'");
});

test('Ubuntu file handlers construct concrete SSH operations', async () => {
  const commands = [];
  const execute = async ({ host, command }) => { commands.push({ host, command }); return { ok: true, host, command, stdout: 'ok', stderr: '' }; };
  const tools = createUbuntuToolHandlers({ execute });
  await tools.ubuntu_write_file({ host: 'ichabodcrane', path: '/tmp/a b.txt', content: 'hello' });
  await tools.ubuntu_read_file({ host: 'ichabodcrane', path: '/tmp/a b.txt' });
  assert.match(commands[0].command, /base64 -d/);
  assert.match(commands[0].command, /'\/tmp\/a b\.txt'/);
  assert.match(commands[1].command, /cat -- '\/tmp\/a b\.txt'/);
});

test('Ubuntu scheduler handlers use the user crontab and return evidence', async () => {
  const commands = [];
  const execute = async input => { commands.push(input.command); return { ok: true, stdout: '', stderr: '' }; };
  const tools = createUbuntuToolHandlers({ execute });
  await tools.ubuntu_scheduler_list({ host: 'ichabodcrane' });
  await tools.ubuntu_scheduler_create({ host: 'ichabodcrane', name: 'proof', schedule: '0 * * * *', command: 'date' });
  assert.match(commands[0], /crontab -l/);
  assert.match(commands[1], /crontab -/);
  assert.match(commands[1], /THE_BRITT:proof/);
});

test('Ubuntu desktop handlers fail honestly when no graphical session exists', async () => {
  const execute = async input => ({ ok: false, host: input.host, command: input.command, stderr: 'DISPLAY is not set', error: 'no graphical session' });
  const result = await createUbuntuToolHandlers({ execute }).ubuntu_screenshot({ host: 'ichabodcrane', path: '/tmp/s.png' });
  assert.equal(result.ok, false);
  assert.match(result.error, /graphical session/);
});
