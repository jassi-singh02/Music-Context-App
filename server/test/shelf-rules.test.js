const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseEntryPatch, applyEntryPatch, newEntryState, parseRating, parseListenedOn, parseLogEntry, ValidationError,
} = require('../lib/shelf-rules');

const NOW = new Date('2026-12-14T12:00:00Z');
const base = { status: 'to_listen', favorite: false, favoritePosition: null, deepDive: false, doneAt: null };

test('favoriting sets status done and assigns a position', () => {
  const next = applyEntryPatch(base, { favorite: true }, { now: NOW, nextFavoritePosition: 4 });
  assert.equal(next.status, 'done');
  assert.equal(next.favoritePosition, 4);
  assert.equal(next.doneAt, NOW);
});

test('un-favoriting keeps status done and clears the position', () => {
  const fav = { ...base, status: 'done', favorite: true, favoritePosition: 2, doneAt: NOW };
  const next = applyEntryPatch(fav, { favorite: false });
  assert.equal(next.status, 'done');
  assert.equal(next.favoritePosition, null);
});

test('done can go back to to_listen and keeps flags', () => {
  const done = { ...base, status: 'done', deepDive: true, doneAt: NOW };
  const next = applyEntryPatch(done, { status: 'to_listen' });
  assert.equal(next.status, 'to_listen');
  assert.equal(next.deepDive, true);
});

test('marking done again updates doneAt', () => {
  const later = new Date('2027-01-01T00:00:00Z');
  const next = applyEntryPatch({ ...base, doneAt: NOW }, { status: 'done' }, { now: later });
  assert.equal(next.doneAt, later);
});

test('new entries: favorite implies done; deep dive rides on the default status', () => {
  assert.equal(newEntryState({ favorite: true }, { nextFavoritePosition: 1 }).status, 'done');
  const dive = newEntryState({ status: 'to_listen', deepDive: true });
  assert.deepEqual([dive.status, dive.deepDive, dive.sourceType], ['to_listen', true, 'manual']);
  assert.throws(() => newEntryState({ sourceType: 'myspace' }), ValidationError);
});

test('parseEntryPatch validates and keeps only known fields', () => {
  assert.deepEqual(parseEntryPatch({ status: 'done', sourceType: 'friend', sourceDetail: ' Maya ', bogus: 1 }),
    { status: 'done', sourceType: 'friend', sourceDetail: 'Maya' });
  assert.throws(() => parseEntryPatch({ status: 'shelved' }), ValidationError);
  assert.throws(() => parseEntryPatch({ favorite: 'yes' }), ValidationError);
  assert.throws(() => parseEntryPatch({}), ValidationError);
});

test('ratings: 0.5 to 10 in half steps', () => {
  assert.equal(parseRating(7.5), 7.5);
  assert.equal(parseRating('8'), 8);
  assert.equal(parseRating(null), null);
  assert.equal(parseRating(''), null);
  for (const bad of [0, 7.3, 10.5, 'abc', NaN]) assert.throws(() => parseRating(bad), ValidationError);
});

test('listen dates: real, not in the future', () => {
  assert.equal(parseListenedOn('2026-12-14', NOW), '2026-12-14');
  assert.equal(parseListenedOn('2026-12-15', NOW), '2026-12-15'); // a day ahead allowed for time zones
  for (const bad of ['2026-12-20', '2026-02-30', '14/12/2026', '1850-01-01']) {
    assert.throws(() => parseListenedOn(bad, NOW), ValidationError);
  }
});

test('partial log updates need at least one field', () => {
  assert.throws(() => parseLogEntry({}, { partial: true }), ValidationError);
  assert.deepEqual(parseLogEntry({ rating: 9, note: ' great ' }), { rating: 9, note: 'great' });
});
