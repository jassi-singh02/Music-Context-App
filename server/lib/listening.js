// Your listening to one album, from its scrobbles, for the Listening log's
// charts: plays by month (with the longest gap), by hour and weekday, and
// sittings (plays less than 30 minutes apart). Times are read in the
// browser's time zone. computeListening is pure, for testing.
const { trackKey } = require('./track-plays');

const SITTING_GAP_MS = 30 * 60 * 1000;
const WHOLE_SHARE = 0.8; // a sitting that covers 80% of the tracklist plays the album
const RECENT_SITTINGS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function validZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

// A function from a Date to its local { year, month, day, hour, weekday (0 = Monday), dayNumber }.
function localParts(tz) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', weekday: 'short', hourCycle: 'h23',
  });
  return date => {
    const parts = Object.fromEntries(format.formatToParts(date).map(p => [p.type, p.value]));
    const year = Number(parts.year);
    const month = Number(parts.month);
    const day = Number(parts.day);
    return {
      year, month, day,
      hour: Number(parts.hour) % 24,
      weekday: WEEKDAYS.indexOf(parts.weekday),
      dayNumber: Date.UTC(year, month - 1, day) / DAY_MS,
    };
  };
}

const monthKey = (year, month) => `${year}-${String(month).padStart(2, '0')}`;

// rows: [{ played_at, track }] in any order. trackCount: the album's tracklist length (0 if unknown).
function computeListening(rows, { tz = 'UTC', trackCount = 0, now = new Date() } = {}) {
  const zone = validZone(tz);
  const local = localParts(zone);
  const plays = rows
    .map(r => ({ at: new Date(r.played_at), key: trackKey(r.track) }))
    .filter(p => !Number.isNaN(p.at.getTime()))
    .sort((a, b) => a.at - b.at);
  const hours = Array(24).fill(0);
  const weekdays = Array(7).fill(0);
  const days = new Set();
  const byMonth = new Map();
  const byYear = new Map();
  let gap = null;
  let previous = null;
  for (const play of plays) {
    const p = local(play.at);
    play.local = p;
    hours[p.hour] += 1;
    if (p.weekday >= 0) weekdays[p.weekday] += 1;
    days.add(p.dayNumber);
    byMonth.set(monthKey(p.year, p.month), (byMonth.get(monthKey(p.year, p.month)) || 0) + 1);
    byYear.set(p.year, (byYear.get(p.year) || 0) + 1);
    if (previous) {
      const between = p.dayNumber - previous.local.dayNumber;
      if (between > 0 && (!gap || between > gap.days)) gap = { days: between, from: previous.at, to: play.at };
    }
    previous = play;
  }

  // Every month from the first play to this one, empty months included.
  const months = [];
  const years = [];
  if (plays.length) {
    const first = plays[0].local;
    const last = local(now > plays[plays.length - 1].at ? now : plays[plays.length - 1].at);
    for (let y = first.year, m = first.month; y < last.year || (y === last.year && m <= last.month); m === 12 ? (y++, m = 1) : m++) {
      months.push({ month: monthKey(y, m), plays: byMonth.get(monthKey(y, m)) || 0 });
    }
    for (let y = first.year; y <= last.year; y++) years.push({ year: y, plays: byYear.get(y) || 0 });
  }

  // Sittings: runs of plays less than 30 minutes apart.
  const sittings = [];
  for (const play of plays) {
    const current = sittings[sittings.length - 1];
    if (current && play.at - current.lastAt < SITTING_GAP_MS) {
      current.lastAt = play.at;
      current.plays += 1;
      current.keys.add(play.key);
    } else {
      sittings.push({ startedAt: play.at, lastAt: play.at, plays: 1, keys: new Set([play.key]) });
    }
  }
  const shaped = sittings.map(s => ({ startedAt: s.startedAt, tracks: s.keys.size, plays: s.plays }));
  const wholeAt = trackCount > 0 ? Math.ceil(trackCount * WHOLE_SHARE) : Infinity;
  const longest = shaped.reduce((best, s) => (!best || s.tracks > best.tracks ? s : best), null);

  return {
    timeZone: zone,
    total: plays.length,
    days: days.size,
    firstPlayedAt: plays[0]?.at ?? null,
    lastPlayedAt: plays[plays.length - 1]?.at ?? null,
    years,
    months,
    gap,
    hours,
    weekdays,
    sittings: {
      total: shaped.length,
      single: shaped.filter(s => s.tracks === 1).length,
      whole: shaped.filter(s => s.tracks >= wholeAt).length,
      longest,
      recent: shaped.slice(-RECENT_SITTINGS),
    },
  };
}

// The album's scrobbles (filed under its name or a remembered Last.fm spelling), as computeListening reads them.
async function listening(db, album, { tz } = {}) {
  const { rows } = await db.query(
    `SELECT x.played_at, x.track FROM scrobbles x
      WHERE (x.artist_key, x.title_key) IN (
        SELECT a.artist_key, a.title_key FROM albums a WHERE a.id = $1
        UNION SELECT al.artist_key, al.title_key FROM lastfm_aliases al WHERE al.album_id = $1)`,
    [album.id],
  );
  const trackCount = Array.isArray(album.tracklist) ? album.tracklist.length : 0;
  return computeListening(rows, { tz, trackCount });
}

module.exports = { computeListening, listening, validZone };
