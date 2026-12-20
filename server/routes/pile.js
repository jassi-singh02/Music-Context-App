const express = require('express');
const { ValidationError } = require('../lib/shelf-rules');

const ID = /^\d{1,12}$/;
const MAX_NAME = 500;

function parseOffset(value) {
  const offset = Number(value ?? 0);
  if (!Number.isInteger(offset) || offset < 0 || offset > 100000) throw new ValidationError('Invalid offset');
  return offset;
}

function parseName(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_NAME) {
    throw new ValidationError(`${label} must be text under ${MAX_NAME} characters`);
  }
  return value.trim();
}

function handle(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof ValidationError) return res.status(400).json({ error: error.message });
      console.error('Pile:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

// The Listened pile, and the names dismissed from it.
function pileRouter({ pile }) {
  const router = express.Router();

  router.get('/', handle(async (req, res) => {
    res.json(await pile.list({ limit: 50, offset: parseOffset(req.query.offset) }));
  }));

  router.get('/count', handle(async (req, res) => {
    res.json({ total: await pile.count() });
  }));

  router.get('/dismissals', handle(async (req, res) => {
    res.json(await pile.dismissed({ limit: 100, offset: parseOffset(req.query.offset) }));
  }));

  // { artist, title } as Last.fm names it. Returns the dismissal (its id undoes it).
  router.post('/dismissals', handle(async (req, res) => {
    const artist = parseName(req.body?.artist, 'artist');
    const title = parseName(req.body?.title, 'title');
    res.status(201).json(await pile.dismiss(artist, title));
  }));

  // Undo, or Restore from the Archive.
  router.delete('/dismissals/:id', handle(async (req, res) => {
    if (!ID.test(req.params.id)) throw new ValidationError('Invalid id');
    const restored = await pile.restore(Number(req.params.id));
    if (!restored) return res.status(404).json({ error: 'Not dismissed' });
    res.status(204).end();
  }));

  return router;
}

module.exports = pileRouter;
