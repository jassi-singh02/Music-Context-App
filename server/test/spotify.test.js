const test = require('node:test');
const assert = require('node:assert/strict');
const { createSpotify, parseAlbumRef, SpotifyPausedError } = require('../lib/spotify');
const { matchAlbum, pickGuess, byUpc, albumsFirst, toChoice } = require('../lib/spotify-match');
const { needsCheck, createSpotifyAlbums } = require('../lib/spotify-albums');

const ID = n => String(n).padStart(22, 'a');
const item = (n, artist, name, type = 'album') => ({ id: ID(n), name, album_type: type, artists: [{ name: artist }] });

// --- the client ---------------------------------------------------------

function fakeResponse(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: name => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  };
}

function fakeFetch(apiResponses) {
  const calls = [];
  const queue = [...apiResponses];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.startsWith('https://accounts.spotify.com')) return fakeResponse(200, { access_token: `t${calls.length}`, expires_in: 3600 });
    return queue.shift();
  };
  return { fetchImpl, calls };
}

test('the client gets a token once and reuses it', async () => {
  const { fetchImpl, calls } = fakeFetch([fakeResponse(200, { albums: { items: [] } }), fakeResponse(200, { albums: { items: [] } })]);
  const spotify = createSpotify({ clientId: 'id', clientSecret: 'secret', fetchImpl });
  await spotify.searchAlbums('a');
  await spotify.searchAlbums('b');
  assert.equal(calls.filter(c => c.url.startsWith('https://accounts')).length, 1);
  assert.match(calls[0].init.headers.Authorization, /^Basic /);
  assert.equal(calls[1].init.headers.Authorization, 'Bearer t1');
});

test('the client caps search at 10 results', async () => {
  const { fetchImpl, calls } = fakeFetch([fakeResponse(200, { albums: { items: [] } })]);
  await createSpotify({ clientId: 'id', clientSecret: 's', fetchImpl }).searchAlbums('x', 50);
  assert.match(calls[1].url, /limit=10/);
});

test('the client renews the token once on a 401', async () => {
  const { fetchImpl, calls } = fakeFetch([fakeResponse(401, {}), fakeResponse(200, { albums: { items: [item(1, 'A', 'B')] } })]);
  const items = await createSpotify({ clientId: 'id', clientSecret: 's', fetchImpl }).searchAlbums('x');
  assert.equal(items.length, 1);
  assert.equal(calls.filter(c => c.url.startsWith('https://accounts')).length, 2);
});

test('the client sleeps through a short 429 and retries', async () => {
  const slept = [];
  const { fetchImpl } = fakeFetch([fakeResponse(429, {}, { 'retry-after': '2' }), fakeResponse(200, { albums: { items: [] } })]);
  const spotify = createSpotify({ clientId: 'id', clientSecret: 's', fetchImpl, sleep: async ms => slept.push(ms) });
  await spotify.searchAlbums('x');
  assert.deepEqual(slept, [2000]);
});

test('a quota stop pauses every call until Retry-After has passed', async () => {
  let clock = 1_000_000;
  const { fetchImpl, calls } = fakeFetch([fakeResponse(429, { error: { status: 429, reason: 'QUOTA_EXCEEDED' } }, { 'retry-after': '600' })]);
  const spotify = createSpotify({ clientId: 'id', clientSecret: 's', fetchImpl, now: () => clock, sleep: async () => assert.fail('no sleep') });
  await assert.rejects(spotify.searchAlbums('x'), SpotifyPausedError);
  assert.equal(spotify.isPaused(), true);
  const before = calls.length;
  await assert.rejects(spotify.searchAlbums('y'), SpotifyPausedError);
  assert.equal(calls.length, before, 'no request while paused');
  clock += 601_000;
  assert.equal(spotify.isPaused(), false);
});

test('a long Retry-After is not slept through', async () => {
  const { fetchImpl } = fakeFetch([fakeResponse(429, {}, { 'retry-after': '120' })]);
  const spotify = createSpotify({ clientId: 'id', clientSecret: 's', fetchImpl, sleep: async () => assert.fail('no sleep') });
  await assert.rejects(spotify.searchAlbums('x'), SpotifyPausedError);
});

test('without a key the client says so and makes no call', async () => {
  const spotify = createSpotify({ fetchImpl: async () => assert.fail('no call') });
  assert.equal(spotify.configured, false);
  await assert.rejects(spotify.searchAlbums('x'), /not configured/);
});

test('parseAlbumRef reads links, URIs and bare ids, and refuses the rest', () => {
  const id = '1A2GTWGtFfWp7KSQTwWOyo';
  assert.equal(parseAlbumRef(`https://open.spotify.com/album/${id}?si=abc123`), id);
  assert.equal(parseAlbumRef(`https://open.spotify.com/intl-de/album/${id}`), id);
  assert.equal(parseAlbumRef(`spotify:album:${id}`), id);
  assert.equal(parseAlbumRef(` ${id} `), id);
  assert.equal(parseAlbumRef(`https://open.spotify.com/track/${id}`), null);
  assert.equal(parseAlbumRef(`https://evil.example/album/${id}`), null);
  assert.equal(parseAlbumRef('Loveless'), null);
});

