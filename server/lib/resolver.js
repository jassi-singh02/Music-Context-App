// Turns a pick (a Deezer or MusicBrainz candidate, or a typed artist + title)
// into an album row. Code supplies the facts; nothing here comes from a model.
const deezer = require('./deezer');
const musicbrainz = require('./musicbrainz');
const { stripEdition, toKey } = require('./normalize');
const { ValidationError } = require('./shelf-rules');

const DEEZER_ID = /^\d{1,15}$/;
const MAX_FIELD = 200;

function cleanField(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`${field} is required`);
  const trimmed = value.trim();
  if (trimmed.length > MAX_FIELD) throw new ValidationError(`${field} must be ${MAX_FIELD} characters or fewer`);
  return trimmed;
}

// Fetches canonical metadata for a pick. Runs before any DB transaction.
async function prepareAlbum(pick) {
  if (!pick || typeof pick !== 'object') throw new ValidationError('A pick is required');

  if (pick.source === 'deezer') {
    if (!DEEZER_ID.test(String(pick.id))) throw new ValidationError('Invalid Deezer id');
    const album = await deezer.getAlbum(pick.id);
    const title = album.isClassical ? album.title : stripEdition(album.title);
    // Deezer's date is often a reissue's: it's kept, never shown. The year
    // waits for Wikipedia or MusicBrainz (D3, lib/album-years.js).
    return {
      artist: album.artist,
      title,
      year: null,
      deezerYear: album.year,
      coverUrl: album.coverUrl,
      deezerId: album.deezerId,
      musicbrainzId: null,
      upc: album.upc,
      performers: album.performers,
      tracklist: album.tracklist,
      isClassical: album.isClassical,
      verified: true,
    };
  }

  if (pick.source === 'musicbrainz') {
    if (!musicbrainz.MBID.test(String(pick.id))) throw new ValidationError('Invalid MusicBrainz id');
    const rg = await musicbrainz.getReleaseGroup(pick.id);
    return {
      artist: rg.artist,
      title: rg.title,
      year: rg.year,
      coverUrl: rg.coverUrl,
      deezerId: null,
      musicbrainzId: rg.id,
      upc: null,
      performers: null,
      tracklist: null,
      isClassical: false,
      verified: true,
    };
  }

  if (pick.source === 'lastfm') {
    return prepareFromName(cleanField(pick.artist, 'Artist'), cleanField(pick.title, 'Title'));
  }

  if (pick.source === 'manual') {
    return {
      artist: cleanField(pick.artist, 'Artist'),
      title: cleanField(pick.title, 'Title'),
      year: null,
      coverUrl: null,
      deezerId: null,
      musicbrainzId: null,
      upc: null,
      performers: null,
      tracklist: null,
      isClassical: false,
      verified: false,
    };
  }

  throw new ValidationError('Unknown pick source');
}

// The automatic path accepts a search result only when artist and title both
// match after normalization. Self-titled albums need more care: Last.fm says
// "Weezer / Weezer" while Deezer calls the debut "Weezer (Blue Album)", so an
// exact "Weezer" (a later release) would be the wrong album. For a self-titled
// name, another "<title> (...)" album by the artist makes it ambiguous: no match.
// Looser than toKey, for matching only: "De-Loused" = "Deloused",
// "The Freestyle Fellowship" = "Freestyle Fellowship".
function matchKey(value) {
  return toKey(value).replace(/^the /, '').replace(/ /g, '');
}

function findConfident(results, artist, title) {
  const artistKey = matchKey(artist);
  const wanted = stripEdition(title);
  const titleKey = matchKey(wanted);
  const sameArtist = results.filter(c => matchKey(c.artist) === artistKey);
  // Prefer the plain release over a deluxe/remaster edition (no bonus tracks).
  const matches = sameArtist.filter(c => matchKey(stripEdition(c.title)) === titleKey);
  const match = matches.find(c => stripEdition(c.title) === c.title) ?? matches[0];
  if (!match) return null;
  if (titleKey !== artistKey) return match;
  const prefix = `${wanted.toLowerCase()} (`;
  const ambiguous = sameArtist.some(c => c !== match && stripEdition(c.title).toLowerCase().startsWith(prefix));
  return ambiguous ? null : match;
}

