import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateToolPermission } from '../src/permissions.js';

test('owner operator immediately allows routine trusted work', () => {
  assert.equal(evaluateToolPermission('write_file', { path: 'C:/Users/justi/TheBritt/workspace/proof.txt' }).allowed, true);
  assert.equal(evaluateToolPermission('run_powershell', { command: 'Get-Date' }).allowed, true);
  assert.equal(evaluateToolPermission('ubuntu_disk_health', { host: 'ichabodcrane' }).allowed, true);
  assert.equal(evaluateToolPermission('screenshot', { path: 'C:/Users/justi/TheBritt/workspace/proof.png' }).allowed, true);
});

test('owner operator gates only consequential actions', () => {
  for (const [name, args] of [
    ['delete_file', { path: 'C:/Users/justi/TheBritt/workspace/proof.txt' }],
    ['run_powershell', { command: 'Remove-Item proof.txt' }],
    ['google_drive_upload', { localPath: 'C:/Users/justi/TheBritt/workspace/proof.txt' }],
    ['scheduler_create', { name: 'later', command: 'Get-Date' }],
    ['write_file', { path: 'C:/Users/justi/Desktop/proof.txt' }]
  ]) assert.equal(evaluateToolPermission(name, args).requiresApproval, true, name);
  assert.equal(evaluateToolPermission('read_file', { path: 'C:/Users/justi/.ssh/id_ed25519' }).requiresApproval, true);
});
