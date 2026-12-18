const test = require('node:test');
const assert = require('node:assert/strict');
const { checkContext, normalizeGenre, checkKeyTracks } = require('../lib/album-context');

const album = {
  tracklist: [
    { title: 'Obaa Sima (2025 Remaster)' },
    { title: 'Moma Yendodo (2025 Remaster)' },
    { title: 'Daa Nyinaa (feat. Someone)' },
  ],
};

test('key tracks must be on the tracklist; invented titles are dropped', () => {
  assert.deepEqual(checkKeyTracks(['Obaa Sima', 'Made Up Song', 'daa nyinaa'], album.tracklist), ['Obaa Sima', 'Daa Nyinaa (feat. Someone)']);
  assert.deepEqual(checkKeyTracks(['Anything'], []), []);
});

test('where to start must be a surviving key track, else the first one', () => {
  const ctx = checkContext({
    genres: ['Highlife', 'highlife', ' Hip Hop '], scene: 'Ghanaian burger highlife', era: 'mid-90s',
    key_tracks: ['Obaa Sima', 'Moma Yendodo'], where_to_start: 'Not A Track', why_it_matters: 'One. Two. Three.',
  }, album);
  assert.equal(ctx.whereToStart, 'Obaa Sima');
  assert.deepEqual(ctx.genres, ['highlife', 'hip-hop']);
  assert.equal(ctx.whyItMatters, 'One. Two.');
});

test('genres normalize so they can be used as filters', () => {
  assert.equal(normalizeGenre('Post Rock'), 'post-rock');
  assert.equal(normalizeGenre('trip–hop'), 'trip-hop');
  assert.equal(normalizeGenre('Underground Hip Hop'), 'underground hip-hop');
  assert.equal(normalizeGenre('Dream  Pop'), 'dream pop');
  assert.equal(normalizeGenre(''), null);
});
