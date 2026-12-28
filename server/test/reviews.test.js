const test = require('node:test');
const assert = require('node:assert/strict');
const { createShelfStore } = require('../lib/shelf-store');
const { createReviewStats } = require('../lib/review-stats');
const { listCollection } = require('../lib/collection');
const { MOST_RECENT, IS_REVIEW } = require('../lib/log-rules');

const row = (id, albumId, listenedOn, rating, note) => ({
  id: String(id), listened_on: listenedOn, rating, note, created_at: 't', updated_at: 't',
  entry_id: String(albumId + 100), album_id: String(albumId), artist: 'Kraftwerk', title: `Album ${albumId}`, year: 1977, cover_url: null,
});

test('reviews: each Collection album with a log once, with its review, latest rating and listens', async () => {
  let sql;
  const db = {
    async query(text) {
      sql = text;
      return { rows: [
        row(9, 1, '2026-12-21', '8.0', null),
        row(8, 2, null, '7.5', 'On headphones'),
        row(7, 1, '2026-11-19', '10.0', 'Best front to back'),
        row(6, 3, '2026-11-02', null, null),
      ] };
    },
  };
  const { albums } = await createShelfStore(db).reviews();
  assert.deepEqual(albums.map(a => a.albumId), [1, 2, 3]);
  assert.equal(albums[0].entryId, 101);
  assert.deepEqual(albums[0].album, { artist: 'Kraftwerk', title: 'Album 1', year: 1977, coverUrl: null });
  assert.equal(albums[0].review.id, 7);
  assert.equal(albums[0].review.rating, 10);
  assert.equal(albums[0].latest.rating, 8);
  assert.deepEqual(albums[0].listens, ['2026-12-21', '2026-11-19']);
  // An undated entry counts as a review, and isn't a listen.
  assert.equal(albums[1].review.id, 8);
  assert.deepEqual(albums[1].listens, []);
  // A blank listen still reaches the calendar.
  assert.equal(albums[2].latest, null);
  assert.deepEqual(albums[2].listens, ['2026-11-02']);
  assert.ok(sql.includes(MOST_RECENT));
  assert.match(sql, /s\.archived_at IS NULL/);
});

test('one rule for the most recent rating: the shelf, the Collection and the stats all use it', async () => {
  const seen = [];
  const db = { async query(sql) { seen.push(sql); return { rows: [] }; } };
  await createShelfStore(db).recentEntries();
  await createReviewStats({ db }).stats();
  await listCollection(db);
  const rated = seen.filter(sql => /log_entries/.test(sql));
  assert.ok(rated.length >= 4);
  for (const sql of rated) {
    assert.ok(sql.includes(MOST_RECENT), sql.slice(0, 80));
    assert.doesNotMatch(sql, /NULLS LAST, l\.created_at/);
  }
  assert.ok(rated.at(-1).includes(IS_REVIEW));
});