// --- matching -----------------------------------------------------------

function fakeSpotify({ searches = {}, albums = {} } = {}) {
  const queries = [];
  return {
    queries,
    searchAlbums: async q => {
      queries.push(q);
      return searches[q] ?? [];
    },
    getAlbums: async ids => ids.map(id => albums[id] ?? null),
  };
}

test('a UPC match confirmed by GET /albums is exact, leading zeros aside', async () => {
  const spotify = fakeSpotify({
    searches: { 'upc:0724384260958': [item(1, 'Radiohead', 'OK Computer')] },
    albums: { [ID(1)]: { id: ID(1), external_ids: { upc: '724384260958' } } },
  });
  const result = await matchAlbum(spotify, { artist: 'Radiohead', title: 'OK Computer', upc: '0724384260958' });
  assert.deepEqual(result, { spotifyId: ID(1), match: 'exact', via: 'upc' });
});

test('a UPC search hit whose UPC differs falls through to the name', async () => {
  const spotify = fakeSpotify({
    searches: {
      'upc:123': [item(1, 'X', 'Other')],
      'album:"Loveless" artist:"My Bloody Valentine"': [item(2, 'My Bloody Valentine', 'Loveless')],
    },
    albums: { [ID(1)]: { id: ID(1), external_ids: { upc: '999' } } },
  });
  const result = await matchAlbum(spotify, { artist: 'My Bloody Valentine', title: 'Loveless', upc: '123' });
  assert.deepEqual(result, { spotifyId: ID(2), match: 'exact', via: 'name' });
});

test('an exact name prefers the album over a deluxe edition and a title-track single', async () => {
  const spotify = fakeSpotify({
    searches: {
      'album:"Blackstar" artist:"David Bowie"': [
        item(1, 'David Bowie', 'Blackstar', 'single'),
        item(2, 'David Bowie', 'Blackstar (Deluxe Edition)'),
        item(3, 'David Bowie', 'Blackstar'),
      ],
    },
  });
  const result = await matchAlbum(spotify, { artist: 'David Bowie', title: 'Blackstar', upc: null });
  assert.equal(result.spotifyId, ID(3));
  assert.equal(result.match, 'exact');
});

test('any credited artist counts for an exact match', async () => {
  const collab = { id: ID(4), name: 'Madvillainy', album_type: 'album', artists: [{ name: 'Madlib' }, { name: 'MF DOOM' }] };
  const spotify = fakeSpotify({ searches: { 'album:"Madvillainy" artist:"MF DOOM"': [collab] } });
  const result = await matchAlbum(spotify, { artist: 'MF DOOM', title: 'Madvillainy', upc: null });
  assert.equal(result.match, 'exact');
});

test('a self-titled name used for several albums is only a guess (Weezer)', async () => {
  const results = [item(1, 'Weezer', 'Weezer (Blue Album)'), item(2, 'Weezer', 'Weezer (Green Album)'), item(3, 'Weezer', 'Weezer')];
  const spotify = fakeSpotify({ searches: { 'album:"Weezer" artist:"Weezer"': results } });
  const result = await matchAlbum(spotify, { artist: 'Weezer', title: 'Weezer', upc: null });
  assert.equal(result.match, 'guess');
});

test('a transliterated artist with a matching title is a guess', async () => {
  const spotify = fakeSpotify({ searches: { '高中正義 Brasilian Skies': [item(5, 'Masayoshi Takanaka', 'Brasilian Skies')] } });
  const result = await matchAlbum(spotify, { artist: '高中正義', title: 'Brasilian Skies', upc: null });
  assert.deepEqual(result, { spotifyId: ID(5), match: 'guess', via: 'search' });
});

test('results with nothing in common are no match, not a guess', async () => {
  const spotify = fakeSpotify({ searches: { '荒井由実 ひこうき雲': [item(6, 'Micah Blue', 'Lullabies')] } });
  const result = await matchAlbum(spotify, { artist: '荒井由実', title: 'ひこうき雲', upc: null });
  assert.deepEqual(result, { spotifyId: null, match: 'none', via: null });
});

test('pickGuess prefers artist and title together, then the artist', () => {
  const items = [item(1, 'Someone', 'Pet Sounds'), item(2, 'The Beach Boys', 'Smile'), item(3, 'The Beach Boys', 'Pet Sounds (Mono)')];
  assert.equal(pickGuess(items, 'The Beach Boys', 'Pet Sounds').id, ID(3));
  assert.equal(pickGuess(items.slice(0, 2), 'The Beach Boys', 'Pet Sounds').id, ID(2));
});

