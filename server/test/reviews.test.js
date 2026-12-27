const test = require('node:test');
const assert = require('node:assert/strict');
const { createShelfStore, REVIEWS_CAP } = require('../lib/shelf-store');

test('reviews: every dated entry of a Collection album, newest first, with the album year', async () => {
  const seen = [];
  const db = {
    async query(sql, params) {
      seen.push({ sql, params });
      if (/count\(\*\)/.test(sql)) return { rows: [{ n: 2 }] };
      return {
        rows: [
          { id: '7', listened_on: '2026-12-20', rating: '9.5', note: 'on headphones', created_at: 't', updated_at: 't',
            entry_id: '3', album_id: '11', artist: 'Kraftwerk', title: 'Trans-Europe Express', year: 1977, cover_url: null },
          { id: '5', listened_on: '2026-11-02', rating: null, note: null, created_at: 't', updated_at: 't',
            entry_id: '4', album_id: '12', artist: 'Ween', title: 'Quebec', year: 2003, cover_url: 'c.jpg' },
        ],
      };
    },
  };
  const result = await createShelfStore(db).reviews();
  assert.equal(result.total, 2);
  assert.equal('years' in result, false);
  assert.deepEqual(result.entries[0].album, { artist: 'Kraftwerk', title: 'Trans-Europe Express', year: 1977, coverUrl: null });
  assert.equal(result.entries[0].rating, 9.5);
  assert.equal(result.entries[1].rating, null);
  assert.equal(result.entries[1].albumId, 12);

  const list = seen.find(q => !/count\(\*\)/.test(q.sql));
  assert.match(list.sql, /s\.archived_at IS NULL AND l\.listened_on IS NOT NULL/);
  assert.match(list.sql, /ORDER BY l\.listened_on DESC, l\.created_at DESC/);
  assert.deepEqual(list.params, [REVIEWS_CAP]);
});
