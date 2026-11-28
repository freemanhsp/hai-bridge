import { performance } from 'node:perf_hooks';

export const KINDS = Object.freeze(['model', 'probe', 'other']);
export const TERMINALS = Object.freeze(['completed', 'http_error', 'rejected', 'transport_error', 'cancelled', 'shutdown']);
export const COUNTERS = Object.freeze(['received', 'accepted', ...TERMINALS, 'request_bytes', 'response_bytes',
  'status_2xx', 'status_3xx', 'status_4xx', 'status_5xx', 'status_429', 'status_503']);
export const HISTORY_REASONS = Object.freeze([null, 'unsafe_path', 'invalid_history', 'locked', 'io_error', 'queue_full']);
const EVENT_STATES = Object.freeze({
  http: TERMINALS,
  ssh: ['starting', 'exited', 'retry_wait', 'failed', 'retry_exhausted', 'stopped'],
  application: ['listening', 'failed', 'stopping', 'stopped', 'cleanup_failed'],
  check: ['checking', 'ok', 'failed'],
  history: ['disabled'],
});
const REASONS = [null, ...HISTORY_REASONS.filter(Boolean), 'user_stop', 'ssh_exit', 'connection_failed', 'authentication', 'host_key',
  'forward_conflict', 'forward_denied', 'configuration', 'spawn_error', 'SSH_STOP_TIMEOUT', 'OBSERVER_ERROR',
  'tls_unavailable', 'health_unavailable', 'models_unavailable', 'model_missing', 'mode_mismatch', 'check_timeout',
  'check_cancelled', 'local_auth', 'local_route', 'auth_unavailable', 'upstream_error', 'timeout', 'too_large'];
const number = n => Number.isSafeInteger(n) && n >= 0;
const exact = (v, fields) => v && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === fields.length && fields.every(k => Object.hasOwn(v, k));
const fail = () => { throw new Error('Invalid safe statistics'); };
const add = (a, b) => Math.min(Number.MAX_SAFE_INTEGER, a + b);
export const emptyBuckets = () => Object.fromEntries(KINDS.map(k => [k, Object.fromEntries(COUNTERS.map(f => [f, 0]))]));
export function validateBuckets(v) {
  if (!exact(v, KINDS)) fail();
  for (const k of KINDS) {
    const b = v[k];
    if (!exact(b, COUNTERS) || COUNTERS.some(f => !number(b[f])) || b.accepted > b.received
      || Math.min(Number.MAX_SAFE_INTEGER, TERMINALS.reduce((s, f) => s + b[f], 0)) > b.received
      || Math.min(Number.MAX_SAFE_INTEGER, ['2xx', '3xx', '4xx', '5xx'].reduce((s, f) => s + b['status_' + f], 0)) > b.received
      || b.status_429 > b.status_4xx || b.status_503 > b.status_5xx) fail();
  }
  return v;
}
export function validateSafeEvent(v) {
  if (!exact(v, ['schema_version', 'type', 'at', 'kind', 'state', 'status', 'reason', 'attempt']) || v.schema_version !== 1
    || !Object.hasOwn(EVENT_STATES, v.type) || !EVENT_STATES[v.type].includes(v.state) || !number(v.at)
    || ![null, ...KINDS].includes(v.kind) || !REASONS.includes(v.reason)
    || (v.status !== null && (!Number.isInteger(v.status) || v.status < 100 || v.status > 599))
    || (v.attempt !== null && !number(v.attempt)) || (v.type === 'http') !== (v.kind !== null)) fail();
  return v;
}
export function validateCumulative(v) {
  if (!exact(v, ['requests', 'reconnects', 'uptime_ms']) || !number(v.reconnects) || !number(v.uptime_ms)) fail();
  validateBuckets(v.requests); return v;
}
export function emptyStatistics() {
  return { schema_version: 1, current: { requests: emptyBuckets(), reconnects: 0, uptime_ms: 0 },
    cumulative: { requests: emptyBuckets(), reconnects: 0, uptime_ms: 0 }, active: { model: 0, probe: 0, other: 0 },
    persistence: { state: 'memory_only', reason: null, dropped_events: 0, last_saved_at: null }, recent_events: [] };
}
export function validateStatistics(v) {
  if (!exact(v, ['schema_version', 'current', 'cumulative', 'active', 'persistence', 'recent_events']) || v.schema_version !== 1) fail();
  validateCumulative(v.current); validateCumulative(v.cumulative);
  if (!exact(v.active, KINDS) || KINDS.some(k => !number(v.active[k])
    || Math.min(Number.MAX_SAFE_INTEGER, v.active[k] + TERMINALS.reduce((s, f) => s + v.current.requests[k][f], 0)) > v.current.requests[k].received)) fail();
  if (!exact(v.persistence, ['state', 'reason', 'dropped_events', 'last_saved_at'])
    || !['memory_only', 'initializing', 'enabled', 'disabled', 'closed'].includes(v.persistence.state)
    || !HISTORY_REASONS.includes(v.persistence.reason) || !number(v.persistence.dropped_events)
    || (v.persistence.last_saved_at !== null && !number(v.persistence.last_saved_at))) fail();
  if (!Array.isArray(v.recent_events) || v.recent_events.length > 20) fail();
  v.recent_events.forEach(validateSafeEvent);
  for (const k of KINDS) for (const f of COUNTERS) if (v.cumulative.requests[k][f] < v.current.requests[k][f]) fail();
  return v;
}
export function classifyRequest(method, target) {
  const p = typeof target === 'string' ? target.split('?', 1)[0] : '';
  if (p.startsWith('/_haib')) return null;
  if (method === 'GET' && ['/healthz', '/openai/v1/models'].includes(p)) return 'probe';
  if (method === 'POST' && ['/openai/v1/responses', '/openai/v1/responses/compact', '/openai/v1/chat/completions', '/openai/v1/embeddings'].includes(p)) return 'model';
  return 'other';
}

