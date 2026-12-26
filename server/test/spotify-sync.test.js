const test = require('node:test');
const assert = require('node:assert/strict');
const { choosePick, pickTrack, playlistName, describePlaylist, sameList, DESCRIPTION_MAX } = require('../lib/playlist-pick');
const { createSpotifySync } = require('../lib/spotify-sync');
const { createSpotifyLibrary } = require('../lib/spotify-library');
const { createSpotifyUser, SpotifyDisconnectedError } = require('../lib/spotify-user');
const { createGate, createTransport, SpotifyPausedError } = require('../lib/spotify');

// A database stand-in: the first handler whose pattern matches the SQL answers.
function fakeDb(handlers) {
  const calls = [];
  const db = {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      for (const [pattern, answer] of handlers) {
        if (pattern.test(sql)) return typeof answer === 'function' ? answer(params, sql) : answer;
      }
      return { rows: [], rowCount: 0 };
    },
    async transaction(fn) {
      return fn(db);
    },
  };
  return db;
}

const quiet = { log() {}, error() {} };

// --- the track pick -----------------------------------------------------

const tracklist = [{ title: 'Intro' }, { title: 'Hit Single' }, { title: 'Deep Cut' }];

test('pick: your most-played track once it has 5 plays', () => {
  assert.deepEqual(choosePick({ tracklist, mine: [1, 4, 7], everyone: [10, 900, 5] }),
    { source: 'mine', title: 'Deep Cut', key: 'mine:deep cut' });
});

test('pick: under 5 plays, Last.fm’s #1 for everyone', () => {
  assert.equal(choosePick({ tracklist, mine: [4, 4, 4], everyone: [10, 900, 5] }).title, 'Hit Single');
  assert.equal(choosePick({ tracklist, mine: [4, 4, 4], everyone: [10, 900, 5] }).source, 'everyone');
});

test('pick: nothing known, track 1; a tie goes to the earlier track', () => {
  assert.deepEqual(choosePick({ tracklist, mine: [0, 0, 0], everyone: [null, null, null] }), { source: 'first', title: null, key: 'first' });
  assert.deepEqual(choosePick({}), { source: 'first', title: null, key: 'first' });
  assert.equal(choosePick({ tracklist, mine: [6, 6, 2] }).title, 'Intro');
});

const spotifyTracks = [
  { name: 'Deep Cut - 2011 Remaster', uri: 'spotify:track:c', disc_number: 1, track_number: 3 },
  { name: 'Hit Single (feat. Someone)', uri: 'spotify:track:b', disc_number: 1, track_number: 2 },
  { name: 'Intro', uri: 'spotify:track:a', disc_number: 1, track_number: 1 },
  { name: 'Bonus', uri: 'spotify:track:d', disc_number: 2, track_number: 1 },
];

test('pick on Spotify: matched by title despite edition and featuring suffixes', () => {
  assert.equal(pickTrack(spotifyTracks, { title: 'Deep Cut' }), 'spotify:track:c');
  assert.equal(pickTrack(spotifyTracks, { title: 'Hit Single' }), 'spotify:track:b');
});

test('pick on Spotify: no title or no match falls back to the first track in disc order', () => {
  assert.equal(pickTrack(spotifyTracks, { title: null }), 'spotify:track:a');
  assert.equal(pickTrack(spotifyTracks, { title: 'Not There' }), 'spotify:track:a');
  assert.equal(pickTrack([], { title: 'x' }), null);
});

test('playlist name and description', () => {
  assert.equal(playlistName('Queue'), 'Queue · Music Console');
  assert.ok(playlistName('x'.repeat(200)).length <= 100);
  assert.equal(describePlaylist([]), 'Managed by Music Console.');
  assert.equal(describePlaylist([{ artist: 'A', title: 'X' }, { artist: 'B <i>', title: 'Y\nZ' }]),
    'Managed by Music Console. Not on Spotify (2): A – X; B i – Y Z');
});

test('a long missing list is cut at Spotify’s limit with “…and N more”', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ artist: `Artist number ${i}`, title: `A fairly long album title ${i}` }));
  const text = describePlaylist(many);
  assert.ok(text.length <= DESCRIPTION_MAX, `${text.length} characters`);
  assert.match(text, /^Managed by Music Console\. Not on Spotify \(30\): Artist number 0 – /);
  const shown = text.split('; ').length - 1;
  assert.match(text, new RegExp(`…and ${30 - shown} more$`));
});

test('sameList', () => {
  assert.equal(sameList(['a', 'b'], ['a', 'b']), true);
  assert.equal(sameList(['a', 'b'], ['b', 'a']), false);
  assert.equal(sameList([], undefined), true);
});

