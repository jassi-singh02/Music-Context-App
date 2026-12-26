// Rate your Collection (D2): a pass through Collection albums with no rating
// that aren't queued, most played first. Skipped albums wait at the back,
// oldest skip first. Saving goes through the normal log entry
// (POST /api/shelf/:id/log); this module only lists the line and keeps skips.
const { PLAYS_JOIN } = require('./shelf-store');
const { trackPlays } = require('./track-plays');

const LINE_SQL = `
  SELECT s.id, s.album_id, s.rate_skipped_at, pc.plays
    FROM shelf_entries s
    JOIN albums a ON a.id = s.album_id
    ${PLAYS_JOIN}
   WHERE s.archived_at IS NULL
     AND s.queued_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM log_entries l WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL)`;

// Your most-played track on the album, or null when no track has a play.
// tracklist: [{ title }], plays: [{ plays }] in the same order. A tie goes to
// the earlier track.
function topTrack(tracklist, plays) {
  let best = null;
  plays.forEach((p, i) => {
    if (p.plays > 0 && (!best || p.plays > best.plays)) best = { title: tracklist[i]?.title ?? null, plays: p.plays };
  });
  return best?.title ? best : null;
}

function createRatePass({ db, shelf, tags }) {
  // The next `limit` cards and how many are left: { items, toGo, skipped }.
  // toGo counts albums not skipped; skipped the ones waiting at the back.
  async function next({ limit = 5 } = {}) {
    const [line, counts] = await Promise.all([
      limit > 0
        ? db.query(`${LINE_SQL} ORDER BY s.rate_skipped_at ASC NULLS FIRST, pc.plays DESC NULLS LAST, s.id LIMIT $1`, [limit])
        : { rows: [] },
      db.query(
        `SELECT count(*) FILTER (WHERE rate_skipped_at IS NULL)::int AS to_go,
                count(*) FILTER (WHERE rate_skipped_at IS NOT NULL)::int AS skipped
           FROM (${LINE_SQL}) line`,
      ),
    ]);
    const items = await Promise.all(line.rows.map(card));
    return { items: items.filter(Boolean), toGo: counts.rows[0].to_go, skipped: counts.rows[0].skipped };
  }

  async function card(row) {
    const [entry, albumTags, album] = await Promise.all([
      shelf.getEntry(Number(row.id)),
      tags.forAlbum(Number(row.album_id)),
      db.query('SELECT id, tracklist FROM albums WHERE id = $1', [row.album_id]).then(r => r.rows[0]),
    ]);
    if (!entry) return null;
    const plays = album ? await trackPlays(db, album) : null;
    return {
      entry,
      tags: albumTags,
      skipped: row.rate_skipped_at !== null,
      topTrack: plays?.ready ? topTrack(album.tracklist, plays.tracks) : null,
    };
  }

  // Skip: to the back of the line. False when the album isn't in the Collection.
  async function skip(entryId) {
    const { rowCount } = await db.query(
      'UPDATE shelf_entries SET rate_skipped_at = now() WHERE id = $1 AND archived_at IS NULL',
      [entryId],
    );
    return rowCount > 0;
  }

  // ← Previous on a skipped card: back where it was in the line.
  async function unskip(entryId) {
    const { rowCount } = await db.query('UPDATE shelf_entries SET rate_skipped_at = NULL WHERE id = $1', [entryId]);
    return rowCount > 0;
  }

  return { next, skip, unskip };
}

module.exports = { createRatePass, topTrack };
