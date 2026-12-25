// Album pages ready before you open them: once a day, albums you started
// hearing in the last 30 days (3+ different tracks, so singles and one-track
// samples are left out) are matched on Deezer if the app doesn't know them yet,
// and their writeups fetched, one at a time. Known ones cost a lookup, and get
// another try at anything that failed (MusicBrainz is often busy). A name with
// no confident match is left for a person to pick on its page, and isn't tried
// again until the server restarts. No model is called.
const NEW_DAYS = 30;
const MIN_TRACKS = 3;
const FIRST_RUN_MS = 5 * 60 * 1000; // after the writeups sweep has started
const EVERY_MS = 24 * 60 * 60 * 1000;

// Albums first scrobbled within $1 days, with $2+ different tracks, not
// dismissed from the Listened pile. Newest first; the most recent spelling of each name.
const NEW_LISTENS_SQL = `
  WITH recent AS (
    SELECT artist_key, title_key,
           (array_agg(artist ORDER BY played_at DESC))[1] AS artist,
           (array_agg(album ORDER BY played_at DESC))[1] AS title,
           min(played_at) AS first_played
      FROM scrobbles
     WHERE played_at > now() - make_interval(days => $1) AND title_key <> ''
     GROUP BY artist_key, title_key
    HAVING count(DISTINCT track_key) >= $2
  )
  SELECT r.artist, r.title FROM recent r
   WHERE NOT EXISTS (SELECT 1 FROM scrobbles s WHERE s.artist_key = r.artist_key AND s.title_key = r.title_key
                       AND s.played_at <= now() - make_interval(days => $1))
     AND NOT EXISTS (SELECT 1 FROM pile_dismissals d WHERE d.artist_key = r.artist_key AND d.title_key = r.title_key)
   ORDER BY r.first_played DESC`;

function createAlbumPrep({ db, albumLookup, writeups, days = NEW_DAYS, minTracks = MIN_TRACKS, log = console }) {
  const unmatched = new Set(); // "artist\ttitle" with no confident match, this process

  async function newListens() {
    const { rows } = await db.query(NEW_LISTENS_SQL, [days, minTracks]);
    return rows.filter(r => !unmatched.has(`${r.artist}\t${r.title}`));
  }

  // { matched, unmatched, failed } for this run (matched: new to the app).
  async function run() {
    const counts = { matched: 0, unmatched: 0, failed: 0 };
    for (const { artist, title } of await newListens()) {
      try {
        const { albumId, fetched } = await albumLookup.resolveName(artist, title);
        if (!albumId) {
          unmatched.add(`${artist}\t${title}`);
          counts.unmatched++;
          continue;
        }
        await writeups.ensure(albumId);
        if (fetched) counts.matched++;
      } catch (error) {
        counts.failed++;
        log.error(`Album prep, ${artist} - ${title}:`, error.message);
      }
    }
    if (counts.matched || counts.unmatched || counts.failed) {
      log.log(`Album prep: ${counts.matched} new albums matched, ${counts.unmatched} without a confident match, ${counts.failed} failed.`);
    }
    return counts;
  }

  function start() {
    const tick = () => run().catch(error => log.error('Album prep:', error.message));
    setTimeout(() => {
      tick();
      setInterval(tick, EVERY_MS).unref();
    }, FIRST_RUN_MS).unref();
  }

  return { newListens, run, start };
}

module.exports = { createAlbumPrep, NEW_LISTENS_SQL };
