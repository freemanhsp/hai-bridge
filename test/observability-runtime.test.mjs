import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { gzipSync } from 'node:zlib';
import { setTimeout as pause } from 'node:timers/promises';
import { initializeApplicationPublisher, initializeApplicationClient, loadApplicationConfig } from '../src/app-config.mjs';
import { startHaiPublisher, listen, closeServer } from '../src/app-transport.mjs';
import { assertPortFree } from '../src/app-runtime.mjs';
import { initializeDevicePublisher, initializeDeviceClient } from '../src/device-config.mjs';
import { issueInvitation, registerDevice, enrollmentRequest, changeDeviceState } from '../src/device-registry.mjs';
import { startDevicePublisher } from '../src/device-transport.mjs';
import { runSharedBridge, querySharedBridge } from '../src/runtime/shared-bridge.mjs';
import { localProfileDigest } from '../src/runtime/local-protocol.mjs';
import { rawRequest } from './helpers.mjs';
import { createPanel, LEAVE_PANEL } from '../src/ui/panel.mjs';

let root, info, publisher, upstream, sshKey, hosts, upstreamRequests = 0, posts = 0, streams = 0;
const KEY = 'SYNTHETIC-OBSERVABILITY-KEY', secret = 'SYNTHETIC-PAYLOAD-MUST-NOT-PERSIST', compressed = gzipSync(Buffer.from('synthetic compressed 中文'));
before(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hai-observation-tests-')));
  sshKey = path.join(root, 'ssh.key'); hosts = path.join(root, 'hosts');
  await fs.writeFile(sshKey, 'synthetic', { mode: 0o600 }); await fs.writeFile(hosts, '# synthetic', { mode: 0o600 });
  const auth = path.join(root, 'auth.json'); await fs.writeFile(auth, JSON.stringify({ OPENAI_API_KEY: KEY }), { mode: 0o600 });
  upstream = http.createServer((req, res) => {
    upstreamRequests++; if (req.method === 'POST') posts++; assert.equal(req.headers.authorization, 'Bearer ' + KEY);
    if (req.method === 'GET') { req.resume(); res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'observed-model' }] })); return; }
    const url = new URL(req.url, 'http://synthetic.invalid');
    if (url.searchParams.get('case') === 'stream') {
      req.resume(); streams++; res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: "' + secret + '"\n\n');
      const timer = setInterval(() => res.write(': tick\n\n'), 25); res.once('close', () => { clearInterval(timer); streams--; }); return;
    }
    const parts = []; req.on('data', chunk => parts.push(chunk)); req.on('end', () => {
      const kind = url.searchParams.get('case');
      if (kind === 'gzip') { res.writeHead(200, { 'content-encoding': 'gzip', 'content-type': 'application/json' }).end(compressed); return; }
      if (kind === '429' || kind === '503') { res.writeHead(Number(kind), { 'content-type': 'application/json', 'retry-after': '7' }).end('{"synthetic":true}'); return; }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ echo: Buffer.concat(parts).toString('utf8') }));
    });
  });
  info = await initializeApplicationPublisher(path.join(root, 'a'), { hai: true, model: 'observed-model',
    upstreamUrl: 'http://127.0.0.1:' + await listen(upstream), upstreamAuthFile: auth,
    sshTarget: 'synthetic@relay.invalid', identityFile: sshKey, knownHostsFile: hosts });
  const config = await loadApplicationConfig(info.serverFile, 'publisher'); publisher = await startHaiPublisher(config.pair, { config });
});
after(async () => { await publisher?.close(); await closeServer(upstream); await fs.rm(root, { recursive: true, force: true }); });
async function port() { const s = net.createServer(), p = await listen(s); await closeServer(s); return p; }
async function client(name) {
  const directory = path.join(root, name); await fs.mkdir(directory, { mode: 0o700 }); const file = path.join(directory, 'client.json');
  await initializeApplicationClient(file, { hai: true, pairingDirectory: info.clientDirectory, sshTarget: 'synthetic@relay.invalid', identityFile: sshKey,
    knownHostsFile: hosts, localPort: await port(), tunnelPort: await port(), reconnect: false });
  const config = await loadApplicationConfig(file, 'client'); return { file, config, historyRoot: path.join(root, name + '-history') };
}
function harness(target) {
  const children = [];
  return { children, spawnProcess(_cmd, args) {
    const child = new EventEmitter(), sockets = new Set(); child.stderr = new EventEmitter(); children.push(child);
    const server = net.createServer(a => { const b = net.connect(target, '127.0.0.1');
      for (const s of [a, b]) { sockets.add(s); s.on('error', () => { a.destroy(); b.destroy(); }); s.once('close', () => { sockets.delete(s); a.destroy(); b.destroy(); }); }
      a.pipe(b).pipe(a);
    });
    let stopped = false; child.kill = () => { if (!stopped) { stopped = true; for (const s of sockets) s.destroy(); server.close(() => child.emit('close', 0)); } return true; };
    server.on('error', () => child.emit('close', 255)); server.listen(Number(args[args.indexOf('-L') + 1].split(':')[1]), '127.0.0.1'); return child;
  } };
}
async function launch(t, config, options = {}) {
  const signals = new EventEmitter(), h = harness(options.target ?? publisher.port), events = []; let heard;
  const ready = new Promise(resolve => { heard = resolve; });
  const task = runSharedBridge(config, { ...options, signals, runtimeOptions: { spawnProcess: h.spawnProcess },
    onEvent(e) { events.push(e); if (e.snapshot?.local.state === 'listening') heard(); } });
  const outcome = task.then(value => ({ value }), error => ({ error })); t.after(async () => { signals.emit('SIGTERM'); await outcome; });
  await Promise.race([ready, outcome.then(({ error }) => { if (error) throw error; })]);
  assert.equal((await querySharedBridge(config, { check: true })).snapshot.ready, true); return { signals, h, events, task };
}
const origin = config => 'http://127.0.0.1:' + config.localPort;
const headers = config => ({ authorization: 'Bearer ' + config.token, 'content-type': 'application/json' });
const stats = async config => (await querySharedBridge(config)).snapshot.statistics;
async function until(check) { for (let i = 0; i < 100; i++) { if (await check()) return; await pause(10); } assert.fail('synthetic deadline'); }
async function saved(config, historyRoot) { return JSON.parse(await fs.readFile(path.join(historyRoot, 'runtime', localProfileDigest(config), 'metrics.json'))); }
async function stream(config) {
  let finish; const closed = new Promise(resolve => { finish = resolve; });
  const req = http.request(origin(config) + '/openai/v1/responses?case=stream', { method: 'POST', headers: headers(config) });
  req.on('error', () => finish()); const first = new Promise(resolve => req.once('response', res => { res.on('error', () => {}); res.once('close', finish); res.once('data', resolve); res.resume(); }));
  req.end('{}'); await first; return { req, closed };
}

