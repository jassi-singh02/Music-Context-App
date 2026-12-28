// The Reviews page's stats band: the all-time parts. Your ratings (every
// Collection album's current rating, dated or undated, so D2's ratings count),
// how many are still unrated, and where you and the critics disagree most.
// The page counts listens, months and the rest itself (R3).
const path = require('path');
const { pathToFileURL } = require('url');
const { CURRENT_RATING } = require('./log-rules');

const CRITICS_URL = pathToFileURL(path.join(__dirname, '..', '..', 'shared', 'critics.mjs')).href;
let criticsPromise = null;
// The shared module is ES; CommonJS loads it with import(), once.
function loadCritics() {
  if (!criticsPromise) criticsPromise = import(CRITICS_URL);
  return criticsPromise;
}

// Only gaps this big count as a disagreement.
const VERSUS_MIN_GAP = 1;
const VERSUS_TOP = 3;

// Each Collection album's current rating (log-rules).
const CURRENT_RATINGS = `
  SELECT s.album_id, a.title, a.artist, r.rating::float AS rating
    FROM shelf_entries s
    JOIN albums a ON a.id = s.album_id
    JOIN LATERAL (${CURRENT_RATING}
    ) r ON true
   WHERE s.archived_at IS NULL`;

// ratings: numbers 0.5–10 in halves. { counts: 20 counts, 0.5 first, ratedCount, average, median }.
function summarize(ratings) {
  const counts = Array.from({ length: 20 }, () => 0);
  for (const r of ratings) counts[Math.round(r * 2) - 1] += 1;
  const sorted = [...ratings].sort((a, b) => a - b);
  const n = sorted.length;
  const median = n === 0 ? null : n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const average = n === 0 ? null : Math.round((sorted.reduce((a, b) => a + b, 0) / n) * 10) / 10;
  return { counts, ratedCount: n, average, median };
}

// rows: [{ albumId, title, artist, yours, critics }]. The biggest gaps each
// way, at least VERSUS_MIN_GAP apart: { higher: you rate it above the
// critics, lower: below }.
function versus(rows) {
  const gaps = rows
    .map(r => ({ ...r, gap: r.yours - r.critics }))
    .filter(r => Math.abs(r.gap) >= VERSUS_MIN_GAP);
  const pick = list => list.slice(0, VERSUS_TOP).map(({ gap, ...r }) => r);
  return {
    higher: pick(gaps.filter(r => r.gap > 0).sort((a, b) => b.gap - a.gap)),
    lower: pick(gaps.filter(r => r.gap < 0).sort((a, b) => a.gap - b.gap)),
  };
}

function createReviewStats({ db, ratePass }) {
  async function stats() {
    const { criticAverage } = await loadCritics();
    const [current, critics, line] = await Promise.all([
      db.query(CURRENT_RATINGS),
      db.query(
        `SELECT c.album_id, c.title, c.artist, c.rating, w.ratings
           FROM (${CURRENT_RATINGS}) c
           JOIN album_writeups w ON w.album_id = c.album_id AND w.source = 'wikipedia' AND w.status = 'ok'
          WHERE jsonb_array_length(w.ratings) > 0`,
      ),
      ratePass ? ratePass.next({ limit: 0 }) : null,
    ]);

    const versusRows = critics.rows
      .map(row => ({ row, avg: criticAverage(row.ratings) }))
      .filter(x => x.avg)
      .map(({ row, avg }) => ({
        albumId: Number(row.album_id),
        title: row.title,
        artist: row.artist,
        yours: row.rating,
        critics: Math.round(avg.average * 10) / 10,
      }));

    return {
      ratings: summarize(current.rows.map(r => r.rating)),
      unrated: line ? line.toGo + line.skipped : null,
      versusCritics: versus(versusRows),
    };
  }

  return { stats };
}

module.exports = { createReviewStats, summarize, versus, VERSUS_MIN_GAP };
