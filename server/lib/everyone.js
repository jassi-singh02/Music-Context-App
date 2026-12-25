// "Everyone": how much all Last.fm listeners play an album and each of its
// tracks, for the album page's Everyone lane. Last.fm files one recording
// under many spellings ("Raid", "Raid (feat. MED)", "Raid Featuring
// Medaphoar"), so a track's count adds up every spelling of it from the
// artist's top tracks. Fetched on first view, stored in album_lastfm,
// refreshed after 30 days; failures are retried after an hour.
const { stripEdition, toKey } = require('./normalize');
const { FEATURING } = require('./track-plays');

const REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const MAX_PAGES = 3; // 3,000 spellings: an album's tracks and their common variants
const MIN_INTERVAL_MS = 250;

// "Raid Featuring Medaphoar", "Eye feat Stacy Epps": featuring without brackets.
const BARE_FEATURING = /\s+(?:featuring|feat\.?|ft\.)\s.*$/i;
const TRAILING_TAG = /^(.*\S)\s*[([]([^()[\]]*)[)\]]\s*$/;
// A bare spelling ("Sickfit") is the same recording as the album's tagged
// one ("Sickfit (Instrumental)") only for tags like these; "Song (Live)" or
// "(Demo)" are other recordings.
const FOLDING_TAGS = new Set(['instrumental', 'interlude', 'intro', 'outro', 'skit', 'prelude', 'bonus track', 'hidden track']);

function normTag(text) {
  const key = toKey(text);
  return /^inst(rumental)?$/.test(key) ? 'instrumental' : key;
}

// A title as { base, tag }: edition and featuring stripped, the trailing
// bracket (if any) split off. "Do Not Fire! [Instrumental]" → { base: 'do not fire', tag: 'instrumental' }.
function spelling(title) {
  let text = String(title || '');
  for (let i = 0; i < 3; i++) {
    const next = stripEdition(text).replace(FEATURING, '').replace(BARE_FEATURING, '').trim();
    if (next === text) break;
    text = next;
  }
  const tagged = text.match(TRAILING_TAG);
  const key = value => toKey(value).replace(/\ba k a\b/g, 'aka'); // "a.k.a." and "aka"
  return tagged ? { base: key(tagged[1]), tag: normTag(tagged[2]) } : { base: key(text), tag: '' };
}

// Adds up every spelling in `rows` ([{ name, playcount }]) per tracklist entry.
// Returns one number per track, in order, or null when no spelling matched.
// A spelling counts for a track when base and tag agree; a bare spelling also
// counts for a track tagged Instrumental, Interlude etc. when no other track
// on the album shares its base.
function sumSpellings(tracklist, rows) {
  const tracks = tracklist.map(t => spelling(t.title));
  const baseCount = new Map();
  for (const t of tracks) baseCount.set(t.base, (baseCount.get(t.base) || 0) + 1);
  const sums = tracks.map(() => null);
  for (const row of rows) {
    const s = spelling(row.name);
    if (!s.base) continue;
    let index = tracks.findIndex(t => t.base === s.base && t.tag === s.tag);
    if (index < 0 && s.tag === '' && baseCount.get(s.base) === 1) {
      index = tracks.findIndex(t => t.base === s.base && FOLDING_TAGS.has(t.tag));
    }
    if (index >= 0) sums[index] = (sums[index] || 0) + Number(row.playcount || 0);
  }
  return sums;
}

// The stored counts line up with the album's tracklist (it can change when re-enriched).
function linesUp(row, tracklist) {
  const stored = (row.tracks || []).map(t => t.title);
  return stored.length === tracklist.length && stored.every((title, i) => title === tracklist[i].title);
}

function isStale(row, tracklist, now = Date.now()) {
  if (!row) return true;
  const age = now - new Date(row.fetched_at).getTime();
  if (row.status === 'error') return age > RETRY_MS;
  return age > REFRESH_MS || (row.status === 'ok' && !linesUp(row, tracklist));
}

