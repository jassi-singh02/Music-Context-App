// Builds the demo's master database: the app's own tables, the public facts in
// facts.json, the Spotify links in links.json (from MusicBrainz, never from
// Spotify) and the invented listener in story.js. It starts from an empty
// database, never from a copy of mine. Dates are counted back from `now`, so a
// nightly rebuild keeps "Last 7 days" full.
const path = require('node:path');
const { createDb } = require('../lib/db');
const { stripEdition, toKey } = require('../lib/normalize');
const { scrobbleRow } = require('../lib/scrobble-sync');
const { createSavedShelves } = require('../lib/saved-shelves');
const { createTagStore } = require('../lib/tags');
const { WRITEUPS_VERSION, RECORD_VERSION, CIRCLE_VERSION } = require('../lib/writeups');
const links = require('./links.json');
const { inventPlays, nameKey, randomFrom } = require('./plays');
const story = require('./story');

const DAY_MS = 24 * 60 * 60 * 1000;
const coverUrl = mbid => `https://coverartarchive.org/release-group/${mbid}/front-500`;
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

async function createTables(databaseUrl) {
  const { runner } = await import('node-pg-migrate');
  await runner({
    databaseUrl, dir: path.join(__dirname, '..', 'migrations'), direction: 'up', migrationsTable: 'pgmigrations', log: () => {},
  });
}

