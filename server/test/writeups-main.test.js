// The whole fetch against a real database: with MusicBrainz down, an album
// still gets its article. Needs a local Postgres (DEMO_TEST_DATABASE_URL, or
// the local one), and is skipped without one. Never reads DATABASE_URL.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createDb } = require('../lib/db');
const { createWriteups } = require('../lib/writeups');

const ADMIN_URL = process.env.DEMO_TEST_DATABASE_URL || 'postgres://localhost/postgres';
const NAME = `music_writeups_test_${process.pid}`;
const MBID = '46482030-ef12-319c-9c5a-5d04c39d574b';
const ARTIST_MBID = 'a16371b9-7d36-497a-a9d4-42b0a0440c5e';

const value = v => [{ rank: 'normal', mainsnak: { datavalue: { value: v } } }];
const named = (id, name, claims = {}, article) => ({
  id, labels: { en: { value: name } }, aliases: {}, claims, sitelinks: article ? { enwiki: { title: article } } : {},
});
const ENTITIES = {
  Q10: named('Q10', 'Souvlaki', {
    P31: value({ id: 'Q482994' }), P175: value({ id: 'Q1' }), P264: value({ id: 'Q20' }), P436: value(MBID),
    P1954: value('9478'), P1729: value('mw0000622910'), P577: value({ time: '+1993-05-17T00:00:00Z', precision: 11 }),
  }, 'Souvlaki (album)'),
  Q1: named('Q1', 'Slowdive', { P434: value(ARTIST_MBID), P495: value({ id: 'Q145' }) }, 'Slowdive'),
  Q20: named('Q20', 'Creation Records'),
  Q145: named('Q145', 'United Kingdom', { P297: value('GB') }),
};

function answer(url) {
  const p = url.searchParams;
  if (url.hostname === 'www.wikidata.org') {
    if (p.get('action') === 'query') return { query: { search: [{ title: 'Q10' }] } };
    return { entities: Object.fromEntries(p.get('ids').split('|').map(id => [id, ENTITIES[id]])) };
  }
  if (url.hostname !== 'en.wikipedia.org') throw new Error(`Unexpected request to ${url.hostname}`);
  const title = p.get('titles') ?? p.get('page');
  if (p.get('action') === 'query') return { query: { pages: [{ title, extract: `About ${title}.`, revisions: [{ revid: 7 }] }] } };
  return { parse: { title, revid: 7, sections: [], wikitext: title === 'Slowdive' ? '' : '{{Infobox album\n| name = Souvlaki\n| artist = [[Slowdive]]\n| genre = [[Shoegaze]]\n}}' } };
}

test('with MusicBrainz down, the page still gets its article, label, year and artist', async t => {
  const admin = createDb(ADMIN_URL);
  try {
    await admin.query('SELECT 1');
  } catch {
    await admin.close();
    return t.skip('no local Postgres');
  }
  const url = new URL(ADMIN_URL);
  url.pathname = `/${NAME}`;
  await admin.query(`CREATE DATABASE ${NAME}`);
  const db = createDb(url.href);
  const realFetch = globalThis.fetch;
  const realError = console.error;
  t.after(async () => {
    globalThis.fetch = realFetch;
    console.error = realError;
    await db.close();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME}`);
    await admin.close();
  });
  execFileSync(process.execPath, [require.resolve('node-pg-migrate/bin/node-pg-migrate'), 'up', '-m', 'migrations', '-j', 'sql'], {
    cwd: path.join(__dirname, '..'), env: { ...process.env, DATABASE_URL: url.href }, stdio: 'ignore',
  });
  const { rows: [{ id }] } = await db.query(
    `INSERT INTO albums (artist, title, artist_key, title_key, verified) VALUES ('Slowdive', 'Souvlaki', 'slowdive', 'souvlaki', true) RETURNING id`);

  let musicbrainz = 0;
  globalThis.fetch = async input => {
    const asked = new URL(input);
    // 400: refused, and not worth the client's own retries.
    if (asked.hostname === 'musicbrainz.org') { musicbrainz++; return Response.json({}, { status: 400 }); }
    return Response.json(answer(asked));
  };
  console.error = () => {};

  const writeups = createWriteups({ db });
  const page = await writeups.view(Number(id));
  assert.equal(musicbrainz, 0); // the page never waits for it
  assert.equal(page.wikipedia.summary, 'About Souvlaki (album).');
  assert.deepEqual(page.genres, ['shoegaze']);
  assert.equal(page.label, 'Creation Records');
  assert.equal(page.firstReleaseDate, '1993-05-17');
  assert.equal(page.artist.summary, 'About Slowdive.');
  assert.ok(page.links.some(l => l.label === 'AllMusic') && page.links.some(l => l.label === 'Discogs'));
  const album = (await db.query('SELECT * FROM albums WHERE id = $1', [id])).rows[0];
  assert.deepEqual([album.musicbrainz_id, album.country, album.year], [MBID, 'GB', 1993]);

  // The extras fail on their own, and what the page has stays.
  await writeups.ensure(Number(id));
  assert.ok(musicbrainz > 0);
  const after = await writeups.view(Number(id));
  assert.equal(after.wikipedia.summary, 'About Souvlaki (album).');
  assert.equal(after.sources.wikipedia, 'ok');

  // Picking the album again replaces what an earlier match left behind.
  await db.query(`UPDATE albums SET label = 'Another Label', artist_mbid = NULL WHERE id = $1`, [id]);
  await writeups.ensure(Number(id), { force: true });
  const again = (await db.query('SELECT label, artist_mbid FROM albums WHERE id = $1', [id])).rows[0];
  assert.deepEqual([again.label, again.artist_mbid], ['Creation Records', ARTIST_MBID]);
});
