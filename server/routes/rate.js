const express = require('express');

const ID = /^\d{1,12}$/;

function handle(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      console.error('Rate:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

// Rate your Collection (D2). The rating itself is a log entry
// (POST /api/shelf/:id/log); here are the line and the skips.
function rateRouter({ ratePass }) {
  const router = express.Router();

  // ?limit=0 for the counts alone (the Collection page's link).
  router.get('/', handle(async (req, res) => {
    const limit = req.query.limit === undefined ? 5 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 0 || limit > 10) return res.status(400).json({ error: 'limit is 0 to 10' });
    res.json(await ratePass.next({ limit }));
  }));

  router.post('/:id/skip', handle(async (req, res) => {
    if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    if (!(await ratePass.skip(Number(req.params.id)))) return res.status(404).json({ error: 'Not in your Collection' });
    res.status(204).end();
  }));

  router.delete('/:id/skip', handle(async (req, res) => {
    if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    if (!(await ratePass.unskip(Number(req.params.id)))) return res.status(404).json({ error: 'Not on your shelf' });
    res.status(204).end();
  }));

  return router;
}

module.exports = rateRouter;
