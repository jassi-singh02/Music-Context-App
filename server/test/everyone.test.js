const test = require('node:test');
const assert = require('node:assert/strict');
const { spelling, sumSpellings, isStale } = require('../lib/everyone');

test('spelling: featuring (bracketed or bare) and editions go, the trailing tag is split off', () => {
  assert.deepEqual(spelling('Raid (feat. MED)'), { base: 'raid', tag: '' });
  assert.deepEqual(spelling('Raid Featuring Medaphoar'), { base: 'raid', tag: '' });
  assert.deepEqual(spelling('Eye feat. Stacy Epps'), { base: 'eye', tag: '' });
  assert.deepEqual(spelling('Do Not Fire! [Instrumental]'), { base: 'do not fire', tag: 'instrumental' });
  assert.deepEqual(spelling('Sickfit (Inst.)'), { base: 'sickfit', tag: 'instrumental' });
  assert.deepEqual(spelling('Accordion - 2014 Remaster'), { base: 'accordion', tag: '' });
  assert.deepEqual(spelling('Operation Lifesaver a.k.a. Mint Test'), spelling('Operation Lifesaver aka Mint Test'));
});

const TRACKLIST = [
  { title: 'Raid (feat. MED)' },
  { title: 'Do Not Fire! (Instrumental)' },
  { title: 'All Caps' },
  { title: 'Never on Last.fm' },
];

test('Everyone: every spelling of a track is added up; other recordings are not', () => {
  const rows = [
    { name: 'Raid', playcount: 5000 },
    { name: 'Raid (feat. MED)', playcount: 1000 },
    { name: 'Raid Featuring Medaphoar', playcount: 100 },
    { name: 'Raid (instrumental)', playcount: 90 }, // another recording
    { name: 'Do Not Fire!', playcount: 1600 }, // the same instrumental, filed bare
    { name: 'Do Not Fire! (instrumental)', playcount: 500 },
    { name: 'Do Not Fire! (Demo)', playcount: 50 }, // a demo, not the album's
    { name: 'All Caps', playcount: 14000 },
    { name: 'All Caps (instrumental)', playcount: 100 },
  ];
  assert.deepEqual(sumSpellings(TRACKLIST, rows), [6100, 2100, 14000, null]);
});

test('Everyone: a bare spelling stays with its own track when two tracks share the name', () => {
  const tracklist = [{ title: 'Intro' }, { title: 'Intro (Instrumental)' }];
  assert.deepEqual(sumSpellings(tracklist, [{ name: 'Intro', playcount: 10 }, { name: 'Intro [Instrumental]', playcount: 3 }]), [10, 3]);
});

test('Everyone: a live track does not take the studio version’s plays', () => {
  assert.deepEqual(sumSpellings([{ title: 'Song (Live)' }], [{ name: 'Song', playcount: 900 }]), [null]);
});

test('Everyone: refetch after 30 days, after an hour for errors, and when the tracklist changed', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const tracklist = [{ title: 'A' }, { title: 'B' }];
  const fresh = { status: 'ok', fetched_at: '2026-12-20T00:00:00Z', tracks: [{ title: 'A', plays: 1 }, { title: 'B', plays: 2 }] };
  assert.equal(isStale(null, tracklist, now), true);
  assert.equal(isStale(fresh, tracklist, now), false);
  assert.equal(isStale({ ...fresh, fetched_at: '2026-11-20T00:00:00Z' }, tracklist, now), true);
  assert.equal(isStale(fresh, [{ title: 'A' }, { title: 'B (Live)' }], now), true);
  assert.equal(isStale({ status: 'error', fetched_at: '2026-12-25T11:30:00Z', tracks: [] }, tracklist, now), false);
  assert.equal(isStale({ status: 'error', fetched_at: '2026-12-25T10:30:00Z', tracks: [] }, tracklist, now), true);
  assert.equal(isStale({ status: 'none', fetched_at: '2026-12-20T00:00:00Z', tracks: [] }, tracklist, now), false);
});
