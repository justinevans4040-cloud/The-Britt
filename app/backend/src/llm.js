import { DEFAULT_MODEL, MODEL_ROLES_PATH, OLLAMA_BASE_URL, readJsonSafe, writeJson } from './config.js';
import { buildSystemPrompt } from './agentPrompt.js';

export async function ollamaHealth() {
  try {
    const response = await fetch(`${OLLAMA_BASE_URL}/api/tags`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return { ok: true, baseUrl: OLLAMA_BASE_URL, models: data.models || [], modelRoles: getModelRoles() };
  } catch (error) {
    return { ok: false, baseUrl: OLLAMA_BASE_URL, error: error.message, modelRoles: getModelRoles() };
  }
}

export function getModelRoles() {
  return readJsonSafe(MODEL_ROLES_PATH, {
    chat: DEFAULT_MODEL,
    planner: DEFAULT_MODEL,
    coder: process.env.THE_BRITT_CODER_MODEL || 'qwen2.5-coder:1.5b',
    memory: DEFAULT_MODEL
  });
}

export function saveModelRoles(roles = {}) {
  const current = getModelRoles();
  const next = {
    chat: roles.chat || current.chat || DEFAULT_MODEL,
    planner: roles.planner || current.planner || DEFAULT_MODEL,
    coder: roles.coder || current.coder || 'qwen2.5-coder:1.5b',
    memory: roles.memory || current.memory || DEFAULT_MODEL,
    updatedAt: new Date().toISOString()
  };
  writeJson(MODEL_ROLES_PATH, next);
  return next;
}

export function chooseModelForRequest({ role = 'chat', prompt = '', explicitModel = '' } = {}) {
  if (explicitModel) return explicitModel;
  const roles = getModelRoles();
  const text = String(prompt || '').toLowerCase();
  if (role === 'coder') return roles.coder || roles.chat || DEFAULT_MODEL;
  if (/plan|architecture|break down|strategy|design/i.test(text)) {
    return roles.planner || roles.chat || DEFAULT_MODEL;
  }
  if (role && roles[role]) return roles[role];
  return roles.chat || DEFAULT_MODEL;
}

export async function chatWithOllama({ messages = [], model = '', role = 'chat', memoryContext = '', preferences = {}, prompt = '' }) {
  const selectedModel = chooseModelForRequest({ role, prompt: prompt || messages.map(m => m.content).join('\n'), explicitModel: model });
  const system = buildSystemPrompt({ memoryContext, preferences, modelRole: role });
  const payload = {
    model: selectedModel,
    stream: false,
    messages: [
      { role: 'system', content: system },
      ...messages
    ],
    options: {
      temperature: role === 'coder' ? 0.15 : 0.2,
      num_ctx: 8192
    }
  };

  const response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Ollama chat failed: HTTP ${response.status} ${body}`);
  }
  const data = await response.json();
  return { text: data.message?.content || '', model: selectedModel, role };
}

export function extractExecutionJson(text) {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try { return JSON.parse(trimmed); } catch { /* continue */ }
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try { return JSON.parse(fenced[1].trim()); } catch { /* continue */ }
  }

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(trimmed.slice(start, end + 1)); } catch { /* continue */ }
  }
  return null;
}

export function buildFallbackResponse(error) {
  return `The local model is not responding yet. The backend is alive, but Ollama returned this problem: ${error.message}. Install/start Ollama and pull a model with: ollama pull llama3.2`;
}
