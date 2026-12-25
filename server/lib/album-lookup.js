// An album page for a name you've heard (a Last.fm spelling), on your shelf or
// not. Finds the album the app already has, or makes its row from a confident
// Deezer match, without putting it on the shelf. A name with no confident match
// makes no row: its candidates come back for a person to pick from, so
// browsing never fills the albums table with guesses.
const { prepareAlbum, upsertAlbum } = require('./resolver');
const { stripEdition, toKey } = require('./normalize');
const { ValidationError } = require('./shelf-rules');

const MAX_FIELD = 200;
const PICK_SOURCES = new Set(['deezer', 'musicbrainz']);

function cleanName(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`${field} is required`);
  const trimmed = value.trim();
  if (trimmed.length > MAX_FIELD) throw new ValidationError(`${field} must be ${MAX_FIELD} characters or fewer`);
  return trimmed;
}

const keysOf = (artist, title) => [toKey(artist), toKey(stripEdition(title))];

// The album already stored under this name (its own, or a remembered Last.fm
// spelling), or null. Same matching as upsertAlbum and rememberLastfmName.
async function findKnown(db, artist, title) {
  const { rows } = await db.query(
    `SELECT id FROM (
       SELECT a.id, 0 AS rank, a.verified FROM albums a
        WHERE a.artist_key = $1 AND a.title_key = $2 AND a.performers IS NULL
       UNION ALL
       SELECT x.album_id, 1, a.verified FROM lastfm_aliases x JOIN albums a ON a.id = x.album_id
        WHERE x.artist_key = $1 AND x.title_key = $2
     ) found
     ORDER BY verified DESC, rank, id LIMIT 1`,
    keysOf(artist, title),
  );
  return rows[0] ? Number(rows[0].id) : null;
}

// onSaved(albumId) runs after a row is made or matched from outside data (the
// server starts the album's writeups there).
function createAlbumLookup({ db, prepare = prepareAlbum, upsert = upsertAlbum, onSaved = () => {} }) {
  async function save(data, name) {
    const albumId = Number(await db.transaction(async client => {
      const id = await upsert(client, data);
      // Remember the Last.fm spelling, so the next visit is a lookup and its plays count.
      if (name) {
        await client.query(
          'INSERT INTO lastfm_aliases (album_id, artist_key, title_key) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [id, ...keysOf(name.artist, name.title)],
        );
      }
      return id;
    }));
    onSaved(albumId);
    return albumId;
  }

  // { albumId, fetched } for a known or confidently matched name (fetched: matched just now), else
  // { albumId: null, candidates }.
  async function resolveName(rawArtist, rawTitle) {
    const artist = cleanName(rawArtist, 'Artist');
    const title = cleanName(rawTitle, 'Title');
    const known = await findKnown(db, artist, title);
    if (known) return { albumId: known, fetched: false };
    const data = await prepare({ source: 'lastfm', artist, title });
    if (!data.verified) return { albumId: null, candidates: data.matchCandidates ?? [] };
    return { albumId: await save(data, { artist, title }), fetched: true };
  }

  // A release picked by hand (Deezer or MusicBrainz), for the name it was picked for (optional).
  async function resolvePick(pick, name = null) {
    if (!pick || !PICK_SOURCES.has(pick.source)) throw new ValidationError('Pick a Deezer or MusicBrainz release');
    const cleaned = name?.artist || name?.title
      ? { artist: cleanName(name.artist, 'Artist'), title: cleanName(name.title, 'Title') }
      : null;
    const data = await prepare(pick);
    return { albumId: await save(data, cleaned), fetched: true };
  }

  return { resolveName, resolvePick };
}

module.exports = { createAlbumLookup, findKnown };
