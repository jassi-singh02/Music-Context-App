// Daily sync of your Last.fm album library into lastfm_library, plus track
// counts (album.getInfo) for the variants your shelf albums match. Plays are
// read from that table by the shelf queries; nothing here touches the shelf.
const { stripEdition, toKey } = require('./normalize');
const { createScrobbleSync } = require('./scrobble-sync');

const DAY_MS = 24 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 30 * 1000;
const PAUSE_MS = 250; // Last.fm asks for at most ~5 requests a second
const MAX_PAGES = 100;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Last.fm fails now and then ("Operation failed", error 8; rate limit, 29;
// 5xx). Retry those a few times with a growing pause.
const RETRYABLE_CODES = new Set([8, 11, 16, 29]);
async function withRetry(fn, { attempts = 4, pauseMs }) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const code = error.body?.error;
      const retryable = RETRYABLE_CODES.has(code) || !error.status || error.status >= 500;
      if (!retryable || attempt >= attempts) throw error;
      await sleep(pauseMs * 4 * attempt);
    }
  }
}

function libraryKeys(artist, title) {
  return { artistKey: toKey(artist), titleKey: toKey(stripEdition(title)) };
}

// Last.fm's paging repeats rows among tied play counts (the 1-play tail):
// same name, same album. Keep one of each exact name, never add them up.
// (Different names of one album, like "X" and "X (Remastered)", stay separate
// rows; the shelf query adds those up by normalized key.)
function mergeLibrary(albums) {
  const byName = new Map();
  for (const album of albums) {
    const key = `${album.artist}\u0000${album.title}`;
    const seen = byName.get(key);
    if (seen) {
      seen.playcount = Math.max(seen.playcount, album.playcount);
      seen.imageUrl = seen.imageUrl || album.imageUrl || null;
    }
    else byName.set(key, { ...album });
  }
  return [...byName.values()];
}