// Candidates for an unverified album: deduplicated, with exact title matches
// first (so a composer-credited classical album lists the real recordings).
function rankCandidates(lists, title, limit = 5) {
  const titleKey = toKey(stripEdition(title));
  const seen = new Set();
  const all = [];
  for (const c of lists.flat()) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    all.push(c);
  }
  const isMatch = c => toKey(stripEdition(c.title)) === titleKey;
  return [...all.filter(isMatch), ...all.filter(c => !isMatch(c))].slice(0, limit);
}

// Automatic path (Last.fm charts, later recs and chart imports): search Deezer
// and accept only a confident match. Otherwise the album is saved unverified,
// with the best results attached as candidates to pick from on the album page.
async function prepareFromName(artist, title) {
  const bare = stripEdition(title);
  let results = [];
  let byTitle = [];
  try {
    results = await deezer.searchAlbums(`artist:"${artist.replace(/"/g, '')}" album:"${bare.replace(/"/g, '')}"`, 8);
    if (results.length === 0) results = await deezer.searchAlbums(`${artist} ${bare}`, 8);
    const confident = findConfident(results, artist, title);
    if (confident) return prepareAlbum({ source: 'deezer', id: confident.id });
    // No confident match: the title alone catches transliterated artist names
    // and classical albums credited to the composer.
    byTitle = await deezer.searchAlbums(bare, 8);
  } catch (error) {
    console.error('Automatic match search failed:', error.message);
  }

  return {
    artist, title, year: null, coverUrl: null, deezerId: null, musicbrainzId: null, upc: null,
    performers: null, tracklist: null, isClassical: false, verified: false,
    matchCandidates: rankCandidates([results, byTitle], title),
  };
}

// Finds the existing row for this album (same Deezer id, same release group, or
// same normalized artist + title for non-classical), or inserts one. Returns the album id.
// data.year is MusicBrainz's year (a confirmed one) or null; data.deezerYear is Deezer's.
async function upsertAlbum(client, data) {
  const artistKey = toKey(data.artist);
  const titleKey = toKey(stripEdition(data.title));

  let existing = null;
  if (data.deezerId) {
    existing = (await client.query('SELECT id FROM albums WHERE deezer_id = $1', [data.deezerId])).rows[0];
  }
  if (!existing && data.musicbrainzId) {
    existing = (await client.query('SELECT id FROM albums WHERE musicbrainz_id = $1', [data.musicbrainzId])).rows[0];
  }
  // Classical recordings share titles across performers, so they never merge by name.
  if (!existing && !data.isClassical) {
    existing = (await client.query(
      `SELECT id FROM albums WHERE artist_key = $1 AND title_key = $2 AND performers IS NULL
       ORDER BY verified DESC, id LIMIT 1`,
      [artistKey, titleKey],
    )).rows[0];
  }

  if (existing) {
    // Fill gaps only; never overwrite facts already stored.
    await client.query(
      `UPDATE albums SET
         deezer_id      = COALESCE(deezer_id, $2),
         musicbrainz_id = COALESCE(musicbrainz_id, $3),
         -- A MusicBrainz year, unless the Wikipedia article's is stored (D3).
         year           = CASE WHEN $4::smallint IS NOT NULL AND year_source IS DISTINCT FROM 'wikipedia' THEN $4::smallint ELSE year END,
         year_source    = CASE WHEN $4::smallint IS NOT NULL AND year_source IS DISTINCT FROM 'wikipedia' THEN 'musicbrainz' ELSE year_source END,
         cover_url      = COALESCE(cover_url, $5),
         upc            = COALESCE(upc, $6),
         tracklist      = COALESCE(tracklist, $7),
         verified       = verified OR $8,
         deezer_year    = COALESCE(deezer_year, $9),
         updated_at     = now()
       WHERE id = $1
         AND ($2::bigint IS NULL OR NOT EXISTS (SELECT 1 FROM albums o WHERE o.deezer_id = $2 AND o.id <> $1))
         AND ($3::uuid IS NULL OR NOT EXISTS (SELECT 1 FROM albums o WHERE o.musicbrainz_id = $3 AND o.id <> $1))`,
      [existing.id, data.deezerId, data.musicbrainzId, data.year ?? null, data.coverUrl, data.upc,
        data.tracklist ? JSON.stringify(data.tracklist) : null, data.verified, data.deezerYear ?? null],
    );
    return existing.id;
  }

  const inserted = await client.query(
    `INSERT INTO albums (artist, title, artist_key, title_key, year, cover_url, deezer_id, musicbrainz_id,
                         upc, performers, tracklist, verified, year_source, deezer_year)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING id`,
    [data.artist, data.title, artistKey, titleKey, data.year ?? null, data.coverUrl, data.deezerId, data.musicbrainzId,
      data.upc, data.performers, data.tracklist ? JSON.stringify(data.tracklist) : null, data.verified,
      data.year ? 'musicbrainz' : null, data.deezerYear ?? null],
  );
  return inserted.rows[0].id;
}

