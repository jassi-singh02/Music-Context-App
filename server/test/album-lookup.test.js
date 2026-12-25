const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlbumLookup } = require('../lib/album-lookup');
const { ValidationError } = require('../lib/shelf-rules');

// Albums and Last.fm spellings in memory; answers only the queries album-lookup makes.
function fakeDb({ albums = [], aliases = [] } = {}) {
  const db = {
    albums,
    aliases,
    async query(sql, params) {
      if (sql.includes('FROM albums a') && sql.includes('lastfm_aliases x')) {
        const [artistKey, titleKey] = params;
        const own = albums.filter(a => a.artistKey === artistKey && a.titleKey === titleKey);
        const spelled = aliases.filter(x => x.artistKey === artistKey && x.titleKey === titleKey)
          .map(x => albums.find(a => a.id === x.albumId));
        const found = [...own, ...spelled].sort((a, b) => Number(b.verified) - Number(a.verified));
        return { rows: found.length ? [{ id: String(found[0].id) }] : [] };
      }
      if (sql.startsWith('INSERT INTO lastfm_aliases')) {
        const [albumId, artistKey, titleKey] = params;
        if (!aliases.some(x => x.albumId === albumId && x.artistKey === artistKey && x.titleKey === titleKey)) {
          aliases.push({ albumId, artistKey, titleKey });
        }
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
    transaction: fn => fn(db),
  };
  return db;
}

const confident = { verified: true, artist: 'Slowdive', title: 'Souvlaki', deezerId: 1 };

function setup({ db = fakeDb(), prepared = confident } = {}) {
  const calls = { prepare: [], upsert: 0, saved: [] };
  const lookup = createAlbumLookup({
    db,
    prepare: async pick => { calls.prepare.push(pick); return prepared; },
    upsert: async () => { calls.upsert++; db.albums.push({ id: 7, artistKey: 'slowdive', titleKey: 'souvlaki', verified: true }); return '7'; },
    onSaved: id => calls.saved.push(id),
  });
  return { db, calls, lookup };
}

test('a name the app knows opens its album with no outside lookup', async () => {
  const db = fakeDb({ albums: [{ id: 3, artistKey: 'slowdive', titleKey: 'souvlaki', verified: true }] });
  const { calls, lookup } = setup({ db });
  assert.deepEqual(await lookup.resolveName('Slowdive', 'Souvlaki (Remastered)'), { albumId: 3, fetched: false });
  assert.equal(calls.prepare.length, 0);
});

test('a remembered Last.fm spelling finds its album', async () => {
  const db = fakeDb({
    albums: [{ id: 4, artistKey: 'sigur ros', titleKey: '( )', verified: true }],
    aliases: [{ albumId: 4, artistKey: 'sigur ros', titleKey: 'untitled' }],
  });
  const { calls, lookup } = setup({ db });
  assert.equal((await lookup.resolveName('Sigur Rós', 'Untitled')).albumId, 4);
  assert.equal(calls.prepare.length, 0);
});

test('a confident match makes the album, remembers the spelling and starts its writeups', async () => {
  const { db, calls, lookup } = setup();
  assert.deepEqual(await lookup.resolveName('slowdive', 'Souvlaki'), { albumId: 7, fetched: true });
  assert.deepEqual(calls.prepare, [{ source: 'lastfm', artist: 'slowdive', title: 'Souvlaki' }]);
  assert.deepEqual(db.aliases, [{ albumId: '7', artistKey: 'slowdive', titleKey: 'souvlaki' }]);
  assert.deepEqual(calls.saved, [7]);
});

test('no confident match makes no album and returns the candidates', async () => {
  const candidates = [{ source: 'deezer', id: '9', artist: 'Slowdive', title: 'Souvlaki (Deluxe)' }];
  const { db, calls, lookup } = setup({ prepared: { verified: false, matchCandidates: candidates } });
  assert.deepEqual(await lookup.resolveName('Slowdive', 'Souvlaki'), { albumId: null, candidates });
  assert.equal(calls.upsert, 0);
  assert.equal(db.aliases.length, 0);
});

test('a picked release makes the album for the name it was picked for', async () => {
  const { db, calls, lookup } = setup();
  const result = await lookup.resolvePick({ source: 'deezer', id: '9' }, { artist: 'Slowdive', title: 'Souvlaki' });
  assert.equal(result.albumId, 7);
  assert.deepEqual(calls.prepare, [{ source: 'deezer', id: '9' }]);
  assert.equal(db.aliases.length, 1);
});

test('only Deezer and MusicBrainz releases can be picked, and names are required', async () => {
  const { lookup } = setup();
  await assert.rejects(lookup.resolvePick({ source: 'manual', artist: 'x', title: 'y' }), ValidationError);
  await assert.rejects(lookup.resolveName('', 'Souvlaki'), ValidationError);
  await assert.rejects(lookup.resolveName('Slowdive', 'x'.repeat(201)), ValidationError);
});
