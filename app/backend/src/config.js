import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const APP_NAME = 'TheBritt';
export const APP_HOME = process.env.THE_BRITT_HOME || path.join(os.homedir(), 'TheBritt');
export const DATA_DIR = path.join(APP_HOME, 'data');
export const LOG_DIR = path.join(APP_HOME, 'logs');
export const WORKSPACE_DIR = process.env.THE_BRITT_WORKSPACE || path.join(APP_HOME, 'workspace');
export const GOOGLE_DIR = path.join(APP_HOME, 'google');
export const CREDENTIALS_PATH = process.env.GOOGLE_APPLICATION_CREDENTIALS_PATH || path.join(GOOGLE_DIR, 'credentials.json');
export const TOKEN_PATH = path.join(GOOGLE_DIR, 'token.json');
export const MEMORY_PATH = path.join(DATA_DIR, 'memory.json');
export const MEMORY_DIR = path.join(DATA_DIR, 'memory');
export const PERMISSIONS_PATH = path.join(DATA_DIR, 'permissions.json');
export const JOBS_PATH = path.join(DATA_DIR, 'automation_jobs.json');
export const SCHEDULER_PATH = path.join(DATA_DIR, 'schedules.json');
export const MODEL_ROLES_PATH = path.join(DATA_DIR, 'model_roles.json');
export const AUDIT_LOG_PATH = path.join(LOG_DIR, 'audit.jsonl');
export const DEFAULT_PORT = Number(process.env.THE_BRITT_PORT || 8788);
export const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
export const DEFAULT_MODEL = process.env.THE_BRITT_MODEL || 'llama3.2';
export const DEFAULT_CODER_MODEL = process.env.THE_BRITT_CODER_MODEL || 'qwen2.5-coder:1.5b';

export function ensureDirs() {
  for (const dir of [APP_HOME, DATA_DIR, LOG_DIR, WORKSPACE_DIR, GOOGLE_DIR, MEMORY_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(MEMORY_PATH)) {
    fs.writeFileSync(MEMORY_PATH, JSON.stringify({ createdAt: new Date().toISOString(), entries: [] }, null, 2));
  }
  if (!fs.existsSync(PERMISSIONS_PATH)) {
    fs.writeFileSync(PERMISSIONS_PATH, JSON.stringify({ profile: 'owner_operator', trustedFolders: [WORKSPACE_DIR], updatedAt: new Date().toISOString() }, null, 2));
  }
  if (!fs.existsSync(JOBS_PATH)) {
    fs.writeFileSync(JOBS_PATH, JSON.stringify({ jobs: [] }, null, 2));
  }
  if (!fs.existsSync(MODEL_ROLES_PATH)) {
    fs.writeFileSync(MODEL_ROLES_PATH, JSON.stringify({ chat: DEFAULT_MODEL, planner: DEFAULT_MODEL, coder: DEFAULT_CODER_MODEL, memory: DEFAULT_MODEL }, null, 2));
  }
}

export function appendAudit(event) {
  ensureDirs();
  const payload = {
    time: new Date().toISOString(),
    ...event
  };
  fs.appendFileSync(AUDIT_LOG_PATH, JSON.stringify(payload) + '\n');
}

export function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}