function createEveryone({ db, lastfm }) {
  const inFlight = new Map();
  let queue = Promise.resolve();
  let lastCallAt = 0;

  // One Last.fm call at a time, spaced out (the scrobble sync shares the key).
  function paced(fn) {
    const run = async () => {
      const wait = lastCallAt + MIN_INTERVAL_MS - Date.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      lastCallAt = Date.now();
      return fn();
    };
    const result = queue.then(run, run);
    queue = result.catch(() => {});
    return result;
  }

  async function fetchCounts(album) {
    const tracklist = Array.isArray(album.tracklist) ? album.tracklist : [];
    const info = await paced(() => lastfm.getAlbumInfo(album.artist, album.title));
    let sums = tracklist.map(() => null);
    if (tracklist.length && toKey(album.artist) !== 'various artists') {
      const rows = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const result = await paced(() => lastfm.getArtistTopTracksPage(album.artist, page));
        if (!result) break;
        rows.push(...result.tracks);
        sums = sumSpellings(tracklist, rows);
        if (page >= result.totalPages || sums.every(n => n !== null)) break;
      }
    }
    const tracks = tracklist.map((t, i) => ({ title: t.title, plays: sums[i] }));
    const found = info || tracks.some(t => t.plays !== null);
    return { status: found ? 'ok' : 'none', listeners: info?.listeners ?? null, playcount: info?.playcount ?? null, tracks };
  }

  async function save(albumId, result) {
    await db.query(
      `INSERT INTO album_lastfm (album_id, status, listeners, playcount, tracks, error, fetched_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (album_id) DO UPDATE SET status = EXCLUDED.status, listeners = EXCLUDED.listeners,
         playcount = EXCLUDED.playcount, tracks = EXCLUDED.tracks, error = EXCLUDED.error, fetched_at = now()`,
      [albumId, result.status, result.listeners ?? null, result.playcount ?? null,
        JSON.stringify(result.tracks ?? []), result.error ?? null],
    );
  }

  async function refresh(album) {
    let result;
    try {
      result = await fetchCounts(album);
    } catch (error) {
      console.error(`Last.fm counts for album ${album.id}:`, error.message);
      result = { status: 'error', error: String(error.message).slice(0, 300), tracks: [] };
    }
    await save(album.id, result);
  }

  function ensure(album) {
    if (!inFlight.has(album.id)) {
      inFlight.set(album.id, refresh(album).finally(() => inFlight.delete(album.id)));
    }
    return inFlight.get(album.id);
  }

  async function load(albumId) {
    return (await db.query('SELECT * FROM album_lastfm WHERE album_id = $1', [albumId])).rows[0] || null;
  }

  // { listeners, playcount, tracks: [plays | null] (tracklist order), fetchedAt }, or null
  // when Last.fm knows nothing (or couldn't be reached and nothing older is stored).
  // Waits for a fetch when nothing usable is stored; otherwise refreshes quietly.
  async function forAlbum(album) {
    const tracklist = Array.isArray(album.tracklist) ? album.tracklist : [];
    let row = await load(album.id);
    if (isStale(row, tracklist)) {
      // Counts a month old are still worth showing while they refresh.
      if (row?.status === 'ok' && linesUp(row, tracklist)) {
        ensure(album).catch(() => {});
      } else {
        await ensure(album).catch(() => {});
        row = await load(album.id);
      }
    }
    if (!row || row.status !== 'ok') return null;
    return {
      listeners: row.listeners == null ? null : Number(row.listeners),
      playcount: row.playcount == null ? null : Number(row.playcount),
      tracks: linesUp(row, tracklist) ? row.tracks.map(t => t.plays) : tracklist.map(() => null),
      fetchedAt: row.fetched_at,
    };
  }

  return { forAlbum };
}

module.exports = { createEveryone, spelling, sumSpellings, isStale };
