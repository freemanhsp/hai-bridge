import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const SUPPORTED_VERSIONS = ['0.6.0', '0.6.1', '0.6.2'], self = fileURLToPath(import.meta.url), NL = String.fromCharCode(10);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = name => { throw Object.assign(new Error('Shared check failed'), { check: name }); };
function deadline(task, ms = 15000) {
  let timer;
  return Promise.race([task, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Check deadline')), ms); })]).finally(() => clearTimeout(timer));
}
async function models(config) {
  return deadline(new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port: config.localPort, path: '/openai/v1/models',
      headers: { authorization: 'Bearer ' + config.token }, timeout: 3000 }, res => {
      let bytes = 0; const parts = [];
      res.on('data', chunk => { bytes += chunk.length; if (bytes > 262144) res.destroy(); else parts.push(chunk); });
      res.on('error', reject); res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(parts)) }); } catch { reject(new Error('Invalid synthetic models')); } });
    });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Local deadline')));
  }), 5000);
}
export async function loadSharedCheckApi(cli) {
  if (typeof cli !== 'string' || !path.isAbsolute(cli) || path.basename(cli) !== 'hai-bridge.mjs') throw new Error('Explicit installed CLI required');
  const root = path.dirname(path.dirname(cli));
  const metadata = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  if (metadata.name !== 'hai-bridge' || !SUPPORTED_VERSIONS.includes(metadata.version) || metadata.private !== true) throw new Error('Expected trusted hai-bridge 0.6.0, 0.6.1 or 0.6.2');
  const modules = ['runtime/shared-bridge', 'runtime/local-protocol', 'app-transport', 'app-runtime', 'observability/http',
    'agents/registry', 'device-config', 'app-config', 'device-store', 'runtime/agent-session', 'ui/format'];
  return Object.assign({}, ...await Promise.all(modules.map(name => import(pathToFileURL(path.join(root, 'src', name + '.mjs')).href))), { checkedRuntimeVersion: metadata.version });
}
async function readExisting(api, file) {
  if (!file) return;
  const target = path.resolve(file), meta = await fs.lstat(target);
  if (!meta.isFile() || meta.isSymbolicLink() || meta.size > 8192) fail('existing-config-metadata');
  const bytes = await fs.readFile(target), raw = JSON.parse(bytes);
  const config = raw.transport === 'app-device' ? api.normalizeDeviceConfig(raw, target, 'client') : api.normalizeApplicationConfig(raw, target, 'client');
  if (config.mode !== 'hai') fail('existing-real-client-required');
  // Offline: JSON and metadata only, never load device/SSH private keys or HAI authentication.
  for (const [entry, directory] of [[config.tlsDirectory, true], [config.identityFile, false], [config.knownHostsFile, false]]) {
    const info = await fs.lstat(entry);
    if (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile())) fail('existing-identity-metadata');
  }
  return { target, hash: hash(bytes) };
}

async function localFixture(api, root) {
  const freePort = async () => { const s = net.createServer(), port = await api.listen(s); await api.closeServer(s); return port; };
  const config = { role: 'client', mode: 'hai', transport: 'app-device', target: 'synthetic@127.0.0.1', sshPort: 22,
    identityFile: path.join(root, 'synthetic.key'), knownHostsFile: path.join(root, 'synthetic.hosts'), relayPort: await freePort(),
    localPort: await freePort(), tunnelPort: await freePort(), reconnect: false, maxRetries: 0, model: 'synthetic-shared',
    token: randomBytes(32).toString('base64url'), pair: { trust: { instance_id: 'synthetic-shared', server_name: 'synthetic.invalid', server_spki_pin: 'a'.repeat(64), ca: 'synthetic-public-no-TLS' },
      identity: { device_id: 'b'.repeat(64), public_key: 'synthetic-public-device-no-private-key' } } };
  const historyRoot = path.join(root, 'profile'), children = []; let gets = 0, starts = 0;
  async function startClient(_pair, options) {
    let closing = false;
    const server = http.createServer((req, res) => {
      if (options.localControl(req, res)) return;
      const obs = api.observeHttpRequest(options.observeRequest, req, res, () => closing); req.resume();
      const allowed = req.headers.authorization === 'Bearer ' + config.token && req.method === 'GET' && req.url === '/openai/v1/models';
      if (!allowed) { obs.reject('local_route'); obs.status(404); res.writeHead(404).end(); return; }
      gets++; obs.accept(); obs.status(200);
      const body = JSON.stringify({ data: [{ id: config.model }], synthetic: true }); obs.output(Buffer.byteLength(body));
      res.writeHead(200, { 'content-type': 'application/json' }).end(body);
    });
    const port = await api.listen(server, options.port);
    return { port, async close() { closing = true; server.closeAllConnections(); await new Promise(resolve => setImmediate(resolve));
      try { await options.beforeClose(); } finally { await api.closeServer(server); } } };
  }
  function spawnProcess() {
    starts++;
    const child = new EventEmitter(), server = net.createServer(socket => socket.destroy()); child.stderr = new EventEmitter(); let stopped = false;
    child.kill = () => { if (!stopped) { stopped = true; server.close(() => child.emit('close', 0)); } return true; };
    server.on('error', () => child.emit('close', 255)); server.listen(config.tunnelPort, '127.0.0.1'); children.push(child); return child;
  }
  const stateOptions = { probeTls: async () => true, async probeUpstream() { const result = await models(config);
    if (result.status !== 200 || result.body.synthetic !== true) throw new Error('Synthetic readiness failed');
    return { model_count: 1, configured_model_available: true }; } };
  return { config, historyRoot, startClient, spawnProcess, stateOptions, get gets() { return gets; }, get starts() { return starts; },
    async cleanup() { for (const child of children) child.kill(); } };
}

