const express = require('express');
const deezer = require('../lib/deezer');
const musicbrainz = require('../lib/musicbrainz');

const MAX_QUERY = 100;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;

// Deezer first; MusicBrainz only when Deezer finds nothing.
function searchRouter({ shelf }) {
  const router = express.Router();
  const cache = new Map(); // query -> { at, result }

  async function search(query) {
    const key = query.toLowerCase();
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.result;

    let result;
    const fromDeezer = await deezer.searchAlbums(query);
    if (fromDeezer.length > 0) {
      result = { source: 'deezer', candidates: fromDeezer };
    } else {
      const fromMb = await musicbrainz.searchReleaseGroups(query);
      result = { source: fromMb.length > 0 ? 'musicbrainz' : 'none', candidates: fromMb };
    }

    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), result });
    return result;
  }

  router.get('/', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (query.length < 2) return res.status(400).json({ error: 'Type at least 2 characters' });
    if (query.length > MAX_QUERY) return res.status(400).json({ error: `Search must be ${MAX_QUERY} characters or fewer` });

    try {
      const result = await search(query);
      // Shelf state is never cached: it changes as you save.
      const state = await shelf.shelfStateFor(result.candidates);
      res.json({
        source: result.source,
        candidates: result.candidates.map(c => ({ ...c, shelf: state[`${c.source}:${c.id}`] || null })),
      });
    } catch (error) {
      console.error('Search:', error.message);
      res.status(502).json({ error: 'Search failed. Try again in a moment.' });
    }
  });

  return router;
}

module.exports = searchRouter;
