import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TOOL_DEFINITIONS, describeTools, executeToolCall } from '../src/tools.js';
import { buildSystemPrompt } from '../src/agentPrompt.js';

const advertised = [
  'list_dir', 'read_file', 'write_file', 'append_file', 'make_dir', 'search_files',
  'copy_file', 'move_file', 'delete_file', 'run_powershell', 'launch_app', 'open_folder',
  'clipboard_write', 'screenshot', 'system_info', 'diagnostics', 'google_drive_upload',
  'google_drive_list', 'google_drive_search', 'google_drive_download', 'scheduler_list',
  'scheduler_create', 'scheduler_run', 'scheduler_delete', 'ubuntu_exec', 'ubuntu_disk_health'
];

test('every claimed tool has an executable and documented registry entry', () => {
  assert.deepEqual(Object.keys(TOOL_DEFINITIONS).sort(), advertised.sort());
  for (const [name, definition] of Object.entries(TOOL_DEFINITIONS)) {
    assert.equal(typeof definition.handler, 'function', `${name} handler`);
    assert.equal(typeof definition.description, 'string', `${name} description`);
    assert.equal(typeof definition.input, 'string', `${name} input`);
  }
  const prompt = buildSystemPrompt();
  for (const line of describeTools().split('\n')) assert.ok(prompt.includes(line));
});

test('file tools perform real search copy move and delete operations', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'britt-tools-'));
  const source = path.join(root, 'source.txt');
  const copied = path.join(root, 'copied.txt');
  const moved = path.join(root, 'moved.txt');
  fs.writeFileSync(source, 'needle in content');
  const search = await executeToolCall({ name: 'search_files', args: { path: root, query: 'needle' } }, { approved: true });
  assert.equal(search.ok, true);
  assert.equal(search.matches[0].path, source);
  assert.equal((await executeToolCall({ name: 'copy_file', args: { source, destination: copied } }, { approved: true })).ok, true);
  assert.equal((await executeToolCall({ name: 'move_file', args: { source: copied, destination: moved } }, { approved: true })).ok, true);
  assert.equal((await executeToolCall({ name: 'delete_file', args: { path: moved } }, { approved: true })).ok, true);
  assert.equal(fs.existsSync(moved), false);
});
