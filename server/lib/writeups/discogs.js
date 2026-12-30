// Discogs, live only. Its API terms forbid showing data more than six hours
// older than discogs.com and storing it longer than needed, so nothing from
// this API goes into Postgres: results live in memory for at most 6 hours.
// The master ID comes from Wikidata or MusicBrainz; when neither has one it's
// searched for by name, and that answer isn't stored either.
const { fetchJson, USER_AGENT } = require('../http');
const { stripEdition, toKey } = require('../normalize');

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

// "Madlib (2)" and "Doom*" are Discogs' ways of telling namesakes apart.
function plainName(value) {
  return String(value || '').replace(/\s*\(\d+\)$/, '').replace(/\*$/, '').trim();
}

// Sleeve credits, most telling role first.
const SLEEVE_ROLES = [
  [/art direction/i, 'art direction'],
  [/design/i, 'design'],
  [/photograph/i, 'photo'],
  [/artwork|illustration|painting|cover/i, 'artwork'],
  [/layout/i, 'layout'],
];

function count(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

// The main release's labels and catalogue numbers, its sleeve credits (whole
// release only, not per track) and how many Discogs users own or want it.
function releaseExtras(release) {
  const labels = [];
  for (const label of Array.isArray(release?.labels) ? release.labels : []) {
    const name = plainName(label?.name);
    const catno = String(label?.catno || '').trim();
    const entry = { name, catno: catno && !/^none$/i.test(catno) ? catno.slice(0, 30) : null };
    if (name && name.length <= 80 && !labels.some(l => l.name === entry.name && l.catno === entry.catno)) labels.push(entry);
  }
  const sleeve = [];
  for (const credit of Array.isArray(release?.extraartists) ? release.extraartists : []) {
    if (credit?.tracks) continue;
    const match = SLEEVE_ROLES.find(([pattern]) => pattern.test(String(credit?.role || '')));
    const name = plainName(credit?.anv || credit?.name);
    if (!match || !name || name.length > 60) continue;
    if (!sleeve.some(c => c.role === match[1] && c.name === name)) sleeve.push({ role: match[1], name });
  }
  sleeve.sort((a, b) => SLEEVE_ROLES.findIndex(r => r[1] === a.role) - SLEEVE_ROLES.findIndex(r => r[1] === b.role));
  const have = count(release?.community?.have);
  const want = count(release?.community?.want);
  return {
    labels: labels.slice(0, 3),
    sleeve: sleeve.slice(0, 4),
    community: have != null && want != null && (have > 0 || want > 0) ? { have, want } : null,
  };
}

// "Stones Throw Records" and "Stones Throw" are the same label.
function labelKey(name) {
  return String(name || '').toLowerCase()
    .replace(/\b(records?|recordings?|music|label|ltd|inc|llc|co)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

// The catalogue number to show beside the label MusicBrainz gave: that label's
// entry when Discogs lists it, else Discogs' first label.
function catalogueFor(labels, mbLabel) {
  if (!Array.isArray(labels) || labels.length === 0) return null;
  const want = labelKey(mbLabel);
  const match = want && (labels.find(l => labelKey(l.name) === want)
    || labels.find(l => { const k = labelKey(l.name); return k && (k.startsWith(want) || want.startsWith(k)); }));
  return match || labels[0];
}

// The master whose "Artist - Title" is exactly this album, or null. Namesakes
// and bootlegs share names, so the one most people own wins.
function pickMaster(results, artist, title) {
  const wanted = `${toKey(artist)} - ${toKey(stripEdition(title))}`;
  const keyOf = name => {
    const at = String(name || '').indexOf(' - ');
    return at < 0 ? null : `${toKey(plainName(name.slice(0, at)))} - ${toKey(stripEdition(name.slice(at + 3)))}`;
  };
  const best = (results || [])
    .filter(r => keyOf(r.title) === wanted && MASTER_ID.test(String(r.id)))
    .sort((a, b) => (b.community?.have ?? 0) - (a.community?.have ?? 0))[0];
  return best ? String(best.id) : null;
}

function createDiscogs({ token }) {
  const found = new Map(); // "artist\ttitle" → { at, value: masterId | null }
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
      ...releaseExtras(release),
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

  // A master ID by name, or null. Kept in memory as long as the rest.
  async function find(artist, title) {
    if (!token) return null;
    const key = `${artist}\t${title}`;
    const hit = found.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    const query = new URLSearchParams({ type: 'master', artist, release_title: stripEdition(title), per_page: '25' });
    const value = pickMaster((await get(`/database/search?${query}`)).results, artist, title);
    found.set(key, { at: Date.now(), value });
    return value;
  }

  return { master, find, configured: Boolean(token) };
}

module.exports = { createDiscogs, cleanNotes, releaseExtras, catalogueFor, plainName, pickMaster };
