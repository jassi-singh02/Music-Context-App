const express = require('express');

const MAX_FIELD_LENGTH = 200;

// In-memory cache of successful context responses, keyed by artist + album.
// Lives for the lifetime of the process; capped so it can't grow unbounded.
// Moves to the database in Phase 2.
const CACHE_MAX_ENTRIES = 500;

// Phase 1: context only. Recommendations return in Phase 2, once the resolver
// checks every one; until then no unchecked rec appears on screen.
const CONTEXT_SCHEMA = {
  type: 'object',
  properties: {
    context: { type: 'string' },
  },
  required: ['context'],
  additionalProperties: false,
};

function readField(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function contextRouter({ claude }) {
  const router = express.Router();
  const cache = new Map();

  function remember(key, value) {
    if (cache.size >= CACHE_MAX_ENTRIES) {
      cache.delete(cache.keys().next().value);
    }
    cache.set(key, value);
  }

  router.get('/', async (req, res) => {
    const artist = readField(req.query.artist);
    const album = readField(req.query.album);

    if (!artist || !album) {
      return res.status(400).json({ error: 'Both artist and album are required' });
    }
    if (artist.length > MAX_FIELD_LENGTH || album.length > MAX_FIELD_LENGTH) {
      return res.status(400).json({ error: `artist and album must be ${MAX_FIELD_LENGTH} characters or fewer` });
    }

    const key = `${artist.toLowerCase()}::${album.toLowerCase()}`;
    if (cache.has(key)) {
      return res.json(cache.get(key));
    }

    const prompt =
      `Give context for "${album}" by ${artist}. In the "context" field: 2–4 sentences of plain prose ` +
      `(no markdown, no bold, no italics, no lists) covering the genre and how this album sits within it, ` +
      `any notable background or significance, and one specific musically interesting detail. Be concrete; ` +
      `avoid generic praise like "influential" unless you say exactly why.`;

    try {
      const parsed = await claude.askJson({ prompt, schema: CONTEXT_SCHEMA });
      remember(key, parsed);
      res.json(parsed);
    } catch (error) {
      console.error('Context:', error.message);
      res.status(502).json({ error: 'Failed to fetch context' });
    }
  });

  return router;
}

module.exports = contextRouter;
