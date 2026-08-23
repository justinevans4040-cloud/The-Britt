import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SCHEDULER_PATH, appendAudit, readJsonSafe, writeJson } from './config.js';
import { ollamaHealth } from './llm.js';
import { driveStatus } from './drive.js';

const execFileAsync = promisify(execFile);

let schedules = readJsonSafe(SCHEDULER_PATH, []);
let runningTasks = new Map();

export function getSchedules() {
  return schedules;
}

export function addSchedule(task) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const newEntry = {
    id,
    name: task.name || 'Unnamed Task',
    intervalSeconds: Number(task.intervalSeconds) || 3600,
    prompt: task.prompt,
    command: task.command,
    lastRun: null,
    enabled: true,
    created: new Date().toISOString()
  };
  schedules.push(newEntry);
  saveSchedules();
  return newEntry;
}

export function deleteSchedule(id) {
  schedules = schedules.filter(s => s.id !== id);
  saveSchedules();
  return { ok: true };
}

export function toggleSchedule(id, enabled) {
  const s = schedules.find(x => x.id === id);
  if (s) {
    s.enabled = !!enabled;
    saveSchedules();
  }
  return s;
}

export async function executeSchedule(schedule, dependencies = {}) {
  const command = String(schedule?.command || '').trim();
  if (!command) return { ok: false, scheduleId: schedule?.id, error: 'Scheduled command is required.' };
  const run = dependencies.exec || (value => execFileAsync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', value], { timeout: 300000, maxBuffer: 10 * 1024 * 1024, windowsHide: true }));
  try {
    const { stdout = '', stderr = '' } = await run(command);
    return { ok: true, scheduleId: schedule.id, command, stdout, stderr };
  } catch (error) {
    return { ok: false, scheduleId: schedule.id, command, stdout: error.stdout || '', stderr: error.stderr || '', error: error.message };
  }
}

export async function runSchedule(id, dependencies = {}) {
  const schedule = schedules.find(entry => entry.id === id);
  if (!schedule) return { ok: false, error: `Unknown schedule: ${id}` };
  const result = await executeSchedule(schedule, dependencies);
  schedule.lastRun = new Date().toISOString();
  saveSchedules();
  appendAudit({ type: 'schedule_manual_run', taskId: schedule.id, name: schedule.name, ok: result.ok });
  return { ...result, schedule };
}

function saveSchedules() {
  writeJson(SCHEDULER_PATH, schedules);
}

export async function runDiagnostics() {
  const results = {
    timestamp: new Date().toISOString(),
    ollama: await ollamaHealth(),
    drive: driveStatus(),
    memory: fs.existsSync(process.env.THE_BRITT_MEMORY_PATH || './memory.json'),
    nodeVersion: process.version,
    platform: process.platform
  };
  appendAudit({ type: 'diagnostics', results });
  return results;
}

export async function checkSystem() {
  const diag = await runDiagnostics();
  const issues = [];
  if (!diag.ollama.ok) issues.push('Ollama is not responding. Ensure it is running on localhost:11434.');
  if (!diag.drive.credentialsPresent) issues.push('Google Drive credentials.json is missing.');
  return { ok: issues.length === 0, issues, diag };
}

export function startScheduler(onTick) {
  setInterval(async () => {
    const now = Date.now();
    for (const s of schedules) {
      if (!s.enabled) continue;
      const last = s.lastRun ? new Date(s.lastRun).getTime() : 0;
      if (now - last > s.intervalSeconds * 1000) {
        s.lastRun = new Date().toISOString();
        saveSchedules();
        appendAudit({ type: 'schedule_tick', taskId: s.id, name: s.name });
        const result = await runSchedule(s.id);
        if (onTick) onTick(s, result);
      }
    }
  }, 30000); // Check every 30 seconds
}
