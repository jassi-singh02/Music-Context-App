// Discogs, live only. Its API terms forbid showing data more than six hours
// older than discogs.com and storing it longer than needed, so nothing from
// this API goes into Postgres: results live in memory for at most 6 hours.
// The master ID itself comes from MusicBrainz or Wikidata, not from Discogs.
const { fetchJson, USER_AGENT } = require('../http');

const API = 'https://api.discogs.com';
const TTL_MS = 6 * 60 * 60 * 1000;
const MIN_INTERVAL_MS = 1100; // 60 requests a minute with a token
const MASTER_ID = /^\d{1,12}$/;

// Discogs markup to plain text: [a=Name] → Name, [url=...]text[/url] → text,
// [b]/[i]/[u] dropped, bare ids like [a123] or [r456] removed.
function cleanNotes(value) {
  const text = String(value || '')
    .replace(/\[(a|l|m|r|g)=([^\]]+)\]/gi, '$2')
    .replace(/\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi, '$1')
    .replace(/\[\/?(b|i|u|s)\]/gi, '')
    .replace(/\[(a|l|m|r|g)\d+\]/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text ? text.slice(0, 3000) : null;
}

function cleanList(values) {
  return (Array.isArray(values) ? values : []).filter(v => typeof v === 'string' && v.length <= 60).slice(0, 8);
}

function createDiscogs({ token }) {
  const cache = new Map(); // masterId → { at, value }
  const inFlight = new Map();
  let queue = Promise.resolve();
  let lastRequestAt = 0;

  function get(path) {
    const run = async () => {
      const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      lastRequestAt = Date.now();
      return fetchJson(`${API}${path}`, {
        headers: { 'User-Agent': USER_AGENT, Authorization: `Discogs token=${token}`, Accept: 'application/json' },
      });
    };
    const result = queue.then(run, run);
    queue = result.catch(() => {});
    return result;
  }

  async function load(masterId) {
    const master = await get(`/masters/${masterId}`);
    let release = null;
    if (Number.isInteger(master.main_release)) {
      release = await get(`/releases/${master.main_release}`);
    }
    const rating = release?.community?.rating;
    return {
      masterId,
      url: `https://www.discogs.com/master/${masterId}`,
      year: Number.isInteger(master.year) && master.year > 0 ? master.year : null,
      genres: cleanList(master.genres),
      styles: cleanList(master.styles),
      notes: cleanNotes(release?.notes ?? master.notes),
      rating: rating && Number(rating.count) > 0
        ? { average: Math.round(Number(rating.average) * 100) / 100, count: Number(rating.count) }
        : null,
    };
  }

  // Live data for a master, or null when there's no token. Errors propagate.
  async function master(masterId) {
    if (!token || !MASTER_ID.test(String(masterId))) return null;
    const hit = cache.get(masterId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    if (!inFlight.has(masterId)) {
      inFlight.set(masterId, load(masterId)
        .then(value => { cache.set(masterId, { at: Date.now(), value }); return value; })
        .finally(() => inFlight.delete(masterId)));
    }
    return inFlight.get(masterId);
  }

  return { master, configured: Boolean(token) };
}

module.exports = { createDiscogs, cleanNotes };
