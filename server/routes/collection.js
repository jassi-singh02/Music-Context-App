const express = require('express');
const { listCollection, setTopShelf, TOP_SHELF_MAX } = require('../lib/collection');

const ID = /^\d{1,12}$/;

function collectionRouter({ db }) {
  const router = express.Router();

  // Every album in the Collection with what the shelves and Browse all need.
  router.get('/', async (req, res) => {
    try {
      res.json(await listCollection(db));
    } catch (error) {
      console.error('Collection:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  });

  // The Top shelf, in order: { albumIds: [..] } (at most 20, no repeats).
  router.patch('/top-shelf', async (req, res) => {
    const ids = req.body?.albumIds;
    if (!Array.isArray(ids) || ids.length > TOP_SHELF_MAX || !ids.every(id => ID.test(String(id)))) {
      return res.status(400).json({ error: `albumIds must be a list of up to ${TOP_SHELF_MAX} album ids` });
    }
    const albumIds = ids.map(Number);
    if (new Set(albumIds).size !== albumIds.length) return res.status(400).json({ error: 'albumIds has repeats' });
    try {
      if (!(await setTopShelf(db, albumIds))) {
        return res.status(409).json({ error: 'Some of those albums aren’t in your collection any more. Reload and try again.' });
      }
      res.status(204).end();
    } catch (error) {
      console.error('Top shelf:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  });

  return router;
}

module.exports = collectionRouter;
