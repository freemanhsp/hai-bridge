import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import tls from 'node:tls';
import { EventEmitter, once } from 'node:events';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { initializeApplicationPublisher, initializeApplicationClient, loadApplicationConfig } from '../src/app-config.mjs';
import { initializeDevicePublisher } from '../src/device-config.mjs';
import { deviceTlsOptions } from '../src/device-identity.mjs';
import { rememberPublisher, setupPublisher, defaultPublisherFile } from '../src/profiles.mjs';
import { startPublisher } from '../src/runtime/publisher.mjs';
import { parseHaibArgs, HaibArgumentError } from '../src/cli/haib-args.mjs';
import { runHaib } from '../src/cli/haib.mjs';
import { assertPortFree } from '../src/app-runtime.mjs';
import { listen, closeServer } from '../src/app-transport.mjs';
import { buildRelease } from '../scripts/pack.mjs';
import { VERSION } from '../src/version.mjs';

const execute = promisify(execFile), SECRET = 'synthetic-publisher-secret-not-real';
let root, v1, v2, mock, bFile;
async function port() { const server = net.createServer(), value = await listen(server); await closeServer(server); return value; }
async function snapshot(directory) {
  const result = {};
  for (const item of await fs.readdir(directory, { withFileTypes: true })) {
    result[item.name] = item.isDirectory() ? await snapshot(path.join(directory, item.name)) : await fs.readFile(path.join(directory, item.name));
  }
  return result;
}
before(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hai-publisher-tests-')));
  const identityFile = path.join(root, 'ssh.key'), knownHostsFile = path.join(root, 'ssh.hosts'), auth = path.join(root, 'auth.json');
  await fs.writeFile(identityFile, 'synthetic-not-an-ssh-key', { mode: 0o600 });
  await fs.writeFile(knownHostsFile, '# synthetic trust', { mode: 0o600 });
  await fs.writeFile(auth, JSON.stringify({ OPENAI_API_KEY: SECRET }), { mode: 0o600 });
  const ssh = { sshTarget: 'synthetic@ecs.example', identityFile, knownHostsFile, reconnect: false };
  const options = { ...ssh, hai: true, model: 'synthetic-model', upstreamUrl: 'http://127.0.0.1:6655', upstreamAuthFile: auth };
  v1 = await initializeApplicationPublisher(path.join(root, 'v1'), options);
  v2 = await initializeDevicePublisher(path.join(root, 'v2'), { ...options, appPort: await port() });
  mock = await initializeApplicationPublisher(path.join(root, 'mock'), { ...ssh, mock: true });
  const bRoot = path.join(root, 'b'); await fs.mkdir(bRoot, { mode: 0o700 }); bFile = path.join(bRoot, 'client.json');
  await initializeApplicationClient(bFile, { ...ssh, hai: true, pairingDirectory: v1.clientDirectory });
});
after(async () => { if (root) await fs.rm(root, { recursive: true, force: true }); });

