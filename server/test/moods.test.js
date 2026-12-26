// Mood scores (M1): the ReccoBeats client, scoring an album, when to look
// again, and the word bands in shared/shelf-rules.mjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createReccoBeats } = require('../lib/reccobeats');
const { createMoods, scoreAlbum, needsScore } = require('../lib/moods');

const rules = import('../../shared/shelf-rules.mjs');
const SPOTIFY = 'a'.repeat(22);
const track = (energy, valence, over = {}) => ({ energy, valence, danceability: 0.5, acousticness: 0.1, instrumentalness: 0, ...over });

// --- the client ---------------------------------------------------------

const reply = (status, body, headers = {}) => ({ status, ok: status < 300, headers: { get: n => headers[n] ?? null }, json: async () => body });
function client(replies) {
  const urls = [];
  const waits = [];
  const queue = [...replies];
  const recco = createReccoBeats({ fetchImpl: async url => { urls.push(url); return queue.shift(); }, sleep: async ms => { waits.push(ms); } });
  return { recco, urls, waits };
}
const album = (totalTracks = 2) => reply(200, { content: [{ id: 'recco-1', totalTracks, href: `https://open.spotify.com/album/${SPOTIFY}` }] });

test('an album is found by Spotify id, then its tracks, then their features', async () => {
  const { recco, urls } = client([
    album(), reply(200, { content: [{ id: 't1' }, { id: 't2' }], totalPages: 1 }), reply(200, { content: [track(0.2, 0.4), track(0.4, 0.6)] }),
  ]);
  const found = await recco.albumFeatures(SPOTIFY);
  assert.equal(found.total, 2);
  assert.equal(found.tracks.length, 2);
  assert.match(urls[0], new RegExp(`/album\\?ids=${SPOTIFY}$`));
  assert.match(urls[1], /\/album\/recco-1\/track\?page=0&size=50$/);
  assert.match(urls[2], /\/audio-features\?ids=t1,t2$/);
});

test('an album it doesn’t have, or one without tracks', async () => {
  assert.equal(await client([reply(200, { content: [] })]).recco.albumFeatures(SPOTIFY), null);
  // Another album's id in the reply isn't this one.
  const other = reply(200, { content: [{ id: 'x', totalTracks: 1, href: `https://open.spotify.com/album/${'b'.repeat(22)}` }] });
  assert.equal(await client([other]).recco.albumFeatures(SPOTIFY), null);
  const { recco, urls } = client([album(9), reply(200, { content: [], totalPages: 0 })]);
  assert.deepEqual(await recco.albumFeatures(SPOTIFY), { total: 9, tracks: [] });
  assert.equal(urls.length, 2);
});

test('long albums: every page of tracks, features 40 at a time', async () => {
  const ids = (from, n) => Array.from({ length: n }, (_, i) => ({ id: `t${from + i}` }));
  const { recco, urls } = client([
    album(60), reply(200, { content: ids(0, 50), totalPages: 2 }), reply(200, { content: ids(50, 10), totalPages: 2 }),
    reply(200, { content: [track(0.5, 0.5)] }), reply(200, { content: [track(0.5, 0.5)] }),
  ]);
  assert.equal((await recco.albumFeatures(SPOTIFY)).tracks.length, 2);
  assert.equal(urls[3].split('ids=')[1].split(',').length, 40);
  assert.equal(urls[4].split('ids=')[1].split(',').length, 20);
});

test('a 429 is waited out when short, and given up on when long', async () => {
  const short = client([reply(429, null, { 'retry-after': '3' }), reply(200, { content: [] })]);
  assert.equal(await short.recco.albumFeatures(SPOTIFY), null);
  assert.deepEqual(short.waits, [3000]);
  await assert.rejects(client([reply(429, null, { 'retry-after': '3600' })]).recco.albumFeatures(SPOTIFY), { status: 429 });
});

test('an error or a reply that isn’t a list throws', async () => {
  await assert.rejects(client([reply(500, null)]).recco.albumFeatures(SPOTIFY), /500/);
  await assert.rejects(client([reply(200, { message: 'hi' })]).recco.albumFeatures(SPOTIFY));
});

// --- scoring ------------------------------------------------------------

test('an album’s score is its tracks’ average, 0 to 100', () => {
  const scores = scoreAlbum({ total: 2, tracks: [track(0.2, 0.4), track(0.41, 0.6)] });
  assert.deepEqual(scores, { energy: 31, valence: 50, danceability: 50, acousticness: 10, instrumentalness: 0, measured: 2, total: 2 });
});

test('no score under half the tracks, without tracks, or for an unknown album', () => {
  const tracks = n => Array.from({ length: n }, () => track(0.5, 0.5));
  assert.equal(scoreAlbum({ total: 11, tracks: tracks(5) }), null);
  assert.equal(scoreAlbum({ total: 10, tracks: tracks(5) }).measured, 5);
  assert.equal(scoreAlbum({ total: 9, tracks: [] }), null);
  assert.equal(scoreAlbum({ total: 0, tracks: [] }), null);
  assert.equal(scoreAlbum(null), null);
});

