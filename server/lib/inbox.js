// The weekly inbox: one batch of recs a week, built from the past 7 days of
// listening (Last.fm top albums plus dated log entries and ratings). Shares
// Resolve → Filter → Rank → Store with the album page (lib/recs.js).
const { toKey } = require('./normalize');
const { cleanRecs, keyOf } = require('./recs');

const PROMPT_VERSION = 2;
const CLAUDE_COUNT = 12;
const KEEP = 10;
const TOP_ARTISTS = 3;
const PER_ARTIST = 2;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 90 * 1000;
const BATCHES_SHOWN = 3;

const SYSTEM = `You recommend albums to one listener, based on what they listened to in the past week.
Rules:
- Recommend real, released studio or live albums that exist under exactly the artist and title you give. No singles, EPs, playlists or invented titles.
- Never recommend an album from the week's listening itself, or a remix, reissue or edition of one. Prefer artists who aren't in it.
- Weight albums the listener rated highly; treat low ratings as a signal of what didn't land.
- Each reason is one or two sentences and concrete: name the album from their week it connects to and how (a shared sound, producer, scene, lineage or influence). Never generic praise.
- Mix close neighbours with deeper cuts.
- The listener disliked the albums listed as "not my taste": avoid them and albums like them.
- Every entry is a final pick. If you reconsider one, leave it out: never write placeholders or notes to skip an entry. Fewer, real picks beat filler.
- through_line: 3 to 8 words naming the thread connecting the week's listening; if there is none, an honest phrase naming the eclecticism.
- Plain text only: no markdown.`;

