import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { validateCumulative, validateSafeEvent } from './statistics.mjs';

export const HISTORY_MAX_BYTES = 1048576;
const METRICS_MAX_BYTES = 32768;
const NAMES = ['events.jsonl', 'events.1.jsonl', 'events.2.jsonl'];
const fault = reason => Object.assign(new Error('History unavailable; forwarding continues in memory'), { reason });
const privateMode = stat => process.platform === 'win32' || !(stat.mode & 0o077);
const same = (a, b) => a.ino === b.ino && a.dev === b.dev;
function validateMetrics(raw, digest) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
    || Object.keys(raw).sort().join(',') !== 'cumulative,profile_digest,saved_at,schema_version'
    || raw.schema_version !== 1 || raw.profile_digest !== digest || !Number.isSafeInteger(raw.saved_at) || raw.saved_at < 0) throw fault('invalid_history');
  validateCumulative(raw.cumulative); return raw;
}

// Only an HTTP owner calls this. Lock failures never lead to PID takeover or stale-lock deletion.
export async function openHistory({ profileRoot, profileDigest, instanceId, statistics, wall = Date.now,
  saveIntervalMs = 30000, maxBytes = HISTORY_MAX_BYTES, queueLimit = 256, operations = fs } = {}) {
  if (!/^[a-f0-9]{64}$/.test(profileDigest) || !/^[a-f0-9]{64}$/.test(instanceId)
    || !Number.isInteger(maxBytes) || maxBytes < 512 || maxBytes > HISTORY_MAX_BYTES
    || !Number.isInteger(queueLimit) || queueLimit < 1 || queueLimit > 256
    || !Number.isInteger(saveIntervalMs) || saveIntervalMs < 1 || saveIntervalMs > 30000) throw fault('unsafe_path');
  const io = operations, root = path.resolve(profileRoot), directory = path.join(root, 'runtime', profileDigest);
  const metrics = path.join(directory, 'metrics.json'), lock = path.join(directory, '.writer.lock');
  const guards = [], queue = [], logs = new Map();
  let disabled = false, closed = false, timer, task = Promise.resolve(), draining = false, lockStat, lockHandle, saving, finalTask;
  let dropped = statistics.snapshot().persistence.dropped_events;
  statistics.persistence({ state: 'initializing' });
  const stamp = () => { const time = wall(); return Number.isSafeInteger(time) && time >= 0 ? time : 0; };
  function disable(reason) {
    if (disabled) return; disabled = true; clearInterval(timer);
    dropped = Math.max(dropped, statistics.snapshot().persistence.dropped_events) + queue.length; queue.length = 0;
    statistics.persistence({ state: 'disabled', reason: ['unsafe_path', 'invalid_history', 'locked', 'queue_full'].includes(reason) ? reason : 'io_error', dropped_events: dropped });
    statistics.event('history', 'disabled', { reason: ['unsafe_path', 'invalid_history', 'locked', 'queue_full'].includes(reason) ? reason : 'io_error' });
  }
  async function guard() {
    for (const [file, expected] of guards) {
      const stat = await io.lstat(file);
      if (!stat.isDirectory() || stat.isSymbolicLink() || !same(stat, expected)) throw fault('unsafe_path');
    }
    if (lockStat) {
      const current = await io.lstat(lock);
      if (!current.isFile() || current.isSymbolicLink() || !privateMode(current) || !same(lockStat, current) || current.size !== 65) throw fault('unsafe_path');
      const handle = await io.open(lock, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      try {
        if (!same(await handle.stat(), lockStat) || (await handle.readFile()).toString('utf8') !== instanceId + '\n') throw fault('unsafe_path');
      } finally { await handle.close(); }
    }
  }
  async function safeRead(file, limit) {
    await guard();
    let info;
    try { info = await io.lstat(file); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    if (!info.isFile() || info.isSymbolicLink() || !privateMode(info) || info.size > limit) throw fault('unsafe_path');
    const handle = await io.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const actual = await handle.stat();
      if (!same(info, actual) || !actual.isFile() || actual.size > limit) throw fault('unsafe_path');
      const bytes = await handle.readFile(); if (bytes.length > limit) throw fault('unsafe_path'); return { bytes, stat: actual };
    } finally { await handle.close(); }
  }
  function logBytes(bytes) {
    if (!bytes.length) return;
    const text = bytes.toString('utf8');
    if (!text.endsWith('\n')) throw fault('invalid_history');
    for (const line of text.slice(0, -1).split('\n')) validateSafeEvent(JSON.parse(line));
  }
  async function inspectLog(file) {
    await guard(); const expected = logs.get(file); let current;
    try { current = await io.lstat(file); } catch (e) { if (e.code === 'ENOENT' && !expected) return null; throw fault('unsafe_path'); }
    if (!expected || !current.isFile() || current.isSymbolicLink() || !privateMode(current) || !same(expected, current)
      || current.size !== expected.size || current.mtimeMs !== expected.mtimeMs || current.ctimeMs !== expected.ctimeMs) throw fault('unsafe_path');
    return current;
  }
  function serialize(operation) {
    task = task.then(async () => { if (!disabled) { try { await operation(); } catch (e) { disable(e.reason); } } });
    return task;
  }
  async function saveNow() {
    const old = await safeRead(metrics, METRICS_MAX_BYTES);
    if (old) { try { validateMetrics(JSON.parse(old.bytes.toString('utf8')), profileDigest); } catch { throw fault('invalid_history'); } }
    const at = stamp(), data = JSON.stringify({ schema_version: 1, profile_digest: profileDigest, saved_at: at, cumulative: statistics.snapshot().cumulative }) + '\n';
    const temporary = path.join(directory, '.metrics-' + instanceId + '-' + randomBytes(8).toString('hex') + '.tmp');
    let own;
    try {
      await guard(); const handle = await io.open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o600);
      try { own = await handle.stat(); await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
      await guard(); const latest = await safeRead(metrics, METRICS_MAX_BYTES);
      if (!!old !== !!latest || (old && (!same(old.stat, latest.stat) || !old.bytes.equals(latest.bytes)))) throw fault('invalid_history');
      if (disabled) throw fault('io_error');
      if (old) await io.rename(temporary, metrics);
      else await io.link(temporary, metrics); // Atomic first creation; an unexpected target is never overwritten.
      statistics.persistence({ last_saved_at: at });
    } finally {
      if (own) {
        try { await guard(); const current = await io.lstat(temporary); if (same(current, own) && !current.isSymbolicLink()) await io.unlink(temporary); }
        catch (e) { if (e.code !== 'ENOENT') throw e; }
      }
    }
  }
  async function append(value) {
    const line = JSON.stringify(validateSafeEvent(value)) + '\n';
    const size = Buffer.byteLength(line); if (size > maxBytes) throw fault('invalid_history');
    // Existing lines were validated on open; guard metadata instead of rereading up to 3MiB per event.
    const names = NAMES.map(name => path.join(directory, name)), files = await Promise.all(names.map(inspectLog));
    if ((files[0]?.size || 0) + size > maxBytes) {
      if (disabled) throw fault('io_error');
      if (files[2]) { await inspectLog(names[2]); await io.unlink(names[2]); logs.delete(names[2]); }
      if (files[1]) { await inspectLog(names[1]); await io.rename(names[1], names[2]); logs.delete(names[1]); logs.set(names[2], await io.lstat(names[2])); }
      if (files[0]) { await inspectLog(names[0]); await io.rename(names[0], names[1]); logs.delete(names[0]); logs.set(names[1], await io.lstat(names[1])); }
    }
    const existing = await inspectLog(names[0]);
    if (disabled) throw fault('io_error');
    const handle = await io.open(path.join(directory, NAMES[0]), constants.O_WRONLY | constants.O_APPEND
      | (existing ? 0 : constants.O_CREAT | constants.O_EXCL) | (constants.O_NOFOLLOW || 0), 0o600);
    try {
      const actual = await handle.stat();
      if (!actual.isFile() || !privateMode(actual) || (existing && (!same(actual, existing) || actual.size !== existing.size)) || actual.size + size > maxBytes) throw fault('unsafe_path');
      await handle.writeFile(line);
      const updated = await handle.stat(), linked = await io.lstat(names[0]);
      if (!same(updated, linked) || linked.isSymbolicLink()) throw fault('unsafe_path');
      logs.set(names[0], updated);
    } finally { await handle.close(); }
  }
  function enqueue(value) {
    if (disabled || closed) return;
    try { validateSafeEvent(value); } catch { disable('invalid_history'); return; }
    if (queue.length >= queueLimit) { dropped++; disable('queue_full'); return; }
    queue.push(structuredClone(value));
    if (!draining) {
      draining = true;
      serialize(async () => { try { while (queue.length && !disabled) await append(queue.shift()); } finally { draining = false; } });
    }
  }
  function scheduleSave() {
    if (closed) return finalTask || task;
    if (!saving) saving = serialize(saveNow).finally(() => { saving = undefined; });
    return saving;
  }
  try {
    // Check each path component before creation. Permissions apply only to the chosen profile and its children.
    const parsed = path.parse(directory); let component = parsed.root;
    for (const part of directory.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
      component = path.join(component, part);
      try { await io.mkdir(component, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
      const stat = await io.lstat(component);
      if (!stat.isDirectory() || stat.isSymbolicLink() || (component.startsWith(root + path.sep) || component === root) && !privateMode(stat)) throw fault('unsafe_path');
      guards.push([component, stat]);
    }
    try { lockHandle = await io.open(lock, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o600); }
    catch (e) { if (e.code === 'EEXIST') throw fault('locked'); throw e; }
    lockStat = await lockHandle.stat(); await lockHandle.writeFile(instanceId + '\n'); await lockHandle.sync(); await lockHandle.close(); lockHandle = undefined;
    const previous = await safeRead(metrics, METRICS_MAX_BYTES);
    if (previous) {
      let raw; try { raw = validateMetrics(JSON.parse(previous.bytes.toString('utf8')), profileDigest); } catch { throw fault('invalid_history'); }
      statistics.restore(raw.cumulative); statistics.persistence({ last_saved_at: raw.saved_at });
    }
    for (const name of NAMES) {
      const full = path.join(directory, name), file = await safeRead(full, maxBytes);
      if (file) { try { logBytes(file.bytes); } catch { throw fault('invalid_history'); } logs.set(full, file.stat); }
    }
    statistics.persistence({ state: 'enabled' });
    timer = setInterval(() => { void scheduleSave(); }, saveIntervalMs); timer.unref?.();
  } catch (e) { await lockHandle?.close().catch(() => {}); disable(e.reason); }
  return {
    enqueue,
    save: scheduleSave,
    close() {
      if (finalTask) return finalTask; closed = true; clearInterval(timer);
      finalTask = (async () => {
        await task; await serialize(saveNow);
        if (lockStat) {
          try { await guard(); await io.unlink(lock); lockStat = undefined; }
          catch (e) { disable(e.reason); }
        }
        if (!disabled) statistics.persistence({ state: 'closed' });
      })();
      return finalTask;
    },
  };
}
