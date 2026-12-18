// Database access for the shelf: entries, their albums, and log entries.
//
// Model (round 5): an entry can be queued (queued_at), in the collection
// (collection_position) and listened, independently. Listened = a log entry
// or at least one ≈full listen on Last.fm (plays ÷ track count ≥ 1).
// An entry in none of the three is archived automatically.
const { applyEntryPatch, shouldAutoArchive } = require('./shelf-rules');
const { spotifySearchUrl, stripEdition, toKey } = require('./normalize');

// Latest rating: newest dated rated entry, else an undated one.
// Plays: the sum over every Last.fm library row whose normalized name matches
// the album or one of its aliases; NULL until the first sync finishes. Track
// count for ≈full listens: Last.fm's for the most-played variant, else Deezer's.
// PLAYS_JOIN needs an albums row aliased "a"; it adds pc.plays,
// pc.track_count and pc.full_listens.
const PLAYS_JOIN = `
  CROSS JOIN (SELECT finished_at FROM lastfm_sync WHERE id = 1) ls
  LEFT JOIN LATERAL (
    SELECT sum(lib.playcount)::int AS plays,
           (array_agg(lib.track_count ORDER BY lib.playcount DESC))[1] AS track_count
    FROM lastfm_library lib
    WHERE (lib.artist_key, lib.title_key) IN (
      SELECT a.artist_key, a.title_key
      UNION SELECT x.artist_key, x.title_key FROM lastfm_aliases x WHERE x.album_id = a.id)
  ) lp ON true
  LEFT JOIN LATERAL (
    SELECT p.plays, p.track_count, p.plays / NULLIF(p.track_count, 0) AS full_listens
    FROM (SELECT
      CASE WHEN ls.finished_at IS NULL THEN NULL ELSE COALESCE(lp.plays, 0) END AS plays,
      COALESCE(NULLIF(lp.track_count, 0),
               CASE WHEN jsonb_typeof(a.tracklist) = 'array' THEN NULLIF(jsonb_array_length(a.tracklist), 0) END) AS track_count
    ) p
  ) pc ON true`;

const ENTRY_SELECT = `
  SELECT s.*, a.artist, a.title, a.year, a.cover_url, a.country, a.verified, a.deezer_id,
         a.musicbrainz_id, a.performers, a.tracklist,
         r.rating AS current_rating, st.log_count, st.last_listened_on,
         pc.plays, pc.track_count AS plays_track_count, pc.full_listens
  FROM shelf_entries s
  JOIN albums a ON a.id = s.album_id
  ${PLAYS_JOIN}
  LEFT JOIN LATERAL (
    SELECT rating FROM log_entries l
    WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL
    ORDER BY l.listened_on DESC NULLS LAST, l.created_at DESC LIMIT 1
  ) r ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS log_count, max(l.listened_on) AS last_listened_on
    FROM log_entries l WHERE l.shelf_entry_id = s.id
  ) st ON true`;

// SQL form of "listened", for list filters.
const LISTENED = '(st.log_count > 0 OR COALESCE(pc.full_listens, 0) >= 1)';

function toEntry(row, { withTracklist = false } = {}) {
  const logCount = row.log_count ?? 0;
  const plays = row.plays ?? null;
  const fullListens = row.full_listens ?? null;
  const listened = logCount > 0 || (fullListens ?? 0) >= 1;
  return {
    id: Number(row.id),
    queued: row.queued_at !== null,
    queuedAt: row.queued_at,
    inCollection: row.collection_position !== null,
    collectionPosition: row.collection_position,
    logCount,
    listened,
    lastListenedOn: row.last_listened_on,
    // Last.fm. plays is null until the first sync; fullListens is null when
    // the track count is unknown.
    plays,
    fullListens,
    playsTrackCount: row.plays_track_count ?? null,
    // Queue tag.
    tag: listened ? 'revisit' : 'new',
    matchCandidates: row.match_candidates || null,
    sourceType: row.source_type,
    sourceDetail: row.source_detail,
    captureNote: row.capture_note,
    addedAt: row.added_at,
    archivedAt: row.archived_at,
    currentRating: row.current_rating === null || row.current_rating === undefined ? null : Number(row.current_rating),
    album: toAlbum(row, row.album_id, { withTracklist }),
  };
}

