import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { loadSharedCheckApi, runSharedChecks } from '../scripts/shared-checks.mjs';
import { buildSharedDelivery } from '../scripts/pack-shared.mjs';
import { VERSION } from '../src/version.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), cli = path.join(root, 'bin', 'hai-bridge.mjs');
const execute = promisify(execFile), npmCli = process.env.npm_execpath;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const quiet = { log() {}, signals: new EventEmitter() };
async function temporary(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'hai-shared-delivery-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true })); return directory;
}
async function existingFixture(t) {
  const directory = await temporary(t), config = path.join(directory, 'client.json');
  await fs.mkdir(path.join(directory, 'client.tls'));
  for (const name of ['ssh.key', 'ssh.hosts', 'client.tls/client.key']) await fs.writeFile(path.join(directory, name), 'SYNTHETIC-DO-NOT-READ', { mode: 0o000 });
  const raw = { schema_version: 1, transport: 'app-tls', mode: 'hai', role: 'client', ssh_target: 'synthetic@127.0.0.1',
    ssh_port: 22, identity_file: 'ssh.key', known_hosts_file: 'ssh.hosts', relay_port: 18083, reconnect: true,
    max_retries: 5, tls_dir: 'client.tls', local_port: 18084, tunnel_port: 18085 };
  const bytes = JSON.stringify(raw); await fs.writeFile(config, bytes, { mode: 0o600 }); return { directory, config, bytes, raw };
}

test('shared check API requires an explicit trusted private 0.6.0 or 0.6.1 runtime', async t => {
  for (const candidate of [undefined, 'bin/hai-bridge.mjs', path.join(root, 'bin', 'haib.mjs')]) await assert.rejects(loadSharedCheckApi(candidate), /Explicit installed CLI/);
  const directory = await temporary(t); await fs.mkdir(path.join(directory, 'bin'));
  for (const metadata of [{ name: 'hai-bridge', version: '0.5.1', private: true }, { name: 'hai-bridge', version: '0.6.0', private: false },
    { name: 'hai-bridge', version: '0.6.3', private: true }, { name: 'hai-bridge', version: '9.0.0', private: true }]) {
    await fs.writeFile(path.join(directory, 'package.json'), JSON.stringify(metadata));
    await assert.rejects(loadSharedCheckApi(path.join(directory, 'bin', 'hai-bridge.mjs')), /trusted hai-bridge 0.6.0/);
  }
  const api = await loadSharedCheckApi(cli);
  assert.equal(typeof api.runSharedBridge, 'function'); assert.equal(api.checkedRuntimeVersion, VERSION);
});

test('offline delivery checks run two native tools and preserve metadata-only existing identity', { timeout: 30000 }, async t => {
  const fixture = await existingFixture(t), out = path.join(fixture.directory, 'reports', 'result.json');
  const api = { ...await loadSharedCheckApi(cli), loadApplicationConfig() { throw new Error('No offline private key loads'); } };
  const report = await runSharedChecks({ cli, clientConfig: fixture.config, out }, { ...quiet, api });
  assert.equal(report.status, 'pass'); assert.equal(report.checks.length, 8);
  assert.equal(report.version, VERSION);
  assert.ok(report.checks.every(check => check.status === 'pass'));
  assert.equal(report.real_hai, 'not_called'); assert.equal(report.inference, 'not_requested');
  assert.match(report.synthetic_transport, /NOT-TLS/); assert.equal(report.existing_config_unchanged, true);
  assert.ok(report.not_checked.includes('full_installed_haib_codex_CLI'));
  assert.equal(await fs.readFile(fixture.config, 'utf8'), fixture.bytes);
  const saved = await fs.readFile(out, 'utf8'); assert.deepEqual(JSON.parse(saved), report);
  assert.equal(saved.includes('SYNTHETIC-DO-NOT-READ'), false); assert.equal(saved.includes(fixture.directory), false);
  assert.equal(quiet.signals.listenerCount('SIGTERM'), 0);
});

