const express = require('express');
const { parseNewEntry, ValidationError } = require('../lib/shelf-rules');
const { parseTagNames } = require('../lib/tags');
const { parseVerdict } = require('../lib/recs');

const ID = /^\d{1,12}$/;

function handle(fn) {
  return async (req, res) => {
    if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    try {
      await fn(req, res, Number(req.params.id));
    } catch (error) {
      if (error instanceof ValidationError) return res.status(400).json({ error: error.message });
      console.error('Rec feedback:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

function recsRouter({ recs }) {
  const router = express.Router();

  // Feedback on one rec (R6f): save (Add → Queue) | collect (Add → Collect,
  // with an optional { log, tags }) | dismiss (×) | undo.
  router.post('/:id/feedback', handle(async (req, res, id) => {
    const action = req.body?.action;
    if (typeof action !== 'string' || !recs.ACTIONS.includes(action)) {
      return res.status(400).json({ error: `action must be one of: ${recs.ACTIONS.join(', ')}` });
    }
    const extra = {};
    if (action === 'collect') {
      extra.log = parseNewEntry({ log: req.body.log }).log;
      extra.tags = parseTagNames(req.body.tags);
    }
    const result = await recs.feedback(id, action, extra);
    if (!result) return res.status(404).json({ error: 'No such recommendation' });
    res.json(result);
  }));

  // Rate recommendation: { verdict: 'up' | 'down', note? }. Stored only.
  router.put('/:id/rating', handle(async (req, res, id) => {
    const result = await recs.rate(id, parseVerdict(req.body));
    if (!result) return res.status(404).json({ error: 'No such recommendation' });
    if (result.notShown) return res.status(409).json({ error: 'This recommendation has been cleared' });
    res.json(result);
  }));

  router.delete('/:id/rating', handle(async (req, res, id) => {
    const result = await recs.rate(id, null);
    if (!result) return res.status(404).json({ error: 'No such recommendation' });
    if (result.notShown) return res.status(409).json({ error: 'This recommendation has been cleared' });
    res.json(result);
  }));

  return router;
}

module.exports = recsRouter;
