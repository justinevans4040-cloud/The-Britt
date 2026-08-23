import path from 'node:path';
import { PERMISSIONS_PATH, WORKSPACE_DIR, readJsonSafe, writeJson, appendAudit } from './config.js';

export const PERMISSION_PROFILES = {
  owner_operator: {
    label: 'Owner Operator',
    description: 'Run routine trusted work immediately; gate only consequential actions.',
    autoApproveTrustedWrites: true,
    autoApproveReadOnly: true,
    autoApproveShell: true,
    autoApproveRemoteWrites: true,
    autoApproveDrive: false,
    autoApproveScheduler: false
  },
  ask_first: {
    label: 'Ask First',
    description: 'Require explicit approval for writes, shell commands, Drive changes, scheduled jobs, and destructive actions.',
    autoApproveTrustedWrites: false,
    autoApproveReadOnly: true,
    autoApproveShell: false,
    autoApproveRemoteWrites: false,
    autoApproveDrive: false,
    autoApproveScheduler: false
  },
  trusted_workspace: {
    label: 'Trusted Workspace',
    description: 'Auto-approve low-risk file operations inside trusted folders, but ask for destructive, privileged, credential, Drive, and scheduler actions.',
    autoApproveTrustedWrites: true,
    autoApproveReadOnly: true,
    autoApproveShell: false,
    autoApproveRemoteWrites: false,
    autoApproveDrive: false,
    autoApproveScheduler: false
  },
  automation_mode: {
    label: 'Automation Mode',
    description: 'Allow approved recurring workflows and low-risk trusted workspace actions while auditing every action.',
    autoApproveTrustedWrites: true,
    autoApproveReadOnly: true,
    autoApproveShell: false,
    autoApproveRemoteWrites: true,
    autoApproveDrive: false,
    autoApproveScheduler: true
  }
};

const SENSITIVE_PATH_FRAGMENTS = [
  '\\windows\\system32', '\\windows\\syswow64', '\\program files', '\\program files (x86)',
  '\\appdata\\local\\microsoft\\credentials', '\\appdata\\roaming\\microsoft\\credentials',
  '\\.ssh\\', '\\google\\token.json', '\\google\\credentials.json', '\\login data', '\\cookies',
  '\\users\\public\\desktop', '/etc/', '/bin/', '/sbin/', '/usr/bin/', '/usr/sbin/'
];

const DANGEROUS_COMMAND_PATTERNS = [
  /\bremove-item\b/i, /\brmdir\b/i, /\bdel\b/i, /\berase\b/i, /\bformat\b/i, /\bdiskpart\b/i,
  /\breg\s+(add|delete|save|load)\b/i, /set-executionpolicy\s+unrestricted/i, /\bbcdedit\b/i,
  /\bcipher\s+\/w\b/i, /\btakeown\b/i, /\bicacls\b/i, /\bnet\s+user\b/i,
  /new-localuser/i, /add-localgroupmember/i, /invoke-expression|\biex\b/i, /downloadstring/i,
  /frombase64string/i, /credential|password|secret|token|cookie|ssh|sam|ntds\.dit/i,
  /disable-windowsdefender|set-mppreference/i, /schtasks\s+\/create/i, /new-service/i
];

export function getPermissionConfig() {
  const config = readJsonSafe(PERMISSIONS_PATH, {});
  const profile = PERMISSION_PROFILES[config.profile] ? config.profile : 'ask_first';
  const trustedFolders = Array.isArray(config.trustedFolders) && config.trustedFolders.length
    ? config.trustedFolders
    : [WORKSPACE_DIR];
  return {
    profile,
    trustedFolders,
    updatedAt: config.updatedAt || null,
    notes: config.notes || '',
    profiles: PERMISSION_PROFILES
  };
}

export function setPermissionConfig(next = {}) {
  const current = getPermissionConfig();
  const profile = PERMISSION_PROFILES[next.profile] ? next.profile : current.profile;
  const trustedFolders = Array.isArray(next.trustedFolders)
    ? next.trustedFolders.map(folder => normalizeMaybe(folder)).filter(Boolean)
    : current.trustedFolders;
  const config = {
    profile,
    trustedFolders: trustedFolders.length ? trustedFolders : [WORKSPACE_DIR],
    notes: typeof next.notes === 'string' ? next.notes : current.notes,
    updatedAt: new Date().toISOString()
  };
  writeJson(PERMISSIONS_PATH, config);
  appendAudit({ type: 'permissions_update', profile: config.profile, trustedFolders: config.trustedFolders });
  return { ...config, profiles: PERMISSION_PROFILES };
}

