import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import fs from 'node:fs';
import path from 'node:path';
import { AGENT_SCHEMA, buildReflectionChecklist } from './agentPrompt.js';
import { DEFAULT_MODEL, DEFAULT_PORT, ensureDirs, WORKSPACE_DIR, MEMORY_PATH, readJsonSafe, writeJson, appendAudit } from './config.js';
import { chatWithOllama, extractExecutionJson, buildFallbackResponse, ollamaHealth, getModelRoles, saveModelRoles } from './llm.js';
import { executeToolCalls, executeToolCall, TOOL_DEFINITIONS } from './tools.js';
import { connectDrive, driveStatus, listDriveFiles, uploadToDrive, searchDriveFiles, downloadFromDrive } from './drive.js';
import { addMemory, buildMemoryContext, deleteMemory, exportMemoryMarkdown, getPreferences, listMemories, memoryStats, recordEpisode, savePreferences, searchMemories, updateMemory } from './memoryStore.js';
import { getPermissionConfig, setPermissionConfig } from './permissions.js';
import { finalizeExecutionResponse, looksLikeActionRequest, shouldStoreMemoryCandidates } from './execution.js';
import { getSchedules, addSchedule, deleteSchedule, toggleSchedule, checkSystem, startScheduler } from './automation.js';

ensureDirs();

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: '50mb' }));
app.use(morgan('dev'));
app.get('/widgetClient.js', (req, res) => res.sendFile(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, value => value.slice(1))), 'widgetClient.js')));
app.get('/voiceClient.js', (req, res) => res.sendFile(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, value => value.slice(1))), 'voiceClient.js')));

let killSwitch = false;

function requireLive(req, res, next) {
  if (killSwitch) return res.status(423).json({ ok: false, error: 'The Britt kill switch is active. Tool execution is locked.' });
  next();
}

function summarizeToolResults(results) {
  return results.map((item, index) => {
    const name = item.toolCall?.name || 'unknown';
    const result = item.result || {};
    if (result.approvalRequired) return `${index + 1}. ${name}: approval required - ${result.reason}`;
    if (result.ok) return `${index + 1}. ${name}: success ${result.path ? `(${result.path})` : ''}`;
    return `${index + 1}. ${name}: failed - ${result.error || result.message || 'unknown error'}`;
  }).join('\n');
}

app.get('/health', async (req, res) => {
  const ollama = await ollamaHealth();
  res.json({
    ok: true,
    name: 'The Britt Backend',
    version: AGENT_SCHEMA.version,
    workspace: WORKSPACE_DIR,
    defaultModel: DEFAULT_MODEL,
    killSwitch,
    ollama,
    drive: driveStatus(),
    tools: Object.keys(TOOL_DEFINITIONS)
  });
});

app.get('/schema', (req, res) => {
  res.json({ ok: true, schema: AGENT_SCHEMA, reflectionChecklist: buildReflectionChecklist() });
});

app.get('/permissions', (req, res) => {
  res.json({ ok: true, permissions: getPermissionConfig() });
});

app.post('/permissions', requireLive, (req, res) => {
  res.json({ ok: true, permissions: setPermissionConfig(req.body || {}) });
});

app.get('/models/roles', (req, res) => {
  res.json({ ok: true, roles: getModelRoles() });
});

app.post('/models/roles', requireLive, (req, res) => {
  res.json({ ok: true, roles: saveModelRoles(req.body || {}) });
});

app.get('/memory', (req, res) => {
  const type = req.query.type ? String(req.query.type) : undefined;
  res.json({ ok: true, stats: memoryStats(), entries: listMemories({ type, limit: Number(req.query.limit || 100) }) });
});