test('a track without energy or valence isn’t measured; other gaps only skip that feature', () => {
  assert.equal(scoreAlbum({ total: 2, tracks: [track(null, 0.5), track(0.5, undefined)] }), null);
  const scores = scoreAlbum({ total: 2, tracks: [track(0.5, 0.5, { danceability: null }), track(0.5, 0.5, { danceability: 0.8, acousticness: null })] });
  assert.equal(scores.danceability, 80);
  assert.equal(scores.acousticness, 10);
});

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-26T12:00:00Z');
const row = over => ({ id: 1, spotify_id: SPOTIFY, spotify_match: 'exact', status: null, scored_id: null, checked_at: null, ...over });

test('only certain Spotify matches are scored', () => {
  assert.ok(needsScore(row(), NOW));
  assert.ok(needsScore(row({ spotify_match: 'manual' }), NOW));
  for (const over of [{ spotify_match: 'guess' }, { spotify_match: 'none', spotify_id: null }, { spotify_match: 'manual', spotify_id: null }]) {
    assert.ok(!needsScore(row(over), NOW));
  }
  assert.ok(!needsScore(undefined, NOW));
});

test('scored once; again if the Spotify id changes, or after 30 days without a score', () => {
  const at = days => new Date(NOW - days * DAY);
  assert.ok(!needsScore(row({ status: 'ok', scored_id: SPOTIFY, checked_at: at(400) }), NOW));
  assert.ok(needsScore(row({ status: 'ok', scored_id: 'b'.repeat(22), checked_at: at(1) }), NOW));
  assert.ok(!needsScore(row({ status: 'none', scored_id: SPOTIFY, checked_at: at(29) }), NOW));
  assert.ok(needsScore(row({ status: 'none', scored_id: SPOTIFY, checked_at: at(31) }), NOW));
});

function fakeDb(rows) {
  const writes = [];
  return {
    writes,
    async query(sql, params) {
      if (/^\s*INSERT/.test(sql)) { writes.push(params); return { rows: [] }; }
      if (/count\(\*\)/.test(sql)) return { rows: [{ albums: rows.length, scored: writes.length }] };
      return { rows: params ? rows.filter(r => r.id === params[0]) : rows };
    },
  };
}

test('a lookup stores the scores and says so; nothing found is stored as none', async () => {
  const changed = [];
  const db = fakeDb([row(), row({ id: 2 })]);
  const found = { total: 1, tracks: [track(0.7, 0.3)] };
  await createMoods({ db, reccobeats: { albumFeatures: async () => found }, onChange: id => changed.push(id) }).ensure(1);
  assert.deepEqual(db.writes[0], [1, 'ok', 'reccobeats', 70, 30, 50, 10, 0, 1, 1, SPOTIFY]);
  await createMoods({ db, reccobeats: { albumFeatures: async () => null }, onChange: id => changed.push(id) }).ensure(2);
  assert.deepEqual(db.writes[1], [2, 'none', null, null, null, null, null, null, 0, null, SPOTIFY]);
  assert.deepEqual(changed, [1]);
});

test('a failed lookup writes nothing; a sweep stops when the service is down', async t => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const db = fakeDb(Array.from({ length: 20 }, (_, i) => row({ id: i + 1 })));
  let calls = 0;
  const down = { albumFeatures: async () => { calls += 1; throw new Error('down'); } };
  await createMoods({ db, reccobeats: down, sleep: async () => {} }).sweep();
  assert.equal(db.writes.length, 0);
  assert.equal(calls, 5);
});

// --- the words ----------------------------------------------------------

test('energy and feel words, at their edges', async () => {
  const { energyOf, feelOf, matchesFacets } = await rules;
  const words = (fn, key, values) => values.map(v => fn({ mood: { energy: 0, valence: 0, [key]: v } }));
  assert.deepEqual(words(energyOf, 'energy', [0, 39, 40, 64, 65, 100]), ['calm', 'calm', 'steady', 'steady', 'loud', 'loud']);
  assert.deepEqual(words(feelOf, 'valence', [0, 39, 40, 55, 56, 100]), ['dark', 'dark', 'mixed', 'mixed', 'bright', 'bright']);
  assert.equal(energyOf({ mood: null }), null);
  assert.equal(feelOf({ mood: null }), null);
  const calm = { mood: { energy: 10, valence: 20 }, tags: [], styles: [] };
  const unscored = { mood: null, tags: [], styles: [] };
  assert.ok(matchesFacets(calm, { energy: ['calm', 'steady'], feel: ['dark'] }));
  assert.ok(!matchesFacets(calm, { energy: ['loud'] }));
  assert.ok(!matchesFacets(unscored, { feel: ['dark', 'mixed', 'bright'] }));
  assert.ok(matchesFacets(unscored, { energy: ['unscored'] }) && !matchesFacets(calm, { energy: ['unscored'] }));
});
