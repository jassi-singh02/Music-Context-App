const { fetchJson, UpstreamError } = require('./http');

const VALID_PERIODS = ['7day', '1month', '3month', '6month', '12month', 'overall'];
const PERIOD_LABELS = {
  '7day': 'Last 7 days',
  '1month': 'Last month',
  '3month': 'Last 3 months',
  '6month': 'Last 6 months',
  '12month': 'Last 12 months',
  overall: 'All time',
};

function isValidPeriod(period) {
  return VALID_PERIODS.includes(period);
}

// Last.fm returns an object instead of an array when there's exactly one item.
function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

// Last.fm's largest cover, if it's a real https image (an empty string or its
// grey star placeholder otherwise).
const PLACEHOLDER = '2a96cbd8b46e442fc41c2b86b821562f';
function coverUrl(images) {
  const sizes = asArray(images)
  const url = (sizes.find(i => i?.size === 'extralarge') || sizes[sizes.length - 1])?.['#text'];
  if (typeof url !== 'string' || !url.startsWith('https://') || url.includes(PLACEHOLDER) || url.length > 500) return null;
  return url;
}

function createLastfmClient({ apiKey, username }) {
  async function call(params, { timeoutMs } = {}) {
    const query = new URLSearchParams({ ...params, api_key: apiKey, format: 'json' });
    let data;
    try {
      data = await fetchJson(`https://ws.audioscrobbler.com/2.0/?${query}`, timeoutMs ? { timeoutMs } : {});
    } catch (error) {
      // Last.fm reports its own errors as JSON with an HTTP error status.
      const message = error.body?.message;
      throw new UpstreamError(message ? `Last.fm: ${message}` : error.message, { status: error.status, body: error.body });
    }
    if (data.error) {
      throw new UpstreamError(`Last.fm: ${data.message || 'unknown error'}`, { body: data });
    }
    return data;
  }

  async function getTopAlbums(period, limit) {
    if (!isValidPeriod(period)) throw new Error(`Invalid period: ${period}`);
    const data = await call({ method: 'user.gettopalbums', user: username, period, limit: String(limit) });
    return asArray(data.topalbums?.album);
  }

  // One page of the all-time album library (up to 1000 albums per page).
  // Returns { albums: [{ artist, title, playcount }], totalPages }.
  async function getLibraryPage(page) {
    const data = await call(
      { method: 'user.gettopalbums', user: username, period: 'overall', limit: '1000', page: String(page) },
      { timeoutMs: 30_000 },
    );
    const albums = asArray(data.topalbums?.album)
      .map(a => ({ artist: a.artist?.name, title: a.name, playcount: Number(a.playcount), imageUrl: coverUrl(a.image) }))
      .filter(a => a.artist && a.title && Number.isInteger(a.playcount) && a.playcount >= 0);
    return { albums, totalPages: Number(data.topalbums?.['@attr']?.totalPages) || 1 };
  }

  // One page (up to 200) of your scrobbles, newest first, optionally between
  // two times (unix seconds). Skips the "now playing" row, which has no date.
  // Returns { scrobbles: [{ artist, album, track, playedAt }], totalPages }.
  async function getRecentTracksPage({ page = 1, from = null, to = null } = {}) {
    const params = { method: 'user.getrecenttracks', user: username, limit: '200', page: String(page) };
    if (from !== null) params.from = String(from);
    if (to !== null) params.to = String(to);
    const data = await call(params, { timeoutMs: 30_000 });
    const scrobbles = asArray(data.recenttracks?.track)
      .filter(t => !t?.['@attr']?.nowplaying && t?.date?.uts)
      .map(t => ({
        artist: t.artist?.['#text'] || t.artist?.name,
        album: t.album?.['#text'] || '',
        track: t.name,
        playedAt: new Date(Number(t.date.uts) * 1000),
      }))
      .filter(t => typeof t.artist === 'string' && t.artist && typeof t.track === 'string' && t.track
        && !Number.isNaN(t.playedAt.getTime()));
    return { scrobbles, totalPages: Number(data.recenttracks?.['@attr']?.totalPages) || 0 };
  }

  // Track count of an album as Last.fm lists it; 0 when Last.fm doesn't know.
  async function getTrackCount(artist, title) {
    try {
      const data = await call({ method: 'album.getinfo', artist, album: title, autocorrect: '0' });
      return asArray(data.album?.tracks?.track).length;
    } catch (error) {
      // Error 6: album not found. Anything else is a real failure.
      if (error.body?.error === 6) return 0;
      throw error;
    }
  }

  // Artists Last.fm calls similar, most similar first. [] when it doesn't know the artist.
  async function getSimilarArtists(artist, limit = 6) {
    try {
      const data = await call({ method: 'artist.getsimilar', artist: String(artist).slice(0, 200), limit: String(limit), autocorrect: '1' });
      return asArray(data.similarartists?.artist).map(a => a?.name).filter(name => typeof name === 'string' && name);
    } catch (error) {
      if (error.body?.error === 6) return [];
      throw error;
    }
  }

  // An artist's albums by global plays: [{ artist, title, playcount }].
  async function getArtistTopAlbums(artist, limit = 5) {
    try {
      const data = await call({ method: 'artist.gettopalbums', artist: String(artist).slice(0, 200), limit: String(limit), autocorrect: '1' });
      return asArray(data.topalbums?.album)
        .map(a => ({ artist: a.artist?.name || artist, title: a.name, playcount: Number(a.playcount) || 0 }))
        .filter(a => typeof a.title === 'string' && a.title && a.title !== '(null)');
    } catch (error) {
      if (error.body?.error === 6) return [];
      throw error;
    }
  }

  // All Last.fm listeners' totals for an album: { listeners, playcount }, or null when Last.fm doesn't know it.
  async function getAlbumInfo(artist, title) {
    try {
      const data = await call({ method: 'album.getinfo', artist: String(artist).slice(0, 200), album: String(title).slice(0, 300), autocorrect: '1' });
      const listeners = Number(data.album?.listeners);
      const playcount = Number(data.album?.playcount);
      return Number.isFinite(listeners) && Number.isFinite(playcount) ? { listeners, playcount } : null;
    } catch (error) {
      if (error.body?.error === 6) return null;
      throw error;
    }
  }

  // One page (up to 1000) of an artist's tracks by all listeners, every spelling
  // Last.fm has filed separately: { tracks: [{ name, playcount }], totalPages },
  // or null when Last.fm doesn't know the artist.
  async function getArtistTopTracksPage(artist, page = 1) {
    try {
      const data = await call(
        { method: 'artist.gettoptracks', artist: String(artist).slice(0, 200), limit: '1000', page: String(page), autocorrect: '1' },
        { timeoutMs: 30_000 },
      );
      const tracks = asArray(data.toptracks?.track)
        .map(t => ({ name: t?.name, playcount: Number(t?.playcount) }))
        .filter(t => typeof t.name === 'string' && t.name && Number.isFinite(t.playcount) && t.playcount >= 0);
      return { tracks, totalPages: Number(data.toptracks?.['@attr']?.totalPages) || 1 };
    } catch (error) {
      if (error.body?.error === 6) return null;
      throw error;
    }
  }

  return {
    getTopAlbums, getLibraryPage, getRecentTracksPage, getTrackCount, getSimilarArtists, getArtistTopAlbums,
    getAlbumInfo, getArtistTopTracksPage,
  };
}

module.exports = { createLastfmClient, isValidPeriod, VALID_PERIODS, PERIOD_LABELS };
