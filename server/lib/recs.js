// Recommendations: Generate → Resolve → Filter → Rank → Store → Show.
// Claude and Last.fm only propose artist + title; the resolver decides whether
// each album is real, and your shelf, feedback and plays decide what you see.
const { stripEdition, toKey, spotifyUrlFor } = require('./normalize');
const { prepareFromName, upsertAlbum, enrichInBackground } = require('./resolver');
const { PLAYS_JOIN } = require('./shelf-store');
const { PRUNE_TAGS_SQL } = require('./tags');
const { ValidationError } = require('./shelf-rules');

const PROMPT_VERSION = 2;
const CLAUDE_COUNT = 8;
const LASTFM_ARTISTS = 4;
const KEEP = 10;
const SHOW = 5;
const MAX_FULL_LISTENS = 10;
const NEGATIVES = 20;

const SYSTEM = `You recommend albums to one listener, starting from an album they are looking at.
Rules:
- Recommend real, released studio or live albums that exist under exactly the artist and title you give. No singles, EPs, playlists or invented titles.
- At most one album by the seed album's own artist; prefer other artists.
- Each reason is one or two sentences and concrete: a shared sound, producer, scene, lineage or influence that links it to the seed album. Never generic praise ("a classic", "influential") without saying exactly why.
- Mix the obvious with the less known: some close neighbours, some deeper cuts.
- The listener disliked the albums listed as "not my taste": avoid them and albums like them.
- Every entry is a final pick. If you reconsider one, leave it out: never write placeholders or notes to skip an entry.
- Plain text only: no markdown.`;

const SCHEMA = {
  type: 'object',
  properties: {
    recs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          artist: { type: 'string' },
          title: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['artist', 'title', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['recs'],
  additionalProperties: false,
};

const JUNK = /\bplaceholder\b|\bskip this\b|\bsee next\b|\bignore this\b|^(tbd|n\/a|none|unknown)$/i;

const MAX_VERDICT_NOTE = 500;

// R6f: a card stays on the page until × clears it: unanswered, added (Queue
// or Collect), or snoozed with Later (before R6f) and back.
function isShown(row, now = new Date()) {
  if (row.cleared_at) return false;
  if (row.feedback === 'pending' || row.feedback === 'saved') return true;
  return row.feedback === 'later' && row.snooze_until !== null && new Date(row.snooze_until) <= now;
}

// The same rule in SQL, for album pages and inbox batches (alias r).
const SHOWN_SQL = `r.cleared_at IS NULL AND r.feedback IN ('pending', 'saved')`;

// Rate recommendation: { verdict: 'up' | 'down', note? }. The note is
// optional, spaces collapsed, at most 500 characters.
function parseVerdict(body = {}) {
  const { verdict, note } = body ?? {};
  if (verdict !== 'up' && verdict !== 'down') throw new ValidationError('verdict must be up or down');
  if (note !== undefined && note !== null && typeof note !== 'string') throw new ValidationError('note must be text');
  const clean = typeof note === 'string' ? note.replace(/[ \t]+/g, ' ').trim() : '';
  if ([...clean].length > MAX_VERDICT_NOTE) throw new ValidationError(`note must be at most ${MAX_VERDICT_NOTE} characters`);
  return { verdict, note: clean || null };
}

const keyOf = (artist, title) => `${toKey(artist)}\t${toKey(stripEdition(title))}`;

function cleanText(value, max) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

// Defensive: whatever Claude returned, keep only well-formed, distinct recs.
function cleanRecs(raw, limit = CLAUDE_COUNT) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(raw?.recs) ? raw.recs : []) {
    const artist = cleanText(item?.artist, 200);
    const title = cleanText(item?.title, 200);
    const reason = cleanText(item?.reason, 600);
    // Every Claude rec needs a reason; placeholders and second thoughts
    // ("Skip this one") never reach the page.
    if (!artist || !title || !reason) continue;
    if (JUNK.test(`${artist} ${title}`) || JUNK.test(reason)) continue;
    const key = keyOf(artist, title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ artist, title, reason, source: 'claude' });
  }
  return out.slice(0, limit);
}

