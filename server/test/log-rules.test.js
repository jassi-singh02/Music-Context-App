const test = require('node:test');
const assert = require('node:assert/strict');
const { readLog, MOST_RECENT } = require('../lib/log-rules');

const entry = (id, listenedOn, rating = null, note = null) => ({ id, listenedOn, rating, note });

test('a review is the most recent entry with both a rating and a note', () => {
  // Most recent first, as the query orders them.
  const log = [
    entry(4, '2026-12-14', null, 'Incredible'),
    entry(3, '2026-12-14', 10, 'Since 2021'),
    entry(2, '2026-12-02', 8),
    entry(1, '2026-11-01', 6, 'Not yet'),
  ];
  const { review, latest, listens } = readLog(log);
  assert.equal(review.id, 3);
  assert.equal(latest.id, 3);
  assert.deepEqual(listens, ['2026-12-14', '2026-12-14', '2026-12-02', '2026-11-01']);
});

test('a later rating alone changes the current rating, not the review', () => {
  const { review, latest } = readLog([entry(2, '2026-12-21', 8), entry(1, '2026-11-19', 10, 'Her best')]);
  assert.equal(review.id, 1);
  assert.equal(latest.id, 2);
});

test('a note alone, a rating alone and a blank entry are not reviews', () => {
  assert.deepEqual(readLog([entry(1, null, null, 'awesome')]), { review: null, latest: null, listens: [] });
  assert.equal(readLog([entry(1, null, 9)]).review, null);
  assert.equal(readLog([entry(1, null, 9)]).latest.id, 1);
  assert.deepEqual(readLog([entry(1, '2026-12-01')]), { review: null, latest: null, listens: ['2026-12-01'] });
});

test('most recent: the listen date, else the day it was written', () => {
  assert.equal(MOST_RECENT, 'COALESCE(l.listened_on, l.created_at::date) DESC, l.created_at DESC, l.id DESC');
});