function normalizeMaybe(value) {
  if (!value || typeof value !== 'string') return '';
  try { return path.resolve(value.replace(/^~(?=$|[\/])/, process.env.USERPROFILE || process.env.HOME || '')); } catch { return ''; }
}

function isSubPath(target, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(target));
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

function isSensitivePath(targetPath) {
  const p = String(targetPath || '').toLowerCase();
  return SENSITIVE_PATH_FRAGMENTS.some(fragment => p.includes(fragment));
}

function commandLooksDangerous(command) {
  const value = String(command || '');
  return DANGEROUS_COMMAND_PATTERNS.some(pattern => pattern.test(value));
}

function classifyRisk(toolName, args = {}) {
  const name = String(toolName || '');
  const lower = name.toLowerCase();
  const target = args.path || args.localPath || args.destination || args.destPath || args.targetPath || '';
  const normalizedTarget = normalizeMaybe(target);
  const remotePath = String(args.remotePath || args.path || args.source || args.destination || '');

  if (lower.startsWith('ubuntu_') && /(^|\/)\.ssh(\/|$)|(^|\/)\.gnupg(\/|$)|\/etc\/(shadow|sudoers)|credential|token|secret|password|cookie/i.test(remotePath)) {
    return { level: 'high', category: 'sensitive_path', reason: 'Target is a sensitive Ubuntu system or credential path.' };
  }

  if (['ubuntu_list_dir', 'ubuntu_read_file', 'ubuntu_search_files', 'ubuntu_system_info', 'ubuntu_diagnostics'].includes(lower)) {
    return { level: 'low', category: 'read_only', reason: 'Read-only Ubuntu operation.' };
  }

  if (['ubuntu_write_file', 'ubuntu_append_file', 'ubuntu_make_dir', 'ubuntu_copy_file', 'ubuntu_move_file'].includes(lower)) {
    return { level: 'medium', category: 'remote_write', reason: 'Ordinary file change on the configured Ubuntu host.' };
  }

  if (['ubuntu_launch_app', 'ubuntu_clipboard_write', 'ubuntu_screenshot'].includes(lower)) {
    return { level: 'low', category: 'desktop', reason: 'Ubuntu graphical-session helper.' };
  }

  if (['ubuntu_upload_file', 'ubuntu_download_file'].includes(lower)) {
    return { level: 'medium', category: 'transfer', reason: 'File transfer between Lenovo and Ubuntu.' };
  }

  if (lower === 'ubuntu_scheduler_list' || lower === 'ubuntu_scheduler_run') {
    return { level: 'low', category: 'read_only', reason: 'List or run an already approved Ubuntu schedule.' };
  }

  if (lower === 'ubuntu_scheduler_create' || lower === 'ubuntu_scheduler_delete') {
    return { level: 'medium', category: 'scheduler', reason: 'Ubuntu scheduled automation can run later without another chat prompt.' };
  }

  if (normalizedTarget && isSensitivePath(normalizedTarget)) {
    return { level: 'high', category: 'sensitive_path', reason: 'Target path is a sensitive system or credential location.' };
  }

  if (['read_file', 'list_dir', 'search_files', 'system_info', 'diagnostics', 'google_drive_list', 'google_drive_search'].includes(lower)) {
    return { level: 'low', category: 'read_only', reason: 'Read-only operation.' };
  }

  if (lower.includes('delete') || lower === 'remove_file' || lower === 'delete_file') {
    return { level: 'high', category: 'destructive', reason: 'Deletion or destructive operation.' };
  }

  if (lower === 'run_powershell') {
    if (commandLooksDangerous(args.command)) return { level: 'high', category: 'sensitive_command', reason: 'Command appears destructive, credential-related, privileged, persistent, or security-sensitive.' };
    return { level: 'medium', category: 'shell', reason: 'Shell execution can change the computer and should be reviewed.' };
  }

  if (lower === 'ubuntu_disk_health') return { level: 'low', category: 'read_only', reason: 'Read-only Ubuntu disk diagnostics.' };

  if (lower === 'ubuntu_exec') {
    if (commandLooksDangerous(args.command) || /\bsudo\b|\bapt(?:-get)?\b|\bsystemctl\b|\bmount\b|\bfsck\b/i.test(String(args.command || ''))) {
      return { level: 'high', category: 'sensitive_command', reason: 'Remote command changes packages, privileges, disks, services, credentials, or persistent state.' };
    }
    return { level: 'medium', category: 'shell', reason: 'Remote shell execution on the configured Ubuntu host.' };
  }

  if (lower.startsWith('google_drive_')) {
    return { level: lower === 'google_drive_download' ? 'medium' : 'medium', category: 'drive', reason: 'Google Drive operation changes or transfers user files.' };
  }

  if (lower.startsWith('scheduler_')) {
    return { level: lower === 'scheduler_list' ? 'low' : 'medium', category: 'scheduler', reason: 'Scheduled automation can run later without another chat prompt.' };
  }

  if (['write_file', 'append_file', 'make_dir', 'copy_file', 'move_file'].includes(lower)) {
    return { level: 'medium', category: 'file_write', reason: 'File write/change operation.' };
  }

  if (['launch_app', 'open_folder', 'clipboard_write', 'screenshot'].includes(lower)) {
    return { level: 'low', category: 'desktop', reason: 'Desktop helper operation.' };
  }

  return { level: 'medium', category: 'unknown', reason: 'Unknown or unclassified operation.' };
}

