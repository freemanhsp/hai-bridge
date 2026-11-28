import { renderPanel } from './format.mjs';

const ESC = String.fromCharCode(27);
export const ENTER_PANEL = ESC + '[?1049h' + ESC + '[?25l';
export const LEAVE_PANEL = ESC + '[?25h' + ESC + '[?1049l';
const HOME_CLEAR = ESC + '[H' + ESC + '[2J';
export function supportsPanel(stream, env = process.env) {
  return stream?.isTTY === true && typeof stream.write === 'function' && !stream.destroyed && !stream.writableEnded
    && !['dumb', 'unknown'].includes((env.TERM || '').toLowerCase());
}

// Read-only snapshot consumer. Bounded timer/backpressure, no raw mode or business controls.
export function createPanel({ stream = process.stdout, signals = process, env = process.env, getSnapshot, version,
  wall = Date.now, timers = { setInterval, clearInterval }, onFailure = () => {} } = {}) {
  let active = false, ended = false, entered = false, blocked = false, failed = false, writeFailed = false, timer;
  let pendingWrites = 0, detachTask;
  const managedWrites = stream?.writable === true;
  const outputError = () => failure(true);
  function detachOutputError() {
    if (!managedWrites) { stream.removeListener?.('error', outputError); return; }
    if (detachTask) return;
    // Writable errors can be emitted after their callback, even during stop/restore.
    detachTask = setImmediate(() => { detachTask = undefined; if (ended && pendingWrites === 0) stream.removeListener?.('error', outputError); });
    detachTask.unref?.();
  }
  const bindings = [];
  const bind = (target, event, handler) => { if (target?.on && target?.removeListener) { target.on(event, handler); bindings.push([target, event, handler]); } };
  function stop() {
    if (ended) return; ended = true; active = false;
    if (timer !== undefined) { try { timers.clearInterval(timer); } catch {} }
    for (const [target, event, handler] of bindings.splice(0)) target.removeListener(event, handler);
    if (entered) { entered = false; if (!writeFailed && !stream.destroyed && !stream.writableEnded) write(LEAVE_PANEL); }
    detachOutputError();
  }
  function failure(outputBroken = false) {
    if (ended) return;
    failed = true; writeFailed = outputBroken;
    stop();
    try { Promise.resolve(onFailure()).catch(() => {}); } catch {}
  }
  function write(text) {
    try {
      let result;
      if (managedWrites) {
        pendingWrites++;
        result = stream.write(text, () => { pendingWrites--; if (ended && pendingWrites === 0) detachOutputError(); });
      } else result = stream.write(text);
      if (result === false) blocked = true;
    } catch { if (managedWrites) pendingWrites--; failure(true); }
  }
  function draw() {
    if (!active || blocked) return;
    try {
      const snapshot = getSnapshot();
      const frame = renderPanel(snapshot, { columns: stream.columns, rows: stream.rows, now: wall(), version });
      write(HOME_CLEAR + frame);
    } catch { failure(); }
  }
  return {
    start() {
      if (ended || active || !supportsPanel(stream, env) || typeof getSnapshot !== 'function') return false;
      active = true;
      stream.on?.('error', outputError);
      // resize does not repaint immediately: latest dimensions are read by the bounded timer.
      bind(stream, 'drain', () => { blocked = false; });
      for (const event of ['SIGINT', 'SIGTERM', 'exit', 'uncaughtExceptionMonitor']) bind(signals, event, stop);
      try {
        entered = true; write(ENTER_PANEL); draw();
        if (active) { timer = timers.setInterval(draw, 1000); timer?.unref?.(); }
      } catch { failure(); }
      return active;
    },
    stop,
    get active() { return active; },
    get failed() { return failed; },
  };
}
