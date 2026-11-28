export { codexArguments, runCodex } from './agents/codex.mjs';
import { loopbackUrl } from './config.mjs';
import { PACKAGE_NAME, VERSION } from './version.mjs';

export function clientOrigin(config, override) {
  return loopbackUrl(override || `http://127.0.0.1:${config.localPort}`).origin;
}

export async function diagnose(config, origin, { signal } = {}) {
  const headers = { Authorization: `Bearer ${config.token}` };
  const timeout = milliseconds => signal ? AbortSignal.any([signal, AbortSignal.timeout(milliseconds)]) : AbortSignal.timeout(milliseconds);
  const health = await fetch(`${origin}/healthz`, { headers, signal: timeout(10000), redirect: 'error' });
  if (!health.ok) throw new Error(`Bridge health check returned HTTP ${health.status}`);
  const models = await fetch(`${origin}/openai/v1/models`, { headers, signal: timeout(15000), redirect: 'error' });
  if (!models.ok) throw new Error(`Upstream model list returned HTTP ${models.status}`);
  const body = await models.json();
  if (!Array.isArray(body.data)) throw new Error('Upstream returned an unexpected model-list format');
  const mock = body.mock === true;
  return { bridge: 'ok', hai: mock ? 'not_checked' : 'ok', mock, model_count: body.data.length,
    configured_model_available: body.data.some(model => model.id === config.model) };
}

export async function probeInference(config, origin, model = 'gpt-6-luna') {
  const response = await fetch(`${origin}/openai/v1/responses`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json',
      'User-Agent': PACKAGE_NAME + '-probe/' + VERSION },
    body: JSON.stringify({ model, input: 'Reply only with OK.', max_output_tokens: 64,
      reasoning: { effort: 'low' }, store: false, stream: true }),
  });
  if (!response.ok) throw new Error(`Responses probe returned HTTP ${response.status}`);
  if (!response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('Expected SSE response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '', textLength = 0, completed = false, usage;
  const eventTypes = new Set();
  function consume(line) {
    if (!line.startsWith('data:')) return;
    const value = line.slice(5).trim();
    if (!value || value === '[DONE]') return;
    const event = JSON.parse(value);
    eventTypes.add(event.type);
    if (event.type === 'error' || event.type === 'response.failed') throw new Error('Upstream reported a streaming error');
    if (event.type === 'response.output_text.delta') textLength += event.delta?.length || 0;
    if (event.type === 'response.completed') { completed = true; usage = event.response?.usage; }
  }
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      pending += decoder.decode(chunk.value, { stream: true });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      lines.forEach(consume);
    }
    pending += decoder.decode();
    if (pending.trim()) consume(pending);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  if (!completed) throw new Error('Stream ended without response.completed');
  return { http_status: response.status, completed, output_characters: textLength,
    event_types: [...eventTypes], input_tokens: usage?.input_tokens, output_tokens: usage?.output_tokens };
}
