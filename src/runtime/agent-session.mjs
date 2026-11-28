import fs from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { loadApplicationConfig } from '../app-config.mjs';
import { resolveDefaultClientFile } from '../profiles.mjs';
import { getAgent } from '../agents/registry.mjs';
import { observe } from '../tunnel.mjs';
import { querySharedBridge } from './shared-bridge.mjs';
import { abortable, localError } from './local-http.mjs';

function cancellation(signals) {
  const abort = new AbortController(), stop = () => abort.abort();
  signals.once('SIGINT', stop); signals.once('SIGTERM', stop);
  return { signal: abort.signal, close() { signals.removeListener('SIGINT', stop); signals.removeListener('SIGTERM', stop); } };
}
async function selectedClient({ clientFile, profileDir }, signal) {
  try {
    const file = clientFile || await abortable(resolveDefaultClientFile(profileDir), signal);
    const config = await abortable(loadApplicationConfig(file, 'client'), signal);
    return { file, config };
  } catch (error) { if (signal.aborted) throw error; throw localError('CLIENT_CONFIG_INVALID'); }
}
const within = (directory, parent) => {
  const relative = path.relative(parent, directory);
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
};
async function projectDirectory(project, file, config, signal) {
  try {
    const cwd = await abortable(fs.realpath(path.resolve(project || process.cwd())), signal);
    if (!(await abortable(fs.stat(cwd), signal)).isDirectory()) throw localError('PROJECT_INVALID');
    const roots = await abortable(Promise.all([fs.realpath(path.dirname(path.resolve(file))), fs.realpath(config.tlsDirectory)]), signal);
    if (roots.some(root => within(cwd, root) || within(root, cwd))) throw localError('PROJECT_PRIVATE');
    return cwd;
  } catch (error) { if (signal.aborted || error.code === 'PROJECT_PRIVATE') throw error; throw localError('PROJECT_INVALID'); }
}

// Read-only control client. No tool/HTTP listener/SSH is started, even on failure.
export async function readSharedStatus(selection = {}, { signals = process, check = false, queryOptions = {} } = {}) {
  const cancel = cancellation(signals);
  try {
    const { config } = await selectedClient(selection, cancel.signal);
    return await querySharedBridge(config, { ...queryOptions, check, signal: cancel.signal });
  } finally { cancel.close(); }
}

// Own only this terminal's agent process. Never stop, start or adopt the shared service.
export async function launchSharedAgent({ agentId = 'codex', clientFile, profileDir, project, userArgs = [] } = {}, {
  signals = process, env = process.env, onEvent = () => {}, agentOptions = {}, queryOptions = {},
} = {}) {
  const cancel = cancellation(signals);
  const emit = state => observe(onEvent, { event: 'agent', agent: 'codex', state });
  let launched = false;
  try {
    let adapter;
    try { adapter = getAgent(agentId); } catch { throw localError('AGENT_UNSUPPORTED'); }
    const { file, config } = await selectedClient({ clientFile, profileDir }, cancel.signal);
    if (config.mode !== 'hai') throw localError('AGENT_REAL_HAI_REQUIRED');
    const cwd = await projectDirectory(project, file, config, cancel.signal);
    const invocation = await abortable(adapter.resolve(env, { platform: agentOptions.platform, cwd }), cancel.signal);
    await emit('checking_bridge');
    // Identity proof is verified before the explicit bounded check is sent.
    const result = await querySharedBridge(config, { ...queryOptions, check: true, signal: cancel.signal });
    if (result.status !== 200 || !result.snapshot.ready || !result.snapshot.end_to_end.configured_model_available) {
      throw Object.assign(localError('SHARED_NOT_READY'), { reason: result.snapshot.end_to_end.reason });
    }
    if (cancel.signal.aborted) return 130;
    await emit('starting');
    if (cancel.signal.aborted) return 130;
    launched = true;
    const code = await adapter.run({ origin: result.identity.origin, model: config.model, token: config.token }, userArgs, env, {
      ...agentOptions, invocation, cwd, signal: cancel.signal, signals: new EventEmitter(),
    });
    return cancel.signal.aborted ? 130 : Number.isInteger(code) && code >= 0 && code <= 255 ? code : 1;
  } catch (error) {
    if (cancel.signal.aborted) return 130;
    if (launched) throw localError('AGENT_START_FAILED');
    throw error;
  } finally {
    cancel.close();
    if (launched) await emit('stopped').catch(() => {});
  }
}
