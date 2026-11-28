import { performance } from 'node:perf_hooks';
import { waitForApplication } from '../app-readiness.mjs';
import { canonicalLocalJson, decodeLocalJson } from './local-protocol.mjs';
import { boundedLoopbackJson, abortable, localError } from './local-http.mjs';
import { emptyStatistics, validateStatistics } from '../observability/statistics.mjs';

const phases = ['idle', 'running', 'stopping', 'stopped', 'cleanup_failed'];
const sshStates = ['idle', 'starting', 'exited', 'retry_wait', 'failed', 'retry_exhausted', 'stopped'];
const sshReasons = [null, 'user_stop', 'ssh_exit', 'connection_failed', 'authentication', 'host_key', 'forward_conflict',
  'forward_denied', 'configuration', 'spawn_error', 'SSH_STOP_TIMEOUT', 'OBSERVER_ERROR'];
const checkReasons = [null, 'tls_unavailable', 'health_unavailable', 'models_unavailable', 'model_missing', 'mode_mismatch', 'check_timeout', 'check_cancelled'];
const detach = value => decodeLocalJson(canonicalLocalJson(value));
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

export function validateSharedSnapshot(value, identity) {
  const v = detach(value);
  const fail = () => { throw localError('LOCAL_BRIDGE_UNTRUSTED'); };
  if (!exact(v, ['schema_version', 'instance_id', 'profile_digest', 'transport', 'mode', 'phase', 'ready', 'local', 'ssh', 'tls', 'end_to_end', 'cleanup', 'statistics'])
    || v.schema_version !== 2 || v.instance_id !== identity.instance_id || v.profile_digest !== identity.profile_digest
    || !['app-tls', 'app-device'].includes(v.transport) || !['hai', 'mock'].includes(v.mode) || !phases.includes(v.phase) || typeof v.ready !== 'boolean') fail();
  if (!exact(v.local, ['state', 'port']) || !['not_started', 'listening', 'closing', 'stopped', 'not_confirmed'].includes(v.local.state)
    || !Number.isInteger(v.local.port) || 'http://127.0.0.1:' + v.local.port !== identity.origin) fail();
  if (!exact(v.ssh, ['state', 'attempt', 'reason']) || !sshStates.includes(v.ssh.state) || !sshReasons.includes(v.ssh.reason)
    || !Number.isSafeInteger(v.ssh.attempt) || v.ssh.attempt < 0) fail();
  for (const field of ['tls', 'end_to_end']) {
    const check = v[field];
    if (!exact(check, field === 'tls' ? ['state', 'attempt', 'checked_at']
      : ['state', 'attempt', 'checked_at', 'reason', 'configured_model_available', 'model_count'])
      || !['not_checked', 'checking', 'ok', 'failed', 'stale'].includes(check.state)
      || !Number.isSafeInteger(check.attempt) || check.attempt < 0
      || (check.checked_at !== null && (!Number.isSafeInteger(check.checked_at) || check.checked_at < 0))) fail();
  }
  if (!checkReasons.includes(v.end_to_end.reason) || ![null, true, false].includes(v.end_to_end.configured_model_available)
    || (v.end_to_end.model_count !== null && (!Number.isSafeInteger(v.end_to_end.model_count) || v.end_to_end.model_count < 0 || v.end_to_end.model_count > 4096))) fail();
  if (!exact(v.cleanup, ['local_service', 'owned_ssh', 'remote_release']) || v.cleanup.remote_release !== 'not_checked'
    || !['not_checked', 'not_started', 'stopped', 'not_confirmed'].includes(v.cleanup.local_service)
    || !['not_checked', 'stopped_or_not_started', 'not_confirmed'].includes(v.cleanup.owned_ssh)) fail();
  if (v.ready && (v.phase !== 'running' || v.local.state !== 'listening' || v.ssh.state !== 'starting'
    || v.tls.state !== 'ok' || v.end_to_end.state !== 'ok' || !v.end_to_end.configured_model_available
    || v.tls.attempt !== v.ssh.attempt || v.end_to_end.attempt !== v.ssh.attempt)) fail();
  try { validateStatistics(v.statistics); } catch { fail(); }
  return v;
}

