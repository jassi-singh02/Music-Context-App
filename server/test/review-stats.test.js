const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { createReviewStats, summarize, versus } = require('../lib/review-stats');

const critics = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'shared', 'critics.mjs')).href);

test('critics: x/y scores out of ten, averaged; aggregators and stars-as-text left out', async () => {
  const { criticAverage, aggregateScores } = await critics();
  const ratings = [
    { publication: 'Pitchfork', score_text: '8.6/10' },
    { publication: 'AllMusic', score_text: '4/5' },
    { publication: 'Metacritic', score_text: '91/100' },
    { publication: 'Rolling Stone', score_text: 'favorable' },
  ];
  assert.deepEqual(criticAverage(ratings), { average: 8.3, count: 2 });
  assert.equal(criticAverage([{ publication: 'Metacritic', score_text: '91/100' }]), null);
  assert.equal(criticAverage([]), null);
  assert.deepEqual(aggregateScores(ratings).map(r => r.publication), ['Metacritic']);
});

test('summarize: 20 half-point buckets, average to one place, median of an even count', () => {
  const s = summarize([10, 9.5, 9, 7.5, 0.5, 9]);
  assert.equal(s.counts.length, 20);
  assert.equal(s.counts[19], 1); // 10
  assert.equal(s.counts[17], 2); // 9
  assert.equal(s.counts[0], 1); // 0.5
  assert.equal(s.ratedCount, 6);
  assert.equal(s.average, 7.6);
  assert.equal(s.median, 9);
  assert.deepEqual(summarize([]), { counts: Array(20).fill(0), ratedCount: 0, average: null, median: null });
});

test('versus: the biggest gaps each way, at least a point apart, three at most', () => {
  const row = (title, yours, critics) => ({ albumId: title.length, title, artist: 'x', yours, critics });
  const result = versus([
    row('Quebec', 9, 6.2), row('Close', 8, 7.4), row('Loveless', 10, 9.4),
    row('A', 9, 5), row('B', 8, 6), row('C', 10, 8.9), row('D', 9, 7.5),
    row('Hard', 5, 8.8),
  ]);
  assert.deepEqual(result.higher.map(r => r.title), ['A', 'Quebec', 'B']);
  assert.deepEqual(result.lower.map(r => r.title), ['Hard']);
  assert.equal('gap' in result.higher[0], false);
});

test('stats: all-time ratings, the year in numbers by month, the unrated count', async () => {
  const db = {
    async query(sql, params) {
      if (/album_writeups/.test(sql)) {
        return { rows: [{ album_id: '1', title: 'Quebec', artist: 'Ween', rating: 9, ratings: [{ publication: 'Pitchfork', score_text: '6.2/10' }] }] };
      }
      if (/count\(DISTINCT s\.album_id\)/.test(sql)) {
        assert.deepEqual(params, ['2026-01-01']);
        return { rows: [{ listens: 11, albums: 8, with_notes: 9 }] };
      }
      if (/GROUP BY 1/.test(sql)) return { rows: [{ month: 11, n: 1 }, { month: 12, n: 10 }] };
      if (/ORDER BY l\.rating DESC/.test(sql)) return { rows: [{ album_id: '2', title: 'loveless', artist: 'mbv', rating: 10 }] };
      if (/JOIN LATERAL/.test(sql)) return { rows: [{ rating: 9 }, { rating: 10 }, { rating: 7.5 }] };
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const ratePass = { next: async ({ limit }) => { assert.equal(limit, 0); return { items: [], toGo: 260, skipped: 4 }; } };
  const s = await createReviewStats({ db, ratePass }).stats({ year: 2026 });
  assert.equal(s.ratings.ratedCount, 3);
  assert.equal(s.ratings.median, 9);
  assert.equal(s.unrated, 264);
  assert.deepEqual(s.year.months, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 10]);
  assert.deepEqual(s.year.highest, { albumId: 2, title: 'loveless', artist: 'mbv', rating: 10 });
  assert.equal(s.year.withNotes, 9);
  assert.deepEqual(s.versusCritics.higher, [{ albumId: 1, title: 'Quebec', artist: 'Ween', yours: 9, critics: 6.2 }]);
});
