const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const chosen = require('../demo/albums.json');
const story = require('../demo/story');
const { inventPlays, nameKey } = require('../demo/plays');
const { createDemoApp } = require('../demo/app');
const { databaseName, DemoLimitError } = require('../demo/copies');
const { goOffline } = require('../demo/offline');

const NOW = Date.UTC(2026, 11, 27, 20);
const DAY_MS = 24 * 60 * 60 * 1000;
const tracklist = Array.from({ length: 10 }, (_, i) => ({ position: i + 1, title: `Track ${i + 1}`, duration: 200 }));
const withTracks = list => list.map(a => ({ ...a, tracklist }));
const invent = now => inventPlays({ shelf: withTracks(chosen.shelf), others: withTracks(chosen.others) }, now);

test('100 albums on the shelf, none listed twice', () => {
  const all = [...chosen.shelf, ...chosen.others];
  assert.equal(chosen.shelf.length, 100);
  assert.equal(new Set(all.map(a => a.mbid)).size, all.length);
  assert.equal(new Set(all.map(a => nameKey(a.title))).size, all.length, 'the story finds albums by title');
});

test('every album the story names is one the demo has', () => {
  const shelf = new Set(chosen.shelf.map(a => nameKey(a.title)));
  const others = new Set(chosen.others.map(a => nameKey(a.title)));
  const named = [...story.OBSESSIONS, ...story.DROPPED, ...story.PARTIAL, ...story.LOG].map(row => row[0])
    .concat(story.QUEUED, story.THIS_WEEK, story.TOP_SHELF, ...Object.values(story.TAGS));
  assert.deepEqual(named.filter(title => !shelf.has(nameKey(title))), []);
  assert.deepEqual(story.PILE.filter(([title]) => !others.has(nameKey(title))), []);
});

test('invented plays: the same every time, never in the future, with something this week', () => {
  const plays = invent(NOW);
  assert.deepEqual(plays, invent(NOW));
  assert.ok(plays.length > 8000 && plays.length < 20000, `${plays.length} plays`);
  assert.ok(plays.every(p => p.playedAt <= NOW));
  const week = new Set(plays.filter(p => p.playedAt >= NOW - 7 * DAY_MS).map(p => nameKey(p.album)));
  assert.deepEqual([...week].sort(), story.THIS_WEEK.map(nameKey).sort());
});

test('dropped albums stay unplayed for six months, partly heard ones under half heard', () => {
  const plays = invent(NOW);
  for (const [title] of story.DROPPED) {
    const last = Math.max(...plays.filter(p => nameKey(p.album) === nameKey(title)).map(p => p.playedAt.getTime()));
    assert.ok(NOW - last > 190 * DAY_MS, title);
  }
  for (const [title, , tracks] of story.PARTIAL) {
    const heard = new Set(plays.filter(p => nameKey(p.album) === nameKey(title)).map(p => p.track));
    assert.ok(heard.size <= tracks, title);
  }
});

test('only demo databases can be made or deleted', () => {
  assert.equal(databaseName('music_demo_master'), '"music_demo_master"');
  for (const name of ['music_console', 'railway', 'music_demo_x"; DROP', 'music_demo_']) assert.throws(() => databaseName(name));
});

test('offline: every outside request is refused and counted', async () => {
  const net = goOffline({ log: { error() {} } });
  try {
    await assert.rejects(fetch('https://ws.audioscrobbler.com/2.0/'), /no outside requests/);
    assert.deepEqual(net.tried, ['ws.audioscrobbler.com']);
  } finally {
    net.restore();
  }
});

test('the web app: a copy each, only with a cookie it signed', async t => {
  const made = [];
  const copies = {
    async create() {
      if (made.length === 2) throw new DemoLimitError('Try again in an hour');
      made.push(String(made.length + 1).repeat(24));
      return made.at(-1);
    },
    get: async id => (made.includes(id) ? (req, res) => res.json({ copy: id }) : null),
    remove: async id => { made.splice(made.indexOf(id), 1, null); },
  };
  const server = createDemoApp({ copies, secret: 's'.repeat(32) }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const call = (method, route, cookie = '') => fetch(`http://127.0.0.1:${server.address().port}/api${route}`, { method, headers: { cookie } });
  const cookieOf = res => res.headers.get('set-cookie').split(';')[0];

  const before = await call('GET', '/auth/session');
  assert.equal(before.status, 401);
  assert.equal((await before.json()).demo, true);

  const first = cookieOf(await call('POST', '/demo/start'));
  assert.deepEqual(await (await call('GET', '/collection', first)).json(), { copy: '1'.repeat(24) });
  await call('POST', '/demo/start', first);
  assert.equal(made.length, 1, 'starting again keeps the copy you have');

  for (const forged of [`mc_demo=${'1'.repeat(24)}`, `mc_demo=${'1'.repeat(24)}.nope`, first.replace('=1', '=2')]) {
    assert.equal((await call('GET', '/collection', forged)).status, 401);
  }

  const second = cookieOf(await call('POST', '/demo/reset', first));
  assert.equal((await call('GET', '/collection', first)).status, 401, 'starting over deletes the old copy');
  assert.equal((await call('POST', '/demo/reset', second)).status, 429);
  assert.equal((await call('GET', '/collection', second)).status, 200, 'a refused start over leaves the copy alone');
});

test('saved recommendations: two sets for each album and the inbox, every card a real album not already on the shelf', () => {
  const recs = require('../demo/recs.json');
  const shelf = new Set(chosen.shelf.map(a => a.mbid));
  assert.deepEqual(Object.keys(recs.albums).sort(), [...shelf].sort());
  for (const album of chosen.shelf) assert.equal(recs.albums[album.mbid].length, 2, album.title);
  assert.equal(recs.inbox.length, 2);
  for (const batch of recs.inbox) assert.ok(batch.throughLine && batch.from.length);

  for (const sets of [...Object.values(recs.albums), recs.inbox.map(b => b.recs)]) {
    assert.ok(sets.every(set => set.length >= 3), 'no thin sets');
    const cards = sets.flat();
    assert.equal(new Set(cards.map(r => r.mbid)).size, cards.length, 'no album twice');
    for (const r of cards) assert.ok(r.mbid && !shelf.has(r.mbid) && r.artist && r.title && r.reason, r.title);
  }
});
