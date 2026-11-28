import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { renderPanel, textWidth, clipLine, formatBytes, formatDuration } from '../src/ui/format.mjs';
import { createPanel, supportsPanel, ENTER_PANEL, LEAVE_PANEL } from '../src/ui/panel.mjs';
import { createStatistics } from '../src/observability/statistics.mjs';
import { runHaib } from '../src/cli/haib.mjs';

const NL = String.fromCharCode(13, 10), ESC = String.fromCharCode(27), POISON = 'SYNTHETIC-PRIVATE-MUST-NOT-DISPLAY';
function snapshot() {
  const statistics = createStatistics(); statistics.lifecycle({ event: 'application', state: 'listening' });
  const good = statistics.begin({ kind: 'model' }); good.accept(); good.input(2048); good.output(4096); good.status(200); good.finish('completed');
  const bad = statistics.begin({ kind: 'model' }); bad.accept(); bad.status(429); bad.finish('http_error');
  return { schema_version: 2, instance_id: 'a'.repeat(64), profile_digest: 'b'.repeat(64), transport: 'app-device', mode: 'hai', phase: 'running', ready: true,
    local: { state: 'listening', port: 18084 }, ssh: { state: 'starting', attempt: 1, reason: null },
    tls: { state: 'ok', attempt: 1, checked_at: 1000 }, end_to_end: { state: 'ok', attempt: 1, checked_at: 1000, reason: null, configured_model_available: true, model_count: 1 },
    cleanup: { local_service: 'not_checked', owned_ssh: 'not_checked', remote_release: 'not_checked' }, statistics: statistics.snapshot() };
}
class Terminal extends EventEmitter {
  constructor() { super(); this.isTTY = true; this.columns = 100; this.rows = 25; this.writes = []; this.result = true; }
  write(text) { this.writes.push(text); if (this.throwWrite) throw new Error(POISON); return this.result; }
}
function setup(options = {}) {
  const stream = new Terminal(), signals = new EventEmitter(); let tick, reads = 0, cleared = 0, failures = 0;
  const timers = { setInterval(fn, ms) { assert.equal(ms, 1000); tick = fn; return { unref() {} }; }, clearInterval() { cleared++; } };
  const state = snapshot(), panel = createPanel({ stream, signals, env: { TERM: 'xterm-256color' }, version: '0.5.1', wall: () => 2000,
    getSnapshot() { reads++; return state; }, timers, onFailure() { failures++; }, ...options });
  return { stream, signals, panel, state, tick() { tick(); }, get reads() { return reads; }, get cleared() { return cleared; }, get failures() { return failures; } };
}