export function evaluateToolPermission(toolName, args = {}, options = {}) {
  if (options.approved) return { allowed: true, requiresApproval: false, reason: 'Explicitly approved.', risk: classifyRisk(toolName, args) };
  const config = getPermissionConfig();
  const profileRules = PERMISSION_PROFILES[config.profile] || PERMISSION_PROFILES.ask_first;
  const risk = classifyRisk(toolName, args);
  const target = args.path || args.localPath || args.destination || args.destPath || args.targetPath || '';
  const normalizedTarget = normalizeMaybe(target);
  const insideTrusted = normalizedTarget && config.trustedFolders.some(folder => isSubPath(normalizedTarget, folder));

  if (risk.category === 'read_only' && profileRules.autoApproveReadOnly) {
    return { allowed: true, requiresApproval: false, reason: risk.reason, risk, profile: config.profile };
  }

  if (risk.category === 'file_write' && profileRules.autoApproveTrustedWrites && insideTrusted) {
    return { allowed: true, requiresApproval: false, reason: 'Trusted workspace file operation.', risk, profile: config.profile };
  }

  if (risk.category === 'shell' && profileRules.autoApproveShell) {
    return { allowed: true, requiresApproval: false, reason: 'Owner Operator permits routine shell execution.', risk, profile: config.profile };
  }

  if (risk.category === 'remote_write' && profileRules.autoApproveRemoteWrites) {
    return { allowed: true, requiresApproval: false, reason: 'Owner Operator permits ordinary Ubuntu file changes.', risk, profile: config.profile };
  }

  if (risk.category === 'desktop' && risk.level === 'low') {
    return { allowed: true, requiresApproval: false, reason: 'Routine desktop helper.', risk, profile: config.profile };
  }

  if (risk.category === 'scheduler' && profileRules.autoApproveScheduler && options.fromAutomation) {
    return { allowed: true, requiresApproval: false, reason: 'Automation profile permits approved scheduled workflow execution.', risk, profile: config.profile };
  }

  return { allowed: false, requiresApproval: true, reason: risk.reason, risk, profile: config.profile };
}

export function approvalBlockFromDecision(decision, toolName, args) {
  if (decision.denied) return {
    ok: false,
    denied: true,
    approvalRequired: false,
    reason: decision.reason,
    toolName,
    args,
    risk: decision.risk,
    message: `Denied ${toolName}: ${decision.reason}`
  };
  return {
    ok: false,
    approvalRequired: true,
    reason: decision.reason,
    toolName,
    args,
    risk: decision.risk,
    profile: decision.profile,
    message: `Approval required before running ${toolName}: ${decision.reason}`
  };
}
