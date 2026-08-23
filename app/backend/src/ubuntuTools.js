import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { executeUbuntuCommand } from './ubuntu.js';

const execFileAsync = promisify(execFile);

export function quoteBash(value) {
  return `'${String(value ?? '').replace(/'/g, `'"'"'`)}'`;
}

function host(args) { return args.host || 'ichabodcrane'; }
function requireValue(value, name) { if (value === undefined || value === null || value === '') throw new Error(`${name} is required.`); return value; }
function b64(value) { return Buffer.from(String(value), 'utf8').toString('base64'); }

export function createUbuntuToolHandlers(dependencies = {}) {
  const execute = dependencies.execute || executeUbuntuCommand;
  const transfer = dependencies.transfer || (async (args) => {
    try {
      const { stdout = '', stderr = '' } = await execFileAsync('scp', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', ...args], { timeout: 300000, maxBuffer: 10 * 1024 * 1024, windowsHide: true });
      return { ok: true, stdout, stderr };
    } catch (error) { return { ok: false, stdout: error.stdout || '', stderr: error.stderr || '', error: error.message }; }
  });
  const run = (args, command) => execute({ host: host(args), command });
  const handlers = {
    ubuntu_list_dir: args => run(args, `find ${quoteBash(requireValue(args.path, 'path'))} -mindepth 1 -maxdepth 1 -printf '%f\\t%y\\n'`),
    ubuntu_read_file: args => run(args, `cat -- ${quoteBash(requireValue(args.path, 'path'))}`),
    ubuntu_write_file: args => { const target = requireValue(args.path, 'path'); return run(args, `dir=$(dirname -- ${quoteBash(target)}); mkdir -p -- "$dir" && printf '%s' ${quoteBash(b64(args.content ?? ''))} | base64 -d > ${quoteBash(target)}`); },
    ubuntu_append_file: args => { const target = requireValue(args.path, 'path'); return run(args, `dir=$(dirname -- ${quoteBash(target)}); mkdir -p -- "$dir" && printf '%s' ${quoteBash(b64(args.content ?? ''))} | base64 -d >> ${quoteBash(target)}`); },
    ubuntu_make_dir: args => run(args, `mkdir -p -- ${quoteBash(requireValue(args.path, 'path'))}`),
    ubuntu_search_files: args => run(args, `grep -RIl --exclude-dir=.git -- ${quoteBash(requireValue(args.query, 'query'))} ${quoteBash(requireValue(args.path, 'path'))} | head -n ${Math.max(1, Math.min(500, Number(args.maxResults) || 50))}`),
    ubuntu_copy_file: args => run(args, `dir=$(dirname -- ${quoteBash(requireValue(args.destination, 'destination'))}); mkdir -p -- "$dir" && cp -- ${quoteBash(requireValue(args.source, 'source'))} ${quoteBash(args.destination)}`),
    ubuntu_move_file: args => run(args, `dir=$(dirname -- ${quoteBash(requireValue(args.destination, 'destination'))}); mkdir -p -- "$dir" && mv -- ${quoteBash(requireValue(args.source, 'source'))} ${quoteBash(args.destination)}`),
    ubuntu_delete_file: args => run(args, `test -f ${quoteBash(requireValue(args.path, 'path'))} && rm -f -- ${quoteBash(args.path)}`),
    ubuntu_upload_file: async args => ({ host: host(args), localPath: path.resolve(requireValue(args.localPath, 'localPath')), remotePath: requireValue(args.remotePath, 'remotePath'), ...(await transfer([path.resolve(args.localPath), `${host(args)}:${args.remotePath}`])) }),
    ubuntu_download_file: async args => ({ host: host(args), remotePath: requireValue(args.remotePath, 'remotePath'), localPath: path.resolve(requireValue(args.localPath, 'localPath')), ...(await transfer([`${host(args)}:${args.remotePath}`, path.resolve(args.localPath)])) }),
    ubuntu_launch_app: args => run(args, `test -n "$DISPLAY$WAYLAND_DISPLAY" || { echo 'DISPLAY is not set' >&2; exit 2; }; nohup bash -lc ${quoteBash(requireValue(args.command, 'command'))} >/tmp/the-britt-launch.log 2>&1 & echo $!`),
    ubuntu_clipboard_write: args => run(args, `test -n "$DISPLAY$WAYLAND_DISPLAY" || { echo 'DISPLAY is not set' >&2; exit 2; }; printf '%s' ${quoteBash(b64(args.text ?? ''))} | base64 -d | if command -v wl-copy >/dev/null; then wl-copy; elif command -v xclip >/dev/null; then xclip -selection clipboard; else echo 'No clipboard helper installed' >&2; exit 3; fi`),
    ubuntu_screenshot: args => { const target = args.path || `/tmp/the-britt-${Date.now()}.png`; return run(args, `test -n "$DISPLAY$WAYLAND_DISPLAY" || { echo 'DISPLAY is not set' >&2; exit 2; }; if command -v gnome-screenshot >/dev/null; then gnome-screenshot -f ${quoteBash(target)}; elif command -v scrot >/dev/null; then scrot ${quoteBash(target)}; elif command -v import >/dev/null; then import -window root ${quoteBash(target)}; else echo 'No screenshot helper installed' >&2; exit 3; fi; printf '%s' ${quoteBash(target)}`); },
    ubuntu_system_info: args => run(args, "printf '%s\\n' '=== UNAME ==='; uname -a; printf '%s\\n' '=== CPU ==='; lscpu; printf '%s\\n' '=== MEMORY ==='; free -h; printf '%s\\n' '=== UPTIME ==='; uptime"),
    ubuntu_diagnostics: args => run(args, "printf '%s\\n' '=== SYSTEM ==='; uname -a; uptime; printf '%s\\n' '=== STORAGE ==='; lsblk -f; df -hT; printf '%s\\n' '=== MEMORY ==='; free -h; printf '%s\\n' '=== NETWORK ==='; ip -brief address; printf '%s\\n' '=== FAILED USER SERVICES ==='; systemctl --user --failed --no-pager 2>&1 || true"),
    ubuntu_scheduler_list: args => run(args, "crontab -l 2>/dev/null || true"),
    ubuntu_scheduler_create: args => { const name = requireValue(args.name, 'name').replace(/[^a-zA-Z0-9_.-]/g, '-'); const line = `${requireValue(args.schedule, 'schedule')} ${requireValue(args.command, 'command')} # THE_BRITT:${name}`; return run(args, `(crontab -l 2>/dev/null | grep -v ${quoteBash(`# THE_BRITT:${name}`)}; printf '%s\\n' ${quoteBash(line)}) | crontab -`); },
    ubuntu_scheduler_run: args => { const name = requireValue(args.name, 'name').replace(/[^a-zA-Z0-9_.-]/g, '-'); return run(args, `line=$(crontab -l 2>/dev/null | grep -F ${quoteBash(`# THE_BRITT:${name}`)} | tail -n 1); test -n "$line" || { echo 'Schedule not found' >&2; exit 4; }; command=$(printf '%s' "$line" | sed -E 's/^([^ ]+ +){5}//; s/ +# THE_BRITT:.*$//'); bash -lc "$command"`); },
    ubuntu_scheduler_delete: args => { const name = requireValue(args.name, 'name').replace(/[^a-zA-Z0-9_.-]/g, '-'); return run(args, `(crontab -l 2>/dev/null | grep -v ${quoteBash(`# THE_BRITT:${name}`)}) | crontab -`); }
  };
  return handlers;
}

export const UBUNTU_TOOL_HANDLERS = createUbuntuToolHandlers();