// The album's release group on MusicBrainz, or null. If the title as given
// finds nothing, it tries once more without a trailing bracketed part, for
// reissue labels the edition rules don't know ("Shahen-Shah (Real World
// Gold)" → "Shahen-Shah"). Never when that leaves just the artist's name:
// "Weezer (Blue Album)" must not become "Weezer", a different album.
// allowEp: false for full-length albums (7+ tracks), so they never link to a same-titled EP.
async function findAlbumReleaseGroup(artist, title, { allowEp = true } = {}) {
  const options = { titleKey: t => toKey(stripEdition(t)), allowEp };
  const bare = stripEdition(title);
  const found = await musicbrainz.findReleaseGroup(artist, bare, options);
  if (found) return found;
  const shorter = shorterTitle(bare, artist);
  return shorter ? musicbrainz.findReleaseGroup(artist, shorter, options) : null;
}

// The title without one trailing (…) or […], or null if there's none or
// what's left is empty or the artist's name.
function shorterTitle(title, artist) {
  const shorter = title.replace(/\s*[([][^)\]]*[)\]]\s*$/, '').trim();
  if (!shorter || shorter === title) return null;
  return matchKey(shorter) === matchKey(artist) ? null : shorter;
}

// Albums that need enrichment are retried at most this often (failures are
// usually MusicBrainz throttling).
const ENRICH_RETRY_MS = 10 * 60 * 1000;
const lastEnrichAttempt = new Map();

function needsEnrichment(album) {
  return album.verified && (!album.musicbrainzId || !album.country);
}

// Fire-and-forget enrichment with per-album throttling.
function enrichInBackground(db, albumId) {
  const last = lastEnrichAttempt.get(albumId);
  if (last && Date.now() - last < ENRICH_RETRY_MS) return;
  lastEnrichAttempt.set(albumId, Date.now());
  enrichAlbum(db, albumId).catch(error => console.error(`Enrich album ${albumId}:`, error.message));
}

// Background step after a save: link the MusicBrainz release group (and its
// year) and the artist's country. Slow (1 req/s limit), so it never blocks a response.
async function enrichAlbum(db, albumId) {
  const row = (await db.query(
    `SELECT id, artist, title, musicbrainz_id, country, verified,
            CASE WHEN jsonb_typeof(tracklist) = 'array' THEN jsonb_array_length(tracklist) ELSE 0 END AS track_count
     FROM albums WHERE id = $1`,
    [albumId],
  )).rows[0];
  if (!row || !row.verified || (row.musicbrainz_id && row.country)) return;

  const rg = row.musicbrainz_id
    ? await musicbrainz.getReleaseGroup(row.musicbrainz_id)
    : await findAlbumReleaseGroup(row.artist, row.title, { allowEp: row.track_count < 7 });
  if (!rg) return;

  const country = row.country || await musicbrainz.getArtistCountry(rg.artistId);
  await db.query(
    `UPDATE albums SET
       musicbrainz_id = COALESCE(musicbrainz_id, CASE WHEN EXISTS (SELECT 1 FROM albums o WHERE o.musicbrainz_id = $2 AND o.id <> $1) THEN NULL ELSE $2::uuid END),
       country        = COALESCE(country, $3),
       -- The release group's first date confirms a year (D3), unless the Wikipedia
       -- article's is stored: that one wins (lib/album-years.js).
       year           = CASE WHEN year_source = 'wikipedia' THEN year ELSE COALESCE($4::smallint, year) END,
       year_source    = CASE WHEN year_source = 'wikipedia' THEN year_source
                             WHEN $4::smallint IS NOT NULL THEN 'musicbrainz' ELSE year_source END,
       updated_at     = now()
     WHERE id = $1`,
    [albumId, rg.id, country, rg.year],
  );
}

module.exports = { matchKey, shorterTitle, findAlbumReleaseGroup, findConfident, rankCandidates, prepareAlbum, prepareFromName, upsertAlbum, enrichAlbum, enrichInBackground, needsEnrichment };
