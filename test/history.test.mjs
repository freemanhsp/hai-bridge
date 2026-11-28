import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createStatistics } from '../src/observability/statistics.mjs';
import { openHistory } from '../src/observability/history.mjs';

const digest = 'a'.repeat(64), instance = 'b'.repeat(64);
async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hai-history-tests-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const profileRoot = path.join(root, 'profile'), directory = path.join(profileRoot, 'runtime', digest), statistics = createStatistics();
  return { root, profileRoot, directory, statistics };
}
function count(s, terminal = 'completed') { const r = s.begin({ kind: 'model' }); r.accept(); r.input(7); r.output(11); r.status(terminal === 'completed' ? 200 : 503); r.finish(terminal); }
async function open(f, options) { return openHistory({ ...f, profileDigest: digest, instanceId: instance, ...options }); }
async function metrics(f) { return JSON.parse(await fs.readFile(path.join(f.directory, 'metrics.json'))); }

test('atomic private cumulative save/restoration keeps current and active separate; old writer cannot save again', async t => {
  const f = await fixture(t), writer = await open(f); count(f.statistics); await writer.save(); await writer.close();
  const first = await metrics(f); assert.equal(first.cumulative.requests.model.received, 1); assert.equal(first.cumulative.requests.model.completed, 1);
  assert.equal(Object.hasOwn(first, 'active'), false); assert.equal(Object.hasOwn(first, 'current'), false);
  const next = createStatistics(), other = await open({ ...f, statistics: next }, { instanceId: 'c'.repeat(64) });
  assert.equal(next.snapshot().current.requests.model.received, 0); assert.equal(next.snapshot().active.model, 0); assert.equal(next.snapshot().cumulative.requests.model.received, 1);
  count(next); await other.close(); const latest = await fs.readFile(path.join(f.directory, 'metrics.json'));
  await writer.save(); writer.enqueue(f.statistics.snapshot().recent_events[0]); assert.deepEqual(await fs.readFile(path.join(f.directory, 'metrics.json')), latest);
  assert.equal((await metrics(f)).cumulative.requests.model.received, 2);
  if (process.platform !== 'win32') assert.equal((await fs.stat(path.join(f.directory, 'metrics.json'))).mode & 0o077, 0);
  assert.deepEqual((await fs.readdir(f.directory)).sort(), ['metrics.json']);
});
test('periodic saves coalesce and graceful close captures the final current counters', async t => {
  const f = await fixture(t), writer = await open(f, { saveIntervalMs: 5 }); count(f.statistics);
  for (let i = 0; i < 60; i++) { try { if ((await metrics(f)).cumulative.requests.model.received === 1) break; } catch {} await pause(5); }
  assert.equal((await metrics(f)).cumulative.requests.model.received, 1); count(f.statistics); await writer.close();
  assert.equal((await metrics(f)).cumulative.requests.model.received, 2); assert.equal(f.statistics.snapshot().persistence.state, 'closed');
});
test('crash-unresolved accepted history is retained without inventing completions or active requests', async t => {
  const f = await fixture(t), w = await open(f); f.statistics.begin({ kind: 'model' }).accept(); await w.save(); await w.close();
  const s = createStatistics(), next = await open({ ...f, statistics: s });
  assert.equal(s.snapshot().cumulative.requests.model.accepted, 1); assert.equal(s.snapshot().cumulative.requests.model.completed, 0); assert.equal(s.snapshot().active.model, 0); await next.close();
});
test('corrupt and foreign-schema metrics are preserved, disable only this writer, and never leak contents', async t => {
  for (const bytes of ['not-json-SECRET', JSON.stringify({ schema_version: 99, SECRET: 'TOKEN' })]) {
    const f = await fixture(t), first = await open(f); await first.close(); const file = path.join(f.directory, 'metrics.json'); await fs.writeFile(file, bytes);
    const s = createStatistics(), writer = await open({ ...f, statistics: s }); count(s);
    assert.equal(s.snapshot().persistence.state, 'disabled'); assert.equal(s.snapshot().persistence.reason, 'invalid_history');
    await writer.save(); await writer.close(); assert.equal(await fs.readFile(file, 'utf8'), bytes); assert.equal(JSON.stringify(s.snapshot()).includes('SECRET'), false);
  }
});
test('invalid and oversized event files disable saving without overwriting previous records', async t => {
  const f = await fixture(t), writer = await open(f); await writer.close(); const file = path.join(f.directory, 'events.jsonl');
  const bytes = '{"message":"SECRET"}\n'; await fs.writeFile(file, bytes, { mode: 0o600 });
  const s = createStatistics(), invalid = await open({ ...f, statistics: s }); await invalid.close();
  assert.equal(s.snapshot().persistence.reason, 'invalid_history'); assert.equal(await fs.readFile(file, 'utf8'), bytes);
  await fs.writeFile(file, 'x'.repeat(513)); const s2 = createStatistics(), oversized = await open({ ...f, statistics: s2 }, { maxBytes: 512 });
  await oversized.close(); assert.equal(s2.snapshot().persistence.state, 'disabled'); assert.equal((await fs.stat(file)).size, 513);
});
test('symlink and broad-permission targets are refused; no linked file or directory is changed', async t => {
  const f = await fixture(t), writer = await open(f); await writer.close(); const outside = path.join(f.root, 'outside'); await fs.writeFile(outside, 'SECRET', { mode: 0o600 });
  const file = path.join(f.directory, 'metrics.json'); await fs.unlink(file); await fs.symlink(outside, file);
  const s = createStatistics(), linked = await open({ ...f, statistics: s }); await linked.close(); assert.equal(s.snapshot().persistence.reason, 'unsafe_path'); assert.equal(await fs.readFile(outside, 'utf8'), 'SECRET');
  const parent = await fixture(t); await fs.mkdir(parent.profileRoot, { mode: 0o700 }); await fs.symlink(f.directory, path.join(parent.profileRoot, 'runtime'));
  const s2 = createStatistics(), blocked = await open({ ...parent, statistics: s2 }); await blocked.close(); assert.equal(s2.snapshot().persistence.state, 'disabled');
  if (process.platform !== 'win32') {
    const broad = await fixture(t); await fs.mkdir(broad.profileRoot, { mode: 0o755 }); const bad = await open(broad); await bad.close();
    assert.equal(broad.statistics.snapshot().persistence.reason, 'unsafe_path'); assert.equal((await fs.stat(broad.profileRoot)).mode & 0o777, 0o755);
  }
});
test('only one history writer holds a profile lock; stale or replaced locks are never removed automatically', async t => {
  const f = await fixture(t), one = await open(f), second = createStatistics(), two = await open({ ...f, statistics: second }, { instanceId: 'c'.repeat(64) });
  assert.equal(second.snapshot().persistence.reason, 'locked'); await two.close(); count(f.statistics); await one.close();
  const lock = path.join(f.directory, '.writer.lock'); await fs.writeFile(lock, 'stale-synthetic-lock', { mode: 0o600 });
  const s = createStatistics(), stale = await open({ ...f, statistics: s }); await stale.close(); assert.equal(await fs.readFile(lock, 'utf8'), 'stale-synthetic-lock');
  assert.equal(s.snapshot().persistence.reason, 'locked');
});
test('safe JSONL rotation is bounded to exactly three owned files; unrelated assets are untouched', async t => {
  const f = await fixture(t), w = await open(f, { maxBytes: 512 }); const unrelated = path.join(f.directory, 'keep.txt'); await fs.writeFile(unrelated, 'KEEP');
  for (let i = 0; i < 20; i++) { f.statistics.event('ssh', 'starting', { attempt: i + 1 }); w.enqueue(f.statistics.snapshot().recent_events.at(-1)); }
  await w.close();
  for (const name of ['events.jsonl', 'events.1.jsonl', 'events.2.jsonl']) {
    const bytes = await fs.readFile(path.join(f.directory, name)); assert.ok(bytes.length <= 512); assert.ok(bytes.toString().endsWith('\n'));
    for (const line of bytes.toString().trim().split('\n')) assert.equal(JSON.parse(line).type, 'ssh');
  }
  assert.equal(await fs.readFile(unrelated, 'utf8'), 'KEEP'); assert.equal(f.statistics.snapshot().persistence.state, 'closed');
});
test('disk errors and bounded queue overflow do not stop memory counters or expose raw errors', async t => {
  const f = await fixture(t), w = await open(f); await w.close(); const previous = await fs.readFile(path.join(f.directory, 'metrics.json'));
  const s = createStatistics(), failing = await open({ ...f, statistics: s }, { operations: { ...fs, rename: async () => { throw Object.assign(new Error('SECRET-DISK-PATH'), { code: 'ENOSPC' }); } } });
  count(s); await failing.save(); assert.equal(s.snapshot().persistence.reason, 'io_error'); await failing.close(); assert.deepEqual(await fs.readFile(path.join(f.directory, 'metrics.json')), previous);
  assert.equal(s.snapshot().current.requests.model.received, 1); assert.equal(JSON.stringify(s.snapshot()).includes('SECRET'), false);
  const q = await fixture(t), overflow = await open(q, { queueLimit: 1 });
  for (let i = 0; i < 3; i++) { q.statistics.event('ssh', 'starting', { attempt: i + 1 }); overflow.enqueue(q.statistics.snapshot().recent_events.at(-1)); }
  count(q.statistics); await overflow.close(); assert.equal(q.statistics.snapshot().persistence.reason, 'queue_full'); assert.ok(q.statistics.snapshot().persistence.dropped_events >= 2);
  assert.equal(q.statistics.snapshot().current.requests.model.completed, 1);
});
test('external corruption during ownership is not silently overwritten on periodic save', async t => {
  const f = await fixture(t), writer = await open(f); await writer.save(); const file = path.join(f.directory, 'metrics.json'); await fs.writeFile(file, 'CORRUPT-SECRET');
  count(f.statistics); await writer.save(); await writer.close(); assert.equal(f.statistics.snapshot().persistence.reason, 'invalid_history'); assert.equal(await fs.readFile(file, 'utf8'), 'CORRUPT-SECRET');
});
test('changed live writer lock is left intact and prevents late metric replacement', async t => {
  const f = await fixture(t), writer = await open(f); await writer.save(); const before = await fs.readFile(path.join(f.directory, 'metrics.json'));
  const lock = path.join(f.directory, '.writer.lock'); await fs.writeFile(lock, 'c'.repeat(64) + '\n');
  count(f.statistics); await writer.save(); await writer.close(); assert.equal(f.statistics.snapshot().persistence.reason, 'unsafe_path');
  assert.equal(await fs.readFile(lock, 'utf8'), 'c'.repeat(64) + '\n'); assert.deepEqual(await fs.readFile(path.join(f.directory, 'metrics.json')), before);
});
test('changed event-file metadata disables append rather than repairing or overwriting the file', async t => {
  const f = await fixture(t), writer = await open(f); f.statistics.event('ssh', 'starting', { attempt: 1 }); writer.enqueue(f.statistics.snapshot().recent_events.at(-1)); await writer.save();
  const file = path.join(f.directory, 'events.jsonl'); await fs.writeFile(file, 'CORRUPT-SECRET');
  f.statistics.event('ssh', 'starting', { attempt: 2 }); writer.enqueue(f.statistics.snapshot().recent_events.at(-1)); await writer.save(); await writer.close();
  assert.equal(f.statistics.snapshot().persistence.state, 'disabled'); assert.equal(await fs.readFile(file, 'utf8'), 'CORRUPT-SECRET');
});
