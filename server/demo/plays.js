// The invented listening history: { artist, album, track, playedAt } rows for
// two years up to `now`. The same `now` always gives the same history.
const { OBSESSIONS, DROPPED, PARTIAL, QUEUED, THIS_WEEK, PILE } = require('./story');

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS = 730;
const TYPICAL_TRACK_S = 230;
// How likely each hour of the day is, New York time: evenings most, nights least.
const HOURS = [3, 2, 1, 0, 0, 0, 1, 3, 6, 6, 4, 4, 5, 5, 4, 5, 6, 8, 10, 12, 14, 14, 11, 7];
const UTC_OFFSET_H = 5;

// Small seeded random numbers (mulberry32), so every rebuild tells the same story.
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const nameKey = title => title.toLowerCase().replace(/[’']/g, "'");
const byName = list => new Map(list.map(([title, ...rest]) => [nameKey(title), rest]));

function pickHour(random) {
  let left = random() * HOURS.reduce((a, b) => a + b, 0);
  return HOURS.findIndex(weight => (left -= weight) < 0);
}

// A sitting: the album from the top, sometimes cut short.
function sitting(album, daysAgo, now, random, { only = null } = {}) {
  const midnight = new Date(now - daysAgo * DAY_MS);
  midnight.setUTCHours(0, 0, 0, 0);
  let at = midnight.getTime() + ((pickHour(random) + UTC_OFFSET_H) * 60 + random() * 60) * 60 * 1000;
  let tracks = album.tracklist;
  if (only) tracks = tracks.slice(0, only);
  else if (random() < 0.3) tracks = tracks.slice(0, Math.max(1, Math.ceil(tracks.length * (0.3 + random() * 0.6))));
  const rows = [];
  for (const track of tracks) {
    if (at >= now) break;
    rows.push({ artist: album.artist, album: album.title, track: track.title, playedAt: new Date(at) });
    at += (track.duration || TYPICAL_TRACK_S) * 1000;
  }
  return rows;
}

// Sittings until about `plays` tracks: most of them near `when`, the rest anywhere from `oldest` to `newest`.
function listenTo(album, plays, { when, oldest = DAYS, newest = 9, only = null }, now, random) {
  const rows = [];
  for (let guard = 0; rows.length < plays && guard < 500; guard++) {
    const near = random() < 0.65;
    const spread = (random() + random() + random() - 1.5) * 50;
    const daysAgo = near ? when + spread : newest + random() * (oldest - newest);
    rows.push(...sitting(album, Math.min(oldest, Math.max(newest, daysAgo)), now, random, { only }));
  }
  return rows;
}

function inventPlays({ shelf, others }, now = Date.now()) {
  const random = randomFrom(20261227);
  const [obsessed, dropped, partial, pile] = [OBSESSIONS, DROPPED, PARTIAL, PILE].map(byName);
  const queued = new Set(QUEUED.map(nameKey));
  const thisWeek = THIS_WEEK.map(nameKey);
  const rows = [];

  for (const album of shelf) {
    const key = nameKey(album.title);
    if (!album.tracklist?.length || queued.has(key)) continue;
    if (dropped.has(key)) {
      const [plays, when] = dropped.get(key);
      rows.push(...listenTo(album, plays, { when, newest: 215 }, now, random));
    } else if (partial.has(key)) {
      const [plays, only] = partial.get(key);
      rows.push(...listenTo(album, plays, { when: 60 + random() * 300, only }, now, random));
    } else {
      const [plays, when] = obsessed.get(key) ?? [35 + Math.round(random() ** 2 * 190), 20 + random() * 600];
      rows.push(...listenTo(album, plays, { when }, now, random));
    }
    // The last seven days, most of it earlier in the list.
    const rank = thisWeek.indexOf(key);
    if (rank !== -1) {
      for (let n = 0; n < (rank < 3 ? 3 : rank < 7 ? 2 : 1); n++) rows.push(...sitting(album, 1 + random() * 5, now, random));
    }
  }
  for (const album of others) {
    const found = pile.get(nameKey(album.title));
    if (found && album.tracklist?.length) rows.push(...listenTo(album, found[0], { when: 60 + random() * 500 }, now, random));
  }
  return rows.sort((a, b) => a.playedAt - b.playedAt);
}

module.exports = { inventPlays, randomFrom, nameKey };
