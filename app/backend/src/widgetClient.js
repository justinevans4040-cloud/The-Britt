export function buildChatRequest(scope, text, history) {
  return { prompt: `${scope}${text}`, history, autoExecute: true, role: 'chat' };
}

export function buildApprovalRequest(pendingCalls) {
  return { toolCalls: pendingCalls, approved: true };
}

export function pendingActionLabels(pendingCalls = []) {
  return pendingCalls.map(call => `${call.name}: ${JSON.stringify(call.args || {})}`);
}