// --- syncing a shelf ------------------------------------------------------

const album = (id, spotifyId, spotifyMatch = 'exact') => ({ id, artist: `Artist ${id}`, title: `Album ${id}`, spotifyId, spotifyMatch });

function syncSetup({ row = {}, shelfAlbums, inLibrary = true, spotifyAlbums = {} }) {
  const api = [];
  const lookups = [];
  const db = fakeDb([
    [/SELECT id, tracklist FROM albums/, params => ({
      rows: params[0].map(id => ({ id, tracklist: [{ title: 'One' }, { title: 'Two' }] })),
    })],
    [/FROM scrobbles/, { rows: [] }],
  ]);
  const user = {
    async isConnected() { return true; },
    async api(method, path, options = {}) {
      api.push({ method, path, ...options });
      if (path === '/me/library/contains') return [inLibrary];
      if (method === 'POST' && path === '/me/playlists') return { id: 'NEWPLAYLIST' };
      return {};
    },
  };
  const spotify = {
    isPaused: () => false,
    async getAlbums(ids) {
      lookups.push(...ids);
      return ids.map(id => spotifyAlbums[id] ?? { tracks: { items: [{ name: 'One', uri: `spotify:track:${id}-1`, track_number: 1 }] } });
    },
  };
  const sync = createSpotifySync({ db, user, spotify, membership: {}, log: quiet });
  const fullRow = { shelf_key: 'queue', picks: {}, track_uris: [], name: null, description: null, spotify_playlist_id: null, ...row };
  return { sync, db, api, lookups, row: fullRow, shelf: { key: 'queue', title: 'Queue', albums: shelfAlbums } };
}

test('first sync: a private playlist is made and filled in shelf order', async () => {
  const s = syncSetup({ shelfAlbums: [album(1, 'S1'), album(2, null, 'none'), album(3, 'S3', 'guess')] });
  await s.sync.syncShelf(s.row, s.shelf);
  const create = s.api.find(c => c.path === '/me/playlists');
  assert.deepEqual(create.body, { name: 'Queue · Music Console', description: 'Managed by Music Console. Not on Spotify (1): Artist 2 – Album 2', public: false });
  const put = s.api.find(c => c.method === 'PUT' && c.path === '/playlists/NEWPLAYLIST/items');
  assert.deepEqual(put.body.uris, ['spotify:track:S1-1', 'spotify:track:S3-1']);
  const saved = s.db.calls.find(c => /SET track_uris/.test(c.sql));
  assert.deepEqual(JSON.parse(saved.params[3]), [{ id: 2, artist: 'Artist 2', title: 'Album 2' }]);
});

test('an unchanged shelf costs no Spotify request at all', async () => {
  const picks = { 1: { album: 'S1', pick: 'first', uri: 'spotify:track:S1-1' } };
  const s = syncSetup({
    shelfAlbums: [album(1, 'S1')],
    row: { spotify_playlist_id: 'P', picks, track_uris: ['spotify:track:S1-1'], name: 'Queue · Music Console', description: 'Managed by Music Console.' },
  });
  await s.sync.syncShelf(s.row, s.shelf);
  assert.deepEqual(s.api, []);
  assert.deepEqual(s.lookups, []);
});

test('only albums whose id or pick changed are looked up; the rest reuse their track', async () => {
  const picks = {
    1: { album: 'S1', pick: 'first', uri: 'spotify:track:S1-1' },
    2: { album: 'OLD', pick: 'first', uri: 'spotify:track:OLD-1' },
  };
  const s = syncSetup({
    shelfAlbums: [album(2, 'S2'), album(1, 'S1'), album(4, 'S4')],
    row: { spotify_playlist_id: 'P', picks, track_uris: ['spotify:track:S1-1', 'spotify:track:OLD-1'], name: 'Queue · Music Console', description: 'Managed by Music Console.' },
  });
  await s.sync.syncShelf(s.row, s.shelf);
  assert.deepEqual(s.lookups, ['S2', 'S4']);
  const put = s.api.find(c => c.method === 'PUT' && c.path === '/playlists/P/items');
  assert.deepEqual(put.body.uris, ['spotify:track:S2-1', 'spotify:track:S1-1', 'spotify:track:S4-1']);
  assert.ok(!s.api.some(c => c.path === '/playlists/P'), 'name and description unchanged');
});

