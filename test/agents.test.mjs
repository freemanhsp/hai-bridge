import test from 'node:test';
import assert from 'node:assert/strict';
import { codexArguments, runCodex } from '../src/agents/codex.mjs';
import * as legacy from '../src/client.mjs';
import { getAgent, agentIds } from '../src/agents/registry.mjs';

test('Codex extraction preserves legacy function identity and Windows permission selection', () => {
  assert.equal(legacy.codexArguments, codexArguments);
  assert.equal(legacy.runCodex, runCodex);
  const argv = codexArguments({ model: 'synthetic-model' }, 'http://127.0.0.1:1234', ['exec', '--sandbox', 'read-only', 'task'], { platform: 'win32' });
  assert.ok(argv.includes('windows.sandbox="mxc"'));
  assert.equal(argv.includes('workspace-write'), false);
  assert.deepEqual(argv.slice(-3), ['--sandbox', 'read-only', 'task']);
});
test('static adapter registry only exposes Codex, not dynamic plugins or cc', () => {
  assert.deepEqual(agentIds(), ['codex']);
  agentIds().push('cc');
  assert.deepEqual(agentIds(), ['codex']);
  const adapter = getAgent('codex');
  assert.ok(Object.isFrozen(adapter));
  assert.ok(Object.isFrozen(adapter.protocols));
  assert.equal(adapter.arguments, codexArguments);
  assert.deepEqual(adapter.protocols, ['openai-responses']);
  for (const name of ['cc', 'constructor', '../codex', 'SYNTHETIC-SECRET']) {
    assert.throws(() => getAgent(name), error => !error.message.includes('SYNTHETIC-SECRET'));
  }
});
