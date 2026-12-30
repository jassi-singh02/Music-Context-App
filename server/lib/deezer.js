// Deezer public API: no key needed. Limit is 50 requests per 5 seconds; it
// reports errors (including quota) as HTTP 200 with an `error` object.
const { fetchJson, UpstreamError } = require('./http');
const { stripEdition } = require('./normalize');

const BASE = 'https://api.deezer.com';
const CLASSICAL_GENRE_ID = 98;

async function deezerGet(path, params = {}) {
  const query = new URLSearchParams(params);
  const data = await fetchJson(`${BASE}${path}${query.size ? `?${query}` : ''}`, { timeoutMs: 8000 });
  if (data.error) {
    throw new UpstreamError(`Deezer: ${data.error.message || data.error.type || 'error'}`);
  }
  return data;
}

function yearFrom(dateString) {
  const year = Number(String(dateString || '').slice(0, 4));
  return year >= 1000 && year <= 2100 ? year : null;
}

async function searchAlbums(query, limit = 10) {
  const data = await deezerGet('/search/album', { q: query, limit: String(limit) });
  return (data.data || []).map(album => ({
    source: 'deezer',
    id: String(album.id),
    title: album.title,
    artist: album.artist?.name ?? '',
    year: null, // album search results carry no release date
    coverUrl: album.cover_medium || null,
    recordType: album.record_type || null,
    trackCount: album.nb_tracks ?? null,
  }));
}

async function getAlbum(id) {
  const album = await deezerGet(`/album/${id}`);
  const genreIds = (album.genres?.data || []).map(g => g.id);
  const isClassical = genreIds.includes(CLASSICAL_GENRE_ID) || album.genre_id === CLASSICAL_GENRE_ID;
  return {
    deezerId: String(album.id),
    title: album.title,
    artist: album.artist?.name ?? '',
    year: yearFrom(album.release_date),
    coverUrl: album.cover_xl || album.cover_big || null,
    upc: album.upc || null,
    isClassical,
    performers: isClassical
      ? (album.contributors || []).map(c => c.name).filter(Boolean).join(', ') || null
      : null,
    tracklist: (album.tracks?.data || []).map((track, index) => ({
      position: index + 1,
      // "Europe Endless (2009 Remaster)" -> "Europe Endless"; classical keeps full titles.
      title: isClassical ? track.title : stripEdition(track.title),
      duration: track.duration ?? null,
    })),
  };
}

// The album's genres as Deezer names them ("Rap/Hip Hop" → "Hip Hop"): broad, but nearly always there.
async function getGenres(id) {
  const album = await deezerGet(`/album/${id}`);
  return (album.genres?.data || []).map(g => String(g.name || '').split('/').pop().trim()).filter(Boolean);
}

module.exports = { searchAlbums, getAlbum, getGenres };
