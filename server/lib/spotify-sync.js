// Shelves as Spotify playlists (Phase 3, S3). A synced shelf has a private
// playlist, "<Shelf> · Music Console", with one track per album in the shelf's
// order. One-way: each sync makes the playlist match the shelf again.
//
// When it runs: about 10 s after any change that could move a synced shelf
// (markDirty), a daily pass, and Sync now. One run at a time.
//
// Quota: Spotify's Personal tier counts every request (and every album in a
// multi-album lookup), so a sync spends as little as it can. An album whose
// Spotify id and pick haven't changed reuses its stored track; an unchanged
// list writes nothing. Only the daily pass and Sync now check that the
// playlist is still in your library.
const { SpotifyPausedError } = require('./spotify');
const { SpotifyDisconnectedError } = require('./spotify-user');
const { matchTracks } = require('./track-plays');
const { choosePick, pickTrack, playlistName, describePlaylist, sameList } = require('./playlist-pick');

const DEBOUNCE_MS = 10_000;
const ITEMS_MAX = 100;
const DAY_MS = 24 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 2 * 60 * 1000;
const MATCHED = new Set(['exact', 'guess', 'manual']);

const playlistUrl = id => `https://open.spotify.com/playlist/${id}`;
const stopsTheRun = error => error instanceof SpotifyPausedError || error instanceof SpotifyDisconnectedError;

