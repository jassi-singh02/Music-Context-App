// "What's been written about this album": fetched once, stored in
// album_writeups and artists, and shown as is. No model is called anywhere in
// here. Each album is fetched in two parts:
// - the main part: Wikidata finds the album, Wikipedia has the article, Deezer
//   stands in for genres. The page waits for this one, and it never asks
//   MusicBrainz, which is often too busy to answer.
// - the extras, from MusicBrainz: more links and genres, the artist's other
//   names, a label or article the main part couldn't find. Nothing waits for
//   them; they show up the next time the page is opened.
// Rules:
// - ok rows are never refetched (an English article stored before the record
//   facts existed gets its wikitext read once more for them: RECORD_VERSION);
// - none rows are checked again only when the matcher has improved since
//   (rows record WRITEUPS_VERSION);
// - error rows are retried by the sweeps until they're done (sweep.js), and on
//   the next album page load;
// - every album on the shelf is fetched by the sweeps, visited or not;
// - one fetch per album at a time (concurrent callers share it).
// Discogs is live only (its terms cap caching at six hours): see discogs.js.
const { enrichAlbum } = require('../resolver');
const { applyStoredYear } = require('../album-years');
const musicbrainz = require('../musicbrainz');
const { collectAlbum, collectMusicbrainz, collectRecord, collectArtist, deezerGenres, findPerformer } = require('./collect');
const { deriveFacts } = require('./derive');
const { catalogueFor } = require('./discogs');
const { collectCircle } = require('./circle');
const { createSweep } = require('./sweep');
const { toKey } = require('../normalize');

const RECS_WAIT_MS = 10_000;
// Bump when matching improves, so older "none" rows are checked again.
// 2: MusicBrainz retries without a trailing bracket (reissue labels).
// 3: another language's Wikipedia intro when there's no English article.
// 4: Wikidata finds the album, by id or by name.
const WRITEUPS_VERSION = 4;
// The oldest version whose MusicBrainz "none" still stands (4 didn't change how it matches).
const MUSICBRAINZ_VERSION = 3;
// Bump when the record facts (studios, charts, certifications…) change shape.
// 2: the infobox's release date.
const RECORD_VERSION = 2;
// Bump when the artist's circle of names (members, bands, aliases) changes shape.
const CIRCLE_VERSION = 1;
const CIRCLE_SHOWN = 8;
const EXTRAS_SWEEP_FIRST_MS = 4 * 60 * 1000; // after the main sweep has started

function lastfmUrl(artist, title) {
  const part = s => encodeURIComponent(s).replace(/%20/g, '+');
  return `https://www.last.fm/music/${part(artist)}/${part(title)}`;
}

function needsRun(row, version = WRITEUPS_VERSION) {
  if (!row || row.status === 'error') return true;
  return row.status === 'none' && Number(row.facts?.version ?? 1) < version;
}

// An English article stored without the current record facts.
function needsRecord(row) {
  return row?.status === 'ok' && (row.facts?.lang || 'en') === 'en' && Boolean(row.facts?.title)
    && Number(row.facts?.recordVersion ?? 0) < RECORD_VERSION;
}

// Artists: an artist with no summary yet is checked again when matching improves.
function artistNeedsRun(row) {
  if (!row || row.status === 'error') return true;
  return !row.summary && Number(row.checked_version ?? 1) < WRITEUPS_VERSION;
}

// An artist found on MusicBrainz whose names haven't been gathered yet.
function circleNeedsRun(row) {
  return row?.status === 'ok' && Number(row.circle_version ?? 0) < CIRCLE_VERSION;
}

