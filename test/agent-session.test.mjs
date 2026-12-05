import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { initializeApplicationPublisher, initializeApplicationClient, loadApplicationConfig } from '../src/app-config.mjs';
import { startHaiPublisher, startHaiClient, listen, closeServer } from '../src/app-transport.mjs';
import { assertPortFree } from '../src/app-runtime.mjs';
import { runSharedBridge, querySharedBridge } from '../src/runtime/shared-bridge.mjs';
import { launchSharedAgent, readSharedStatus } from '../src/runtime/agent-session.mjs';
import { resolveCodexInvocation } from '../src/agents/codex.mjs';
import { runHaib } from '../src/cli/haib.mjs';
import { buildRelease } from '../scripts/pack.mjs';
import { initializeDevicePublisher, initializeDeviceClient } from '../src/device-config.mjs';
import { issueInvitation, registerDevice, enrollmentRequest, changeDeviceState } from '../src/device-registry.mjs';
import { startDevicePublisher } from '../src/device-transport.mjs';
import { availablePorts } from './helpers.mjs';

const execute = promisify(execFile), cli = fileURLToPath(new URL('../bin/haib.mjs', import.meta.url));
const KEY = 'SYNTHETIC-UPSTREAM-ONLY', env = { ...process.env, HAI_CODEX_EXECUTABLE: process.execPath };
let root, info, publisher, upstream, sshKey, hosts, project, secondProject, requests = 0, posts = 0, active = 0;
before(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hai-agent-tests-')));
  [project, secondProject] = [path.join(root, "project one's"), path.join(root, 'project two')];
  for (const p of [project, secondProject]) await fs.mkdir(p);
  sshKey = path.join(root, 'ssh.key'); hosts = path.join(root, 'hosts');
  await fs.writeFile(sshKey, 'synthetic SSH only', { mode: 0o600 }); await fs.writeFile(hosts, '# synthetic trust', { mode: 0o600 });
  const auth = path.join(root, 'auth.json'); await fs.writeFile(auth, JSON.stringify({ OPENAI_API_KEY: KEY }), { mode: 0o600 });
  upstream = http.createServer((req, res) => {
    requests++; if (req.method === 'POST') posts++;
    assert.equal(req.headers.authorization, 'Bearer ' + KEY); req.resume();
    if (req.url === '/openai/v1/responses') {
      active++; res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: {"synthetic":true}\n\n');
      const timer = setInterval(() => res.write(': synthetic\n\n'), 20);
      res.once('close', () => { clearInterval(timer); active--; }); return;
    }
    assert.equal(req.method, 'GET'); assert.equal(req.url, '/openai/v1/models');
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'agent-model' }] }));
  });
  info = await initializeApplicationPublisher(path.join(root, 'publisher'), { hai: true, model: 'agent-model',
    upstreamUrl: 'http://127.0.0.1:' + await listen(upstream), upstreamAuthFile: auth,
    sshTarget: 'synthetic@relay.invalid', identityFile: sshKey, knownHostsFile: hosts });
  const config = await loadApplicationConfig(info.serverFile, 'publisher'); publisher = await startHaiPublisher(config.pair, { config });
});
after(async () => { await publisher?.close(); await closeServer(upstream); if (root) await fs.rm(root, { recursive: true, force: true }); });
async function port() { return (await availablePorts(1))[0]; }
async function client(name) {
  const directory = path.join(root, 'profiles', name); await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'client.json');
  await initializeApplicationClient(file, { hai: true, pairingDirectory: info.clientDirectory, sshTarget: 'synthetic@relay.invalid',
    identityFile: sshKey, knownHostsFile: hosts, localPort: await port(), tunnelPort: await port(), reconnect: false });
  return { file, config: await loadApplicationConfig(file, 'client') };
}
function tunnel(target = publisher.port) {
  const children = [];
  return { children, spawnProcess(_cmd, args, options) {
    assert.equal(options.shell, false);
    const child = new EventEmitter(), sockets = new Set(); child.stderr = new EventEmitter(); child.kills = 0; children.push(child);
    const server = net.createServer(a => {
      const b = net.connect(target, '127.0.0.1');
      for (const s of [a, b]) { sockets.add(s); s.on('error', () => { a.destroy(); b.destroy(); });
        s.once('close', () => { sockets.delete(s); a.destroy(); b.destroy(); }); }
      a.pipe(b).pipe(a);
    });
    let done = false;
    child.kill = () => { child.kills++; if (!done) { done = true; for (const s of sockets) s.destroy(); server.close(() => child.emit('close', 0)); } return true; };
    server.on('error', () => child.emit('close', 255)); server.listen(Number(args[args.indexOf('-L') + 1].split(':')[1]), '127.0.0.1');
    return child;
  } };
}
async function bridge(t, config, options = {}) {
  const signals = new EventEmitter(), h = tunnel(options.target); let heard;
  const listening = new Promise(resolve => { heard = resolve; });
  const task = runSharedBridge(config, { ...options, signals, runtimeOptions: { spawnProcess: h.spawnProcess },
    onEvent(e) { if (e.snapshot?.local.state === 'listening') heard(); } });
  const outcome = task.then(value => ({ value }), error => ({ error }));
  t.after(async () => { signals.emit('SIGTERM'); await outcome; });
  await Promise.race([listening, outcome.then(({ error }) => { if (error) throw error; })]);
  return { signals, h, task };
}
function tool() {
  let born; const started = new Promise(resolve => { born = resolve; });
  const child = new EventEmitter(); child.kills = 0;
  child.kill = () => { child.kills++; child.emit('exit', null, 'SIGTERM'); child.emit('close', null, 'SIGTERM'); return true; };
  const capture = {};
  return { child, started, capture, spawnProcess(command, args, options) { Object.assign(capture, { command, args, options }); born(); return child; } };
}
async function ready(config) { assert.equal((await querySharedBridge(config, { check: true })).snapshot.ready, true); }
async function alive(run, config) { assert.equal((await querySharedBridge(config)).snapshot.local.state, 'listening'); assert.equal(run.h.children.length, 1); assert.equal(run.h.children[0].kills, 0); }

