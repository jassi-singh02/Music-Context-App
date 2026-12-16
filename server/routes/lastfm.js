const express = require('express');

// Library sync status, and a manual "sync now".
function lastfmRouter({ lastfmSync }) {
  const router = express.Router();

  router.get('/status', async (req, res) => {
    try {
      res.json(await lastfmSync.status());
    } catch (error) {
      console.error('Last.fm status:', error.message);
      res.status(500).json({ error: 'Something went wrong' });
    }
  });

  // Starts a sync in the background (it takes a minute or so) and returns
  // the status; poll /status to see it finish.
  router.post('/sync', async (req, res) => {
    lastfmSync.sync().catch(() => {}); // failures are recorded in the status
    try {
      res.status(202).json(await lastfmSync.status());
    } catch (error) {
      console.error('Last.fm status:', error.message);
      res.status(500).json({ error: 'Something went wrong' });
    }
  });

  return router;
}

module.exports = lastfmRouter;
