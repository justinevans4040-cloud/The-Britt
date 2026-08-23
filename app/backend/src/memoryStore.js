import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, LOG_DIR, readJsonSafe, writeJson, appendAudit } from './config.js';

export const MEMORY_DIR = path.join(DATA_DIR, 'memory');
export const MEMORY_JSONL_PATH = path.join(MEMORY_DIR, 'memory.jsonl');
export const MEMORY_EXPORT_PATH = path.join(MEMORY_DIR, 'MEMORY.md');
export const PREFERENCES_PATH = path.join(MEMORY_DIR, 'preferences.json');
export const PROCEDURES_DIR = path.join(MEMORY_DIR, 'procedures');
export const SESSION_LOG_PATH = path.join(LOG_DIR, 'sessions.jsonl');

const VALID_TYPES = new Set(['semantic', 'episodic', 'procedural', 'preference', 'project', 'automation']);
const MAX_MEMORY_TEXT = 12000;

export function ensureMemoryStore() {
  for (const dir of [MEMORY_DIR, PROCEDURES_DIR, LOG_DIR]) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(MEMORY_JSONL_PATH)) fs.writeFileSync(MEMORY_JSONL_PATH, '', 'utf8');
  if (!fs.existsSync(PREFERENCES_PATH)) {
    writeJson(PREFERENCES_PATH, {
      createdAt: new Date().toISOString(),
      profile: 'ask_first',
      preferredName: 'Operator',
      style: {
        direct: true,
        noTheater: true,
        preferAutomation: true,
        freeOpenSourceFirst: true
      },
      trustedFolders: []
    });
  }
}

function stableId(prefix = 'mem') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function sanitizeText(value) {
  return String(value ?? '').slice(0, MAX_MEMORY_TEXT);
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.map(tag => String(tag).trim().toLowerCase()).filter(Boolean))].slice(0, 20);
}

function normalizeMemory(input = {}) {
  const now = new Date().toISOString();
  const type = VALID_TYPES.has(input.type) ? input.type : 'semantic';
  const content = sanitizeText(input.content || input.text || input.value || '');
  if (!content.trim()) throw new Error('Memory content is required.');
  return {
    id: input.id || stableId(type.slice(0, 4)),
    type,
    title: sanitizeText(input.title || summarizeTitle(content)),
    content,
    tags: normalizeTags(input.tags),
    source: sanitizeText(input.source || 'manual'),
    importance: Math.max(1, Math.min(5, Number(input.importance || 3))),
    createdAt: input.createdAt || now,
    updatedAt: now,
    lastAccessedAt: input.lastAccessedAt || null,
    metadata: typeof input.metadata === 'object' && input.metadata ? input.metadata : {}
  };
}

function summarizeTitle(content) {
  const first = String(content).replace(/\s+/g, ' ').trim().slice(0, 80);
  return first || 'Untitled memory';
}

function readJsonLines(filePath) {
  ensureMemoryStore();
  if (!fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter(line => line.trim())
    .map(line => {
      try { return JSON.parse(line); } catch { return null; }
    })
    .filter(Boolean);
}

function writeJsonLines(filePath, entries) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, entries.map(entry => JSON.stringify(entry)).join('\n') + (entries.length ? '\n' : ''), 'utf8');
}

export function listMemories({ type, limit = 100, offset = 0 } = {}) {
  const entries = readJsonLines(MEMORY_JSONL_PATH)
    .filter(entry => !type || entry.type === type)
    .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
  return entries.slice(Number(offset) || 0, (Number(offset) || 0) + Math.min(500, Number(limit) || 100));
}

export function addMemory(input = {}) {
  ensureMemoryStore();
  const memory = normalizeMemory(input);
  fs.appendFileSync(MEMORY_JSONL_PATH, JSON.stringify(memory) + '\n', 'utf8');
  if (memory.type === 'preference') upsertPreference(memory.title, memory.content, memory.metadata);
  appendAudit({ type: 'memory_add', memoryType: memory.type, id: memory.id, title: memory.title });
  return memory;
}

export function updateMemory(id, patch = {}) {
  const entries = readJsonLines(MEMORY_JSONL_PATH);
  const index = entries.findIndex(entry => entry.id === id);
  if (index < 0) throw new Error(`Memory not found: ${id}`);
  entries[index] = normalizeMemory({ ...entries[index], ...patch, id, createdAt: entries[index].createdAt });
  writeJsonLines(MEMORY_JSONL_PATH, entries);
  appendAudit({ type: 'memory_update', id });
  return entries[index];
}

export function deleteMemory(id) {
  const entries = readJsonLines(MEMORY_JSONL_PATH);
  const kept = entries.filter(entry => entry.id !== id);
  if (kept.length === entries.length) throw new Error(`Memory not found: ${id}`);
  writeJsonLines(MEMORY_JSONL_PATH, kept);
  appendAudit({ type: 'memory_delete', id });
  return { ok: true, id };
}