test('panel formats current/cumulative counters and honest readiness/body/history labels', () => {
  const frame = renderPanel(snapshot(), { columns: 120, rows: 30, now: 2000, version: '0.5.1' });
  for (const text of ['HAI Bridge 0.5.1', '127.0.0.1:18084', '非在线证明', '1秒前', '模型 2', '活动 0', '完成 1', 'HTTP错误 1', '2.0 KiB', '4.0 KiB', '累计HTTP 2', '仅内存', '近期安全事件', '429', '云端释放未核验']) assert.ok(frame.includes(text), text);
  assert.equal(formatDuration(3661000), '1:01:01'); assert.equal(formatBytes(1023), '1023 B'); assert.equal(formatBytes(1024 ** 3), '1.0 GiB');
});
test('narrow/short terminal layouts stay within bounded rows and display widths', () => {
  for (const columns of [1, 8, 25, 50, 80, 10000]) for (const rows of [1, 4, 8, 16, 24, 10000]) {
    const frame = renderPanel(snapshot(), { columns, rows }); const lines = frame.split(NL);
    assert.ok(lines.length <= Math.max(1, Math.min(80, rows - 1)));
    assert.ok(lines.every(line => textWidth(line) <= Math.max(1, Math.min(240, columns - 1))));
    assert.equal(frame.includes(ESC), false);
    if (columns >= 25) assert.ok(lines.at(-1).startsWith('Ctrl-C'));
  }
  assert.equal(textWidth('中文abc'), 7); assert.equal(clipLine('中文abc', 5), '中文a');
});
test('renderer ignores arbitrary metadata and rejects poisoned statistics/events', () => {
  const s = snapshot(); s.config = { token: POISON }; s.ssh.reason = POISON; s.tls.state = ESC + POISON; s.local.state = POISON;
  const text = renderPanel(s, { version: ESC + POISON }); assert.equal(text.includes(POISON), false); assert.equal(text.includes(ESC), false);
  s.statistics.recent_events[0].reason = POISON; assert.throws(() => renderPanel(s));
  assert.equal(clipLine('ok' + ESC + String.fromCharCode(10) + 'safe', 30), 'oksafe');
});
test('expired readiness is not a false disconnected signal and clock changes are explicit', () => {
  const s = snapshot(); s.ready = false;
  assert.ok(renderPanel(s, { now: 2000 }).includes('不是断网证明'));
  assert.ok(renderPanel(s, { now: 0 }).includes('时钟已变化'));
});
test('TTY capability rejects redirected/dumb/destroyed outputs without side effects', () => {
  const stream = new Terminal(); assert.equal(supportsPanel(stream, {}), true);
  for (const env of [{ TERM: 'dumb' }, { TERM: 'UNKNOWN' }]) assert.equal(supportsPanel(stream, env), false);
  stream.isTTY = false; assert.equal(supportsPanel(stream), false); stream.isTTY = true; stream.destroyed = true; assert.equal(supportsPanel(stream), false);
  const f = setup({ env: { TERM: 'dumb' } }); assert.equal(f.panel.start(), false); assert.equal(f.reads, 0); assert.deepEqual(f.stream.writes, []);
});
test('timer reads latest memory state; resize/events do not create immediate redraws', () => {
  const f = setup(); assert.equal(f.panel.start(), true); const initial = f.stream.writes.length;
  for (let i = 0; i < 100; i++) f.stream.emit('resize'); assert.equal(f.stream.writes.length, initial);
  f.stream.columns = 30; f.stream.rows = 8; f.state.ready = false; f.tick();
  const frame = f.stream.writes.at(-1).slice(7); assert.ok(frame.split(NL).every(line => textWidth(line) <= 29));
  for (let i = 0; i < 100; i++) f.tick(); assert.equal(f.reads, 102);
  f.panel.stop(); f.tick(); assert.equal(f.reads, 102); assert.equal(f.cleared, 1); assert.equal(f.stream.writes.at(-1), LEAVE_PANEL);
});
test('blocked output bounds buffered frames and resumes only after drain', () => {
  const f = setup(); f.stream.result = false; assert.equal(f.panel.start(), true); assert.equal(f.reads, 0);
  for (let i = 0; i < 100; i++) f.tick(); assert.equal(f.stream.writes.length, 1);
  f.stream.result = true; f.stream.emit('drain'); f.tick(); assert.equal(f.reads, 1);
  f.panel.stop(); assert.equal(f.stream.listenerCount('drain'), 0);
});
test('SIGINT/SIGTERM/exit/error-monitor restore terminal once without consuming business signals', () => {
  for (const signal of ['SIGINT', 'SIGTERM', 'exit', 'uncaughtExceptionMonitor']) {
    const f = setup(); let business = 0; const handler = () => business++; f.signals.on(signal, handler);
    f.panel.start(); f.signals.emit(signal); f.panel.stop();
    assert.equal(business, 1); assert.equal(f.panel.active, false); assert.equal(f.stream.writes.filter(x => x === LEAVE_PANEL).length, 1);
    assert.equal(f.signals.listenerCount(signal), 1); f.signals.removeListener(signal, handler);
    assert.equal(f.signals.eventNames().length, 0); assert.equal(f.stream.eventNames().length, 0);
  }
});
test('snapshot/render failure restores screen, warns safely once and never retries display', () => {
  const f = setup({ getSnapshot() { throw new Error(POISON); } });
  assert.equal(f.panel.start(), false); assert.equal(f.panel.failed, true); assert.equal(f.failures, 1);
  assert.deepEqual(f.stream.writes, [ENTER_PANEL, LEAVE_PANEL]); assert.equal(f.panel.start(), false); assert.equal(f.stream.writes.join('').includes(POISON), false);
});
test('synchronous/asynchronous output errors disable only UI without echoing raw errors', () => {
  const f = setup(); f.stream.throwWrite = true;
  assert.equal(f.panel.start(), false); assert.equal(f.failures, 1); assert.equal(f.panel.failed, true); assert.equal(f.stream.writes.includes(LEAVE_PANEL), false);
  const g = setup(); g.panel.start(); g.stream.emit('error', new Error(POISON)); assert.equal(g.failures, 1); assert.equal(g.cleared, 1); assert.equal(g.panel.active, false);
});
test('real Writable pending callbacks/errors during restoration never become uncaught errors', async () => {
  for (const rejectWrite of [false, true]) {
    const writes = [], stream = new Writable({ write(chunk, _encoding, done) { writes.push(chunk.toString()); setImmediate(() => done(rejectWrite ? new Error(POISON) : null)); } });
    Object.assign(stream, { isTTY: true, columns: 90, rows: 25 });
    const panel = createPanel({ stream, signals: new EventEmitter(), env: {}, getSnapshot: snapshot, timers: { setInterval() { return 1; }, clearInterval() {} } });
    panel.start(); panel.stop();
    for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve));
    assert.equal(panel.active, false); assert.equal(stream.listenerCount('error'), 0); assert.equal(writes.join('').includes(POISON), false);
    if (!rejectWrite) assert.equal(writes.at(-1), LEAVE_PANEL); stream.destroy();
  }
});
test('timer setup failure restores terminal and releases handlers', () => {
  const f = setup({ timers: { setInterval() { throw new Error(POISON); }, clearInterval() { assert.fail('no timer exists'); } } });
  assert.equal(f.panel.start(), false); assert.equal(f.stream.writes.at(-1), LEAVE_PANEL); assert.equal(f.signals.eventNames().length, 0);
});
test('CLI panel is owner-only; plain/json/nonTTY and duplicates retain non-panel output', async () => {
  for (const mode of ['tty', 'plain', 'json', 'redirect', 'duplicate']) {
    const terminal = new Terminal(), signals = new EventEmitter(), state = snapshot(), output = [], errors = [];
    if (mode === 'redirect') terminal.isTTY = false;
    const args = mode === 'plain' ? ['--plain'] : mode === 'json' ? ['--json'] : [];
    const code = await runHaib(args, { terminal, signals, env: {}, output: text => output.push(text), errorOutput: text => errors.push(text),
      async startBridge(_selection, hooks) {
        hooks.onSnapshotSource(() => state);
        await hooks.onEvent({ event: 'shared_bridge', state: mode === 'duplicate' ? 'already_running' : 'update', snapshot: state });
        if (mode === 'tty') { assert.equal(output.length, 0); assert.ok(terminal.writes.includes(ENTER_PANEL)); const count = terminal.writes.length;
          for (let i = 0; i < 100; i++) await hooks.onEvent({ event: 'shared_bridge', state: 'update', snapshot: state }); assert.equal(terminal.writes.length, count);
        }
        return { code: 0 };
      } });
    assert.equal(code, 0); assert.equal(errors.length, 0);
    if (mode === 'tty') assert.equal(terminal.writes.at(-1), LEAVE_PANEL);
    else { assert.equal(terminal.writes.length, 0); assert.ok(output.length > 0); if (mode === 'json') assert.equal(JSON.parse(output[0]).event, 'shared_bridge'); }
    assert.equal(signals.eventNames().length, 0);
  }
});
test('CLI restores before safe startup error; broken panel does not break bridge events', async () => {
  const terminal = new Terminal(), state = snapshot(); const errors = [];
  const code = await runHaib([], { terminal, signals: new EventEmitter(), env: {}, output() {}, errorOutput(text) { assert.equal(terminal.writes.at(-1), LEAVE_PANEL); errors.push(text); },
    async startBridge(_selection, hooks) { hooks.onSnapshotSource(() => state); await hooks.onEvent({ event: 'shared_bridge', state: 'update', snapshot: state }); throw new Error(POISON); } });
  assert.equal(code, 1); assert.equal(errors.join('').includes(POISON), false);
  const broken = new Terminal(); broken.throwWrite = true;
  const result = await runHaib([], { terminal: broken, signals: new EventEmitter(), env: {}, output() { assert.fail('do not write more to broken output'); }, errorOutput() {},
    async startBridge(_selection, hooks) { hooks.onSnapshotSource(() => state); for (let i = 0; i < 3; i++) await hooks.onEvent({ event: 'shared_bridge', state: 'update', snapshot: state }); return { code: 0 }; } });
  assert.equal(result, 0);
});
