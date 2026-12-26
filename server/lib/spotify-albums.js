// Spotify album ids for the app's albums (Phase 3, S1). Looked up on Add, on
// an album page visit if never checked, and by a daily sweep over the
// Collection. Only the id and how it was found are stored.
//
// Rechecks: exact never; guess and none after 30 days (Spotify's catalogue
// grows, and a guess may become exact); manual never: your choice is locked.
const { matchAlbum, toChoice } = require('./spotify-match');
const { parseAlbumRef } = require('./spotify');
const { stripEdition } = require('./normalize');
const { ValidationError } = require('./shelf-rules');

const RECHECK_DAYS = 30;
const SWEEP_FIRST_MS = 3 * 60 * 1000;
const SWEEP_EVERY_MS = 24 * 60 * 60 * 1000;
// Spread the sweep's requests out rather than sending bursts. Each album costs
// 2–4 requests; at 400 ms apart (about 4 a second) the Personal tier answered
// with a 429 asking for a day's wait, so stay near one request a second.
const SWEEP_GAP_MS = 5000;

// Whether an album row needs a (re)check now.
function needsCheck(row, now = Date.now()) {
  if (!row) return false;
  if (row.spotify_match === 'manual' || row.spotify_match === 'exact') return false;
  if (!row.spotify_match || !row.spotify_checked_at) return true;
  return now - new Date(row.spotify_checked_at).getTime() > RECHECK_DAYS * 24 * 60 * 60 * 1000;
}

