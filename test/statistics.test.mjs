import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createStatistics, classifyRequest, validateStatistics, validateSafeEvent, emptyBuckets } from '../src/observability/statistics.mjs';
import { observeHttpRequest } from '../src/observability/http.mjs';

test('request categories are finite; local control and query secrets never enter statistics', () => {
  assert.equal(classifyRequest('POST', '/_haib/local/v1/status?SECRET'), null);
  assert.equal(classifyRequest('GET', '/healthz'), 'probe'); assert.equal(classifyRequest('GET', '/openai/v1/models?SECRET'), 'probe');
  assert.equal(classifyRequest('POST', '/openai/v1/responses?SECRET'), 'model');
  assert.equal(classifyRequest('DELETE', '/openai/v1/responses'), 'other');
  assert.equal(classifyRequest('POST', '/bridge/v2/session'), 'other');
  assert.equal(classifyRequest('POST', '/openai/v1/%72esponses'), 'other');
});
test('one terminal per request; accepted and body bytes are independent of HTTP task success', () => {
  const s = createStatistics(), r = s.begin({ kind: 'model', SECRET: 'DO-NOT-STORE' });
  r.accept(); r.accept(); r.input(5); r.output(7); r.status(429); r.finish('http_error'); r.finish('completed'); r.input(999);
  const v = s.snapshot(); assert.equal(v.current.requests.model.received, 1); assert.equal(v.current.requests.model.accepted, 1);
  assert.equal(v.current.requests.model.http_error, 1); assert.equal(v.current.requests.model.completed, 0); assert.equal(v.active.model, 0);
  assert.equal(v.current.requests.model.request_bytes, 5); assert.equal(v.current.requests.model.response_bytes, 7);
  assert.equal(v.current.requests.model.status_4xx, 1); assert.equal(v.current.requests.model.status_429, 1);
  assert.equal(JSON.stringify(v).includes('DO-NOT-STORE'), false);
});
test('history base merges with requests received during restoration; active and recent events reset', () => {
  const s = createStatistics(), r = s.begin({ kind: 'model' }); r.accept();
  const base = { requests: emptyBuckets(), reconnects: 2, uptime_ms: 1000 }; base.requests.model.received = 4; base.requests.model.accepted = 4; base.requests.model.completed = 3;
  s.restore(base); assert.equal(s.snapshot().cumulative.requests.model.received, 5); assert.equal(s.snapshot().active.model, 1);
  r.status(200); r.finish('completed'); assert.equal(s.snapshot().cumulative.requests.model.completed, 4);
  const copy = s.snapshot(); copy.current.requests.model.received = 100; copy.active.model = 100; assert.equal(s.snapshot().active.model, 0);
  base.requests.model.received = 999; assert.equal(s.snapshot().cumulative.requests.model.received, 5);
});
test('only actual retry attempts count; uptime uses local monotonic time and freezes at stop', () => {
  let now = 1000; const s = createStatistics({ monotonic: () => now, wall: () => 0 });
  s.lifecycle({ event: 'application', state: 'listening' });
  for (const attempt of [1, 1, 2, 2, 3]) s.lifecycle({ event: 'ssh', state: 'starting', attempt });
  now += 50; assert.equal(s.snapshot().current.reconnects, 2); assert.equal(s.snapshot().current.uptime_ms, 50);
  s.stop(); now += 500; assert.equal(s.snapshot().current.uptime_ms, 50);
});
test('recent events are bounded and observers cannot mutate or break counters', () => {
  const s = createStatistics({ onEvent(e) { e.reason = 'SECRET'; throw new Error('SECRET'); } });
  for (let i = 0; i < 40; i++) { const r = s.begin({ kind: 'other' }); r.status(401); r.finish('rejected', 'local_auth'); }
  const v = s.snapshot(); assert.equal(v.recent_events.length, 20); assert.equal(v.current.requests.other.rejected, 40);
  assert.equal(JSON.stringify(v).includes('SECRET'), false); assert.equal(s.begin({ kind: 'SECRET' }), undefined);
});
test('safe schema rejects payloads, inconsistent totals and active/terminal contradictions', () => {
  const s = createStatistics();
  for (const mutate of [v => { v.headers = 'SECRET'; }, v => { v.active.model = 1; }, v => { v.current.requests.model.completed = 1; },
    v => { v.cumulative.requests.model.status_429 = 1; }, v => { v.persistence.reason = 'SECRET'; }, v => { v.recent_events.push({ message: 'SECRET' }); }]) {
    const v = s.snapshot(); mutate(v); assert.throws(() => validateStatistics(v));
  }
  assert.throws(() => validateSafeEvent({ message: 'SECRET' }));
});
test('HTTP finish/close races use shutdown, cancellation, rejection and transport priority once', () => {
  for (const [state, expected] of [['complete', 'completed'], ['upstream', 'transport_error'], ['cancel', 'cancelled'], ['reject', 'rejected'], ['shutdown', 'shutdown']]) {
    const s = createStatistics(), req = new EventEmitter(), res = new EventEmitter();
    Object.assign(req, { method: 'POST', url: '/openai/v1/responses?SECRET' }); Object.assign(res, { statusCode: 200, writableFinished: false });
    const r = observeHttpRequest(s.begin, req, res, () => state === 'shutdown'); r.accept(); r.status(200);
    if (state === 'upstream') r.failure('upstream_error');
    if (state === 'cancel') { req.emit('aborted'); r.failure('upstream_error'); }
    if (state === 'reject') { r.reject('local_route'); r.failure('upstream_error'); }
    if (state === 'complete') { res.writableFinished = true; res.emit('finish'); }
    res.emit('close'); res.emit('close');
    assert.equal(s.snapshot().current.requests.model[expected], 1); assert.equal(s.snapshot().active.model, 0);
  }
});
test('HTTP observer failures are isolated and do not add premature request data listeners', async () => {
  const req = new EventEmitter(), res = new EventEmitter(); Object.assign(req, { method: 'POST', url: '/openai/v1/responses' });
  const r = observeHttpRequest(() => ({ accept() { throw new Error('SECRET'); }, input() { return Promise.reject(new Error('SECRET')); } }), req, res);
  r.accept(); r.input(1); assert.equal(req.listenerCount('data'), 0);
  assert.equal(observeHttpRequest(() => { throw new Error('SECRET'); }, req, res).enabled, false);
  await new Promise(resolve => setImmediate(resolve));
});
