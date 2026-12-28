// Builds the whole demo and opens every page as a visitor would: each page's
// requests must answer, be filled in, and ask no other service.
//
// It needs a Postgres that lets it create databases (DEMO_TEST_DATABASE_URL, or
// the local one) and is skipped without one. Its own databases all start
// music_demo_test_, and it never reads DATABASE_URL.
//
// When a page or a GET route is added to the app, this fails until it's added to
// PAGES (or to NOT_IN_DEMO, with why). It checks what pages load, not how they're drawn.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { createDb } = require('../lib/db');
const { createDemoApp } = require('../demo/app');
const { createCopies, databaseName } = require('../demo/copies');
const { createExamples } = require('../demo/examples');
const { addAlbum, buildMaster } = require('../demo/master');
const { goOffline } = require('../demo/offline');
const { createVisitor } = require('../demo/visitor');

const ADMIN_URL = process.env.DEMO_TEST_DATABASE_URL || 'postgres://localhost/postgres';
const PREFIX = 'music_demo_test_';
const LOCK = 7_362_001; // two runs at once take turns
const CLIENT = path.join(__dirname, '..', '..', 'client');

const some = key => body => (key ? body[key] : body).length > 0;
const anything = () => true;

// Each page in App.jsx: what it loads, and what shows it's filled in.
const PAGES = {
  '/': {
    '/collection': body => body.albums.length === 100 && body.savedShelves.length > 0,
    '/pile/count': body => body.total > 0,
    '/rate?limit=0': body => body.toGo > 0,
    '/inbox/unread-count': body => body.count > 0,
    '/tags': some('tags'),
    '/tags/check?name=late': anything,
    '/shelves': some('shelves'),
    '/lastfm/status': body => body.syncedAt !== null,
    '/spotify/status': body => body.configured === false,
    '/spotify/playlists': anything,
  },
  '/history': Object.fromEntries(['7day', '1month', '3month', '6month', '12month', 'overall'].map(p => [`/albums?period=${p}`, some()])),
  '/reviews': { '/log': some('entries'), '/log/stats': body => body.ratings.ratedCount > 0 },
  '/archive': { '/shelf/archive': anything, '/pile/dismissals': anything }, // empty until a visitor archives something
  '/pile': { '/pile': some('items'), '/pile?offset=5': some('items') },
  '/rate': { '/rate': some('items') },
  '/add': { '/shelf/recent': some(), '/search?q=radiohead': some('candidates') },
  '/inbox': { '/inbox': body => body.batches[0].recs.length >= 3 },
  '/album/find': { '/search?q=cocteau%20twins': some('candidates') },
  '/album/:id': {
    '/albums/:id': body => Boolean(body.album.title && body.album.coverUrl),
    '/albums/:id/writeups': body => body.writeups !== undefined,
    '/albums/:id/recs': body => body.noExamples || body.recs.length >= 3,
    '/albums/:id/listening?tz=America%2FNew_York': anything,
    '/albums/:id/everyone': anything,
    '/albums/:id/discogs': anything,
    '/albums/:id/spotify': body => body.configured === false,
  },
};
// The same page, for an album on the shelf.
const SHELF_ENTRY = {
  '/shelf/:id': body => Boolean(body.entry),
  '/shelf/:id/plays': body => Array.isArray(body.variants),
  '/shelf/:id/plays/candidates': body => Array.isArray(body.candidates),
};
const NOT_IN_DEMO = {
  '/spotify/login': 'no Spotify key, so nobody can connect',
  '/spotify/callback': 'only Spotify sends people here',
  '/albums/:id/spotify/candidates': 'needs a Spotify key',
};

// Every GET route a router answers, as [route, name].
function getRoutes(router, prefixes, base = '') {
  return router.stack.flatMap(layer => {
    if (layer.route) return layer.route.methods.get ? [[layer.route, `${base}${layer.route.path}`.replace(/(.)\/$/, '$1')]] : [];
    if (!layer.handle.stack) return [];
    return getRoutes(layer.handle, prefixes, layer.slash ? base : base + (prefixes.find(p => layer.match(p)) ?? '/(unknown)'));
  });
}

