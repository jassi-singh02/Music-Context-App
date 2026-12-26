// The Reviews page's stats band (R2). All-time: your ratings (every
// Collection album's current rating, dated or undated, so D2's ratings count)
// and where you and the critics disagree most. For one year: listens logged,
// albums, entries with notes, the highest rated, and entries per month.
const path = require('path');
const { pathToFileURL } = require('url');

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

// An album's rating is its latest rated entry, dated or undated (as ENTRY_SELECT).
const CURRENT_RATINGS = `
  SELECT s.album_id, a.title, a.artist, r.rating::float AS rating
    FROM shelf_entries s
    JOIN albums a ON a.id = s.album_id
    JOIN LATERAL (
      SELECT rating FROM log_entries l
       WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL
       ORDER BY l.listened_on DESC NULLS LAST, l.created_at DESC LIMIT 1
    ) r ON true
   WHERE s.archived_at IS NULL`;

// A dated entry of a Collection album in the year $1 (a 'YYYY-01-01' date).
const IN_YEAR = `
  s.archived_at IS NULL
  AND l.listened_on >= $1::date AND l.listened_on < $1::date + interval '1 year'`;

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
  async function stats({ year }) {
    const start = `${year}-01-01`;
    const { criticAverage } = await loadCritics();
    const [current, critics, numbers, months, highest, line] = await Promise.all([
      db.query(CURRENT_RATINGS),
      db.query(
        `SELECT c.album_id, c.title, c.artist, c.rating, w.ratings
           FROM (${CURRENT_RATINGS}) c
           JOIN album_writeups w ON w.album_id = c.album_id AND w.source = 'wikipedia' AND w.status = 'ok'
          WHERE jsonb_array_length(w.ratings) > 0`,
      ),
      db.query(
        `SELECT count(*)::int AS listens, count(DISTINCT s.album_id)::int AS albums, count(l.note)::int AS with_notes
           FROM log_entries l JOIN shelf_entries s ON s.id = l.shelf_entry_id
          WHERE ${IN_YEAR}`,
        [start],
      ),
      db.query(
        `SELECT extract(month FROM l.listened_on)::int AS month, count(*)::int AS n
           FROM log_entries l JOIN shelf_entries s ON s.id = l.shelf_entry_id
          WHERE ${IN_YEAR}
          GROUP BY 1`,
        [start],
      ),
      db.query(
        `SELECT s.album_id, a.title, a.artist, l.rating::float AS rating
           FROM log_entries l JOIN shelf_entries s ON s.id = l.shelf_entry_id JOIN albums a ON a.id = s.album_id
          WHERE ${IN_YEAR} AND l.rating IS NOT NULL
          ORDER BY l.rating DESC, l.listened_on DESC, l.created_at DESC
          LIMIT 1`,
        [start],
      ),
      ratePass ? ratePass.next({ limit: 0 }) : null,
    ]);

    const perMonth = Array.from({ length: 12 }, () => 0);
    for (const row of months.rows) perMonth[row.month - 1] = row.n;
    const top = highest.rows[0];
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
      year: {
        year,
        listens: numbers.rows[0].listens,
        albums: numbers.rows[0].albums,
        withNotes: numbers.rows[0].with_notes,
        highest: top ? { albumId: Number(top.album_id), title: top.title, artist: top.artist, rating: top.rating } : null,
        months: perMonth,
      },
      versusCritics: versus(versusRows),
    };
  }

  return { stats };
}

module.exports = { createReviewStats, summarize, versus, VERSUS_MIN_GAP };
