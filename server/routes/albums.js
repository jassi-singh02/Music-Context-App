const express = require('express');
const { isValidPeriod, VALID_PERIODS } = require('../lib/lastfm');

function albumsRouter({ lastfm }) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const period = req.query.period || '7day';
    if (!isValidPeriod(period)) {
      return res.status(400).json({ error: `Invalid period. Must be one of: ${VALID_PERIODS.join(', ')}` });
    }

    try {
      res.json(await lastfm.getTopAlbums(period, 10));
    } catch (error) {
      console.error('Albums:', error.message);
      res.status(502).json({ error: 'Failed to fetch albums from Last.fm' });
    }
  });

  return router;
}

module.exports = albumsRouter;
