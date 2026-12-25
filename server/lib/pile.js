// The Listened pile (round 6): Last.fm albums you've played at least
// `minPlays` times that match no shelf entry (archived included, by the
// album's name or a remembered Last.fm spelling) and no dismissal. One row
// per normalized name, plays summed across spellings; nothing is looked up
// until you Add one (through the normal shelf save, with a Last.fm pick).
const { stripEdition, toKey } = require('./normalize');

// Normalized names in lastfm_library, with the most-played spelling's name
// and the first cover any spelling has.
const PILE_CTE = `
  WITH lib AS (
    SELECT artist_key, title_key, sum(playcount)::int AS plays,
           (array_agg(artist ORDER BY playcount DESC, id))[1] AS artist,
           (array_agg(title ORDER BY playcount DESC, id))[1] AS title,
           (array_agg(image_url ORDER BY playcount DESC, id) FILTER (WHERE image_url IS NOT NULL))[1] AS image_url
      FROM lastfm_library
     GROUP BY artist_key, title_key
  ),
  pile AS (
    SELECT lib.* FROM lib
     WHERE lib.plays >= $1
       AND NOT EXISTS (
         SELECT 1 FROM shelf_entries s JOIN albums a ON a.id = s.album_id
          WHERE a.artist_key = lib.artist_key AND a.title_key = lib.title_key)
       AND NOT EXISTS (
         SELECT 1 FROM lastfm_aliases x JOIN shelf_entries s ON s.album_id = x.album_id
          WHERE x.artist_key = lib.artist_key AND x.title_key = lib.title_key)
       AND NOT EXISTS (
         SELECT 1 FROM pile_dismissals d
          WHERE d.artist_key = lib.artist_key AND d.title_key = lib.title_key)
  )`;

const toDismissal = row => ({
  id: Number(row.id),
  artist: row.artist,
  title: row.title,
  dismissedAt: row.dismissed_at,
});

function createPile({ db, minPlays }) {
  // Most played first. { items, total, minPlays, syncedAt }
  async function list({ limit = 50, offset = 0 } = {}) {
    const [rows, count, sync] = await Promise.all([
      db.query(
        `${PILE_CTE}
         SELECT artist, title, plays, image_url FROM pile
         ORDER BY plays DESC, artist_key, title_key
         LIMIT $2 OFFSET $3`,
        [minPlays, limit, offset],
      ),
      db.query(`${PILE_CTE} SELECT count(*)::int AS n FROM pile`, [minPlays]),
      db.query('SELECT finished_at FROM lastfm_sync WHERE id = 1'),
    ]);
    return {
      items: rows.rows.map(r => ({ artist: r.artist, title: r.title, plays: r.plays, imageUrl: r.image_url })),
      total: count.rows[0].n,
      minPlays,
      syncedAt: sync.rows[0]?.finished_at ?? null,
    };
  }

  async function count() {
    const { rows } = await db.query(`${PILE_CTE} SELECT count(*)::int AS n FROM pile`, [minPlays]);
    return rows[0].n;
  }

  // Keeps a name out of the pile (and out of recs). Returns the dismissal;
  // dismissing a name twice returns the existing one.
  async function dismiss(artist, title) {
    const { rows } = await db.query(
      `INSERT INTO pile_dismissals (artist_key, title_key, artist, title)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (artist_key, title_key) DO UPDATE SET artist_key = EXCLUDED.artist_key
       RETURNING id, artist, title, dismissed_at`,
      [toKey(artist), toKey(stripEdition(title)), artist, title],
    );
    return toDismissal(rows[0]);
  }

  // Back into the pile (if it still qualifies). False if there was none.
  async function restore(id) {
    const { rowCount } = await db.query('DELETE FROM pile_dismissals WHERE id = $1', [id]);
    return rowCount > 0;
  }

  async function dismissed({ limit = 100, offset = 0 } = {}) {
    const [rows, total] = await Promise.all([
      db.query(
        'SELECT id, artist, title, dismissed_at FROM pile_dismissals ORDER BY dismissed_at DESC, id DESC LIMIT $1 OFFSET $2',
        [limit, offset],
      ),
      db.query('SELECT count(*)::int AS n FROM pile_dismissals'),
    ]);
    return { items: rows.rows.map(toDismissal), total: total.rows[0].n };
  }

  return { list, count, dismiss, restore, dismissed };
}

module.exports = { createPile, PILE_CTE };
