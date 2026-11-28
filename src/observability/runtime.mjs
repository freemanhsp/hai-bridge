import { createStatistics } from './statistics.mjs';
import { openHistory } from './history.mjs';

export function createObservability({ profileDigest, instanceId, historyRoot, historyOptions = {}, statisticsOptions = {}, onWarning = () => {} }) {
  let history, starting, finalTask, ending = false, initialDropped = 0;
  const initial = [];
  const statistics = createStatistics({ ...statisticsOptions, onEvent(event) {
    if (history) history.enqueue(event);
    else if (historyRoot) {
      initial.push(event);
      if (initial.length > 20) { initial.shift(); statistics.persistence({ dropped_events: ++initialDropped }); }
    }
    if (event.type === 'history') { try { Promise.resolve(onWarning(event.reason)).catch(() => {}); } catch {} }
  } });
  return {
    statistics,
    begin(context) {
      const record = statistics.begin(context);
      return record && { ...record, finish(terminal, reason) { record.finish(ending ? 'shutdown' : terminal, reason); } };
    },
    shutdown() { ending = true; },
    async start() {
      if (!historyRoot || starting) return starting;
      starting = (async () => {
        history = await openHistory({ ...historyOptions, profileRoot: historyRoot, profileDigest, instanceId, statistics });
        for (const event of initial.splice(0)) history.enqueue(event);
      })();
      await starting;
    },
    close() {
      if (finalTask) return finalTask;
      finalTask = (async () => {
        ending = true; statistics.lifecycle({ event: 'application', state: 'stopping' }); statistics.stop();
        await starting; await history?.close();
      })();
      return finalTask;
    },
    get closing() { return ending; },
  };
}
