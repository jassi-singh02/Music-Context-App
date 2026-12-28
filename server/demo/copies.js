// A private database for each visitor, copied from the master.
//
// `home` is the demo's own database: it holds the list of copies. The master
// and the copies sit beside it on the same Postgres server, all named
// music_demo_…, and nothing here touches a database with any other name.
const crypto = require('node:crypto');
const { createDb } = require('../lib/db');

const HOUR_MS = 60 * 60 * 1000;
const PREFIX = 'music_demo_';
const VISITOR_ID = /^[0-9a-f]{24}$/;

const LIMITS = {
  copies: 100, // all visitors together; past this, the one unused longest goes
  perAddress: 3, // new copies an hour from one address
  idleMs: 24 * HOUR_MS, // deleted when nobody has used it this long
  open: 20, // copies with a live connection at once
  writes: 1000, // changes one copy accepts
};

class DemoLimitError extends Error {}

function databaseName(name) {
  if (!/^music_demo_[a-z0-9_]+$/.test(name)) throw new Error(`Not a demo database: ${name}`);
  return `"${name}"`;
}

function urlFor(homeUrl, name) {
  const url = new URL(homeUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

// build(databaseUrl) fills an empty database with the master's contents.
// open(db) returns what to keep for a visitor (their routes).
// `prefix` starts every name; the test has its own, so it can't touch a running demo.
function createCopies({ homeUrl, build, open, limits = {}, log = console, prefix = PREFIX }) {
  const MASTER = `${prefix}master`;
  const NEXT = `${prefix}next`;
  const max = { ...LIMITS, ...limits };
  const home = createDb(homeUrl, { max: 4 });
  const live = new Map(); // visitor id -> { db, visitor, usedAt, writes }, least recently used first
  const recent = new Map(); // address -> [times a copy was made]
  let turn = Promise.resolve();

  // Copying needs the master to itself, so copies, rebuilds and deletions take turns.
  function inTurn(fn) {
    const result = turn.then(fn, fn);
    turn = result.catch(() => {});
    return result;
  }

  const dropDatabase = name => home.query(`DROP DATABASE IF EXISTS ${databaseName(name)} WITH (FORCE)`);
  const copyName = id => {
    if (!VISITOR_ID.test(id)) throw new Error('Bad visitor id');
    return `${prefix}v_${id}`;
  };

  async function rebuildMaster() {
    await dropDatabase(NEXT);
    await home.query(`CREATE DATABASE ${databaseName(NEXT)}`);
    const counts = await build(urlFor(homeUrl, NEXT)); // visitors keep getting the old master meanwhile
    await inTurn(async () => {
      await dropDatabase(MASTER);
      await home.query(`ALTER DATABASE ${databaseName(NEXT)} RENAME TO ${databaseName(MASTER)}`);
    });
    return counts;
  }

  // Makes the list of copies, then the master. Refuses a database that holds the real app.
  async function prepare() {
    const { rows } = await home.query(`SELECT to_regclass('public.shelf_entries') IS NOT NULL AS real`);
    if (rows[0].real) throw new Error('DEMO_DATABASE_URL points at a Music Console database. Give the demo an empty one of its own.');
    await home.query(`CREATE TABLE IF NOT EXISTS demo_copies (
      id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), used_at timestamptz NOT NULL DEFAULT now())`);
    return rebuildMaster();
  }

  async function close(id) {
    const entry = live.get(id);
    if (!entry) return;
    live.delete(id);
    await entry.db.close().catch(error => log.error('Demo copy (close):', error.message));
  }

  async function removeNow(id) {
    await close(id);
    await dropDatabase(copyName(id));
    await home.query('DELETE FROM demo_copies WHERE id = $1', [id]);
  }

  function checkAddress(address, now) {
    const times = (recent.get(address) || []).filter(t => now - t < HOUR_MS);
    if (times.length >= max.perAddress) {
      throw new DemoLimitError('That’s a lot of fresh starts. Try again in an hour, or carry on with the demo you have.');
    }
    recent.set(address, [...times, now]);
  }

  // A new copy for a visitor; returns its id.
  async function create(address) {
    checkAddress(address, Date.now());
    return inTurn(async () => {
      const { rows } = await home.query('SELECT id FROM demo_copies ORDER BY used_at DESC OFFSET $1', [max.copies - 1]);
      for (const row of rows) await removeNow(row.id);
      const id = crypto.randomBytes(12).toString('hex');
      await home.query('INSERT INTO demo_copies (id) VALUES ($1)', [id]);
      await home.query(`CREATE DATABASE ${databaseName(copyName(id))} TEMPLATE ${databaseName(MASTER)}`);
      return id;
    });
  }

  // The visitor's console, opened if needed; null when their copy is gone.
  async function get(id, { write = false } = {}) {
    if (!VISITOR_ID.test(id)) return null;
    let entry = live.get(id);
    const now = Date.now();
    if (!entry || now - entry.savedAt > 60_000) {
      const { rowCount } = await home.query('UPDATE demo_copies SET used_at = now() WHERE id = $1', [id]);
      if (!rowCount) return null;
      entry = live.get(id);
      if (!entry) {
        const db = createDb(urlFor(homeUrl, copyName(id)), { max: 2 });
        entry = { db, visitor: open(db), writes: 0 };
      }
      entry.savedAt = now;
    }
    if (write && ++entry.writes > max.writes) throw new DemoLimitError('This demo has had a lot of changes. Use Start over for a fresh one.');
    live.delete(id);
    live.set(id, entry); // most recently used last
    while (live.size > max.open) await close(live.keys().next().value);
    return entry.visitor;
  }

  const remove = id => (VISITOR_ID.test(id) ? inTurn(() => removeNow(id)) : Promise.resolve());

  // Deletes copies nobody has used lately, and forgets old addresses.
  async function tidy(now = Date.now()) {
    const { rows } = await home.query('SELECT id FROM demo_copies WHERE used_at < $1', [new Date(now - max.idleMs)]);
    for (const row of rows) await remove(row.id);
    for (const [address, times] of recent) if (times.every(t => now - t >= HOUR_MS)) recent.delete(address);
    return rows.length;
  }

  async function stop() {
    await turn;
    for (const id of [...live.keys()]) await close(id);
    await home.close();
  }

  return { prepare, rebuildMaster, create, get, remove, tidy, stop };
}

module.exports = { createCopies, DemoLimitError, databaseName, LIMITS };