test('shared statistics count UTF-8 bodies, probes and rejected local auth; status/duplicates generate no counts', { timeout: 10000 }, async t => {
  const f = await client('counts'), run = await launch(t, f.config, f), body = JSON.stringify({ text: secret + ' 中文' });
  const response = await rawRequest(origin(f.config) + '/openai/v1/responses?private=' + secret, { method: 'POST', headers: headers(f.config), body });
  assert.equal(JSON.parse(response.body).echo, body);
  const rejected = await rawRequest(origin(f.config) + '/openai/v1/responses', { method: 'POST', body: '{}' }); assert.equal(rejected.status, 401);
  await until(async () => (await stats(f.config)).active.model === 0); const s = await stats(f.config);
  assert.equal(s.current.requests.model.received, 2); assert.equal(s.current.requests.model.accepted, 1); assert.equal(s.current.requests.model.completed, 1); assert.equal(s.current.requests.model.rejected, 1);
  assert.equal(s.current.requests.model.request_bytes, Buffer.byteLength(body)); assert.ok(s.current.requests.model.response_bytes >= response.body.length);
  assert.equal(s.current.requests.probe.received, 2); const before = upstreamRequests, baseline = s.current.requests;
  await querySharedBridge(f.config); const duplicate = await runSharedBridge(f.config, { historyRoot: path.join(root, 'DO-NOT-CREATE'), historyOptions: { operations: { mkdir() { assert.fail('duplicate opened history'); } } } });
  assert.equal(duplicate.alreadyRunning, true); assert.equal(upstreamRequests, before); assert.deepEqual((await stats(f.config)).current.requests, baseline);
  run.signals.emit('SIGINT'); await run.task; const disk = await saved(f.config, f.historyRoot); assert.equal(disk.cumulative.requests.model.received, 2);
  const directory = path.join(f.historyRoot, 'runtime', localProfileDigest(f.config));
  for (const name of await fs.readdir(directory)) {
    const value = await fs.readFile(path.join(directory, name), 'utf8'); assert.equal(value.includes(secret), false); assert.equal(value.includes(KEY), false); assert.equal(value.includes(f.config.token), false);
  }
});
test('TUI local snapshot source refreshes 100 times with zero upstream or control requests', { timeout: 10000 }, async t => {
  let source, tick, controls = 0; const f = await client('panel');
  const run = await launch(t, f.config, { ...f, onSnapshotSource(value) { source = value; } }); assert.equal(typeof source, 'function');
  const before = upstreamRequests, counters = structuredClone(source().statistics.current.requests);
  const stream = new EventEmitter(); stream.isTTY = true; stream.columns = 90; stream.rows = 25; stream.writes = []; stream.write = text => { stream.writes.push(text); return true; };
  const panel = createPanel({ stream, signals: run.signals, env: {}, getSnapshot: source,
    timers: { setInterval(fn) { tick = fn; return 1; }, clearInterval() {} } }); t.after(() => panel.stop());
  assert.equal(panel.start(), true); for (let i = 0; i < 100; i++) tick();
  assert.equal(upstreamRequests, before); assert.deepEqual(source().statistics.current.requests, counters);
  const duplicate = await runSharedBridge(f.config, { onSnapshotSource() { controls++; } });
  assert.equal(duplicate.alreadyRunning, true); assert.equal(controls, 0); assert.equal(upstreamRequests, before);
  run.signals.emit('SIGINT'); await run.task; assert.equal(panel.active, false); assert.equal(stream.writes.at(-1), LEAVE_PANEL);
  await assertPortFree(f.config.localPort); await assertPortFree(f.config.tunnelPort);
});
test('observed compressed bytes and 429/503 statuses pass through without replay', { timeout: 10000 }, async t => {
  const f = await client('gzip-status'), run = await launch(t, f.config, f), before = posts;
  const compressedReply = await rawRequest(origin(f.config) + '/openai/v1/responses?case=gzip', { method: 'POST', headers: headers(f.config), body: '{}' });
  assert.deepEqual(compressedReply.body, compressed); assert.equal((await stats(f.config)).current.requests.model.response_bytes, compressed.length);
  for (const code of [429, 503]) { const r = await rawRequest(origin(f.config) + '/openai/v1/responses?case=' + code, { method: 'POST', headers: headers(f.config), body: '{}' }); assert.equal(r.status, code); assert.equal(r.headers['retry-after'], '7'); }
  const s = await stats(f.config); assert.equal(s.current.requests.model.completed, 1); assert.equal(s.current.requests.model.http_error, 2);
  assert.equal(s.current.requests.model.status_429, 1); assert.equal(s.current.requests.model.status_503, 1); assert.equal(posts, before + 3); run.signals.emit('SIGTERM'); await run.task;
});
test('four concurrent SSE streams are incremental; client cancellation decrements active once', { timeout: 10000 }, async t => {
  const f = await client('sse'), run = await launch(t, f.config, f), before = posts;
  const clients = await Promise.all(Array.from({ length: 4 }, () => stream(f.config))); assert.equal((await stats(f.config)).active.model, 4);
  for (const c of clients) c.req.destroy(); await Promise.all(clients.map(c => c.closed));
  await until(async () => (await stats(f.config)).active.model === 0); await until(() => streams === 0);
  const s = await stats(f.config); assert.equal(s.current.requests.model.cancelled, 4); assert.equal(s.current.requests.model.completed, 0); assert.equal(posts, before + 4);
  run.signals.emit('SIGTERM'); await run.task; assert.equal((await saved(f.config, f.historyRoot)).cumulative.requests.model.cancelled, 4);
});
test('graceful shutdown persists active stream termination before releasing the HTTP port', { timeout: 10000 }, async t => {
  const f = await client('shutdown'), run = await launch(t, f.config, f), c = await stream(f.config), before = posts;
  assert.equal((await stats(f.config)).active.model, 1); run.signals.emit('SIGINT'); const result = await run.task; await c.closed;
  assert.equal(result.snapshot.statistics.active.model, 0); assert.equal(result.snapshot.statistics.current.requests.model.shutdown, 1);
  assert.equal((await saved(f.config, f.historyRoot)).cumulative.requests.model.shutdown, 1); assert.equal(posts, before); await assertPortFree(f.config.localPort);
});
test('history corruption disables only disk saving and warns without breaking forwarding', { timeout: 10000 }, async t => {
  const f = await client('bad-history'), directory = path.join(f.historyRoot, 'runtime', localProfileDigest(f.config)); await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'metrics.json'); await fs.writeFile(file, 'SYNTHETIC-CORRUPT', { mode: 0o600 });
  const run = await launch(t, f.config, f); const r = await rawRequest(origin(f.config) + '/openai/v1/responses', { method: 'POST', headers: headers(f.config), body: '{}' }); assert.equal(r.status, 200);
  assert.equal((await stats(f.config)).persistence.state, 'disabled'); assert.ok(run.events.some(e => e.event === 'history' && e.reason === 'invalid_history'));
  run.signals.emit('SIGTERM'); await run.task; assert.equal(await fs.readFile(file, 'utf8'), 'SYNTHETIC-CORRUPT');
});
test('final save owns the listening port; the next owner restores history and cannot be overwritten by the old one', { timeout: 10000 }, async t => {
  const f = await client('handoff'); let hold = false, entered, release;
  const waiting = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  const operations = { ...fs, async rename(from, to) { if (hold && to.endsWith('metrics.json')) { entered(); await gate; } return fs.rename(from, to); } };
  const run = await launch(t, f.config, { ...f, historyOptions: { operations, saveIntervalMs: 10 } });
  await rawRequest(origin(f.config) + '/openai/v1/responses', { method: 'POST', headers: headers(f.config), body: '{}' });
  await until(async () => { try { return (await saved(f.config, f.historyRoot)).cumulative.requests.model.received === 1; } catch { return false; } });
  hold = true; run.signals.emit('SIGINT'); await waiting;
  await assert.rejects(assertPortFree(f.config.localPort), { code: 'EADDRINUSE' });
  await assert.rejects(runSharedBridge(f.config, { historyRoot: f.historyRoot, runtimeOptions: { spawnProcess() { assert.fail('old owner lost listening port during save'); } } }));
  release(); await run.task; const next = await launch(t, f.config, f);
  assert.equal((await stats(f.config)).cumulative.requests.model.received, 1); assert.equal((await stats(f.config)).current.requests.model.received, 0);
  await rawRequest(origin(f.config) + '/openai/v1/responses', { method: 'POST', headers: headers(f.config), body: '{}' }); next.signals.emit('SIGTERM'); await next.task;
  assert.equal((await saved(f.config, f.historyRoot)).cumulative.requests.model.received, 2);
});
test('v2 approved synthetic device uses the same counters and safe persistence', { timeout: 10000 }, async t => {
  const options = { hai: true, model: 'observed-model', upstreamUrl: 'http://127.0.0.1:' + upstream.address().port, upstreamAuthFile: path.join(root, 'auth.json'),
    sshTarget: 'synthetic@relay.invalid', identityFile: sshKey, knownHostsFile: hosts };
  const aInfo = await initializeDevicePublisher(path.join(root, 'v2-a'), options), a = await loadApplicationConfig(aInfo.serverFile, 'publisher'), inviteFile = path.join(root, 'v2-invite.json');
  await issueInvitation(a.deviceDirectory, inviteFile); const directory = path.join(root, 'v2-b'); await fs.mkdir(directory, { mode: 0o700 }); const file = path.join(directory, 'client.json');
  await initializeDeviceClient(file, { model: 'observed-model', label: 'synthetic', invitationFile: inviteFile, sshTarget: options.sshTarget, identityFile: sshKey, knownHostsFile: hosts, localPort: await port(), tunnelPort: await port(), reconnect: false });
  const b = await loadApplicationConfig(file, 'client'), invite = JSON.parse(await fs.readFile(inviteFile));
  await registerDevice(a.deviceDirectory, a.pair.trust.instance_id, enrollmentRequest(invite, b.pair.identity, 'synthetic'));
  await changeDeviceState(a.deviceDirectory, a.pair.trust.instance_id, b.pair.identity.device_id, 'approved');
  const service = await startDevicePublisher(a.pair, { config: a }); t.after(() => service.close()); const historyRoot = path.join(root, 'v2-history');
  const run = await launch(t, b, { target: service.port, historyRoot });
  const response = await rawRequest(origin(b) + '/openai/v1/responses', { method: 'POST', headers: headers(b), body: '{"synthetic":true}' }); assert.equal(response.status, 200);
  const control = await rawRequest(origin(b) + '/bridge/v2/session', { method: 'POST', headers: headers(b), body: '{}' }); assert.equal(control.status, 404);
  const s = await stats(b); assert.equal(s.current.requests.model.completed, 1); assert.equal(s.current.requests.probe.received, 2); assert.equal(s.current.requests.other.rejected, 1);
  run.signals.emit('SIGTERM'); await run.task; assert.equal((await saved(b, historyRoot)).cumulative.requests.model.completed, 1);
});
