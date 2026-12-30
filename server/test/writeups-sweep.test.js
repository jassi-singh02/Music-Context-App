const test = require('node:test');
const assert = require('node:assert/strict');
const { createSweep, EVERY_MS, RETRY_MAX_MS, GROUP } = require('../lib/writeups/sweep');

const quiet = { log() {}, error() {} };

// Albums that need writeups, a source that can be down, and a clock to move.
function setup(ids) {
  const state = { left: new Set(ids), down: true, time: 0, tried: [] };
  const sweeper = createSweep({
    pending: async () => [...state.left],
    // Like the real one: a source that doesn't answer is stored as an error, not thrown.
    ensure: async id => { state.tried.push(id); if (!state.down) state.left.delete(id); },
    now: () => state.time,
    log: quiet,
  });
  return { state, ...sweeper };
}

test('an album that failed is finished once the source is back, without its page being opened', async () => {
  const { state, sweep } = setup([533]);
  assert.deepEqual(await sweep(), { checked: 1, finished: 0, stopped: false });
  state.down = false;
  state.time += EVERY_MS; // the next pass, not the next day
  assert.deepEqual(await sweep(), { checked: 1, finished: 1, stopped: false });
  assert.equal(state.left.size, 0);
});

test('an album that keeps failing waits longer each time, up to an hour, and is never dropped', async () => {
  const { state, sweep } = setup([1]);
  const triedAt = [];
  for (; state.time <= 5 * RETRY_MAX_MS; state.time += EVERY_MS) {
    if ((await sweep()).checked) triedAt.push(state.time / EVERY_MS);
  }
  assert.deepEqual(triedAt, [0, 1, 3, 7, 13, 19, 25]);
});

test('during an outage a pass stops after one group; the next one takes the albums not tried yet', async () => {
  const ids = Array.from({ length: GROUP + 2 }, (_, i) => i + 1);
  const { state, sweep } = setup(ids);
  assert.deepEqual(await sweep(), { checked: GROUP, finished: 0, stopped: true });
  assert.deepEqual(state.tried, ids.slice(0, GROUP));
  state.down = false;
  await sweep();
  assert.deepEqual(state.tried, ids);
  state.time += EVERY_MS;
  await sweep();
  assert.equal(state.left.size, 0);
});

test('one album throwing does not stop the rest, and passes never overlap', async () => {
  const left = new Set([1, 2]);
  const { sweep } = createSweep({
    pending: async () => [...left],
    ensure: async id => { if (id === 1) throw new Error('database hiccup'); left.delete(id); },
    log: quiet,
  });
  const [first, second] = await Promise.all([sweep(), sweep()]);
  assert.deepEqual(first, { checked: 2, finished: 1, stopped: false });
  assert.equal(second, null);
});
