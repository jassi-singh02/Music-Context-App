// One track per album for a shelf's playlist (Phase 3, S3), and the
// playlist's name and description. Pure: no database, no Spotify.
//
// The pick: your most-played track if it has 5+ plays, else Last.fm's #1 for
// everyone, else track 1. It's chosen against the album's own tracklist, then
// found on Spotify's by title; if Spotify spells it differently, Spotify's
// first track stands in.
const { trackKey, looseKey } = require('./track-plays');

const MIN_MY_PLAYS = 5;
const NAME_SUFFIX = ' · Music Console';
const NAME_MAX = 100;
// Spotify cuts descriptions at about 300 characters.
const DESCRIPTION_MAX = 300;
const DESCRIPTION_LEAD = 'Managed by Music Console.';

function topIndex(counts, min) {
  let best = -1;
  counts.forEach((n, i) => {
    if (typeof n === 'number' && n >= min && (best < 0 || n > counts[best])) best = i;
  });
  return best;
}

// tracklist: [{ title }]; mine: your plays per track (same order); everyone:
// Last.fm plays per track, null where unknown (same order).
// Returns { source: 'mine' | 'everyone' | 'first', title, key }. key changes
// when the pick does, so an unchanged album needs no Spotify lookup.
function choosePick({ tracklist = [], mine = [], everyone = [] } = {}) {
  const titled = Array.isArray(tracklist) ? tracklist : [];
  const own = topIndex(mine, MIN_MY_PLAYS);
  if (own >= 0 && titled[own]) {
    return { source: 'mine', title: titled[own].title, key: `mine:${trackKey(titled[own].title)}` };
  }
  const all = topIndex(everyone, 1);
  if (all >= 0 && titled[all]) {
    return { source: 'everyone', title: titled[all].title, key: `everyone:${trackKey(titled[all].title)}` };
  }
  return { source: 'first', title: null, key: 'first' };
}

function inOrder(tracks) {
  return tracks
    .filter(t => t?.uri)
    .sort((a, b) => (a.disc_number ?? 1) - (b.disc_number ?? 1) || (a.track_number ?? 0) - (b.track_number ?? 0));
}

// tracks: Spotify's album tracks ({ name, uri, disc_number, track_number }).
// The pick's uri, or the first track's; null when there are none.
function pickTrack(tracks, pick) {
  const list = inOrder(Array.isArray(tracks) ? tracks : []);
  if (!list.length) return null;
  if (pick?.title) {
    const key = trackKey(pick.title);
    const exact = list.find(t => trackKey(t.name) === key);
    if (exact) return exact.uri;
    const loose = looseKey(pick.title);
    const near = list.filter(t => looseKey(t.name) === loose);
    if (near.length === 1) return near[0].uri;
  }
  return list[0].uri;
}

function playlistName(shelfTitle) {
  const title = String(shelfTitle || 'Shelf').replace(/\s+/g, ' ').trim();
  return `${title.slice(0, NAME_MAX - NAME_SUFFIX.length)}${NAME_SUFFIX}`;
}

// Spotify drops descriptions with angle brackets or line breaks.
const clean = text => String(text || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();

// "Managed by Music Console. Not on Spotify (3): A – X; B – Y; …and 1 more"
// unmatched: [{ artist, title }], in shelf order.
function describePlaylist(unmatched = []) {
  if (!unmatched.length) return DESCRIPTION_LEAD;
  const head = `${DESCRIPTION_LEAD} Not on Spotify (${unmatched.length}): `;
  const names = unmatched.map(a => `${clean(a.artist)} – ${clean(a.title)}`);
  for (let shown = names.length; shown >= 0; shown -= 1) {
    const rest = names.length - shown;
    const list = names.slice(0, shown).join('; ');
    const tail = rest ? `${shown ? '; ' : ''}…and ${rest} more` : '';
    const text = `${head}${list}${tail}`;
    if (text.length <= DESCRIPTION_MAX) return text;
  }
  return `${head}…`.slice(0, DESCRIPTION_MAX);
}

const sameList = (a = [], b = []) => a.length === b.length && a.every((x, i) => x === b[i]);

module.exports = { choosePick, pickTrack, playlistName, describePlaylist, sameList, MIN_MY_PLAYS, DESCRIPTION_MAX };