// Only counters and up to 20 safe events live here. No per-request IDs, payloads or headers.
export function createStatistics({ wall = Date.now, monotonic = () => performance.now(), onEvent = () => {} } = {}) {
  const current = { requests: emptyBuckets(), reconnects: 0, uptime_ms: 0 }, active = { model: 0, probe: 0, other: 0 };
  let base = { requests: emptyBuckets(), reconnects: 0, uptime_ms: 0 }, started, stoppedAt, lastAttempt = 0;
  const recent = [], persistence = { state: 'memory_only', reason: null, dropped_events: 0, last_saved_at: null };
  const stamp = () => { const time = wall(); return number(time) ? time : 0; };
  function event(type, state, fields = {}) {
    const value = validateSafeEvent({ schema_version: 1, type, at: stamp(), kind: fields.kind ?? null, state,
      status: fields.status ?? null, reason: REASONS.includes(fields.reason) ? fields.reason : null, attempt: number(fields.attempt) ? fields.attempt : null });
    recent.push(value); if (recent.length > 20) recent.shift();
    try { Promise.resolve(onEvent({ ...value })).catch(() => {}); } catch {}
  }
  function snapshot() {
    const duration = started === undefined ? 0 : Math.floor(Math.max(0, (stoppedAt ?? monotonic()) - started));
    current.uptime_ms = number(duration) ? Math.max(current.uptime_ms, duration) : current.uptime_ms;
    const cumulative = { requests: emptyBuckets(), reconnects: add(base.reconnects, current.reconnects), uptime_ms: add(base.uptime_ms, current.uptime_ms) };
    for (const k of KINDS) for (const f of COUNTERS) cumulative.requests[k][f] = add(base.requests[k][f], current.requests[k][f]);
    return validateStatistics(structuredClone({ schema_version: 1, current, cumulative, active, persistence, recent_events: recent }));
  }
  function begin({ kind }) {
    if (!KINDS.includes(kind)) return;
    const b = current.requests[kind]; b.received = add(b.received, 1); active[kind] = add(active[kind], 1);
    let done = false, accepted = false, status;
    const increment = (field, value) => { if (!done && number(value)) b[field] = add(b[field], value); };
    return {
      accept() { if (!done && !accepted) { accepted = true; increment('accepted', 1); } },
      input(bytes) { increment('request_bytes', bytes); }, output(bytes) { increment('response_bytes', bytes); },
      status(code) { if (!done && Number.isInteger(code) && code >= 100 && code <= 599) status = code; },
      finish(terminal, reason) {
        if (done || !TERMINALS.includes(terminal)) return;
        increment(terminal, 1);
        if (status >= 200) increment('status_' + Math.floor(status / 100) + 'xx', 1);
        if (status === 429 || status === 503) increment('status_' + status, 1);
        active[kind] = Math.max(0, active[kind] - 1); done = true;
        if (terminal !== 'completed') event('http', terminal, { kind, status: status ?? null, reason });
      },
    };
  }
  function lifecycle(e) {
    if (e.event === 'application' && EVENT_STATES.application.includes(e.state)) {
      if (e.state === 'listening' && started === undefined) started = monotonic();
      event('application', e.state, { reason: e.reason });
    }
    if (e.event === 'ssh' && EVENT_STATES.ssh.includes(e.state)) {
      if (e.state === 'starting' && number(e.attempt) && e.attempt > lastAttempt) {
        if (lastAttempt) current.reconnects = add(current.reconnects, 1);
        lastAttempt = e.attempt;
      }
      event('ssh', e.state, { reason: e.reason, attempt: e.attempt });
    }
  }
  return { snapshot, begin, event, lifecycle,
    restore(value) { base = structuredClone(validateCumulative(value)); },
    persistence(value) { Object.assign(persistence, value); },
    stop() { if (stoppedAt === undefined) stoppedAt = monotonic(); },
  };
}
