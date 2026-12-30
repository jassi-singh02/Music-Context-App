// The whole Collection (every shelf entry that isn't archived) in one response (a few hundred albums), for the
// client to search, filter, group and build shelves from. Styles are the
// genre chain from stored sources (Wikipedia, MusicBrainz, Wikidata, Deezer): never
// Discogs (its terms forbid storing its data) and never Claude.
const { PLAYS_JOIN } = require('./shelf-store');
const { genreChain } = require('./writeups/derive');
const { spotifyUrlFor } = require('./normalize');

const TOP_SHELF_MAX = 20;

const COLLECTION_SELECT = `
  SELECT s.id AS entry_id, s.added_at, s.queued_at, s.top_shelf_position, s.source_type,
         a.id, a.artist, a.title, a.year, a.cover_url, a.country, a.label, a.verified,
         a.spotify_id, a.spotify_match,
         pc.plays, pc.track_count, pc.full_listens,
         r.rating, st.log_count, st.last_logged_on, st.reviewed, st.last_reviewed_on,
         sc.last_played_at, sc.distinct_tracks,
         md.energy, md.valence,
         w.genres AS wikipedia_genres, m.genres AS musicbrainz_genres, w.facts->'otherGenres' AS other_genres,
         COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'taggedAt', x.created_at) ORDER BY lower(t.name), t.id)
                   FROM album_tags x JOIN tags t ON t.id = x.tag_id WHERE x.album_id = a.id), '[]') AS tags
  FROM shelf_entries s
  JOIN albums a ON a.id = s.album_id
  ${PLAYS_JOIN}
  LEFT JOIN LATERAL (
    SELECT rating FROM log_entries l
    WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL
    ORDER BY l.listened_on DESC NULLS LAST, l.created_at DESC LIMIT 1
  ) r ON true
  LEFT JOIN LATERAL (
    -- A review is an entry with a note; its date is the listen date, else when it was written.
    SELECT count(*)::int AS log_count,
           max(l.listened_on) AS last_logged_on,
           COALESCE(bool_or(l.note IS NOT NULL), false) AS reviewed,
           max(COALESCE(l.listened_on, l.created_at::date)) FILTER (WHERE l.note IS NOT NULL) AS last_reviewed_on
    FROM log_entries l WHERE l.shelf_entry_id = s.id
  ) st ON true
  LEFT JOIN LATERAL (
    SELECT max(x.played_at) AS last_played_at, count(DISTINCT x.track_key)::int AS distinct_tracks
    FROM scrobbles x
    WHERE (x.artist_key, x.title_key) IN (
      SELECT a.artist_key, a.title_key
      UNION SELECT al.artist_key, al.title_key FROM lastfm_aliases al WHERE al.album_id = a.id)
  ) sc ON true
  LEFT JOIN album_writeups w ON w.album_id = a.id AND w.source = 'wikipedia' AND w.status <> 'error'
  LEFT JOIN album_writeups m ON m.album_id = a.id AND m.source = 'musicbrainz' AND m.status = 'ok'
  -- Scores made for a Spotify album this one no longer points at don't count.
  LEFT JOIN album_moods md ON md.album_id = a.id AND md.status = 'ok' AND md.spotify_id IS NOT DISTINCT FROM a.spotify_id
  WHERE s.archived_at IS NULL`;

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
    styles: genreChain({ wikipedia: row.wikipedia_genres || [], musicbrainz: row.musicbrainz_genres || [], other: row.other_genres || [] }).genres,
    // Mood scores, 0–100 (slice M1), or null when it has none.
    mood: row.energy === null || row.energy === undefined ? null : { energy: row.energy, valence: row.valence },
    plays: row.plays ?? null,
    trackCount,
    fullListens: row.full_listens ?? null,
    lastPlayedAt: row.last_played_at,
    // Distinct track names heard, capped at the track count (renamed tracks
    // and bonus cuts can push the raw count past it).
    distinctTracksPlayed: row.distinct_tracks === null ? null
      : trackCount ? Math.min(row.distinct_tracks, trackCount) : row.distinct_tracks,
    addedAt: row.added_at,
    queuedAt: row.queued_at,
    topShelfPosition: row.top_shelf_position,
    rating: row.rating === null ? null : Number(row.rating),
    logCount: row.log_count ?? 0,
    // Newest dated log entry (YYYY-MM-DD); "Last listened" is the later of
    // this and the last scrobble.
    lastLoggedOn: row.last_logged_on ?? null,
    reviewed: Boolean(row.reviewed),
    lastReviewedOn: row.last_reviewed_on ?? null,
    sourceType: row.source_type,
    verified: row.verified,
    // Exact album link when Spotify has a match, else a search; spotifyMatch
    // is exact | guess | manual | none | null (unchecked).
    spotifyUrl: spotifyUrlFor(row.spotify_id, row.artist, row.title),
    spotifyMatch: row.spotify_match ?? null,
    spotifyId: row.spotify_id ?? null,
    // Personal tags, A–Z: [{ id, name, taggedAt }].
    tags: (row.tags || []).map(t => ({ id: Number(t.id), name: t.name, taggedAt: t.taggedAt })),
  };
}

async function listCollection(db) {
  const [{ rows }, sync, saved] = await Promise.all([
    db.query(`${COLLECTION_SELECT} ORDER BY s.added_at DESC, s.id DESC`),
    db.query('SELECT scrobbles_backfilled_at FROM lastfm_sync WHERE id = 1'),
    db.query('SELECT id, name, filters, sort, style FROM saved_shelves ORDER BY position, id'),
  ]);
  return {
    albums: rows.map(toCollectionAlbum),
    // Your saved shelves, in order (R6e): { id, name, filters, sort }.
    savedShelves: saved.rows.map(s => ({ id: Number(s.id), name: s.name, filters: s.filters, sort: s.sort, style: s.style })),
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
        WHERE album_id = ANY($1::bigint[]) AND archived_at IS NULL`,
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
