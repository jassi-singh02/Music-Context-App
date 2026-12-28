// Run by hand on my own machine, not by the demo: writes demo/facts.json, the
// public facts the demo is built from.
//
//   node demo/collect-facts.js
//
// Reads only public columns of the albums named in demo/albums.json (names,
// years, MusicBrainz, Wikipedia and mood facts) from the local database, never
// plays, ratings, notes, tags or sources. Nothing from Deezer or Last.fm is
// kept: covers link to the Cover Art Archive and tracklists come from
// MusicBrainz (one request a second, so about four minutes). Tracklists already
// in facts.json are kept, so a second run is quick.
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env'), quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const { createDb } = require('../lib/db');
const { fetchJson, USER_AGENT } = require('../lib/http');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const PAUSE_MS = 1200;
const FACTS = path.join(__dirname, 'facts.json');
const chosen = require('./albums.json');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function get(url) {
  for (let attempt = 0; ; attempt++) {
    await sleep(PAUSE_MS * (attempt + 1));
    try {
      return await fetchJson(url, { timeoutMs: 20_000, headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
    } catch (error) {
      if (attempt >= 6) throw error;
    }
  }
}

// The earliest official release with the usual number of tracks. `hint` is the
// track count the app already knows, so a deluxe edition isn't picked.
function pickRelease(releases, hint) {
  const count = r => (r.media || []).reduce((n, m) => n + (m.tracks?.length || 0), 0);
  const usable = releases.filter(r => count(r) > 0);
  if (!usable.length) return null;
  const tally = new Map();
  for (const r of usable) tally.set(count(r), (tally.get(count(r)) || 0) + 1);
  const usual = tally.has(hint) ? hint : [...tally].sort((a, b) => b[1] - a[1])[0][0];
  return usable.filter(r => count(r) === usual)
    .sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')))[0];
}

async function tracklist(mbid, hint) {
  const { releases = [] } = await get(
    `https://musicbrainz.org/ws/2/release?release-group=${mbid}&status=official&inc=recordings&limit=50&fmt=json`,
  );
  const release = pickRelease(releases, hint);
  if (!release) return null;
  return release.media.flatMap(m => m.tracks || []).map((t, i) => ({
    position: i + 1, title: t.title, duration: t.length ? Math.round(t.length / 1000) : null,
  }));
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url || !LOCAL_HOSTS.has(new URL(url).hostname)) throw new Error('collect-facts only reads a local database.');
  const db = createDb(url);
  const before = fs.existsSync(FACTS) ? JSON.parse(fs.readFileSync(FACTS, 'utf8')) : { albums: [] };
  const known = new Map(before.albums.filter(a => a.tracklist).map(a => [a.mbid, a.tracklist]));
  try {
    const mbids = [...chosen.shelf, ...chosen.others].map(a => a.mbid);
    const { rows } = await db.query(
      `SELECT musicbrainz_id AS mbid, artist, title, year, country, label, artist_mbid, spotify_id,
              CASE WHEN jsonb_typeof(tracklist) = 'array' THEN jsonb_array_length(tracklist) END AS hint, id
         FROM albums WHERE musicbrainz_id = ANY($1::uuid[])`, [mbids]);
    const byMbid = new Map(rows.map(r => [r.mbid, r]));
    const albums = [];
    for (const mbid of mbids) {
      const a = byMbid.get(mbid);
      if (!a) throw new Error(`Not in the local database: ${mbid}`);
      const writeups = (await db.query(
        `SELECT source, source_url, source_revision, summary, reception, reception_heading, ratings, genres, links, facts, license_note
           FROM album_writeups WHERE album_id = $1 AND status = 'ok' AND source IN ('wikipedia', 'musicbrainz')`, [a.id])).rows;
      const mood = (await db.query(
        `SELECT source, energy, valence, danceability, acousticness, instrumentalness, tracks_measured, tracks_total
           FROM album_moods WHERE album_id = $1 AND status = 'ok'`, [a.id])).rows[0] ?? null;
      const released = writeups.find(w => w.source === 'musicbrainz')?.facts?.firstReleaseDate;
      const tracks = known.get(mbid) ?? await tracklist(mbid, a.hint).catch(error => {
        console.warn(`${a.title}: ${error.message} (run again to retry)`);
        return null;
      });
      if (!tracks) console.warn(`No tracklist: ${a.artist}, ${a.title}`);
      albums.push({
        mbid, artist: a.artist, title: a.title, year: Number(String(released || '').slice(0, 4)) || a.year,
        country: a.country, label: a.label, artistMbid: a.artist_mbid, spotifyId: a.spotify_id, tracklist: tracks, mood, writeups,
      });
      if (albums.length % 10 === 0) {
        console.log(`${albums.length} of ${mbids.length}`);
        const rest = before.albums.filter(b => !albums.some(x => x.mbid === b.mbid));
        fs.writeFileSync(FACTS, JSON.stringify({ albums: [...albums, ...rest], artists: before.artists ?? [] }));
      }
    }
    const artists = (await db.query(
      `SELECT mbid, name, type, origin, origin_source, summary, source_url, source_revision, summary_lang, circle
         FROM artists WHERE status = 'ok' AND mbid = ANY($1::uuid[]) ORDER BY mbid`,
      [albums.map(a => a.artistMbid).filter(Boolean)])).rows;
    fs.writeFileSync(FACTS, `${JSON.stringify({ albums, artists }, null, 1)}\n`);
    console.log(`Wrote ${albums.length} albums and ${artists.length} artists.`);
  } finally {
    await db.close();
  }
}

main().catch(error => { console.error(error); process.exit(1); });
