// Run by hand on my own machine, not by the demo: asks Claude for the demo's
// saved recommendations. Costs money (about $2 for everything), with my key.
//
//   createdb music_demo_examples
//   EXAMPLES_DATABASE_URL=postgres://localhost/music_demo_examples node demo/make-examples.js [how many albums]
//
// The prompts are the app's own, built from the demo's invented listener in an
// empty database, never from my listening. Two sets for each album and two for
// the inbox go to demo/answers.json as they arrive. Running it again asks only
// for what's missing. match-examples.js then turns the answers into recs.json.
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env'), quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const { createClaudeClient } = require('../lib/claude');
const { loadConfig } = require('../lib/config');
const { createDb } = require('../lib/db');
const { createInbox } = require('../lib/inbox');
const { cleanRecs, createRecs } = require('../lib/recs');
const { createShelfStore } = require('../lib/shelf-store');
const { createWriteups } = require('../lib/writeups');
const { buildMaster } = require('./master');
const { goOffline } = require('./offline');
const { demoLastfm } = require('./visitor');

const FILE = path.join(__dirname, 'answers.json');
const MOST_TO_SPEND = 2.5; // dollars, all runs together
const AT_ONCE = 6;
const SETS = 2;
// Dollars per million tokens (platform.claude.com, Dec 2026). Any other model
// (Anthropic's fallback) counts at the highest price, so the cap stays safe.
const PRICES = { 'claude-sonnet-5-5': { input: 2, write: 2.5, read: 0.1, output: 10 } };
const HIGHEST = { input: 8, write: 10, read: 0.2, output: 40 };

function costOf({ model, usage }) {
  const price = PRICES[model] ?? HIGHEST;
  return ((usage.input_tokens || 0) * price.input + (usage.cache_creation_input_tokens || 0) * price.write
    + (usage.cache_read_input_tokens || 0) * price.read + (usage.output_tokens || 0) * price.output) / 1e6;
}

// The requests the app would send Claude, caught instead of sent.
async function catchRequests(databaseUrl, shelf) {
  const net = goOffline();
  const facts = require('./facts.json');
  await buildMaster(databaseUrl, { facts, recs: { addFirstSets: async () => {} } });
  const db = createDb(databaseUrl, { max: 2 });
  try {
    let caught = null;
    const claude = { askJson: async request => { caught = request; return { recs: [] }; } };
    const lastfm = demoLastfm(db);
    const recs = createRecs({ db, claude, lastfm, shelf: createShelfStore(db), writeups: createWriteups({ db, discogs: null }) });
    const ids = new Map((await db.query('SELECT id, musicbrainz_id FROM albums')).rows.map(r => [r.musicbrainz_id, Number(r.id)]));
    const requests = new Map();
    for (const { mbid } of shelf) {
      await recs.generate(ids.get(mbid));
      requests.set(mbid, caught);
    }
    await createInbox({ db, claude, lastfm, recs }).generate();
    const from = (await db.query('SELECT seed FROM inbox_batches')).rows[0].seed.topAlbums;
    return { requests, inbox: caught, from };
  } finally {
    await db.close();
    net.restore();
  }
}

// The same request, asking for different albums (the app's own wording, from its top-ups).
function different(request, already) {
  if (!already.length) return request;
  const at = request.prompt.lastIndexOf('\n\nRecommend ');
  const list = already.map(a => `- ${a.artist} - ${a.title}`).join('\n');
  return { ...request, prompt: `${request.prompt.slice(0, at)}\n\nAlready recommended (do not repeat these):\n${list}${request.prompt.slice(at)}` };
}

async function main() {
  const databaseUrl = process.env.EXAMPLES_DATABASE_URL;
  if (!/\/music_demo_[a-z0-9_]+$/.test(databaseUrl || '')) throw new Error('EXAMPLES_DATABASE_URL must be an empty music_demo_… database.');
  const { anthropicApiKey, claudeModel } = loadConfig();
  const answers = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { spent: 0, albums: {}, inbox: [] };
  const save = () => fs.writeFileSync(FILE, `${JSON.stringify(answers, null, 1)}\n`);

  const shelf = require('./albums.json').shelf.slice(0, Number(process.argv[2]) || undefined);
  const { requests, inbox, from } = await catchRequests(databaseUrl, shelf);
  const claude = createClaudeClient({
    apiKey: anthropicApiKey, model: claudeModel, onUsage: used => { answers.spent += costOf(used); save(); },
  });

  async function ask(request, sets, keep) {
    while (sets.length < SETS) {
      if (answers.spent >= MOST_TO_SPEND) throw new Error(`Stopped at $${answers.spent.toFixed(2)}`);
      const raw = await claude.askJson(different(request, sets.flatMap(s => s.recs)));
      const recs = cleanRecs(raw, keep);
      if (!recs.length) throw new Error('an empty answer');
      sets.push({ ...(raw.through_line && { throughLine: raw.through_line.trim(), from }), recs: recs.map(({ source, ...rec }) => rec) });
      save();
    }
  }

  const jobs = shelf.map(a => ({ name: a.title, run: () => ask(requests.get(a.mbid), answers.albums[a.mbid] ??= [], 8) }));
  if (shelf.length === requests.size && !process.argv[2]) jobs.push({ name: 'Inbox', run: () => ask(inbox, answers.inbox, 10) });
  let done = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      await job.run().catch(error => console.warn(`${job.name}: ${error.message} (run again to retry)`));
      if (++done % 10 === 0) console.log(`${done} done, $${answers.spent.toFixed(2)}`);
    }
  }));
  console.log(`Finished: ${Object.values(answers.albums).filter(s => s.length === SETS).length} albums, ${answers.inbox.length} inbox batches, $${answers.spent.toFixed(3)} spent`);
}

main().catch(error => { console.error(error); process.exit(1); });
