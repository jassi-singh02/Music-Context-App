// The whole Collection in one response (a few hundred albums), for the
// client to search, filter, group and build shelves from. Styles are the
// genre chain from stored sources (Wikipedia, else MusicBrainz): never
// Discogs (its terms forbid storing its data) and never Claude.
const { PLAYS_JOIN } = require('./shelf-store');
const { genreChain } = require('./writeups/derive');

const TOP_SHELF_MAX = 20;

const COLLECTION_SELECT = `
  SELECT s.id AS entry_id, s.added_at, s.top_shelf_position, s.collection_position,
         a.id, a.artist, a.title, a.year, a.cover_url, a.country, a.label, a.verified,
         pc.plays, pc.track_count, pc.full_listens,
         r.rating, st.log_count,
         sc.last_played_at, sc.distinct_tracks,
         w.genres AS wikipedia_genres, m.genres AS musicbrainz_genres
  FROM shelf_entries s
  JOIN albums a ON a.id = s.album_id
  ${PLAYS_JOIN}
  LEFT JOIN LATERAL (
    SELECT rating FROM log_entries l
    WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL
    ORDER BY l.listened_on DESC NULLS LAST, l.created_at DESC LIMIT 1
  ) r ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS log_count FROM log_entries l WHERE l.shelf_entry_id = s.id
  ) st ON true
  LEFT JOIN LATERAL (
    SELECT max(x.played_at) AS last_played_at, count(DISTINCT x.track_key)::int AS distinct_tracks
    FROM scrobbles x
    WHERE (x.artist_key, x.title_key) IN (
      SELECT a.artist_key, a.title_key
      UNION SELECT al.artist_key, al.title_key FROM lastfm_aliases al WHERE al.album_id = a.id)
  ) sc ON true
  LEFT JOIN album_writeups w ON w.album_id = a.id AND w.source = 'wikipedia' AND w.status = 'ok'
  LEFT JOIN album_writeups m ON m.album_id = a.id AND m.source = 'musicbrainz' AND m.status = 'ok'
  WHERE s.collection_position IS NOT NULL AND s.archived_at IS NULL`;

function toCollectionAlbum(row) {
  const trackCount = row.track_count ?? null;
  return {
    id: Number(row.id),
    entryId: Number(row.entry_id),
    title: row.title,
    artist: row.artist,
    coverUrl: row.cover_url,
    year: row.year,
    country: row.country,
    label: row.label,
    styles: genreChain({ wikipedia: row.wikipedia_genres || [], musicbrainz: row.musicbrainz_genres || [] }).genres,
    plays: row.plays ?? null,
    trackCount,
    fullListens: row.full_listens ?? null,
    lastPlayedAt: row.last_played_at,
    // Distinct track names heard, capped at the track count (renamed tracks
    // and bonus cuts can push the raw count past it).
    distinctTracksPlayed: row.distinct_tracks === null ? null
      : trackCount ? Math.min(row.distinct_tracks, trackCount) : row.distinct_tracks,
    addedAt: row.added_at,
    topShelfPosition: row.top_shelf_position,
    rating: row.rating === null ? null : Number(row.rating),
    logCount: row.log_count ?? 0,
    verified: row.verified,
  };
}

async function listCollection(db) {
  const [{ rows }, sync] = await Promise.all([
    db.query(`${COLLECTION_SELECT} ORDER BY s.collection_position`),
    db.query('SELECT scrobbles_backfilled_at FROM lastfm_sync WHERE id = 1'),
  ]);
  return {
    albums: rows.map(toCollectionAlbum),
    // "Last played" and "tracks heard" mean something only once the whole
    // scrobble history is in.
    scrobblesReady: Boolean(sync.rows[0]?.scrobbles_backfilled_at),
  };
}

// Saves the Top shelf: albumIds in order, every one in the Collection.
// Returns false if any isn't.
async function setTopShelf(db, albumIds) {
  return db.transaction(async client => {
    const { rows } = await client.query(
      `SELECT album_id FROM shelf_entries
        WHERE album_id = ANY($1::bigint[]) AND collection_position IS NOT NULL AND archived_at IS NULL`,
      [albumIds],
    );
    if (rows.length !== albumIds.length) return false;
    await client.query('UPDATE shelf_entries SET top_shelf_position = NULL WHERE top_shelf_position IS NOT NULL');
    for (const [position, albumId] of albumIds.entries()) {
      await client.query('UPDATE shelf_entries SET top_shelf_position = $2 WHERE album_id = $1', [albumId, position]);
    }
    return true;
  });
}

module.exports = { listCollection, setTopShelf, toCollectionAlbum, TOP_SHELF_MAX };