test('more than 100 tracks: replace the first 100, then add the rest in hundreds', async () => {
  const albums = Array.from({ length: 230 }, (_, i) => album(i + 1, `S${i + 1}`));
  const s = syncSetup({ shelfAlbums: albums, row: { spotify_playlist_id: 'P', name: 'Queue · Music Console', description: 'Managed by Music Console.' } });
  await s.sync.syncShelf(s.row, s.shelf);
  const writes = s.api.filter(c => c.path === '/playlists/P/items');
  assert.deepEqual(writes.map(w => [w.method, w.body.uris.length]), [['PUT', 100], ['POST', 100], ['POST', 30]]);
});

test('a playlist deleted in Spotify turns sync off and is marked removed', async () => {
  const s = syncSetup({ shelfAlbums: [album(1, 'S1')], inLibrary: false, row: { spotify_playlist_id: 'P' } });
  await s.sync.syncShelf(s.row, s.shelf);
  assert.ok(s.db.calls.some(c => /removed_at = now\(\)/.test(c.sql)));
  assert.ok(!s.api.some(c => c.path === '/playlists/P/items'), 'nothing written to it');
});

test('Sync now checks the library even when nothing changed', async () => {
  const picks = { 1: { album: 'S1', pick: 'first', uri: 'spotify:track:S1-1' } };
  const s = syncSetup({
    shelfAlbums: [album(1, 'S1')],
    row: { spotify_playlist_id: 'P', picks, track_uris: ['spotify:track:S1-1'], name: 'Queue · Music Console', description: 'Managed by Music Console.' },
  });
  await s.sync.syncShelf(s.row, s.shelf, { check: true });
  assert.deepEqual(s.api.map(c => c.path), ['/me/library/contains']);
  assert.equal(s.api[0].params.uris, 'spotify:playlist:P');
});

test('a deleted saved shelf stops syncing and leaves its playlist alone', async () => {
  const s = syncSetup({ shelfAlbums: [], row: { shelf_key: 'saved:9', spotify_playlist_id: 'P' } });
  await s.sync.syncShelf(s.row, null);
  assert.deepEqual(s.api, []);
  assert.ok(s.db.calls.some(c => /enabled = false, last_error = 'This shelf no longer exists'/.test(c.sql)));
});

// --- the library ----------------------------------------------------------

test('library: saves in 40s, records what was saved, unsaves undone Collects', async () => {
  const toSave = Array.from({ length: 45 }, (_, i) => ({ album_id: i + 1, spotify_id: `A${i + 1}` }));
  const db = fakeDb([
    [/WHERE l\.want AND l\.saved_at IS NULL/, { rows: toSave }],
    [/WHERE NOT want AND saved_at IS NOT NULL AND error IS NULL/, { rows: [{ album_id: 99, saved_spotify_id: 'OLD' }] }],
  ]);
  const api = [];
  const user = { isConnected: async () => true, api: async (method, path, options) => { api.push({ method, path, ...options }); return null; } };
  const result = await createSpotifyLibrary({ db, user }).reconcile();
  assert.deepEqual(result, { saved: 45, removed: 1 });
  assert.deepEqual(api.map(c => [c.method, c.params.uris.split(',').length]), [['PUT', 40], ['PUT', 5], ['DELETE', 1]]);
  assert.equal(api[2].params.uris, 'spotify:album:OLD');
});

test('library: a refused batch is marked, not retried every sync; a pause stops the run', async () => {
  const db = fakeDb([[/WHERE l\.want AND l\.saved_at IS NULL/, { rows: [{ album_id: 1, spotify_id: 'A1' }] }]]);
  const refuse = { isConnected: async () => true, api: async () => { throw Object.assign(new Error('Spotify responded 400'), { status: 400 }); } };
  await createSpotifyLibrary({ db, user: refuse }).reconcile();
  assert.ok(db.calls.some(c => /SET error = \$2/.test(c.sql)));
  const paused = { isConnected: async () => true, api: async () => { throw new SpotifyPausedError(Date.now() + 1000); } };
  await assert.rejects(createSpotifyLibrary({ db, user: paused }).reconcile(), SpotifyPausedError);
});

test('library: Collect while disconnected queues nothing', async () => {
  const db = fakeDb([]);
  await createSpotifyLibrary({ db, user: { isConnected: async () => false } }).want(5);
  assert.equal(db.calls.length, 0);
});

// --- the login ------------------------------------------------------------

function response(status, body) {
  return { status, ok: status >= 200 && status < 300, headers: { get: () => null }, json: async () => body };
}

function userSetup(account, tokenAnswer) {
  let row = { ...account };
  const db = fakeDb([
    [/SELECT \* FROM spotify_account/, () => ({ rows: [row] })],
    [/SET status = 'expired'/, () => { row = { ...row, status: 'expired' }; return { rowCount: 1 }; }],
    [/SET access_token = \$1/, params => { row = { ...row, access_token: params[0], refresh_token: params[2] ?? row.refresh_token }; return { rowCount: 1 }; }],
  ]);
  const fetchImpl = async url => (url.startsWith('https://accounts') ? tokenAnswer() : response(200, { ok: true }));
  const user = createSpotifyUser({ db, clientId: 'id', clientSecret: 's', gate: createGate(), fetchImpl });
  return { user, db, row: () => row };
}

