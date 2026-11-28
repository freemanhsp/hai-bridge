import { EventEmitter } from 'node:events';
import { loadApplicationConfig } from '../app-config.mjs';
import { resolveDefaultClientFile, profileDirectory } from '../profiles.mjs';
import { runApplication } from '../app-runtime.mjs';
import { startHaiClient } from '../app-transport.mjs';
import { startDeviceClient } from '../device-transport.mjs';
import { observe } from '../tunnel.mjs';
import { localNonce, localProfileDigest } from './local-protocol.mjs';
import { createLocalControl, queryLocalBridge, localError } from './local-http.mjs';
import { createBridgeState, validateSharedSnapshot } from './bridge-state.mjs';
import { createObservability } from '../observability/runtime.mjs';

export async function querySharedBridge(config, options = {}) {
  const result = await queryLocalBridge(config, { ...options, validateSnapshot: validateSharedSnapshot });
  if (result.snapshot.mode !== config.mode || result.snapshot.transport !== config.transport) throw localError('LOCAL_BRIDGE_UNTRUSTED');
  return result;
}
export async function startSharedBridge({ clientFile, profileDir } = {}, options = {}) {
  const file = clientFile || await resolveDefaultClientFile(profileDir);
  return runSharedBridge(await loadApplicationConfig(file, 'client'), { ...options, historyRoot: profileDirectory(profileDir) });
}

// Own HTTP/SSH only. No agent, PID takeover, background launch or model inference.
export async function runSharedBridge(config, { signals = process, onEvent = () => {}, runtimeOptions = {}, stateOptions = {}, controlOptions = {}, queryOptions = {},
  historyRoot, historyOptions = {}, statisticsOptions = {}, onSnapshotSource = () => {} } = {}) {
  if (config.role !== 'client' || !['app-device', 'app-tls'].includes(config.transport) || !['mock', 'hai'].includes(config.mode)
    || (config.transport === 'app-tls' && config.mode === 'mock')) throw localError('SHARED_PRIVATE_TOKEN_REQUIRED');
  const identity = { instance_id: localNonce(), profile_digest: localProfileDigest(config), origin: 'http://127.0.0.1:' + config.localPort };
  const telemetry = createObservability({ profileDigest: identity.profile_digest, instanceId: identity.instance_id,
    historyRoot, historyOptions, statisticsOptions,
    onWarning(reason) { return observe(onEvent, { event: 'history', state: 'disabled', reason }); } });
  const state = createBridgeState(config, identity, { ...stateOptions, statistics: telemetry.statistics.snapshot,
    onCheck(event) { telemetry.statistics.event('check', event.state, event); } });
  const control = createLocalControl({ ...controlOptions, token: config.token, context: identity, snapshot: state.snapshot, check: state.check });
  const abort = new AbortController(), runtimeSignals = new EventEmitter();
  let stopping = false, owned = false;
  const stop = () => { if (stopping) return; stopping = true; telemetry.shutdown(); abort.abort(); state.stop(); runtimeSignals.emit('SIGTERM'); };
  signals.once('SIGINT', stop); signals.once('SIGTERM', stop);
  const probe = () => querySharedBridge(config, { ...queryOptions, check: false, timeoutMs: 3000, signal: abort.signal });
  const duplicate = async result => { await observe(onEvent, { event: 'shared_bridge', state: 'already_running', snapshot: result.snapshot }); return { code: 0, alreadyRunning: true, snapshot: result.snapshot }; };
  const baseStart = runtimeOptions.startClient || (config.transport === 'app-device' ? startDeviceClient : startHaiClient);
  try {
    try { return await duplicate(await probe()); }
    catch (error) { if (stopping) return { code: 130, alreadyRunning: false, snapshot: state.snapshot() }; if (error.code !== 'LOCAL_BRIDGE_MISSING') throw error; }
    if (stopping) return { code: 130, alreadyRunning: false, snapshot: state.snapshot() };
    try {
      const code = await runApplication(config, { ...runtimeOptions, signals: runtimeSignals, bindClientFirst: true,
        async startClient(pair, options) {
          const service = await baseStart(pair, { ...options, localControl: control.handle,
            observeRequest: telemetry.begin, beforeClose: telemetry.close }); owned = true;
          try { await telemetry.start(); }
          catch { await service.close(); throw localError('HISTORY_START_ERROR'); }
          // Only an actual HTTP owner hands the local read-only source to display consumers.
          // Display failures cannot affect forwarding; this getter never probes the upstream.
          try { Promise.resolve(onSnapshotSource(state.snapshot)).catch(() => {}); } catch {}
          return { ...service, async close() {
            try { await state.close(); await control.close(); }
            finally { try { await service.close(); } finally { await telemetry.close(); } }
          } };
        },
        async onEvent(event) { state.onEvent(event); telemetry.statistics.lifecycle(event); await observe(onEvent, { event: 'shared_bridge', state: 'update', source: event.event, snapshot: state.snapshot() }); },
        onListening: undefined,
      });
      return { code: stopping ? 130 : code === 0 ? 0 : 1, alreadyRunning: false, snapshot: state.snapshot() };
    } catch (error) {
      if (error.code === 'EADDRINUSE' && !owned && !stopping) {
        // The winner installed its control handler before binding. Verify, never adopt by PID.
        return await duplicate(await probe());
      }
      throw error;
    }
  } finally {
    signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop);
    await state.close(); await control.close();
    if (owned) await telemetry.close();
  }
}
