// One synthetic text frame: no config, credentials, network, history writes or billable models.
import { renderPanel } from '../../src/ui/format.mjs';
import { createStatistics } from '../../src/observability/statistics.mjs';
const stats = createStatistics({ wall: () => 1795651200000 });
stats.lifecycle({ event: 'application', state: 'listening' });
for (let i = 0; i < 38; i++) {
  const r = stats.begin({ kind: 'model' }); r.accept(); r.input(4096); r.output(65536); r.status(i === 37 ? 429 : 200); r.finish(i === 37 ? 'http_error' : 'completed');
}
stats.lifecycle({ event: 'ssh', state: 'starting', attempt: 1 });
stats.lifecycle({ event: 'ssh', state: 'starting', attempt: 2 });
const snapshot = { local: { state: 'listening', port: 18084 }, ssh: { state: 'starting', attempt: 2 }, ready: false,
  tls: { state: 'ok', checked_at: 1795651185000 }, end_to_end: { state: 'ok', checked_at: 1795651185000 }, statistics: stats.snapshot() };
console.log(renderPanel(snapshot, { columns: 110, rows: 25, now: 1795651200000, version: '0.5.1' }));
