// Database access for the shelf: entries, their albums, and log entries.
//
// Model (round 5): an entry can be queued (queued_at), in the collection
// (collection_position) and listened (has log entries), independently.
// An entry in none of the three is archived automatically.
const { applyEntryPatch, shouldAutoArchive } = require('./shelf-rules');
const { spotifySearchUrl, stripEdition, toKey } = require('./normalize');

// Latest rating: newest dated rated entry, else an undated one.
const ENTRY_SELECT = `
  SELECT s.*, a.artist, a.title, a.year, a.cover_url, a.country, a.verified, a.deezer_id,
         a.musicbrainz_id, a.performers, a.tracklist,
         r.rating AS current_rating, st.log_count, st.last_listened_on
  FROM shelf_entries s
  JOIN albums a ON a.id = s.album_id
  LEFT JOIN LATERAL (
    SELECT rating FROM log_entries l
    WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL
    ORDER BY l.listened_on DESC NULLS LAST, l.created_at DESC LIMIT 1
  ) r ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS log_count, max(l.listened_on) AS last_listened_on
    FROM log_entries l WHERE l.shelf_entry_id = s.id
  ) st ON true`;

function toEntry(row, { withTracklist = false } = {}) {
  const logCount = row.log_count ?? 0;
  return {
    id: Number(row.id),
    queued: row.queued_at !== null,
    queuedAt: row.queued_at,
    inCollection: row.collection_position !== null,
    collectionPosition: row.collection_position,
    logCount,
    listened: logCount > 0,
    lastListenedOn: row.last_listened_on,
    // Queue tag. From slice 1e, Last.fm plays count too.
    tag: logCount > 0 ? 'revisit' : 'new',
    matchCandidates: row.match_candidates || null,
    sourceType: row.source_type,
    sourceDetail: row.source_detail,
    captureNote: row.capture_note,
    addedAt: row.added_at,
    archivedAt: row.archived_at,
    currentRating: row.current_rating === null || row.current_rating === undefined ? null : Number(row.current_rating),
    album: {
      id: Number(row.album_id),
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
    },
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
    },
  },
  queue: {
    where: 's.queued_at IS NOT NULL',
    sorts: { newest: 's.queued_at DESC', oldest: 's.queued_at ASC' },
    tags: { new: 'st.log_count = 0', revisit: 'st.log_count > 0' },
  },
  listened: {
    where: 'st.log_count > 0',
    sorts: {
      latest: 'st.last_listened_on DESC NULLS LAST, s.added_at DESC',
      rating: 'r.rating DESC NULLS LAST, st.last_listened_on DESC NULLS LAST',
      logged: 'st.log_count DESC, st.last_listened_on DESC NULLS LAST',
    },
  },
};

function createShelfStore(db) {
  async function getEntry(id, client = db) {
    const { rows } = await client.query(`${ENTRY_SELECT} WHERE s.id = $1`, [id]);
    return rows[0] ? toEntry(rows[0], { withTracklist: true }) : null;
  }

  async function isListened(client, id) {
    const { rows } = await client.query('SELECT EXISTS (SELECT 1 FROM log_entries WHERE shelf_entry_id = $1) AS listened', [id]);
    return rows[0].listened;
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
    if (action.log) await insertLog(client, id, action.log, { keepInQueue: action.keepInQueue || action.queued });
    return { id, created };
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
      `SELECT a.deezer_id, a.musicbrainz_id, s.id, s.queued_at, s.collection_position, s.archived_at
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
        `SELECT l.*, s.id AS entry_id, s.collection_position, a.artist, a.title, a.year, a.cover_url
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
      `SELECT a.artist_key || '::' || a.title_key AS key, s.id, s.queued_at, s.collection_position, s.archived_at
       FROM albums a JOIN shelf_entries s ON s.album_id = a.id
       WHERE a.artist_key || '::' || a.title_key = ANY($1::text[])`,
      [keys],
    );
    const byKey = new Map(rows.map(r => [r.key, toState(r)]));
    return keys.map(key => byKey.get(key) || null);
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
    getEntry, saveAction, updateEntry, archiveEntry, restoreEntry, recentEntries, shelfStateFor,
    listLog, addLogEntry, updateLogEntry, deleteLogEntry,
  };
}

module.exports = { createShelfStore };
