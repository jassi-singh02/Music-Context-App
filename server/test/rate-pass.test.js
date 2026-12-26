const test = require('node:test');
const assert = require('node:assert/strict');
const { createRatePass, topTrack } = require('../lib/rate-pass');

test('topTrack: your most-played track; a tie goes to the earlier one; no plays, none', () => {
  const tracklist = [{ title: 'Only Shallow' }, { title: 'Loomer' }, { title: 'Sometimes' }];
  assert.deepEqual(topTrack(tracklist, [{ plays: 12 }, { plays: 3 }, { plays: 48 }]), { title: 'Sometimes', plays: 48 });
  assert.deepEqual(topTrack(tracklist, [{ plays: 9 }, { plays: 9 }, { plays: 0 }]), { title: 'Only Shallow', plays: 9 });
  assert.equal(topTrack(tracklist, [{ plays: 0 }, { plays: 0 }, { plays: 0 }]), null);
});

function fakeDb(lineRows, counts = { to_go: 2, skipped: 1 }) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      if (/count\(\*\) FILTER/.test(sql)) return { rows: [counts] };
      if (/ORDER BY s\.rate_skipped_at ASC NULLS FIRST, pc\.plays DESC NULLS LAST/.test(sql)) return { rows: lineRows.slice(0, params[0]) };
      if (/SELECT id, tracklist FROM albums/.test(sql)) return { rows: [{ id: params[0], tracklist: [] }] };
      if (/UPDATE shelf_entries SET rate_skipped_at = now\(\)/.test(sql)) return { rowCount: params[0] === 1 ? 1 : 0 };
      if (/UPDATE shelf_entries SET rate_skipped_at = NULL/.test(sql)) return { rowCount: 1 };
      throw new Error(`unexpected query: ${sql}`);
    },
  };
}

const shelf = { getEntry: async id => ({ id, album: { id: id * 10, title: `Album ${id}` } }) };
const tags = { forAlbum: async () => [{ id: 1, name: 'night' }] };

test('the line: unrated, unqueued Collection albums, skipped last, with counts', async () => {
  const db = fakeDb([
    { id: '1', album_id: '10', rate_skipped_at: null, plays: 400 },
    { id: '2', album_id: '20', rate_skipped_at: '2026-12-26T10:00:00Z', plays: 900 },
  ]);
  const result = await createRatePass({ db, shelf, tags }).next({ limit: 5 });
  assert.equal(result.toGo, 2);
  assert.equal(result.skipped, 1);
  assert.deepEqual(result.items.map(i => [i.entry.id, i.skipped]), [[1, false], [2, true]]);
  assert.deepEqual(result.items[0].tags, [{ id: 1, name: 'night' }]);
  const line = db.calls.find(c => /LIMIT \$1/.test(c.sql)).sql;
  assert.match(line, /s\.archived_at IS NULL/);
  assert.match(line, /s\.queued_at IS NULL/);
  assert.match(line, /l\.rating IS NOT NULL/);
});

test('limit 0 gives the counts alone', async () => {
  const db = fakeDb([{ id: '1', album_id: '10', rate_skipped_at: null, plays: 1 }]);
  const result = await createRatePass({ db, shelf, tags }).next({ limit: 0 });
  assert.deepEqual(result.items, []);
  assert.equal(db.calls.length, 1);
});

test('skip needs an album in the Collection', async () => {
  const pass = createRatePass({ db: fakeDb([]), shelf, tags });
  assert.equal(await pass.skip(1), true);
  assert.equal(await pass.skip(2), false);
  assert.equal(await pass.unskip(1), true);
});
