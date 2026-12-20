const express = require('express');

const ID = /^\d{1,12}$/;

// Feedback on one rec: save (Queue) | collect | heard | later | dismiss | not_my_taste | undo.
function recsRouter({ recs }) {
  const router = express.Router();

  router.post('/:id/feedback', async (req, res) => {
    if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const action = req.body?.action;
    if (typeof action !== 'string' || !recs.ACTIONS.includes(action)) {
      return res.status(400).json({ error: `action must be one of: ${recs.ACTIONS.join(', ')}` });
    }
    try {
      const result = await recs.feedback(Number(req.params.id), action);
      if (!result) return res.status(404).json({ error: 'No such recommendation' });
      res.json(result);
    } catch (error) {
      console.error('Rec feedback:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  });

  return router;
}

module.exports = recsRouter;