async function connectOrSkip(t) {
  const admin = createDb(ADMIN_URL, { max: 1 }); // one connection, so the lock lasts until it closes
  try {
    await admin.query('SELECT pg_advisory_lock($1)', [LOCK]);
    return admin;
  } catch (error) {
    await admin.close();
    if (process.env.DEMO_TEST_DATABASE_URL) throw error;
    t.skip(`no local Postgres (${error.code || error.message}); set DEMO_TEST_DATABASE_URL to run it`);
    return null;
  }
}

async function dropTestDatabases(admin) {
  const { rows } = await admin.query('SELECT datname FROM pg_database WHERE starts_with(datname, $1)', [PREFIX]);
  for (const { datname } of rows) await admin.query(`DROP DATABASE IF EXISTS ${databaseName(datname)} WITH (FORCE)`);
}

test('the whole demo: every page opens, filled in, without asking another service', async t => {
  const admin = await connectOrSkip(t);
  if (!admin) return;
  const request = globalThis.fetch; // goOffline replaces it for the server's side
  const net = goOffline();
  let copies;
  let server;
  t.after(async () => {
    net.restore();
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    if (copies) await copies.stop();
    await dropTestDatabases(admin);
    await admin.close();
  });

  await dropTestDatabases(admin); // left by a run that was stopped
  await admin.query(`CREATE DATABASE ${databaseName(`${PREFIX}home`)}`);
  const homeUrl = new URL(ADMIN_URL);
  homeUrl.pathname = `/${PREFIX}home`;

  const examples = createExamples({ recs: require('../demo/recs.json'), addAlbum });
  const opened = new Set(); // routes that answered a request
  let visitor;
  copies = createCopies({
    homeUrl: homeUrl.toString(),
    prefix: PREFIX,
    build: url => buildMaster(url, { facts: require('../demo/facts.json'), recs: examples }),
    open: db => {
      visitor = createVisitor(db, examples);
      return (req, res, next) => {
        res.on('finish', () => opened.add(req.route));
        visitor(req, res, next);
      };
    },
  });
  await copies.prepare();
  server = createDemoApp({ copies, secret: 's'.repeat(32), clientDist: CLIENT }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  let cookie = '';
  async function call(method, route, body) {
    const res = await request(`${origin}/api${route}`, {
      method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  async function change(method, route, body) {
    const res = await call(method, route, body);
    assert.ok(res.status < 300, `${method} ${route}: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  }

  // What's wrong with these requests, one line each.
  async function problems(requests, id = '', label = '') {
    const found = [];
    for (const [route, filled] of Object.entries(requests)) {
      const before = net.tried.length;
      const { status, body } = await call('GET', route.replace(':id', id));
      const where = `GET ${route}${label && ` (${label})`}`;
      if (status !== 200) found.push(`${where}: ${status} ${body?.error ?? ''}`);
      else if (!filled(body)) found.push(`${where}: nothing to show`);
      if (net.tried.length > before) found.push(`${where}: asked ${net.tried.slice(before).join(', ')}`);
    }
    return found;
  }

  await change('POST', '/demo/start');
  const { albums } = await change('GET', '/collection');
  const byTitle = title => albums.find(a => a.title === title);

  await t.test('this test knows every page in the app', () => {
    const source = fs.readFileSync(path.join(CLIENT, 'src', 'App.jsx'), 'utf8');
    const pages = [...source.matchAll(/<Route path="([^"]+)" element=\{<(\w+)/g)].filter(([, , component]) => component !== 'Navigate').map(([, page]) => page);
    assert.ok(pages.length >= 10, 'found the pages in App.jsx');
    assert.deepEqual(pages.filter(page => !PAGES[page]), [], 'pages missing from PAGES in this test');
  });

  for (const [page, requests] of Object.entries(PAGES)) {
    if (page === '/album/:id') continue;
    await t.test(`page ${page}`, async () => assert.deepEqual(await problems(requests), []));
  }

  const recommended = new Map();
  await t.test('page /album/:id, for all 100 albums on the shelf', async () => {
    const found = [];
    for (const album of albums) {
      found.push(...await problems(PAGES['/album/:id'], album.id, album.title));
      const { entry } = await change('GET', `/albums/${album.id}`);
      found.push(...await problems(SHELF_ENTRY, entry.id, album.title));
      const { recs, noExamples } = await change('GET', `/albums/${album.id}/recs`);
      if (noExamples) found.push(`${album.title}: no saved recommendations`);
      for (const rec of recs) recommended.set(rec.album.id, rec.album.title);
    }
    assert.deepEqual(found, []);
  });

  await t.test('page /album/:id, for the albums it recommends', async () => {
    const found = [];
    for (const [id, title] of recommended) found.push(...await problems(PAGES['/album/:id'], id, title));
    assert.ok(recommended.size > 100);
    assert.deepEqual(found, []);
  });

  await t.test('rating, tagging, adding, clearing and archiving work', async () => {
    const { entry } = await change('GET', `/albums/${byTitle('Kid A').id}`);
    await change('POST', `/shelf/${entry.id}/log`, { listenedOn: null, rating: 9, note: 'From the test' });
    await change('POST', `/shelf/${entry.id}/tags`, { name: 'from the test' });
    await change('PATCH', `/shelf/${entry.id}`, { queued: true });
    await change('POST', `/shelf/${entry.id}/archive`);
    assert.equal((await change('GET', '/shelf/archive')).total, 1);
    await change('POST', `/shelf/${entry.id}/restore`);

    const { recs: [first, second] } = await change('GET', `/albums/${byTitle('Pink Moon').id}/recs`);
    await change('POST', `/recs/${first.id}/feedback`, { action: 'save' });
    await change('POST', `/recs/${second.id}/feedback`, { action: 'dismiss' });
    assert.equal((await change('GET', '/collection')).albums.length, 101);

    // Clearing every card is where the real app would ask Claude for more.
    const recs = `/albums/${byTitle('Mezzanine').id}/recs`;
    let left = (await change('GET', recs)).recs;
    for (let i = 0; left.length && i < 30; i++) {
      await change('POST', `/recs/${left[0].id}/feedback`, { action: 'dismiss' });
      left = (await change('GET', `${recs}/top-up`)).recs;
    }
    assert.equal(left.length, 0);

    const { albumId } = await change('POST', '/albums/resolve', { artist: 'Radiohead', title: 'Kid A' });
    assert.equal(albumId, byTitle('Kid A').id);
  });

  await t.test('a second saved set and batch, then a plain no', async () => {
    const recs = `/albums/${byTitle('Donuts').id}/recs`;
    const before = (await change('GET', recs)).recs.map(r => r.album.title);
    const after = (await change('POST', `${recs}/refresh`)).recs.map(r => r.album.title);
    assert.ok(after.length >= 3 && after.every(title => !before.includes(title)));
    assert.equal((await call('POST', `${recs}/refresh`)).status, 409);
    assert.equal((await change('POST', '/inbox/generate')).batches.length, 2);
    assert.equal((await call('POST', '/inbox/generate')).status, 409);
  });

  // Before starting over, which opens a new copy with routes of its own.
  await t.test('this test opens every GET route in the app', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'console.js'), 'utf8');
    const routes = getRoutes(visitor, [...new Set(source.match(/(?<=')\/[a-z-]+(?=')/g))]);
    assert.ok(routes.length > 25, 'found the routes');
    const names = new Set(routes.filter(([route]) => opened.has(route)).map(([, name]) => name)); // the demo answers some in the app's place
    assert.deepEqual(routes.map(([, name]) => name).filter(name => !names.has(name) && !NOT_IN_DEMO[name]), [], 'routes missing from PAGES in this test');
  });

  await t.test('start over gives a clean copy', async () => {
    await change('POST', '/demo/reset');
    assert.equal((await change('GET', '/collection')).albums.length, 100);
  });

  assert.deepEqual(net.tried, [], 'no request to another service');
});
