import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHaibArgs, HaibArgumentError } from '../src/cli/haib-args.mjs';

test('future haib parses bridge, tool and status without side effects', () => {
  for (const [argv, command, options] of [
    [[], 'bridge', {}], [['--plain'], 'bridge', { plain: true }],
    [['--json', '--client-config', 'DO-NOT-READ'], 'bridge', { json: true, clientConfig: 'DO-NOT-READ' }],
    [['codex', '--profile-dir', 'DO-NOT-READ', '--project', 'space project'], 'codex', { profileDir: 'DO-NOT-READ', project: 'space project' }],
    [['status'], 'status', {}], [['status', '--check', '--json'], 'status', { check: true, json: true }],
  ]) assert.deepEqual(parseHaibArgs(argv), { command, options, userArgs: [] });
});
test('tool argv remains exact, including quotes, newlines and tool help', () => {
  const userArgs = ['exec', '--sandbox', 'read-only', 'quoted "task"\n中文', '--help', '--json'];
  const argv = ['codex', '--', ...userArgs], original = [...argv];
  assert.deepEqual(parseHaibArgs(argv), { command: 'codex', options: {}, userArgs });
  assert.deepEqual(argv, original);
  assert.equal(parseHaibArgs(['codex', '--help']).command, 'help');
  assert.equal(parseHaibArgs(['codex', '--', '--help']).command, 'codex');
});
test('help and version are offline with a precise topic', () => {
  for (const argv of [['--help'], ['-h'], ['help']]) assert.equal(parseHaibArgs(argv).topic, 'bridge');
  assert.equal(parseHaibArgs(['codex', '-h']).topic, 'codex');
  assert.equal(parseHaibArgs(['status', '-h']).topic, 'status');
  for (const argv of [['--version'], ['-v'], ['version']]) assert.equal(parseHaibArgs(argv).command, 'version');
  assert.deepEqual(parseHaibArgs(['version', '--json']).options, { json: true });
});
test('conflicts, missing values and duplicates fail with argument exit code', () => {
  for (const argv of [
    ['--client-config', 'a', '--profile-dir', 'b'], ['--plain', '--json'], ['--json', '--json'],
    ['--client-config'], ['--client-config', '--plain'], ['codex', '--project', ''],
    ['--client-config', 'a', '--client-config', 'b'], ['--help', '-h'], ['--version', '-v'],
    ['--help', '--version'], ['--help', '--client-config', 'a'], ['version', '--client-config', 'a'],
    ['codex', '--version'], ['status', '--plain'], ['--check'], ['--project', 'a'], ['codex', '--json'],
  ]) assert.throws(() => parseHaibArgs(argv), error => error instanceof HaibArgumentError && error.exitCode === 2);
});
test('unknown commands and legacy bare tool arguments give safe migration errors', () => {
  for (const argv of [['cc'], ['exec', 'SYNTHETIC-SECRET'], ['--', 'SYNTHETIC-SECRET'],
    ['status', '--', 'SYNTHETIC-SECRET'], ['codex', '--SYNTHETIC-SECRET'], ['codex', 'SYNTHETIC-SECRET']]) {
    assert.throws(() => parseHaibArgs(argv), error => !error.message.includes('SYNTHETIC-SECRET') && error.exitCode === 2);
  }
  for (const value of [null, {}, [true], ['nul' + String.fromCharCode(0)]]) assert.throws(() => parseHaibArgs(value), HaibArgumentError);
});