async function addAlbum(client, a) {
  const spotifyId = links[a.mbid] ?? null; // null: the button searches Spotify instead
  const { rows } = await client.query(
    `INSERT INTO albums (artist, title, artist_key, title_key, year, year_source, cover_url, country, musicbrainz_id, spotify_id,
                         spotify_match, spotify_checked_at, tracklist, verified, artist_mbid, label, label_checked_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $5::smallint IS NULL THEN NULL ELSE 'musicbrainz' END, $6, $7, $8, $9,
             $10, now(), $11, true, $12, $13, now()) RETURNING id`,
    [a.artist, a.title, toKey(a.artist), toKey(stripEdition(a.title)), a.year ?? null, a.mbid ? coverUrl(a.mbid) : null,
      a.country ?? 'Unknown', a.mbid ?? null, spotifyId, spotifyId ? 'exact' : 'none',
      a.tracklist ? JSON.stringify(a.tracklist) : null, a.artistMbid ?? null, a.label ?? null],
  );
  const id = Number(rows[0].id);
  // Both sources always get a row ("none" when there's nothing), so an album page never goes looking for more.
  for (const source of ['musicbrainz', 'wikipedia']) {
    const w = a.writeups?.find(x => x.source === source);
    await client.query(
      `INSERT INTO album_writeups (album_id, source, status, source_url, source_revision, summary, reception, reception_heading,
                                   ratings, genres, links, facts, license_note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [id, source, w ? 'ok' : 'none', w?.source_url, w?.source_revision, w?.summary, w?.reception, w?.reception_heading,
        JSON.stringify(w?.ratings ?? []), JSON.stringify(w?.genres ?? []), JSON.stringify(w?.links ?? {}),
        JSON.stringify({ ...w?.facts, version: WRITEUPS_VERSION, recordVersion: RECORD_VERSION }), w?.license_note],
    );
  }
  const m = a.mood;
  await client.query(
    `INSERT INTO album_moods (album_id, status, source, energy, valence, danceability, acousticness, instrumentalness,
                              tracks_measured, tracks_total, spotify_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [id, m ? 'ok' : 'none', m?.source, m?.energy, m?.valence, m?.danceability, m?.acousticness, m?.instrumentalness,
      m?.tracks_measured ?? 0, m?.tracks_total, spotifyId],
  );
  return id;
}

async function addArtists(client, artists, albums) {
  const known = new Map(artists.map(a => [a.mbid, a]));
  for (const mbid of new Set(albums.map(a => a.artistMbid).filter(Boolean))) {
    const a = known.get(mbid);
    await client.query(
      `INSERT INTO artists (mbid, name, type, origin, origin_source, summary, source_url, source_revision, summary_lang, circle,
                            status, checked_version, circle_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [mbid, a?.name, a?.type, a?.origin, a?.origin_source, a?.summary, a?.source_url, a?.source_revision, a?.summary_lang,
        a?.circle ? JSON.stringify(a.circle) : null, a ? 'ok' : 'none', WRITEUPS_VERSION, CIRCLE_VERSION],
    );
  }
}

async function addPlays(client, plays, now) {
  for (const part of chunks(plays.map(scrobbleRow), 5000)) {
    const col = key => part.map(r => r[key]);
    await client.query(
      `INSERT INTO scrobbles (played_at, artist, album, track, artist_key, title_key, track_key)
       SELECT * FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
       ON CONFLICT DO NOTHING`,
      [col('playedAt'), col('artist'), col('album'), col('track'), col('artistKey'), col('titleKey'), col('trackKey')],
    );
  }
  // The play totals the app normally gets from Last.fm, counted from the invented plays.
  await client.query(
    `INSERT INTO lastfm_library (artist, title, artist_key, title_key, playcount, image_url, synced_at)
     SELECT min(x.artist), min(x.album), x.artist_key, x.title_key, count(*)::int, min(a.cover_url), $1
       FROM scrobbles x LEFT JOIN albums a ON a.artist_key = x.artist_key AND a.title_key = x.title_key
      GROUP BY x.artist_key, x.title_key`, [now]);
  await client.query(
    `UPDATE lastfm_sync SET started_at = $1, finished_at = $1, scrobbles_backfilled_at = $1, scrobbles_synced_at = $1,
            album_count = (SELECT count(*) FROM lastfm_library) WHERE id = 1`, [now]);
}

async function addShelf(client, albums, idOf, now) {
  const random = randomFrom(7);
  const recent = new Set(['Essex Honey', 'Begin', 'Goat', 'Heaven To A Tortured Mind', 'Drunk', 'Lonerism'].map(nameKey));
  const queued = story.QUEUED.map(nameKey);
  const top = story.TOP_SHELF.map(nameKey);
  const entryOf = new Map();
  for (const [i, a] of albums.entries()) {
    const key = nameKey(a.title);
    const [type, detail] = story.SOURCES[i % story.SOURCES.length];
    const addedAt = new Date(now - (recent.has(key) ? 1 + random() * 24 : 40 + random() * 650) * DAY_MS);
    const queuedAt = queued.includes(key) ? new Date(Math.max(addedAt, now - (queued.indexOf(key) + 1) * 2 * DAY_MS)) : null;
    const { rows } = await client.query(
      `INSERT INTO shelf_entries (album_id, source_type, source_detail, added_at, queued_at, top_shelf_position)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [idOf(a.title), type, detail, addedAt, queuedAt, top.includes(key) ? top.indexOf(key) : null],
    );
    entryOf.set(key, rows[0].id);
  }
  for (const [title, rating, daysAgo, note] of story.LOG) {
    const at = new Date(now - daysAgo * DAY_MS);
    await client.query(
      'INSERT INTO log_entries (shelf_entry_id, listened_on, rating, note, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $5)',
      [entryOf.get(nameKey(title)), at.toISOString().slice(0, 10), rating, note, at],
    );
  }
}

// databaseUrl: an empty database. Returns { albums, plays } counts.
async function buildMaster(databaseUrl, { facts, recs, now = Date.now() }) {
  await createTables(databaseUrl);
  const db = createDb(databaseUrl, { max: 2 });
  try {
    const chosen = require('./albums.json');
    const byMbid = new Map(facts.albums.map(a => [a.mbid, a]));
    const shelf = chosen.shelf.map(a => byMbid.get(a.mbid));
    const others = chosen.others.map(a => byMbid.get(a.mbid));
    const plays = inventPlays({ shelf, others }, now);
    const ids = new Map();
    const idOf = title => ids.get(nameKey(title));

    await db.transaction(async client => {
      await addArtists(client, facts.artists, facts.albums);
      for (const a of [...shelf, ...others]) ids.set(nameKey(a.title), await addAlbum(client, a));
      await addPlays(client, plays, new Date(now));
      await addShelf(client, shelf, idOf, now);
      const tags = createTagStore(db);
      for (const [name, titles] of Object.entries(story.TAGS)) {
        for (const title of titles) await tags.attachNames(client, idOf(title), [name]);
      }
      // Which saved sets of recommendations this copy has already shown (demo/examples.js).
      await client.query('CREATE TABLE demo_sets (key text PRIMARY KEY, shown integer NOT NULL)');
    });

    const tagIds = new Map((await db.query('SELECT id, name FROM tags')).rows.map(t => [t.name, String(t.id)]));
    const shelves = createSavedShelves(db);
    for (const s of story.SHELVES) {
      const filters = s.filters.tag ? { ...s.filters, tag: s.filters.tag.map(name => tagIds.get(name)) } : s.filters;
      await shelves.create({ ...s, filters });
    }
    await recs.addFirstSets(db, now);
    await db.query('ANALYZE');
    return { albums: ids.size, plays: plays.length };
  } finally {
    await db.close();
  }
}

module.exports = { buildMaster, addAlbum, coverUrl };
