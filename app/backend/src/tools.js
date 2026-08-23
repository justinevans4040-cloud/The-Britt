import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { appendAudit, WORKSPACE_DIR } from './config.js';
import { uploadToDrive, listDriveFiles, searchDriveFiles, downloadFromDrive } from './drive.js';
import { getSchedules, addSchedule, deleteSchedule, runSchedule } from './automation.js';
import { runDiagnostics } from './automation.js';
import { approvalBlockFromDecision, evaluateToolPermission } from './permissions.js';
import { executeUbuntuCommand, executeUbuntuDiskHealth } from './ubuntu.js';
import { UBUNTU_TOOL_HANDLERS } from './ubuntuTools.js';

const execFileAsync = promisify(execFile);

const MAX_READ_BYTES = 1024 * 1024 * 2;
const MAX_WRITE_BYTES = 1024 * 1024 * 25;
const COMMAND_TIMEOUT_MS = 1000 * 60 * 5;

function normalize(inputPath) {
  if (!inputPath || typeof inputPath !== 'string') throw new Error('A valid absolute path is required.');
  return path.resolve(inputPath.replace(/^~(?=$|[\\/])/, process.env.USERPROFILE || process.env.HOME || ''));
}

function isSensitivePath(targetPath) {
  const p = targetPath.toLowerCase();
  const sensitiveBits = [
    '\\windows\\system32',
    '\\windows\\syswow64',
    '\\program files',
    '\\program files (x86)',
    '\\appdata\\local\\microsoft\\credentials',
    '\\appdata\\roaming\\microsoft\\credentials',
    '\\users\\public\\desktop',
    '/etc/',
    '/bin/',
    '/sbin/',
    '/usr/bin/',
    '/usr/sbin/'
  ];
  return sensitiveBits.some(bit => p.includes(bit));
}

function commandNeedsApproval(command) {
  const c = String(command || '').toLowerCase();
  const danger = [
    'remove-item', ' rmdir ', ' del ', ' erase ', 'format ', 'diskpart', 'reg add', 'reg delete',
    'set-executionpolicy unrestricted', 'bcdedit', 'cipher /w', 'takeown', 'icacls', 'net user',
    'new-localuser', 'add-localgroupmember', 'invoke-expression', 'iex ', 'downloadstring',
    'frombase64string', 'credential', 'password', 'secret', 'token', 'cookie', 'ssh', 'sam', 'ntds.dit',
    'disable-windowsdefender', 'set-mppreference', 'schtasks /create', 'new-service'
  ];
  return danger.some(term => c.includes(term));
}

function pathNeedsApproval(targetPath, operation) {
  const p = normalize(targetPath);
  if (isSensitivePath(p)) return true;
  if (operation === 'delete') return true;
  return false;
}

function approvalBlock(reason, toolName, args) {
  return {
    ok: false,
    approvalRequired: true,
    reason,
    toolName,
    args,
    message: `Approval required before running ${toolName}: ${reason}`
  };
}

async function listDir(args) {
  const target = normalize(args.path || WORKSPACE_DIR);
  const entries = fs.readdirSync(target, { withFileTypes: true }).map(entry => ({
    name: entry.name,
    type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other'
  }));
  return { ok: true, path: target, entries };
}

async function readFileTool(args) {
  const target = normalize(args.path);
  const stats = fs.statSync(target);
  if (stats.size > MAX_READ_BYTES) {
    return { ok: false, error: `File is too large to read directly (${stats.size} bytes). Limit is ${MAX_READ_BYTES} bytes.` };
  }
  return { ok: true, path: target, content: fs.readFileSync(target, 'utf8') };
}

async function writeFileTool(args, options = {}) {
  const target = normalize(args.path);
  const content = String(args.content ?? '');
  if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
    return { ok: false, error: `Write is too large. Limit is ${MAX_WRITE_BYTES} bytes.` };
  }
  if (!options.approved && pathNeedsApproval(target, 'write')) {
    return approvalBlock('This write targets a sensitive system location.', 'write_file', args);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  return { ok: true, path: target, bytes: Buffer.byteLength(content, 'utf8') };
}