// Unheard albums first: 1.0 never played, 0.8 sampled (plays but not one
// full listen), 0.6 ÷ full listens for 1–10, null (filtered out) above 10.
function rankWeight({ plays, fullListens }) {
  if (!plays) return 1;
  if (!fullListens) return 0.8;
  if (fullListens > MAX_FULL_LISTENS) return null;
  return 0.6 / fullListens;
}

// Highest weight first; ties keep their order (Claude's order, then Last.fm's).
function rank(candidates) {
  return candidates
    .map((c, index) => ({ c, index }))
    .sort((x, y) => y.c.weight - x.c.weight || x.index - y.index)
    .map(({ c }) => c);
}

// already: albums recommended from this seed before (a top-up must not repeat them).
function buildPrompt(album, context, negatives, already = []) {
  const lines = [
    `Seed album: ${album.artist} - ${album.title}${album.year ? ` (${album.year})` : ''}`,
  ];
  if (context?.genres?.length) lines.push(`Genres: ${context.genres.join(', ')}`);
  if (context?.scene) lines.push(`Scene: ${context.scene}`);
  if (negatives.length) {
    lines.push('', 'Not my taste (avoid these and albums like them):', ...negatives.map(n => `- ${n.artist} - ${n.title}`));
  }
  if (already.length) {
    lines.push('', 'Already recommended from this album (do not repeat these):', ...already.map(a => `- ${a.artist} - ${a.title}`));
  }
  lines.push('', `Recommend ${CLAUDE_COUNT} albums.`);
  return lines.join('\n');
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function toRec(row) {
  const verified = row.to_album_id !== null && row.album_verified;
  return {
    id: Number(row.id),
    source: row.rec_source,
    reason: row.reason,
    feedback: row.feedback,
    snoozeUntil: row.snooze_until,
    verdict: row.verdict ?? null,
    verdictNote: row.verdict_note ?? null,
    cleared: Boolean(row.cleared_at),
    // Where the album is now, if it's in the Collection.
    shelf: row.shelf_entry_id && !row.shelf_archived_at ? (row.shelf_queued_at ? 'queued' : 'collected') : null,
    verified: Boolean(verified),
    album: {
      id: row.to_album_id === null ? null : Number(row.to_album_id),
      artist: row.album_artist ?? row.artist,
      title: row.album_title ?? row.title,
      year: row.album_year ?? null,
      coverUrl: verified ? row.album_cover_url : null,
      // Exact album when matched, else a search on the rec's own names.
      spotifyUrl: spotifyUrlFor(row.album_spotify_id, row.album_artist ?? row.artist, row.album_title ?? row.title),
    },
    plays: row.plays ?? null,
    fullListens: row.full_listens ?? null,
  };
}

function createRecs({ db, claude, lastfm, shelf, tags = null, lastfmSync = null, writeups = null, spotifyAlbums = null, spotifyLibrary = null, moods = null, albumYears = null }) {
  const inFlight = new Map();
  const topUps = new Map();

  // Albums never to recommend: anything with a shelf entry (archived too),
  // anything already answered, and names dismissed from the Listened pile.
  // Keys catch unverified recs and other editions.
  async function exclusions(client = db) {
    const { rows } = await client.query(`
      SELECT a.id AS album_id, a.artist_key, a.title_key
        FROM shelf_entries s JOIN albums a ON a.id = s.album_id
      UNION ALL
      SELECT r.to_album_id, r.artist_key, r.title_key
        FROM recommendations r
       WHERE r.feedback IN ('saved', 'heard', 'dismissed', 'not_my_taste')
          OR (r.feedback = 'later' AND r.snooze_until > now())
      UNION ALL
      SELECT NULL, d.artist_key, d.title_key FROM pile_dismissals d`);
    const ids = new Set();
    const keys = new Set();
    for (const row of rows) {
      if (row.album_id !== null) ids.add(Number(row.album_id));
      keys.add(`${row.artist_key}\t${row.title_key}`);
    }
    return { ids, keys };
  }

  async function negatives() {
    const { rows } = await db.query(
      `SELECT DISTINCT ON (artist_key, title_key) artist, title, acted_at FROM recommendations
        WHERE feedback = 'not_my_taste' ORDER BY artist_key, title_key, acted_at DESC`,
    );
    return rows.sort((a, b) => b.acted_at - a.acted_at).slice(0, NEGATIVES);
  }

  async function claudeCandidates(album, already = []) {
    // Genres and scene come from sources (Wikipedia, MusicBrainz), never from Claude.
    const [negs, ctx] = await Promise.all([
      negatives(),
      writeups ? writeups.factsForRecs(album.id).catch(() => null) : null,
    ]);
    const raw = await claude.askJson({
      system: SYSTEM,
      prompt: buildPrompt(album, ctx, negs, already),
      schema: SCHEMA,
      effort: 'medium',
      usage: { kind: 'recs', albumId: album.id },
    });
    return cleanRecs(raw);
  }

  // For each seed artist, the most-played album of up to `perSeed` similar
  // artists that isn't excluded (trying each artist's top 3 albums).
  async function similarArtistAlbums(seedArtists, { perSeed, excluded, skipArtists = [] }) {
    const skip = new Set([...seedArtists, ...skipArtists].map(toKey));
    const out = [];
    for (const seed of seedArtists) {
      try {
        const similar = (await lastfm.getSimilarArtists(seed, perSeed + 4))
          .filter(name => !skip.has(toKey(name)))
          .slice(0, perSeed);
        const picks = await mapLimit(similar, 2, async artist => {
          const albums = (await lastfm.getArtistTopAlbums(artist, 6)).sort((a, b) => b.playcount - a.playcount);
          return albums.slice(0, 3).find(a => !excluded.keys.has(keyOf(a.artist, a.title))) ?? null;
        });
        for (const a of picks.filter(Boolean)) {
          skip.add(toKey(a.artist));
          out.push({
            artist: a.artist, title: a.title, source: 'lastfm',
            reason: `Last.fm lists ${a.artist} among the artists most similar to ${seed}.`,
          });
        }
      } catch (error) {
        console.error('Recs (Last.fm):', error.message);
      }
    }
    return out;
  }

  // Deezer match without enrichment: rec albums get MusicBrainz details only
  // once saved or opened (their year is looked up once they're stored, below).
  async function resolve(candidate) {
    const data = await prepareFromName(candidate.artist, candidate.title);
    if (!data.verified) return { ...candidate, albumId: null };
    const albumId = Number(await db.transaction(client => upsertAlbum(client, data)));
    return { ...candidate, artist: data.artist, title: data.title, albumId };
  }

  async function libraryPlays(artist, title) {
    const { rows } = await db.query(
      `SELECT sum(playcount)::int AS plays FROM lastfm_library WHERE artist_key = $1 AND title_key = $2`,
      [toKey(artist), toKey(stripEdition(title))],
    );
    return rows[0].plays ?? 0;
  }

  // Resolve → Filter → Rank. proposed: [{ artist, title, reason, source }] in
  // source order. skipKeys / skipIds: extra albums never to return (the seed).
  async function resolveAndRank(proposed, { excluded, skipKeys = [], skipIds = [], keep = KEEP }) {
    const seen = new Set(skipKeys);
    const fresh = proposed.filter(c => {
      const key = keyOf(c.artist, c.title);
      if (seen.has(key) || excluded.keys.has(key)) return false;
      seen.add(key);
      return true;
    });

    const resolved = await mapLimit(fresh, 3, c => resolve(c).catch(error => {
      console.error('Recs (resolve):', error.message);
      return { ...c, albumId: null };
    }));

    const ids = new Set(skipIds);
    const kept = [];
    for (const c of resolved) {
      if (c.albumId !== null) {
        if (ids.has(c.albumId) || excluded.ids.has(c.albumId)) continue;
        ids.add(c.albumId);
        const known = await shelf.getAlbum(c.albumId);
        c.plays = known.plays;
        c.fullListens = known.fullListens;
      } else {
        c.plays = await libraryPlays(c.artist, c.title);
        c.fullListens = null;
      }
      c.weight = rankWeight(c);
      if (c.weight !== null) kept.push(c);
    }
    return { candidates: fresh.length, ranked: rank(kept).slice(0, keep) };
  }

  // Stores ranked recs for an album page (fromAlbumId) or an inbox batch (batchId).
  async function store(client, { fromAlbumId = null, batchId = null }, ranked, start = 0) {
    for (const [index, c] of ranked.entries()) {
      const position = start + index;
      await client.query(
        `INSERT INTO recommendations (from_album_id, inbox_batch_id, to_album_id, artist, title, artist_key, title_key,
                                      rec_source, reason, rank_weight, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [fromAlbumId, batchId, c.albumId, c.artist, c.title, toKey(c.artist), toKey(stripEdition(c.title)),
          c.source, c.reason, c.weight, position],
      );
      // Rec cards show a year only once a source confirms it (D3): a MusicBrainz
      // lookup now. The album row is already committed, so this can start before the recs are.
      if (c.albumId) albumYears?.checkInBackground(c.albumId);
    }
  }

  async function run(albumId) {
    const album = await shelf.getAlbum(albumId);
    if (!album) return null;
    const excluded = await exclusions();
    const [fromClaude, fromLastfm] = await Promise.all([
      claudeCandidates(album),
      similarArtistAlbums([album.artist], { perSeed: LASTFM_ARTISTS, excluded }),
    ]);
    const { candidates, ranked } = await resolveAndRank([...fromClaude, ...fromLastfm], {
      excluded, skipKeys: [keyOf(album.artist, album.title)], skipIds: [albumId],
    });

    await db.transaction(async client => {
      // A new set replaces the page. Unrated, unanswered recs go; a rated one
      // is kept (cleared, as if ×) so its rating survives, and cards added
      // from the old set are cleared.
      await client.query(
        `DELETE FROM recommendations WHERE from_album_id = $1 AND feedback = 'pending' AND verdict IS NULL`, [albumId],
      );
      await client.query(
        `UPDATE recommendations
            SET cleared_at = now(),
                acted_at = CASE WHEN feedback = 'pending' THEN now() ELSE acted_at END,
                feedback = CASE WHEN feedback = 'pending' THEN 'dismissed'::rec_feedback ELSE feedback END
          WHERE from_album_id = $1 AND cleared_at IS NULL AND feedback IN ('pending', 'saved')`,
        [albumId],
      );
      await store(client, { fromAlbumId: albumId }, ranked);
      await client.query(
        `INSERT INTO rec_runs (album_id, candidates, kept) VALUES ($1, $2, $3)
         ON CONFLICT (album_id) DO UPDATE SET generated_at = now(), candidates = EXCLUDED.candidates, kept = EXCLUDED.kept`,
        [albumId, candidates, ranked.length],
      );
    });
    return list(albumId);
  }

  const REC_SELECT = `
    SELECT r.*, a.artist AS album_artist, a.title AS album_title, a.year AS album_year,
           a.cover_url AS album_cover_url, a.verified AS album_verified, a.spotify_id AS album_spotify_id,
           pc.plays, pc.full_listens,
           se.id AS shelf_entry_id, se.queued_at AS shelf_queued_at, se.archived_at AS shelf_archived_at
      FROM recommendations r
      LEFT JOIN albums a ON a.id = r.to_album_id
      LEFT JOIN shelf_entries se ON se.album_id = r.to_album_id
      ${PLAYS_JOIN}`;

  // Drops stored recs answered (elsewhere) or shelved since they were stored.
  // A card added from here stays: its album is on the shelf because of it.
  async function stillWanted(rows) {
    const excluded = await exclusions();
    return rows.filter(row => row.feedback === 'saved' || (
      !(row.to_album_id !== null && excluded.ids.has(Number(row.to_album_id)))
      && !excluded.keys.has(`${row.artist_key}\t${row.title_key}`)
      && !(row.full_listens > MAX_FULL_LISTENS)));
  }

  // Artists marked "not my taste" from this seed album: their other recs here
  // are hidden too (only for this album; Undo brings them back).
  async function tasteBlockedArtists(albumId) {
    const { rows } = await db.query(
      `SELECT DISTINCT artist_key FROM recommendations WHERE from_album_id = $1 AND feedback = 'not_my_taste'`,
      [albumId],
    );
    return new Set(rows.map(r => r.artist_key));
  }

  // Every card for the album still worth showing, best first: unanswered
  // recs, and added ones until × clears them.
  async function shown(albumId) {
    const [{ rows }, blocked] = await Promise.all([
      db.query(
        `${REC_SELECT}
         WHERE r.from_album_id = $1 AND ${SHOWN_SQL}
         ORDER BY r.position`,
        [albumId],
      ),
      tasteBlockedArtists(albumId),
    ]);
    return (await stillWanted(rows)).filter(row => row.feedback === 'saved' || !blocked.has(row.artist_key));
  }

  // The pending recs to show, best first, re-checked against the shelf and
  // feedback given since they were stored. null if never generated.
  // toppingUp: a replacement is being fetched after ×.
  async function list(albumId) {
    const run = (await db.query('SELECT generated_at FROM rec_runs WHERE album_id = $1', [albumId])).rows[0];
    if (!run) return null;
    const recs = (await shown(albumId)).slice(0, SHOW).map(toRec);
    return { recs, generatedAt: run.generated_at, toppingUp: topUps.has(albumId) };
  }

  // After × leaves fewer than SHOW cards and no spares:
  // one Claude call, told what this album already recommended, adds new spares
  // after the existing ones. Never replaces anything.
  async function topUp(albumId) {
    const album = await shelf.getAlbum(albumId);
    if (!album) return;
    const [excluded, blocked, previous, left] = await Promise.all([
      exclusions(),
      tasteBlockedArtists(albumId),
      db.query(
        `SELECT artist, title, artist_key, title_key, position FROM recommendations WHERE from_album_id = $1 ORDER BY position`,
        [albumId],
      ),
      shown(albumId),
    ]);
    const already = previous.rows;
    const fromClaude = (await claudeCandidates(album, already.slice(-40)))
      .filter(c => !blocked.has(toKey(c.artist)));
    const { ranked } = await resolveAndRank(fromClaude, {
      excluded,
      skipKeys: [keyOf(album.artist, album.title), ...already.map(a => `${a.artist_key}\t${a.title_key}`)],
      skipIds: [albumId, ...left.map(r => Number(r.to_album_id)).filter(Boolean)],
      keep: KEEP - left.length,
    });
    if (!ranked.length) return;
    const start = already.length ? Math.max(...already.map(a => a.position)) + 1 : 0;
    await db.transaction(client => store(client, { fromAlbumId: albumId }, ranked, start));
  }

  function topUpInBackground(albumId) {
    if (topUps.has(albumId) || inFlight.has(albumId)) return;
    topUps.set(albumId, topUp(albumId)
      .catch(error => console.error('Recs (top-up):', error.message))
      .finally(() => topUps.delete(albumId)));
  }

  async function maybeTopUp(albumId) {
    const left = await shown(albumId);
    if (left.length < SHOW) topUpInBackground(albumId);
  }

  function generate(albumId) {
    if (!inFlight.has(albumId)) {
      inFlight.set(albumId, run(albumId).finally(() => inFlight.delete(albumId)));
    }
    return inFlight.get(albumId);
  }

  async function getRec(client, id) {
    const { rows } = await client.query(`${REC_SELECT} WHERE r.id = $1`, [id]);
    return rows[0] ?? null;
  }

  // Add: Queue or Collect (round 6). Creates the album row for an unverified
  // rec and the shelf entry if needed; returns what Undo needs to put things back.
  async function addToShelf(client, row, { queued, log = null, tagNames = [] }) {
    let albumId = row.to_album_id === null ? null : Number(row.to_album_id);
    let matchCandidates = null;
    if (albumId === null) {
      const data = await prepareFromName(row.artist, row.title);
      albumId = Number(await upsertAlbum(client, data));
      matchCandidates = data.verified ? null : data.matchCandidates;
    }
    const prev = (await client.query(
      'SELECT id, queued_at, archived_at FROM shelf_entries WHERE album_id = $1', [albumId],
    )).rows[0];
    const sourceType = row.rec_source === 'claude' ? 'ai_rec' : 'lastfm';
    const added = await shelf.saveAction(client, albumId, { sourceType, queued, log });
    const tagIds = tagNames.length && tags ? await tags.attachNames(client, albumId, tagNames) : [];
    if (added.created) {
      const detail = await sourceDetail(client, row);
      await client.query('UPDATE shelf_entries SET source_detail = $2 WHERE id = $1', [added.id, detail.slice(0, 200)]);
      if (matchCandidates?.length) await shelf.setMatchCandidates(client, added.id, matchCandidates);
    }
    return {
      albumId,
      undo: {
        entryId: added.id,
        created: added.created,
        logId: added.logId,
        albumId,
        tagIds,
        prevQueuedAt: prev?.queued_at ?? null,
        prevArchivedAt: prev?.archived_at ?? null,
      },
    };
  }

  // "rec from Madvillainy" or "weekly inbox Dec 18, 2026".
  async function sourceDetail(client, row) {
    if (row.from_album_id !== null) {
      const seed = (await client.query('SELECT title FROM albums WHERE id = $1', [row.from_album_id])).rows[0];
      if (seed) return `rec from ${seed.title}`;
    }
    if (row.inbox_batch_id !== null) {
      const batch = (await client.query('SELECT created_at FROM inbox_batches WHERE id = $1', [row.inbox_batch_id])).rows[0];
      if (batch) {
        const date = batch.created_at.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        return `weekly inbox ${date}`;
      }
    }
    return 'recommendation';
  }

  async function undoShelf(client, undo) {
    if (!undo?.entryId) return;
    // Tags the Collect form put on the album come off again.
    if (undo.tagIds?.length) {
      await client.query('DELETE FROM album_tags WHERE album_id = $1 AND tag_id = ANY($2::bigint[])', [undo.albumId, undo.tagIds]);
      await client.query(PRUNE_TAGS_SQL);
    }
    if (undo.created) {
      await client.query('DELETE FROM shelf_entries WHERE id = $1', [undo.entryId]);
      return;
    }
    // logId: "Already heard it" logged before round 6; those can still be undone.
    if (undo.logId) await client.query('DELETE FROM log_entries WHERE id = $1', [undo.logId]);
    await client.query(
      'UPDATE shelf_entries SET queued_at = $2, archived_at = $3, updated_at = now() WHERE id = $1',
      [undo.entryId, undo.prevQueuedAt, undo.prevArchivedAt],
    );
  }

  // R6f: save = Add → Queue, collect = Add → Collect (optional log and tags),
  // dismiss = × (clears the card), undo = the last of these taken back.
  // Later, Already heard it and Not my taste are gone from the card; their
  // old rows still count (exclusions, negatives).
  const ACTIONS = ['save', 'collect', 'dismiss', 'undo'];

  // Returns { rec, albumId? } or null if there is no such rec.
  // extra (collect only): { log, tags: [names] }.
  async function feedback(id, action, { log = null, tags: tagNames = [] } = {}) {
    let savedAlbumId = null;
    let seedAlbumId = null;
    let undoneAlbumId = null;
    const result = await db.transaction(async client => {
      const row = await getRec(client, id);
      if (!row) return null;
      if (action === 'undo') {
        if (row.cleared_at) {
          // × taken back: the card returns as it was (added, rated or not).
          await client.query(
            `UPDATE recommendations
                SET cleared_at = NULL,
                    acted_at = CASE WHEN feedback = 'dismissed' THEN NULL ELSE acted_at END,
                    feedback = CASE WHEN feedback = 'dismissed' THEN 'pending'::rec_feedback ELSE feedback END
              WHERE id = $1`,
            [id],
          );
        } else {
          if (row.feedback === 'saved' || row.feedback === 'heard') {
            await undoShelf(client, row.undo);
            undoneAlbumId = row.undo?.albumId ?? null;
          }
          await client.query(
            `UPDATE recommendations SET feedback = 'pending', snooze_until = NULL, undo = NULL, acted_at = NULL WHERE id = $1`,
            [id],
          );
        }
        return { rec: toRec(await getRec(client, id)) };
      }
      if (!isShown(row)) return { rec: toRec(row), unchanged: true };
      if (action === 'dismiss') {
        seedAlbumId = row.from_album_id === null ? null : Number(row.from_album_id);
        await client.query(
          `UPDATE recommendations
              SET cleared_at = now(),
                  acted_at = CASE WHEN feedback = 'saved' THEN acted_at ELSE now() END,
                  feedback = CASE WHEN feedback = 'saved' THEN feedback ELSE 'dismissed'::rec_feedback END
            WHERE id = $1`,
          [id],
        );
        return { rec: toRec(await getRec(client, id)) };
      }
      // save / collect: once per card.
      if (row.feedback === 'saved') return { rec: toRec(row), unchanged: true };
      const added = await addToShelf(client, row, {
        queued: action === 'save',
        log: action === 'collect' ? log : null,
        tagNames: action === 'collect' ? tagNames : [],
      });
      savedAlbumId = added.albumId;
      await client.query(
        `UPDATE recommendations SET feedback = 'saved', to_album_id = $2, undo = $3, acted_at = now(), snooze_until = NULL
         WHERE id = $1`,
        [id, added.albumId, JSON.stringify(added.undo)],
      );
      return { rec: toRec(await getRec(client, id)), albumId: savedAlbumId };
    });
    // A saved album gets its MusicBrainz details, writeups and Last.fm track count now.
    if (savedAlbumId !== null) {
      if (writeups) writeups.ensureInBackground(savedAlbumId);
      else enrichInBackground(db, savedAlbumId);
      spotifyAlbums?.ensureInBackground(savedAlbumId);
      moods?.ensureInBackground(savedAlbumId);
      lastfmSync?.fillTrackCounts([savedAlbumId]).catch(error => console.error('Track count:', error.message));
      if (action === 'collect') spotifyLibrary?.want(savedAlbumId).catch(error => console.error('Spotify library:', error.message));
    }
    // An undone Collect comes off your Spotify library again (if it was saved for it).
    if (undoneAlbumId !== null) {
      spotifyLibrary?.unwant(Number(undoneAlbumId)).catch(error => console.error('Spotify library:', error.message));
    }
    // × fetches a replacement once the spares run out.
    if (seedAlbumId !== null) {
      await maybeTopUp(seedAlbumId).catch(error => console.error('Recs (top-up):', error.message));
    }
    return result;
  }

  // Rate recommendation (stored only, R6f). verdict null clears the rating.
  // Returns { rec }, null if there is no such rec, or { notShown } once × has
  // cleared it.
  async function rate(id, rating) {
    return db.transaction(async client => {
      const row = await getRec(client, id);
      if (!row) return null;
      if (!isShown(row)) return { notShown: true };
      await client.query(
        `UPDATE recommendations SET verdict = $2, verdict_note = $3, verdict_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END
         WHERE id = $1`,
        [id, rating?.verdict ?? null, rating?.note ?? null],
      );
      return { rec: toRec(await getRec(client, id)) };
    });
  }

  // Resolves when any top-up for the album finishes (for the panel to wait on).
  function waitForTopUp(albumId) {
    return topUps.get(albumId) ?? Promise.resolve();
  }

  return {
    list, generate, feedback, rate, waitForTopUp, ACTIONS,
    // For the weekly inbox (lib/inbox.js), which shares the pipeline.
    pipeline: { exclusions, negatives, similarArtistAlbums, resolveAndRank, store, stillWanted, REC_SELECT, SHOWN_SQL, toRec },
  };
}

module.exports = { createRecs, cleanRecs, rankWeight, rank, buildPrompt, keyOf, isShown, parseVerdict, PROMPT_VERSION };
