import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridgeState, validateSharedSnapshot } from '../src/runtime/bridge-state.mjs';
const config = { mode: 'hai', transport: 'app-tls', localPort: 19084 };
const identity = { instance_id: 'a'.repeat(64), profile_digest: 'b'.repeat(64), origin: 'http://127.0.0.1:19084' };
function state(options) {
  const value = createBridgeState(config, identity, { probeTls: async () => {}, probeUpstream: async () => ({ model_count: 1, configured_model_available: true }), ...options });
  value.onEvent({ event: 'application', state: 'listening' }); return value;
}
const start = (s, attempt = 1) => s.onEvent({ event: 'ssh', state: 'starting', attempt });
test('snapshot is local, detached and starting alone is not readiness', async () => {
  let calls = 0; const s = state({ probeTls: async () => { calls++; return false; } });
  assert.equal(s.snapshot().ready, false); start(s); assert.equal(s.snapshot().ready, false);
  assert.equal((await s.check()).end_to_end.reason, 'tls_unavailable'); assert.equal(calls, 1);
  const copy = s.snapshot(); copy.ssh.attempt = 99; assert.equal(s.snapshot().ssh.attempt, 1); await s.close();
});
test('checks are single-flight with same-attempt cache and UI reads cause no probes', async () => {
  let tls = 0, models = 0, now = 1000;
  const s = state({ wall: () => now, monotonic: () => now, probeTls: async () => { tls++; },
    probeUpstream: async () => { models++; return { model_count: 14, configured_model_available: true, secret: 'DO-NOT-DISPLAY' }; } });
  start(s); const results = await Promise.all(Array.from({ length: 10 }, () => s.check()));
  assert.ok(results.every(result => result.ready)); assert.equal(tls, 1); assert.equal(models, 1);
  for (let i = 0; i < 100; i++) s.snapshot(); await s.check(); assert.equal(models, 1);
  assert.equal(JSON.stringify(s.snapshot()).includes('DO-NOT-DISPLAY'), false);
  now += 5000; assert.equal(s.snapshot().ready, false); assert.equal(models, 1);
  assert.equal(s.snapshot().end_to_end.state, 'ok', 'Old timestamped success is preserved, not used as fresh readiness');
  await s.check(); assert.equal(models, 2); await s.close();
});
test('clock changes invalidate readiness cache without cross-device wall comparisons', async () => {
  let wall = 9000000000000, mono = 1, models = 0;
  const s = state({ wall: () => wall, monotonic: () => mono, probeUpstream: async () => { models++; return { model_count: 1, configured_model_available: true }; } });
  start(s); await s.check();
  wall += 6000; await s.check(); assert.equal(models, 2);
  wall--; await s.check(); assert.equal(models, 3); await s.close();
});
test('a new attempt cancels old work and late success cannot restore previous readiness', async () => {
  let release, calls = 0; const old = new Promise(resolve => { release = resolve; });
  const s = state({ probeUpstream: async () => ++calls === 1 ? old : { model_count: 2, configured_model_available: true } });
  start(s); const first = s.check(); await new Promise(resolve => setImmediate(resolve));
  s.onEvent({ event: 'ssh', state: 'exited', attempt: 1, reason: 'connection_failed' }); assert.equal(s.snapshot().ready, false);
  start(s, 2); await s.check(); release({ model_count: 99, configured_model_available: true }); await first;
  const result = s.snapshot(); assert.equal(result.ready, true); assert.equal(result.end_to_end.attempt, 2); assert.equal(result.end_to_end.model_count, 2); await s.close();
});
test('timeout and safe failure reasons do not expose upstream error contents', async () => {
  for (const options of [{ checkTimeoutMs: 10, probeTls: () => new Promise(() => {}) },
    { probeUpstream: async () => { throw new Error('PRIVATE-TOKEN-PROMPT-PATH'); } },
    { probeUpstream: async () => ({ model_count: 1, configured_model_available: false }) }]) {
    const s = state(options); start(s); const result = await s.check();
    assert.equal(result.ready, false); assert.ok(['check_timeout', 'models_unavailable', 'model_missing'].includes(result.end_to_end.reason));
    assert.equal(JSON.stringify(result).includes('PRIVATE-'), false); await s.close();
  }
});
test('stopping aborts even a stalled injected check and keeps remote release unchecked', async () => {
  const s = state({ probeTls: () => new Promise(() => {}) }); start(s); const pending = s.check();
  await s.close(); await pending; assert.equal(s.snapshot().ready, false);
  s.onEvent({ event: 'application', state: 'cleanup_failed', local_service: 'stopped', owned_ssh: 'not_confirmed' });
  assert.equal(s.snapshot().cleanup.owned_ssh, 'not_confirmed'); assert.equal(s.snapshot().cleanup.remote_release, 'not_checked');
});
test('snapshot schema rejects extra sensitive fields and contradictory ready state', async () => {
  const s = state(); start(s); await s.check();
  for (const mutate of [v => { v.secret = 'PRIVATE'; }, v => { v.local.port++; }, v => { v.ssh.state = 'retry_wait'; },
    v => { v.end_to_end.attempt++; }, v => { v.cleanup.remote_release = 'released'; }, v => { v.ssh.reason = 'PRIVATE'; },
    v => { v.schema_version = 1; }, v => { v.statistics.prompt = 'PRIVATE'; }]) {
    const value = s.snapshot(); mutate(value); assert.throws(() => validateSharedSnapshot(value, identity));
  }
  await s.close();
});
