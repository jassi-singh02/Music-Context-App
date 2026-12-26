// Finds an album's Spotify album id. Code supplies the facts:
//   1. UPC (from Deezer) → exact, once GET /albums confirms the UPC;
//   2. album:"…" artist:"…" accepted on an exact normalized name → exact;
//   3. Spotify's best plain-search result → guess, but only when its artist
//      or its title matches what we searched for (a guess, not a random album);
//   4. otherwise none.
// Guesses are marked as such on the album page and can be fixed by hand.
const { stripEdition } = require('./normalize');
const { matchKey, findConfident } = require('./resolver');

const ALBUM_TYPES = ['album', 'compilation'];

const stripZeros = upc => String(upc || '').replace(/\D/g, '').replace(/^0+/, '');
const quote = value => String(value).replace(/"/g, '');

// Albums before singles and EPs, keeping Spotify's order within each, so a
// title-track single never wins over its album.
function albumsFirst(items) {
  const isAlbum = item => ALBUM_TYPES.includes(item.album_type);
  return [...items.filter(isAlbum), ...items.filter(item => !isAlbum(item))];
}

// One candidate per credited artist, in the resolver's { id, artist, title } shape.
function toCandidates(items) {
  return albumsFirst(items).flatMap(item =>
    (item.artists || []).map(artist => ({ id: item.id, artist: artist.name || '', title: item.name || '' })));
}

function byUpc(albums, upc) {
  const wanted = stripZeros(upc);
  if (!wanted) return null;
  return albums.find(album => album && stripZeros(album.external_ids?.upc) === wanted) ?? null;
}

// Plain-search guess: the first result whose artist matches, else the first
// whose title matches. Loose on purpose ("contains"), since exact names were
// already tried; nothing at all in common means no guess.
function pickGuess(items, artist, title) {
  const artistKey = matchKey(artist);
  const titleKey = matchKey(stripEdition(title));
  const loose = (a, b) => Boolean(a && b) && (a.includes(b) || b.includes(a));
  const ordered = albumsFirst(items);
  const artistHit = item => (item.artists || []).some(a => loose(matchKey(a.name), artistKey));
  const titleHit = item => loose(matchKey(stripEdition(item.name)), titleKey);
  return ordered.find(item => artistHit(item) && titleHit(item))
    ?? ordered.find(artistHit)
    ?? ordered.find(titleHit)
    ?? null;
}

// { spotifyId, match: 'exact' | 'guess' | 'none', via: 'upc' | 'name' | 'search' | null }.
// Upstream errors propagate, so the caller can leave the album unchecked and retry.
async function matchAlbum(spotify, { artist, title, upc }) {
  if (stripZeros(upc)) {
    const variants = [...new Set([String(upc).replace(/\D/g, ''), stripZeros(upc)])];
    for (const value of variants) {
      const items = await spotify.searchAlbums(`upc:${value}`, 5);
      if (!items.length) continue;
      const confirmed = byUpc(await spotify.getAlbums(items.map(item => item.id)), upc);
      if (confirmed) return { spotifyId: confirmed.id, match: 'exact', via: 'upc' };
    }
  }

  const bare = stripEdition(title);
  const named = await spotify.searchAlbums(`album:"${quote(bare)}" artist:"${quote(artist)}"`);
  const exact = findConfident(toCandidates(named), artist, title);
  if (exact) return { spotifyId: exact.id, match: 'exact', via: 'name' };

  const plain = await spotify.searchAlbums(`${artist} ${bare}`);
  const guess = pickGuess([...named, ...plain], artist, title);
  if (guess) return { spotifyId: guess.id, match: 'guess', via: 'search' };
  return { spotifyId: null, match: 'none', via: null };
}

// Search results as candidates for "Wrong album?": [{ id, title, artist, year, coverUrl, type, totalTracks, url }].
function toChoice(item) {
  const images = [...(item.images || [])].sort((a, b) => (a.width || 0) - (b.width || 0));
  const small = images.find(image => (image.width || 0) >= 200) ?? images[images.length - 1];
  const year = Number(String(item.release_date || '').slice(0, 4));
  return {
    id: item.id,
    title: item.name,
    artist: (item.artists || []).map(a => a.name).join(', '),
    year: year >= 1000 ? year : null,
    coverUrl: small?.url ?? null,
    type: item.album_type ?? null,
    totalTracks: item.total_tracks ?? null,
    url: `https://open.spotify.com/album/${item.id}`,
  };
}

module.exports = { matchAlbum, pickGuess, byUpc, toCandidates, albumsFirst, toChoice, stripZeros };
