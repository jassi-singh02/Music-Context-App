// Spotify Web API. The catalogue (S1) uses the app's own key through the
// Client Credentials flow, no login; playlists and the library (S3) use your
// login (spotify-user.js) over the same transport and the same pause.
//
// Personal tier limits (checked Dec 25, 2026): search returns at most 10
// results, GET /albums takes 20 ids. A 429 carries Retry-After; one whose body
// says QUOTA_EXCEEDED means stop calling until it has passed.
const { UpstreamError } = require('./http');

const ACCOUNTS = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
const TIMEOUT_MS = 10_000;
const MAX_RETRIES = 3;
// Waits longer than this aren't slept through in a request; the call fails
// and Spotify is left alone until the wait is over.
const MAX_INLINE_WAIT_S = 30;
const SEARCH_MAX = 10;
const ALBUMS_MAX = 20;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

class SpotifyPausedError extends UpstreamError {
  constructor(until) {
    super(`Spotify asked us to wait until ${new Date(until).toISOString()}`, { status: 429 });
    this.name = 'SpotifyPausedError';
    this.until = until;
  }
}

// One pause for every Spotify call the app makes: the Personal tier's quota
// covers the whole developer account. onPause(until) lets it outlive a restart.
function createGate({ now = Date.now, onPause = null } = {}) {
  let until = 0;
  return {
    check() {
      if (until > now()) throw new SpotifyPausedError(until);
    },
    pause(next) {
      until = Math.max(until, next);
      onPause?.(until);
    },
    // A pause read back from the database at startup.
    restore(next) {
      if (next) until = Math.max(until, new Date(next).getTime());
    },
    isPaused: () => until > now(),
    until: () => (until > now() ? until : null),
  };
}

function retryAfterSeconds(response) {
  const value = Number(response.headers.get('retry-after'));
  return Number.isFinite(value) && value >= 0 ? value : 5;
}

// Sends Web API requests. auth: { token: async () => string, renew() } for the
// key in use. Renews once on 401, sleeps through short 429s (up to 3 times) and
// pauses every call on a quota stop or a long wait.
function createTransport({ fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now, gate = createGate({ now }) } = {}) {
  async function request(url, init = {}) {
    try {
      return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      if (error.name === 'TimeoutError') throw new UpstreamError(`Spotify timed out after ${TIMEOUT_MS}ms`);
      throw new UpstreamError(`Spotify request failed: ${error.message}`);
    }
  }

  async function call(method, path, { params = {}, body, auth }) {
    gate.check();
    const query = new URLSearchParams(params);
    const url = `${API}${path}${query.size ? `?${query}` : ''}`;
    let renewed = false;
    for (let attempt = 0; ; attempt += 1) {
      const headers = { Authorization: `Bearer ${await auth.token()}` };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      if (response.status === 401 && !renewed) {
        renewed = true;
        auth.renew();
        continue;
      }
      if (response.status === 429) {
        const data = await readJson(response);
        const wait = retryAfterSeconds(response);
        const quota = data?.reason === 'QUOTA_EXCEEDED' || data?.error?.reason === 'QUOTA_EXCEEDED';
        if (quota || wait > MAX_INLINE_WAIT_S || attempt >= MAX_RETRIES) {
          gate.pause(now() + wait * 1000);
          throw new SpotifyPausedError(now() + wait * 1000);
        }
        await sleep(wait * 1000);
        continue;
      }
      const data = await readJson(response);
      if (!response.ok) {
        throw new UpstreamError(`Spotify responded ${response.status}`, { status: response.status, body: data });
      }
      // Writes may answer with an empty body; reads never should.
      if (data === null && method === 'GET') throw new UpstreamError('Spotify returned a non-JSON body', { status: response.status });
      return data;
    }
  }

  return { call, request, gate };
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function basicAuth(clientId, clientSecret) {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
}

function createSpotify({ clientId, clientSecret, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now, gate = createGate({ now }) } = {}) {
  const configured = Boolean(clientId && clientSecret);
  const transport = createTransport({ fetchImpl, sleep, now, gate });
  let token = null; // { value, expiresAt }

  async function accessToken() {
    if (!configured) throw new UpstreamError('Spotify is not configured');
    if (token && token.expiresAt > now() + 60_000) return token.value;
    const response = await transport.request(ACCOUNTS, {
      method: 'POST',
      headers: { Authorization: basicAuth(clientId, clientSecret), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    });
    const body = await readJson(response);
    if (!response.ok || !body?.access_token) {
      throw new UpstreamError(`Spotify token request responded ${response.status}`, { status: response.status, body });
    }
    token = { value: body.access_token, expiresAt: now() + (Number(body.expires_in) || 3600) * 1000 };
    return token.value;
  }

  const appAuth = { token: accessToken, renew: () => { token = null; } };
  const get = (path, params = {}) => transport.call('GET', path, { params, auth: appAuth });

  // Album search: simplified albums (no UPC; GET /albums has it).
  async function searchAlbums(q, limit = SEARCH_MAX) {
    const data = await get('/search', { q, type: 'album', limit: String(Math.min(limit, SEARCH_MAX)) });
    return (data.albums?.items || []).filter(Boolean);
  }

  // Full albums by id, in order; null for one Spotify no longer has.
  async function getAlbums(ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += ALBUMS_MAX) {
      const data = await get('/albums', { ids: ids.slice(i, i + ALBUMS_MAX).join(',') });
      out.push(...(data.albums || []));
    }
    return out;
  }

  async function getAlbum(id) {
    if (!SPOTIFY_ID.test(id)) throw new UpstreamError('Invalid Spotify album id', { status: 400 });
    try {
      return await get(`/albums/${id}`);
    } catch (error) {
      if (error.status === 404 || error.status === 400) return null;
      throw error;
    }
  }

  return { configured, searchAlbums, getAlbums, getAlbum, isPaused: gate.isPaused, gate };
}

// "https://open.spotify.com/album/<id>?si=…", "…/intl-de/album/<id>",
// "spotify:album:<id>" or a bare id → the id, else null.
function parseAlbumRef(value) {
  const text = String(value || '').trim();
  if (SPOTIFY_ID.test(text)) return text;
  const uri = text.match(/^spotify:album:([A-Za-z0-9]{22})$/);
  if (uri) return uri[1];
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.hostname !== 'open.spotify.com') return null;
  const match = url.pathname.match(/^\/(?:intl-[a-z-]+\/)?album\/([A-Za-z0-9]{22})\/?$/i);
  return match ? match[1] : null;
}

const albumUrl = id => `https://open.spotify.com/album/${id}`;

module.exports = { createSpotify, createTransport, createGate, readJson, basicAuth, parseAlbumRef, albumUrl, SpotifyPausedError, SPOTIFY_ID, ACCOUNTS };
