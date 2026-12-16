const test = require('node:test');
const assert = require('node:assert/strict');
const { libraryKeys, mergeLibrary } = require('../lib/lastfm-sync');

test('repeated library rows (paging overlap) are kept once, not added up', () => {
  const merged = mergeLibrary([
    { artist: 'Blur', title: 'Modern Life Is Rubbish', playcount: 1 },
    { artist: 'Cocteau Twins', title: 'Heaven or Las Vegas', playcount: 68 },
    { artist: 'Blur', title: 'Modern Life Is Rubbish', playcount: 1 },
    { artist: 'Cocteau Twins', title: 'Heaven or Las Vegas (Remastered)', playcount: 413 },
  ]);
  assert.equal(merged.length, 3);
  assert.equal(merged.find(a => a.artist === 'Blur').playcount, 1);
});

test('edition names share a key, so their plays add up in the shelf query', () => {
  const plain = libraryKeys('Cocteau Twins', 'Heaven or Las Vegas');
  const remaster = libraryKeys('Cocteau Twins', 'Heaven or Las Vegas (Remastered)');
  assert.deepEqual(plain, remaster);
  assert.deepEqual(libraryKeys('my bloody valentine', 'Loveless'), libraryKeys('My Bloody Valentine', 'loveless'));
});

test('a different artist spelling is a different key (needs a link)', () => {
  assert.notDeepEqual(
    libraryKeys('Ms. Lauryn Hill', 'The Miseducation of Lauryn Hill'),
    libraryKeys('Lauryn Hill', 'The Miseducation of Lauryn Hill'),
  );
});