app.post('/memory', (req, res) => {
  try {
    const memory = addMemory(req.body || {});
    res.json({ ok: true, memory, stats: memoryStats() });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.post('/memory/search', (req, res) => {
  res.json({ ok: true, results: searchMemories(req.body || {}) });
});

app.post('/memory/context', (req, res) => {
  const prompt = String(req.body?.prompt || '');
  res.json({ ok: true, ...buildMemoryContext(prompt, Number(req.body?.limit || 8)) });
});

app.patch('/memory/:id', (req, res) => {
  try {
    res.json({ ok: true, memory: updateMemory(req.params.id, req.body || {}) });
  } catch (error) {
    res.status(404).json({ ok: false, error: error.message });
  }
});

app.delete('/memory/:id', requireLive, (req, res) => {
  try {
    res.json(deleteMemory(req.params.id));
  } catch (error) {
    res.status(404).json({ ok: false, error: error.message });
  }
});

app.get('/memory/preferences', (req, res) => {
  res.json({ ok: true, preferences: getPreferences() });
});

app.post('/memory/preferences', (req, res) => {
  res.json({ ok: true, preferences: savePreferences(req.body || {}) });
});

app.post('/memory/export', (req, res) => {
  res.json(exportMemoryMarkdown());
});

app.post('/kill-switch', (req, res) => {
  killSwitch = Boolean(req.body?.enabled);
  appendAudit({ type: 'kill_switch', enabled: killSwitch });
  res.json({ ok: true, killSwitch });
});

app.post('/chat', async (req, res) => {
  const { prompt, history = [], model = '', role = 'chat', autoExecute = true, approved = false } = req.body || {};
  if (!prompt || typeof prompt !== 'string') return res.status(400).json({ ok: false, error: 'prompt is required.' });

  const { memories, contextText } = buildMemoryContext(prompt, 8);
  const preferences = getPreferences();
  const messages = [
    ...history.slice(-20).map(msg => ({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: String(msg.content || '') })),
    { role: 'user', content: prompt }
  ];

  let raw = '';
  let selectedModel = model || DEFAULT_MODEL;
  try {
    const llmResult = await chatWithOllama({ messages, model, role, memoryContext: contextText, preferences, prompt });
    raw = llmResult.text;
    selectedModel = llmResult.model;
  } catch (error) {
    recordEpisode({ userPrompt: prompt, assistant: buildFallbackResponse(error), toolResults: [], mode: 'fallback', model: selectedModel });
    return res.json({ ok: true, mode: 'fallback', assistant: buildFallbackResponse(error), toolResults: [], memories });
  }

  const parsed = extractExecutionJson(raw);
  const toolCalls = Array.isArray(parsed?.tool_calls) ? parsed.tool_calls : [];
  const assistantMessage = parsed?.assistant_message || raw;
  const memoryCandidates = Array.isArray(parsed?.memory_candidates) ? parsed.memory_candidates : [];
  const storedMemories = [];
  if (shouldStoreMemoryCandidates(prompt)) for (const candidate of memoryCandidates.slice(0, 5)) {
    try { storedMemories.push(addMemory({ ...candidate, source: 'explicit_model_candidate' })); } catch { /* ignore malformed memory candidates */ }
  }

  if (!autoExecute) {
    recordEpisode({ userPrompt: prompt, assistant: assistantMessage, toolResults: [], mode: 'chat', model: selectedModel });
    return res.json({ ok: true, mode: 'chat', assistant: assistantMessage, raw, toolCalls, memories, storedMemories, model: selectedModel, planSummary: parsed?.plan_summary || '' });
  }

  if (killSwitch) {
    return res.status(423).json({ ok: false, assistant: 'The kill switch is active. I will not execute tools until you unlock it.', toolCalls, memories, storedMemories });
  }

  const execution = await finalizeExecutionResponse({
    assistantMessage,
    toolCalls,
    actionRequested: looksLikeActionRequest(prompt),
    execute: toolCall => executeToolCall(toolCall, { approved })
  });
  const { toolResults, needsApproval, pendingApprovalCalls } = execution;
  let final = execution.assistant;
  if (needsApproval) final += '\n\nReview the exact pending action and approve it only if intended.';

  recordEpisode({ userPrompt: prompt, assistant: final, toolResults, mode: 'executed', model: selectedModel });
  return res.json({ ok: true, mode: execution.mode, assistant: final, raw, toolCalls, toolResults, pendingApprovalCalls, needsApproval, memories, storedMemories, model: selectedModel, planSummary: parsed?.plan_summary || '' });
});

app.post('/tools/execute', requireLive, async (req, res) => {
  const { toolCall, approved = false } = req.body || {};
  const result = await executeToolCall(toolCall, { approved });
  res.json({ ok: result.ok !== false, result });
});

app.post('/tools/execute-batch', requireLive, async (req, res) => {
  const { toolCalls = [], approved = false, fromAutomation = false } = req.body || {};
  if (!Array.isArray(toolCalls)) return res.status(400).json({ ok: false, error: 'toolCalls must be an array.' });
  const toolResults = await executeToolCalls(toolCalls, { approved, fromAutomation });
  const summary = summarizeToolResults(toolResults);
  recordEpisode({ userPrompt: '[manual tool batch]', assistant: summary, toolResults, mode: 'tool_batch', model: 'none' });
  res.json({ ok: true, assistant: `Execution results:\n${summary}`, toolResults, needsApproval: toolResults.some(item => item.result?.approvalRequired) });
});

app.get('/drive/status', (req, res) => {
  res.json({ ok: true, drive: driveStatus() });
});

app.get('/drive/search', async (req, res) => {
  try {
    const result = await searchDriveFiles(req.query.q, req.query.limit);
    res.json(result);
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.post('/drive/download', requireLive, async (req, res) => {
  try {
    const result = await downloadFromDrive(req.body.fileId, req.body.localPath);
    res.json(result);
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.get('/automation/schedules', (req, res) => {
  res.json({ ok: true, schedules: getSchedules() });
});

app.post('/automation/schedules', requireLive, (req, res) => {
  res.json({ ok: true, schedule: addSchedule(req.body) });
});

app.delete('/automation/schedules/:id', requireLive, (req, res) => {
  res.json(deleteSchedule(req.params.id));
});

app.post('/automation/schedules/:id/toggle', requireLive, (req, res) => {
  res.json({ ok: true, schedule: toggleSchedule(req.params.id, req.body.enabled) });
});

app.get('/system/check', async (req, res) => {
  res.json(await checkSystem());
});

app.post('/drive/connect', requireLive, async (req, res) => {
  try {
    res.json(await connectDrive());
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message, drive: driveStatus() });
  }
});

app.get('/drive/list', requireLive, async (req, res) => {
  try {
    res.json(await listDriveFiles(Number(req.query.pageSize || 10)));
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message, drive: driveStatus() });
  }
});

app.post('/drive/upload', requireLive, async (req, res) => {
  try {
    const { localPath, driveName } = req.body || {};
    res.json(await uploadToDrive(localPath, driveName));
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message, drive: driveStatus() });
  }
});

app.post('/workspace/bootstrap', requireLive, async (req, res) => {
  const starter = String(req.body?.name || 'the-britt-project').replace(/[^a-z0-9_.-]/gi, '-');
  const projectDir = path.join(WORKSPACE_DIR, starter);
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, 'README.md'), `# ${starter}\n\nCreated by The Britt at ${new Date().toISOString()}.\n`, 'utf8');
  res.json({ ok: true, projectDir });
});

app.use((error, req, res, next) => {
  appendAudit({ type: 'server_error', error: error.message, stack: error.stack });
  res.status(500).json({ ok: false, error: error.message });
});

app.listen(DEFAULT_PORT, () => {
  console.log(`The Britt Backend running on http://127.0.0.1:${DEFAULT_PORT}`);
  console.log(`Workspace: ${WORKSPACE_DIR}`);
  startScheduler(async (task) => {
    console.log(`[Scheduler] Running task: ${task.name}`);
    appendAudit({ type: 'task_execution', name: task.name, status: 'triggered' });
  });
});
