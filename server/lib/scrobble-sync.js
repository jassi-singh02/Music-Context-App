// Your scrobble history (user.getRecentTracks) into the scrobbles table, for
// "last played" and "tracks heard" per album. The first run backfills
// everything (about 115k scrobbles, ~600 pages); later runs fetch only what's
// new. Runs after the daily library sync (lastfm-sync.js).
const { stripEdition, toKey } = require('./normalize');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function scrobbleRow(s) {
  return {
    playedAt: s.playedAt,
    artist: s.artist.slice(0, 500),
    album: s.album.slice(0, 500),
    track: s.track.slice(0, 500),
    artistKey: toKey(s.artist),
    titleKey: s.album ? toKey(stripEdition(s.album)) : '',
    trackKey: toKey(s.track),
  };
}

function createScrobbleSync({ db, lastfm, withRetry, pauseMs = 250, log = console }) {
  async function store(scrobbles) {
    const rows = scrobbles.map(scrobbleRow);
    if (!rows.length) return 0;
    const col = key => rows.map(r => r[key]);
    const { rowCount } = await db.query(
      `INSERT INTO scrobbles (played_at, artist, album, track, artist_key, title_key, track_key)
       SELECT * FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
       ON CONFLICT DO NOTHING`,
      [col('playedAt'), col('artist'), col('album'), col('track'), col('artistKey'), col('titleKey'), col('trackKey')],
    );
    return rowCount;
  }

  const fetchPage = opts => withRetry(() => lastfm.getRecentTracksPage(opts), { pauseMs: Math.max(pauseMs, 250) });

  // Everything up to a fixed time, oldest pages last; resumes where it stopped.
  async function backfill(state) {
    let to = state.scrobbles_backfill_to;
    let page = state.scrobbles_backfill_page || 1;
    if (!to) {
      to = new Date();
      await db.query('UPDATE lastfm_sync SET scrobbles_backfill_to = $1, scrobbles_backfill_page = 1 WHERE id = 1', [to]);
    }
    const toUnix = Math.floor(new Date(to).getTime() / 1000);
    let added = 0;
    for (;;) {
      const { scrobbles, totalPages } = await fetchPage({ page, to: toUnix });
      added += await store(scrobbles);
      if (page >= totalPages || scrobbles.length === 0) break;
      page += 1;
      await db.query('UPDATE lastfm_sync SET scrobbles_backfill_page = $1 WHERE id = 1', [page]);
      if (page % 50 === 0) log.info?.(`Scrobble backfill: page ${page} of ${totalPages}`);
      await sleep(pauseMs);
    }
    await db.query(
      'UPDATE lastfm_sync SET scrobbles_backfilled_at = now(), scrobbles_backfill_page = NULL WHERE id = 1',
    );
    return added;
  }

  // Everything since the newest stored scrobble (and since the backfill's cut-off).
  async function catchUp(since) {
    const from = Math.floor(new Date(since).getTime() / 1000) + 1;
    let added = 0;
    for (let page = 1; ; page++) {
      const { scrobbles, totalPages } = await fetchPage({ page, from });
      added += await store(scrobbles);
      if (page >= totalPages || scrobbles.length === 0) break;
      await sleep(pauseMs);
    }
    return added;
  }

  async function sync() {
    const state = (await db.query('SELECT * FROM lastfm_sync WHERE id = 1')).rows[0];
    let added = 0;
    if (!state.scrobbles_backfilled_at) added += await backfill(state);
    const newest = (await db.query('SELECT max(played_at) AS t FROM scrobbles')).rows[0].t;
    const cutoff = (await db.query('SELECT scrobbles_backfill_to FROM lastfm_sync WHERE id = 1')).rows[0].scrobbles_backfill_to;
    const since = [newest, cutoff].filter(Boolean).sort((a, b) => b - a)[0];
    if (since) added += await catchUp(since);
    await db.query('UPDATE lastfm_sync SET scrobbles_synced_at = now() WHERE id = 1');
    return added;
  }

  return { sync };
}

module.exports = { createScrobbleSync, scrobbleRow };