test('bad or symlinked existing configs fail before synthetic networking and keep source', async t => {
  const fixture = await existingFixture(t), api = await loadSharedCheckApi(cli); let listens = 0;
  const options = { ...quiet, api: { ...api, listen() { listens++; throw new Error('Not reached'); } } };
  await fs.writeFile(fixture.config, JSON.stringify({ ...fixture.raw, mode: 'mock' }));
  const invalid = await runSharedChecks({ cli, clientConfig: fixture.config, onlineHelp: true }, options);
  assert.equal(invalid.status, 'fail'); assert.equal(invalid.failed_check, 'existing-config-metadata-only');
  assert.equal(invalid.real_hai, 'check_requested_not_confirmed'); assert.equal(listens, 0);
  if (process.platform !== 'win32') {
    const linked = path.join(fixture.directory, 'linked.json'); await fs.symlink(fixture.config, linked);
    assert.equal((await runSharedChecks({ cli, clientConfig: linked }, options)).status, 'fail');
    assert.equal(listens, 0); await fs.lstat(linked);
  }
});

test('interruption stops later stages and releases only owned synthetic listeners', { timeout: 30000 }, async () => {
  const api = await loadSharedCheckApi(cli), signals = new EventEmitter(), ports = [];
  const report = await runSharedChecks({ cli }, { signals, api: { ...api, async listen(server, ...args) {
    const port = await api.listen(server, ...args); ports.push(port); return port;
  } }, log(message) { if (message.includes('synthetic-shared-owner-ready')) signals.emit('SIGTERM'); } });
  assert.equal(report.status, 'interrupted'); assert.equal(report.checks.some(check => check.check.startsWith('two-native')), false);
  for (const port of ports) await api.assertPortFree(port);
  assert.equal(signals.listenerCount('SIGINT'), 0);
});

test('tool-stage failure cleans up bridge and does not proceed or call real HAI', { timeout: 30000 }, async () => {
  const api = await loadSharedCheckApi(cli), ports = [];
  const report = await runSharedChecks({ cli }, { ...quiet, api: { ...api, getAgent() { throw new Error('SYNTHETIC-SECRET-ERROR'); },
    async listen(server, ...args) { const port = await api.listen(server, ...args); ports.push(port); return port; } } });
  assert.equal(report.status, 'fail'); assert.equal(report.failed_check, 'two-native-synthetic-tools-one-shared-bridge');
  assert.equal(report.checks.some(check => check.check.startsWith('statistics')), false);
  assert.equal(JSON.stringify(report).includes('SYNTHETIC-SECRET-ERROR'), false);
  for (const port of ports) await api.assertPortFree(port);
});

test('explicit online-help branch uses only mocked real config/readiness/help and cleans up', { timeout: 30000 }, async t => {
  const fixture = await existingFixture(t), api = await loadSharedCheckApi(cli), onlineConfig = { localPort: 28084, tunnelPort: 28085 }, calls = [];
  const supplied = { ...api,
    async loadApplicationConfig(file, role) { assert.equal(file, fixture.config); assert.equal(role, 'client'); calls.push('load'); return onlineConfig; },
    async assertPortFree(port) { if ([28084, 28085].includes(port)) { calls.push('port'); return; } return api.assertPortFree(port); },
    runSharedBridge(config, options) { if (config !== onlineConfig) return api.runSharedBridge(config, options);
      calls.push('bridge'); options.onEvent({ snapshot: { local: { state: 'listening' } } });
      return new Promise(resolve => options.signals.once('SIGTERM', () => { calls.push('stop'); resolve({ code: 130 }); })); },
    querySharedBridge(config, options) { if (config !== onlineConfig) return api.querySharedBridge(config, options);
      assert.equal(options.check, true); calls.push('ready'); return { snapshot: { ready: true } }; },
    async launchSharedAgent(options) { assert.deepEqual(options.userArgs, ['--help']); calls.push('help'); return 0; }
  };
  const report = await runSharedChecks({ cli, clientConfig: fixture.config, onlineHelp: true }, { ...quiet, api: supplied });
  assert.equal(report.status, 'pass'); assert.equal(report.checks.length, 9);
  assert.equal(report.real_hai, 'GET-and-Codex-help-completed-no-inference');
  assert.deepEqual(calls, ['load', 'port', 'port', 'bridge', 'ready', 'help', 'stop', 'port', 'port']);
  assert.equal(await fs.readFile(fixture.config, 'utf8'), fixture.bytes);
  const failed = await runSharedChecks({ cli, clientConfig: fixture.config, onlineHelp: true }, { ...quiet,
    api: { ...supplied, querySharedBridge(config, options) {
      if (config === onlineConfig) return { snapshot: { ready: false } }; return api.querySharedBridge(config, options);
    }, launchSharedAgent() { throw new Error('Must not launch help after readiness failure'); } } });
  assert.equal(failed.status, 'fail'); assert.equal(failed.real_hai, 'check_requested_not_confirmed');
  assert.ok(failed.not_checked.includes('real_SSH_TLS_device_auth'));
  assert.equal(calls.at(-1), 'stop');
});