test('login: a refresh that returns a new refresh token stores it', async () => {
  const s = userSetup({ status: 'connected', refresh_token: 'R1' }, () => response(200, { access_token: 'AT', expires_in: 3600, refresh_token: 'R2' }));
  await s.user.api('GET', '/me');
  assert.equal(s.row().refresh_token, 'R2');
  assert.equal(s.row().access_token, 'AT');
});

test('login: invalid_grant means the login ran out: status expired, calls refused', async () => {
  const s = userSetup({ status: 'connected', refresh_token: 'R1' }, () => response(400, { error: 'invalid_grant' }));
  await assert.rejects(s.user.api('GET', '/me'), SpotifyDisconnectedError);
  assert.equal(s.row().status, 'expired');
  await assert.rejects(s.user.api('GET', '/me'), err => err.accountStatus === 'expired');
});

test('login: status warns 7 days before the 180-day login ends', async () => {
  const authorized = new Date(Date.now() - 175 * 24 * 60 * 60 * 1000);
  const s = userSetup({ status: 'connected', refresh_token: 'R', authorized_at: authorized, display_name: 'Me' }, () => response(500, {}));
  const status = await s.user.status();
  assert.equal(status.endingSoon, true);
  assert.equal(status.displayName, 'Me');
});

test('login: the consent page asks for only the scopes the features use', () => {
  const { user } = userSetup({ status: 'disconnected' }, () => response(500, {}));
  const url = new URL(user.authorizeUrl({ state: 'xyz', redirectUri: 'http://127.0.0.1:5173/api/spotify/callback' }));
  assert.equal(url.searchParams.get('scope'), 'playlist-modify-private playlist-read-private user-library-read user-library-modify');
  assert.equal(url.searchParams.get('state'), 'xyz');
  assert.equal(url.searchParams.get('response_type'), 'code');
});

// --- the transport ----------------------------------------------------------

test('transport: writes may answer with an empty body; a 429 with no wait still stops', async () => {
  const empty = { status: 200, ok: true, headers: { get: () => null }, json: async () => { throw new Error('no body'); } };
  const auth = { token: async () => 't', renew() {} };
  const ok = createTransport({ fetchImpl: async () => empty });
  assert.equal(await ok.call('PUT', '/me/library', { auth }), null);
  let n = 0;
  const limited = { status: 429, ok: false, headers: { get: name => (name === 'retry-after' ? '0' : null) }, json: async () => ({}) };
  const busy = createTransport({ fetchImpl: async () => { n += 1; return limited; }, sleep: async () => {} });
  await assert.rejects(busy.call('GET', '/x', { auth }), SpotifyPausedError);
  assert.equal(n, 4, 'three retries, then it gives up');
});

test('the gate: one pause shared by every client, and restored after a restart', () => {
  let clock = 1000;
  const paused = [];
  const gate = createGate({ now: () => clock, onPause: until => paused.push(until) });
  gate.restore(new Date(5000));
  assert.equal(gate.isPaused(), true);
  assert.throws(() => gate.check(), SpotifyPausedError);
  gate.pause(3000);
  assert.equal(gate.until(), 5000, 'a shorter pause never shortens a longer one');
  clock = 6000;
  assert.equal(gate.isPaused(), false);
  assert.deepEqual(paused, [5000]);
});

// ---- Connect while Spotify has the app paused ----

async function loginRedirect(pausedUntil) {
  const express = require('express');
  const spotifyRouter = require('../routes/spotify');
  const user = {
    configured: true,
    status: async () => ({ pausedUntil }),
    authorizeUrl: ({ state }) => `https://accounts.spotify.com/authorize?state=${state}`,
  };
  const app = express();
  app.use('/api/spotify', spotifyRouter({ user, sync: {}, library: {}, redirectUri: 'http://127.0.0.1:5173/api/spotify/callback' }));
  const server = app.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/spotify/login`, { redirect: 'manual' });
    return response.headers.get('location');
  } finally {
    server.close();
  }
}

test('login: while paused, Connect comes straight back with ?spotify=paused', async () => {
  assert.equal(await loginRedirect('2026-12-27T04:33:00.000Z'), '/?spotify=paused');
  assert.match(await loginRedirect(null), /^https:\/\/accounts\.spotify\.com\/authorize\?state=/);
});
