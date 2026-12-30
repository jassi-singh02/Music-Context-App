// MusicBrainz web service. Rules: a descriptive User-Agent and at most one
// request per second, so every call goes through a serial queue. It refuses
// requests from everyone when it's overloaded, whatever our pace, so the fewer
// we make the better: name searches waiting in the queue go out together, and
// an artist is asked for once.
const { fetchJson, USER_AGENT } = require('./http');
const { toKey } = require('./normalize');

const BASE = 'https://musicbrainz.org/ws/2';
const MIN_INTERVAL_MS = 1100;
const RETRIES_ON_503 = 4; // MusicBrainz sheds load with 503s; enrichment runs in the background so it can wait
const SEARCH_BATCH = 5; // albums per search request
const ARTIST_KEPT_MS = 10 * 60 * 1000;
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 503 is MusicBrainz shedding load; 500/502/504 and timeouts come and go too.
function isTransient(error) {
  return error.status === undefined || [500, 502, 503, 504].includes(error.status);
}

let queue = Promise.resolve();
let lastRequestAt = 0;

// params can be a function, called when the request's turn comes.
function mbGet(path, params = {}) {
  const run = async () => {
    const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    const query = new URLSearchParams({ ...(typeof params === 'function' ? params() : params), fmt: 'json' });
    // MusicBrainz answers 503 when its rate pool is drained; back off and retry (other transient failures too).
    for (let attempt = 0; ; attempt++) {
      try {
        return await fetchJson(`${BASE}${path}?${query}`, {
          timeoutMs: 10_000,
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        });
      } catch (error) {
        if (!isTransient(error) || attempt >= RETRIES_ON_503) throw error;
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
function pickReleaseGroup(groups, wanted, { titleKey = t => t, allowEp = true, minScore = 90 } = {}) {
  const typeRank = rg => (rg['primary-type'] === 'Album' ? 0 : rg['primary-type'] === 'EP' ? 1 : 2);
  const confident = groups
    .filter(rg => (rg.score ?? 0) >= minScore && titleKey(rg.title) === wanted)
    .sort((a, b) => typeRank(a) - typeRank(b));
  const best = confident[0];
  return best && typeRank(best) < (allowEp ? 2 : 1) ? best : null;
}

const albumQuery = ({ artist, title }) => `releasegroup:${quote(title)} AND artist:${quote(artist)}`;

// The search waiting for its turn, open to more albums until it's sent or full.
let openSearch = null;

function joinSearch(album) {
  if (!openSearch || openSearch.albums.length >= SEARCH_BATCH) {
    const search = { albums: [] };
    openSearch = search;
    search.groups = mbGet('/release-group/', () => {
      if (openSearch === search) openSearch = null;
      return search.albums.length === 1
        ? { query: albumQuery(search.albums[0]), limit: '10' }
        : { query: search.albums.map(a => `(${albumQuery(a)})`).join(' OR '), limit: '100' };
    }).then(data => data['release-groups'] || []);
  }
  openSearch.albums.push(album);
  return openSearch;
}

async function findReleaseGroup(artist, title, { titleKey = t => t, allowEp = true } = {}) {
  const wanted = titleKey(title);
  const search = joinSearch({ artist, title });
  let groups;
  try {
    groups = await search.groups;
  } catch (error) {
    // Busy: every album in it is tried again later. Anything else could be one album's fault: ask alone.
    if (search.albums.length === 1 || isTransient(error)) throw error;
    groups = [];
  }
  if (search.albums.length > 1) {
    // Scores in a shared search compare the albums with each other, so they
    // mean nothing here: the artist's name must match exactly instead.
    const theirs = groups.filter(rg => toKey(artistName(rg)) === toKey(artist));
    const found = pickReleaseGroup(theirs, wanted, { titleKey, allowEp, minScore: 0 });
    if (found) return toCandidate(found);
    const data = await mbGet('/release-group/', { query: albumQuery({ artist, title }), limit: '10' });
    groups = data['release-groups'] || [];
  }
  const best = pickReleaseGroup(groups, wanted, { titleKey, allowEp });
  return best ? toCandidate(best) : null;
}

async function getReleaseGroup(mbid) {
  if (!MBID.test(mbid)) throw new Error('Invalid MBID');
  const rg = await mbGet(`/release-group/${mbid}`, { inc: 'artist-credits' });
  return { ...toCandidate(rg), coverUrl: `https://coverartarchive.org/release-group/${rg.id}/front-500` };
}

// An artist with everything the app reads about one (country, links, other
// artists), kept a few minutes: an album needs it three times over.
const artists = new Map(); // mbid → { at, artist: promise }

function getArtist(mbid) {
  for (const [id, { at }] of artists) if (Date.now() - at > ARTIST_KEPT_MS) artists.delete(id);
  if (!artists.has(mbid)) {
    const artist = mbGet(`/artist/${mbid}`, { inc: 'url-rels+artist-rels' });
    artists.set(mbid, { at: Date.now(), artist });
    artist.catch(() => artists.delete(mbid)); // a failure is asked again
  }
  return artists.get(mbid).artist;
}

async function getArtistCountry(artistMbid) {
  if (!artistMbid || !MBID.test(artistMbid)) return null;
  const artist = await getArtist(artistMbid);
  return artist.country || artist.area?.['iso-3166-1-codes']?.[0] || null;
}

// URL relationships worth keeping, by MusicBrainz relation type. Rate Your
// Music has no type of its own: it arrives as "other databases".
function linksFrom(relations) {
  const links = {};
  for (const rel of relations || []) {
    const url = rel.url?.resource;
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) continue;
    if (rel.type === 'wikidata') {
      const qid = url.match(/wikidata\.org\/wiki\/(Q\d+)/)?.[1];
      if (qid && !links.wikidata) links.wikidata = qid;
    } else if (rel.type === 'wikipedia') {
      const title = url.match(/^https?:\/\/en\.wikipedia\.org\/wiki\/(.+)$/)?.[1];
      if (title && !links.wikipediaTitle) links.wikipediaTitle = decodeURIComponent(title).replace(/_/g, ' ');
    } else if (rel.type === 'discogs') {
      const master = url.match(/discogs\.com\/master\/(\d+)/)?.[1];
      if (master && !links.discogsMasterId) links.discogsMasterId = master;
    } else if (rel.type === 'allmusic') {
      if (!links.allmusic) links.allmusic = url;
    } else if (rel.type === 'other databases' && /^https?:\/\/(www\.)?rateyourmusic\.com\//i.test(url)) {
      if (!links.rym) links.rym = url;
    }
  }
  return links;
}

// Genres by votes, most voted first, keeping only genres with at least one vote.
function genresFrom(genres) {
  return (genres || [])
    .filter(g => typeof g.name === 'string' && (g.count ?? 0) >= 1)
    .sort((a, b) => b.count - a.count)
    .map(g => g.name);
}

// A release group with its links and genres, for writeups.
async function getReleaseGroupDetails(mbid) {
  if (!MBID.test(mbid)) throw new Error('Invalid MBID');
  const rg = await mbGet(`/release-group/${mbid}`, { inc: 'artist-credits+url-rels+genres' });
  return {
    id: rg.id,
    title: rg.title,
    firstReleaseDate: rg['first-release-date'] || null,
    artistMbid: rg['artist-credit']?.[0]?.artist?.id ?? null,
    artistName: rg['artist-credit']?.[0]?.artist?.name ?? null,
    genres: genresFrom(rg.genres),
    links: linksFrom(rg.relations),
  };
}

// An artist with its areas and links, for "About the artist" and origin.
async function getArtistDetails(mbid) {
  if (!MBID.test(mbid)) throw new Error('Invalid MBID');
  const artist = await getArtist(mbid);
  return {
    id: artist.id,
    name: artist.name,
    type: artist.type || null,
    area: artist.area?.name || null,
    beginArea: artist['begin-area']?.name || null,
    country: artist.country || artist.area?.['iso-3166-1-codes']?.[0] || null,
    links: linksFrom(artist.relations),
  };
}

// An artist's links to other artists ({ type, direction, mbid, name }), for
// the names an artist records under: band members, the bands a person is in,
// and the performance names that share one legal person.
async function getArtistRelations(mbid) {
  if (!MBID.test(mbid)) throw new Error('Invalid MBID');
  const artist = await getArtist(mbid);
  return {
    id: artist.id,
    name: artist.name,
    type: artist.type || null,
    relations: (artist.relations || [])
      .filter(r => r.artist?.id && r.artist?.name)
      .map(r => ({ type: r.type, direction: r.direction, mbid: r.artist.id, name: r.artist.name })),
  };
}

// Sortable release date where a full date beats a partial one in the same
// year or month ("2004-03-23" before "2004"); undated releases go last.
function releaseDateKey(date) {
  const [y, m, d] = String(date || '').split('-');
  if (!/^\d{4}$/.test(y || '')) return '9999-99-99';
  return `${y}-${m || '99'}-${d || '99'}`;
}

// The label of the release group's earliest official release, or null.
// "[no label]" and similar placeholders count as none.
async function getReleaseGroupLabel(mbid) {
  if (!MBID.test(mbid)) throw new Error('Invalid MBID');
  const data = await mbGet('/release', { 'release-group': mbid, status: 'official', inc: 'labels', limit: '50' });
  const releases = (data.releases || [])
    .filter(r => (r['label-info'] || []).some(li => li.label?.name))
    .sort((a, b) => releaseDateKey(a.date).localeCompare(releaseDateKey(b.date)));
  const name = releases[0]?.['label-info'].find(li => li.label?.name)?.label.name ?? null;
  return name && !/^\[no label\]$|^not on label/i.test(name) ? name.slice(0, 200) : null;
}

// Artist search results by name, best first ({ id, name, score }).
async function searchArtists(name, limit = 5) {
  const data = await mbGet('/artist/', { query: `artist:${quote(name)}`, limit: String(limit) });
  return (data.artists || []).map(a => ({ id: a.id, name: a.name, score: a.score ?? 0 }));
}

module.exports = { mbGet, quote, releaseDateKey, getReleaseGroupDetails, getReleaseGroupLabel, getArtistDetails, getArtistRelations, searchArtists, linksFrom, genresFrom, searchReleaseGroups, findReleaseGroup, pickReleaseGroup, getReleaseGroup, getArtistCountry, MBID };
