// One visitor's console: the app's own routes on their own copy, with the few
// answers that normally come from another service given from stored data.
const express = require('express');
const { createConsole } = require('../lib/console');
const { findKnown } = require('../lib/album-lookup');
const { stripEdition, toKey } = require('../lib/normalize');
const { isValidPeriod } = require('../lib/lastfm');

const DAYS = { '7day': 7, '1month': 30, '3month': 90, '6month': 180, '12month': 365, overall: null };
const NO_MORE = 'You’ve seen all the saved examples in this demo. The real app asks Claude for a new set here.';
const NOT_HERE = 'The demo only knows the albums it came with.';
const ID = /^\d{1,12}$/;

// The Last.fm calls the pages make, counted from the invented plays.
function demoLastfm(db) {
  return {
    async getTopAlbums(period, limit) {
      if (!isValidPeriod(period)) throw new Error('Unknown period');
      const { rows } = await db.query(
        `SELECT min(x.artist) AS artist, min(x.album) AS title, count(*)::int AS plays, min(a.cover_url) AS cover_url
           FROM scrobbles x LEFT JOIN albums a ON a.artist_key = x.artist_key AND a.title_key = x.title_key
          WHERE $1::int IS NULL OR x.played_at >= now() - make_interval(days => $1)
          GROUP BY x.artist_key, x.title_key ORDER BY plays DESC, title LIMIT $2`,
        [DAYS[period], limit]);
      return rows.map(r => ({
        artist: { name: r.artist }, name: r.title, playcount: String(r.plays), image: [{ size: 'extralarge', '#text': r.cover_url ?? '' }],
      }));
    },
    getTrackCount: async () => 0,
    getAlbumInfo: async () => null,
    getArtistTopTracksPage: async () => null,
    getSimilarArtists: async () => [],
    getArtistTopAlbums: async () => [],
  };
}

function handle(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (error) {
      console.error('Demo:', error);
      if (!res.headersSent) res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

function createVisitor(db, examples) {
  const musicConsole = createConsole({
    config: { listenedPileMinPlays: 50 },
    db,
    lastfm: demoLastfm(db),
    makeClaude: () => ({ askJson: async () => ({}) }), // no key: a used-up spare card is simply not replaced
  });
  const router = express.Router();

  // Search covers the albums the demo came with.
  router.get('/search', handle(async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (query.length < 2 || query.length > 100) return res.status(400).json({ error: 'Type 2 to 100 characters' });
    const words = query.split(/\s+/).map(toKey).filter(Boolean).slice(0, 8);
    const { rows } = await db.query(
      `SELECT a.id, a.artist, a.title, a.year, a.cover_url, jsonb_array_length(COALESCE(NULLIF(a.tracklist, 'null'), '[]')) AS tracks,
              s.id AS entry_id, s.queued_at, s.archived_at
         FROM albums a LEFT JOIN shelf_entries s ON s.album_id = a.id
        WHERE NOT EXISTS (SELECT 1 FROM unnest($1::text[]) w WHERE strpos(a.artist_key || ' ' || a.title_key, w) = 0)
        ORDER BY s.id IS NOT NULL, a.artist_key, a.year LIMIT 20`,
      [words]);
    res.json({
      source: rows.length ? 'album' : 'none',
      candidates: rows.map(r => ({
        source: 'album', id: String(r.id), artist: r.artist, title: r.title, year: r.year, coverUrl: r.cover_url, trackCount: r.tracks || null,
        shelf: r.entry_id === null ? null : {
          id: Number(r.entry_id), albumId: Number(r.id), queued: r.queued_at !== null, inCollection: r.archived_at === null, archived: r.archived_at !== null,
        },
      })),
    });
  }));

  // Adding by name (History, the Listened pile) finds the album already stored.
  router.post('/shelf', handle(async (req, res, next) => {
    const pick = req.body?.pick;
    if (pick?.source === 'lastfm' && typeof pick.artist === 'string' && typeof pick.title === 'string') {
      const id = await findKnown(db, pick.artist, stripEdition(pick.title));
      if (id) req.body.pick = { source: 'album', id: String(id) };
    }
    if (req.body?.pick?.source !== 'album') return res.status(400).json({ error: NOT_HERE });
    next();
  }));
  router.post('/albums/resolve', handle(async (req, res) => {
    const { pick, artist, title } = req.body ?? {};
    if (pick?.source === 'album' && ID.test(pick.id)) return res.json({ albumId: Number(pick.id) });
    const albumId = typeof artist === 'string' && typeof title === 'string' ? await findKnown(db, artist, title) : null;
    res.json(albumId ? { albumId } : { albumId: null, candidates: [] });
  }));

  // Saved sets instead of new ones.
  router.get('/albums/:id/recs', handle(async (req, res, next) => {
    if (!ID.test(req.params.id)) return next();
    const { rowCount } = await db.query('SELECT 1 FROM rec_runs WHERE album_id = $1', [req.params.id]);
    if (rowCount) return next();
    res.json({ recs: [], generatedAt: null, noExamples: true });
  }));
  router.post('/albums/:id/recs/refresh', handle(async (req, res, next) => {
    if (!ID.test(req.params.id)) return next();
    if (!(await examples.showForAlbum(db, req.params.id))) return res.status(409).json({ error: NO_MORE });
    req.method = 'GET';
    req.url = `/albums/${req.params.id}/recs`;
    musicConsole.router(req, res, next);
  }));
  router.post('/inbox/generate', handle(async (req, res, next) => {
    if (!(await examples.showInInbox(db))) return res.status(409).json({ error: NO_MORE });
    req.method = 'GET';
    req.url = '/inbox';
    musicConsole.router(req, res, next);
  }));

  // Everyone's play counts are Last.fm's, so the demo has none; there is nothing to sync or connect either.
  router.get('/albums/:id/everyone', (req, res) => res.json({ everyone: null }));
  router.post('/lastfm/sync', (req, res) => res.status(409).json({ error: 'The demo has nothing to sync.' }));
  router.put('/albums/:id/spotify', (req, res) => res.status(409).json({ error: NOT_HERE }));

  router.use(musicConsole.router);
  return router;
}

module.exports = { createVisitor, demoLastfm };
