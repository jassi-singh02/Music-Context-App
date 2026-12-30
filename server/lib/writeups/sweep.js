// Finishes shelf albums whose writeups are missing or failed, without anyone
// opening their pages. Sources can refuse requests for minutes at a time
// (MusicBrainz often does), so an album that fails is tried again after 10 minutes, then 20, 40
// and hourly, until it's done. Albums go a few at a time, so their MusicBrainz
// searches share a request. When a whole group fails the pass stops: the
// source is down, and the next pass picks up the rest. The waits are kept in
// memory; a restart simply tries everything again.
const FIRST_MS = 2 * 60 * 1000;
const EVERY_MS = 10 * 60 * 1000;
const RETRY_MAX_MS = 60 * 60 * 1000;
const GROUP = 5; // as many as one MusicBrainz search holds

// pending() → ids of the albums that still need something; ensure(id) fetches it.
function createSweep({ name = 'Writeups sweep', pending, ensure, firstMs = FIRST_MS, now = Date.now, log = console }) {
  const waits = new Map(); // album id → { failures, until }
  let running = false;

  // { checked, finished, stopped } for this pass, or null if one is still running.
  async function sweep() {
    if (running) return null;
    running = true;
    try {
      const ids = await pending();
      const wanted = new Set(ids);
      for (const id of waits.keys()) if (!wanted.has(id)) waits.delete(id);

      const due = ids.filter(id => !(waits.get(id)?.until > now()));
      const counts = { checked: 0, finished: 0, stopped: false };
      while (due.length && !counts.stopped) {
        const group = due.splice(0, GROUP);
        await Promise.all(group.map(async id => {
          try {
            await ensure(id);
          } catch (error) {
            log.error(`${name}, album ${id}:`, error.message);
          }
        }));
        // A source that didn't answer is stored, not thrown, so look again.
        const left = new Set(await pending());
        const failed = group.filter(id => left.has(id));
        for (const id of group) {
          if (!left.has(id)) {
            waits.delete(id);
            continue;
          }
          const failures = (waits.get(id)?.failures ?? 0) + 1;
          waits.set(id, { failures, until: now() + Math.min(EVERY_MS * 2 ** (failures - 1), RETRY_MAX_MS) });
        }
        counts.checked += group.length;
        counts.finished += group.length - failed.length;
        counts.stopped = failed.length === group.length && due.length > 0;
      }
      if (counts.checked) {
        const left = counts.checked - counts.finished;
        log.log(`${name}: ${counts.checked} shelf albums checked, ${counts.finished} finished${left ? `, ${left} to try again` : ''}${counts.stopped ? ' (stopped early: sources aren’t answering)' : ''}.`);
      }
      return counts;
    } finally {
      running = false;
    }
  }

  function start() {
    const run = () => sweep().catch(error => log.error(`${name}:`, error.message));
    setTimeout(() => {
      run();
      setInterval(run, EVERY_MS).unref();
    }, firstMs).unref();
  }

  return { sweep, start };
}

module.exports = { createSweep, EVERY_MS, RETRY_MAX_MS, GROUP };
