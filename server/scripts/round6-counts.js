// Read-only: what the round 6 model makes of your shelf, plus how big the
// Listened pile would be at a few play thresholds. Run it before deploying
// round 6 (it works before and after the migration) against any database:
//
//   npm run round6-counts
//   DATABASE_URL=<url> npm run round6-counts     (DATABASE_URL in the shell wins over .env)
//
// Prints counts only; never writes.
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env'), quiet: true });
const { createDb } = require('../lib/db');

async function main() {
  const db = createDb(process.env.DATABASE_URL);
  if (!db.configured) throw new Error('Set DATABASE_URL');
  try {
    const hasPosition = (await db.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'shelf_entries' AND column_name = 'collection_position'`,
    )).rows.length > 0;
    // Before the migration the old "in the collection" flag still exists.
    const collected = hasPosition ? 's.collection_position IS NOT NULL' : 'false';
    const { rows: kinds } = await db.query(`
      SELECT CASE
          WHEN s.archived_at IS NOT NULL THEN 'archived'
          WHEN s.queued_at IS NOT NULL AND ${collected} THEN 'queued + collected'
          WHEN s.queued_at IS NOT NULL THEN 'queued only'
          WHEN ${collected} THEN 'collected'
          WHEN EXISTS (SELECT 1 FROM log_entries l WHERE l.shelf_entry_id = s.id) THEN 'log entries only'
          ELSE 'no log entries' END AS today,
        count(*)::int AS albums,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM log_entries l WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL))::int AS rated,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM log_entries l WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL AND l.note IS NOT NULL))::int AS reviewed
      FROM shelf_entries s GROUP BY 1 ORDER BY 1`);
    const becomes = {
      archived: 'archived, never in the pile',
      'queued + collected': 'Collection, queued',
      'queued only': 'Collection, queued',
      collected: 'Collection',
      'log entries only': 'Collection',
      'no log entries': 'Collection',
    };
    console.log(hasPosition ? 'Before the round 6 migration.' : 'After the round 6 migration ("collected" no longer exists).');
    console.table(kinds.map(k => ({ ...k, 'round 6': becomes[k.today] })));

    const { rows: [pile] } = await db.query(`
      WITH lib AS (SELECT artist_key, title_key, sum(playcount)::int AS plays FROM lastfm_library GROUP BY 1, 2),
      shelf_keys AS (
        SELECT a.artist_key, a.title_key FROM shelf_entries s JOIN albums a ON a.id = s.album_id
        UNION SELECT x.artist_key, x.title_key FROM shelf_entries s JOIN lastfm_aliases x ON x.album_id = s.album_id)
      SELECT count(*) FILTER (WHERE plays >= 5)::int AS "5+", count(*) FILTER (WHERE plays >= 10)::int AS "10+",
             count(*) FILTER (WHERE plays >= 20)::int AS "20+", count(*) FILTER (WHERE plays >= 50)::int AS "50+"
      FROM lib WHERE (artist_key, title_key) NOT IN (SELECT * FROM shelf_keys)`);
    console.log('Listened pile size by plays (Last.fm names on no shelf entry):');
    console.table([pile]);
  } finally {
    await db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});
