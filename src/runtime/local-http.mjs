import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { canonicalLocalJson, decodeLocalJson, createLocalHello, verifyLocalHello, createLocalIdentity, verifyLocalIdentity,
  createLocalRequest, verifyLocalRequest, createLocalResponse, verifyLocalResponse, createLocalChallengeStore,
  localProfileDigest, LOCAL_ROUTES, LOCAL_MAX_BYTES, LOCAL_RATE_PER_SECOND, LOCAL_RATE_BURST } from './local-protocol.mjs';

export const localError = code => Object.assign(new Error('Local bridge request unavailable; start or check your own bridge. No other listener was changed.'), { code });
export function abortable(task, signal) {
  if (signal.aborted) { Promise.resolve(task).catch(() => {}); return Promise.reject(localError('LOCAL_CONTROL_CANCELLED')); }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (failed, value) => {
      if (settled) return; settled = true; signal.removeEventListener('abort', abort);
      failed ? reject(value) : resolve(value);
    };
    const abort = () => finish(true, localError('LOCAL_CONTROL_CANCELLED'));
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(task).then(value => finish(false, value), error => finish(true, error));
    if (signal.aborted) abort();
  });
}

function readBody(stream, { maxBytes, signal, timeoutMs = 2000 }) {
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [], timer, done = false;
    const finish = (error, value) => {
      if (done) return; done = true; clearTimeout(timer);
      stream.removeListener('data', data); stream.removeListener('end', end);
      stream.removeListener('error', failed); stream.removeListener('aborted', failed);
      signal?.removeEventListener('abort', failed);
      chunks = []; error ? reject(error) : resolve(value);
    };
    const failed = () => finish(localError('LOCAL_CONTROL_UNAVAILABLE'));
    // Keep late stream errors handled after aborted/timeout cleanup until close.
    const discardError = () => {};
    stream.on('error', discardError);
    stream.once('close', () => stream.removeListener('error', discardError));
    const data = chunk => {
      size += chunk.length;
      if (size > maxBytes) { finish(localError('LOCAL_CONTROL_TOO_LARGE')); stream.resume(); }
      else chunks.push(chunk);
    };
    const end = () => finish(null, Buffer.concat(chunks));
    stream.on('data', data); stream.once('end', end); stream.once('error', failed); stream.once('aborted', failed);
    signal?.addEventListener('abort', failed, { once: true });
    timer = setTimeout(failed, timeoutMs);
    if (signal?.aborted) failed();
    if (Number(stream.headers['content-length'] || 0) > maxBytes) { finish(localError('LOCAL_CONTROL_TOO_LARGE')); stream.resume(); }
  });
}

// Native HTTP: no proxy environment, redirects, retries, cookies or arbitrary URL.
export function boundedLoopbackJson(port, route, { method = 'POST', body, headers = {}, signal, maxBytes = LOCAL_MAX_BYTES, timeoutMs = 3000, canonical = true } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : canonicalLocalJson(body);
    const request = http.request({ hostname: '127.0.0.1', port, path: route, method, agent: false, signal,
      headers: { ...headers, connection: 'close', ...(payload === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }) } }, async response => {
      try {
        if (!response.headers['content-type']?.startsWith('application/json') || response.headers['content-encoding']) throw localError('LOCAL_BRIDGE_UNTRUSTED');
        const bytes = await readBody(response, { maxBytes, signal, timeoutMs });
        resolve({ status: response.statusCode, body: canonical ? decodeLocalJson(bytes) : JSON.parse(bytes.toString('utf8')) });
      } catch { request.destroy(); reject(localError('LOCAL_BRIDGE_UNTRUSTED')); }
    });
    const timer = setTimeout(() => request.destroy(localError('LOCAL_CONTROL_UNAVAILABLE')), timeoutMs);
    request.once('close', () => clearTimeout(timer));
    request.once('error', error => reject(localError(error.code === 'ECONNREFUSED' ? 'LOCAL_BRIDGE_MISSING' : signal?.aborted ? 'LOCAL_CONTROL_CANCELLED' : 'LOCAL_CONTROL_UNAVAILABLE')));
    request.end(payload);
  });
}

