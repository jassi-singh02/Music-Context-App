// ReccoBeats: audio features (energy, valence, …) for tracks, free and without
// a key. Spotify closed its own to new apps. Albums are found by Spotify album
// id; ReccoBeats then uses ids of its own.
const { UpstreamError } = require('./http');

const BASE = 'https://api.reccobeats.com/v1';
const TIMEOUT_MS = 15_000;
const PAGE = 50; // tracks a page
const MAX_PAGES = 4;
const FEATURES_PER_CALL = 40; // its limit
const MAX_WAITS = 3; // 429s waited out per request
const MAX_WAIT_MS = 60_000; // asked to wait longer: give up for now

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

function createReccoBeats({ fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  async function get(path) {
    for (let waits = 0; ; waits++) {
      let response;
      try {
        response = await fetchImpl(`${BASE}${path}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (error) {
        throw new UpstreamError(`ReccoBeats: ${error.name === 'TimeoutError' ? 'timed out' : error.message}`);
      }
      if (response.status === 429) {
        const waitMs = (Number(response.headers.get('retry-after')) || 5) * 1000;
        if (waits >= MAX_WAITS || waitMs > MAX_WAIT_MS) throw new UpstreamError('ReccoBeats asked us to wait', { status: 429 });
        await sleep(waitMs);
        continue;
      }
      const body = response.ok ? await response.json().catch(() => null) : null;
      if (!Array.isArray(body?.content)) throw new UpstreamError(`ReccoBeats responded ${response.status}`, { status: response.status });
      return body;
    }
  }

  async function albumTracks(id) {
    const tracks = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await get(`/album/${encodeURIComponent(id)}/track?page=${page}&size=${PAGE}`);
      tracks.push(...body.content);
      if (page + 1 >= (body.totalPages ?? 1)) break;
    }
    return tracks;
  }

  // { total, tracks: [features] } for a Spotify album, or null when ReccoBeats
  // doesn't have it. tracks holds only the ones it has measured.
  async function albumFeatures(spotifyId) {
    const { content } = await get(`/album?ids=${encodeURIComponent(spotifyId)}`);
    const album = content.find(a => String(a.href).endsWith(`/${spotifyId}`));
    if (!album) return null;
    const listed = await albumTracks(album.id);
    const tracks = [];
    for (const some of chunks(listed.map(t => t.id), FEATURES_PER_CALL)) {
      tracks.push(...(await get(`/audio-features?ids=${some.map(encodeURIComponent).join(',')}`)).content);
    }
    return { total: Math.max(album.totalTracks ?? 0, listed.length), tracks };
  }

  return { albumFeatures };
}

module.exports = { createReccoBeats };
