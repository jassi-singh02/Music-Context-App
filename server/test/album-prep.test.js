const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlbumPrep } = require('../lib/album-prep');

const quiet = { log() {}, error() {} };

test('new listens get matched and their writeups fetched; unmatched ones are not tried again', async () => {
  const listens = [{ artist: 'Thrice', title: 'The Artist in the Ambulance' }, { artist: 'Elliott', title: 'Song in the Air' }, { artist: 'Known', title: 'Album' }];
  const db = { query: async () => ({ rows: listens }) };
  const resolved = [];
  const albumLookup = {
    async resolveName(artist) {
      resolved.push(artist);
      if (artist === 'Elliott') return { albumId: null, candidates: [] };
      return artist === 'Known' ? { albumId: 2, fetched: false } : { albumId: 1, fetched: true };
    },
  };
  const ensured = [];
  const writeups = { ensure: async id => { ensured.push(id); } };
  const prep = createAlbumPrep({ db, albumLookup, writeups, log: quiet });

  assert.deepEqual(await prep.run(), { matched: 1, unmatched: 1, failed: 0 });
  assert.deepEqual(ensured, [1, 2]); // known albums get another try at anything that failed
  resolved.length = 0;
  await prep.run();
  assert.deepEqual(resolved, ['Thrice', 'Known']);
});

test('one album failing does not stop the rest', async () => {
  const db = { query: async () => ({ rows: [{ artist: 'A', title: 'x' }, { artist: 'B', title: 'y' }] }) };
  const albumLookup = { resolveName: async artist => { if (artist === 'A') throw new Error('Deezer down'); return { albumId: 5, fetched: true }; } };
  const prep = createAlbumPrep({ db, albumLookup, writeups: { ensure: async () => {} }, log: quiet });
  assert.deepEqual(await prep.run(), { matched: 1, unmatched: 0, failed: 1 });
});
