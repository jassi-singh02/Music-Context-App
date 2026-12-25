// One-time: album pages for the Listened pile, ready before you open them.
// Walks the pile (Last.fm albums with --min-plays plays or more that aren't in
// your Collection), most played first. Each album is matched on Deezer and its
// writeups fetched (MusicBrainz, Wikipedia), about 5–12 s an album, since
// MusicBrainz allows one request a second. Nothing goes on the shelf, and no
// model is called. A name with no confident match is skipped (it can still be
// picked on its page).
//
//   npm run backfill-albums -- --dry-run              how many albums, and how many are known already
//   npm run backfill-albums -- --min-plays 20         the run (default 20 plays)
//   npm run backfill-albums -- --limit 20             just the first 20 albums
//   DATABASE_URL=<url> npm run backfill-albums ...    (DATABASE_URL in the shell wins over .env)
//
// Safe to stop and start again: known albums are found by name, and their
// writeups are fetched only if missing or in error. It stops by itself when
// MusicBrainz is too busy to answer (run it again later).
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env'), quiet: true });
const { createDb } = require('../lib/db');
const { createAlbumLookup, findKnown } = require('../lib/album-lookup');
const { createWriteups } = require('../lib/writeups');
const { PILE_CTE } = require('../lib/pile');

const PROGRESS_EVERY = 25;
// MusicBrainz sheds load with 503s for minutes or hours at a time; past this
// many albums in a row with a MusicBrainz error, stop rather than wait it out.
const MAX_BUSY_IN_A_ROW = 5;

async function musicbrainzFailed(db, albumId) {
  const { rows } = await db.query(
    `SELECT 1 FROM album_writeups WHERE album_id = $1 AND source = 'musicbrainz' AND status = 'error'`, [albumId],
  );
  return rows.length > 0;
}

function option(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const value = Number(process.argv[i + 1]);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} needs a whole number`);
  return value;
}

async function main() {
  const minPlays = option('min-plays', 20);
  const limit = option('limit', Infinity);
  const dryRun = process.argv.includes('--dry-run');
  const db = createDb(process.env.DATABASE_URL);
  if (!db.configured) throw new Error('Set DATABASE_URL');
  try {
    const { rows } = await db.query(
      `${PILE_CTE} SELECT artist, title, plays FROM pile ORDER BY plays DESC, artist_key, title_key`,
      [minPlays],
    );
    const pile = rows.slice(0, limit);
    let known = 0;
    for (const row of pile) if (await findKnown(db, row.artist, row.title)) known++;
    console.log(`Listened pile at ${minPlays}+ plays: ${rows.length} albums; ${pile.length} in this run, ${known} known already.`);
    if (dryRun) {
      console.log(`About ${Math.round(((pile.length - known) * 10) / 60)} minutes for the rest (~10 s an album).`);
      return;
    }

    const writeups = createWriteups({ db });
    const lookup = createAlbumLookup({ db });
    const counts = { ready: 0, unmatched: 0, failed: 0 };
    const started = Date.now();
    let busyInARow = 0;
    for (const [i, row] of pile.entries()) {
      try {
        const { albumId } = await lookup.resolveName(row.artist, row.title);
        if (albumId) {
          await writeups.ensure(albumId);
          if (await musicbrainzFailed(db, albumId)) {
            counts.failed++;
            busyInARow++;
          } else {
            counts.ready++;
            busyInARow = 0;
          }
        } else {
          counts.unmatched++;
        }
      } catch (error) {
        counts.failed++;
        console.error(`${row.artist} - ${row.title}:`, error.message);
      }
      if ((i + 1) % PROGRESS_EVERY === 0 || i + 1 === pile.length) {
        const minutes = ((Date.now() - started) / 60000).toFixed(1);
        console.log(`${i + 1}/${pile.length} (${minutes} min): ${counts.ready} ready, ${counts.unmatched} without a confident match, ${counts.failed} failed`);
      }
      if (busyInARow >= MAX_BUSY_IN_A_ROW) {
        console.log(`Stopped after ${i + 1}: MusicBrainz failed for ${busyInARow} albums in a row (usually it's too busy). Run it again later; it picks up where it left off.`);
        process.exitCode = 1;
        break;
      }
    }
  } finally {
    await db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});