function createWriteups({ db, discogs = null }) {
  const inFlight = new Map(); // the main part
  const extrasInFlight = new Map();

  async function loadAlbum(albumId) {
    const { rows } = await db.query(
      `SELECT id, artist, title, musicbrainz_id, country, performers, verified, artist_mbid, label, label_checked_at,
              deezer_id, spotify_id, spotify_match
         FROM albums WHERE id = $1`,
      [albumId],
    );
    return rows[0] || null;
  }

  async function loadRows(albumId) {
    const { rows } = await db.query('SELECT * FROM album_writeups WHERE album_id = $1', [albumId]);
    return Object.fromEntries(rows.map(r => [r.source, r]));
  }

  async function loadArtists(mbids) {
    const ids = mbids.filter(Boolean);
    if (!ids.length) return {};
    const { rows } = await db.query('SELECT * FROM artists WHERE mbid = ANY($1::uuid[])', [ids]);
    return Object.fromEntries(rows.map(r => [r.mbid, r]));
  }

  async function saveRow(albumId, source, result, fields = {}) {
    await db.query(
      `INSERT INTO album_writeups (album_id, source, status, error, source_url, source_revision, summary, reception,
                                   reception_heading, ratings, genres, links, facts, license_note, fetched_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now())
       ON CONFLICT (album_id, source) DO UPDATE SET
         status = EXCLUDED.status, error = EXCLUDED.error, source_url = EXCLUDED.source_url,
         source_revision = EXCLUDED.source_revision, summary = EXCLUDED.summary, reception = EXCLUDED.reception,
         reception_heading = EXCLUDED.reception_heading, ratings = EXCLUDED.ratings, genres = EXCLUDED.genres,
         links = EXCLUDED.links, facts = EXCLUDED.facts, license_note = EXCLUDED.license_note, fetched_at = now()`,
      [albumId, source, result.status, result.error ?? null, fields.sourceUrl ?? null, fields.revision ?? null,
        fields.summary ?? null, fields.reception ?? null, fields.receptionHeading ?? null,
        JSON.stringify(fields.ratings ?? []), JSON.stringify(fields.genres ?? []),
        JSON.stringify(fields.links ?? {}), JSON.stringify({ ...fields.facts, version: WRITEUPS_VERSION }), fields.licenseNote ?? null],
    );
  }

  async function saveArtist(result) {
    await db.query(
      `INSERT INTO artists (mbid, name, type, origin, origin_source, summary, source_url, source_revision, status, error,
                            summary_lang, checked_version, fetched_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
       ON CONFLICT (mbid) DO UPDATE SET
         name = COALESCE(EXCLUDED.name, artists.name), type = COALESCE(EXCLUDED.type, artists.type),
         origin = EXCLUDED.origin, origin_source = EXCLUDED.origin_source, summary = EXCLUDED.summary,
         source_url = EXCLUDED.source_url, source_revision = EXCLUDED.source_revision,
         status = EXCLUDED.status, error = EXCLUDED.error, summary_lang = EXCLUDED.summary_lang,
         checked_version = EXCLUDED.checked_version, fetched_at = now()`,
      [result.mbid, result.name ?? null, result.type ?? null, result.origin ?? null, result.originSource ?? null,
        result.summary ?? null, result.sourceUrl ?? null, result.revision ?? null, result.status, result.error ?? null,
        result.summaryLang ?? null, WRITEUPS_VERSION],
    );
  }

  // The stored MusicBrainz row in collectMusicbrainz's shape.
  function mbFromRow(row) {
    if (!row) return null;
    return {
      status: row.status,
      links: row.links || {},
      genres: row.genres || [],
      firstReleaseDate: row.facts?.firstReleaseDate ?? null,
      artistMbid: row.facts?.artistMbid ?? null,
      title: row.facts?.title ?? null,
    };
  }

  // The article and everything that came with it. replace: the album was picked
  // again, so what's stored about its label and artist may be another album's.
  async function saveArticle(album, result, { replace = false } = {}) {
    const { entry } = result;
    // Stand-ins for a missing infobox: Wikidata's genres, else Deezer's.
    let otherGenres = [];
    if (result.status !== 'error' && !result.genres?.length) {
      otherGenres = entry?.genres.length ? entry.genres : await deezerGenres(album.deezer_id);
    }
    await saveRow(album.id, 'wikipedia', result, {
      sourceUrl: result.sourceUrl,
      revision: result.revision,
      summary: result.summary,
      reception: result.reception,
      receptionHeading: result.receptionHeading,
      ratings: result.ratings,
      genres: result.genres,
      links: {
        ...(entry?.discogsMasterId && { discogsMasterId: entry.discogsMasterId }),
        ...(entry?.allmusic && { allmusic: entry.allmusic }),
      },
      facts: {
        matchedBy: result.matchedBy ?? null, title: result.title ?? null, lang: result.lang ?? null, rejected: result.rejected ?? null,
        record: result.record ?? null, recordVersion: RECORD_VERSION,
        wikidata: entry?.qid ?? null, released: entry?.released ?? null, artistQid: entry?.artistQid ?? null, otherGenres,
      },
      licenseNote: result.licenseNote,
    });
    if (replace && result.status !== 'error') {
      // Whatever Wikidata doesn't have is looked up again by the extras.
      await db.query('UPDATE albums SET label = NULL, label_checked_at = NULL, artist_mbid = NULL WHERE id = $1', [album.id]);
    }
    if (!entry) return;
    // Fill gaps only. An unverified album waits for a person to pick its release.
    await db.query(
      `UPDATE albums SET
         musicbrainz_id   = COALESCE(musicbrainz_id, CASE WHEN verified AND NOT EXISTS (SELECT 1 FROM albums o WHERE o.musicbrainz_id = $2 AND o.id <> $1) THEN $2::uuid END),
         artist_mbid      = COALESCE(artist_mbid, $3::uuid),
         country          = COALESCE(country, $4),
         label            = COALESCE(label, $5),
         label_checked_at = CASE WHEN label IS NULL AND $5::text IS NOT NULL THEN now() ELSE label_checked_at END,
         updated_at       = now()
       WHERE id = $1`,
      [album.id, entry.musicbrainzId, entry.artistMbid, entry.country, entry.label?.slice(0, 200) ?? null],
    );
  }

  const lookupOf = album => ({
    artist: album.artist, title: album.title, country: album.country,
    deezerId: album.deezer_id, musicbrainzId: album.musicbrainz_id,
    // A guessed Spotify match could be another album.
    spotifyId: ['exact', 'manual'].includes(album.spotify_match) ? album.spotify_id : null,
  });

  // The main part: no MusicBrainz.
  async function runMain(albumId, { force }) {
    let album = await loadAlbum(albumId);
    if (!album) return;
    const rows = await loadRows(albumId);
    let artistQid = rows.wikipedia?.facts?.artistQid ?? null;

    // 1. The album, and its article.
    if (force || needsRun(rows.wikipedia)) {
      const result = await collectAlbum(lookupOf(album));
      await saveArticle(album, result, { replace: force });
      artistQid = result.entry?.artistQid ?? null;
      album = await loadAlbum(albumId);
    } else if (needsRecord(rows.wikipedia)) {
      // 1b. The record facts for an article stored before they were collected.
      try {
        const record = await collectRecord(rows.wikipedia.facts.title);
        await db.query(
          `UPDATE album_writeups SET facts = facts || $2::jsonb WHERE album_id = $1 AND source = 'wikipedia'`,
          [albumId, JSON.stringify({ record, recordVersion: RECORD_VERSION })],
        );
      } catch (error) {
        console.error(`Record facts for album ${albumId}:`, error.message);
      }
    }

    // 2. The album's year: the article's date, else MusicBrainz's first release (D3), else Wikidata's.
    await applyStoredYear(db, albumId);

    // 3. The artist (composer, for classical). Whoever Wikidata doesn't have is left to the extras.
    const mbid = album.artist_mbid;
    if (mbid && (force || artistNeedsRun((await loadArtists([mbid]))[mbid]))) {
      const artist = await collectArtist(mbid, { qid: artistQid });
      if (artist && artist.status !== 'none') await saveArtist(artist);
    }
  }

  // The extras: whatever is still missing that MusicBrainz might know.
  async function runExtras(albumId, { force }) {
    let album = await loadAlbum(albumId);
    if (!album) return;
    const rows = await loadRows(albumId);

    // 1. The release group's links and genres.
    if (force || needsRun(rows.musicbrainz, MUSICBRAINZ_VERSION)) {
      let mbFailed = null;
      if (album.verified && (!album.musicbrainz_id || !album.country)) {
        // No release group (or country) yet: run the usual enrichment once.
        try {
          await enrichAlbum(db, albumId);
          album = await loadAlbum(albumId);
        } catch (error) {
          if (!album.musicbrainz_id) mbFailed = error;
        }
      }
      const mb = album.musicbrainz_id
        ? await collectMusicbrainz(album.musicbrainz_id)
        : mbFailed ? { status: 'error', error: String(mbFailed.message).slice(0, 300) } : { status: 'none' };
      await saveRow(albumId, 'musicbrainz', mb, {
        sourceUrl: mb.sourceUrl,
        genres: mb.genres,
        links: mb.links,
        facts: { firstReleaseDate: mb.firstReleaseDate ?? null, artistMbid: mb.artistMbid ?? null, title: mb.title ?? null },
      });
      if (mb.status === 'ok' && mb.artistMbid && mb.artistMbid !== album.artist_mbid) {
        await db.query('UPDATE albums SET artist_mbid = $2 WHERE id = $1', [albumId, mb.artistMbid]);
        album.artist_mbid = mb.artistMbid;
      }
      // No article found without it, but it links to one: look again there.
      if (rows.wikipedia?.status === 'none' && (mb.links?.wikidata || mb.links?.wikipediaTitle)) {
        const result = await collectAlbum(lookupOf(album), mb);
        if (result.status === 'ok') await saveArticle(album, result);
        album = await loadAlbum(albumId);
      }
    }

    // 2. A label Wikidata didn't have, from the earliest official release (checked once; errors retry).
    if (album.musicbrainz_id && !album.label_checked_at) {
      try {
        const label = await musicbrainz.getReleaseGroupLabel(album.musicbrainz_id);
        await db.query('UPDATE albums SET label = $2, label_checked_at = now() WHERE id = $1', [albumId, label]);
      } catch (error) {
        console.error(`Label for album ${albumId}:`, error.message);
      }
    }
    await applyStoredYear(db, albumId);

    // 3. Classical performer, matched on MusicBrainz by name.
    let performerMbid = rows.performer?.facts?.mbid ?? null;
    if (album.performers && (force || needsRun(rows.performer, MUSICBRAINZ_VERSION))) {
      const performer = await findPerformer(album.performers);
      performerMbid = performer.mbid ?? null;
      await saveRow(albumId, 'performer', performer, { facts: { mbid: performerMbid, name: performer.name ?? null } });
    }

    // 4. Artists the main part didn't get, and the performer.
    const artistRows = await loadArtists([album.artist_mbid, performerMbid]);
    for (const mbid of [album.artist_mbid, performerMbid].filter(Boolean)) {
      if (artistNeedsRun(artistRows[mbid])) await saveArtist(await collectArtist(mbid, { askMusicbrainz: true }));
    }

    // 5. The album artist's other names (an outage leaves it for the next run).
    if (album.artist_mbid) {
      const row = (await loadArtists([album.artist_mbid]))[album.artist_mbid];
      if (row?.status === 'ok' && (force || circleNeedsRun(row))) {
        try {
          const { names, complete } = await collectCircle(album.artist_mbid, musicbrainz.getArtistRelations);
          // A partial list is shown, and gathered again on a later run.
          await db.query('UPDATE artists SET circle = $2, circle_version = $3 WHERE mbid = $1',
            [album.artist_mbid, JSON.stringify(names), complete ? CIRCLE_VERSION : 0]);
        } catch (error) {
          console.error(`Artist names for album ${albumId}:`, error.message);
        }
      }
    }
  }

  // Concurrent calls for one album share one run.
  function shared(running, run) {
    return (albumId, { force = false } = {}) => {
      if (running.has(albumId)) return running.get(albumId);
      const promise = run(albumId, { force }).finally(() => running.delete(albumId));
      running.set(albumId, promise);
      return promise;
    };
  }
  const ensureMain = shared(inFlight, runMain);
  const ensureExtras = shared(extrasInFlight, runExtras);

  // Fetches what's missing (and retries errors), extras last; force refetches everything.
  async function ensure(albumId, options) {
    await ensureMain(albumId, options);
    await ensureExtras(albumId, options);
  }

  function ensureInBackground(albumId) {
    ensure(albumId).catch(error => console.error(`Writeups for album ${albumId}:`, error.message));
  }

  // Album page load: start a fetch for anything missing or in error, without waiting.
  async function onPageLoad(albumId) {
    if (inFlight.has(albumId) || extrasInFlight.has(albumId)) return;
    const [album, rows] = await Promise.all([loadAlbum(albumId), loadRows(albumId)]);
    if (!album) return;
    const artistRows = await loadArtists([album.artist_mbid, rows.performer?.facts?.mbid]);
    const pending = needsRun(rows.wikipedia) || needsRecord(rows.wikipedia) || needsRun(rows.musicbrainz, MUSICBRAINZ_VERSION)
      || (album.performers && needsRun(rows.performer, MUSICBRAINZ_VERSION))
      || [album.artist_mbid, rows.performer?.facts?.mbid].filter(Boolean).some(id => artistNeedsRun(artistRows[id]))
      || circleNeedsRun(artistRows[album.artist_mbid]);
    if (pending) ensureInBackground(albumId);
  }

  // Genre chips, scene and classical flag, from what's stored.
  async function facts(albumId) {
    const album = await loadAlbum(albumId);
    if (!album) return null;
    const rows = await loadRows(albumId);
    const artists = await loadArtists([album.artist_mbid]);
    return deriveFacts({
      wikipediaGenres: rows.wikipedia?.status === 'ok' ? rows.wikipedia.genres : [],
      musicbrainzGenres: rows.musicbrainz?.status === 'ok' ? rows.musicbrainz.genres : [],
      otherGenres: rows.wikipedia?.facts?.otherGenres,
      firstReleaseDate: rows.musicbrainz?.facts?.firstReleaseDate ?? rows.wikipedia?.facts?.released,
      artistOrigin: artists[album.artist_mbid]?.origin,
      performers: album.performers,
    });
  }

  // For the rec prompt: on a first-ever run, wait up to 10 s for the fetch.
  async function factsForRecs(albumId) {
    const rows = await loadRows(albumId);
    if (!rows.wikipedia || inFlight.has(albumId)) {
      const pending = ensureMain(albumId).catch(() => {});
      await Promise.race([pending, new Promise(resolve => setTimeout(resolve, RECS_WAIT_MS))]);
    }
    return facts(albumId);
  }

  function artistView(row, role) {
    if (!row || row.status !== 'ok') return null;
    return {
      role, name: row.name, origin: row.origin, summary: row.summary, url: row.source_url,
      lang: row.summary ? row.summary_lang || 'en' : null,
    };
  }

  // The listener's plays under each of the artist's names, most played first
  // (names with no plays left out); null until the names are gathered.
  async function circlePlays(row) {
    if (!Array.isArray(row?.circle)) return null;
    const byKey = new Map();
    for (const c of row.circle) {
      const key = toKey(c.name);
      if (key && !byKey.has(key)) byKey.set(key, c);
    }
    if (!byKey.size) return [];
    const { rows } = await db.query(
      'SELECT artist_key, count(*)::int AS plays FROM scrobbles WHERE artist_key = ANY($1) GROUP BY artist_key',
      [[...byKey.keys()]],
    );
    return rows
      .map(r => ({ ...byKey.get(r.artist_key), plays: r.plays }))
      .sort((a, b) => b.plays - a.plays || (a.role === 'self' ? -1 : b.role === 'self' ? 1 : 0))
      .slice(0, CIRCLE_SHOWN)
      .map(({ name, role, plays }) => ({ name, role, plays }));
  }

  // Everything the Context tab shows. Waits for a main part already running, or
  // runs the first one if nothing is stored yet. Never waits for the extras.
  async function view(albumId) {
    if (inFlight.has(albumId)) await inFlight.get(albumId).catch(() => {});
    let rows = await loadRows(albumId);
    if (!rows.wikipedia) {
      await ensureMain(albumId).catch(error => console.error(`Writeups for album ${albumId}:`, error.message));
      rows = await loadRows(albumId);
    }
    const album = await loadAlbum(albumId);
    if (!album) return null;
    const performerMbid = rows.performer?.facts?.mbid ?? null;
    const artists = await loadArtists([album.artist_mbid, performerMbid]);
    const derived = await facts(albumId);
    const wiki = rows.wikipedia?.status === 'ok' ? rows.wikipedia : null;
    const mbLinks = rows.musicbrainz?.status === 'ok' ? rows.musicbrainz.links : {};
    const discogsMasterId = mbLinks.discogsMasterId || rows.wikipedia?.links?.discogsMasterId || null;

    const links = [];
    const wikiLang = wiki?.facts?.lang || 'en';
    if (wiki) links.push({ label: 'Wikipedia', url: wiki.source_url, lang: wikiLang });
    if (discogsMasterId) links.push({ label: 'Discogs', url: `https://www.discogs.com/master/${discogsMasterId}` });
    const allmusic = mbLinks.allmusic || rows.wikipedia?.links?.allmusic;
    if (allmusic) links.push({ label: 'AllMusic', url: allmusic });
    if (mbLinks.rym) links.push({ label: 'Rate Your Music', url: mbLinks.rym });
    links.push({ label: 'Last.fm', url: lastfmUrl(album.artist, album.title) });

    const start = (await db.query('SELECT where_to_start FROM album_context WHERE album_id = $1', [albumId])).rows[0];

    return {
      ...derived,
      ratings: wiki?.ratings || [],
      wikipedia: wiki && {
        title: wiki.facts?.title ?? null,
        lang: wikiLang,
        url: wiki.source_url,
        revision: wiki.source_revision,
        summary: wiki.summary,
        reception: wiki.reception,
        receptionHeading: wiki.reception_heading,
        license: wiki.license_note,
      },
      // The liner notes: label (MusicBrainz), the full first-release date, and
      // the record's credits, chart peaks and certifications (the article's infobox).
      label: album.label || null,
      // The article's date when it has one (it's the date its text gives), else MusicBrainz's first release, else Wikidata's.
      firstReleaseDate: wiki?.facts?.record?.released
        || (rows.musicbrainz?.status === 'ok' && rows.musicbrainz.facts?.firstReleaseDate)
        || rows.wikipedia?.facts?.released || null,
      record: wiki?.facts?.record ?? null,
      artist: artistView(artists[album.artist_mbid], derived.isClassical ? 'composer' : 'artist'),
      // Your plays under the artist's names (members, bands, aliases).
      circle: derived.isClassical ? null : await circlePlays(artists[album.artist_mbid]),
      performer: artistView(artists[performerMbid], 'performer'),
      // Without a stored ID the live request searches by name (not for unverified names).
      hasDiscogs: Boolean(discogs?.configured && (discogsMasterId || album.verified)),
      links,
      startWith: start?.where_to_start ?? null,
      fetchedAt: rows.wikipedia?.fetched_at ?? null,
      // Why the album might have no article: shown on the page as a short note.
      sources: { wikipedia: rows.wikipedia?.status ?? null },
      verified: Boolean(album.verified),
    };
  }

  // Live Discogs data for the album, or null (no token, not on Discogs, or an
  // error), with the catalogue number that goes with the album's label.
  async function discogsFor(albumId) {
    if (!discogs?.configured) return null;
    const [album, rows] = await Promise.all([loadAlbum(albumId), loadRows(albumId)]);
    if (!album) return null;
    try {
      const masterId = (rows.musicbrainz?.status === 'ok' && rows.musicbrainz.links?.discogsMasterId)
        || rows.wikipedia?.links?.discogsMasterId
        || (album.verified ? await discogs.find(album.artist, album.title) : null);
      const data = masterId && await discogs.master(masterId);
      return data ? { ...data, catalogue: catalogueFor(data.labels, album.label) } : null;
    } catch (error) {
      console.error(`Discogs for album ${albumId}:`, error.message);
      return null;
    }
  }

  // Shelf albums (not archived) whose main part needs a fetch: never fetched,
  // in error, a "none" from an older matcher, or no record facts. Newest first.
  async function albumsToSweep() {
    const { rows } = await db.query(
      `SELECT s.album_id FROM shelf_entries s
         LEFT JOIN album_writeups w ON w.album_id = s.album_id AND w.source = 'wikipedia'
        WHERE s.archived_at IS NULL AND (
          w.album_id IS NULL OR w.status = 'error'
          OR (w.status = 'none' AND COALESCE((w.facts->>'version')::int, 1) < $1)
          OR (w.status = 'ok' AND COALESCE(w.facts->>'lang', 'en') = 'en' AND w.facts->>'title' IS NOT NULL
              AND COALESCE((w.facts->>'recordVersion')::int, 0) < $2)
        )
        ORDER BY s.added_at DESC, s.album_id DESC`,
      [WRITEUPS_VERSION, RECORD_VERSION],
    );
    return rows.map(r => Number(r.album_id));
  }

  // Shelf albums still missing something only the extras can fill.
  async function extrasToSweep() {
    const { rows } = await db.query(
      `SELECT s.album_id FROM shelf_entries s
         JOIN albums a ON a.id = s.album_id
         LEFT JOIN artists ar ON ar.mbid = a.artist_mbid
        WHERE s.archived_at IS NULL AND (
          NOT EXISTS (SELECT 1 FROM album_writeups w WHERE w.album_id = s.album_id AND w.source = 'musicbrainz')
          OR EXISTS (SELECT 1 FROM album_writeups w WHERE w.album_id = s.album_id AND w.source IN ('musicbrainz', 'performer')
                       AND (w.status = 'error' OR (w.status = 'none' AND COALESCE((w.facts->>'version')::int, 1) < $1)))
          OR (a.musicbrainz_id IS NOT NULL AND a.label_checked_at IS NULL)
          OR (a.artist_mbid IS NOT NULL AND (ar.mbid IS NULL OR ar.status = 'error'
               OR (ar.summary IS NULL AND ar.checked_version < $2) OR (ar.status = 'ok' AND ar.circle_version < $3)))
        )
        ORDER BY s.added_at DESC, s.album_id DESC`,
      [MUSICBRAINZ_VERSION, WRITEUPS_VERSION, CIRCLE_VERSION],
    );
    return rows.map(r => Number(r.album_id));
  }

  // Two sweeps, so a busy MusicBrainz never holds up an article.
  const mainSweep = createSweep({ pending: albumsToSweep, ensure: ensureMain });
  const extrasSweep = createSweep({ name: 'Extras sweep', pending: extrasToSweep, ensure: ensureExtras, firstMs: EXTRAS_SWEEP_FIRST_MS });
  function start() {
    mainSweep.start();
    extrasSweep.start();
  }

  return { ensure, ensureInBackground, onPageLoad, facts, factsForRecs, view, discogsFor, start };
}

module.exports = {
  createWriteups, lastfmUrl, needsRun, needsRecord, artistNeedsRun, circleNeedsRun,
  WRITEUPS_VERSION, RECORD_VERSION, CIRCLE_VERSION,
};
