const test = require('node:test');
const assert = require('node:assert/strict');
const { findConfident, rankCandidates } = require('../lib/resolver');

const album = (id, artist, title) => ({ source: 'deezer', id: String(id), artist, title });

test('findConfident matches artist and title after normalization', () => {
  const results = [album(1, 'Boards Of Canada', 'Music Has The Right To Children'), album(2, 'Boards Of Canada', 'Geogaddi')];
  assert.equal(findConfident(results, 'Boards of Canada', 'Music Has the Right to Children').id, '1');
});

test('findConfident ignores edition suffixes on either side', () => {
  const results = [album(5, 'Cocteau Twins', 'Heaven or Las Vegas (Remastered 2014)')];
  assert.equal(findConfident(results, 'Cocteau Twins', 'Heaven or Las Vegas (Remastered)').id, '5');
});

test('findConfident needs the artist to match, not just the title', () => {
  const results = [album(3, 'Micah Blue', 'ひこうき雲')];
  assert.equal(findConfident(results, '荒井由実', 'ひこうき雲'), null);
});

test('findConfident refuses a self-titled name the artist uses for several albums', () => {
  const results = [
    album(10, 'Weezer', 'Weezer (Blue Album)'),
    album(11, 'Weezer', 'Weezer (Green Album)'),
    album(12, 'Weezer', 'Weezer'),
  ];
  assert.equal(findConfident(results, 'Weezer', 'Weezer'), null);
});

test('findConfident still accepts an unambiguous self-titled album', () => {
  const results = [album(20, 'Led Zeppelin', 'Led Zeppelin'), album(21, 'Led Zeppelin', 'Led Zeppelin II')];
  assert.equal(findConfident(results, 'Led Zeppelin', 'Led Zeppelin').id, '20');
});

test('rankCandidates puts exact title matches first and drops duplicates', () => {
  const byArtist = [album(1, 'Lang Lang', 'Bach: Goldberg Variations, BWV 988: Aria'), album(2, 'Glenn Gould', 'Bach: The Goldberg Variations, BWV 988 (1981 Gould Remaster)')];
  const byTitle = [album(2, 'Glenn Gould', 'Bach: The Goldberg Variations, BWV 988 (1981 Gould Remaster)'), album(3, 'Mika Pohjola', 'Keyboard Mastery')];
  const ranked = rankCandidates([byArtist, byTitle], 'Bach: The Goldberg Variations, BWV 988 (1981 Gould Remaster)');
  assert.deepEqual(ranked.map(c => c.id), ['2', '1', '3']);
});

test('findConfident ignores "(...)" variants for albums that are not self-titled', () => {
  const results = [
    album(30, 'Joy Division', 'Unknown Pleasures (Collector\'s Edition)'),
    album(31, 'Joy Division', 'Unknown Pleasures'),
  ];
  assert.equal(findConfident(results, 'Joy Division', 'Unknown Pleasures').id, '31');
});

const { pickReleaseGroup } = require('../lib/musicbrainz');
const rg = (type, title, score = 100) => ({ 'primary-type': type, title, score });

test('pickReleaseGroup prefers an Album over an EP of the same title', () => {
  const picked = pickReleaseGroup([rg('EP', 'Another Green World'), rg('Album', 'Another Green World')], 'Another Green World');
  assert.equal(picked['primary-type'], 'Album');
});

test('pickReleaseGroup refuses an EP for a full-length album', () => {
  assert.equal(pickReleaseGroup([rg('EP', 'Another Green World')], 'Another Green World', { allowEp: false }), null);
  assert.equal(pickReleaseGroup([rg('EP', 'Another Green World')], 'Another Green World').title, 'Another Green World');
});

test('pickReleaseGroup needs a high score and the same title', () => {
  assert.equal(pickReleaseGroup([rg('Album', 'Another Green World', 80)], 'Another Green World'), null);
  assert.equal(pickReleaseGroup([rg('Album', 'Another World')], 'Another Green World'), null);
});

test('findConfident tolerates hyphens, a leading "The" and "(Complete)" editions', () => {
  const results = [
    { id: 'a', artist: 'The Mars Volta', title: 'Deloused in the Comatorium' },
    { id: 'b', artist: 'MF DOOM', title: 'Operation: Doomsday (Complete)' },
    { id: 'c', artist: 'The Freestyle Fellowship', title: 'To Whom It May Concern' },
  ];
  assert.equal(findConfident(results, 'The Mars Volta', 'De-Loused in the Comatorium')?.id, 'a');
  assert.equal(findConfident(results, 'MF DOOM', 'Operation: Doomsday')?.id, 'b');
  assert.equal(findConfident(results, 'Freestyle Fellowship', 'To Whom It May Concern...')?.id, 'c');
  assert.equal(findConfident(results, 'Mars Volta', 'Frances the Mute'), null);
});

test('shorter title: one trailing bracket dropped, never down to the artist name', () => {
  const { shorterTitle } = require('../lib/resolver');
  assert.equal(shorterTitle('Shahen-Shah (Real World Gold)', 'Nusrat Fateh Ali Khan'), 'Shahen-Shah');
  assert.equal(shorterTitle('Weezer (Blue Album)', 'Weezer'), null);
  assert.equal(shorterTitle('Peter Gabriel [Melt]', 'Peter Gabriel'), null);
  assert.equal(shorterTitle('Loveless', 'My Bloody Valentine'), null);
  assert.equal(shorterTitle('(What’s the Story)', 'Oasis'), null);
});
