// Saved recommendations, from demo/recs.json: real answers from Claude, stored
// ahead of time so the demo never calls it. Each album has one or two sets, and
// so does the weekly inbox. A copy shows the first set from the start; asking
// for new ones shows the next, until there are none left.
//
// recs.json: { albums: { [mbid]: [set, …] }, inbox: [{ throughLine, from: [names], recs: set }, …] }
// set: [{ artist, title, reason, mbid?, year? }]
const { stripEdition, toKey } = require('../lib/normalize');

const DAY_MS = 24 * 60 * 60 * 1000;
const dateOnly = ms => new Date(ms).toISOString().slice(0, 10);

function createExamples({ recs, addAlbum }) {
  // The recommended album's row, made if it's new and MusicBrainz knows it; null otherwise.
  async function albumFor(client, rec) {
    const { rows } = await client.query(
      `SELECT id FROM albums WHERE musicbrainz_id = $1 OR (artist_key = $2 AND title_key = $3)
        ORDER BY musicbrainz_id = $1 DESC NULLS LAST LIMIT 1`,
      [rec.mbid ?? null, toKey(rec.artist), toKey(stripEdition(rec.title))]);
    if (rows[0]) return rows[0].id;
    return rec.mbid ? addAlbum(client, rec) : null;
  }

  async function store(client, { fromAlbumId = null, batchId = null }, set) {
    for (const [position, rec] of set.entries()) {
      await client.query(
        `INSERT INTO recommendations (from_album_id, inbox_batch_id, to_album_id, artist, title, artist_key, title_key,
                                      rec_source, reason, rank_weight, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'claude', $8, 1, $9)`,
        [fromAlbumId, batchId, await albumFor(client, rec), rec.artist, rec.title, toKey(rec.artist), toKey(stripEdition(rec.title)),
          rec.reason, position],
      );
    }
  }

  // Claims the next unshown set for a key, or null when all have been shown.
  async function next(client, key, sets) {
    const { rows } = await client.query(
      `INSERT INTO demo_sets (key, shown) SELECT $1, 1 WHERE $2 > 0
       ON CONFLICT (key) DO UPDATE SET shown = demo_sets.shown + 1 WHERE demo_sets.shown < $2 RETURNING shown`,
      [key, sets.length]);
    return rows[0] ? sets[rows[0].shown - 1] : null;
  }

  // Shows an album's next set in place of the unanswered cards. False when there's none left.
  async function showForAlbum(db, albumId) {
    return db.transaction(async client => {
      const mbid = (await client.query('SELECT musicbrainz_id FROM albums WHERE id = $1', [albumId])).rows[0]?.musicbrainz_id;
      const set = await next(client, `album:${mbid}`, recs.albums[mbid] ?? []);
      if (!set) return false;
      await client.query(
        `UPDATE recommendations SET cleared_at = now() WHERE from_album_id = $1 AND cleared_at IS NULL`, [albumId]);
      await store(client, { fromAlbumId: albumId }, set);
      await client.query(
        `INSERT INTO rec_runs (album_id, candidates, kept) VALUES ($1, $2, $2)
         ON CONFLICT (album_id) DO UPDATE SET generated_at = now(), candidates = EXCLUDED.candidates, kept = EXCLUDED.kept`,
        [albumId, set.length]);
      return true;
    });
  }

  // Adds the inbox's next batch. False when there's none left.
  async function showInInbox(db, now = Date.now()) {
    return db.transaction(async client => {
      const batch = await next(client, 'inbox', recs.inbox);
      if (!batch) return false;
      const { rows } = await client.query(
        `INSERT INTO inbox_batches (week_start, week_end, through_line, seed, candidates, kept, created_at)
         VALUES ($1, $2, $3, $4, $5, $5, $6) RETURNING id`,
        [dateOnly(now - 6 * DAY_MS), dateOnly(now), batch.throughLine, JSON.stringify({ topAlbums: batch.from }), batch.recs.length, new Date(now)]);
      await store(client, { batchId: rows[0].id }, batch.recs);
      return true;
    });
  }

  // For the master: every album's first set, and one batch from two days ago.
  async function addFirstSets(db, now) {
    const { rows } = await db.query('SELECT id FROM albums WHERE musicbrainz_id = ANY($1::uuid[])', [Object.keys(recs.albums)]);
    for (const { id } of rows) await showForAlbum(db, id);
    await showInInbox(db, now - 2 * DAY_MS);
  }

  return { showForAlbum, showInInbox, addFirstSets };
}

module.exports = { createExamples };