export function searchMemories({ query = '', types = [], tags = [], limit = 12 } = {}) {
  const q = String(query || '').toLowerCase().trim();
  const wantedTypes = Array.isArray(types) ? new Set(types.filter(Boolean)) : new Set();
  const wantedTags = normalizeTags(tags);
  const now = Date.now();
  const words = q.split(/\s+/).filter(Boolean);

  return readJsonLines(MEMORY_JSONL_PATH)
    .filter(entry => !wantedTypes.size || wantedTypes.has(entry.type))
    .filter(entry => !wantedTags.length || wantedTags.every(tag => entry.tags?.includes(tag)))
    .map(entry => {
      const haystack = `${entry.title || ''} ${entry.content || ''} ${(entry.tags || []).join(' ')}`.toLowerCase();
      let score = 0;
      if (!q) score += 1;
      if (q && haystack.includes(q)) score += 10;
      for (const word of words) if (haystack.includes(word)) score += 2;
      score += Number(entry.importance || 3);
      const updated = Date.parse(entry.updatedAt || entry.createdAt || '') || now;
      const ageDays = Math.max(0, (now - updated) / 86400000);
      score += Math.max(0, 3 - ageDays / 30);
      return { ...entry, score: Number(score.toFixed(2)) };
    })
    .filter(entry => !q || entry.score > Number(entry.importance || 0))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(50, Number(limit) || 12));
}

export function buildMemoryContext(prompt, limit = 8) {
  const results = searchMemories({ query: prompt, limit });
  if (!results.length) return { memories: [], contextText: '' };
  const contextText = results.map((memory, index) => {
    const compact = String(memory.content || '').replace(/\s+/g, ' ').trim().slice(0, 650);
    return `${index + 1}. [${memory.type}] ${memory.title}: ${compact}`;
  }).join('\n').slice(0, 6000);
  return { memories: results, contextText };
}

export function getPreferences() {
  ensureMemoryStore();
  return readJsonSafe(PREFERENCES_PATH, {});
}

export function savePreferences(preferences = {}) {
  ensureMemoryStore();
  const current = getPreferences();
  const next = {
    ...current,
    ...preferences,
    updatedAt: new Date().toISOString()
  };
  writeJson(PREFERENCES_PATH, next);
  appendAudit({ type: 'preferences_save', keys: Object.keys(preferences) });
  return next;
}

export function upsertPreference(key, value, metadata = {}) {
  const preferences = getPreferences();
  const safeKey = String(key || '').trim() || 'preference';
  preferences.custom = preferences.custom || {};
  preferences.custom[safeKey] = { value, metadata, updatedAt: new Date().toISOString() };
  return savePreferences(preferences);
}

export function recordEpisode({ userPrompt = '', assistant = '', toolResults = [], mode = 'chat', model = '' } = {}) {
  const summary = [
    userPrompt ? `User: ${userPrompt}` : '',
    assistant ? `Assistant: ${assistant}` : '',
    toolResults?.length ? `Tools: ${toolResults.map(item => `${item.toolCall?.name || 'unknown'}=${item.result?.ok === false ? 'failed' : 'ok'}`).join(', ')}` : ''
  ].filter(Boolean).join('\n');
  if (!summary.trim()) return null;
  const memory = addMemory({
    type: 'episodic',
    title: `Session event ${new Date().toLocaleString()}`,
    content: summary,
    source: 'chat_loop',
    tags: ['session', mode, model].filter(Boolean),
    importance: toolResults?.length ? 4 : 2,
    metadata: { mode, model, toolCount: toolResults?.length || 0 }
  });
  fs.appendFileSync(SESSION_LOG_PATH, JSON.stringify({ time: new Date().toISOString(), userPrompt, assistant, toolResults }) + '\n', 'utf8');
  return memory;
}

export function exportMemoryMarkdown() {
  ensureMemoryStore();
  const entries = listMemories({ limit: 10000 });
  const grouped = entries.reduce((acc, entry) => {
    acc[entry.type] = acc[entry.type] || [];
    acc[entry.type].push(entry);
    return acc;
  }, {});
  const parts = ['# The Britt Memory Export', '', `Generated: ${new Date().toISOString()}`, ''];
  for (const type of Object.keys(grouped).sort()) {
    parts.push(`## ${type.charAt(0).toUpperCase()}${type.slice(1)} Memory`, '');
    for (const entry of grouped[type]) {
      parts.push(`### ${entry.title}`, '', `- ID: \`${entry.id}\``, `- Importance: ${entry.importance}`, `- Tags: ${(entry.tags || []).join(', ') || 'none'}`, `- Updated: ${entry.updatedAt}`, '', entry.content, '');
    }
  }
  fs.writeFileSync(MEMORY_EXPORT_PATH, parts.join('\n'), 'utf8');
  return { ok: true, path: MEMORY_EXPORT_PATH, count: entries.length };
}

export function memoryStats() {
  const entries = readJsonLines(MEMORY_JSONL_PATH);
  const byType = entries.reduce((acc, entry) => {
    acc[entry.type] = (acc[entry.type] || 0) + 1;
    return acc;
  }, {});
  return {
    ok: true,
    path: MEMORY_JSONL_PATH,
    exportPath: MEMORY_EXPORT_PATH,
    preferencesPath: PREFERENCES_PATH,
    total: entries.length,
    byType,
    preferences: getPreferences()
  };
}

ensureMemoryStore();
