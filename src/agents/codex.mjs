import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';

function hasCodexConfig(args, key) {
  return args.some((arg, index) => {
    const value = ['-c', '--config'].includes(arg) ? args[index + 1]
      : arg.startsWith('--config=') ? arg.slice('--config='.length)
      : arg.startsWith('-c') ? arg.slice(2) : undefined;
    return typeof value === 'string' && value.split('=', 1)[0].trim() === key;
  });
}

export function codexArguments(config, origin, userArgs, { platform = process.platform } = {}) {
  const subcommand = userArgs.findIndex(value => ['exec', 'e', 'review', 'resume', 'fork'].includes(value));
  const explicitPermissions = userArgs.some(arg => ['-s', '--sandbox', '--permission-profile', '--approve-for-me', '--not-so-yolo',
    '--full-auto', '--dangerously-bypass-approvals-and-sandbox', '--yolo'].includes(arg)
    || arg.startsWith('--sandbox=') || arg.startsWith('--permission-profile=') || /^-s.+/.test(arg))
    || hasCodexConfig(userArgs, 'sandbox_mode');
  const explicitApproval = userArgs.some(arg => ['-a', '--ask-for-approval'].includes(arg)
    || arg.startsWith('--ask-for-approval=') || /^-a.+/.test(arg))
    || hasCodexConfig(userArgs, 'approval_policy') || hasCodexConfig(userArgs, 'approvals_reviewer');
  const automaticApproval = !explicitPermissions && !explicitApproval;
  const values = {
    model_provider: 'hai-bridge', model: config.model,
    'model_providers.hai-bridge.name': 'HAI Bridge',
    'model_providers.hai-bridge.base_url': `${origin}/openai/v1`,
    'model_providers.hai-bridge.wire_api': 'responses',
    'model_providers.hai-bridge.env_key': 'HAI_BRIDGE_TOKEN',
    'model_providers.hai-bridge.requires_openai_auth': false,
    'model_providers.hai-bridge.supports_websockets': false,
    web_search: 'disabled',
    'feedback.enabled': false, 'analytics.enabled': false,
  };
  if (!hasCodexConfig(userArgs, 'approval_policy')) values.approval_policy = 'on-request';
  // Automatic review supplies workspace-write itself; combining it with --sandbox is invalid.
  // Preserve explicit sandbox, approval, backend and permission-profile choices.
  if (platform === 'win32' && !hasCodexConfig(userArgs, 'windows.sandbox')) values['windows.sandbox'] = 'mxc';
  const permissionArgs = [];
  if (subcommand !== -1 && userArgs[subcommand] === 'review') {
    // review has neither local --sandbox nor --approve-for-me; use equivalent config.
    if (!explicitPermissions) values.sandbox_mode = 'workspace-write';
    if (automaticApproval) values.approvals_reviewer = 'auto_review';
  } else if (automaticApproval) {
    permissionArgs.push('--approve-for-me');
  } else if (!explicitPermissions) {
    permissionArgs.push('--sandbox', 'workspace-write');
  }
  // Spawn arguments are never interpolated into shell command text.
  const overrides = Object.entries(values).flatMap(([key, value]) => ['-c', `${key}=${JSON.stringify(value)}`]);
  // Keep the token in this invocation's environment instead of a pre-existing shared daemon.
  const globalArgs = userArgs.includes('--no-daemon') ? [] : ['--no-daemon'];
  if (subcommand !== -1) {
    return [...globalArgs, ...userArgs.slice(0, subcommand + 1), ...overrides, ...permissionArgs, ...userArgs.slice(subcommand + 1)];
  }
  return [...globalArgs, ...overrides, ...permissionArgs, ...userArgs];
}

