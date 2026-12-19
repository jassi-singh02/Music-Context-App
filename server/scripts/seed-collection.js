// Local testing only: fills your local Collection with your top Last.fm
// albums, so the Collection page can be checked at the size production has.
//
//   npm run seed-collection            adds the top 260
//   npm run seed-collection -- 100     adds the top 100
//   npm run seed-collection -- --undo  removes everything this script added
//
// Albums are matched on Deezer (like any save), get "local seed" as their
// source, and spread their added dates over the last 180 days so "Recently
// added" has something to show. Genres, labels and the rest arrive from the
// server's writeups sweep (2 minutes after it starts, one album at a time).
// Refuses to run against anything but a local database.
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env'), quiet: true });
const { createDb } = require('../lib/db');
const { prepareFromName, upsertAlbum } = require('../lib/resolver');
const { stripEdition, toKey } = require('../lib/normalize');

const SEED = 'local seed';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url || !LOCAL_HOSTS.has(new URL(url).hostname)) {
    console.error('seed-collection only runs against a local database (DATABASE_URL host must be localhost).');
    process.exit(1);
  }
  const db = createDb(url);
  try {
    if (process.argv.includes('--undo')) {
      const { rowCount } = await db.query('DELETE FROM shelf_entries WHERE source_detail = $1', [SEED]);
      console.log(`Removed ${rowCount} seeded albums.`);
      return;
    }
    const count = Number(process.argv[2] || 260);
    if (!Number.isInteger(count) || count < 1 || count > 2000) throw new Error('Give a number of albums from 1 to 2000');

    const { rows: top } = await db.query(
      `SELECT artist, title, sum(playcount)::int AS plays FROM lastfm_library
        GROUP BY artist_key, title_key, artist, title ORDER BY plays DESC LIMIT $1`,
      [count * 2],
    );
    let added = 0;
    let skipped = 0;
    const seen = new Set();
    for (const row of top) {
      if (added >= count) break;
      const key = `${toKey(row.artist)}\t${toKey(stripEdition(row.title))}`;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const data = await prepareFromName(row.artist, row.title);
        const created = await db.transaction(async client => {
          const albumId = await upsertAlbum(client, data);
          const existing = await client.query('SELECT id FROM shelf_entries WHERE album_id = $1', [albumId]);
          if (existing.rows.length) return false;
          const daysAgo = Math.random() * 180;
          await client.query(
            `INSERT INTO shelf_entries (album_id, collection_position, source_type, source_detail, added_at)
             VALUES ($1, (SELECT COALESCE(MAX(collection_position), 0) + 1 FROM shelf_entries), 'lastfm', $2,
                     now() - make_interval(secs => $3))`,
            [albumId, SEED, Math.round(daysAgo * 86400)],
          );
          return true;
        });
        if (created) added++;
        else skipped++;
        if (added && added % 25 === 0) console.log(`${added} added…`);
      } catch (error) {
        console.error(`Skipped ${row.artist} / ${row.title}: ${error.message}`);
      }
    }
    console.log(`Added ${added} albums to your local Collection (${skipped} were already on the shelf).`);
    console.log('Restart the server (or wait for the sweep 2 minutes after start) to fetch genres and labels.');
  } finally {
    await db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});
