// Mood scores for the Collection's albums (slice M1): energy, valence and the
// rest, averaged over an album's tracks. Looked up when an album's Spotify
// match is made or it's added, and by a daily sweep.
//
// Only albums whose Spotify id is certain (exact, or picked by you) are
// scored: a guess could score the wrong record. No score beats a wrong one.
const RECHECK_DAYS = 30;
const SWEEP_FIRST_MS = 5 * 60 * 1000;
const SWEEP_EVERY_MS = 24 * 60 * 60 * 1000;
const SWEEP_GAP_MS = 1000; // an album is 3 requests or so
const MAX_FAILS_IN_A_ROW = 5; // the service is down: stop until tomorrow
const MIN_SHARE = 0.5; // of the album's tracks measured, or it isn't scored
const FEATURES = ['energy', 'valence', 'danceability', 'acousticness', 'instrumentalness'];

const isShare = v => typeof v === 'number' && v >= 0 && v <= 1;

// { total, tracks } from ReccoBeats → { energy, …, measured, total }, each
// feature 0–100, or null when under half the tracks were measured. A feature
// missing from some tracks is averaged over the rest; energy and valence are
// what makes a track count as measured.
function scoreAlbum(found) {
  if (!found) return null;
  const measured = found.tracks.filter(t => isShare(t.energy) && isShare(t.valence));
  const total = Math.max(found.total || 0, measured.length);
  if (!measured.length || measured.length < total * MIN_SHARE) return null;
  const scores = {};
  for (const feature of FEATURES) {
    const values = measured.map(t => t[feature]).filter(isShare);
    scores[feature] = values.length ? Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 100) : null;
  }
  return { ...scores, measured: measured.length, total };
}

// Whether an album needs scoring now. row: its spotify_id and spotify_match,
// and its album_moods row as status, scored_id, checked_at (null if none).
function needsScore(row, now = Date.now()) {
  if (!row?.spotify_id || !['exact', 'manual'].includes(row.spotify_match)) return false;
  if (!row.status || row.scored_id !== row.spotify_id) return true;
  return row.status === 'none' && now - new Date(row.checked_at).getTime() > RECHECK_DAYS * 24 * 60 * 60 * 1000;
}

const WANTED = `
  SELECT a.id, a.spotify_id, a.spotify_match, m.status, m.spotify_id AS scored_id, m.checked_at
    FROM shelf_entries s
    JOIN albums a ON a.id = s.album_id
    LEFT JOIN album_moods m ON m.album_id = a.id
   WHERE s.archived_at IS NULL`;

// onChange(albumId): an album's scores changed (synced playlists catch up).
function createMoods({ db, reccobeats, sleep = ms => new Promise(r => setTimeout(r, ms)), onChange = () => {} }) {
  const inFlight = new Map();

  async function run(albumId) {
    const { rows } = await db.query(`${WANTED} AND a.id = $1`, [albumId]);
    const row = rows[0];
    if (!needsScore(row)) return;
    const found = await reccobeats.albumFeatures(row.spotify_id);
    const scores = scoreAlbum(found);
    await db.query(
      `INSERT INTO album_moods (album_id, status, source, energy, valence, danceability, acousticness, instrumentalness,
                                tracks_measured, tracks_total, spotify_id, checked_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
       ON CONFLICT (album_id) DO UPDATE SET
         status = EXCLUDED.status, source = EXCLUDED.source, energy = EXCLUDED.energy, valence = EXCLUDED.valence,
         danceability = EXCLUDED.danceability, acousticness = EXCLUDED.acousticness, instrumentalness = EXCLUDED.instrumentalness,
         tracks_measured = EXCLUDED.tracks_measured, tracks_total = EXCLUDED.tracks_total,
         spotify_id = EXCLUDED.spotify_id, checked_at = EXCLUDED.checked_at`,
      [albumId, scores ? 'ok' : 'none', scores ? 'reccobeats' : null, ...FEATURES.map(f => scores?.[f] ?? null),
        scores?.measured ?? found?.tracks.length ?? 0, scores?.total ?? found?.total ?? null, row.spotify_id],
    );
    if (scores || row.status === 'ok') onChange(albumId);
  }

  // Concurrent calls for one album share one run. An error writes nothing, so
  // the next sweep tries again.
  function ensure(albumId) {
    if (inFlight.has(albumId)) return inFlight.get(albumId);
    const promise = run(albumId).finally(() => inFlight.delete(albumId));
    inFlight.set(albumId, promise);
    return promise;
  }

  function ensureInBackground(albumId) {
    ensure(albumId).catch(error => console.error(`Mood for album ${albumId}:`, error.message));
  }

  async function sweep() {
    const { rows } = await db.query(`${WANTED} ORDER BY s.added_at DESC, a.id DESC`);
    const ids = rows.filter(row => needsScore(row)).map(row => Number(row.id));
    if (!ids.length) return;
    let checked = 0;
    let failed = 0;
    let inARow = 0;
    for (const id of ids) {
      checked += 1;
      try {
        await ensure(id);
        inARow = 0;
      } catch (error) {
        failed += 1;
        inARow += 1;
        console.error(`Mood sweep, album ${id}:`, error.message);
        if (error.status === 429 || inARow >= MAX_FAILS_IN_A_ROW) {
          console.log('Mood sweep: ReccoBeats isn’t answering; the rest waits for the next sweep.');
          break;
        }
      }
      await sleep(SWEEP_GAP_MS);
    }
    const { rows: [n] } = await db.query(
      `SELECT count(*)::int AS albums, count(*) FILTER (WHERE m.status = 'ok')::int AS scored
         FROM shelf_entries s LEFT JOIN album_moods m ON m.album_id = s.album_id WHERE s.archived_at IS NULL`,
    );
    const left = ids.length - checked;
    console.log(`Mood sweep: ${checked} albums checked${left ? ` (${left} left for later)` : ''}${failed ? `, ${failed} failed` : ''}. Collection: ${n.scored} of ${n.albums} scored.`);
  }

  function start() {
    const go = () => sweep().catch(error => console.error('Mood sweep:', error.message));
    setTimeout(() => {
      go();
      setInterval(go, SWEEP_EVERY_MS).unref();
    }, SWEEP_FIRST_MS).unref();
  }

  return { ensure, ensureInBackground, sweep, start };
}

module.exports = { createMoods, scoreAlbum, needsScore, RECHECK_DAYS };