async function executableInvocation(env) {
  if (env.HAI_CODEX_EXECUTABLE) {
    const file = path.resolve(env.HAI_CODEX_EXECUTABLE);
    if (/\.[cm]?js$/i.test(file)) return { command: process.execPath, prefix: [file] };
    if (/\.(cmd|bat)$/i.test(file)) throw new Error('Set HAI_CODEX_EXECUTABLE to codex.exe or the npm codex.js entry, not a shell shim');
    return { command: file, prefix: [] };
  }
  if (process.platform !== 'win32') return { command: 'codex', prefix: [] };
  for (const entry of (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) {
    for (const candidate of [path.join(entry, 'codex.exe'),
      path.join(entry, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')]) {
      try {
        await fs.access(candidate);
        return candidate.endsWith('.js') ? { command: process.execPath, prefix: [candidate] }
          : { command: candidate, prefix: [] };
      } catch {}
    }
  }
  throw new Error('Cannot find Codex; install @openai/codex with npm or set HAI_CODEX_EXECUTABLE');
}

// Shared launches resolve an installed entry without executing it or downloading anything.
// Keep the legacy lookup above unchanged for hai-bridge start.
export async function resolveCodexInvocation(env = process.env, { platform = process.platform, cwd = process.cwd() } = {}) {
  const unavailable = () => Object.assign(new Error('Cannot find an installed Codex executable'), { code: 'AGENT_NOT_INSTALLED' });
  async function candidate(file) {
    try {
      if (!path.isAbsolute(file) || /\.(cmd|bat)$/i.test(file) || !(await fs.stat(file)).isFile()) return;
      const script = /\.[cm]?js$/i.test(file);
      await fs.access(file, script || platform === 'win32' ? constants.R_OK : constants.X_OK);
      return Object.freeze({ command: script ? process.execPath : file, prefix: Object.freeze(script ? [file] : []) });
    } catch { return; }
  }
  if (env.HAI_CODEX_EXECUTABLE) {
    const result = await candidate(env.HAI_CODEX_EXECUTABLE);
    if (!result) throw unavailable();
    return result;
  }
  for (const entry of (env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':').filter(Boolean)) {
    const directory = path.resolve(cwd, entry);
    const files = platform === 'win32' ? [path.join(directory, 'codex.exe'),
      path.join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')] : [path.join(directory, 'codex')];
    for (const file of files) { const result = await candidate(file); if (result) return result; }
  }
  throw unavailable();
}

export async function runCodex(config, origin, userArgs, env = process.env, {
  signals = process, signal, cwd, spawnProcess = spawn, platform = process.platform, invocation: preparedInvocation,
  terminateTree = child => {
    // Windows npm entrypoints can own a native Codex grandchild. Scope termination to our live PID.
    const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false });
    const fallback = () => { if (child.exitCode == null && child.signalCode == null) { try { child.kill('SIGTERM'); } catch {} } };
    killer.once('error', fallback);
    killer.once('close', code => { if (code !== 0) fallback(); });
  },
} = {}) {
  if (signal?.aborted) return 130;
  const invocation = preparedInvocation || await executableInvocation(env);
  if (signal?.aborted) return 130;
  return await new Promise((resolve, reject) => {
    const child = spawnProcess(invocation.command, [...invocation.prefix, ...codexArguments(config, origin, userArgs, { platform })], {
      stdio: 'inherit', shell: false, env: { ...env, HAI_BRIDGE_TOKEN: config.token }, ...(cwd ? { cwd } : {}),
    });
    let closed = false, exited = false, stopped = false, timer;
    child.once('exit', () => { exited = true; clearTimeout(timer); });
    const cleanup = () => {
      closed = true; clearTimeout(timer);
      signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop);
      signal?.removeEventListener('abort', stop);
    };
    const stop = () => {
      if (closed || exited || stopped) return; stopped = true;
      const kill = name => { if (!closed && !exited) { try { child.kill(name); } catch {} } };
      try {
        if (platform === 'win32' && Number.isInteger(child.pid) && child.pid > 0) terminateTree(child);
        else kill('SIGTERM');
      } catch { kill('SIGTERM'); }
      if (!closed && !exited) { timer = setTimeout(() => kill('SIGKILL'), 2000); timer.unref?.(); }
    };
    signals.once('SIGINT', stop); signals.once('SIGTERM', stop);
    signal?.addEventListener('abort', stop, { once: true });
    child.once('error', () => {
      cleanup();
      reject(new Error('Cannot start Codex; check installation and PATH'));
    });
    child.once('close', (code, exitSignal) => {
      cleanup();
      resolve(stopped ? 130 : code ?? (exitSignal ? 1 : 0));
    });
    if (signal?.aborted) stop();
  });
}
