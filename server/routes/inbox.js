const express = require('express');
const { ModelOutputError } = require('../lib/parse-json');

// The weekly inbox: GET /, GET /unread-count, POST /generate.
function inboxRouter({ inbox }) {
  const router = express.Router();

  function handle(fn) {
    return async (req, res) => {
      try {
        await fn(req, res);
      } catch (error) {
        if (error instanceof ModelOutputError || error?.status >= 400) {
          console.error('Inbox (upstream):', error.message);
          return res.status(502).json({ error: 'Couldn’t build this week’s recommendations right now. Try again in a moment.' });
        }
        console.error('Inbox:', error);
        res.status(500).json({ error: 'Something went wrong' });
      }
    };
  }

  router.get('/', handle(async (req, res) => {
    res.json(await inbox.list());
  }));

  router.get('/unread-count', handle(async (req, res) => {
    res.json({ count: await inbox.unreadCount() });
  }));

  // Builds a batch now, even if this week already has one.
  router.post('/generate', handle(async (req, res) => {
    const result = await inbox.generate();
    if (result.skipped) {
      return res.status(409).json({ error: 'Nothing played or logged in the past 7 days, so there’s nothing to build recommendations from.' });
    }
    res.json(await inbox.list());
  }));

  return router;
}

module.exports = inboxRouter;