test('two project tools share one bridge; cancelling one leaves the other and SSH alive', { timeout: 8000 }, async t => {
  const { file, config } = await client('two-tools'), run = await bridge(t, config); await ready(config);
  const one = tool(), two = tool(), s1 = new EventEmitter(), s2 = new EventEmitter(), events = [];
  const launch = (p, h, signals) => launchSharedAgent({ clientFile: file, project: p, userArgs: ['--help'] },
    { env, signals, onEvent: e => events.push(e), agentOptions: { spawnProcess: h.spawnProcess } });
  const a = launch(project, one, s1), b = launch(secondProject, two, s2);
  t.after(() => { s1.emit('SIGTERM'); s2.emit('SIGTERM'); });
  await Promise.all([one.started, two.started]);
  assert.equal(one.capture.options.cwd, project); assert.equal(two.capture.options.cwd, secondProject);
  for (const capture of [one.capture, two.capture]) {
    assert.ok(capture.args.includes('--approve-for-me'));
    assert.equal(capture.args.includes('--sandbox'), false);
    assert.equal(capture.options.env.HAI_BRIDGE_TOKEN, config.token); assert.equal(capture.options.shell, false);
    assert.equal(JSON.stringify(capture.args).includes(config.token), false); assert.equal(JSON.stringify(capture.args).includes(KEY), false);
    assert.equal(JSON.stringify(capture.args).includes(config.identityFile), false);
  }
  const before = posts; s1.emit('SIGINT'); s1.emit('SIGINT'); assert.equal(await a, 130);
  assert.equal(one.child.kills, 1); assert.equal(two.child.kills, 0); await alive(run, config);
  two.child.emit('exit', 0); two.child.emit('close', 0); assert.equal(await b, 0); assert.equal(posts, before);
  assert.equal(JSON.stringify(events).includes(config.token), false); assert.equal(s1.listenerCount('SIGINT'), 0); assert.equal(s2.listenerCount('SIGTERM'), 0);
  await alive(run, config);
});
test('normal, nonzero and spawn failure affect only the current tool; no tool replay', { timeout: 8000 }, async t => {
  const { file, config } = await client('exits'), run = await bridge(t, config); await ready(config);
  for (const exitCode of [0, 7]) {
    const h = tool(); const task = launchSharedAgent({ clientFile: file, project }, { env, agentOptions: { spawnProcess: h.spawnProcess } });
    await h.started; h.child.emit('exit', exitCode); h.child.emit('close', exitCode); assert.equal(await task, exitCode); await alive(run, config);
  }
  let starts = 0;
  await assert.rejects(launchSharedAgent({ clientFile: file, project }, { env, agentOptions: { spawnProcess() { starts++; throw new Error('SYNTHETIC-PRIVATE-ERROR'); } } }), { code: 'AGENT_START_FAILED' });
  assert.equal(starts, 1); await alive(run, config);
});
test('missing bridge does not bind HTTP/SSH or spawn a tool', async () => {
  const { file, config } = await client('missing'); let spawned = 0; const before = requests;
  await assert.rejects(launchSharedAgent({ clientFile: file, project }, { env, agentOptions: { spawnProcess() { spawned++; } } }), { code: 'LOCAL_BRIDGE_MISSING' });
  assert.equal(spawned, 0); assert.equal(requests, before); await assertPortFree(config.localPort); await assertPortFree(config.tunnelPort);
});
test('approved synthetic v2 HAI device launches independently without migrating identity', { timeout: 8000 }, async t => {
  const options = { hai: true, model: 'agent-model', upstreamUrl: 'http://127.0.0.1:' + upstream.address().port,
    upstreamAuthFile: path.join(root, 'auth.json'), sshTarget: 'synthetic@relay.invalid', identityFile: sshKey, knownHostsFile: hosts };
  const aInfo = await initializeDevicePublisher(path.join(root, 'v2-a'), options), a = await loadApplicationConfig(aInfo.serverFile, 'publisher');
  const invitation = path.join(root, 'v2-invitation.json'); await issueInvitation(a.deviceDirectory, invitation);
  const directory = path.join(root, 'profiles', 'v2'); await fs.mkdir(directory, { mode: 0o700 }); const file = path.join(directory, 'client.json');
  await initializeDeviceClient(file, { invitationFile: invitation, model: 'agent-model', label: 'synthetic B',
    sshTarget: options.sshTarget, identityFile: sshKey, knownHostsFile: hosts, localPort: await port(), tunnelPort: await port(), reconnect: false });
  const b = await loadApplicationConfig(file, 'client'), invite = JSON.parse(await fs.readFile(invitation));
  await registerDevice(a.deviceDirectory, a.pair.trust.instance_id, enrollmentRequest(invite, b.pair.identity, 'synthetic B'));
  await changeDeviceState(a.deviceDirectory, a.pair.trust.instance_id, b.pair.identity.device_id, 'approved');
  const service = await startDevicePublisher(a.pair, { config: a }); t.after(() => service.close());
  const identityBefore = await fs.readFile(path.join(b.deviceDirectory, 'identity.json'));
  const keyBefore = await fs.readFile(path.join(b.deviceDirectory, 'device.key'));
  const run = await bridge(t, b, { target: service.port }); await ready(b); const h = tool();
  const task = launchSharedAgent({ clientFile: file, project }, { env, agentOptions: { spawnProcess: h.spawnProcess } });
  await h.started; assert.equal(h.capture.options.env.HAI_BRIDGE_TOKEN, b.token);
  assert.equal(JSON.stringify(h.capture.args).includes(b.deviceDirectory), false);
  h.child.emit('exit', 0); h.child.emit('close', 0); assert.equal(await task, 0); await alive(run, b);
  assert.deepEqual(await fs.readFile(path.join(b.deviceDirectory, 'identity.json')), identityBefore);
  assert.deepEqual(await fs.readFile(path.join(b.deviceDirectory, 'device.key')), keyBefore);
});
test('missing installed executable fails before any bridge control request', async t => {
  const { file, config } = await client('no-tool'); let requestsSeen = 0;
  const s = http.createServer((req, res) => { requestsSeen++; req.resume(); res.end(); }); await listen(s, config.localPort); t.after(() => closeServer(s));
  await assert.rejects(launchSharedAgent({ clientFile: file, project }, { env: { PATH: path.join(root, 'absent-path') } }), { code: 'AGENT_NOT_INSTALLED' });
  assert.equal(requestsSeen, 0);
});
test('foreign and old bridges stay alive and receive no Bearer from the launcher', async t => {
  const { file, config } = await client('foreign'); const seen = [];
  const foreign = http.createServer((req, res) => { seen.push(req.headers); req.resume(); res.writeHead(200, { 'content-type': 'application/json' }).end('{}'); });
  await listen(foreign, config.localPort); t.after(() => closeServer(foreign));
  await assert.rejects(launchSharedAgent({ clientFile: file, project }, { env }), { code: 'LOCAL_BRIDGE_UNTRUSTED' });
  assert.ok(foreign.listening); assert.ok(seen.every(h => !h.authorization)); await assertPortFree(config.tunnelPort);
  const old = await client('legacy'), service = await startHaiClient(old.config.pair, { port: old.config.localPort, tlsPort: old.config.tunnelPort, token: old.config.token });
  t.after(() => service.close()); await assert.rejects(launchSharedAgent({ clientFile: old.file, project }, { env }), { code: 'LOCAL_BRIDGE_UNTRUSTED' });
  assert.ok(service.server.listening);
});
test('changed profile or secret cannot attach to the existing bridge', { timeout: 8000 }, async t => {
  const { file, config } = await client('changed'), run = await bridge(t, config); await ready(config);
  const original = await fs.readFile(file), raw = JSON.parse(original), before = requests;
  await fs.writeFile(file, JSON.stringify({ ...raw, relay_port: raw.relay_port + 1 }));
  await assert.rejects(launchSharedAgent({ clientFile: file, project }, { env }), { code: 'LOCAL_BRIDGE_UNTRUSTED' });
  await fs.writeFile(file, original);
  const accessFile = path.join(config.tlsDirectory, 'access.json'), originalAccess = await fs.readFile(accessFile), access = JSON.parse(originalAccess);
  await fs.writeFile(accessFile, JSON.stringify({ ...access, bridge_token: access.bridge_token + 'wrong' }));
  await assert.rejects(launchSharedAgent({ clientFile: file, project }, { env }), { code: 'LOCAL_BRIDGE_UNTRUSTED' });
  await fs.writeFile(accessFile, originalAccess); assert.equal(requests, before); await alive(run, config);
});
test('unready or missing model fails before tool spawn without ending bridge', { timeout: 8000 }, async t => {
  const { file, config } = await client('not-ready'); let checks = 0, spawns = 0;
  const run = await bridge(t, config, { stateOptions: { probeTls: async () => true, probeUpstream: async () => { checks++; return { model_count: 0, configured_model_available: false }; } } });
  await assert.rejects(launchSharedAgent({ clientFile: file, project }, { env, agentOptions: { spawnProcess() { spawns++; } } }), error => error.code === 'SHARED_NOT_READY' && error.reason === 'model_missing');
  assert.ok(checks >= 1); assert.equal(spawns, 0); await alive(run, config);
});
test('project symlinks, private ancestors and unknown agents are refused offline', async () => {
  const { file, config } = await client('project-validation'), linked = path.join(root, 'private-link'); await fs.symlink(config.tlsDirectory, linked);
  const before = requests;
  for (const p of [path.dirname(file), config.tlsDirectory, root, linked]) await assert.rejects(launchSharedAgent({ clientFile: file, project: p }, { env }), { code: 'PROJECT_PRIVATE' });
  for (const p of [path.join(root, 'missing-project'), file]) await assert.rejects(launchSharedAgent({ clientFile: file, project: p }, { env }), { code: 'PROJECT_INVALID' });
  await assert.rejects(launchSharedAgent({ agentId: 'cc', clientFile: file, project }, { env }), { code: 'AGENT_UNSUPPORTED' });
  assert.equal(requests, before);
});
test('startup cancellation and observer error never launch a tool or stop a bridge', { timeout: 8000 }, async t => {
  const { file, config } = await client('startup-cancel'), run = await bridge(t, config); await ready(config);
  const signals = new EventEmitter(); let spawns = 0;
  const task = launchSharedAgent({ clientFile: file, project }, { env, signals, agentOptions: { spawnProcess() { spawns++; } } });
  signals.emit('SIGINT'); assert.equal(await task, 130); assert.equal(spawns, 0); assert.equal(signals.listenerCount('SIGTERM'), 0);
  await assert.rejects(launchSharedAgent({ clientFile: file, project }, { env, onEvent() { throw new Error('SYNTHETIC-OBSERVER-SECRET'); } }), error => !error.message.includes('SYNTHETIC-OBSERVER-SECRET'));
  await alive(run, config);
});
test('bridge shutdown cancels an active synthetic SSE but never cross-terminal kills tools', { timeout: 8000 }, async t => {
  const { file, config } = await client('bridge-stop'), run = await bridge(t, config); await ready(config);
  const h = tool(), signals = new EventEmitter(); const task = launchSharedAgent({ clientFile: file, project }, { env, signals, agentOptions: { spawnProcess: h.spawnProcess } });
  t.after(() => signals.emit('SIGTERM')); await h.started; const before = posts;
  let closed;
  const finished = new Promise(resolve => { closed = resolve; });
  const req = http.request({ hostname: '127.0.0.1', port: config.localPort, path: '/openai/v1/responses', method: 'POST', headers: { authorization: 'Bearer ' + config.token } });
  req.on('error', closed); req.end();
  await new Promise(resolve => req.once('response', res => { res.on('error', () => {}); res.once('close', closed); res.once('data', resolve); res.resume(); }));
  assert.equal(active, 1); run.signals.emit('SIGINT'); assert.equal((await run.task).code, 130); await finished;
  for (let i = 0; i < 30 && active; i++) await pause(10);
  assert.equal(active, 0); assert.equal(posts, before + 1); assert.equal(h.child.kills, 0);
  h.child.emit('exit', 0); h.child.emit('close', 0); assert.equal(await task, 0);
  await assertPortFree(config.localPort); await assertPortFree(config.tunnelPort);
});
test('independent launch preserves explicit Windows read-only/backend and child env-only token', { timeout: 8000 }, async t => {
  const { file, config } = await client('windows-args'), run = await bridge(t, config); await ready(config);
  const h = tool(), task = launchSharedAgent({ clientFile: file, project, userArgs: ['exec', '--sandbox', 'read-only', '-c', 'windows.sandbox="elevated"', '--help'] },
    { env, agentOptions: { platform: 'win32', spawnProcess: h.spawnProcess } });
  await h.started; const args = h.capture.args;
  assert.ok(args.includes('read-only')); assert.ok(args.includes('windows.sandbox="elevated"')); assert.equal(args.includes('windows.sandbox="mxc"'), false); assert.equal(args.includes('workspace-write'), false);
  assert.equal(h.capture.options.env.HAI_BRIDGE_TOKEN, config.token); assert.equal(JSON.stringify(args).includes(config.token), false);
  h.child.emit('exit', 0); h.child.emit('close', 0); assert.equal(await task, 0); await alive(run, config);
});
test('status/duplicate CLI read only locally; explicit check returns safe failed snapshots', { timeout: 8000 }, async t => {
  const { file, config } = await client('status'), run = await bridge(t, config); await ready(config); const before = requests;
  let output = '', errors = ''; const io = { output: s => { output += s; }, errorOutput: s => { errors += s; } };
  assert.equal(await runHaib(['status', '--client-config', file, '--json'], io), 0); assert.equal(JSON.parse(output).ready, true); output = '';
  assert.equal(await runHaib(['--client-config', file, '--plain'], io), 0); assert.match(output, /不新增 SSH/); assert.equal(errors, ''); assert.equal(requests, before); await alive(run, config);
  const failed = await client('failed-status'); await bridge(t, failed.config, { stateOptions: { probeTls: async () => false } }); output = '';
  assert.equal(await runHaib(['status', '--client-config', failed.file, '--check', '--json'], io), 1);
  assert.equal(JSON.parse(output).tls.state, 'failed'); assert.equal(JSON.parse(output).ready, false);
  assert.equal(await readSharedStatus({ clientFile: file }).then(r => r.snapshot.local.state), 'listening');
});
test('source CLI help/version are offline; migration and runtime errors are safe', async () => {
  const poisoned = { ...env, HAI_BRIDGE_TOKEN: 'SYNTHETIC-POISON', HAI_UPSTREAM_API_KEY: 'SYNTHETIC-POISON' };
  for (const argv of [['--help'], ['codex', '--help'], ['--version'], ['version', '--json']]) {
    const { stdout, stderr } = await execute(process.execPath, [cli, ...argv], { cwd: project, env: poisoned });
    assert.equal(stderr, ''); assert.equal(stdout.includes('SYNTHETIC-POISON'), false);
  }
  const { file } = await client('cli-errors');
  for (const [argv, exit] of [[['--', 'SYNTHETIC-POISON'], 2], [['cc'], 2], [['codex', '--client-config', file, '--project', project], 1],
    [['status', '--client-config', path.join(root, 'SYNTHETIC-POISON'), '--json'], 1]]) {
    await assert.rejects(execute(process.execPath, [cli, ...argv], { cwd: project, env: poisoned }), error => error.code === exit && !error.stderr.includes('SYNTHETIC-POISON'));
  }
});
test('installed entry resolution checks files without executing shims or downloading', async () => {
  const dir = path.join(root, 'resolver'); await fs.mkdir(dir);
  const script = path.join(dir, 'codex.mjs'); await fs.writeFile(script, 'throw new Error("MUST_NOT_EXECUTE");');
  const resolved = await resolveCodexInvocation({ HAI_CODEX_EXECUTABLE: script });
  assert.equal(resolved.command, process.execPath); assert.deepEqual(resolved.prefix, [script]); assert.ok(Object.isFrozen(resolved.prefix));
  for (const file of [dir, 'relative.mjs', path.join(dir, 'missing')]) await assert.rejects(resolveCodexInvocation({ HAI_CODEX_EXECUTABLE: file }), { code: 'AGENT_NOT_INSTALLED' });
  const shim = path.join(dir, 'codex.cmd'); await fs.writeFile(shim, 'MUST_NOT_EXECUTE');
  await assert.rejects(resolveCodexInvocation({ HAI_CODEX_EXECUTABLE: shim }), { code: 'AGENT_NOT_INSTALLED' });
  const npmEntry = path.join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'); await fs.mkdir(path.dirname(npmEntry), { recursive: true }); await fs.writeFile(npmEntry, 'MUST_NOT_EXECUTE');
  assert.deepEqual((await resolveCodexInvocation({ Path: dir }, { platform: 'win32' })).prefix, [npmEntry]);
  if (process.platform !== 'win32') {
    const executable = path.join(dir, 'codex'); await fs.writeFile(executable, 'MUST_NOT_EXECUTE', { mode: 0o600 });
    await assert.rejects(resolveCodexInvocation({ PATH: dir }), { code: 'AGENT_NOT_INSTALLED' }); await fs.chmod(executable, 0o700);
    assert.equal((await resolveCodexInvocation({ PATH: dir })).command, executable);
  }
});

