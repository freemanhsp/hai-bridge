import { classifyRequest } from './statistics.mjs';

// Map raw routing information to a finite category before invoking an observer.
// No data listener: request bytes are reported from the existing forwarding limiter.
export function observeHttpRequest(observer, req, res, isClosing = () => false) {
  const kind = classifyRequest(req.method, req.url);
  let record;
  try { if (kind && observer) record = observer({ kind }); } catch {}
  let finished = false, rejected = false, cancelled = false, failure;
  const call = (method, ...args) => { try { const value = record?.[method]?.(...args); value?.catch?.(() => {}); } catch {} };
  const finish = complete => {
    if (finished) return; finished = true;
    const outcome = isClosing() ? 'shutdown' : cancelled ? 'cancelled' : rejected ? 'rejected'
      : failure || !complete ? failure ? 'transport_error' : 'cancelled' : res.statusCode >= 400 ? 'http_error' : 'completed';
    call('finish', outcome, failure || (rejected ? 'local_route' : null));
  };
  if (record) {
    res.once('finish', () => finish(true)); res.once('close', () => finish(res.writableFinished));
    req.once('aborted', () => { cancelled = true; }); req.once('error', () => { cancelled = true; });
  }
  return {
    enabled: !!record, accept() { call('accept'); }, input(n) { call('input', n); }, output(n) { call('output', n); },
    status(code) { call('status', code); }, reject(reason) { rejected = true; failure = reason; },
    failure(reason) { if (!failure) failure = reason; },
  };
}
