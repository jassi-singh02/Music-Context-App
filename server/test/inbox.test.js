const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPrompt, topArtists } = require('../lib/inbox');

test('top artists sum plays across their albums', () => {
  const albums = [
    { artist: 'Slowdive', title: 'Souvlaki', plays: 40 },
    { artist: 'Madvillain', title: 'Madvillainy', plays: 50 },
    { artist: 'slowdive', title: 'Pygmalion', plays: 30 },
    { artist: 'Ata Kak', title: 'Obaa Sima', plays: 5 },
    { artist: 'Cocteau Twins', title: 'Heaven or Las Vegas', plays: 10 },
  ];
  assert.deepEqual(topArtists(albums, 3), ['Slowdive', 'Madvillain', 'Cocteau Twins']);
});

test('prompt carries plays, dated logs with ratings, and negatives', () => {
  const prompt = buildPrompt({
    topAlbums: [{ artist: 'Slowdive', title: 'Souvlaki', plays: 40 }],
    logs: [{ artist: 'Ata Kak', title: 'Obaa Sima', listenedOn: '2026-12-15', rating: '8.5' }, { artist: 'X', title: 'Y', listenedOn: '2026-12-14', rating: null }],
    negatives: [{ artist: 'Bad', title: 'Album' }],
  });
  assert.match(prompt, /- Slowdive - Souvlaki \(40 plays\)/);
  assert.match(prompt, /- Ata Kak - Obaa Sima \(2026-12-15, rated 8.5\/10\)/);
  assert.match(prompt, /- X - Y \(2026-12-14\)\n/);
  assert.match(prompt, /Not my taste[^\n]*\n- Bad - Album/);
});
