// The public demo, a server of its own (npm run demo). It needs an empty
// Postgres database that may create others (DEMO_DATABASE_URL) and a random
// DEMO_SECRET. It takes no Anthropic, Last.fm, Spotify or Discogs key, and
// never reads DATABASE_URL.
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env.demo'), quiet: true });
const { createDemoApp } = require('./app');
const { createCopies } = require('./copies');
const { createExamples } = require('./examples');
const { addAlbum, buildMaster } = require('./master');
const { goOffline } = require('./offline');
const { createVisitor } = require('./visitor');

const TIDY_EVERY_MS = 10 * 60 * 1000;
const REBUILD_EVERY_MS = 24 * 60 * 60 * 1000;

async function main() {
  const { DEMO_DATABASE_URL: homeUrl, DEMO_SECRET: secret } = process.env;
  if (!homeUrl) throw new Error('DEMO_DATABASE_URL is missing.');
  if (!secret || secret.length < 32) throw new Error('DEMO_SECRET must be at least 32 characters.');

  goOffline();
  const facts = require('./facts.json');
  const recs = require('./recs.json');
  const examples = createExamples({ recs, addAlbum });
  const copies = createCopies({
    homeUrl,
    build: databaseUrl => buildMaster(databaseUrl, { facts, recs: examples }),
    open: db => createVisitor(db, examples),
  });

  const { albums, plays } = await copies.prepare();
  console.log(`Demo data ready: ${albums} albums, ${plays} invented plays`);
  // Dates count back from the last rebuild, so a daily one keeps "Last 7 days" full.
  setInterval(() => copies.rebuildMaster().catch(error => console.error('Demo rebuild:', error.message)), REBUILD_EVERY_MS).unref();
  setInterval(() => copies.tidy().catch(error => console.error('Demo tidy:', error.message)), TIDY_EVERY_MS).unref();

  const port = Number(process.env.PORT) || 3002;
  createDemoApp({ copies, secret }).listen(port, () => console.log(`Demo running on port ${port}`));
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});
