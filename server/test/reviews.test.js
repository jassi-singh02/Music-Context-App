const test = require('node:test');
const assert = require('node:assert/strict');
const { reviewsWhere, REVIEW_SORTS } = require('../lib/shelf-store');
const { parseReviewsQuery } = require('../routes/shelf');

test('reviews: dated entries of Collection albums, nothing else by default', () => {
  const { where, params } = reviewsWhere();
  assert.equal(where, 's.archived_at IS NULL AND l.listened_on IS NOT NULL');
  assert.deepEqual(params, []);
});

test('reviews: a year is a date range; notes only and a rating bucket add clauses', () => {
  const { where, params } = reviewsWhere({ year: 2026, notesOnly: true, rating: '7to8' });
  assert.match(where, /l\.note IS NOT NULL/);
  assert.match(where, /l\.listened_on >= \$1::date AND l\.listened_on < \$1::date \+ interval '1 year'/);
  assert.match(where, /\(l\.rating >= 7 AND l\.rating < 9\)/);
  assert.deepEqual(params, ['2026-01-01']);
});

test('reviews: a search spans every year and matches %, _ and \\ literally', () => {
  const { where, params } = reviewsWhere({ year: 2026, q: '100%_a\\b' });
  assert.doesNotMatch(where, /interval/);
  assert.match(where, /a\.title ILIKE \$1 OR a\.artist ILIKE \$1 OR l\.note ILIKE \$1/);
  assert.deepEqual(params, ['%100\\%\\_a\\\\b%']);
});

test('reviews: rating sorts put unrated entries last', () => {
  assert.match(REVIEW_SORTS.high, /^l\.rating DESC NULLS LAST/);
  assert.match(REVIEW_SORTS.low, /^l\.rating ASC NULLS LAST/);
});

test('reviews query: defaults, values, and 400s for anything unknown', () => {
  assert.deepEqual(parseReviewsQuery({}), { year: null, q: '', rating: null, sort: 'newest', notesOnly: false, offset: 0 });
  assert.deepEqual(
    parseReviewsQuery({ year: '2025', q: ' headphones ', rating: 'unrated', sort: 'high', notes: '1', offset: '100' }),
    { year: 2025, q: 'headphones', rating: 'unrated', sort: 'high', notesOnly: true, offset: 100 },
  );
  for (const bad of [{ year: 'x' }, { year: '25.5' }, { rating: 'great' }, { sort: 'random' }, { rating: 'constructor' }, { q: 'x'.repeat(101) }]) {
    assert.throws(() => parseReviewsQuery(bad), /Invalid|under 100/);
  }
});