test('publish arguments are A-only; existing bare bridge and Codex semantics remain', () => {
  assert.deepEqual(parseHaibArgs(['publish', '--server-config', 'space config', '--json']), {
    command: 'publish', options: { serverConfig: 'space config', json: true }, userArgs: [] });
  assert.deepEqual(parseHaibArgs(['publish', '--profile-dir', 'private', '--plain']).options, { profileDir: 'private', plain: true });
  assert.equal(parseHaibArgs([]).command, 'bridge'); assert.equal(parseHaibArgs(['codex']).command, 'codex');
  assert.equal(parseHaibArgs(['publish', '--help']).topic, 'publish');
});
test('publish rejects B flags, tool args, duplicates and conflicting selections safely', () => {
  for (const args of [ ['publish', '--client-config', SECRET], ['publish', '--project', SECRET], ['publish', '--check'],
    ['publish', '--server-config'], ['publish', '--server-config', 'one', '--profile-dir', 'two'],
    ['publish', '--server-config', 'one', '--server-config', 'two'], ['publish', '--plain', '--json'],
    ['publish', '--', SECRET], ['publish', SECRET], ['publish', '--json', '--json'],
    ['--server-config', SECRET], ['codex', '--server-config', SECRET], ['status', '--server-config', SECRET] ]) {
    assert.throws(() => parseHaibArgs(args), error => error instanceof HaibArgumentError && error.exitCode === 2 && !error.message.includes(SECRET));
  }
});
test('publisher help/version are offline and never resolve profiles or start services', async () => {
  let starts = 0, output = '';
  const options = { publish() { starts++; throw new Error(SECRET); }, startBridge() { starts++; throw new Error(SECRET); },
    output(text) { output += text; }, errorOutput() { assert.fail('Unexpected error'); } };
  assert.equal(await runHaib(['publish', '--help'], options), 0); assert.match(output, /haib publish/);
  output = ''; assert.equal(await runHaib(['version', '--json'], options), 0);
  assert.equal(JSON.parse(output).version, VERSION); assert.equal(starts, 0);
});
test('use-publisher selects v1 idempotently, changes only pointer and preserves old setup refusal', async () => {
  const profile = path.join(root, 'default-v1'), original = await snapshot(path.dirname(v1.serverFile));
  const pointer = await rememberPublisher(v1.serverFile, profile), bytes = await fs.readFile(pointer), stat = await fs.stat(pointer);
  assert.equal(await rememberPublisher(v1.serverFile, profile), pointer);
  assert.deepEqual(await fs.readFile(pointer), bytes); assert.equal((await fs.stat(pointer)).mtimeMs, stat.mtimeMs);
  assert.equal(await defaultPublisherFile(profile), v1.serverFile);
  assert.deepEqual(await fs.readdir(profile), ['publisher-default.json']);
  assert.deepEqual(await snapshot(path.dirname(v1.serverFile)), original);
  await assert.rejects(setupPublisher(v1.serverFile, profile), { code: 'EEXIST' });
  assert.equal(bytes.includes(SECRET), false);
});
test('explicit v1-to-v2 selection preserves all original server, key and registry bytes', async () => {
  const profile = path.join(root, 'switch'), old = await snapshot(path.dirname(v1.serverFile)), current = await snapshot(v2.directory);
  const pointer = await setupPublisher(v1.serverFile, profile); await rememberPublisher(v2.serverFile, profile);
  assert.equal(await defaultPublisherFile(profile), v2.serverFile);
  assert.deepEqual(JSON.parse(await fs.readFile(pointer, 'utf8')), { schema_version: 2, transport: 'app-device',
    role: 'publisher-default', server_config: v2.serverFile });
  assert.deepEqual(await snapshot(path.dirname(v1.serverFile)), old); assert.deepEqual(await snapshot(v2.directory), current);
});
test('use-publisher refuses missing, mock and client configs without making a default', async () => {
  for (const file of [undefined, path.join(root, 'missing.json'), mock.serverFile, bFile]) {
    const profile = path.join(root, 'rejected'); await assert.rejects(rememberPublisher(file, profile));
    await assert.rejects(fs.lstat(profile), { code: 'ENOENT' });
  }
});
test('invalid existing publisher pointers are preserved and never silently replaced', async () => {
  const profile = path.join(root, 'bad-pointer'); await fs.mkdir(profile, { mode: 0o700 });
  const file = path.join(profile, 'publisher-default.json');
  for (const raw of ['invalid-json', JSON.stringify({ schema_version: 2, transport: 'app-tls', role: 'publisher-default', server_config: v2.serverFile }),
    JSON.stringify({ schema_version: 2, transport: 'app-device', role: 'publisher-default', server_config: 'relative.json' }),
    JSON.stringify({ schema_version: 2, transport: 'app-device', role: 'publisher-default', server_config: v2.serverFile, extra: SECRET })]) {
    await fs.writeFile(file, raw, { mode: 0o600 });
    await assert.rejects(defaultPublisherFile(profile), error => !error.message.includes(SECRET));
    await assert.rejects(rememberPublisher(v2.serverFile, profile)); assert.equal(await fs.readFile(file, 'utf8'), raw);
  }
});
test('symlink and broad-permission default files/directories fail closed without chmod', { skip: process.platform === 'win32' }, async () => {
  const profile = path.join(root, 'unsafe'), pointer = await rememberPublisher(v2.serverFile, profile);
  await fs.chmod(pointer, 0o644);
  await assert.rejects(defaultPublisherFile(profile)); await assert.rejects(rememberPublisher(v2.serverFile, profile));
  assert.equal((await fs.stat(pointer)).mode & 0o777, 0o644);
  await fs.chmod(pointer, 0o600); const saved = pointer + '.saved'; await fs.rename(pointer, saved); await fs.symlink(saved, pointer);
  await assert.rejects(defaultPublisherFile(profile)); await assert.rejects(rememberPublisher(v2.serverFile, profile));
  assert.equal((await fs.lstat(pointer)).isSymbolicLink(), true);
  const broad = path.join(root, 'broad'); await fs.mkdir(broad, { mode: 0o755 }); await assert.rejects(rememberPublisher(v2.serverFile, broad));
  const linked = path.join(root, 'linked'); await fs.symlink(profile, linked); await assert.rejects(rememberPublisher(v2.serverFile, linked));
});
test('absent default or missing selected source never falls back to another publisher', async () => {
  let starts = 0; const profile = path.join(root, 'missing-default');
  await assert.rejects(startPublisher({ profileDir: profile }, { run() { starts++; } }), { code: 'PUBLISHER_CONFIG_INVALID' });
  await fs.mkdir(profile, { mode: 0o700 });
  await fs.writeFile(path.join(profile, 'publisher-default.json'), JSON.stringify({ schema_version: 2, transport: 'app-device',
    role: 'publisher-default', server_config: path.join(root, 'absent.json') }), { mode: 0o600 });
  await assert.rejects(startPublisher({ profileDir: profile }, { run() { starts++; } }), { code: 'PUBLISHER_CONFIG_INVALID' });
  assert.equal(starts, 0);
});
test('publisher helper resolves only chosen A config and preserves injected runtime options', async () => {
  const signals = new EventEmitter(), onEvent = () => {}, config = { transport: 'app-device', role: 'publisher' }, calls = [];
  const options = { signals, onEvent, async resolveDefault(profile) { calls.push(profile); return 'chosen'; },
    async loadConfig(file, role) { calls.push([file, role]); return config; },
    async run(value, runtime) { assert.equal(value, config); assert.deepEqual(runtime, { signals, onEvent }); return 7; } };
  assert.equal(await startPublisher({ profileDir: 'private' }, options), 7);
  assert.deepEqual(calls, ['private', ['chosen', 'publisher']]); calls.length = 0;
  assert.equal(await startPublisher({ serverFile: 'explicit' }, options), 7); assert.deepEqual(calls, [['explicit', 'publisher']]);
});
test('publisher config failures hide diagnostic secrets and never start a runtime', async () => {
  let starts = 0;
  const run = () => { starts++; };
  for (const options of [{ loadConfig() { throw new Error(SECRET); } },
    { loadConfig: () => ({ role: 'client', transport: 'app-device' }) }, { loadConfig: () => ({ role: 'publisher', transport: 'unknown' }) }]) {
    await assert.rejects(startPublisher({ serverFile: 'explicit' }, { ...options, run }), error => error.code === 'PUBLISHER_CONFIG_INVALID' && !error.message.includes(SECRET));
  }
  await assert.rejects(startPublisher({ serverFile: 'explicit', profileDir: 'private' }, { run }), { code: 'PUBLISHER_CONFIG_INVALID' });
  assert.equal(starts, 0);
});
test('haib publish text/JSON use A lifecycle only, with safe errors and no B UI/agent', async () => {
  const event = { event: 'application', role: 'publisher', transport: 'app-device', state: 'listening', loopback_port: 18081,
    mock: false, hai: 'enabled', end_to_end: 'not_checked' };
  for (const json of [false, true]) {
    let output = '', errors = '';
    const code = await runHaib(['publish', '--server-config', 'chosen', ...(json ? ['--json'] : [])], {
      terminal: { isTTY: true }, startBridge() { assert.fail('No B bridge'); },
      output(text) { output += text; }, errorOutput(text) { errors += text; },
      async publish(selection, options) { assert.equal(selection.serverFile, 'chosen'); options.onEvent(event); return 0; } });
    assert.equal(code, 0); assert.equal(errors, '');
    if (json) assert.deepEqual(JSON.parse(output), event);
    else { assert.match(output, /A端前台转发/); assert.match(output, /本地服务已监听/); assert.equal(output.includes('\x1b'), false); }
  }
  for (const error of [Object.assign(new Error(SECRET), { code: 'EADDRINUSE' }), new Error(SECRET)]) {
    let output = ''; assert.equal(await runHaib(['publish', '--json'], { output() {}, errorOutput(text) { output += text; },
      publish() { throw error; } }), 1);
    assert.equal(output.includes(SECRET), false); assert.equal(JSON.parse(output).event, 'haib_error');
  }
});
function sshStub(config, signals, events) {
  return (_executable, args, options) => {
    assert.equal(options.shell, false); assert.ok(args.includes('-R')); assert.ok(!args.includes('-L'));
    const child = new EventEmitter(); child.stderr = new EventEmitter(); child.kills = 0;
    child.kill = () => { child.kills++; queueMicrotask(() => child.emit('close', 0)); return true; };
    setImmediate(() => child.stderr.emit('data', 'debug1: remote forward success for: listen 127.0.0.1:' + config.relayPort
      + ', connect 127.0.0.1:' + config.appPort + '\n'));
    events.child = child; return child;
  };
}
test('real A TLS lifecycle with synthetic SSH confirms forward and releases only owned local listener', { timeout: 20000 }, async () => {
  const config = await loadApplicationConfig(v2.serverFile, 'publisher'), signals = new EventEmitter(), events = [], context = {};
  let connected;
  const task = startPublisher({ serverFile: v2.serverFile }, { signals, spawnProcess: sshStub(config, signals, context),
    async onListening(service) {
      const socket = tls.connect({ host: '127.0.0.1', port: service.port, ...deviceTlsOptions(config.pair.trust) });
      await once(socket, 'secureConnect'); connected = socket.authorized; socket.end(); await once(socket, 'close');
    }, onEvent(event) { events.push(event); if (event.state === 'forward_ready') signals.emit('SIGTERM'); } });
  assert.equal(await task, 0); assert.equal(connected, true); assert.equal(context.child.kills, 1);
  assert.ok(events.some(event => event.state === 'forward_ready'));
  assert.equal(events.at(-1).remote_release, 'not_checked'); assert.equal(events.at(-1).local_service, 'stopped');
  await assertPortFree(config.appPort); assert.equal(signals.listenerCount('SIGINT'), 0); assert.equal(signals.listenerCount('SIGTERM'), 0);
});
test('duplicate publisher bind does not spawn SSH, stop or take over another listener', async () => {
  const config = await loadApplicationConfig(v2.serverFile, 'publisher'), foreign = net.createServer();
  await listen(foreign, config.appPort); let spawned = 0;
  try {
    await assert.rejects(startPublisher({ serverFile: v2.serverFile }, { signals: new EventEmitter(),
      spawnProcess() { spawned++; assert.fail('No SSH after bind conflict'); } }), { code: 'EADDRINUSE' });
    assert.equal(spawned, 0); assert.equal(foreign.listening, true);
  } finally { await closeServer(foreign); }
});
test('ordinary tarball installs offline and both short/legacy A commands work away from source',
  { timeout: 60000, skip: process.platform === 'win32' }, async t => {
    const release = await buildRelease({ outputRoot: path.join(root, 'artifacts'), npmCli: process.env.npm_execpath });
    const prefix = path.join(root, "install space's"), cwd = path.join(root, 'unrelated'), profile = path.join(root, 'installed-profile'), fakeBin = path.join(root, 'fake-bin');
    await fs.mkdir(cwd); await fs.mkdir(fakeBin);
    // Synthetic executable created as a test fixture; it never opens a remote connection.
    const config = await loadApplicationConfig(v2.serverFile, 'publisher');
    const stub = '#!' + process.execPath + '\n' + [
      'process.stderr.write(' + JSON.stringify('debug1: remote forward success for: listen 127.0.0.1:' + config.relayPort
        + ', connect 127.0.0.1:' + config.appPort + '\n') + ');',
      'setInterval(() => {}, 1000);', "process.on('SIGTERM', () => process.exit(0));",
    ].join('\n');
    await fs.writeFile(path.join(fakeBin, 'ssh'), stub, { mode: 0o700 });
    const env = { ...process.env, PATH: fakeBin + path.delimiter + path.dirname(process.execPath) + path.delimiter + process.env.PATH };
    await execute(process.execPath, [process.env.npm_execpath, 'install', '--global', '--prefix', prefix, '--offline', '--ignore-scripts',
      '--no-audit', '--no-fund', '--cache', path.join(root, 'cache'), release.archive], { cwd, timeout: 30000 });
    const cli = path.join(prefix, 'bin', 'hai-bridge'), haib = path.join(prefix, 'bin', 'haib');
    const chosen = await execute(cli, ['use-publisher', '--server-config', v2.serverFile, '--profile-dir', profile], { cwd, env });
    assert.match(chosen.stdout, /haib publish/); assert.equal(await defaultPublisherFile(profile), v2.serverFile);
    for (const [command, args] of [[haib, ['publish', '--profile-dir', profile, '--json']],
      [cli, ['publish-app', '--server-config', v2.serverFile, '--json']]]) {
      const child = spawn(command, args, { cwd, env, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM'); });
      const closed = once(child, 'close'); let stdout = '', stderr = '', signalled = false;
      child.stderr.on('data', value => { stderr += value; });
      child.stdout.on('data', value => {
        stdout += value;
        if (!signalled && stdout.includes('"state":"forward_ready"')) { signalled = true; child.kill('SIGTERM'); }
      });
      const timeout = setTimeout(() => child.kill('SIGTERM'), 15000);
      let code; try { [code] = await closed; } finally { clearTimeout(timeout); }
      assert.equal(code, 0, stderr); assert.equal(signalled, true, stdout);
      const events = stdout.trim().split('\n').map(line => JSON.parse(line));
      assert.equal(events.at(-1).state, 'stopped'); assert.equal(events.at(-1).remote_release, 'not_checked');
      assert.equal(stdout.includes(SECRET), false); await assertPortFree(config.appPort);
    }
    assert.deepEqual(await fs.readdir(cwd), []);
  });