test('offline installed haib owns bridge only; two native CLI tools reuse it and exit independently',
  { timeout: 60000, skip: process.platform === 'win32' }, async t => {
  const { file, config } = await client('installed');
  const release = await buildRelease({ outputRoot: path.join(root, 'artifacts') }), prefix = path.join(root, "install one's");
  await execute(process.execPath, [process.env.npm_execpath, 'install', '--prefix', prefix, '--offline', '--ignore-scripts', '--no-audit', '--no-fund',
    '--cache', path.join(root, 'npm-cache'), release.archive], { cwd: project, timeout: 30000 });
  const installed = path.join(prefix, 'node_modules', 'hai-bridge', 'bin', 'haib.mjs');
  const legacy = path.join(prefix, 'node_modules', 'hai-bridge', 'bin', 'hai-bridge.mjs');
  const profile = path.join(root, 'installed-default'), fakeBin = path.join(root, 'fake-bin'); await fs.mkdir(fakeBin);
  const startsFile = path.join(root, 'synthetic-ssh-starts');
  await fs.writeFile(path.join(fakeBin, 'ssh'), '#!' + process.execPath + '\n' + [
    "import net from 'node:net'; import fs from 'node:fs';",
    'fs.appendFileSync(' + JSON.stringify(startsFile) + ',"start\\n");',
    "const args=process.argv, port=Number(args[args.indexOf('-L')+1].split(':')[1]), sockets=new Set();",
    'const server=net.createServer(a=>{const b=net.connect(' + publisher.port + ",'127.0.0.1');",
    "for(const s of [a,b]) { sockets.add(s); s.on('error',()=>{a.destroy();b.destroy();}); s.once('close',()=>{sockets.delete(s);a.destroy();b.destroy();}); }",
    'a.pipe(b).pipe(a);});', "server.listen(port,'127.0.0.1');",
    "process.on('SIGTERM',()=>{for(const s of sockets)s.destroy();server.close(()=>process.exit(0));});",
  ].join('\n'), { mode: 0o700 });
  const stub = path.join(root, "tool one's.mjs"); await fs.writeFile(stub, [
    'const args=process.argv.slice(2);',
    'console.log(JSON.stringify({synthetic:true,cwd:process.cwd(),help:args.includes("--help"),hasToken:!!process.env.HAI_BRIDGE_TOKEN}));',
    'if(args.includes("--synthetic-exit-seven")) process.exit(7);',
    'setInterval(()=>{},1000); process.on("SIGTERM",()=>process.exit(0));',
  ].join('\n'));
  const nativeEnv = { ...env, PATH: fakeBin + path.delimiter + process.env.PATH, HAI_CODEX_EXECUTABLE: stub };
  await execute(process.execPath, [legacy, 'use-client', '--client-config', file, '--profile-dir', profile], { cwd: project });
  function native(argv, cwd) {
    const child = spawn(process.execPath, [installed, ...argv], { cwd, env: nativeEnv, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const result = { child, stdout: '', stderr: '', closed: false };
    child.stdout.on('data', b => { result.stdout += b; }); child.stderr.on('data', b => { result.stderr += b; });
    result.outcome = new Promise((resolve, reject) => { child.once('error', reject); child.once('close', (code, signal) => { result.closed = true; resolve({ code, signal }); }); });
    t.after(async () => { if (!result.closed) child.kill('SIGTERM'); await result.outcome; }); return result;
  }
  async function marker(value, field, pattern) {
    for (let i = 0; i < 300; i++) {
      if (pattern.test(value[field])) return;
      if (value.closed) assert.fail('synthetic native process exited before marker: ' + value.stderr);
      await pause(10);
    }
    assert.fail('synthetic native marker timed out');
  }
  const beforePosts = posts, owner = native(['--profile-dir', profile, '--json'], project);
  await marker(owner, 'stdout', /"state":"starting"/); await ready(config);
  const one = native(['codex', '--profile-dir', profile, '--', '--help'], project);
  const two = native(['codex', '--profile-dir', profile, '--', '--help'], secondProject);
  await Promise.all([marker(one, 'stdout', /"synthetic":true/), marker(two, 'stdout', /"synthetic":true/)]);
  for (const [value, cwd] of [[one, project], [two, secondProject]]) {
    const data = JSON.parse(value.stdout.trim()); assert.equal(data.cwd, cwd); assert.equal(data.hasToken, true); assert.equal(data.help, true);
  }
  one.child.kill('SIGINT'); assert.equal((await one.outcome).code, 130); assert.equal(two.closed, false); assert.equal(owner.closed, false);
  const seven = await execute(process.execPath, [installed, 'codex', '--profile-dir', profile, '--', '--synthetic-exit-seven'], { cwd: project, env: nativeEnv }).then(() => assert.fail('must exit seven'), error => error);
  assert.equal(seven.code, 7); assert.equal(owner.closed, false); assert.equal(two.closed, false);
  const count = requests;
  const status = await execute(process.execPath, [installed, 'status', '--profile-dir', profile, '--json'], { cwd: secondProject, env: nativeEnv }); assert.equal(JSON.parse(status.stdout).local.state, 'listening');
  const duplicate = await execute(process.execPath, [installed, '--profile-dir', profile, '--json'], { cwd: secondProject, env: nativeEnv }); assert.equal(JSON.parse(duplicate.stdout).state, 'already_running');
  assert.equal(requests, count); assert.equal((await fs.readFile(startsFile, 'utf8')).trim().split('\n').length, 1); assert.equal(posts, beforePosts);
  owner.child.kill('SIGINT'); assert.equal((await owner.outcome).code, 130); assert.equal(two.closed, false);
  const persisted = JSON.parse(await fs.readFile(path.join(profile, 'runtime', JSON.parse(status.stdout).profile_digest, 'metrics.json')));
  assert.equal(persisted.cumulative.requests.model.received, 0); assert.ok(persisted.cumulative.requests.probe.received >= 2);
  await assert.rejects(fs.access(path.join(profile, 'runtime', JSON.parse(status.stdout).profile_digest, '.writer.lock')), { code: 'ENOENT' });
  two.child.kill('SIGTERM'); assert.equal((await two.outcome).code, 130);
  assert.equal((owner.stdout + owner.stderr + one.stdout + one.stderr + two.stdout + two.stderr).includes(config.token), false);
  await assertPortFree(config.localPort); await assertPortFree(config.tunnelPort);
});
