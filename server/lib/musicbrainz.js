// MusicBrainz web service. Rules: a descriptive User-Agent and at most one
// request per second, so every call goes through a serial queue.
const { fetchJson } = require('./http');

const BASE = 'https://musicbrainz.org/ws/2';
const USER_AGENT = 'MusicConsole/0.1 (personal single-user app)';
const MIN_INTERVAL_MS = 1100;
const RETRIES_ON_503 = 4; // MusicBrainz sheds load with 503s; enrichment runs in the background so it can wait
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let queue = Promise.resolve();
let lastRequestAt = 0;

function mbGet(path, params = {}) {
  const run = async () => {
    const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    const query = new URLSearchParams({ ...params, fmt: 'json' });
    // MusicBrainz answers 503 when its rate pool is drained; back off and retry.
    for (let attempt = 0; ; attempt++) {
      try {
        return await fetchJson(`${BASE}${path}?${query}`, {
          timeoutMs: 10_000,
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        });
      } catch (error) {
        if (error.status !== 503 || attempt >= RETRIES_ON_503) throw error;
        await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)));
        lastRequestAt = Date.now();
      }
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {}); // keep the queue alive after a failure
  return result;
}

// Lucene query syntax: escape special characters inside quoted phrases.
function quote(value) {
  return `"${String(value).replace(/[\\"]/g, '\\$&')}"`;
}

function artistName(releaseGroup) {
  return (releaseGroup['artist-credit'] || []).map(c => `${c.name}${c.joinphrase || ''}`).join('').trim();
}

function toCandidate(rg) {
  const year = Number(String(rg['first-release-date'] || '').slice(0, 4)) || null;
  return {
    source: 'musicbrainz',
    id: rg.id,
    title: rg.title,
    artist: artistName(rg),
    year,
    coverUrl: `https://coverartarchive.org/release-group/${rg.id}/front-250`,
    recordType: rg['primary-type'] || null,
    score: rg.score ?? null,
    artistId: rg['artist-credit']?.[0]?.artist?.id ?? null,
  };
}

async function searchReleaseGroups(query, limit = 10) {
  const data = await mbGet('/release-group/', { query, limit: String(limit) });
  return (data['release-groups'] || [])
    .filter(rg => !rg['primary-type'] || ['Album', 'EP'].includes(rg['primary-type']))
    .map(toCandidate);
}

// Best album release group for an artist + title, or null if nothing is a
// confident match. The search index's primarytype filter misses some albums,
// so type is checked here: confident score, matching title, albums before singles.
// Picks the release group to link: score >= 90, same title, Album over EP.
// allowEp: false when the album is clearly full-length (Deezer has 7+ tracks):
// MusicBrainz's search index sometimes misses the album and returns only a
// same-titled EP (Brian Eno's Another Green World came back as a 1989 EP).
function pickReleaseGroup(groups, wanted, { titleKey = t => t, allowEp = true } = {}) {
  const typeRank = rg => (rg['primary-type'] === 'Album' ? 0 : rg['primary-type'] === 'EP' ? 1 : 2);
  const confident = groups
    .filter(rg => (rg.score ?? 0) >= 90 && titleKey(rg.title) === wanted)
    .sort((a, b) => typeRank(a) - typeRank(b));
  const best = confident[0];
  return best && typeRank(best) < (allowEp ? 2 : 1) ? best : null;
}

async function findReleaseGroup(artist, title, { titleKey = t => t, allowEp = true } = {}) {
  const query = `releasegroup:${quote(title)} AND artist:${quote(artist)}`;
  const data = await mbGet('/release-group/', { query, limit: '10' });
  const best = pickReleaseGroup(data['release-groups'] || [], titleKey(title), { titleKey, allowEp });
  return best ? toCandidate(best) : null;
}

async function getReleaseGroup(mbid) {
  if (!MBID.test(mbid)) throw new Error('Invalid MBID');
  const rg = await mbGet(`/release-group/${mbid}`, { inc: 'artist-credits' });
  return { ...toCandidate(rg), coverUrl: `https://coverartarchive.org/release-group/${rg.id}/front-500` };
}

async function getArtistCountry(artistMbid) {
  if (!artistMbid || !MBID.test(artistMbid)) return null;
  const artist = await mbGet(`/artist/${artistMbid}`);
  return artist.country || artist.area?.['iso-3166-1-codes']?.[0] || null;
}

module.exports = { searchReleaseGroups, findReleaseGroup, pickReleaseGroup, getReleaseGroup, getArtistCountry, MBID };
