// Wikidata: which album an entry is about, and what the app reads from it (its
// Wikipedia articles, MusicBrainz and Discogs ids, label, date, performer).
// An album is found by an id both sides know (Deezer, Spotify, MusicBrainz),
// else by name, when the title and the performer both match exactly.
const { stripEdition } = require('../normalize');
const { matchKey } = require('../resolver');
const { wikipediaSitelinks } = require('./languages');
const { wikimediaGet } = require('./wikimedia');

const API = 'https://www.wikidata.org/w/api.php';
const QID = /^Q\d{1,12}$/;
const MBID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const P = {
  type: 'P31', performer: 'P175', label: 'P264', genre: 'P136', released: 'P577',
  origin: 'P495', citizenship: 'P27', countryCode: 'P297', formedIn: 'P740', bornIn: 'P19', placeCountry: 'P17',
  deezer: 'P2723', spotify: 'P2205', releaseGroup: 'P436', mbArtist: 'P434', discogs: 'P1954', allmusic: 'P1729',
};
// Things that share an album's title and performer without being the album:
// singles, songs, musical works, tracks, films, tours, concerts.
const NOT_ALBUMS = new Set(['Q134556', 'Q7366', 'Q105543609', 'Q207628', 'Q7302866', 'Q55850593', 'Q11424', 'Q1573906', 'Q182832']);
const HUMAN = 'Q5';

const wdGet = params => wikimediaGet('Wikidata', API, params);

// Values of a property: the preferred ones if any are marked so, never deprecated ones.
function values(entity, property) {
  const claims = (entity?.claims?.[property] || []).filter(c => c.rank !== 'deprecated');
  const preferred = claims.filter(c => c.rank === 'preferred');
  return (preferred.length ? preferred : claims).map(c => c.mainsnak?.datavalue?.value).filter(v => v !== undefined && v !== null);
}
const ids = (entity, property) => values(entity, property).map(v => v.id).filter(Boolean);
const nameOf = entity => (entity?.labels?.en ?? entity?.labels?.mul)?.value ?? null;
const namesOf = entity => [
  ...Object.values(entity?.labels || {}).map(l => l.value),
  ...Object.values(entity?.aliases || {}).flat().map(l => l.value),
].map(matchKey).filter(Boolean);

async function entities(qids, props = 'claims|labels|aliases|sitelinks') {
  const wanted = [...new Set(qids)].filter(q => QID.test(q)).slice(0, 50);
  if (!wanted.length) return {};
  const data = await wdGet({ action: 'wbgetentities', ids: wanted.join('|'), props, languages: 'en|mul' });
  // Merged items come back under their new id.
  return data.entities || {};
}

// Entity ids for a search, best first.
async function searchIds(query, limit = 8) {
  const data = await wdGet({ action: 'query', list: 'search', srsearch: query, srlimit: String(limit), srprop: '' });
  return (data.query?.search || []).map(r => r.title).filter(t => QID.test(t));
}

const isAlbum = entity => !ids(entity, P.type).some(t => NOT_ALBUMS.has(t));

// The one album among matches: a lone one, or the only one with an English
// article. Several (Weezer's many "Weezer"s) is no answer: never guess.
function onlyOne(matches) {
  if (matches.length <= 1) return matches[0] ?? null;
  const withArticle = matches.filter(e => e.sitelinks?.enwiki);
  return withArticle.length === 1 ? withArticle[0] : null;
}

