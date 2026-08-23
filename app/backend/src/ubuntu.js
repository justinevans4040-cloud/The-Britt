import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const execFileAsync = promisify(execFile);
const DEFAULT_HOSTS = ['ichabodcrane'];

function allowedHosts() {
  const configured = String(process.env.THE_BRITT_UBUNTU_HOSTS || '').split(',').map(value => value.trim()).filter(Boolean);
  return new Set(configured.length ? configured : DEFAULT_HOSTS);
}

export function buildUbuntuDiskHealthCommand() {
  return "printf '%s\\n' '=== BLOCK DEVICES ==='; lsblk -d -o NAME,PATH,SIZE,MODEL,ROTA,TYPE; printf '%s\\n' '=== FILESYSTEM USAGE ==='; df -hT; printf '%s\\n' '=== SMART HEALTH ==='; if command -v smartctl >/dev/null 2>&1; then for d in $(lsblk -dn -o PATH,TYPE | awk '$2==\"disk\"{print $1}'); do printf '%s\\n' \"--- $d ---\"; smartctl -H -A \"$d\" 2>&1; done; else printf '%s\\n' 'smartctl is not installed'; fi";
}

export async function executeUbuntuCommand({ host = 'ichabodcrane', command }, dependencies = {}) {
  if (!allowedHosts().has(host)) return { ok: false, host, error: `Ubuntu host is not configured: ${host}` };
  if (!command || typeof command !== 'string') return { ok: false, host, error: 'command is required.' };
  const run = dependencies.exec || ((file, args) => execFileAsync(file, args, { timeout: 300000, maxBuffer: 10 * 1024 * 1024, windowsHide: true }));
  const knownHosts = process.env.THE_BRITT_SSH_KNOWN_HOSTS || path.join(DATA_DIR, 'ssh_known_hosts');
  const args = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile=${knownHosts}`, host, command];
  try {
    const { stdout = '', stderr = '' } = await run('ssh', args);
    return { ok: true, host, command, stdout, stderr };
  } catch (error) {
    return { ok: false, host, command, stdout: error.stdout || '', stderr: error.stderr || '', error: error.message };
  }
}

export function executeUbuntuDiskHealth(args = {}, dependencies = {}) {
  return executeUbuntuCommand({ host: args.host || 'ichabodcrane', command: buildUbuntuDiskHealthCommand() }, dependencies);
}