export async function queryLocalBridge(config, { check = false, timeoutMs = check ? 35000 : 3000, signal, validateSnapshot } = {}) {
  const profileDigest = localProfileDigest(config); // Validate public config before any request.
  const combined = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  const hello = createLocalHello();
  const first = await boundedLoopbackJson(config.localPort, LOCAL_ROUTES.identity, { body: hello, signal: combined, timeoutMs });
  if (first.status !== 200) throw localError('LOCAL_BRIDGE_UNTRUSTED');
  let proof;
  try { proof = verifyLocalIdentity(config.token, first.body, { clientNonce: hello.client_nonce,
    profileDigest, origin: 'http://127.0.0.1:' + config.localPort }); }
  catch { throw localError('LOCAL_BRIDGE_UNTRUSTED'); }
  const request = createLocalRequest(config.token, proof, check ? LOCAL_ROUTES.check : LOCAL_ROUTES.status);
  const reply = await boundedLoopbackJson(config.localPort, request.route, { body: request, signal: combined, timeoutMs });
  try {
    const verified = verifyLocalResponse(config.token, reply.body, request);
    if (verified.status !== reply.status) throw localError('LOCAL_BRIDGE_UNTRUSTED');
    return { status: verified.status, snapshot: validateSnapshot ? validateSnapshot(verified.body, proof) : verified.body, identity: proof };
  } catch { throw localError('LOCAL_BRIDGE_UNTRUSTED'); }
}

export function createLocalControl({ token, context, snapshot, check, monotonic = () => performance.now(), challenges = createLocalChallengeStore(), readTimeoutMs = 2000, checkTimeoutMs = 35000 }) {
  if (!Number.isInteger(readTimeoutMs) || readTimeoutMs < 1 || readTimeoutMs > 2000
    || !Number.isInteger(checkTimeoutMs) || checkTimeoutMs < 1 || checkTimeoutMs > 35000) throw localError('INVALID_CONTROL_OPTIONS');
  let closed = false, budget = LOCAL_RATE_BURST, last = monotonic();
  const pending = new Map();
  function send(response, status, body) {
    if (response.destroyed || response.writableEnded) return;
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', connection: 'close' });
    response.end(canonicalLocalJson(body));
  }
  function reject(req, res, status) { req.resume(); send(res, status, { error: { code: 'local_control_refused' } }); }
  function handle(req, res) {
    if (!req.url?.startsWith('/_haib')) return false;
    if (closed) { reject(req, res, 503); return true; }
    if (![LOCAL_ROUTES.identity, LOCAL_ROUTES.status, LOCAL_ROUTES.check].includes(req.url)) { reject(req, res, 404); return true; }
    if (req.method !== 'POST') { reject(req, res, 405); return true; }
    // These are non-browser same-user control calls; no CORS or ambient credentials.
    if (req.headers.host !== context.origin.slice('http://'.length) || req.headers.origin || req.headers.authorization || req.headers['content-encoding']
      || req.headers['content-type'] !== 'application/json') { reject(req, res, 400); return true; }
    const now = monotonic();
    budget = Math.min(LOCAL_RATE_BURST, budget + Math.max(0, now - last) * LOCAL_RATE_PER_SECOND / 1000); last = now;
    if (!Number.isFinite(budget) || budget < 1 || pending.size >= 8) { reject(req, res, 429); return true; }
    budget--;
    const abort = new AbortController();
    const deadline = setTimeout(() => abort.abort(), checkTimeoutMs);
    const stopped = () => abort.abort(); res.once('close', stopped);
    const task = (async () => {
      let message;
      try { message = decodeLocalJson(await readBody(req, { maxBytes: LOCAL_MAX_BYTES, signal: abort.signal, timeoutMs: readTimeoutMs })); }
      catch (error) { reject(req, res, error.code === 'LOCAL_CONTROL_TOO_LARGE' ? 413 : 400); return; }
      try {
        if (req.url === LOCAL_ROUTES.identity) {
          const nonce = verifyLocalHello(message);
          send(res, 200, createLocalIdentity(token, context, nonce, challenges.issue(nonce))); return;
        }
        // Bind signed fields to the actual HTTP envelope before consuming its challenge.
        if (message.method !== req.method || message.route !== req.url) { reject(req, res, 403); return; }
        verifyLocalRequest(token, message, context, challenges);
      } catch { reject(req, res, 403); return; }
      try {
        const value = req.url === LOCAL_ROUTES.check ? await abortable(check(), abort.signal) : snapshot();
        const status = req.url === LOCAL_ROUTES.check && !value.ready ? 503 : 200;
        send(res, status, createLocalResponse(token, message, status, value));
      } catch { reject(req, res, 503); }
    })().catch(() => reject(req, res, 503)).finally(() => { clearTimeout(deadline); pending.delete(abort); res.removeListener('close', stopped); });
    pending.set(abort, task); return true;
  }
  return { handle, async close() { closed = true; challenges.clear(); for (const abort of pending.keys()) abort.abort(); await Promise.allSettled([...pending.values()]); } };
}
