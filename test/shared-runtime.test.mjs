import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { initializeApplicationPublisher, initializeApplicationClient, loadApplicationConfig } from '../src/app-config.mjs';
import { startHaiPublisher, startHaiClient, listen, closeServer } from '../src/app-transport.mjs';
import { assertPortFree } from '../src/app-runtime.mjs';
import { initializeDevicePublisher, initializeDeviceClient } from '../src/device-config.mjs';
import { issueInvitation, registerDevice, enrollmentRequest, changeDeviceState } from '../src/device-registry.mjs';
import { startDevicePublisher } from '../src/device-transport.mjs';
import { runSharedBridge, querySharedBridge } from '../src/runtime/shared-bridge.mjs';
import { createLocalControl, boundedLoopbackJson } from '../src/runtime/local-http.mjs';
import { canonicalLocalJson, createLocalHello, createLocalRequest, LOCAL_ROUTES } from '../src/runtime/local-protocol.mjs';
import { rawRequest, availablePorts } from './helpers.mjs';

let directory, info, publisher, upstream, sshKey, hosts, count = 0;
const seen = [], privateKey = 'SYNTHETIC-HAI-KEY-ONLY';
before(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'hai-shared-tests-'));
  sshKey = path.join(directory, 'ssh.key'); hosts = path.join(directory, 'known_hosts');
  await fs.writeFile(sshKey, 'synthetic SSH only', { mode: 0o600 }); await fs.writeFile(hosts, '# synthetic', { mode: 0o600 });
  const auth = path.join(directory, 'auth.json'); await fs.writeFile(auth, JSON.stringify({ OPENAI_API_KEY: privateKey }), { mode: 0o600 });
  upstream = http.createServer((req, res) => {
    count++; seen.push({ method: req.method, route: req.url }); assert.equal(req.headers.authorization, 'Bearer ' + privateKey);
    req.resume(); res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'shared-model' }] }));
  });
  info = await initializeApplicationPublisher(path.join(directory, 'a'), { hai: true, model: 'shared-model',
    upstreamUrl: 'http://127.0.0.1:' + await listen(upstream), upstreamAuthFile: auth,
    sshTarget: 'synthetic@relay.invalid', identityFile: sshKey, knownHostsFile: hosts });
  const config = await loadApplicationConfig(info.serverFile, 'publisher'); publisher = await startHaiPublisher(config.pair, { config });
});
after(async () => { await publisher?.close(); await closeServer(upstream); if (directory) await fs.rm(directory, { recursive: true, force: true }); });
async function freePort() { return (await availablePorts(1))[0]; }
async function client(name) {
  const file = path.join(directory, name + '.json');
  await initializeApplicationClient(file, { hai: true, pairingDirectory: info.clientDirectory, sshTarget: 'synthetic@relay.invalid',
    identityFile: sshKey, knownHostsFile: hosts, localPort: await freePort(), tunnelPort: await freePort(), reconnect: false });
  return { file, config: await loadApplicationConfig(file, 'client') };
}
function tcpHarness(target = publisher.port) {
  const children = [];
  return { children, spawnProcess(_command, args, options) {
    assert.equal(options.shell, false);
    const child = new EventEmitter(); child.stderr = new EventEmitter(); children.push(child);
    const sockets = new Set(); let stopped = false;
    const server = net.createServer(incoming => {
      const outgoing = net.connect(target, '127.0.0.1');
      for (const s of [incoming, outgoing]) { sockets.add(s); s.on('error', () => { incoming.destroy(); outgoing.destroy(); });
        s.once('close', () => { sockets.delete(s); incoming.destroy(); outgoing.destroy(); }); }
      incoming.pipe(outgoing).pipe(incoming);
    });
    child.finish = (code = 0, reason = '') => {
      if (stopped) return; stopped = true; if (reason) child.stderr.emit('data', reason);
      for (const s of sockets) s.destroy(); server.close(() => child.emit('close', code));
    };
    child.kill = () => { child.finish(); return true; };
    server.on('error', () => child.emit('close', 255)); server.listen(Number(args[args.indexOf('-L') + 1].split(':')[1]), '127.0.0.1');
    return child;
  } };
}
async function launch(t, config, options = {}) {
  const signals = new EventEmitter(), events = [], harness = options.harness || tcpHarness(); let listening;
  const heard = new Promise(resolve => { listening = resolve; });
  const task = runSharedBridge(config, { ...options, signals, runtimeOptions: { spawnProcess: harness.spawnProcess, ...options.runtimeOptions },
    onEvent(event) { events.push(event); if (event.snapshot?.local.state === 'listening') listening(); options.onEvent?.(event); } });
  const outcome = task.then(value => ({ value }), error => ({ error }));
  t.after(async () => { signals.emit('SIGTERM'); await outcome; });
  await Promise.race([heard, outcome.then(result => { if (result.error) throw result.error; })]);
  return { signals, events, harness, task, outcome };
}
async function signedRequest(config, route = LOCAL_ROUTES.status) {
  const proof = (await boundedLoopbackJson(config.localPort, LOCAL_ROUTES.identity, { body: createLocalHello() })).body;
  return createLocalRequest(config.token, proof, route);
}
const post = (config, route, body, headers = {}) => rawRequest('http://127.0.0.1:' + config.localPort + route,
  { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : canonicalLocalJson(body) });

