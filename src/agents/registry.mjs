import { codexArguments, runCodex, resolveCodexInvocation } from './codex.mjs';

// Static, audited adapters only: no plugin loading, shell templates or auto-install.
const codex = Object.freeze({
  id: 'codex', protocols: Object.freeze(['openai-responses']),
  arguments: codexArguments,
  resolve: resolveCodexInvocation,
  run({ origin, model, token }, userArgs, env, options) {
    // The adapter never receives SSH keys, device signing keys or A/HAI credentials.
    return runCodex({ model, token }, origin, userArgs, env, options);
  },
});
export function agentIds() { return ['codex']; }
export function getAgent(id) {
  if (id !== 'codex') throw new Error('Unsupported agent; currently only codex is available');
  return codex;
}
