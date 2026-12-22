const express = require('express');
const { ValidationError } = require('../lib/shelf-rules');

const ID = /^\d{1,12}$/;

function handle(fn) {
  return async (req, res) => {
    try {
      if (req.params.id !== undefined && !ID.test(req.params.id)) throw new ValidationError('Invalid id');
      await fn(req, res);
    } catch (error) {
      if (error instanceof ValidationError) return res.status(400).json({ error: error.message });
      console.error('Tags:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

// Personal tags across the Collection (round 6d). Tagging one album lives
// under /api/shelf/:id/tags.
function tagsRouter({ tags }) {
  const router = express.Router();

  // { tags: [{ id, name, count }] }, A–Z; count is Collection albums.
  router.get('/', handle(async (req, res) => {
    res.json({ tags: await tags.list() });
  }));

  // Before creating a tag: { name, key, existing?, suggestion? } ("Did you mean …?").
  router.get('/check', handle(async (req, res) => {
    res.json(await tags.check(req.query.name ?? ''));
  }));

  // Rename: { name, merge? }. Onto an existing tag without merge: 409 with
  // { conflict, albums } so the page can say what merging would do.
  router.patch('/:id', handle(async (req, res) => {
    if (req.body?.merge !== undefined && typeof req.body.merge !== 'boolean') throw new ValidationError('merge must be true or false');
    const result = await tags.rename(Number(req.params.id), req.body?.name, { merge: req.body?.merge === true });
    if (!result) return res.status(404).json({ error: 'No such tag' });
    if (result.conflict) {
      return res.status(409).json({ error: `“${result.conflict.name}” already exists.`, conflict: result.conflict, albums: result.albums });
    }
    res.json(result);
  }));

  router.delete('/:id', handle(async (req, res) => {
    if (!(await tags.remove(Number(req.params.id)))) return res.status(404).json({ error: 'No such tag' });
    res.status(204).end();
  }));

  return router;
}

module.exports = tagsRouter;