test('shared bridge is ready via bounded GETs; local status and duplicate never probe HAI', { timeout: 5000 }, async t => {
  const { config } = await client('normal'), run = await launch(t, config);
  const ready = await querySharedBridge(config, { check: true }); assert.equal(ready.snapshot.ready, true);
  const before = count;
  for (let i = 0; i < 3; i++) assert.equal((await querySharedBridge(config)).snapshot.ready, true);
  const duplicate = await runSharedBridge(config, { runtimeOptions: { spawnProcess() { assert.fail('duplicate spawned SSH'); } } });
  assert.equal(duplicate.alreadyRunning, true); assert.equal(duplicate.code, 0); assert.equal(count, before); assert.equal(run.harness.children.length, 1);
  assert.equal(JSON.stringify(run.events).includes(privateKey), false); assert.equal(JSON.stringify(run.events).includes(config.token), false);
  run.signals.emit('SIGINT'); run.signals.emit('SIGINT'); const result = await run.task; assert.equal(result.code, 130);
  assert.equal(result.snapshot.cleanup.remote_release, 'not_checked'); await assertPortFree(config.localPort); await assertPortFree(config.tunnelPort);
  assert.equal(run.signals.listenerCount('SIGTERM'), 0); assert.equal(run.signals.listenerCount('SIGINT'), 0);
  assert.ok(seen.every(request => request.method === 'GET' && request.route === '/openai/v1/models'));
});
test('unknown listener, wrong profile and wrong token are never adopted or given Bearer', { timeout: 5000 }, async t => {
  const { config } = await client('foreign'), headers = [];
  const foreign = http.createServer((req, res) => { headers.push(req.headers); req.resume(); res.writeHead(200, { 'content-type': 'application/json' }).end('{"ordinary":true}'); });
  await listen(foreign, config.localPort); t.after(() => closeServer(foreign));
  await assert.rejects(runSharedBridge(config, { runtimeOptions: { spawnProcess() { assert.fail('foreign spawned'); } } }));
  assert.ok(foreign.listening); assert.ok(headers.every(h => h.authorization === undefined));
  const owner = await client('mismatch'), run = await launch(t, owner.config); await querySharedBridge(owner.config, { check: true });
  for (const altered of [{ ...owner.config, model: 'different' }, { ...owner.config, token: owner.config.token + 'wrong' }]) {
    await assert.rejects(runSharedBridge(altered, { runtimeOptions: { spawnProcess() { assert.fail('mismatch spawned'); } } }));
  }
  assert.equal(run.harness.children.length, 1); assert.equal((await querySharedBridge(owner.config)).snapshot.ready, true);
});
test('HTTP control isolates paths, binds method/route, rejects bad MAC and replay without upstream traffic', { timeout: 5000 }, async t => {
  const { config } = await client('control'), run = await launch(t, config); await querySharedBridge(config, { check: true });
  const before = count, request = await signedRequest(config);
  assert.equal((await post(config, LOCAL_ROUTES.check, request)).status, 403);
  assert.equal((await post(config, LOCAL_ROUTES.status, { ...request, mac: '0'.repeat(64) })).status, 403);
  assert.equal((await post(config, LOCAL_ROUTES.status, request)).status, 200);
  assert.equal((await post(config, LOCAL_ROUTES.status, request)).status, 403);
  for (const route of ['/_haib/local/v1/stop', '/_haib/local/v1/status?url=evil', '/_haib/local/v2/status']) {
    assert.equal((await post(config, route, {})).status, 404);
  }
  assert.equal((await rawRequest('http://127.0.0.1:' + config.localPort + LOCAL_ROUTES.identity)).status, 405);
  assert.equal((await post(config, LOCAL_ROUTES.identity, createLocalHello(), { origin: 'https://evil.invalid' })).status, 400);
  assert.equal(count, before); assert.equal(run.harness.children.length, 1);
});
test('bad canonical/oversized bodies are bounded and ordinary authenticated requests still work', { timeout: 5000 }, async t => {
  const { config } = await client('oversize'); await launch(t, config); await querySharedBridge(config, { check: true });
  assert.equal((await post(config, LOCAL_ROUTES.identity, ' {"protocol":1}')).status, 400);
  assert.equal((await post(config, LOCAL_ROUTES.identity, 'x'.repeat(17000))).status, 413);
  const response = await rawRequest('http://127.0.0.1:' + config.localPort + '/openai/v1/models', { headers: { authorization: 'Bearer ' + config.token } });
  assert.equal(response.status, 200);
  assert.equal((await rawRequest('http://127.0.0.1:' + config.localPort + '/openai/v1/models')).status, 401);
});
test('control global rate and partial-body deadline do not forward or buffer indefinitely', { timeout: 5000 }, async t => {
  const { config } = await client('rate');
  const control = createLocalControl({ token: config.token, context: { instance_id: 'a'.repeat(64), profile_digest: 'b'.repeat(64), origin: 'http://127.0.0.1:' + config.localPort },
    snapshot: () => ({}), check: async () => ({}), monotonic: () => 0, readTimeoutMs: 20 });
  const server = http.createServer(control.handle); await listen(server, config.localPort); t.after(async () => { await control.close(); await closeServer(server); });
  for (let i = 0; i < 32; i++) assert.equal((await post(config, LOCAL_ROUTES.identity, createLocalHello())).status, 200);
  assert.equal((await post(config, LOCAL_ROUTES.identity, createLocalHello())).status, 429);
  const other = await client('slow');
  const slow = createLocalControl({ token: other.config.token, context: { instance_id: 'a'.repeat(64), profile_digest: 'b'.repeat(64), origin: 'http://127.0.0.1:' + other.config.localPort },
    snapshot: () => ({}), check: async () => ({}), readTimeoutMs: 20 });
  const slowServer = http.createServer(slow.handle); await listen(slowServer, other.config.localPort); t.after(async () => { await slow.close(); await closeServer(slowServer); });
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: other.config.localPort, method: 'POST', path: LOCAL_ROUTES.identity, headers: { 'content-type': 'application/json', 'content-length': 100 } }, res => { res.resume(); res.once('end', () => resolve(res.statusCode)); });
    req.once('error', reject); req.write('{');
  });
  assert.equal(status, 400);
});
test('occupied tunnel and legacy HTTP are left alive, without SSH or silent protocol downgrade', { timeout: 5000 }, async t => {
  const { config } = await client('old'), old = await startHaiClient(config.pair, { port: config.localPort, tlsPort: config.tunnelPort, token: config.token });
  t.after(() => old.close()); await assert.rejects(runSharedBridge(config, { runtimeOptions: { spawnProcess() { assert.fail('old instance spawned'); } } })); assert.ok(old.server.listening);
  const busy = await client('busy-tunnel'), foreign = net.createServer(); await listen(foreign, busy.config.tunnelPort); t.after(() => closeServer(foreign));
  await assert.rejects(runSharedBridge(busy.config, { runtimeOptions: { spawnProcess() { assert.fail('busy tunnel spawned'); } } }), { code: 'EADDRINUSE' });
  assert.ok(foreign.listening); await assertPortFree(busy.config.localPort);
});
test('SSH retry invalidates old readiness and new attempt restores it without POST replay', { timeout: 5000 }, async t => {
  const { config } = await client('retry'); config.reconnect = true; config.maxRetries = 1;
  const run = await launch(t, config, { runtimeOptions: { pause: () => pause(50) } }); await querySharedBridge(config, { check: true });
  run.harness.children[0].finish(255, 'connection reset SYNTHETIC-PRIVATE-STDERR');
  await pause(100); const next = await querySharedBridge(config, { check: true });
  assert.equal(next.snapshot.ready, true); assert.equal(next.snapshot.ssh.attempt, 2); assert.equal(run.harness.children.length, 2);
  assert.equal(JSON.stringify(run.events).includes('SYNTHETIC-PRIVATE-STDERR'), false); assert.ok(seen.every(request => request.method === 'GET'));
});
test('observer failure, startup cancellation and SSH stop timeout clean own HTTP without claiming remote release', { timeout: 5000 }, async t => {
  const { config } = await client('observer'), harness = tcpHarness();
  await assert.rejects(runSharedBridge(config, { runtimeOptions: { spawnProcess: harness.spawnProcess }, onEvent(event) { if (event.snapshot.local.state === 'listening') throw new Error('PRIVATE-OBSERVER'); } }), { code: 'OBSERVER_ERROR' });
  assert.equal(harness.children.length, 0); await assertPortFree(config.localPort);
  const second = await client('cancel'), signals = new EventEmitter();
  const cancelled = await runSharedBridge(second.config, { signals, stateOptions: { probeTls: () => new Promise(() => {}) },
    onEvent(event) { if (event.snapshot.local.state === 'listening') signals.emit('SIGINT'); }, runtimeOptions: { spawnProcess() { assert.fail('cancelled startup spawned'); } } });
  assert.equal(cancelled.code, 130); await assertPortFree(second.config.localPort);
  const third = await client('stop-timeout'), stalledSignals = new EventEmitter(), kills = [], events = [];
  await assert.rejects(runSharedBridge(third.config, { signals: stalledSignals, stateOptions: { probeTls: () => new Promise(() => {}) }, onEvent: e => events.push(e),
    runtimeOptions: { childStopOptions: { graceMs: 10, killMs: 10 }, spawnProcess() {
      const child = new EventEmitter(); child.pid = 999999; child.stderr = new EventEmitter(); child.kill = name => { kills.push(name); return true; };
      queueMicrotask(() => stalledSignals.emit('SIGINT')); return child;
    } } }), { code: 'SSH_STOP_TIMEOUT' });
  assert.deepEqual(kills, ['SIGTERM', 'SIGKILL']); await assertPortFree(third.config.localPort);
  assert.equal(events.at(-1).snapshot.cleanup.owned_ssh, 'not_confirmed'); assert.equal(events.at(-1).snapshot.cleanup.remote_release, 'not_checked');
});
test('two actual processes compete for one HTTP owner and only one SSH stub', { timeout: 10000 }, async t => {
  const { config, file } = await client('process-race');
  const stub = path.join(directory, 'tcp-stub.mjs'), runner = path.join(directory, 'shared-runner.mjs');
  await fs.writeFile(stub, `import net from 'node:net'; const sockets=new Set(); const server=net.createServer(a=>{const b=net.connect(Number(process.argv[3]),'127.0.0.1'); for(const s of [a,b]){sockets.add(s); s.on('error',()=>{a.destroy();b.destroy();});s.once('close',()=>{sockets.delete(s);a.destroy();b.destroy();});}a.pipe(b).pipe(a);});const stop=()=>{for(const s of sockets)s.destroy();server.close(()=>process.exit(0));};process.once('SIGTERM',stop);process.once('SIGINT',stop);server.listen(Number(process.argv[2]),'127.0.0.1');`);
  const runtime = pathToFileURL(fileURLToPath(new URL('../src/runtime/shared-bridge.mjs', import.meta.url))).href;
  const loader = pathToFileURL(fileURLToPath(new URL('../src/app-config.mjs', import.meta.url))).href;
  await fs.writeFile(runner, `import {spawn} from 'node:child_process'; import {EventEmitter} from 'node:events'; import {loadApplicationConfig} from ${JSON.stringify(loader)}; import {runSharedBridge} from ${JSON.stringify(runtime)}; const signals=new EventEmitter();process.on('message',value=>{if(value==='stop')signals.emit('SIGTERM');});const c=await loadApplicationConfig(process.argv[2],'client');let spawns=0;const result=await runSharedBridge(c,{signals,onEvent:e=>console.log(JSON.stringify(e)),runtimeOptions:{spawnProcess(_c,args){spawns++;return spawn(process.execPath,[${JSON.stringify(stub)},args[args.indexOf('-L')+1].split(':')[1],process.argv[3]],{stdio:['ignore','ignore','pipe'],shell:false});}}});console.log(JSON.stringify({result,spawns}));process.disconnect();`);
  const processes = [0, 1].map(() => {
    const child = spawn(process.execPath, [runner, file, String(publisher.port)], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    const item = { child, lines: [], stderr: '' }; let pending = '';
    child.stdout.on('data', data => { pending += data; const lines = pending.split(String.fromCharCode(10)); pending = lines.pop(); for (const line of lines) if (line) item.lines.push(JSON.parse(line)); });
    child.stderr.on('data', data => { item.stderr += data; }); item.closed = new Promise(resolve => child.once('close', resolve)); return item;
  });
  t.after(async () => {
    for (const item of processes) if (item.child.exitCode === null && item.child.connected) item.child.send('stop');
    await Promise.race([Promise.all(processes.map(item => item.closed)), pause(3000)]);
    for (const item of processes) if (item.child.exitCode === null) item.child.kill('SIGTERM');
    await Promise.all(processes.map(item => item.closed));
  });
  for (let i = 0; i < 100 && !processes.some(item => item.lines.some(line => line.result?.alreadyRunning)); i++) await pause(30);
  const duplicate = processes.find(item => item.lines.some(line => line.result?.alreadyRunning)); assert.ok(duplicate); await duplicate.closed;
  assert.equal(duplicate.lines.at(-1).spawns, 0);
  const owner = processes.find(item => item !== duplicate); assert.equal((await querySharedBridge(config, { check: true })).snapshot.ready, true);
  owner.child.send('stop'); await owner.closed; assert.equal(owner.lines.at(-1).spawns, 1);
  assert.equal(owner.lines.at(-1).result.code, 130); assert.equal(processes.every(item => !item.stderr), true);
  await assertPortFree(config.localPort); await assertPortFree(config.tunnelPort);
});

test('approved v2 device mock uses the same shared control and authentication stays on its existing path', { timeout: 5000 }, async t => {
  const options = { sshTarget: 'synthetic@relay.invalid', identityFile: sshKey, knownHostsFile: hosts };
  const initialized = await initializeDevicePublisher(path.join(directory, 'v2'), { ...options, mock: true });
  const a = await loadApplicationConfig(initialized.serverFile, 'publisher');
  const invitation = path.join(directory, 'v2-invitation.json'); await issueInvitation(a.deviceDirectory, invitation);
  const file = path.join(directory, 'v2-client.json');
  await initializeDeviceClient(file, { ...options, invitationFile: invitation, label: 'synthetic B', localPort: await freePort(), tunnelPort: await freePort() });
  const b = await loadApplicationConfig(file, 'client'), invite = JSON.parse(await fs.readFile(invitation, 'utf8'));
  await registerDevice(a.deviceDirectory, a.pair.trust.instance_id, enrollmentRequest(invite, b.pair.identity, 'synthetic B'));
  await changeDeviceState(a.deviceDirectory, a.pair.trust.instance_id, b.pair.identity.device_id, 'approved');
  const service = await startDevicePublisher(a.pair, { config: a }); t.after(() => service.close());
  const run = await launch(t, b, { harness: tcpHarness(service.port) });
  assert.equal((await querySharedBridge(b, { check: true })).snapshot.ready, true);
  const requests = service.stats.requests; await querySharedBridge(b);
  assert.equal(service.stats.requests, requests); assert.equal(run.harness.children.length, 1);
  assert.equal((await runSharedBridge(b)).alreadyRunning, true);
  // Synthetic model stream only: shared shutdown cancels its existing outgoing request.
  const stream = await fetch('http://127.0.0.1:' + b.localPort + '/openai/v1/responses',
    { method: 'POST', headers: { authorization: 'Bearer ' + b.token, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(stream.status, 200); const reader = stream.body.getReader(); await reader.read();
  assert.equal(service.stats.activeStreams, 1); run.signals.emit('SIGTERM'); await run.task;
  await reader.read().catch(() => {}); await pause(30);
  assert.equal(service.stats.activeStreams, 0); assert.equal(service.stats.cancelledStreams, 1);
  assert.equal(service.stats.requests, requests + 1, 'No replay of synthetic POST on shutdown');
});
test('wrong TLS identity fails readiness without any model GET or inferred certificate explanation', { timeout: 5000 }, async t => {
  const { config } = await client('bad-tls'); config.pair = { ...config.pair, server_pin: '0'.repeat(64) };
  const before = count; await launch(t, config, { stateOptions: { tlsWaitMs: 100, checkTimeoutMs: 1000 } });
  const result = await querySharedBridge(config, { check: true });
  assert.equal(result.status, 503); assert.equal(result.snapshot.ready, false); assert.equal(result.snapshot.end_to_end.reason, 'tls_unavailable');
  assert.equal(count, before);
});
test('pending controls are capped and an independently stalled check has a bounded deadline', { timeout: 5000 }, async t => {
  const { config } = await client('pending-control');
  const context = { instance_id: 'a'.repeat(64), profile_digest: 'b'.repeat(64), origin: 'http://127.0.0.1:' + config.localPort };
  const control = createLocalControl({ token: config.token, context, snapshot: () => ({}), check: () => new Promise(() => {}), readTimeoutMs: 1000, checkTimeoutMs: 1000 });
  const server = http.createServer(control.handle); await listen(server, config.localPort); t.after(async () => { await control.close(); await closeServer(server); });
  const pending = [];
  for (let i = 0; i < 8; i++) {
    const req = http.request({ host: '127.0.0.1', port: config.localPort, path: LOCAL_ROUTES.identity, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': 100 } });
    req.on('error', () => {}); req.on('response', res => res.resume()); req.write('{'); pending.push(req);
  }
  await pause(30); assert.equal((await post(config, LOCAL_ROUTES.identity, createLocalHello())).status, 429);
  await control.close(); for (const req of pending) req.destroy();
  const other = await client('check-deadline');
  const control2 = createLocalControl({ token: other.config.token, context: { ...context, origin: 'http://127.0.0.1:' + other.config.localPort }, snapshot: () => ({}),
    check: () => new Promise(() => {}), checkTimeoutMs: 30 });
  const server2 = http.createServer(control2.handle); await listen(server2, other.config.localPort); t.after(async () => { await control2.close(); await closeServer(server2); });
  assert.equal((await post(other.config, LOCAL_ROUTES.check, await signedRequest(other.config, LOCAL_ROUTES.check))).status, 503);
});
test('publisher-only role and public v1 mock cannot claim trusted shared identity', async () => {
  const { config } = await client('private-required');
  await assert.rejects(runSharedBridge({ ...config, role: 'publisher' }), { code: 'SHARED_PRIVATE_TOKEN_REQUIRED' });
  await assert.rejects(runSharedBridge({ ...config, mode: 'mock' }), { code: 'SHARED_PRIVATE_TOKEN_REQUIRED' });
});
test('exhausted SSH retry and local close failure retain honest cleanup state', { timeout: 5000 }, async t => {
  const { config } = await client('exhausted'); config.reconnect = true; config.maxRetries = 0;
  const run = await launch(t, config);
  for (let i = 0; i < 10 && !run.harness.children.length; i++) await pause(10);
  run.harness.children[0].finish(255, 'connection lost PRIVATE'); const result = await run.task;
  assert.equal(result.code, 1); assert.equal(result.snapshot.ssh.state, 'retry_exhausted'); assert.equal(result.snapshot.ready, false);
  await assertPortFree(config.localPort); await assertPortFree(config.tunnelPort);
  const other = await client('close-failure'), signals = new EventEmitter(), events = [];
  await assert.rejects(runSharedBridge(other.config, { signals, onEvent(event) { events.push(event); if (event.snapshot.local.state === 'listening') signals.emit('SIGTERM'); },
    runtimeOptions: { async startClient(pair, options) { const service = await startHaiClient(pair, options); return { ...service, async close() { await service.close(); throw new Error('PRIVATE-CLOSE'); } }; } } }), { code: 'LOCAL_STOP_ERROR' });
  assert.equal(events.at(-1).snapshot.local.state, 'not_confirmed'); assert.equal(events.at(-1).snapshot.phase, 'cleanup_failed');
  assert.equal(JSON.stringify(events).includes('PRIVATE-CLOSE'), false); await assertPortFree(other.config.localPort);
});
