// Genres, scene and "is this classical" from stored source data. No model is
// involved anywhere here. Pure functions, for testing.

const MAX_GENRES = 3;

// Prefixes written both "post rock" and "post-rock": always hyphenate them.
const HYPHEN_PREFIXES = /\b(post|trip|hip|lo|neo|proto|nu|avant|alt) (?=[a-z])/g;

function normalizeGenre(value) {
  const genre = String(value || '')
    .toLowerCase()
    .replace(/[‐-―]/g, '-')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(HYPHEN_PREFIXES, '$1-');
  return genre.length > 0 && genre.length <= 40 ? genre : null;
}

function normalizeAll(values) {
  const out = [];
  for (const value of Array.isArray(values) ? values : []) {
    const genre = normalizeGenre(value);
    if (genre && !out.includes(genre)) out.push(genre);
  }
  return out;
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Drops a genre that appears as a whole word inside another one (hyphens
// count as boundaries): "rock" goes when "alternative rock" is there, "pop"
// when "dream pop" is; "rock" and "rockabilly" both stay.
function dropContained(genres) {
  return genres.filter(g => !genres.some(other =>
    other !== g && new RegExp(`(^|[\\s-])${escapeRegex(g)}($|[\\s-])`).test(other)));
}

// The first source with any genres wins, in that source's own order:
// Wikipedia's infobox, then MusicBrainz (by votes), then the stand-ins stored
// when there's no infobox (Wikidata, else Deezer's broad ones). No mixing.
function genreChain({ wikipedia = [], musicbrainz = [], other = [] } = {}) {
  for (const list of [wikipedia, musicbrainz, other]) {
    const normalized = normalizeAll(list);
    if (normalized.length) return { all: normalized, genres: dropContained(normalized).slice(0, MAX_GENRES) };
  }
  return { all: [], genres: [] };
}

function decadeOf(firstReleaseDate) {
  const year = Number(String(firstReleaseDate || '').slice(0, 4));
  return year >= 1000 && year <= 2999 ? `${Math.floor(year / 10) * 10}s` : null;
}

// "<origin> · <decade> · <top style>", with whichever parts exist.
function buildScene({ origin, firstReleaseDate, topStyle }) {
  const parts = [origin, decadeOf(firstReleaseDate), topStyle].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

function isClassical({ chainAll = [], performers = null }) {
  return Boolean(performers && String(performers).trim()) || chainAll.includes('classical');
}

// Everything the header, the Context tab and the rec prompt need.
function deriveFacts({ wikipediaGenres, musicbrainzGenres, otherGenres, firstReleaseDate, artistOrigin, performers }) {
  const chain = genreChain({ wikipedia: wikipediaGenres, musicbrainz: musicbrainzGenres, other: otherGenres });
  const classical = isClassical({ chainAll: chain.all, performers });
  return {
    genres: chain.genres,
    isClassical: classical,
    // Classical albums get no scene line.
    scene: classical ? null : buildScene({ origin: artistOrigin, firstReleaseDate, topStyle: chain.genres[0] }),
  };
}

module.exports = { normalizeGenre, dropContained, genreChain, decadeOf, buildScene, isClassical, deriveFacts, MAX_GENRES };
