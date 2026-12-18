const express = require('express');
const { enrichInBackground, needsEnrichment } = require('../lib/resolver');
const { ModelOutputError } = require('../lib/parse-json');

const ID = /^\d{1,12}$/;

// The album page, by album id: any album the app knows, on your shelf or not.
// Context is generated lazily (when its tab opens) and stored for good.
// What a failed Claude call says, by endpoint.
const CLAUDE_ERRORS = {
  context: 'Couldn’t write context right now. Try again in a moment.',
  recs: 'Couldn’t get recommendations right now. Try again in a moment.',
  reviews: 'Couldn’t check reviews right now. Try again in a moment.',
};

function claudeErrorFor(path) {
  if (path.endsWith('/review-check')) return CLAUDE_ERRORS.reviews;
  if (path.endsWith('/context') || path.endsWith('/context/generate')) return CLAUDE_ERRORS.context;
  return CLAUDE_ERRORS.recs;
}

function albumPageRouter({ db, shelf, albumContext, recs, reviewCheck }) {
  const router = express.Router();

  function handle(fn) {
    return async (req, res) => {
      if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
      try {
        await fn(Number(req.params.id), req, res);
      } catch (error) {
        if (error instanceof ModelOutputError || error?.status >= 400) {
          console.error('Album page (Claude):', error.message);
          return res.status(502).json({ error: claudeErrorFor(req.path) });
        }
        console.error('Album page:', error);
        res.status(500).json({ error: 'Something went wrong' });
      }
    };
  }

  // { album, entry (null if not on the shelf), log, context and reviewCheck (stored or null) }
  router.get('/:id', handle(async (id, req, res) => {
    const album = await shelf.getAlbum(id);
    if (!album) return res.status(404).json({ error: 'No such album' });
    const entry = await shelf.getEntryByAlbum(id);
    if (needsEnrichment(album)) enrichInBackground(db, id);
    res.json({
      album,
      entry,
      log: entry ? await shelf.listLog(entry.id) : [],
      context: await albumContext.get(id),
      reviewCheck: await reviewCheck.get(id),
    });
  }));

  // Stored context; generated on first request for albums on your shelf.
  // Other albums get { context: null, canGenerate: true } until asked.
  router.get('/:id/context', handle(async (id, req, res) => {
    const stored = await albumContext.get(id);
    if (stored) return res.json({ context: stored });
    if (!(await shelf.getAlbum(id))) return res.status(404).json({ error: 'No such album' });
    if (!(await shelf.getEntryByAlbum(id))) return res.json({ context: null, canGenerate: true });
    res.json({ context: await albumContext.generate(id) });
  }));

  // Generate for an album not on the shelf, or regenerate.
  router.post('/:id/context/generate', handle(async (id, req, res) => {
    if (!(await shelf.getAlbum(id))) return res.status(404).json({ error: 'No such album' });
    res.json({ context: await albumContext.generate(id) });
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

  // Replaces the pending recs; answered ones stay answered.
  router.post('/:id/recs/refresh', handle(async (id, req, res) => {
    const result = await recs.generate(id);
    if (!result) return res.status(404).json({ error: 'No such album' });
    res.json(result);
  }));

  // "Check reviews" (and Re-check): a web search, only ever on this button.
  router.post('/:id/review-check', handle(async (id, req, res) => {
    const result = await reviewCheck.check(id);
    if (!result) return res.status(404).json({ error: 'No such album' });
    res.json({ reviewCheck: result });
  }));

  return router;
}

module.exports = albumPageRouter;