export async function probeSharedUpstream(config, signal) {
  const options = { method: 'GET', signal, canonical: false, maxBytes: 262144, timeoutMs: 10000, headers: { authorization: 'Bearer ' + config.token } };
  let health;
  try { health = await boundedLoopbackJson(config.localPort, '/healthz', options); } catch { throw Object.assign(localError('READY_FAILED'), { reason: 'health_unavailable' }); }
  if (health.status !== 200 || health.body?.status !== 'ok') throw Object.assign(localError('READY_FAILED'), { reason: 'health_unavailable' });
  let models;
  try { models = await boundedLoopbackJson(config.localPort, '/openai/v1/models', options); } catch { throw Object.assign(localError('READY_FAILED'), { reason: 'models_unavailable' }); }
  if (models.status !== 200 || !Array.isArray(models.body?.data) || models.body.data.length > 4096) throw Object.assign(localError('READY_FAILED'), { reason: 'models_unavailable' });
  if ((models.body.mock === true) !== (config.mode === 'mock')) throw Object.assign(localError('READY_FAILED'), { reason: 'mode_mismatch' });
  return { model_count: models.body.data.length, configured_model_available: models.body.data.some(model => model?.id === config.model) };
}

export function createBridgeState(config, identity, { wall = Date.now, monotonic = () => performance.now(), cacheMs = 5000, checkTimeoutMs = 32000,
  tlsWaitMs = 20000, probeTls = (value, signal) => waitForApplication(value, { signal, timeoutMs: tlsWaitMs }), probeUpstream = probeSharedUpstream,
  statistics = emptyStatistics, onCheck = () => {} } = {}) {
  if (![cacheMs, checkTimeoutMs, tlsWaitMs].every(value => Number.isInteger(value) && value >= 0 && value <= 35000) || !checkTimeoutMs || !tlsWaitMs) throw localError('INVALID_CHECK_OPTIONS');
  const value = { schema_version: 2, instance_id: identity.instance_id, profile_digest: identity.profile_digest, transport: config.transport, mode: config.mode,
    phase: 'idle', ready: false, local: { state: 'not_started', port: config.localPort }, ssh: { state: 'idle', attempt: 0, reason: null },
    tls: { state: 'not_checked', attempt: 0, checked_at: null },
    end_to_end: { state: 'not_checked', attempt: 0, checked_at: null, reason: null, configured_model_available: null, model_count: null },
    cleanup: { local_service: 'not_checked', owned_ssh: 'not_checked', remote_release: 'not_checked' } };
  let pending, closed = false, cache;
  const stamp = () => { const now = wall(); return Number.isSafeInteger(now) && now >= 0 ? now : null; };
  function fresh() {
    if (!cache || !value.ready) return false;
    const dw = wall() - cache.wall, dm = monotonic() - cache.monotonic;
    return Number.isFinite(dw) && Number.isFinite(dm) && dw >= 0 && dm >= 0 && dw < cacheMs && dm < cacheMs && Math.abs(dw - dm) <= 1000;
  }
  // Expiry changes the local ready flag only; old check timestamps remain visible.
  // Rendering/reading a snapshot never refreshes the upstream check.
  function snapshot() { return validateSharedSnapshot({ ...value, ready: value.ready && fresh(), statistics: statistics() }, identity); }
  function notify(state, reason = null) { try { Promise.resolve(onCheck({ state, reason, attempt: value.ssh.attempt })).catch(() => {}); } catch {} }
  function invalidate() {
    cache = undefined; value.ready = false; pending?.abort.abort(); pending = undefined;
    if (value.tls.state !== 'not_checked') value.tls.state = 'stale';
    if (value.end_to_end.state !== 'not_checked') value.end_to_end.state = 'stale';
  }
  async function check() {
    if (closed || value.phase !== 'running' || value.ssh.state !== 'starting') return snapshot();
    if (pending) return pending.task;
    if (fresh()) return snapshot();
    const record = { abort: new AbortController(), attempt: value.ssh.attempt };
    const timer = setTimeout(() => record.abort.abort(), checkTimeoutMs);
    pending = record; cache = undefined; value.ready = false;
    notify('checking');
    value.tls = { state: 'checking', attempt: record.attempt, checked_at: null };
    value.end_to_end = { state: 'checking', attempt: record.attempt, checked_at: null, reason: null, configured_model_available: null, model_count: null };
    const current = () => !closed && pending === record && !record.abort.signal.aborted && value.ssh.state === 'starting';
    record.task = (async () => {
      let stage = 'tls_unavailable';
      try {
        if (await abortable(probeTls(config, record.abort.signal), record.abort.signal) === false) throw localError('READY_FAILED');
        if (!current()) return snapshot();
        value.tls = { state: 'ok', attempt: record.attempt, checked_at: stamp() }; stage = 'models_unavailable';
        const result = await abortable(probeUpstream(config, record.abort.signal), record.abort.signal);
        if (!current()) return snapshot();
        if (!Number.isSafeInteger(result.model_count) || result.model_count < 0 || result.model_count > 4096 || typeof result.configured_model_available !== 'boolean') throw localError('READY_FAILED');
        value.end_to_end = { state: result.configured_model_available ? 'ok' : 'failed', attempt: record.attempt, checked_at: stamp(),
          reason: result.configured_model_available ? null : 'model_missing', model_count: result.model_count, configured_model_available: result.configured_model_available };
        value.ready = result.configured_model_available;
        if (value.ready) cache = { wall: wall(), monotonic: monotonic() };
      } catch (error) {
        if (pending === record && !closed) {
          value.ready = false;
          if (value.tls.state === 'checking') value.tls = { state: 'failed', attempt: record.attempt, checked_at: stamp() };
          value.end_to_end = { state: 'failed', attempt: record.attempt, checked_at: stamp(), reason: record.abort.signal.aborted ? 'check_timeout'
            : checkReasons.includes(error.reason) && error.reason ? error.reason : stage, configured_model_available: null, model_count: null };
        }
      } finally {
        clearTimeout(timer);
        if (pending === record) { notify(value.ready ? 'ok' : 'failed', value.end_to_end.reason); pending = undefined; }
      }
      return snapshot();
    })();
    return record.task;
  }
  function onEvent(event) {
    if (event.event === 'application') {
      if (event.state === 'listening') { value.phase = 'running'; value.local.state = 'listening'; }
      if (event.state === 'failed') invalidate();
      if (['stopped', 'cleanup_failed'].includes(event.state)) {
        invalidate(); value.phase = event.state;
        value.local.state = event.local_service === 'stopped' ? 'stopped' : event.local_service === 'not_started' ? 'not_started' : 'not_confirmed';
        value.cleanup = { local_service: ['stopped', 'not_started', 'not_confirmed'].includes(event.local_service) ? event.local_service : 'not_confirmed',
          owned_ssh: event.owned_ssh === 'stopped_or_not_started' ? event.owned_ssh : 'not_confirmed', remote_release: 'not_checked' };
      }
    }
    if (event.event === 'ssh' && sshStates.includes(event.state)) {
      invalidate();
      value.ssh = { state: event.state, attempt: Number.isSafeInteger(event.attempt) && event.attempt >= 0 ? event.attempt : value.ssh.attempt,
        reason: sshReasons.includes(event.reason) ? event.reason : null };
      if (event.state === 'starting' && !closed) void check().catch(() => {});
    }
  }
  function stop() { closed = true; invalidate(); if (!['stopped', 'cleanup_failed'].includes(value.phase)) { value.phase = 'stopping'; value.local.state = 'closing'; } }
  return { snapshot, check, onEvent, stop, async close() { const task = pending?.task; stop(); await task; } };
}
