// Database access for the shelf: entries, their albums, and log entries.
const { applyEntryPatch, newEntryState } = require('./shelf-rules');
const { spotifySearchUrl, stripEdition, toKey } = require('./normalize');

const ENTRY_SELECT = `
  SELECT s.*, a.artist, a.title, a.year, a.cover_url, a.country, a.verified, a.deezer_id,
         a.musicbrainz_id, a.performers, a.tracklist,
         r.rating AS current_rating
  FROM shelf_entries s
  JOIN albums a ON a.id = s.album_id
  LEFT JOIN LATERAL (
    SELECT rating FROM log_entries l
    WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL
    ORDER BY l.listened_on DESC, l.created_at DESC LIMIT 1
  ) r ON true`;

function toEntry(row, { withTracklist = false } = {}) {
  return {
    id: Number(row.id),
    status: row.status,
    favorite: row.favorite,
    favoritePosition: row.favorite_position,
    deepDive: row.deep_dive,
    matchCandidates: row.match_candidates || null,
    sourceType: row.source_type,
    sourceDetail: row.source_detail,
    captureNote: row.capture_note,
    addedAt: row.added_at,
    doneAt: row.done_at,
    archivedAt: row.archived_at,
    currentRating: row.current_rating === null ? null : Number(row.current_rating),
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

async function nextFavoritePosition(client) {
  const { rows } = await client.query(
    'SELECT COALESCE(MAX(favorite_position), 0) + 1 AS next FROM shelf_entries WHERE favorite AND archived_at IS NULL',
  );
  return rows[0].next;
}

function createShelfStore(db) {
  async function getEntry(id, client = db) {
    const { rows } = await client.query(`${ENTRY_SELECT} WHERE s.id = $1`, [id]);
    return rows[0] ? toEntry(rows[0], { withTracklist: true }) : null;
  }

  // Creates the shelf entry for an album, or returns the existing one untouched.
  async function addToShelf(client, albumId, actions) {
    const existing = (await client.query('SELECT id FROM shelf_entries WHERE album_id = $1', [albumId])).rows[0];
    if (existing) return { id: Number(existing.id), created: false };

    const state = newEntryState(actions, { nextFavoritePosition: await nextFavoritePosition(client) });
    const { rows } = await client.query(
      `INSERT INTO shelf_entries (album_id, status, favorite, favorite_position, deep_dive, source_type, done_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [albumId, state.status, state.favorite, state.favoritePosition, state.deepDive, state.sourceType, state.doneAt],
    );
    return { id: Number(rows[0].id), created: true };
  }

  async function updateEntry(id, patch) {
    return db.transaction(async client => {
      const row = (await client.query('SELECT * FROM shelf_entries WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!row) return null;
      const current = {
        status: row.status,
        favorite: row.favorite,
        favoritePosition: row.favorite_position,
        deepDive: row.deep_dive,
        sourceType: row.source_type,
        sourceDetail: row.source_detail,
        captureNote: row.capture_note,
        doneAt: row.done_at,
      };
      const next = applyEntryPatch(current, patch, {
        nextFavoritePosition: patch.favorite && !row.favorite ? await nextFavoritePosition(client) : undefined,
      });
      await client.query(
        `UPDATE shelf_entries SET status = $2, favorite = $3, favorite_position = $4, deep_dive = $5,
           source_type = $6, source_detail = $7, capture_note = $8, done_at = $9, updated_at = now()
         WHERE id = $1`,
        [id, next.status, next.favorite, next.favoritePosition, next.deepDive,
          next.sourceType, next.sourceDetail, next.captureNote, next.doneAt],
      );
      return getEntry(id, client);
    });
  }

  async function archiveEntry(id) {
    await db.query(
      `UPDATE shelf_entries SET archived_at = now(), favorite_position = NULL, updated_at = now()
       WHERE id = $1 AND archived_at IS NULL`,
      [id],
    );
    return getEntry(id);
  }

  async function restoreEntry(id) {
    return db.transaction(async client => {
      const position = await nextFavoritePosition(client);
      await client.query(
        `UPDATE shelf_entries SET archived_at = NULL,
           favorite_position = CASE WHEN favorite THEN $2::integer ELSE NULL END, updated_at = now()
         WHERE id = $1 AND archived_at IS NOT NULL`,
        [id, position],
      );
      return getEntry(id, client);
    });
  }

  async function recentEntries(limit = 12) {
    const { rows } = await db.query(
      `${ENTRY_SELECT} WHERE s.archived_at IS NULL ORDER BY s.added_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map(row => toEntry(row));
  }

  // Shelf state for search candidates, keyed by "deezer:<id>" / "musicbrainz:<id>".
  async function shelfStateFor(candidates) {
    const deezerIds = candidates.filter(c => c.source === 'deezer').map(c => c.id);
    const mbids = candidates.filter(c => c.source === 'musicbrainz').map(c => c.id);
    if (deezerIds.length === 0 && mbids.length === 0) return {};
    const { rows } = await db.query(
      `SELECT a.deezer_id, a.musicbrainz_id, s.id, s.status, s.favorite, s.deep_dive, s.archived_at
       FROM albums a JOIN shelf_entries s ON s.album_id = a.id
       WHERE a.deezer_id = ANY($1::bigint[]) OR a.musicbrainz_id = ANY($2::uuid[])`,
      [deezerIds, mbids],
    );
    const state = {};
    for (const row of rows) {
      const value = {
        entryId: Number(row.id), status: row.status, favorite: row.favorite,
        deepDive: row.deep_dive, archived: row.archived_at !== null,
      };
      if (row.deezer_id) state[`deezer:${row.deezer_id}`] = value;
      if (row.musicbrainz_id) state[`musicbrainz:${row.musicbrainz_id}`] = value;
    }
    return state;
  }

  async function listLog(entryId) {
    const { rows } = await db.query(
      `SELECT * FROM log_entries WHERE shelf_entry_id = $1 ORDER BY listened_on DESC, created_at DESC`,
      [entryId],
    );
    return rows.map(toLogEntry);
  }

  async function addLogEntry(entryId, { listenedOn, rating = null, note = null }) {
    const { rows } = await db.query(
      `INSERT INTO log_entries (shelf_entry_id, listened_on, rating, note)
       SELECT $1, COALESCE($2::date, CURRENT_DATE), $3, $4 WHERE EXISTS (SELECT 1 FROM shelf_entries WHERE id = $1)
       RETURNING *`,
      [entryId, listenedOn ?? null, rating, note],
    );
    return rows[0] ? toLogEntry(rows[0]) : null;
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

  async function deleteLogEntry(logId) {
    const { rowCount } = await db.query('DELETE FROM log_entries WHERE id = $1', [logId]);
    return rowCount > 0;
  }

  // The Collection tab's lists. Done = heard and not a favorite.
  const VIEWS = {
    favorites: { where: 's.favorite', order: 's.favorite_position ASC NULLS LAST, s.added_at' },
    to_listen: { where: "s.status = 'to_listen'", order: 's.added_at DESC' },
    deep_dive: { where: 's.deep_dive', order: 's.added_at DESC' },
    done: { where: "s.status = 'done' AND NOT s.favorite", order: 's.done_at DESC NULLS LAST, s.added_at DESC' },
  };

  async function listView(view, { limit = 50, offset = 0 } = {}) {
    const spec = VIEWS[view];
    if (!spec) throw new Error(`Unknown view: ${view}`);
    const where = `s.archived_at IS NULL AND ${spec.where}`;
    const [rows, count] = await Promise.all([
      db.query(`${ENTRY_SELECT} WHERE ${where} ORDER BY ${spec.order} LIMIT $1 OFFSET $2`, [limit, offset]),
      db.query(`SELECT count(*)::int AS n FROM shelf_entries s WHERE ${where}`),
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
      `DELETE FROM albums WHERE id = (SELECT album_id FROM shelf_entries WHERE id = $1 AND archived_at IS NOT NULL)`,
      [id],
    );
    return rowCount > 0;
  }

  // The Diary: every log entry on a non-archived album, newest first.
  async function diary({ limit = 100, offset = 0 } = {}) {
    const [rows, count] = await Promise.all([
      db.query(
        `SELECT l.*, s.id AS entry_id, s.favorite, a.artist, a.title, a.year, a.cover_url
         FROM log_entries l
         JOIN shelf_entries s ON s.id = l.shelf_entry_id
         JOIN albums a ON a.id = s.album_id
         WHERE s.archived_at IS NULL
         ORDER BY l.listened_on DESC, l.created_at DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      db.query(
        `SELECT count(*)::int AS n FROM log_entries l JOIN shelf_entries s ON s.id = l.shelf_entry_id
         WHERE s.archived_at IS NULL`,
      ),
    ]);
    return {
      entries: rows.rows.map(row => ({
        ...toLogEntry(row),
        entryId: Number(row.entry_id),
        favorite: row.favorite,
        album: { artist: row.artist, title: row.title, year: row.year, coverUrl: row.cover_url },
      })),
      total: count.rows[0].n,
    };
  }

  async function collection() {
    const [favorites, toListen, deepDive, done] = await Promise.all([
      listView('favorites', { limit: 20 }),
      listView('to_listen', { limit: 30 }),
      listView('deep_dive', { limit: 30 }),
      listView('done', { limit: 30 }),
    ]);
    return { favorites, toListen, deepDive, done };
  }

  // Sets favorites to the given order (1..n). Ids must be exactly the current
  // non-archived favorites, so a stale page can't scramble the order.
  async function reorderFavorites(ids) {
    return db.transaction(async client => {
      const { rows } = await client.query(
        'SELECT id FROM shelf_entries WHERE favorite AND archived_at IS NULL FOR UPDATE',
      );
      const current = new Set(rows.map(r => Number(r.id)));
      if (ids.length !== current.size || !ids.every(id => current.has(id)) || new Set(ids).size !== ids.length) {
        return false;
      }
      await client.query(
        `UPDATE shelf_entries s SET favorite_position = o.position, updated_at = now()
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
      `SELECT a.artist_key || '::' || a.title_key AS key, s.id, s.status, s.favorite, s.deep_dive, s.archived_at
       FROM albums a JOIN shelf_entries s ON s.album_id = a.id
       WHERE a.artist_key || '::' || a.title_key = ANY($1::text[])`,
      [keys],
    );
    const byKey = new Map(rows.map(r => [r.key, {
      id: Number(r.id), status: r.status, favorite: r.favorite, deepDive: r.deep_dive, archived: r.archived_at !== null,
    }]));
    return keys.map(key => byKey.get(key) || null);
  }

  async function setMatchCandidates(client, entryId, candidates) {
    await client.query('UPDATE shelf_entries SET match_candidates = $2 WHERE id = $1', [entryId, JSON.stringify(candidates)]);
  }

  // Points an entry at a different (resolved) album: fixing an unverified match.
  // Returns { entry } or { conflictEntryId } if that album is already on the shelf.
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
    listView, collection, archivedEntries, deleteArchived, diary, reorderFavorites, lookupByName, setMatchCandidates, rematch,
    getEntry, addToShelf, updateEntry, archiveEntry, restoreEntry, recentEntries, shelfStateFor,
    listLog, addLogEntry, updateLogEntry, deleteLogEntry,
  };
}

module.exports = { createShelfStore };
