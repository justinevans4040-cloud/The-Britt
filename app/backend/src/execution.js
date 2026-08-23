function summarize(toolResults) {
  return toolResults.map((item, index) => {
    const name = item.toolCall?.name || 'unknown';
    const result = item.result || {};
    if (result.approvalRequired) return `${index + 1}. ${name}: approval required - ${result.reason}`;
    if (result.ok) return `${index + 1}. ${name}: success${result.path ? ` (${result.path})` : ''}`;
    return `${index + 1}. ${name}: failed - ${result.error || result.message || 'unknown error'}`;
  }).join('\n');
}

export function looksLikeActionRequest(prompt = '') {
  return /\b(check|run|execute|create|write|append|copy|move|delete|open|launch|upload|download|schedule|install|fix|test|inspect|diagnose|take a screenshot|put .*clipboard)\b/i.test(String(prompt));
}

export function shouldStoreMemoryCandidates(prompt = '') {
  return /\b(remember|save (?:this|that) (?:as|to) memory|store (?:this|that) (?:as|in) memory)\b/i.test(String(prompt));
}

export async function finalizeExecutionResponse({ assistantMessage = '', toolCalls = [], actionRequested = false, execute }) {
  if (!toolCalls.length) {
    if (!actionRequested) return { mode: 'chat', assistant: assistantMessage, toolResults: [], pendingApprovalCalls: [], needsApproval: false };
    return { mode: 'not_executed', assistant: `${assistantMessage}\n\nNo action was performed: the model did not produce an executable tool call.`, toolResults: [], pendingApprovalCalls: [], needsApproval: false };
  }
  const toolResults = [];
  for (const toolCall of toolCalls.slice(0, 8)) toolResults.push({ toolCall, result: await execute(toolCall) });
  const pendingApprovalCalls = toolResults.filter(item => item.result?.approvalRequired).map(item => item.toolCall);
  return { mode: 'executed', assistant: `${assistantMessage}\n\nExecution results:\n${summarize(toolResults)}`, toolResults, pendingApprovalCalls, needsApproval: pendingApprovalCalls.length > 0 };
}