function createSpotifySync({ db, user, spotify, membership, everyone = null, library = null, log = console, debounceMs = DEBOUNCE_MS }) {
  let timer = null;
  let chain = Promise.resolve();
  let queuedRun = null; // a whole-run already waiting in the chain

  // One task at a time, in order.
  function serial(task) {
    const next = chain.then(task, task);
    chain = next.catch(() => {});
    return next;
  }

  async function rowFor(key, client = db) {
    return (await client.query('SELECT * FROM shelf_playlists WHERE shelf_key = $1', [key])).rows[0] ?? null;
  }

  // Your plays per track, for many albums in one query (as trackPlays counts them).
  async function myPlays(albums) {
    const ids = albums.map(a => a.id);
    if (!ids.length) return new Map();
    const { rows } = await db.query(
      `WITH keys AS (
         SELECT a.id AS album_id, a.artist_key, a.title_key FROM albums a WHERE a.id = ANY($1::bigint[])
         UNION SELECT al.album_id, al.artist_key, al.title_key FROM lastfm_aliases al WHERE al.album_id = ANY($1::bigint[])
       )
       SELECT k.album_id, x.track, count(*)::int AS plays, max(x.played_at) AS last_played_at
         FROM scrobbles x JOIN keys k ON x.artist_key = k.artist_key AND x.title_key = k.title_key
        GROUP BY k.album_id, x.track`,
      [ids],
    );
    const byAlbum = new Map();
    for (const row of rows) {
      const id = Number(row.album_id);
      if (!byAlbum.has(id)) byAlbum.set(id, []);
      byAlbum.get(id).push(row);
    }
    return byAlbum;
  }

  // { [albumId]: pick } for the matched albums.
  async function picksFor(albums) {
    if (!albums.length) return new Map();
    const tracklists = new Map((await db.query(
      'SELECT id, tracklist FROM albums WHERE id = ANY($1::bigint[])', [albums.map(a => a.id)],
    )).rows.map(r => [Number(r.id), Array.isArray(r.tracklist) ? r.tracklist : []]));
    const plays = await myPlays(albums);
    const picks = new Map();
    for (const album of albums) {
      const tracklist = tracklists.get(album.id) || [];
      const mine = matchTracks(tracklist, plays.get(album.id) || []).map(t => t.plays);
      let pick = choosePick({ tracklist, mine });
      if (pick.source === 'first' && tracklist.length && everyone) {
        // Last.fm's counts (stored, or fetched now: Last.fm, not Spotify).
        const counts = await everyone.forAlbum({ id: album.id, tracklist }).catch(() => null);
        if (counts) pick = choosePick({ tracklist, mine, everyone: counts.tracks });
      }
      picks.set(album.id, pick);
    }
    return picks;
  }

  // The playlist's track list for a shelf: { uris, picks, unmatched }. Looks
  // up on Spotify (the app's key) only albums whose id or pick has changed.
  async function plan(shelf, row) {
    const matched = shelf.albums.filter(a => a.spotifyId && MATCHED.has(a.spotifyMatch));
    const unmatched = shelf.albums
      .filter(a => !(a.spotifyId && MATCHED.has(a.spotifyMatch)))
      .map(a => ({ id: a.id, artist: a.artist, title: a.title }));
    const picks = await picksFor(matched);
    const before = row?.picks || {};
    const next = {};
    const lookup = [];
    for (const album of matched) {
      const pick = picks.get(album.id);
      const old = before[album.id];
      if (old && old.album === album.spotifyId && old.pick === pick.key && old.uri) {
        next[album.id] = old;
      } else {
        lookup.push(album);
      }
    }
    if (lookup.length) {
      const found = await spotify.getAlbums(lookup.map(a => a.spotifyId));
      lookup.forEach((album, i) => {
        const tracks = found[i]?.tracks?.items || [];
        const pickUri = pickTrack(tracks, picks.get(album.id));
        if (pickUri) next[album.id] = { album: album.spotifyId, pick: picks.get(album.id).key, uri: pickUri };
      });
    }
    // Spotify had the album but no playable tracks: it joins the missing list.
    for (const album of matched) {
      if (!next[album.id]) unmatched.push({ id: album.id, artist: album.artist, title: album.title });
    }
    const order = new Map(shelf.albums.map((a, i) => [a.id, i]));
    unmatched.sort((a, b) => order.get(a.id) - order.get(b.id));
    const uris = matched.filter(a => next[a.id]).map(a => next[a.id].uri);
    return { uris, picks: next, unmatched };
  }

  async function stillInLibrary(playlistId) {
    const [present] = await user.api('GET', '/me/library/contains', { params: { uris: `spotify:playlist:${playlistId}` } });
    return present === true;
  }

  async function writeItems(playlistId, uris) {
    await user.api('PUT', `/playlists/${playlistId}/items`, { body: { uris: uris.slice(0, ITEMS_MAX) } });
    for (let i = ITEMS_MAX; i < uris.length; i += ITEMS_MAX) {
      await user.api('POST', `/playlists/${playlistId}/items`, { body: { uris: uris.slice(i, i + ITEMS_MAX) } });
    }
  }

  async function markRemoved(key) {
    await db.query(
      `UPDATE shelf_playlists SET enabled = false, removed_at = now(), last_error = NULL, updated_at = now()
        WHERE shelf_key = $1`,
      [key],
    );
  }

  // One shelf. check: confirm the playlist is still in your library even if
  // nothing changed (daily pass, Sync now).
  async function syncShelf(row, shelf, { check = false } = {}) {
    const key = row.shelf_key;
    if (!shelf) {
      // A saved shelf that was deleted: its playlist stays as last synced.
      await db.query(
        `UPDATE shelf_playlists SET enabled = false, last_error = 'This shelf no longer exists', updated_at = now()
          WHERE shelf_key = $1`,
        [key],
      );
      return;
    }
    const { uris, picks, unmatched } = await plan(shelf, row);
    const name = playlistName(shelf.title);
    const description = describePlaylist(unmatched);
    let playlistId = row.spotify_playlist_id;

    if (!playlistId) {
      const created = await user.api('POST', '/me/playlists', { body: { name, description, public: false } });
      playlistId = created.id;
      await db.query('UPDATE shelf_playlists SET spotify_playlist_id = $2, updated_at = now() WHERE shelf_key = $1', [key, playlistId]);
      await writeItems(playlistId, uris);
    } else {
      const itemsChanged = !sameList(uris, row.track_uris);
      const detailsChanged = name !== row.name || description !== row.description;
      if ((check || itemsChanged || detailsChanged) && !(await stillInLibrary(playlistId))) {
        await markRemoved(key);
        return;
      }
      try {
        if (itemsChanged) await writeItems(playlistId, uris);
        if (detailsChanged) await user.api('PUT', `/playlists/${playlistId}`, { body: { name, description } });
      } catch (error) {
        if (error.status === 404) {
          await markRemoved(key);
          return;
        }
        throw error;
      }
    }

    await db.query(
      `UPDATE shelf_playlists
          SET track_uris = $2, picks = $3, unmatched = $4, album_count = $5, name = $6, description = $7,
              last_synced_at = now(), last_error = NULL, updated_at = now()
        WHERE shelf_key = $1`,
      [key, JSON.stringify(uris), JSON.stringify(picks), JSON.stringify(unmatched), shelf.albums.length, name, description],
    );
  }

  async function noteError(key, error) {
    await db.query('UPDATE shelf_playlists SET last_error = $2, updated_at = now() WHERE shelf_key = $1',
      [key, String(error.message).slice(0, 300)]);
  }

  // Every enabled shelf (or just keys), then the library.
  async function run({ keys = null, check = false } = {}) {
    if (!(await user.isConnected()) || spotify.isPaused()) return;
    const rows = (await db.query(
      'SELECT * FROM shelf_playlists WHERE enabled ORDER BY created_at',
    )).rows.filter(r => !keys || keys.includes(r.shelf_key));
    if (rows.length) {
      const shelves = await membership.albumsForMany(rows.map(r => r.shelf_key));
      for (const row of rows) {
        try {
          await syncShelf(row, shelves[row.shelf_key], { check });
        } catch (error) {
          if (stopsTheRun(error)) {
            log.log(`Spotify sync: stopped (${error.message})`);
            return;
          }
          log.error(`Spotify sync, ${row.shelf_key}:`, error.message);
          await noteError(row.shelf_key, error);
        }
      }
    }
    if (library) {
      try {
        await library.reconcile();
      } catch (error) {
        if (!stopsTheRun(error)) log.error('Spotify library:', error.message);
      }
    }
  }

  // A whole run, unless one is already waiting to start.
  function runAll(options = {}) {
    if (queuedRun && !options.check) return queuedRun;
    const task = serial(async () => {
      if (queuedRun === task) queuedRun = null;
      await run(options);
    });
    if (!options.check) queuedRun = task;
    return task;
  }

  // Something changed that could move a synced shelf or the library.
  function markDirty() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      runAll().catch(error => log.error('Spotify sync:', error.message));
    }, debounceMs);
    timer.unref?.();
  }

  // The switch in Manage your shelves. Turning sync back on reuses the old
  // playlist if it's still in your library, else the next sync makes a new one.
  async function setEnabled(key, enabled) {
    if (!enabled) {
      await db.query('UPDATE shelf_playlists SET enabled = false, updated_at = now() WHERE shelf_key = $1', [key]);
      return entry(key);
    }
    if (!(await user.isConnected())) throw new SpotifyDisconnectedError((await user.status()).status);
    const row = await rowFor(key);
    let keep = Boolean(row?.spotify_playlist_id) && !row.removed_at;
    if (keep) keep = await stillInLibrary(row.spotify_playlist_id);
    await db.query(
      `INSERT INTO shelf_playlists (shelf_key, enabled) VALUES ($1, true)
       ON CONFLICT (shelf_key) DO UPDATE
         SET enabled = true, removed_at = NULL, last_error = NULL, updated_at = now(),
             spotify_playlist_id = CASE WHEN $2 THEN shelf_playlists.spotify_playlist_id END,
             track_uris = CASE WHEN $2 THEN shelf_playlists.track_uris ELSE '[]'::jsonb END,
             name = CASE WHEN $2 THEN shelf_playlists.name END,
             description = CASE WHEN $2 THEN shelf_playlists.description END`,
      [key, keep],
    );
    await syncNow(key);
    return entry(key);
  }

  // Sync now: this shelf, checked against your library. Waits for it.
  async function syncNow(key) {
    await serial(() => run({ keys: [key], check: true }));
    return entry(key);
  }

  function toSync(row) {
    if (!row) return null;
    return {
      enabled: row.enabled,
      playlistUrl: row.spotify_playlist_id ? playlistUrl(row.spotify_playlist_id) : null,
      albumCount: row.album_count,
      trackCount: (row.track_uris || []).length,
      unmatched: row.unmatched || [],
      lastSyncedAt: row.last_synced_at,
      lastError: row.last_error,
      removed: Boolean(row.removed_at),
    };
  }

  async function entry(key) {
    return toSync(await rowFor(key));
  }

  // Every syncable shelf with its playlist state (null if never synced).
  async function list() {
    const [shelves, rows] = await Promise.all([
      membership.shelves(),
      db.query('SELECT * FROM shelf_playlists'),
    ]);
    const byKey = new Map(rows.rows.map(r => [r.shelf_key, r]));
    return shelves.map(s => ({ ...s, sync: toSync(byKey.get(s.key)) }));
  }

  async function isSyncable(key) {
    return (await membership.shelves()).some(s => s.key === key);
  }

  // Hourly: the daily pass once the last full sync is a day old.
  async function dailyIfDue() {
    const { rows } = await db.query(
      `SELECT count(*)::int AS due FROM shelf_playlists
        WHERE enabled AND (last_synced_at IS NULL OR last_synced_at < now() - interval '1 day')`,
    );
    if (rows[0].due) await runAll({ check: true });
    else if (library) await serial(() => run({ keys: [] }));
  }

  function start() {
    const check = () => dailyIfDue().catch(error => log.error('Spotify sync (daily):', error.message));
    setTimeout(check, FIRST_CHECK_MS).unref();
    setInterval(check, CHECK_EVERY_MS).unref();
  }

  return { markDirty, setEnabled, syncNow, list, entry, isSyncable, runAll, start, syncShelf, plan };
}

module.exports = { createSpotifySync, playlistUrl, DAY_MS };
