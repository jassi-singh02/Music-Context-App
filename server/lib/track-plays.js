// Your scrobbles per track of an album's tracklist: the album page's plays
// column. Scrobbles count when they're filed under the album (its name or a
// remembered Last.fm spelling, as album plays are), and match a track by
// normalized title, ignoring edition suffixes ("- 2009 Remaster") and
// featured artists, which Deezer and Last.fm often spell differently.
const { stripEdition, toKey } = require('./normalize');

const FEATURING = /\s*(?:[([]\s*(?:feat|ft|featuring|with)\.?\s[^)\]]*[)\]]|\s[-–—]\s*(?:feat|ft|featuring)\.?\s.*|\s(?:feat|ft)\.\s.*)$/i;

function trackKey(title) {
  let result = String(title || '');
  for (let i = 0; i < 3; i++) {
    const next = stripEdition(result).replace(FEATURING, '').trim();
    if (next === result) break;
    result = next;
  }
  return toKey(result);
}

// Without a trailing bracket: "Do Not Fire! (Instrumental)" -> "do not fire".
const looseKey = title => trackKey(String(title || '').replace(/\s*[([][^()[\]]*[)\]]\s*$/, ''));

function addUp(map, key, row) {
  if (!key) return;
  const seen = map.get(key) || { plays: 0, lastPlayedAt: null };
  seen.plays += Number(row.plays) || 0;
  const last = row.last_played_at ? new Date(row.last_played_at) : null;
  if (last && (!seen.lastPlayedAt || last > seen.lastPlayedAt)) seen.lastPlayedAt = last;
  map.set(key, seen);
}

// rows: [{ track, plays, last_played_at }] (scrobbles grouped by exact name).
// Returns one { plays, lastPlayedAt } per tracklist entry, in order. A track
// with no exact match falls back to its title without a trailing bracket
// (Deezer's "(Instrumental)", "(Interlude)"), unless another track on the
// album shares that shorter title (then "Song (Live)" can't take "Song"'s plays).
function matchTracks(tracklist, rows) {
  const exact = new Map();
  const loose = new Map();
  for (const row of rows) {
    addUp(exact, trackKey(row.track), row);
    addUp(loose, looseKey(row.track), row);
  }
  const looseCount = new Map();
  for (const t of tracklist) looseCount.set(looseKey(t.title), (looseCount.get(looseKey(t.title)) || 0) + 1);
  return tracklist.map(t => {
    const lk = looseKey(t.title);
    const hit = exact.get(trackKey(t.title)) || (looseCount.get(lk) === 1 ? loose.get(lk) : null);
    return hit ? { plays: hit.plays, lastPlayedAt: hit.lastPlayedAt } : { plays: 0, lastPlayedAt: null };
  });
}

// { ready, tracks } for an album, or null when it has no tracklist.
// ready is false until the scrobble backfill has finished (counts would be short).
async function trackPlays(db, album) {
  if (!Array.isArray(album.tracklist) || album.tracklist.length === 0) return null;
  const [scrobbles, sync] = await Promise.all([
    db.query(
      `SELECT x.track, count(*)::int AS plays, max(x.played_at) AS last_played_at
         FROM scrobbles x
        WHERE (x.artist_key, x.title_key) IN (
          SELECT a.artist_key, a.title_key FROM albums a WHERE a.id = $1
          UNION SELECT al.artist_key, al.title_key FROM lastfm_aliases al WHERE al.album_id = $1)
        GROUP BY x.track`,
      [album.id],
    ),
    db.query('SELECT scrobbles_backfilled_at FROM lastfm_sync WHERE id = 1'),
  ]);
  return {
    ready: Boolean(sync.rows[0]?.scrobbles_backfilled_at),
    tracks: matchTracks(album.tracklist, scrobbles.rows),
  };
}

module.exports = { trackKey, looseKey, matchTracks, trackPlays, FEATURING };
