const express = require('express');
const { enrichInBackground, needsEnrichment } = require('../lib/resolver');
const { ModelOutputError } = require('../lib/parse-json');
const { trackPlays } = require('../lib/track-plays');
const { listening } = require('../lib/listening');
const { ValidationError } = require('../lib/shelf-rules');
const { UpstreamError } = require('../lib/http');

const ID = /^\d{1,12}$/;

// The album page, by album id: any album the app knows, on your shelf or not.
// The Context tab shows what's been written about the album (writeups), from
// sources only; Claude is called here only for recommendations.
function albumPageRouter({ db, shelf, tags, recs, writeups, everyone, albumLookup }) {
  const router = express.Router();

  // An album page for a name you've heard (History, the Listened pile, a rec):
  // { artist, title } → { albumId } for an album the app has or can match with
  // confidence, else { albumId: null, candidates } to pick from. A pick
  // ({ pick: { source, id }, artist?, title? }) → { albumId }. Nothing goes on the shelf.
  router.post('/resolve', async (req, res) => {
    try {
      const { pick, artist, title } = req.body ?? {};
      const result = pick
        ? await albumLookup.resolvePick(pick, { artist, title })
        : await albumLookup.resolveName(artist, title);
      res.json(result.albumId ? { albumId: result.albumId } : result);
    } catch (error) {
      if (error instanceof ValidationError) return res.status(400).json({ error: error.message });
      if (error instanceof UpstreamError) {
        console.error('Album resolve (upstream):', error.message);
        return res.status(502).json({ error: 'Could not reach the album database. Try again in a moment.' });
      }
      console.error('Album resolve:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  });

  function handle(fn) {
    return async (req, res) => {
      if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
      try {
        await fn(Number(req.params.id), req, res);
      } catch (error) {
        if (error instanceof ModelOutputError || error?.status >= 400) {
          console.error('Album page (Claude):', error.message);
          return res.status(502).json({ error: 'Couldn’t get recommendations right now. Try again in a moment.' });
        }
        console.error('Album page:', error);
        res.status(500).json({ error: 'Something went wrong' });
      }
    };
  }

  // { album, entry (null if not on the shelf), log, tags (personal, A–Z), facts: { genres, scene, isClassical },
  //   trackPlays: { ready, tracks: [{ plays, lastPlayedAt }] } (null without a tracklist) }.
  // Each load also starts a quiet fetch for writeups that are missing or failed.
  router.get('/:id', handle(async (id, req, res) => {
    const album = await shelf.getAlbum(id);
    if (!album) return res.status(404).json({ error: 'No such album' });
    const entry = await shelf.getEntryByAlbum(id);
    if (needsEnrichment(album)) enrichInBackground(db, id);
    writeups.onPageLoad(id).catch(error => console.error(`Writeups for album ${id}:`, error.message));
    res.json({
      album,
      entry,
      log: entry ? await shelf.listLog(entry.id) : [],
      tags: entry ? await tags.forAlbum(id) : [],
      facts: await writeups.facts(id),
      trackPlays: await trackPlays(db, album),
    });
  }));

  // What's been written about the album. Waits for a fetch already running,
  // or runs the first one if nothing is stored yet.
  router.get('/:id/writeups', handle(async (id, req, res) => {
    const view = await writeups.view(id);
    if (!view) return res.status(404).json({ error: 'No such album' });
    res.json({ writeups: view });
  }));

  // Discogs, live (its terms cap caching at six hours): { discogs } or { discogs: null }.
  router.get('/:id/discogs', handle(async (id, req, res) => {
    res.json({ discogs: await writeups.discogsFor(id) });
  }));

  // All Last.fm listeners: { everyone: { listeners, playcount, tracks: [plays | null], fetchedAt } }
  // or { everyone: null }. Waits for the first fetch (a few seconds); later ones refresh quietly.
  router.get('/:id/everyone', handle(async (id, req, res) => {
    const album = await shelf.getAlbum(id);
    if (!album) return res.status(404).json({ error: 'No such album' });
    res.json({ everyone: await everyone.forAlbum(album) });
  }));

  // Your scrobbles of the album, charted: { listening } (see lib/listening.js).
  // ?tz= is the browser's IANA time zone; anything unknown reads as UTC.
  router.get('/:id/listening', handle(async (id, req, res) => {
    const album = await shelf.getAlbum(id);
    if (!album) return res.status(404).json({ error: 'No such album' });
    const tz = typeof req.query.tz === 'string' ? req.query.tz : undefined;
    res.json({ listening: await listening(db, album, { tz }) });
  }));

  // Stored recs ({ recs, generatedAt }); generated on first request for albums
  // on your shelf, never again unless refreshed. Others get { recs: null, canGenerate }.
  router.get('/:id/recs', handle(async (id, req, res) => {
    const stored = await recs.list(id);
    if (stored) return res.json(stored);
    if (!(await shelf.getAlbum(id))) return res.status(404).json({ error: 'No such album' });
    if (!(await shelf.getEntryByAlbum(id))) return res.json({ recs: null, canGenerate: true });
    res.json(await recs.generate(id));
  }));

  // Waits for a replacement being fetched (after Dismiss / Not my taste), then
  // returns the list like GET /:id/recs.
  router.get('/:id/recs/top-up', handle(async (id, req, res) => {
    await recs.waitForTopUp(id);
    const stored = await recs.list(id);
    if (!stored) return res.status(404).json({ error: 'No recommendations for this album' });
    res.json(stored);
  }));

  // Replaces the pending recs; answered ones stay answered.
  router.post('/:id/recs/refresh', handle(async (id, req, res) => {
    const result = await recs.generate(id);
    if (!result) return res.status(404).json({ error: 'No such album' });
    res.json(result);
  }));

  return router;
}

module.exports = albumPageRouter;
