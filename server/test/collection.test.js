const test = require('node:test');
const assert = require('node:assert/strict');
const { releaseDateKey } = require('../lib/musicbrainz');
const { scrobbleRow } = require('../lib/scrobble-sync');
const { toCollectionAlbum } = require('../lib/collection');

test('a full release date sorts before a partial one in the same year', () => {
  const dates = ['2004', '2004-03-23', '', '2003-11', '2004-03'];
  assert.deepEqual([...dates].sort((a, b) => releaseDateKey(a).localeCompare(releaseDateKey(b))),
    ['2003-11', '2004-03-23', '2004-03', '2004', '']);
});

test('scrobbles get the same keys as albums (edition suffix stripped)', () => {
  const row = scrobbleRow({ artist: 'Aphex Twin', album: 'Selected Ambient Works 85-92 (Remastered)', track: 'Xtal', playedAt: new Date(0) });
  assert.equal(row.artistKey, 'aphex twin');
  assert.equal(row.titleKey, 'selected ambient works 85 92');
  assert.equal(row.trackKey, 'xtal');
  assert.equal(scrobbleRow({ artist: 'A', album: '', track: 'T', playedAt: new Date(0) }).titleKey, '');
});

test('collection albums: styles from the genre chain, tracks heard capped at the track count', () => {
  const album = toCollectionAlbum({
    id: '7', entry_id: '3', title: 'T', artist: 'A', cover_url: null, year: 1994, country: 'GB', label: 'Warp',
    plays: 375, track_count: 24, full_listens: 15, last_played_at: null, distinct_tracks: 30,
    added_at: new Date(0), top_shelf_position: null, rating: '8.5', log_count: 2, verified: true,
    wikipedia_genres: [], musicbrainz_genres: ['ambient', 'ambient techno', 'electronic'],
  });
  assert.deepEqual(album.styles, ['ambient techno', 'electronic']);
  assert.equal(album.distinctTracksPlayed, 24);
  assert.equal(album.rating, 8.5);
  assert.equal(album.id, 7);
  assert.equal(album.reviewed, false);
  assert.equal(album.lastLoggedOn, null);
});