const SCHEMA = {
  type: 'object',
  properties: {
    through_line: { type: 'string' },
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
  required: ['through_line', 'recs'],
  additionalProperties: false,
};

// The week's most-played artists, summed over their albums.
function topArtists(topAlbums, n = TOP_ARTISTS) {
  const byKey = new Map();
  for (const a of topAlbums) {
    const key = toKey(a.artist);
    const entry = byKey.get(key) ?? { name: a.artist, plays: 0 };
    entry.plays += a.plays;
    byKey.set(key, entry);
  }
  return [...byKey.values()].sort((x, y) => y.plays - x.plays).slice(0, n).map(e => e.name);
}

function buildPrompt({ topAlbums, logs, negatives }) {
  const lines = [];
  if (topAlbums.length) {
    lines.push('Most played this week (Last.fm):', ...topAlbums.map(a => `- ${a.artist} - ${a.title} (${a.plays} plays)`));
  }
  if (logs.length) {
    lines.push('', 'Logged this week:', ...logs.map(l => {
      const rating = l.rating === null ? '' : `, rated ${Number(l.rating)}/10`;
      return `- ${l.artist} - ${l.title} (${l.listenedOn}${rating})`;
    }));
  }
  if (negatives.length) {
    lines.push('', 'Not my taste (avoid these and albums like them):', ...negatives.map(n => `- ${n.artist} - ${n.title}`));
  }
  lines.push('', `Recommend ${CLAUDE_COUNT} albums.`);
  return lines.join('\n');
}

const dateOnly = d => d.toISOString().slice(0, 10);

function createInbox({ db, claude, lastfm, recs }) {
  const p = recs.pipeline;
  let inFlight = null;

  async function seed() {
    const top = await lastfm.getTopAlbums('7day', 10);
    const topAlbums = top
      .map(a => ({ artist: a.artist?.name, title: a.name, plays: Number(a.playcount) || 0 }))
      .filter(a => typeof a.artist === 'string' && a.artist && typeof a.title === 'string' && a.title);
    const { rows } = await db.query(
      `SELECT a.artist, a.title, to_char(l.listened_on, 'YYYY-MM-DD') AS listened_on, l.rating
         FROM log_entries l
         JOIN shelf_entries s ON s.id = l.shelf_entry_id
         JOIN albums a ON a.id = s.album_id
        WHERE l.listened_on >= CURRENT_DATE - 6
        ORDER BY l.listened_on DESC, l.created_at DESC
        LIMIT 30`,
    );
    const logs = rows.map(r => ({ artist: r.artist, title: r.title, listenedOn: r.listened_on, rating: r.rating }));
    return { topAlbums, logs };
  }

  async function run() {
    const week = await seed();
    // An empty week: nothing to build from, so no batch (and no Claude call).
    if (week.topAlbums.length === 0 && week.logs.length === 0) return { skipped: true };

    const excluded = await p.exclusions();
    // Recs still waiting in earlier batches aren't repeated.
    const waiting = await db.query(
      `SELECT artist_key, title_key FROM recommendations WHERE inbox_batch_id IS NOT NULL AND feedback = 'pending'`,
    );
    for (const row of waiting.rows) excluded.keys.add(`${row.artist_key}\t${row.title_key}`);

    const weekArtists = [...week.topAlbums, ...week.logs].map(a => a.artist);
    const [raw, fromLastfm] = await Promise.all([
      p.negatives().then(negatives => claude.askJson({
        system: SYSTEM,
        prompt: buildPrompt({ ...week, negatives }),
        schema: SCHEMA,
        effort: 'medium',
        usage: { kind: 'inbox' },
      })),
      p.similarArtistAlbums(topArtists(week.topAlbums), { perSeed: PER_ARTIST, excluded, skipArtists: weekArtists }),
    ]);
    const fromClaude = cleanRecs(raw, CLAUDE_COUNT);
    const throughLine = typeof raw?.through_line === 'string' ? raw.through_line.replace(/\s+/g, ' ').trim().slice(0, 200) : null;

    const { candidates, ranked } = await p.resolveAndRank([...fromClaude, ...fromLastfm], {
      excluded,
      skipKeys: [...week.topAlbums, ...week.logs].map(a => keyOf(a.artist, a.title)),
      keep: KEEP,
    });

    const today = new Date();
    const batchId = await db.transaction(async client => {
      const { rows } = await client.query(
        `INSERT INTO inbox_batches (week_start, week_end, through_line, seed, candidates, kept)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          dateOnly(new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000)), dateOnly(today), throughLine || null,
          JSON.stringify({
            topAlbums: week.topAlbums.slice(0, 5).map(a => `${a.artist} – ${a.title}`),
            logged: week.logs.length,
            promptVersion: PROMPT_VERSION,
          }),
          candidates, ranked.length,
        ],
      );
      await p.store(client, { batchId: rows[0].id }, ranked);
      return rows[0].id;
    });
    return { batchId: Number(batchId) };
  }

  // One run at a time, whoever asks (the hourly check or "Generate now").
  function generate() {
    if (!inFlight) inFlight = run().finally(() => { inFlight = null; });
    return inFlight;
  }

  async function lastSeenAt() {
    return (await db.query('SELECT inbox_last_seen_at FROM settings WHERE id = 1')).rows[0]?.inbox_last_seen_at ?? null;
  }

  // The latest batches with their cards (unanswered, or added and not yet
  // cleared with ×), plus recs snoozed before R6f whose 30 days are up. Opening the inbox marks everything as seen.
  async function list({ markSeen = true } = {}) {
    const seenBefore = await lastSeenAt();
    const batchRows = (await db.query(
      'SELECT * FROM inbox_batches ORDER BY created_at DESC LIMIT $1', [BATCHES_SHOWN],
    )).rows;
    const batches = [];
    for (const b of batchRows) {
      const { rows } = await db.query(
        `${p.REC_SELECT} WHERE r.inbox_batch_id = $1 AND ${p.SHOWN_SQL} ORDER BY r.position`, [b.id],
      );
      batches.push({
        id: Number(b.id),
        createdAt: b.created_at,
        weekStart: b.week_start,
        weekEnd: b.week_end,
        throughLine: b.through_line,
        seed: b.seed,
        kept: b.kept,
        isNew: !seenBefore || b.created_at > seenBefore,
        recs: (await p.stillWanted(rows)).map(p.toRec),
      });
    }
    const back = await db.query(
      `${p.REC_SELECT} WHERE r.feedback = 'later' AND r.snooze_until <= now() AND r.cleared_at IS NULL
       ORDER BY r.snooze_until DESC LIMIT 20`,
    );
    const returning = (await p.stillWanted(back.rows)).map(p.toRec);
    if (markSeen) await db.query('UPDATE settings SET inbox_last_seen_at = now() WHERE id = 1');
    return { batches, returning, lastSeenAt: seenBefore, generating: Boolean(inFlight) };
  }

  // New since the inbox was last opened: pending recs in newer batches, and
  // snoozed recs that came back since.
  async function unreadCount() {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n
         FROM recommendations r
         CROSS JOIN (SELECT COALESCE(inbox_last_seen_at, '-infinity'::timestamptz) AS seen FROM settings WHERE id = 1) st
         LEFT JOIN inbox_batches b ON b.id = r.inbox_batch_id
        WHERE (r.feedback = 'pending' AND b.created_at > st.seen)
           OR (r.feedback = 'later' AND r.snooze_until <= now() AND r.snooze_until > st.seen)`,
    );
    return rows[0].n;
  }

  async function checkIfDue() {
    const last = (await db.query('SELECT max(created_at) AS at FROM inbox_batches')).rows[0].at;
    if (last && Date.now() - new Date(last).getTime() < WEEK_MS) return null;
    const result = await generate();
    if (result.skipped) console.log('Inbox: no listening in the past 7 days, no batch this time');
    else console.log(`Inbox: new weekly batch ${result.batchId}`);
    return result;
  }

  function start() {
    const check = () => checkIfDue().catch(error => console.error('Inbox:', error.message));
    setTimeout(check, FIRST_CHECK_MS).unref();
    setInterval(check, CHECK_EVERY_MS).unref();
  }

  return { generate, list, unreadCount, checkIfDue, start };
}

module.exports = { createInbox, buildPrompt, topArtists };
