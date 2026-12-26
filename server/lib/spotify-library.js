// Collect → your Spotify library (Phase 3, S3). One-way: removing an album
// from the Collection leaves it saved in Spotify; undoing a Collect unsaves it.
// Only exact and manual matches are saved; a guess waits until it's confirmed
// or fixed, and an album matched later is saved when its match lands.
//
// spotify_library holds what the console means to have saved (want) and what
// it has saved; reconcile() makes Spotify agree, 40 albums per request.
const LIBRARY_MAX = 40;
const BATCH = 200;

const uri = id => `spotify:album:${id}`;
// Spotify refused the request itself (not a pause, a lost login or an outage):
// retrying every sync wouldn't help, so the rows are marked instead.
const refused = error => error.status >= 400 && error.status < 500 && error.status !== 401 && error.status !== 429;

function createSpotifyLibrary({ db, user, onChange = () => {} }) {
  // After a Collect. Ignored while Spotify isn't connected: connecting later
  // doesn't save what you collected before (that's the backfill's job).
  async function want(albumId) {
    if (!(await user.isConnected())) return;
    await db.query(
      `INSERT INTO spotify_library (album_id) VALUES ($1)
       ON CONFLICT (album_id) DO UPDATE SET want = true, error = NULL, updated_at = now()`,
      [albumId],
    );
    onChange();
  }

  // After a Collect is undone: unsaved, unless the album is still collected
  // some other way (in the Collection and not just queued).
  async function unwant(albumId) {
    const { rowCount } = await db.query(
      `UPDATE spotify_library SET want = false, updated_at = now()
        WHERE album_id = $1 AND want
          AND NOT EXISTS (SELECT 1 FROM shelf_entries s
                           WHERE s.album_id = $1 AND s.archived_at IS NULL AND s.queued_at IS NULL)`,
      [albumId],
    );
    if (rowCount) onChange();
  }

  // "Save my Collection to Spotify": every collected album (not just queued).
  // Returns { albums, ready }: how many were added, and how many have an exact
  // or manual match to save now.
  async function backfill() {
    const { rows } = await db.query(
      `WITH added AS (
         INSERT INTO spotify_library (album_id)
         SELECT s.album_id FROM shelf_entries s WHERE s.archived_at IS NULL AND s.queued_at IS NULL
         ON CONFLICT (album_id) DO UPDATE SET want = true, error = NULL, updated_at = now()
         RETURNING album_id
       )
       SELECT count(*)::int AS albums,
              count(*) FILTER (WHERE a.spotify_id IS NOT NULL AND a.spotify_match IN ('exact', 'manual'))::int AS ready
         FROM added JOIN albums a ON a.id = added.album_id`,
    );
    await db.query('UPDATE spotify_account SET backfilled_at = now(), updated_at = now() WHERE id = 1');
    onChange();
    return rows[0];
  }

  async function markFailed(chunk, error) {
    await db.query('UPDATE spotify_library SET error = $2, updated_at = now() WHERE album_id = ANY($1::bigint[])',
      [chunk.map(r => r.album_id), String(error.message).slice(0, 300)]);
  }

  // Saves and unsaves until Spotify agrees with the table. Throws on a pause
  // or a lost login (the caller stops there); other failures are noted per row.
  async function reconcile() {
    if (!(await user.isConnected())) return { saved: 0, removed: 0 };
    let saved = 0;
    let removed = 0;

    const toSave = (await db.query(
      `SELECT l.album_id, a.spotify_id FROM spotify_library l JOIN albums a ON a.id = l.album_id
        WHERE l.want AND l.saved_at IS NULL AND l.error IS NULL
          AND a.spotify_id IS NOT NULL AND a.spotify_match IN ('exact', 'manual')
        ORDER BY l.updated_at LIMIT $1`,
      [BATCH],
    )).rows;
    for (let i = 0; i < toSave.length; i += LIBRARY_MAX) {
      const chunk = toSave.slice(i, i + LIBRARY_MAX);
      try {
        await user.api('PUT', '/me/library', { params: { uris: chunk.map(r => uri(r.spotify_id)).join(',') } });
      } catch (error) {
        if (!refused(error)) throw error;
        await markFailed(chunk, error);
        continue;
      }
      await db.query(
        `UPDATE spotify_library l SET saved_spotify_id = a.spotify_id, saved_at = now(), updated_at = now()
           FROM albums a WHERE a.id = l.album_id AND l.album_id = ANY($1::bigint[])`,
        [chunk.map(r => r.album_id)],
      );
      saved += chunk.length;
    }

    const toRemove = (await db.query(
      `SELECT album_id, saved_spotify_id FROM spotify_library
        WHERE NOT want AND saved_at IS NOT NULL AND error IS NULL ORDER BY updated_at LIMIT $1`,
      [BATCH],
    )).rows;
    for (let i = 0; i < toRemove.length; i += LIBRARY_MAX) {
      const chunk = toRemove.slice(i, i + LIBRARY_MAX);
      try {
        await user.api('DELETE', '/me/library', { params: { uris: chunk.map(r => uri(r.saved_spotify_id)).join(',') } });
      } catch (error) {
        if (!refused(error)) throw error;
        await markFailed(chunk, error);
        continue;
      }
      await db.query('DELETE FROM spotify_library WHERE album_id = ANY($1::bigint[])', [chunk.map(r => r.album_id)]);
      removed += chunk.length;
    }
    // Undone before it was ever saved: nothing to tell Spotify.
    await db.query('DELETE FROM spotify_library WHERE NOT want AND saved_at IS NULL');
    return { saved, removed };
  }

  // { saved, waiting }: saved by the console; collected but waiting for an
  // exact match (or for the next sync).
  async function counts() {
    const { rows } = await db.query(
      `SELECT count(*) FILTER (WHERE want AND saved_at IS NOT NULL)::int AS saved,
              count(*) FILTER (WHERE want AND saved_at IS NULL)::int AS waiting
         FROM spotify_library`,
    );
    return rows[0];
  }

  return { want, unwant, backfill, reconcile, counts };
}

module.exports = { createSpotifyLibrary, LIBRARY_MAX };
