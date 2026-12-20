const test = require('node:test');
const assert = require('node:assert/strict');
const { trackKey, matchTracks } = require('../lib/track-plays');

test('track titles match across edition and featuring spellings', () => {
  assert.equal(trackKey('Wouldn’t It Be Nice - Mono / 1997 Remastered Version'), trackKey('Wouldn’t It Be Nice'));
  assert.equal(trackKey('Here Comes the Sun (2019 Mix)'), 'here comes the sun 2019 mix');
  assert.equal(trackKey('Gold (feat. Someone)'), trackKey('Gold'));
  assert.equal(trackKey('Gold [ft. Someone & Other]'), trackKey('Gold'));
  assert.equal(trackKey('Gold - feat. Someone'), trackKey('Gold'));
  assert.equal(trackKey('With or Without You'), 'with or without you');
});

test('plays are added up per track, in tracklist order, with the latest play', () => {
  const tracklist = [{ title: 'Accordion' }, { title: 'Meat Grinder' }, { title: 'Never Played' }];
  const rows = [
    { track: 'Accordion', plays: 3, last_played_at: '2026-01-02T00:00:00Z' },
    { track: 'Accordion (Remastered)', plays: 2, last_played_at: '2026-03-04T00:00:00Z' },
    { track: 'Meat Grinder', plays: 1, last_played_at: '2025-05-06T00:00:00Z' },
    { track: 'Not On This Album', plays: 9, last_played_at: '2026-01-01T00:00:00Z' },
  ];
  const result = matchTracks(tracklist, rows);
  assert.deepEqual(result.map(r => r.plays), [5, 1, 0]);
  assert.equal(result[0].lastPlayedAt.toISOString(), '2026-03-04T00:00:00.000Z');
  assert.equal(result[2].lastPlayedAt, null);
});

test('a trailing bracket is dropped only when no other track shares the shorter title', () => {
  const rows = [
    { track: 'Do Not Fire!', plays: 8, last_played_at: null },
    { track: 'Song', plays: 4, last_played_at: null },
  ];
  const result = matchTracks(
    [{ title: 'Do Not Fire! (Instrumental)' }, { title: 'Song' }, { title: 'Song (Live)' }],
    rows,
  );
  assert.deepEqual(result.map(r => r.plays), [8, 4, 0]);
});