// The offline fixture explicitly replaces TLS/SSH/data transport. It is NOT a real HAI/device test.
export async function runSharedChecks({ cli, clientConfig, out, onlineHelp = false } = {}, { signals = process, log = text => console.log(text), api: suppliedApi } = {}) {
  const api = suppliedApi || await loadSharedCheckApi(cli), checks = [], children = [], toolTasks = [], tools = [], ownedSignals = new EventEmitter();
  const version = api.checkedRuntimeVersion;
  if (!SUPPORTED_VERSIONS.includes(version)) throw new Error('Unsupported shared check runtime');
  let root, fixture, bridgeTask, onlineTask, stage = 'runtime-api', interrupted = false, existing;
  const onlineSignals = new EventEmitter();
  const stop = () => { interrupted = true; ownedSignals.emit('SIGTERM'); onlineSignals.emit('SIGTERM'); for (const tool of tools) tool.abort(); };
  signals.once('SIGINT', stop); signals.once('SIGTERM', stop);
  const check = async (name, fn, timeout = 15000) => { stage = name; if (interrupted) fail(name); await deadline(Promise.resolve().then(fn), timeout); if (interrupted) fail(name); checks.push({ check: name, status: 'pass' }); log('[PASS] ' + name); };
  let status = 'pass', failedCheck = null, preserved = false, onlinePassed = false;
  try {
    await check('existing-config-metadata-only', async () => { existing = await readExisting(api, clientConfig); });
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hai-shared-checks-')));
    fixture = await localFixture(api, root);
    const begin = () => api.runSharedBridge(fixture.config, { signals: ownedSignals, historyRoot: fixture.historyRoot,
      runtimeOptions: { startClient: fixture.startClient, spawnProcess: fixture.spawnProcess }, stateOptions: fixture.stateOptions });
    bridgeTask = begin(); bridgeTask.catch(() => {});
    await check('synthetic-shared-owner-ready', async () => {
      for (let i = 0; i < 100; i++) {
        if (interrupted) fail(stage);
        try { if ((await api.querySharedBridge(fixture.config, { check: true })).snapshot.ready) return; } catch {}
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      fail(stage);
    });
    await check('local-status-and-duplicate-no-extra-tunnel-or-GET', async () => {
      const before = fixture.gets, tunnels = fixture.starts;
      await api.querySharedBridge(fixture.config);
      const duplicate = await api.runSharedBridge(fixture.config, { runtimeOptions: { spawnProcess() { fail('unexpected-second-tunnel'); } } });
      if (!duplicate.alreadyRunning || fixture.gets !== before || fixture.starts !== tunnels) fail(stage);
    });
    const projects = [path.join(root, 'project-one'), path.join(root, 'project-two')];
    await Promise.all(projects.map(project => fs.mkdir(project)));
    const ready = [];
    function spawnTool(command, args, options) {
      const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] }); children.push(child);
      child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
      ready.push(new Promise((resolve, reject) => { child.once('message', message => message?.state === 'synthetic-ready' ? resolve() : reject(new Error('Synthetic tool failed')));
        child.once('error', reject); child.once('close', () => reject(new Error('Synthetic tool closed before ready'))); }));
      return child;
    }
    await check('two-native-synthetic-tools-one-shared-bridge', async () => {
      const adapter = api.getAgent('codex'), before = fixture.starts;
      for (const project of projects) {
        const abort = new AbortController(); tools.push(abort);
        const task = adapter.run({ origin: 'http://127.0.0.1:' + fixture.config.localPort, model: fixture.config.model, token: fixture.config.token }, ['--help'],
          { ...process.env, HAI_SHARED_TEST_ORIGIN: 'http://127.0.0.1:' + fixture.config.localPort },
          { signals: new EventEmitter(), signal: abort.signal, cwd: project, spawnProcess: spawnTool,
            invocation: { command: process.execPath, prefix: [self, '--synthetic-tool'] } });
        task.catch(() => {}); toolTasks.push(task);
      }
      await Promise.all(ready); if (fixture.starts !== before || children.length !== 2 || children.some(child => child.exitCode !== null)) fail(stage);
    });
    await check('cancel-one-tool-leaves-peer-and-bridge-running', async () => {
      tools[0].abort(); if (await toolTasks[0] !== 130 || children[1].exitCode !== null) fail(stage);
      if ((await api.querySharedBridge(fixture.config)).snapshot.local.state !== 'listening') fail(stage);
      children[1].send({ command: 'synthetic-stop' }); if (await toolTasks[1] !== 0) fail(stage);
    });
    let snapshot;
    await check('statistics-and-safe-TUI-snapshot', async () => {
      snapshot = (await api.querySharedBridge(fixture.config)).snapshot;
      if (snapshot.statistics.current.requests.probe.accepted < 3 || snapshot.statistics.active.probe !== 0 || snapshot.statistics.persistence.state !== 'enabled') fail(stage);
      const frame = api.renderPanel(snapshot, { columns: 80, rows: 24, version }); if (!frame.includes('HAI Bridge') || frame.includes(fixture.config.token)) fail(stage);
    });
    await check('owned-listeners-lock-release-and-final-save', async () => {
      ownedSignals.emit('SIGTERM'); const result = await bridgeTask; bridgeTask = undefined;
      if (result.code !== 130) fail(stage);
      await api.assertPortFree(fixture.config.localPort); await api.assertPortFree(fixture.config.tunnelPort);
      const directory = path.join(fixture.historyRoot, 'runtime', api.localProfileDigest(fixture.config));
      const saved = JSON.parse(await fs.readFile(path.join(directory, 'metrics.json')));
      if (saved.cumulative.requests.probe.accepted < snapshot.statistics.current.requests.probe.accepted || (await fs.readdir(directory)).includes('.writer.lock')) fail(stage);
    });
    await check('restart-restores-cumulative-not-current-or-active', async () => {
      bridgeTask = begin(); bridgeTask.catch(() => {});
      for (let i = 0; i < 100; i++) {
        try { const result = (await api.querySharedBridge(fixture.config)).snapshot;
          if (result.statistics.persistence.state === 'enabled') {
            if (result.statistics.cumulative.requests.probe.received < snapshot.statistics.current.requests.probe.received
              || result.statistics.current.requests.probe.received > 1 || result.statistics.active.probe > 1) fail(stage); return;
          }
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      fail(stage);
    });
    if (onlineHelp) {
      await check('real-shared-ready-and-installed-Codex-help-no-inference', async () => {
        if (!clientConfig) fail('explicit-real-config-required');
        const config = await api.loadApplicationConfig(path.resolve(clientConfig), 'client');
        await api.assertPortFree(config.localPort); await api.assertPortFree(config.tunnelPort);
        if (interrupted) fail(stage);
        let resolveListening;
        const listening = new Promise(resolve => { resolveListening = resolve; });
        onlineTask = api.runSharedBridge(config, { signals: onlineSignals, onEvent(event) { if (event.snapshot?.local.state === 'listening') resolveListening(); } }); onlineTask.catch(() => {});
        await Promise.race([listening, onlineTask.then(() => fail('real-bridge-exited-before-ready'))]);
        if (!(await api.querySharedBridge(config, { check: true })).snapshot.ready) fail(stage);
        if (interrupted) fail(stage);
        const helpTask = api.launchSharedAgent({ clientFile: path.resolve(clientConfig), project: projects[0], userArgs: ['--help'] }, { signals: onlineSignals });
        helpTask.catch(() => {}); toolTasks.push(helpTask);
        if (await helpTask !== 0) fail(stage);
        onlineSignals.emit('SIGTERM'); if ((await onlineTask).code !== 130) fail(stage); onlineTask = undefined;
        await api.assertPortFree(config.localPort); await api.assertPortFree(config.tunnelPort);
        onlinePassed = true;
      }, 60000);
    }
  } catch { status = interrupted ? 'interrupted' : 'fail'; failedCheck = stage; checks.push({ check: stage, status: 'fail' }); }
  finally {
    ownedSignals.emit('SIGTERM'); onlineSignals.emit('SIGTERM'); tools.forEach(tool => tool.abort());
    let cleanupOK = true;
    try { await deadline(Promise.all([bridgeTask, onlineTask, ...toolTasks].filter(Boolean)), 5000); } catch { cleanupOK = false; }
    for (const child of children) if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL'); } catch {} cleanupOK = false; }
    try { await fixture?.cleanup(); } catch { cleanupOK = false; }
    try { if (existing) { preserved = hash(await fs.readFile(existing.target)) === existing.hash; if (!preserved) fail('existing-config-unchanged'); } else preserved = true; }
    catch { cleanupOK = false; }
    if (!cleanupOK) { status = 'fail'; failedCheck ||= 'owned-cleanup-or-config-preservation'; checks.push({ check: 'owned-cleanup-or-config-preservation', status: 'fail' }); }
    signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop);
    if (root && cleanupOK) await fs.rm(root, { recursive: true, force: true });
  }
  const report = { schema_version: 1, version, platform: process.platform, node: process.versions.node,
    evidence: onlineHelp ? 'synthetic-local-plus-user-opt-in-real-shared-help' : 'synthetic-local-shared-runtime-and-native-tool-stubs',
    synthetic: true, synthetic_transport: 'injected-HTTP-readiness-and-SSH-TCP-stub-NOT-TLS', online_help_requested: onlineHelp,
    real_hai: onlinePassed ? 'GET-and-Codex-help-completed-no-inference' : onlineHelp ? 'check_requested_not_confirmed' : 'not_called',
    inference: 'not_requested', status, failed_check: failedCheck, checks, existing_config_unchanged: preserved,
    not_checked: ['real_AI_tool_task', 'actual_TTY_resize_Ctrl_C', 'Windows_ACL', 'VPN_sleep_resume', 'A_outer_link_recovery', 'long_term_stability',
      ...(!onlinePassed ? ['real_SSH_TLS_device_auth', 'full_installed_haib_codex_CLI'] : [])] };
  if (out) { await api.privateDirectory(path.dirname(path.resolve(out)), { create: true }); await api.createPrivate(path.resolve(out), JSON.stringify(report, null, 2) + NL); }
  return report;
}
async function syntheticTool() {
  const origin = process.env.HAI_SHARED_TEST_ORIGIN;
  if (!/^http:[/][/]127[.]0[.]0[.]1:[1-9][0-9]{0,4}$/.test(origin || '') || !process.send) throw new Error('Isolated synthetic tool only');
  const result = await models({ localPort: Number(new URL(origin).port), token: process.env.HAI_BRIDGE_TOKEN });
  if (result.status !== 200 || result.body.synthetic !== true) throw new Error('Synthetic identity failed');
  const timer = setInterval(() => {}, 1000);
  process.on('message', message => { if (message?.command === 'synthetic-stop') { clearInterval(timer); process.disconnect(); } });
  process.send({ state: 'synthetic-ready' });
}
// macOS temporary paths may contain /var -> /private/var; compare resolved entrypoints.
if (process.argv[1] && await fs.realpath(path.resolve(process.argv[1])).catch(() => undefined) === await fs.realpath(self)) {
  if (process.argv[2] === '--synthetic-tool') syntheticTool().catch(() => { process.exitCode = 1; });
  else {
    try {
      const { values } = parseArgs({ options: { cli: { type: 'string' }, 'client-config': { type: 'string' }, out: { type: 'string' }, 'online-help': { type: 'boolean' } } });
      runSharedChecks({ cli: values.cli, clientConfig: values['client-config'], out: values.out, onlineHelp: !!values['online-help'] })
        .then(report => { console.log(JSON.stringify(report, null, 2)); process.exitCode = report.status === 'pass' ? 0 : 1; })
        .catch(() => { console.error('Shared checks failed safely; no credential regeneration or model retry.'); process.exitCode = 1; });
    } catch { console.error('Use --cli ABS/PATH/bin/hai-bridge.mjs [--client-config PATH] --out NEW/REPORT.json [--online-help]'); process.exitCode = 2; }
  }
}