function toAlbum(row, id, { withTracklist = false } = {}) {
  return {
    id: Number(id),
    artist: row.artist,
    title: row.title,
    year: row.year,
    coverUrl: row.cover_url,
    country: row.country,
    verified: row.verified,
    deezerId: row.deezer_id,
    musicbrainzId: row.musicbrainz_id,
    performers: row.performers,
    spotifyUrl: spotifySearchUrl(row.artist, row.title),
    ...(withTracklist ? { tracklist: row.tracklist || [] } : {}),
  };
}

// Any album, on the shelf or not, with its Last.fm plays.
const ALBUM_SELECT = `
  SELECT a.*, pc.plays, pc.track_count AS plays_track_count, pc.full_listens
  FROM albums a
  ${PLAYS_JOIN}`;

function toAlbumWithPlays(row) {
  return {
    ...toAlbum(row, row.id, { withTracklist: true }),
    plays: row.plays ?? null,
    fullListens: row.full_listens ?? null,
    playsTrackCount: row.plays_track_count ?? null,
  };
}

function toLibraryRow(row) {
  return {
    id: Number(row.id),
    artist: row.artist,
    title: row.title,
    playcount: row.playcount,
    trackCount: row.track_count || null,
    linked: Boolean(row.linked),
  };
}

function toLogEntry(row) {
  return {
    id: Number(row.id),
    listenedOn: row.listened_on,
    rating: row.rating === null ? null : Number(row.rating),
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Compact state for action rows on search results and History charts.
function toState(row) {
  return {
    id: Number(row.id),
    albumId: Number(row.album_id),
    queued: row.queued_at !== null,
    inCollection: row.collection_position !== null,
    archived: row.archived_at !== null,
  };
}

async function nextCollectionPosition(client) {
  const { rows } = await client.query(
    'SELECT COALESCE(MAX(collection_position), 0) + 1 AS next FROM shelf_entries WHERE collection_position IS NOT NULL',
  );
  return rows[0].next;
}

// Lists and their allowed sorts/filters. Everything here is a fixed SQL
// fragment; request values only ever pick a key. The first sort is the default.
const VIEWS = {
  collection: {
    where: 's.collection_position IS NOT NULL',
    sorts: {
      order: 's.collection_position ASC, s.added_at',
      rating: 'r.rating DESC NULLS LAST, s.collection_position',
      logged: 'st.log_count DESC, s.collection_position',
      plays: 'pc.plays DESC NULLS LAST, s.collection_position',
    },
  },
  queue: {
    where: 's.queued_at IS NOT NULL',
    sorts: { newest: 's.queued_at DESC', oldest: 's.queued_at ASC' },
    tags: { new: `NOT ${LISTENED}`, revisit: LISTENED },
  },
  listened: {
    where: LISTENED,
    sorts: {
      // Dated listens first; then undated-only entries; then plays-only albums.
      latest: 'st.last_listened_on DESC NULLS LAST, (st.log_count > 0) DESC, pc.plays DESC NULLS LAST, s.added_at DESC',
      rating: 'r.rating DESC NULLS LAST, st.last_listened_on DESC NULLS LAST',
      logged: 'st.log_count DESC, st.last_listened_on DESC NULLS LAST',
      plays: 'pc.plays DESC NULLS LAST, st.last_listened_on DESC NULLS LAST',
    },
  },
};

function createShelfStore(db) {
  async function getEntry(id, client = db) {
    const { rows } = await client.query(`${ENTRY_SELECT} WHERE s.id = $1`, [id]);
    return rows[0] ? toEntry(rows[0], { withTracklist: true }) : null;
  }

  async function getEntryByAlbum(albumId, client = db) {
    const { rows } = await client.query(`${ENTRY_SELECT} WHERE s.album_id = $1`, [albumId]);
    return rows[0] ? toEntry(rows[0], { withTracklist: true }) : null;
  }

  async function getAlbum(albumId, client = db) {
    const { rows } = await client.query(`${ALBUM_SELECT} WHERE a.id = $1`, [albumId]);
    return rows[0] ? toAlbumWithPlays(rows[0]) : null;
  }

  async function isListened(client, id) {
    const { rows } = await client.query(`SELECT x.log_count, x.full_listens FROM (${ENTRY_SELECT} WHERE s.id = $1) x`, [id]);
    const row = rows[0];
    return Boolean(row) && (row.log_count > 0 || (row.full_listens ?? 0) >= 1);
  }

  // Archives the entry if it now belongs nowhere. Returns true if it did.
  async function archiveIfEmpty(client, id) {
    const row = (await client.query('SELECT queued_at, collection_position, archived_at FROM shelf_entries WHERE id = $1', [id])).rows[0];
    if (!row || row.archived_at) return false;
    const empty = shouldAutoArchive({
      queuedAt: row.queued_at,
      collectionPosition: row.collection_position,
      listened: await isListened(client, id),
    });
    if (empty) await client.query('UPDATE shelf_entries SET archived_at = now(), updated_at = now() WHERE id = $1', [id]);
    return empty;
  }

  async function readState(client, id) {
    const row = (await client.query('SELECT * FROM shelf_entries WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!row) return null;
    return {
      queuedAt: row.queued_at,
      collectionPosition: row.collection_position,
      sourceType: row.source_type,
      sourceDetail: row.source_detail,
      captureNote: row.capture_note,
    };
  }

  async function writeState(client, id, next) {
    await client.query(
      `UPDATE shelf_entries SET queued_at = $2, collection_position = $3,
         source_type = $4, source_detail = $5, capture_note = $6, updated_at = now()
       WHERE id = $1`,
      [id, next.queuedAt, next.collectionPosition, next.sourceType, next.sourceDetail, next.captureNote],
    );
  }

  // Inserts a log entry; unless keepInQueue, logging takes the album out of the queue.
  async function insertLog(client, id, { listenedOn = null, rating = null, note = null }, { keepInQueue = false } = {}) {
    const { rows } = await client.query(
      'INSERT INTO log_entries (shelf_entry_id, listened_on, rating, note) VALUES ($1, $2, $3, $4) RETURNING *',
      [id, listenedOn, rating, note],
    );
    if (!keepInQueue) {
      await client.query('UPDATE shelf_entries SET queued_at = NULL, updated_at = now() WHERE id = $1', [id]);
    }
    return toLogEntry(rows[0]);
  }

  // A restored collection album goes to the end (others may have been reordered meanwhile).
  async function restoreIn(client, id) {
    const position = await nextCollectionPosition(client);
    await client.query(
      `UPDATE shelf_entries SET archived_at = NULL,
         collection_position = CASE WHEN collection_position IS NOT NULL THEN $2::integer END, updated_at = now()
       WHERE id = $1 AND archived_at IS NOT NULL`,
      [id, position],
    );
  }

  // Saves an album from an action: creates its entry, or applies the action to
  // the existing one (bringing it back from the Archive if needed).
  // action: { queued, inCollection, sourceType, log, keepInQueue } from parseNewEntry.
  async function saveAction(client, albumId, action) {
    const existing = (await client.query('SELECT id, archived_at FROM shelf_entries WHERE album_id = $1', [albumId])).rows[0];
    let id;
    let created = false;
    if (existing) {
      id = Number(existing.id);
      if (existing.archived_at) await restoreIn(client, id);
    } else {
      const { rows } = await client.query(
        'INSERT INTO shelf_entries (album_id, source_type) VALUES ($1, $2) RETURNING id',
        [albumId, action.sourceType],
      );
      id = Number(rows[0].id);
      created = true;
    }
    const state = await readState(client, id);
    const patch = { queued: action.queued || undefined, inCollection: action.inCollection || undefined };
    const next = applyEntryPatch(state, patch, {
      nextCollectionPosition: action.inCollection ? await nextCollectionPosition(client) : undefined,
    });
    await writeState(client, id, next);
    const logEntry = action.log
      ? await insertLog(client, id, action.log, { keepInQueue: action.keepInQueue || action.queued })
      : null;
    return { id, created, logId: logEntry?.id ?? null };
  }

  // Applies a validated patch. Returns { entry, autoArchived } or null.
  async function updateEntry(id, patch) {
    return db.transaction(async client => {
      const state = await readState(client, id);
      if (!state) return null;
      const next = applyEntryPatch(state, patch, {
        nextCollectionPosition: patch.inCollection && state.collectionPosition == null
          ? await nextCollectionPosition(client) : undefined,
      });
      await writeState(client, id, next);
      const autoArchived = await archiveIfEmpty(client, id);
      return { entry: await getEntry(id, client), autoArchived };
    });
  }

  async function archiveEntry(id) {
    await db.query('UPDATE shelf_entries SET archived_at = now(), updated_at = now() WHERE id = $1 AND archived_at IS NULL', [id]);
    return getEntry(id);
  }

  async function restoreEntry(id) {
    return db.transaction(async client => {
      await restoreIn(client, id);
      return getEntry(id, client);
    });
  }

  async function recentEntries(limit = 12) {
    const { rows } = await db.query(`${ENTRY_SELECT} WHERE s.archived_at IS NULL ORDER BY s.added_at DESC LIMIT $1`, [limit]);
    return rows.map(row => toEntry(row));
  }

  // Shelf state for search candidates, keyed by "deezer:<id>" / "musicbrainz:<id>".
  async function shelfStateFor(candidates) {
    const deezerIds = candidates.filter(c => c.source === 'deezer').map(c => c.id);
    const mbids = candidates.filter(c => c.source === 'musicbrainz').map(c => c.id);
    if (deezerIds.length === 0 && mbids.length === 0) return {};
    const { rows } = await db.query(
      `SELECT a.deezer_id, a.musicbrainz_id, s.id, s.album_id, s.queued_at, s.collection_position, s.archived_at
       FROM albums a JOIN shelf_entries s ON s.album_id = a.id
       WHERE a.deezer_id = ANY($1::bigint[]) OR a.musicbrainz_id = ANY($2::uuid[])`,
      [deezerIds, mbids],
    );
    const state = {};
    for (const row of rows) {
      const value = toState(row);
      if (row.deezer_id) state[`deezer:${row.deezer_id}`] = value;
      if (row.musicbrainz_id) state[`musicbrainz:${row.musicbrainz_id}`] = value;
    }
    return state;
  }

  // Undated entries ("heard before") last.
  async function listLog(entryId) {
    const { rows } = await db.query(
      'SELECT * FROM log_entries WHERE shelf_entry_id = $1 ORDER BY listened_on DESC NULLS LAST, created_at DESC',
      [entryId],
    );
    return rows.map(toLogEntry);
  }

  // Returns { logEntry, entry } or null if the entry doesn't exist.
  async function addLogEntry(entryId, fields, { keepInQueue = false } = {}) {
    return db.transaction(async client => {
      if (!(await readState(client, entryId))) return null;
      const logEntry = await insertLog(client, entryId, fields, { keepInQueue });
      return { logEntry, entry: await getEntry(entryId, client) };
    });
  }

  async function updateLogEntry(logId, fields) {
    const sets = [];
    const params = [logId];
    if (fields.listenedOn !== undefined) { params.push(fields.listenedOn); sets.push(`listened_on = $${params.length}`); }
    if (fields.rating !== undefined) { params.push(fields.rating); sets.push(`rating = $${params.length}`); }
    if (fields.note !== undefined) { params.push(fields.note); sets.push(`note = $${params.length}`); }
    const { rows } = await db.query(
      `UPDATE log_entries SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`,
      params,
    );
    return rows[0] ? toLogEntry(rows[0]) : null;
  }

  // Deleting the last log entry of an album in nothing else archives it.
  // Returns { deleted, autoArchived }.
  async function deleteLogEntry(logId) {
    return db.transaction(async client => {
      const { rows } = await client.query('DELETE FROM log_entries WHERE id = $1 RETURNING shelf_entry_id', [logId]);
      if (!rows[0]) return { deleted: false, autoArchived: false };
      return { deleted: true, autoArchived: await archiveIfEmpty(client, rows[0].shelf_entry_id) };
    });
  }

  async function listView(view, { limit = 50, offset = 0, sort, tag } = {}) {
    const spec = VIEWS[view];
    if (!spec) throw new Error(`Unknown view: ${view}`);
    const order = spec.sorts[sort] ?? Object.values(spec.sorts)[0];
    const conditions = ['s.archived_at IS NULL', spec.where];
    if (tag && spec.tags?.[tag]) conditions.push(spec.tags[tag]);
    const where = conditions.join(' AND ');
    const [rows, count] = await Promise.all([
      db.query(`${ENTRY_SELECT} WHERE ${where} ORDER BY ${order} LIMIT $1 OFFSET $2`, [limit, offset]),
      db.query(`SELECT count(*)::int AS n FROM (${ENTRY_SELECT} WHERE ${where}) x`),
    ]);
    return { entries: rows.rows.map(row => toEntry(row)), total: count.rows[0].n };
  }

  async function archivedEntries({ limit = 100, offset = 0 } = {}) {
    const [rows, count] = await Promise.all([
      db.query(`${ENTRY_SELECT} WHERE s.archived_at IS NOT NULL ORDER BY s.archived_at DESC LIMIT $1 OFFSET $2`, [limit, offset]),
      db.query('SELECT count(*)::int AS n FROM shelf_entries WHERE archived_at IS NOT NULL'),
    ]);
    return { entries: rows.rows.map(row => toEntry(row)), total: count.rows[0].n };
  }

  // Permanent delete, archived entries only: removes the album row, which
  // cascades to the entry and its log. Returns false if not archived/not found.
  async function deleteArchived(id) {
    const { rowCount } = await db.query(
      'DELETE FROM albums WHERE id = (SELECT album_id FROM shelf_entries WHERE id = $1 AND archived_at IS NOT NULL)',
      [id],
    );
    return rowCount > 0;
  }

  // The Diary: dated log entries on non-archived albums, newest first.
  // Undated entries ("heard before") stay on the album page.
  async function diary({ limit = 100, offset = 0 } = {}) {
    const where = 's.archived_at IS NULL AND l.listened_on IS NOT NULL';
    const [rows, count] = await Promise.all([
      db.query(
        `SELECT l.*, s.id AS entry_id, s.album_id, s.collection_position, a.artist, a.title, a.year, a.cover_url
         FROM log_entries l
         JOIN shelf_entries s ON s.id = l.shelf_entry_id
         JOIN albums a ON a.id = s.album_id
         WHERE ${where}
         ORDER BY l.listened_on DESC, l.created_at DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      db.query(`SELECT count(*)::int AS n FROM log_entries l JOIN shelf_entries s ON s.id = l.shelf_entry_id WHERE ${where}`),
    ]);
    return {
      entries: rows.rows.map(row => ({
        ...toLogEntry(row),
        entryId: Number(row.entry_id),
        albumId: Number(row.album_id),
        inCollection: row.collection_position !== null,
        album: { artist: row.artist, title: row.title, year: row.year, coverUrl: row.cover_url },
      })),
      total: count.rows[0].n,
    };
  }

  // Sets the collection to the given order (1..n). Ids must be exactly the
  // current non-archived collection, so a stale page can't scramble the order.
  async function reorderCollection(ids) {
    return db.transaction(async client => {
      const { rows } = await client.query(
        'SELECT id FROM shelf_entries WHERE collection_position IS NOT NULL AND archived_at IS NULL FOR UPDATE',
      );
      const current = new Set(rows.map(r => Number(r.id)));
      if (ids.length !== current.size || !ids.every(id => current.has(id)) || new Set(ids).size !== ids.length) {
        return false;
      }
      await client.query(
        `UPDATE shelf_entries s SET collection_position = o.position, updated_at = now()
         FROM unnest($1::bigint[]) WITH ORDINALITY AS o(id, position) WHERE s.id = o.id`,
        [ids],
      );
      return true;
    });
  }

  // Shelf state for Last.fm chart albums, matched by normalized artist + title.
  async function lookupByName(albums) {
    const keys = albums.map(a => `${toKey(a.artist)}::${toKey(stripEdition(a.title))}`);
    const { rows } = await db.query(
      `SELECT a.artist_key || '::' || a.title_key AS key, s.id, s.album_id, s.queued_at, s.collection_position, s.archived_at
       FROM albums a JOIN shelf_entries s ON s.album_id = a.id
       WHERE a.artist_key || '::' || a.title_key = ANY($1::text[])`,
      [keys],
    );
    const byKey = new Map(rows.map(r => [r.key, toState(r)]));
    return keys.map(key => byKey.get(key) || null);
  }

  // Remembers the exact Last.fm name an album was saved from (History), so its
  // plays count even when Deezer spells the album or artist differently.
  async function rememberLastfmName(client, albumId, artist, title) {
    await client.query(
      'INSERT INTO lastfm_aliases (album_id, artist_key, title_key) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [albumId, toKey(artist), toKey(stripEdition(title))],
    );
  }

  // Last.fm plays for an entry: the library rows that count (matched by name
  // or linked), and when the library last synced.
  async function playsDetail(entryId) {
    const entry = (await db.query(
      `SELECT a.id, a.artist_key, a.title_key FROM shelf_entries s JOIN albums a ON a.id = s.album_id WHERE s.id = $1`,
      [entryId],
    )).rows[0];
    if (!entry) return null;
    const [variants, sync] = await Promise.all([
      db.query(
        `SELECT lib.id, lib.artist, lib.title, lib.playcount, lib.track_count,
                NOT (lib.artist_key = $2 AND lib.title_key = $3) AS linked
         FROM lastfm_library lib
         WHERE (lib.artist_key, lib.title_key) IN (
           SELECT $2::text, $3::text
           UNION SELECT x.artist_key, x.title_key FROM lastfm_aliases x WHERE x.album_id = $1)
         ORDER BY lib.playcount DESC`,
        [entry.id, entry.artist_key, entry.title_key],
      ),
      db.query('SELECT finished_at FROM lastfm_sync WHERE id = 1'),
    ]);
    return {
      syncedAt: sync.rows[0]?.finished_at ?? null,
      variants: variants.rows.map(toLibraryRow),
    };
  }

  // Library rows that might be this album under another name: same title by
  // any artist, or anything by the same artist; or a text search. Rows that
  // already count are left out.
  async function playsCandidates(entryId, query) {
    const entry = (await db.query(
      'SELECT a.id, a.artist_key, a.title_key FROM shelf_entries s JOIN albums a ON a.id = s.album_id WHERE s.id = $1',
      [entryId],
    )).rows[0];
    if (!entry) return null;
    const notCounted = `NOT ((lib.artist_key, lib.title_key) IN (
        SELECT $1::text, $2::text
        UNION SELECT x.artist_key, x.title_key FROM lastfm_aliases x WHERE x.album_id = $3))`;
    let rows;
    if (query) {
      const like = `%${query.replace(/[\\%_]/g, c => `\\${c}`)}%`;
      ({ rows } = await db.query(
        `SELECT lib.* FROM lastfm_library lib
         WHERE ${notCounted} AND (lib.title ILIKE $4 OR lib.artist ILIKE $4)
         ORDER BY lib.playcount DESC LIMIT 20`,
        [entry.artist_key, entry.title_key, entry.id, like],
      ));
    } else {
      ({ rows } = await db.query(
        `SELECT lib.* FROM lastfm_library lib
         WHERE ${notCounted} AND (lib.title_key = $2 OR lib.artist_key = $1)
         ORDER BY (lib.title_key = $2) DESC, lib.playcount DESC LIMIT 20`,
        [entry.artist_key, entry.title_key, entry.id],
      ));
    }
    return rows.map(row => toLibraryRow({ ...row, linked: false }));
  }

  // Counts a library row's plays for this entry's album (by its normalized
  // name, so every edition of that name comes along). Returns the album id,
  // false if the row doesn't exist, or null if the entry doesn't.
  async function linkPlays(entryId, libraryId) {
    const { rows } = await db.query(
      `INSERT INTO lastfm_aliases (album_id, artist_key, title_key)
       SELECT s.album_id, lib.artist_key, lib.title_key
       FROM shelf_entries s, lastfm_library lib WHERE s.id = $1 AND lib.id = $2
       ON CONFLICT DO NOTHING
       RETURNING album_id`,
      [entryId, libraryId],
    );
    if (rows[0]) return Number(rows[0].album_id);
    const exists = await db.query(
      'SELECT s.album_id, lib.id AS lib FROM shelf_entries s LEFT JOIN lastfm_library lib ON lib.id = $2 WHERE s.id = $1',
      [entryId, libraryId],
    );
    if (!exists.rows[0]) return null;
    return exists.rows[0].lib ? Number(exists.rows[0].album_id) : false;
  }

  // Stops counting a linked name. A name that matches the album itself can't
  // be unlinked. Returns true if a link was removed.
  async function unlinkPlays(entryId, libraryId) {
    const { rowCount } = await db.query(
      `DELETE FROM lastfm_aliases x
       USING shelf_entries s, lastfm_library lib
       WHERE s.id = $1 AND lib.id = $2 AND x.album_id = s.album_id
         AND x.artist_key = lib.artist_key AND x.title_key = lib.title_key`,
      [entryId, libraryId],
    );
    return rowCount > 0;
  }

  async function setMatchCandidates(client, entryId, candidates) {
    await client.query('UPDATE shelf_entries SET match_candidates = $2 WHERE id = $1', [entryId, JSON.stringify(candidates)]);
  }

  // Points an entry at a different (resolved) album: fixing an unverified match.
  // Returns { ok } or { conflictEntryId } if that album is already on the shelf.
  async function rematch(client, entryId, albumId) {
    const entry = (await client.query('SELECT id, album_id FROM shelf_entries WHERE id = $1 FOR UPDATE', [entryId])).rows[0];
    if (!entry) return null;
    if (Number(entry.album_id) === albumId) {
      // The pick verified this same row in place.
      await client.query('UPDATE shelf_entries SET match_candidates = NULL, updated_at = now() WHERE id = $1', [entryId]);
      return { ok: true };
    }
    const other = (await client.query('SELECT id FROM shelf_entries WHERE album_id = $1', [albumId])).rows[0];
    if (other) return { conflictEntryId: Number(other.id) };
    await client.query(
      'UPDATE shelf_entries SET album_id = $2, match_candidates = NULL, updated_at = now() WHERE id = $1',
      [entryId, albumId],
    );
    // Plays follow the entry: the old album's name (often your Last.fm
    // spelling) and its links become links of the new album.
    await client.query(
      `INSERT INTO lastfm_aliases (album_id, artist_key, title_key)
       SELECT $2::bigint, artist_key, title_key FROM albums WHERE id = $1
       UNION SELECT $2::bigint, artist_key, title_key FROM lastfm_aliases WHERE album_id = $1
       ON CONFLICT DO NOTHING`,
      [entry.album_id, albumId],
    );
    // Drop the old album row if nothing points at it and it was never verified.
    await client.query(
      `DELETE FROM albums a WHERE a.id = $1 AND NOT a.verified
         AND NOT EXISTS (SELECT 1 FROM shelf_entries s WHERE s.album_id = a.id)`,
      [entry.album_id],
    );
    return { ok: true };
  }

  return {
    VIEWS, listView, archivedEntries, deleteArchived, diary, reorderCollection, lookupByName, setMatchCandidates, rematch,
    rememberLastfmName, playsDetail, playsCandidates, linkPlays, unlinkPlays,
    getEntry, getEntryByAlbum, getAlbum, saveAction, updateEntry, archiveEntry, restoreEntry, recentEntries, shelfStateFor,
    listLog, addLogEntry, updateLogEntry, deleteLogEntry,
  };
}

module.exports = { createShelfStore, PLAYS_JOIN };