test('byUpc and albumsFirst', () => {
  assert.equal(byUpc([null, { id: 'x', external_ids: { upc: '00123' } }], '123').id, 'x');
  assert.equal(byUpc([{ id: 'x', external_ids: {} }], '123'), null);
  assert.deepEqual(albumsFirst([item(1, 'a', 'b', 'single'), item(2, 'a', 'b')]).map(i => i.id), [ID(2), ID(1)]);
});

test('toChoice picks a mid-size cover and a year', () => {
  const choice = toChoice({
    id: ID(1), name: 'Loveless', album_type: 'album', release_date: '1991-11-04', total_tracks: 11,
    artists: [{ name: 'My Bloody Valentine' }],
    images: [{ url: 'big', width: 640 }, { url: 'mid', width: 300 }, { url: 'small', width: 64 }],
  });
  assert.equal(choice.coverUrl, 'mid');
  assert.equal(choice.year, 1991);
  assert.equal(choice.url, `https://open.spotify.com/album/${ID(1)}`);
});

// --- the store ----------------------------------------------------------

test('needsCheck: never for exact or manual, at once for unchecked, after 30 days for guess and none', () => {
  const now = Date.parse('2026-12-25T00:00:00Z');
  const daysAgo = d => new Date(now - d * 86_400_000).toISOString();
  assert.equal(needsCheck({ spotify_match: null }, now), true);
  assert.equal(needsCheck({ spotify_match: 'exact', spotify_checked_at: daysAgo(400) }, now), false);
  assert.equal(needsCheck({ spotify_match: 'manual', spotify_checked_at: daysAgo(400) }, now), false);
  assert.equal(needsCheck({ spotify_match: 'guess', spotify_checked_at: daysAgo(10) }, now), false);
  assert.equal(needsCheck({ spotify_match: 'none', spotify_checked_at: daysAgo(31) }, now), true);
});

function fakeDb(row) {
  const writes = [];
  return {
    writes,
    query: async (sql, params) => {
      if (/^\s*SELECT id, artist/.test(sql)) return { rows: row ? [row] : [] };
      writes.push({ sql, params });
      return { rows: [] };
    },
  };
}

test('a lookup never touches a manual choice, even when forced', async () => {
  const db = fakeDb({ id: 1, artist: 'A', title: 'B', spotify_match: 'manual', spotify_id: null });
  const spotify = { configured: true, searchAlbums: async () => assert.fail('no search') };
  await createSpotifyAlbums({ db, spotify }).ensure(1, { force: true });
  assert.equal(db.writes.length, 0);
});

test('a lookup stores the match, guarded against a manual pick made meanwhile', async () => {
  const db = fakeDb({ id: 1, artist: 'My Bloody Valentine', title: 'Loveless', upc: null, spotify_match: null });
  const spotify = { configured: true, searchAlbums: async q => (q.startsWith('album:') ? [item(2, 'My Bloody Valentine', 'Loveless')] : []) };
  await createSpotifyAlbums({ db, spotify }).ensure(1);
  assert.equal(db.writes.length, 1);
  assert.deepEqual(db.writes[0].params, [1, ID(2), 'exact']);
  assert.match(db.writes[0].sql, /IS DISTINCT FROM 'manual'/);
});

test('a failed lookup writes nothing, so the album stays unchecked', async () => {
  const db = fakeDb({ id: 1, artist: 'A', title: 'B', upc: null, spotify_match: null });
  const spotify = { configured: true, searchAlbums: async () => { throw new Error('down'); } };
  await assert.rejects(createSpotifyAlbums({ db, spotify }).ensure(1), /down/);
  assert.equal(db.writes.length, 0);
});

test('setManual locks a pasted link, "Not on Spotify", and refuses a bad link', async () => {
  const id = '1A2GTWGtFfWp7KSQTwWOyo';
  const db = fakeDb({ id: 1, artist: 'A', title: 'B', spotify_match: 'guess' });
  const spotify = { configured: true, getAlbum: async ref => (ref === id ? { id } : null) };
  const store = createSpotifyAlbums({ db, spotify });
  assert.deepEqual(await store.setManual(1, { url: `https://open.spotify.com/album/${id}?si=x` }), { spotifyId: id, spotifyMatch: 'manual' });
  assert.deepEqual(db.writes.at(-1).params, [1, id]);
  assert.deepEqual(await store.setManual(1, { none: true }), { spotifyId: null, spotifyMatch: 'manual' });
  await assert.rejects(store.setManual(1, { url: 'https://open.spotify.com/track/xyz' }), /isn’t a Spotify album link/);
  await assert.rejects(store.setManual(1, { spotifyId: 'B'.repeat(22) }), /no album at that link/);
});

test('without a key, ensure does nothing', async () => {
  const db = fakeDb({ id: 1, artist: 'A', title: 'B', spotify_match: null });
  await createSpotifyAlbums({ db, spotify: { configured: false } }).ensure(1);
  assert.equal(db.writes.length, 0);
});
