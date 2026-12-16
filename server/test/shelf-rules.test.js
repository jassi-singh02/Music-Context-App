const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseEntryPatch, applyEntryPatch, shouldAutoArchive, parseNewEntry, parseRating, parseListenedOn, parseLogEntry, ValidationError,
} = require('../lib/shelf-rules');

const NOW = new Date('2026-12-14T12:00:00Z');
const base = { queuedAt: null, collectionPosition: null, sourceType: 'manual', sourceDetail: null, captureNote: null };

test('queueing sets the queue date; queueing again keeps it', () => {
  const queued = applyEntryPatch(base, { queued: true }, { now: NOW });
  assert.equal(queued.queuedAt, NOW);
  const later = new Date('2027-01-01T00:00:00Z');
  assert.equal(applyEntryPatch(queued, { queued: true }, { now: later }).queuedAt, NOW);
  assert.equal(applyEntryPatch(queued, { queued: false }).queuedAt, null);
});

test('adding to the collection puts it at the end; removing clears the position', () => {
  const added = applyEntryPatch(base, { inCollection: true }, { nextCollectionPosition: 7 });
  assert.equal(added.collectionPosition, 7);
  assert.equal(applyEntryPatch(added, { inCollection: true }, { nextCollectionPosition: 9 }).collectionPosition, 7);
  assert.equal(applyEntryPatch(added, { inCollection: false }).collectionPosition, null);
});

test('queue and collection are independent', () => {
  const both = applyEntryPatch(applyEntryPatch(base, { queued: true }, { now: NOW }), { inCollection: true }, { nextCollectionPosition: 1 });
  assert.deepEqual([both.queuedAt, both.collectionPosition], [NOW, 1]);
  const unqueued = applyEntryPatch(both, { queued: false });
  assert.equal(unqueued.collectionPosition, 1);
});

test('auto-archive only when in nothing and not listened', () => {
  assert.equal(shouldAutoArchive({ queuedAt: null, collectionPosition: null, listened: false }), true);
  assert.equal(shouldAutoArchive({ queuedAt: null, collectionPosition: null, listened: true }), false);
  assert.equal(shouldAutoArchive({ queuedAt: NOW, collectionPosition: null, listened: false }), false);
  assert.equal(shouldAutoArchive({ queuedAt: null, collectionPosition: 0, listened: false }), false);
});

test('new saves need an action', () => {
  assert.deepEqual(parseNewEntry({ queued: true }), { queued: true, inCollection: false, sourceType: 'manual', log: null, keepInQueue: false });
  const logged = parseNewEntry({ log: { listenedOn: null, rating: 8 }, sourceType: 'lastfm' });
  assert.deepEqual(logged.log, { listenedOn: null, rating: 8 });
  assert.throws(() => parseNewEntry({}), ValidationError);
  assert.throws(() => parseNewEntry({ queued: true, sourceType: 'myspace' }), ValidationError);
  assert.throws(() => parseNewEntry({ queued: 'yes' }), ValidationError);
});

test('parseEntryPatch validates and keeps only known fields', () => {
  assert.deepEqual(parseEntryPatch({ queued: false, sourceType: 'friend', sourceDetail: ' Maya ', bogus: 1 }),
    { queued: false, sourceType: 'friend', sourceDetail: 'Maya' });
  assert.throws(() => parseEntryPatch({ inCollection: 'yes' }), ValidationError);
  assert.throws(() => parseEntryPatch({ status: 'done' }), ValidationError);
  assert.throws(() => parseEntryPatch({}), ValidationError);
});

test('ratings: 0.5 to 10 in half steps', () => {
  assert.equal(parseRating(7.5), 7.5);
  assert.equal(parseRating('8'), 8);
  assert.equal(parseRating(null), null);
  assert.equal(parseRating(''), null);
  for (const bad of [0, 7.3, 10.5, 'abc', NaN]) assert.throws(() => parseRating(bad), ValidationError);
});

test('listen dates: real, not in the future; null means undated', () => {
  assert.equal(parseListenedOn('2026-12-14', NOW), '2026-12-14');
  assert.equal(parseListenedOn(null, NOW), null);
  assert.equal(parseListenedOn('', NOW), null);
  assert.equal(parseListenedOn(undefined, NOW), undefined);
  assert.equal(parseListenedOn('2026-12-15', NOW), '2026-12-15'); // a day ahead allowed for time zones
  for (const bad of ['2026-12-20', '2026-02-30', '14/12/2026', '1850-01-01']) {
    assert.throws(() => parseListenedOn(bad, NOW), ValidationError);
  }
});

test('partial log updates need at least one field', () => {
  assert.throws(() => parseLogEntry({}, { partial: true }), ValidationError);
  assert.deepEqual(parseLogEntry({ rating: 9, note: ' great ' }), { rating: 9, note: 'great' });
});