// Search treats punctuation as commands ("-word" excludes, "a:b" filters).
const plainWords = text => String(text).replace(/["\\\-–—!~*?:()[\]{}/|<>]/g, ' ').replace(/\s+/g, ' ').trim();

// album: { artist, title, deezerId, spotifyId, musicbrainzId }. Its entity, or null.
async function findAlbum(album) {
  const known = [
    /^\d+$/.test(album.deezerId ?? '') && `${P.deezer}=${album.deezerId}`,
    /^[0-9A-Za-z]{22}$/.test(album.spotifyId ?? '') && `${P.spotify}=${album.spotifyId}`,
    MBID.test(album.musicbrainzId ?? '') && `${P.releaseGroup}=${album.musicbrainzId}`,
  ].filter(Boolean);
  if (known.length) {
    const found = Object.values(await entities(await searchIds(`haswbstatement:${known.join('|')}`)));
    const exact = onlyOne(found.filter(isAlbum));
    if (exact) return exact;
  }

  const title = stripEdition(album.title);
  const wantedTitle = matchKey(title);
  const wantedArtist = matchKey(album.artist);
  if (!wantedTitle || !wantedArtist) return null;
  // Entries without a description don't mention the artist, so the title alone gets a turn too.
  for (const [query, limit] of [[`${title} ${album.artist}`, 8], [title, 20]]) {
    const found = Object.values(await entities(await searchIds(`${plainWords(query)} haswbstatement:${P.performer}`, limit)));
    const titled = found.filter(e => isAlbum(e) && namesOf(e).includes(wantedTitle));
    if (!titled.length) continue;
    const performers = await entities(titled.flatMap(e => ids(e, P.performer)), 'labels|aliases');
    const matches = titled.filter(e => ids(e, P.performer).some(q => namesOf(performers[q]).includes(wantedArtist)));
    if (matches.length) return onlyOne(matches);
  }
  return null;
}

async function getEntity(qid) {
  if (!QID.test(qid)) throw new Error('Invalid Wikidata id');
  return Object.values(await entities([qid]))[0] ?? null;
}

// The entry an English Wikipedia article belongs to, or null.
async function entityForArticle(title) {
  const data = await wdGet({ action: 'wbgetentities', sites: 'enwiki', titles: title, props: 'claims|labels|aliases|sitelinks', languages: 'en|mul' });
  return Object.values(data.entities || {}).find(e => QID.test(e.id ?? '') && e.missing === undefined) ?? null;
}

// The artist entry with this MusicBrainz id, or null.
async function artistByMbid(mbid) {
  if (!MBID.test(mbid)) throw new Error('Invalid MBID');
  const [qid] = await searchIds(`haswbstatement:${P.mbArtist}=${mbid}`, 1);
  return qid ? getEntity(qid) : null;
}

// "+1991-06-03T00:00:00Z" at year, month or day precision → "1991", "1991-06", "1991-06-03".
function dateOf(value) {
  const match = /^\+(\d{4})-(\d{2})-(\d{2})T/.exec(value?.time ?? '');
  if (!match || !(value.precision >= 9)) return null;
  return match.slice(1, value.precision - 7).join('-');
}

// The articles an entity links to. No request.
function articlesOf(entity) {
  return { enwikiTitle: entity?.sitelinks?.enwiki?.title || null, sitelinks: wikipediaSitelinks(entity?.sitelinks) };
}

// What the app keeps about an album: ids, label, first date, genres, performer.
async function albumFacts(entity) {
  const [labelId] = ids(entity, P.label);
  const genreIds = ids(entity, P.genre).slice(0, 5);
  const [artistId] = ids(entity, P.performer);
  const linked = await entities([labelId, artistId, ...genreIds].filter(Boolean), 'labels|claims');
  const artist = linked[artistId];
  const discogs = values(entity, P.discogs)[0];
  const allmusic = values(entity, P.allmusic)[0];
  const releaseGroup = values(entity, P.releaseGroup).filter(v => MBID.test(v));
  const artistMbid = values(artist, P.mbArtist).find(v => MBID.test(v));
  return {
    qid: entity.id,
    musicbrainzId: releaseGroup.length === 1 ? releaseGroup[0] : null,
    discogsMasterId: /^\d{1,12}$/.test(discogs ?? '') ? discogs : null,
    allmusic: /^mw\d+$/.test(allmusic ?? '') ? `https://www.allmusic.com/album/${allmusic}` : null,
    label: labelId ? nameOf(linked[labelId]) : null,
    released: values(entity, P.released).map(dateOf).filter(Boolean).sort()[0] ?? null,
    genres: genreIds.map(q => nameOf(linked[q])).filter(Boolean),
    artistQid: artistId ?? null,
    artistMbid: artistMbid ?? null,
    country: await countryOf(artist),
  };
}

const countryCodes = new Map(); // country qid → ISO code or null

// An artist's country as an ISO code: a band's origin, else a person's citizenship.
async function countryOf(artist) {
  const [qid] = [...ids(artist, P.origin), ...ids(artist, P.citizenship)];
  if (!qid) return null;
  if (!countryCodes.has(qid)) {
    const code = values((await entities([qid], 'claims'))[qid], P.countryCode)[0];
    countryCodes.set(qid, /^[A-Z]{2}$/.test(code ?? '') ? code : null);
  }
  return countryCodes.get(qid);
}

// Where a band formed or a person was born, as { place, country } names, or null.
async function homeOf(artist) {
  const [placeId] = [...ids(artist, P.formedIn), ...ids(artist, P.bornIn)];
  if (!placeId) return null;
  const place = (await entities([placeId], 'claims|labels'))[placeId];
  const countryId = ids(place, P.placeCountry)[0];
  const country = countryId ? (await entities([countryId], 'labels'))[countryId] : null;
  return nameOf(place) ? { place: nameOf(place), country: nameOf(country) } : null;
}

const isPerson = entity => ids(entity, P.type).includes(HUMAN);

module.exports = { findAlbum, getEntity, entityForArticle, artistByMbid, articlesOf, albumFacts, countryOf, homeOf, isPerson, nameOf, onlyOne, dateOf, plainWords };