function createLastfmSync({ db, lastfm, pauseMs = PAUSE_MS, log = console }) {
  let running = null;
  const scrobbleSync = createScrobbleSync({ db, lastfm, withRetry, pauseMs, log });

  async function status() {
    const { rows } = await db.query('SELECT started_at, finished_at, album_count, error FROM lastfm_sync WHERE id = 1');
    const row = rows[0] || {};
    return {
      running: Boolean(running),
      startedAt: row.started_at ?? null,
      syncedAt: row.finished_at ?? null,
      albumCount: row.album_count ?? null,
      error: row.error ?? null,
    };
  }

  async function fetchLibrary() {
    const all = [];
    let totalPages = 1;
    for (let page = 1; page <= Math.min(totalPages, MAX_PAGES); page++) {
      if (page > 1) await sleep(pauseMs);
      const result = await withRetry(() => lastfm.getLibraryPage(page), { pauseMs: Math.max(pauseMs, 250) });
      totalPages = result.totalPages;
      all.push(...result.albums);
    }
    return mergeLibrary(all);
  }

  async function storeLibrary(albums, syncedAt) {
    await db.transaction(async client => {
      const cols = { artist: [], title: [], artistKey: [], titleKey: [], playcount: [], imageUrl: [] };
      for (const a of albums) {
        const keys = libraryKeys(a.artist, a.title);
        cols.artist.push(a.artist);
        cols.title.push(a.title);
        cols.artistKey.push(keys.artistKey);
        cols.titleKey.push(keys.titleKey);
        cols.playcount.push(a.playcount);
        cols.imageUrl.push(a.imageUrl || null);
      }
      // Upsert keeps ids (links point at them) and cached track counts.
      await client.query(
        `INSERT INTO lastfm_library (artist, title, artist_key, title_key, playcount, image_url, synced_at)
         SELECT *, $7::timestamptz FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::int[], $6::text[])
         ON CONFLICT (artist, title) DO UPDATE
           SET playcount = EXCLUDED.playcount, artist_key = EXCLUDED.artist_key,
               title_key = EXCLUDED.title_key, image_url = EXCLUDED.image_url, synced_at = EXCLUDED.synced_at`,
        [cols.artist, cols.title, cols.artistKey, cols.titleKey, cols.playcount, cols.imageUrl, syncedAt],
      );
      await client.query('DELETE FROM lastfm_library WHERE synced_at < $1', [syncedAt]);
    });
  }

  // For each shelf album (or just albumIds), the most-played matching variant
  // gets its Last.fm track count if it doesn't have one yet.
  async function fillTrackCounts(albumIds = null) {
    const { rows } = await db.query(
      `SELECT DISTINCT ON (a.id) lib.id, lib.artist, lib.title, lib.track_count
       FROM albums a
       JOIN shelf_entries s ON s.album_id = a.id
       JOIN lastfm_library lib ON (lib.artist_key, lib.title_key) IN (
         SELECT a.artist_key, a.title_key
         UNION SELECT x.artist_key, x.title_key FROM lastfm_aliases x WHERE x.album_id = a.id)
       WHERE ($1::bigint[] IS NULL OR a.id = ANY($1::bigint[]))
       ORDER BY a.id, lib.playcount DESC`,
      [albumIds],
    );
    let filled = 0;
    for (const row of rows.filter(r => r.track_count === null)) {
      const count = await withRetry(() => lastfm.getTrackCount(row.artist, row.title), { pauseMs: Math.max(pauseMs, 250) });
      await db.query('UPDATE lastfm_library SET track_count = $2 WHERE id = $1', [row.id, count]);
      filled++;
      await sleep(pauseMs);
    }
    return filled;
  }

  async function run() {
    const startedAt = new Date();
    await db.query('UPDATE lastfm_sync SET started_at = $1 WHERE id = 1', [startedAt]);
    try {
      const albums = await fetchLibrary();
      if (albums.length === 0) throw new Error('Last.fm returned an empty library');
      await storeLibrary(albums, startedAt);
      const filled = await fillTrackCounts();
      await db.query(
        'UPDATE lastfm_sync SET finished_at = now(), album_count = $1, error = NULL WHERE id = 1',
        [albums.length],
      );
      log.info?.(`Last.fm sync: ${albums.length} albums, ${filled} track counts fetched`);
      // Scrobble history: a failure here leaves plays as synced.
      await syncScrobbles().catch(() => {});
    } catch (error) {
      // Keep the previous library; plays stay as of the last good sync.
      await db.query('UPDATE lastfm_sync SET error = $1 WHERE id = 1', [String(error.message).slice(0, 500)]).catch(() => {});
      log.error?.('Last.fm sync failed:', error.message);
      throw error;
    }
  }

  // Scrobbles on their own too, so the first backfill doesn't wait for the
  // next daily library sync.
  let scrobblesRunning = null;
  function syncScrobbles() {
    if (!scrobblesRunning) {
      scrobblesRunning = scrobbleSync.sync()
        .then(added => log.info?.(`Scrobbles: ${added} new`))
        .catch(error => { log.error?.('Scrobble sync failed:', error.message); throw error; })
        .finally(() => { scrobblesRunning = null; });
    }
    return scrobblesRunning;
  }

  async function scrobblesStale() {
    const row = (await db.query('SELECT scrobbles_synced_at FROM lastfm_sync WHERE id = 1')).rows[0];
    const last = row?.scrobbles_synced_at ? new Date(row.scrobbles_synced_at).getTime() : 0;
    return Date.now() - last >= DAY_MS;
  }

  // Starts a sync unless one is running. Resolves when it finishes.
  function sync() {
    if (!running) running = run().finally(() => { running = null; });
    return running;
  }

  async function syncIfStale() {
    const { syncedAt, startedAt } = await status();
    if (running) return;
    // Don't retry a failed sync more than hourly (this check runs hourly).
    const last = syncedAt ? new Date(syncedAt).getTime() : 0;
    if (Date.now() - last < DAY_MS) {
      if (!scrobblesRunning && await scrobblesStale()) await syncScrobbles().catch(() => {});
      return;
    }
    if (startedAt && Date.now() - new Date(startedAt).getTime() < CHECK_EVERY_MS / 2) return;
    await sync();
  }

  function start() {
    const check = () => syncIfStale().catch(() => {});
    setTimeout(check, FIRST_CHECK_MS).unref();
    setInterval(check, CHECK_EVERY_MS).unref();
  }

  return { status, sync, syncIfStale, fillTrackCounts, start };
}

module.exports = { createLastfmSync, libraryKeys, mergeLibrary };
