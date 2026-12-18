// Structured album context: Claude supplies the judgment (genres, scene, era,
// key tracks, why it matters); code supplies the facts and checks Claude's
// output against them before anything is stored.
const { stripEdition, toKey } = require('./normalize');

const PROMPT_VERSION = 1;

const SYSTEM = `You write concise, specific context about albums for a personal music console.
Rules:
- The facts you are given (artist, title, year, country, tracklist) are correct. Don't contradict or restate them.
- genres: 2 to 4 common genre names, lowercase, as a record shop would label them (e.g. "shoegaze", "dream pop", "trip-hop", "highlife").
- scene: the specific scene or movement the album belongs to, in a few words (e.g. "Bristol trip-hop", "Ghanaian burger highlife"). Empty string if there isn't a meaningful one.
- era: where the album sits in time for its genre, in a few words (e.g. "early-90s shoegaze peak").
- key_tracks: 2 to 4 track titles copied exactly from the tracklist given. Never invent a title. Empty list if no tracklist is given.
- where_to_start: the one track from key_tracks to play first.
- why_it_matters: at most two sentences. Concrete (a production choice, a sound, an influence, a story), never generic praise such as "influential" or "a classic" unless you say exactly why.
- Plain text only: no markdown.`;

const SCHEMA = {
  type: 'object',
  properties: {
    genres: { type: 'array', items: { type: 'string' } },
    scene: { type: 'string' },
    era: { type: 'string' },
    key_tracks: { type: 'array', items: { type: 'string' } },
    where_to_start: { type: 'string' },
    why_it_matters: { type: 'string' },
  },
  required: ['genres', 'scene', 'era', 'key_tracks', 'where_to_start', 'why_it_matters'],
  additionalProperties: false,
};

// Prefixes written both "post rock" and "post-rock": always hyphenate them,
// so genres can later be used as filters.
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

function normalizeGenres(values) {
  const seen = new Set();
  const out = [];
  for (const value of Array.isArray(values) ? values : []) {
    const genre = normalizeGenre(value);
    if (genre && !seen.has(genre)) {
      seen.add(genre);
      out.push(genre);
    }
  }
  return out.slice(0, 4);
}

// A track title without "(2025 Remaster)", "(feat. X)" and the like.
function trackKey(title) {
  return toKey(stripEdition(String(title || '')).replace(/\s*[([](feat|ft|with)\.?\s[^)\]]*[)\]]/gi, ''));
}

// Keeps only key tracks that are really on the album, spelled as the
// tracklist spells them (minus edition suffixes).
function checkKeyTracks(claimed, tracklist) {
  const byKey = new Map();
  for (const track of Array.isArray(tracklist) ? tracklist : []) {
    const key = trackKey(track.title);
    if (key && !byKey.has(key)) byKey.set(key, stripEdition(track.title));
  }
  const out = [];
  for (const title of Array.isArray(claimed) ? claimed : []) {
    const match = byKey.get(trackKey(title));
    if (match && !out.includes(match)) out.push(match);
  }
  return out.slice(0, 4);
}

// At most two sentences, trimmed.
function twoSentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  const sentences = clean.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [];
  return sentences.slice(0, 2).join('').trim().slice(0, 600);
}

function shortText(value, max = 80) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
}

// Turns Claude's answer into what gets stored. Pure, for testing.
function checkContext(raw, album) {
  const keyTracks = checkKeyTracks(raw.key_tracks, album.tracklist);
  const startKey = trackKey(raw.where_to_start);
  const whereToStart = keyTracks.find(t => trackKey(t) === startKey) ?? keyTracks[0] ?? null;
  return {
    genres: normalizeGenres(raw.genres),
    scene: shortText(raw.scene),
    era: shortText(raw.era),
    keyTracks,
    whereToStart,
    whyItMatters: twoSentences(raw.why_it_matters) || null,
  };
}

function buildPrompt(album) {
  const lines = [`Album: "${album.title}" by ${album.artist}`];
  if (album.year) lines.push(`Year: ${album.year}`);
  if (album.country) lines.push(`Artist's country (ISO code): ${album.country}`);
  if (album.performers) lines.push(`Performers: ${album.performers}`);
  const tracks = Array.isArray(album.tracklist) ? album.tracklist : [];
  if (tracks.length > 0) {
    lines.push('Tracklist:');
    tracks.slice(0, 60).forEach((t, i) => lines.push(`${i + 1}. ${t.title}`));
  } else {
    lines.push('Tracklist: not available (leave key_tracks empty).');
  }
  return lines.join('\n');
}

function toContext(row) {
  return {
    genres: row.genres || [],
    scene: row.scene,
    era: row.era,
    keyTracks: row.key_tracks || [],
    whereToStart: row.where_to_start,
    whyItMatters: row.why_it_matters,
    model: row.model,
    createdAt: row.created_at,
  };
}

function createAlbumContext({ db, claude }) {
  const inFlight = new Map();

  async function get(albumId) {
    const { rows } = await db.query('SELECT * FROM album_context WHERE album_id = $1', [albumId]);
    return rows[0] ? toContext(rows[0]) : null;
  }

  async function run(albumId) {
    const { rows } = await db.query(
      'SELECT id, artist, title, year, country, performers, tracklist FROM albums WHERE id = $1',
      [albumId],
    );
    const album = rows[0];
    if (!album) return null;
    const raw = await claude.askJson({
      system: SYSTEM,
      prompt: buildPrompt(album),
      schema: SCHEMA,
      effort: 'medium',
      usage: { kind: 'context', albumId },
    });
    const ctx = checkContext(raw, album);
    const saved = await db.query(
      `INSERT INTO album_context (album_id, genres, scene, era, key_tracks, where_to_start, why_it_matters, model, prompt_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (album_id) DO UPDATE SET
         genres = EXCLUDED.genres, scene = EXCLUDED.scene, era = EXCLUDED.era,
         key_tracks = EXCLUDED.key_tracks, where_to_start = EXCLUDED.where_to_start,
         why_it_matters = EXCLUDED.why_it_matters, model = EXCLUDED.model,
         prompt_version = EXCLUDED.prompt_version, created_at = now()
       RETURNING *`,
      [albumId, ctx.genres, ctx.scene, ctx.era, ctx.keyTracks, ctx.whereToStart, ctx.whyItMatters, claude.model, PROMPT_VERSION],
    );
    return toContext(saved.rows[0]);
  }

  // Generates (or regenerates) and stores. Concurrent calls for one album
  // share a single Claude request.
  function generate(albumId) {
    if (!inFlight.has(albumId)) {
      inFlight.set(albumId, run(albumId).finally(() => inFlight.delete(albumId)));
    }
    return inFlight.get(albumId);
  }

  return { get, generate };
}

module.exports = { createAlbumContext, checkContext, normalizeGenre, checkKeyTracks, buildPrompt, PROMPT_VERSION };