async function appendFileTool(args, options = {}) {
  const target = normalize(args.path);
  const content = String(args.content ?? '');
  if (!options.approved && pathNeedsApproval(target, 'write')) {
    return approvalBlock('This append targets a sensitive system location.', 'append_file', args);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.appendFileSync(target, content, 'utf8');
  return { ok: true, path: target, bytes: Buffer.byteLength(content, 'utf8') };
}

async function makeDirTool(args, options = {}) {
  const target = normalize(args.path);
  if (!options.approved && pathNeedsApproval(target, 'write')) {
    return approvalBlock('This directory creation targets a sensitive system location.', 'make_dir', args);
  }
  fs.mkdirSync(target, { recursive: true });
  return { ok: true, path: target };
}

async function runPowerShell(args, options = {}) {
  const command = String(args.command || '').trim();
  if (!command) return { ok: false, error: 'No command provided.' };
  if (!options.approved && commandNeedsApproval(command)) {
    return approvalBlock('This command appears destructive, credential-related, persistence-related, or privileged.', 'run_powershell', args);
  }

  const exe = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';
  const psArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command];
  try {
    const { stdout, stderr } = await execFileAsync(exe, psArgs, {
      timeout: COMMAND_TIMEOUT_MS,
      maxBuffer: 1024 * 1024 * 10,
      windowsHide: true
    });
    return { ok: true, command, stdout, stderr };
  } catch (error) {
    return { ok: false, command, stdout: error.stdout || '', stderr: error.stderr || '', error: error.message };
  }
}

async function driveUploadTool(args) {
  return uploadToDrive(args.localPath, args.driveName);
}

async function driveListTool(args) {
  return listDriveFiles(Number(args.pageSize || 10));
}

async function searchFilesTool(args) {
  const root = normalize(args.path || WORKSPACE_DIR);
  const query = String(args.query || '').toLowerCase();
  if (!query) return { ok: false, error: 'query is required.' };
  const maxResults = Math.max(1, Math.min(500, Number(args.maxResults) || 50));
  const matches = [];
  const pending = [root];
  while (pending.length && matches.length < maxResults) {
    const current = pending.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(full);
      if (!entry.isFile()) continue;
      let contentMatch = false;
      try {
        const stats = fs.statSync(full);
        if (stats.size <= MAX_READ_BYTES) contentMatch = fs.readFileSync(full, 'utf8').toLowerCase().includes(query);
      } catch { /* unreadable/binary file */ }
      if (entry.name.toLowerCase().includes(query) || contentMatch) matches.push({ path: full, name: entry.name });
      if (matches.length >= maxResults) break;
    }
  }
  return { ok: true, path: root, query, matches };
}

async function copyFileTool(args) {
  const source = normalize(args.source);
  const destination = normalize(args.destination);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  return { ok: true, source, path: destination };
}

async function moveFileTool(args) {
  const source = normalize(args.source);
  const destination = normalize(args.destination);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.renameSync(source, destination);
  return { ok: true, source, path: destination };
}

async function deleteFileTool(args) {
  const target = normalize(args.path);
  const stats = fs.statSync(target);
  if (!stats.isFile()) return { ok: false, error: 'delete_file only deletes files.' };
  fs.unlinkSync(target);
  return { ok: true, path: target, deleted: true };
}

async function launchAppTool(args) {
  const appPath = String(args.path || '').trim();
  if (!appPath) return { ok: false, error: 'path is required.' };
  const child = execFile(appPath, Array.isArray(args.args) ? args.args.map(String) : [], { windowsHide: false });
  child.unref();
  return { ok: true, path: appPath, pid: child.pid };
}

async function openFolderTool(args) {
  const target = normalize(args.path);
  const child = execFile('explorer.exe', [target], { windowsHide: false });
  child.unref();
  return { ok: true, path: target, pid: child.pid };
}