// onChange(albumId): an album's Spotify id or match kind changed (synced
// playlists and library saves catch up).
function createSpotifyAlbums({ db, spotify, sleep = ms => new Promise(r => setTimeout(r, ms)), onChange = () => {} }) {
  const inFlight = new Map();

  async function loadAlbum(albumId) {
    const { rows } = await db.query(
      'SELECT id, artist, title, upc, spotify_id, spotify_match, spotify_checked_at FROM albums WHERE id = $1',
      [albumId],
    );
    return rows[0] ?? null;
  }

  async function run(albumId, { force }) {
    const row = await loadAlbum(albumId);
    if (!row || row.spotify_match === 'manual') return;
    if (!force && !needsCheck(row)) return;
    const result = await matchAlbum(spotify, { artist: row.artist, title: row.title, upc: row.upc });
    // Written only if nobody picked by hand in the meantime.
    await db.query(
      `UPDATE albums SET spotify_id = $2, spotify_match = $3, spotify_checked_at = now()
        WHERE id = $1 AND spotify_match IS DISTINCT FROM 'manual'`,
      [albumId, result.spotifyId, result.match],
    );
    if (result.spotifyId !== row.spotify_id || result.match !== row.spotify_match) onChange(albumId);
  }

  // Concurrent calls for one album share one run. Errors leave the album
  // unchecked, so the next visit or sweep tries again.
  function ensure(albumId, { force = false } = {}) {
    if (!spotify.configured) return Promise.resolve();
    if (inFlight.has(albumId)) return inFlight.get(albumId);
    const promise = run(albumId, { force }).finally(() => inFlight.delete(albumId));
    inFlight.set(albumId, promise);
    return promise;
  }

  function ensureInBackground(albumId) {
    ensure(albumId).catch(error => console.error(`Spotify match for album ${albumId}:`, error.message));
  }

  // Album page visit: start a lookup if the album was never checked (or is due).
  function onPageLoad(album) {
    if (!spotify.configured || inFlight.has(album.id)) return;
    if (needsCheck({ spotify_match: album.spotifyMatch, spotify_checked_at: album.spotifyCheckedAt })) {
      ensureInBackground(album.id);
    }
  }

  // "Wrong album?": Spotify's top results for the album's name.
  async function candidates(albumId) {
    const row = await loadAlbum(albumId);
    if (!row) return null;
    const bare = stripEdition(row.title);
    const named = await spotify.searchAlbums(`album:"${bare.replace(/"/g, '')}" artist:"${row.artist.replace(/"/g, '')}"`);
    const plain = await spotify.searchAlbums(`${row.artist} ${bare}`);
    const seen = new Set();
    const items = [...named, ...plain].filter(item => !seen.has(item.id) && seen.add(item.id));
    return items.slice(0, 10).map(toChoice);
  }

  // Your choice, locked: { spotifyId } or { url } (an album link), or
  // { none: true } for "Not on Spotify". { auto: true } unlocks it and looks
  // the album up again. Returns the album's new Spotify state.
  async function setManual(albumId, body = {}) {
    const row = await loadAlbum(albumId);
    if (!row) return null;
    if (body.auto === true) {
      await db.query(
        'UPDATE albums SET spotify_id = NULL, spotify_match = NULL, spotify_checked_at = NULL WHERE id = $1',
        [albumId],
      );
      await ensure(albumId, { force: true });
      const after = await loadAlbum(albumId);
      return { spotifyId: after.spotify_id, spotifyMatch: after.spotify_match };
    }
    let spotifyId = null;
    if (body.none === true) {
      spotifyId = null;
    } else {
      const ref = body.spotifyId ?? body.url;
      spotifyId = parseAlbumRef(ref);
      if (!spotifyId) throw new ValidationError('That isn’t a Spotify album link');
      const album = await spotify.getAlbum(spotifyId);
      if (!album) throw new ValidationError('Spotify has no album at that link');
    }
    await db.query(
      `UPDATE albums SET spotify_id = $2, spotify_match = 'manual', spotify_checked_at = now() WHERE id = $1`,
      [albumId, spotifyId],
    );
    return { spotifyId, spotifyMatch: 'manual' };
  }

  // Collection albums (not archived) due a check, then albums on rec cards
  // still showing (so their Spotify buttons open the album).
  async function albumsToSweep() {
    const { rows } = await db.query(
      `WITH wanted AS (
         SELECT s.album_id AS id, 0 AS rank, s.added_at AS at FROM shelf_entries s WHERE s.archived_at IS NULL
         UNION ALL
         SELECT r.to_album_id, 1, r.created_at FROM recommendations r
          WHERE r.to_album_id IS NOT NULL AND r.cleared_at IS NULL AND r.feedback IN ('pending', 'saved')
       )
       SELECT a.id FROM albums a JOIN wanted w ON w.id = a.id
        WHERE a.spotify_match IS NULL
           OR (a.spotify_match IN ('guess', 'none') AND a.spotify_checked_at < now() - make_interval(days => $1))
        GROUP BY a.id
        ORDER BY min(w.rank), max(w.at) DESC`,
      [RECHECK_DAYS],
    );
    return rows.map(r => Number(r.id));
  }

  async function sweep() {
    if (!spotify.configured) return;
    const ids = await albumsToSweep();
    if (!ids.length) return;
    let failed = 0;
    let checked = 0;
    for (const id of ids) {
      if (spotify.isPaused()) {
        console.log('Spotify sweep: Spotify asked us to wait; the rest waits for the next sweep.');
        break;
      }
      try {
        checked += 1;
        await ensure(id);
      } catch (error) {
        failed += 1;
        console.error(`Spotify sweep, album ${id}:`, error.message);
      }
      await sleep(SWEEP_GAP_MS);
    }
    const { rows } = await db.query(
      `SELECT a.spotify_match AS match, count(*)::int AS n FROM shelf_entries s JOIN albums a ON a.id = s.album_id
        WHERE s.archived_at IS NULL GROUP BY 1 ORDER BY 1`,
    );
    const counts = rows.map(r => `${r.n} ${r.match ?? 'unchecked'}`).join(', ');
    const left = ids.length - checked;
    console.log(`Spotify sweep: ${checked} albums checked${left ? ` (${left} left for later)` : ''}${failed ? `, ${failed} failed` : ''}. Collection: ${counts}.`);
  }

  function start() {
    if (!spotify.configured) return;
    const go = () => sweep().catch(error => console.error('Spotify sweep:', error.message));
    setTimeout(() => {
      go();
      setInterval(go, SWEEP_EVERY_MS).unref();
    }, SWEEP_FIRST_MS).unref();
  }

  return { ensure, ensureInBackground, onPageLoad, candidates, setManual, sweep, start };
}

module.exports = { createSpotifyAlbums, needsCheck, RECHECK_DAYS };
