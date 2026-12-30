// Years (D3): an album shows a year only once a source confirms it.
// The matched Wikipedia article's infobox date wins (the album page shows that
// date too, so the two always agree); MusicBrainz's first release date fills
// in when there's no article date. MusicBrainz's date counts promos and early
// regional pressings, so it runs early (Unity: 1965 there, 1966 in fact).
// Wikidata's date is the last resort, counted as Wikipedia's (its sister site).
// Deezer's date is often a reissue's, so it's kept in albums.deezer_year and
// never shown.
//
// Years are set as sources arrive (a MusicBrainz pick, enrichment, a writeups
// run). Once a day, Collection albums and albums on rec cards still showing
// that have no confirmed year get another MusicBrainz lookup, since lookups
// often fail while MusicBrainz is busy. A lookup that finds nothing waits 30
// days (MusicBrainz takes one request a second, and album pages share that
// queue); a failed one is tried the next night. Unverified albums wait for a
// person to pick their match.
const musicbrainz = require('./musicbrainz');
const { enrichAlbum } = require('./resolver');

const FIRST_RUN_MS = 10 * 60 * 1000; // after the writeups, Spotify and mood sweeps have started
const EVERY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000; // one background check per album in this long
const RECHECK_DAYS = 30; // after a lookup that found nothing

// The year at the start of an ISO date ("1991-11-04", "1991-11", "1991"), or null.
function yearOf(date) {
  const match = /^([12]\d{3})(?!\d)/.exec(String(date ?? ''));
  return match ? Number(match[1]) : null;
}

// { year, source } from the two stored dates; nulls when neither has a year.
function confirmedYear({ musicbrainzDate = null, wikipediaDate = null, wikidataDate = null } = {}) {
  const fromWikipedia = yearOf(wikipediaDate);
  if (fromWikipedia) return { year: fromWikipedia, source: 'wikipedia' };
  const fromMusicbrainz = yearOf(musicbrainzDate);
  if (fromMusicbrainz) return { year: fromMusicbrainz, source: 'musicbrainz' };
  const fromWikidata = yearOf(wikidataDate);
  if (fromWikidata) return { year: fromWikidata, source: 'wikipedia' };
  return { year: null, source: null };
}

// A Wikipedia year replaces anything; a MusicBrainz year never replaces a Wikipedia one.
async function setYear(db, albumId, year, source) {
  await db.query(
    `UPDATE albums SET year = $2, year_source = $3, updated_at = now()
      WHERE id = $1
        AND ($3 = 'wikipedia' OR year_source IS DISTINCT FROM 'wikipedia')
        AND (year IS DISTINCT FROM $2::smallint OR year_source IS DISTINCT FROM $3)`,
    [albumId, year, source],
  );
}

// Sets the album's year from what its writeups stored, if they have one.
async function applyStoredYear(db, albumId) {
  const { rows } = await db.query(
    `SELECT source, facts FROM album_writeups
      WHERE album_id = $1 AND status <> 'error' AND source IN ('musicbrainz', 'wikipedia')`,
    [albumId],
  );
  const facts = Object.fromEntries(rows.map(r => [r.source, r.facts || {}]));
  const { year, source } = confirmedYear({
    musicbrainzDate: facts.musicbrainz?.firstReleaseDate,
    wikipediaDate: facts.wikipedia?.record?.released,
    wikidataDate: facts.wikipedia?.released,
  });
  if (year) await setYear(db, albumId, year, source);
  return year;
}

// Collection albums (not archived), then albums on rec cards still showing:
// verified, with no confirmed year, and not found missing in the last $1 days.
const TO_CHECK_SQL = `
  WITH wanted AS (
    SELECT s.album_id AS id, 0 AS rank, s.added_at AS at FROM shelf_entries s WHERE s.archived_at IS NULL
    UNION ALL
    SELECT r.to_album_id, 1, r.created_at FROM recommendations r
     WHERE r.to_album_id IS NOT NULL AND r.cleared_at IS NULL AND r.feedback IN ('pending', 'saved')
  )
  SELECT a.id FROM albums a JOIN wanted w ON w.id = a.id
   WHERE a.verified AND a.year_source IS NULL
     AND (a.year_checked_at IS NULL OR a.year_checked_at < now() - make_interval(days => $1))
   GROUP BY a.id
   ORDER BY min(w.rank), max(w.at) DESC`;

function createAlbumYears({
  db, writeups = null, log = console,
  enrich = enrichAlbum, getReleaseGroup = musicbrainz.getReleaseGroup,
}) {
  const lastCheck = new Map();

  // One album: MusicBrainz again (the linked release group's date, or a fresh
  // search when none is linked), then what the writeups stored. A release
  // group linked for the first time gets its writeups fetched again, since
  // they were stored without it. Nothing found is noted, so the daily check
  // waits before asking again. Returns the confirmed year or null.
  async function check(albumId) {
    const row = (await db.query(
      'SELECT id, musicbrainz_id, verified, year, year_source FROM albums WHERE id = $1', [albumId],
    )).rows[0];
    if (!row || !row.verified) return null;
    if (row.year_source) return row.year;

    if (row.musicbrainz_id) {
      const rg = await getReleaseGroup(row.musicbrainz_id);
      if (rg?.year) await setYear(db, albumId, rg.year, 'musicbrainz');
    } else {
      await enrich(db, albumId);
      const linked = (await db.query('SELECT musicbrainz_id FROM albums WHERE id = $1', [albumId])).rows[0];
      if (linked?.musicbrainz_id && writeups) await writeups.ensure(albumId, { force: true });
    }
    if (await applyStoredYear(db, albumId)) return (await db.query('SELECT year FROM albums WHERE id = $1', [albumId])).rows[0].year;
    const { rows } = await db.query(
      `UPDATE albums SET year_checked_at = CASE WHEN year_source IS NULL THEN now() ELSE year_checked_at END
        WHERE id = $1 RETURNING year`,
      [albumId],
    );
    return rows[0]?.year ?? null;
  }

  // Fire and forget, at most once per album every 10 minutes (rec albums as recs are made).
  function checkInBackground(albumId) {
    const last = lastCheck.get(albumId);
    if (last && Date.now() - last < RETRY_MS) return;
    lastCheck.set(albumId, Date.now());
    check(albumId).catch(error => log.error(`Year for album ${albumId}:`, error.message));
  }

  async function albumsToCheck() {
    const { rows } = await db.query(TO_CHECK_SQL, [RECHECK_DAYS]);
    return rows.map(r => Number(r.id));
  }

  // { checked, confirmed, failed } for this run.
  async function run() {
    const counts = { checked: 0, confirmed: 0, failed: 0 };
    for (const id of await albumsToCheck()) {
      counts.checked++;
      try {
        if (await check(id)) counts.confirmed++;
      } catch (error) {
        counts.failed++;
        log.error(`Year check, album ${id}:`, error.message);
      }
    }
    if (counts.checked) {
      log.log(`Year check: ${counts.checked} albums without a confirmed year, ${counts.confirmed} confirmed${counts.failed ? `, ${counts.failed} failed` : ''}.`);
    }
    return counts;
  }

  function start() {
    const tick = () => run().catch(error => log.error('Year check:', error.message));
    setTimeout(() => {
      tick();
      setInterval(tick, EVERY_MS).unref();
    }, FIRST_RUN_MS).unref();
  }

  return { check, checkInBackground, albumsToCheck, run, start };
}

module.exports = { yearOf, confirmedYear, setYear, applyStoredYear, createAlbumYears, TO_CHECK_SQL };