test('PowerShell delivery has safe paths/no control characters and never changes system policy', async () => {
  const script = await fs.readFile(path.join(root, 'scripts', 'windows-shared-upgrade.ps1'), 'utf8');
  assert.equal([...script.replaceAll('\r\n', '\n')].some(char => char.charCodeAt(0) < 32 && char !== String.fromCharCode(10)), false);
  assert.ok(script.includes("'.hai-bridge-v2-hai/client.json'"));
  assert.ok(script.includes("'node_modules/hai-bridge/bin/hai-bridge.mjs'"));
  assert.ok(script.includes("'.hai-bridge/results'")); assert.ok(script.includes('Number.parseInt(process.versions.node)'));
  for (const forbidden of ['Set-ExecutionPolicy', 'Stop-Process', 'Remove-Item', 'ssh-keygen', 'init-device', 'enroll-device']) assert.equal(script.includes(forbidden), false);
  assert.ok(script.indexOf('Runtime checksum mismatch') < script.indexOf('& $npm install'));
  assert.ok(script.indexOf('& $Node @checkArgs') < script.indexOf('use-client --client-config'));
});

test('actual outer delivery contains fixed hashed public files, installs offline and runs delivered checks', { timeout: 90000 }, async t => {
  const directory = await temporary(t), source = path.join(directory, 'source'); await fs.mkdir(source);
  for (const name of ['package.json', 'README.md', 'bin', 'src', 'docs', 'scripts']) await fs.cp(path.join(root, name), path.join(source, name), { recursive: true });
  await fs.mkdir(path.join(source, '.local')); await fs.writeFile(path.join(source, '.local', 'secret.json'), 'SYNTHETIC-EXCLUDE-SECRET');
  const delivery = await buildSharedDelivery({ root: source, outputRoot: path.join(directory, 'artifacts'), npmCli });
  const bytes = await fs.readFile(delivery.archive); assert.equal(delivery.sha256, sha(bytes));
  const unpack = path.join(directory, 'unpack'), prefix = path.join(directory, 'isolated-prefix'), cwd = path.join(directory, 'work');
  await fs.mkdir(unpack); await fs.mkdir(cwd);
  await execute('tar', ['-xzf', delivery.archive, '-C', unpack]);
  const bundle = path.join(unpack, 'shared-delivery');
  assert.deepEqual((await fs.readdir(bundle)).sort(), ['README.md', 'delivery.json', 'hai-bridge-' + VERSION + '.tgz', 'shared-checks.mjs', 'windows-shared-upgrade.ps1'].sort());
  const manifest = JSON.parse(await fs.readFile(path.join(bundle, 'delivery.json')));
  assert.equal(manifest.runtime.sha256, delivery.runtime_sha256);
  assert.equal(delivery.delivery_files.length, 5);
  for (const file of manifest.files) assert.equal(sha(await fs.readFile(path.join(bundle, file.name))), file.sha256);
  assert.equal(delivery.files.some(name => name.startsWith('scripts/') || name.startsWith('.local/')), false);
  await execute(process.execPath, [npmCli, 'install', '--global', '--prefix', prefix, '--offline', '--ignore-scripts', '--no-audit', '--no-fund',
    '--cache', path.join(directory, 'cache'), path.join(bundle, manifest.runtime.filename)], { cwd, timeout: 30000 });
  const installed = path.join(prefix, ...(process.platform === 'win32' ? [] : ['lib']), 'node_modules', 'hai-bridge', 'bin', 'hai-bridge.mjs');
  const { stdout } = await execute(process.execPath, [path.join(bundle, 'shared-checks.mjs'), '--cli', installed], { cwd, timeout: 30000 });
  const report = JSON.parse(stdout.slice(stdout.indexOf('{'))); assert.equal(report.status, 'pass'); assert.equal(report.checks.length, 8);
  assert.equal(report.real_hai, 'not_called'); assert.equal(report.version, VERSION); assert.equal((await fs.readdir(cwd)).length, 0);
  assert.equal(sha(await fs.readFile(delivery.archive)), delivery.sha256);
});