async function clipboardWriteTool(args) {
  const text = String(args.text ?? '');
  return runPowerShell({ command: `Set-Clipboard -Value ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(text).toString('base64')}')))` }, { approved: true });
}

async function screenshotTool(args) {
  const target = normalize(args.path || path.join(WORKSPACE_DIR, `screenshot-${Date.now()}.png`));
  const escaped = target.replace(/'/g, "''");
  const command = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; $g=[Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save('${escaped}'); $g.Dispose(); $i.Dispose()`;
  const result = await runPowerShell({ command }, { approved: true });
  return result.ok ? { ok: true, path: target } : result;
}

async function systemInfoTool() {
  return { ok: true, hostname: os.hostname(), platform: os.platform(), release: os.release(), architecture: os.arch(), cpuCount: os.cpus().length, totalMemory: os.totalmem(), freeMemory: os.freemem(), uptimeSeconds: os.uptime(), nodeVersion: process.version };
}

async function driveSearchTool(args) { return searchDriveFiles(args.query, args.pageSize); }
async function driveDownloadTool(args) { return downloadFromDrive(args.fileId, args.localPath); }
async function schedulerListTool() { return { ok: true, schedules: getSchedules() }; }
async function schedulerCreateTool(args) { return { ok: true, schedule: addSchedule(args) }; }
async function schedulerRunTool(args) { return runSchedule(args.id); }
async function schedulerDeleteTool(args) { return deleteSchedule(args.id); }

function tool(description, input, handler) { return { description, input, handler }; }

export const TOOL_DEFINITIONS = {
  list_dir: tool('List files and folders in a directory.', '{ "path": "absolute path" }', listDir),
  read_file: tool('Read a UTF-8 text file.', '{ "path": "absolute path" }', readFileTool),
  write_file: tool('Write a UTF-8 text file.', '{ "path": "absolute path", "content": "text" }', writeFileTool),
  append_file: tool('Append text to a UTF-8 text file.', '{ "path": "absolute path", "content": "text" }', appendFileTool),
  make_dir: tool('Create a directory recursively.', '{ "path": "absolute path" }', makeDirTool),
  search_files: tool('Search filenames and text content recursively.', '{ "path": "absolute path", "query": "term", "maxResults": 50 }', searchFilesTool),
  copy_file: tool('Copy one file.', '{ "source": "absolute path", "destination": "absolute path" }', copyFileTool),
  move_file: tool('Move one file.', '{ "source": "absolute path", "destination": "absolute path" }', moveFileTool),
  delete_file: tool('Delete one file after approval.', '{ "path": "absolute path" }', deleteFileTool),
  run_powershell: tool('Run a PowerShell command locally.', '{ "command": "PowerShell command" }', runPowerShell),
  launch_app: tool('Launch a local application.', '{ "path": "application path", "args": [] }', launchAppTool),
  open_folder: tool('Open a folder in Windows Explorer.', '{ "path": "absolute path" }', openFolderTool),
  clipboard_write: tool('Put text on the Windows clipboard.', '{ "text": "text" }', clipboardWriteTool),
  screenshot: tool('Capture the primary screen to PNG.', '{ "path": "optional absolute PNG path" }', screenshotTool),
  system_info: tool('Return local system information.', '{}', systemInfoTool),
  diagnostics: tool('Run backend diagnostics.', '{}', runDiagnostics),
  google_drive_upload: tool('Upload a local file to Google Drive.', '{ "localPath": "absolute path", "driveName": "optional name" }', driveUploadTool),
  google_drive_list: tool('List Google Drive files.', '{ "pageSize": 10 }', driveListTool),
  google_drive_search: tool('Search Google Drive filenames.', '{ "query": "term", "pageSize": 10 }', driveSearchTool),
  google_drive_download: tool('Download a Google Drive file.', '{ "fileId": "id", "localPath": "absolute path" }', driveDownloadTool),
  scheduler_list: tool('List scheduled jobs.', '{}', schedulerListTool),
  scheduler_create: tool('Create a recurring PowerShell job.', '{ "name": "name", "intervalSeconds": 3600, "command": "PowerShell command" }', schedulerCreateTool),
  scheduler_run: tool('Run a scheduled job now.', '{ "id": "job id" }', schedulerRunTool),
  scheduler_delete: tool('Delete a scheduled job.', '{ "id": "job id" }', schedulerDeleteTool),
  ubuntu_exec: tool('Run an allowed command on a configured Ubuntu host over SSH.', '{ "host": "ichabodcrane", "command": "command" }', executeUbuntuCommand),
  ubuntu_disk_health: tool('Collect read-only Ubuntu disk health evidence over SSH.', '{ "host": "ichabodcrane" }', executeUbuntuDiskHealth),
  ubuntu_list_dir: tool('List a directory on Ubuntu.', '{ "host": "ichabodcrane", "path": "/absolute/path" }', UBUNTU_TOOL_HANDLERS.ubuntu_list_dir),
  ubuntu_read_file: tool('Read a text file on Ubuntu.', '{ "host": "ichabodcrane", "path": "/absolute/path" }', UBUNTU_TOOL_HANDLERS.ubuntu_read_file),
  ubuntu_write_file: tool('Write a text file on Ubuntu.', '{ "host": "ichabodcrane", "path": "/absolute/path", "content": "text" }', UBUNTU_TOOL_HANDLERS.ubuntu_write_file),
  ubuntu_append_file: tool('Append text to a file on Ubuntu.', '{ "host": "ichabodcrane", "path": "/absolute/path", "content": "text" }', UBUNTU_TOOL_HANDLERS.ubuntu_append_file),
  ubuntu_make_dir: tool('Create a directory on Ubuntu.', '{ "host": "ichabodcrane", "path": "/absolute/path" }', UBUNTU_TOOL_HANDLERS.ubuntu_make_dir),
  ubuntu_search_files: tool('Search Ubuntu file contents.', '{ "host": "ichabodcrane", "path": "/absolute/path", "query": "term", "maxResults": 50 }', UBUNTU_TOOL_HANDLERS.ubuntu_search_files),
  ubuntu_copy_file: tool('Copy a file on Ubuntu.', '{ "host": "ichabodcrane", "source": "/path", "destination": "/path" }', UBUNTU_TOOL_HANDLERS.ubuntu_copy_file),
  ubuntu_move_file: tool('Move a file on Ubuntu.', '{ "host": "ichabodcrane", "source": "/path", "destination": "/path" }', UBUNTU_TOOL_HANDLERS.ubuntu_move_file),
  ubuntu_delete_file: tool('Delete one Ubuntu file after approval.', '{ "host": "ichabodcrane", "path": "/absolute/path" }', UBUNTU_TOOL_HANDLERS.ubuntu_delete_file),
  ubuntu_upload_file: tool('Upload a Lenovo file to Ubuntu over SCP.', '{ "host": "ichabodcrane", "localPath": "absolute path", "remotePath": "/absolute/path" }', UBUNTU_TOOL_HANDLERS.ubuntu_upload_file),
  ubuntu_download_file: tool('Download an Ubuntu file to Lenovo over SCP.', '{ "host": "ichabodcrane", "remotePath": "/absolute/path", "localPath": "absolute path" }', UBUNTU_TOOL_HANDLERS.ubuntu_download_file),
  ubuntu_launch_app: tool('Launch an application in an active Ubuntu graphical session.', '{ "host": "ichabodcrane", "command": "application command" }', UBUNTU_TOOL_HANDLERS.ubuntu_launch_app),
  ubuntu_clipboard_write: tool('Write text to the active Ubuntu graphical clipboard.', '{ "host": "ichabodcrane", "text": "text" }', UBUNTU_TOOL_HANDLERS.ubuntu_clipboard_write),
  ubuntu_screenshot: tool('Capture the active Ubuntu graphical session.', '{ "host": "ichabodcrane", "path": "/optional/output.png" }', UBUNTU_TOOL_HANDLERS.ubuntu_screenshot),
  ubuntu_system_info: tool('Return Ubuntu system information.', '{ "host": "ichabodcrane" }', UBUNTU_TOOL_HANDLERS.ubuntu_system_info),
  ubuntu_diagnostics: tool('Run Ubuntu system, storage, memory, network, and service diagnostics.', '{ "host": "ichabodcrane" }', UBUNTU_TOOL_HANDLERS.ubuntu_diagnostics),
  ubuntu_scheduler_list: tool('List Ubuntu user cron jobs.', '{ "host": "ichabodcrane" }', UBUNTU_TOOL_HANDLERS.ubuntu_scheduler_list),
  ubuntu_scheduler_create: tool('Create or replace an Ubuntu user cron job.', '{ "host": "ichabodcrane", "name": "name", "schedule": "cron expression", "command": "command" }', UBUNTU_TOOL_HANDLERS.ubuntu_scheduler_create),
  ubuntu_scheduler_run: tool('Run a named Ubuntu user cron job now.', '{ "host": "ichabodcrane", "name": "name" }', UBUNTU_TOOL_HANDLERS.ubuntu_scheduler_run),
  ubuntu_scheduler_delete: tool('Delete a named Ubuntu user cron job.', '{ "host": "ichabodcrane", "name": "name" }', UBUNTU_TOOL_HANDLERS.ubuntu_scheduler_delete)
};

export function describeTools() {
  return Object.entries(TOOL_DEFINITIONS).map(([name, definition]) => `- ${name}: ${definition.input} — ${definition.description}`).join('\n');
}

export async function executeToolCall(toolCall, options = {}) {
  const name = toolCall?.name;
  const args = toolCall?.args || {};
  const tool = TOOL_DEFINITIONS[name];
  if (!tool) return { ok: false, error: `Unknown tool: ${name}` };
  const startedAt = Date.now();
  try {
    const decision = evaluateToolPermission(name, args, options);
    if (!decision.allowed) {
      const blocked = approvalBlockFromDecision(decision, name, args);
      appendAudit({ type: 'tool_approval_required', tool: name, args: redactArgs(args), decision, durationMs: Date.now() - startedAt });
      return blocked;
    }
    const result = await tool.handler(args, options);
    appendAudit({ type: 'tool_call', tool: name, args: redactArgs(args), decision, result: redactResult(result), durationMs: Date.now() - startedAt });
    return result;
  } catch (error) {
    const result = { ok: false, error: error.message, stack: error.stack };
    appendAudit({ type: 'tool_error', tool: name, args: redactArgs(args), result: redactResult(result), durationMs: Date.now() - startedAt });
    return result;
  }
}

export async function executeToolCalls(toolCalls = [], options = {}) {
  const limited = toolCalls.slice(0, 5);
  const results = [];
  for (const call of limited) {
    results.push({ toolCall: call, result: await executeToolCall(call, options) });
  }
  return results;
}

function redactArgs(args) {
  const clone = JSON.parse(JSON.stringify(args || {}));
  for (const key of Object.keys(clone)) {
    if (/password|token|secret|credential|cookie/i.test(key)) clone[key] = '[REDACTED]';
  }
  return clone;
}

function redactResult(result) {
  const clone = JSON.parse(JSON.stringify(result || {}));
  if (typeof clone.content === 'string' && clone.content.length > 4000) clone.content = clone.content.slice(0, 4000) + '\n[TRUNCATED]';
  if (typeof clone.stdout === 'string' && clone.stdout.length > 4000) clone.stdout = clone.stdout.slice(0, 4000) + '\n[TRUNCATED]';
  if (typeof clone.stderr === 'string' && clone.stderr.length > 4000) clone.stderr = clone.stderr.slice(0, 4000) + '\n[TRUNCATED]';
  return clone;
}
